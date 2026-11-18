// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { createCaseRecord } from "./case-create.js";
import { Router } from "express";
import {
  acceptanceRecord,
  facilityLifecycleActions,
  repairMode,
  requiresBudget,
  usesFacilityRouting,
  type FacilityWork,
} from "./facility-lifecycle.js";
import {
  budgetAuthority,
  decideEstimate,
  hasBudgetReviewerConflict,
  hasCurrentCostApproval,
  latestActual,
  latestEstimate,
  needsCostApproval,
  recordActualCost,
  requestEstimate,
} from "./facility-costs.js";
import {
  safetyIntake,
  safetyTriage,
  usesSafetyTriage,
} from "./safety-scope.js";
import {
  prioritySchema,
  responseDeadline,
  responsePolicy,
} from "./facility-response.js";
import { advanceSla, slaView, type FacilitySla } from "./facility-sla.js";
import { caseExportRouter } from "./case-export.js";
import { facilityAnalyticsRouter } from "./facility-analytics.js";
import { facilityImpactRouter } from "./facility-impact.js";
import { facilityCatalogRouter } from "./facility-catalog.js";
import {
  facilityRoutingRouter,
  selectIntakeRoute,
} from "./facility-routing.js";
import { activePack, validatePayload } from "./packs.js";
import { enqueueCommand, executeCommand, recordCaseEvent } from "./outbox.js";
import { evidenceRouter, requireCleanEvidence } from "./evidence.js";
import type { EvidenceStore } from "./storage.js";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import type pg from "pg";
import type { Principal } from "./auth.js";
import { Flowable, type EngineTask } from "./workflow.js";
import { HttpError } from "./errors.js";
import {
  canReadCase,
  caseActions,
  requiresCaseAction,
  steps,
  type CaseStatus,
  type CaseAccess,
  caseScopeSql,
} from "./g01-policy.js";

const report = z
  .object({
    title: z.string().trim().min(5).max(160),
    roomId: z.string().min(1).max(40),
    assetId: z.string().min(1).max(60).nullable().optional(),
    equipmentType: z.enum(["", "AC", "PROJECTOR", "PC_AUDIO"]).nullable().optional(),
    description: z.string().trim().min(10).max(4000),
  })
  .strict();
const revision = z.number().int().positive();
const reason = z.string().trim().min(5).max(2000);
const work = {
  measures: z.string().trim().min(5).max(4000),
  result: z.string().trim().min(5).max(4000),
};
const actionSchema = z.discriminatedUnion("action", [
  ...facilityLifecycleActions,
  z
    .object({
      action: z.literal("triage_safety"),
      revision,
      triage: safetyTriage,
    })
    .strict(),
  z
    .object({
      action: z.literal("set_priority"),
      revision,
      priority: prioritySchema,
      reason,
    })
    .strict(),
  z.object({ action: z.literal("claim_intake"), revision }).strict(),
  z
    .object({ action: z.literal("transfer_coordinator"), revision, reason })
    .strict(),
  z
    .object({
      action: z.literal("reassign_technician"),
      revision,
      reason,
      technicianId: z.uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("replace_approver"),
      revision,
      reason,
      approverId: z.uuid(),
    })
    .strict(),
  z.object({ action: z.literal("confirm"), revision }).strict(),
  z.object({ action: z.literal("dismiss"), revision, reason }).strict(),
  z
    .object({ action: z.literal("resolve"), revision, reason, ...work })
    .strict(),
  z.object({ action: z.literal("accept"), revision }).strict(),
  z.object({ action: z.literal("return_info"), revision, reason }).strict(),
  z
    .object({ action: z.literal("resubmit"), revision, ...report.shape })
    .strict(),
  z
    .object({
      action: z.literal("assign"),
      revision,
      technicianId: z.uuid().nullable().optional(),
      teamId: z.string().max(60).nullable().optional(),
      approverId: z.uuid(),
      dueAt: z.iso.datetime({ offset: true }),
      repairMode: repairMode.optional(),
    })
    .strict(),
  z.object({ action: z.literal("receive"), revision }).strict(),
  z
    .object({
      action: z.literal("save_work"),
      revision,
      measures: z.string().trim().max(4000),
      result: z.string().trim().max(4000),
    })
    .strict(),
  z.object({ action: z.literal("submit"), revision, ...work }).strict(),
  z.object({ action: z.literal("return_work"), revision, reason }).strict(),
  z
    .object({
      action: z.literal("approve"),
      revision,
      acceptance: acceptanceRecord.optional(),
    })
    .strict(),
]);
type CaseRow = CaseAccess & {
  id: string;
  code: string;
  title: string;
  room_id: string;
  asset_id: string | null;
  equipment_type: string | null;
  description: string;
  revision: number;
  process_id: string | null;
  task_id: string | null;
  task_key: string | null;
  definition_id: string;
  package_version: string;
  schema_version: string;
  workflow_version: string;
  due_at: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  decision_by: string | null;
  measures: string | null;
  result: string | null;
  outcome: string | null;
  priority: z.infer<typeof prioritySchema> | null;
  response_policy: unknown;
  facility_sla: FacilitySla | null;
  budget_approver_active?: boolean | null;
  response_due_at: string | null;
  first_response_at: string | null;
  related_case_id: string | null;
  request_hash: string;
  reference_batch_id: string | null;
  pack_revision_id: string;
  evidence_policy_version: string;
  evidence_policy: {
    submit: { minClean: number; step: string; currentTask: boolean };
  };
};
type Options = {
  packId?: string;
  pool: pg.Pool;
  workflow: Flowable;
  definitionId: () => string | undefined;
  store?: EvidenceStore;
};
function fail(status: number, code: string, message: string): never {
  throw new HttpError(status, code, message);
}
const parseId = (id: unknown) =>
  z.uuid().safeParse(id).success ||
  fail(400, "INVALID_ID", "Mã hồ sơ không hợp lệ.");
async function teamsFor(db: pg.Pool | pg.PoolClient, user: Principal) {
  return (
    await db.query<{ team_id: string }>(
      "SELECT team_id FROM team_members WHERE subject_id=$1",
      [user.id],
    )
  ).rows.map((r) => r.team_id);
}
async function validateCatalog(
  db: pg.Pool | pg.PoolClient,
  input: z.infer<typeof report>,
  requireActiveAsset: boolean,
) {
  if (
    !(await db.query("SELECT 1 FROM rooms WHERE id=$1", [input.roomId]))
      .rowCount
  )
    fail(400, "INVALID_ROOM", "Phòng không thuộc danh mục.");
  if (!input.assetId) return;
  const asset = (
    await db.query<{ state: string | null }>(
      "SELECT d.state FROM assets a LEFT JOIN asset_details d ON d.asset_id=a.id WHERE a.id=$1 AND a.room_id=$2",
      [input.assetId, input.roomId],
    )
  ).rows[0];
  if (!asset) fail(400, "INVALID_ASSET", "Thiết bị không thuộc phòng đã chọn.");
  if (requireActiveAsset && asset.state === "retired")
    fail(
      409,
      "ASSET_RETIRED",
      "Thiết bị đã ngừng sử dụng. Nếu vấn đề thuộc về phòng, hãy báo theo phòng và mô tả vị trí.",
    );
}
async function requireRole(
  db: pg.PoolClient,
  id: string,
  role: string,
) {
  if (
    !(
      await db.query(
        "SELECT 1 FROM memberships WHERE subject_id=$1 AND enabled AND $2=ANY(roles) FOR SHARE",
        [id, role],
      )
    ).rowCount
  )
    fail(
      409,
      "ASSIGNEE_UNAVAILABLE",
      "Người được chọn không còn quyền phù hợp.",
    );
}
const caseViewSelect = `SELECT cases.*,
  CASE WHEN adapter='facility-v3' AND status='budget_review' THEN EXISTS (
    SELECT 1 FROM memberships m
    WHERE m.subject_id=cases.approver_id AND m.enabled AND 'approver'=ANY(m.roles)
  ) END AS budget_approver_active
  FROM cases`;

function view(row: CaseRow, user: Principal, teams: string[]) {
  const work = row.facility_work ?? {};
  const estimate =
    row.adapter === "facility-v3" && row.status === "budget_review"
      ? latestEstimate(work)
      : undefined;
  const requiresBudgetApprover = Boolean(
    estimate &&
      !estimate.decision &&
      (!row.budget_approver_active ||
        row.technician_id === row.approver_id ||
        hasBudgetReviewerConflict(work, estimate, row.approver_id) ||
        !budgetAuthority(row.approver_id, estimate.amount)),
  );
  const actions = caseActions(user, row, teams).filter(
    (action) =>
      !requiresBudgetApprover ||
      (action !== "approve_budget" && action !== "reject_budget"),
  );
  return {
    requiresBudgetApprover,
    id: row.id,
    packId: row.pack_id || "g01",
    code: row.code,
    archivedAt: row.archived_at ?? null,
    technicalFixture: row.reference_batch_id?.startsWith("technical-") ?? false,
    title: row.title,
    roomId: row.room_id,
    assetId: row.asset_id,
    equipmentType: row.equipment_type,
    description: row.description,
    reporterId: row.reporter_id,
    coordinatorId: row.coordinator_id,
    intakeTeamId: row.intake_team_id ?? null,
    adapter: row.adapter,
    facilityWork: usesFacilityRouting(row.adapter)
      ? row.facility_work
      : undefined,
    safetyDetails: row.safety_details ?? undefined,
    canReadInternalNotes:
      usesSafetyTriage(row.adapter) && user.roles.includes("safety_officer"),
    outcome: row.outcome ?? null,
    priority: row.priority ?? null,
    responseDueAt: row.response_due_at ?? null,
    firstResponseAt: row.first_response_at ?? null,
    sla: row.facility_sla
      ? slaView(row.facility_sla, new Date().toISOString())
      : undefined,
    technicianId: row.technician_id,
    teamId: row.team_id,
    approverId: row.approver_id,
    dueAt: row.due_at,
    status: row.status,
    syncStatus: row.sync_status,
    revision: row.revision,
    processId: row.process_id,
    taskId: row.task_id,
    taskKey: row.task_key,
    definitionId: row.definition_id,
    packageVersion: row.package_version,
    schemaVersion: row.schema_version,
    workflowVersion: row.workflow_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
    decisionBy: row.decision_by,
    measures: row.measures,
    result: row.result,
    packRevisionId: row.pack_revision_id,
    evidencePolicyVersion: row.evidence_policy_version,
    evidencePolicy: row.evidence_policy,
    actions,
    requiresAction:
      requiresCaseAction(actions) ||
      (requiresBudgetApprover && actions.includes("replace_approver")),
  };
}
async function event(
  db: pg.PoolClient,
  row: CaseRow,
  actor: string,
  action: string,
  from: string | null,
  details: unknown,
) {
  await recordCaseEvent(
    db,
    row,
    actor,
    action,
    from,
    details as Record<string, unknown>,
  );
}
async function checkEngine(workflow: Flowable, row: CaseRow) {
  if (!row.process_id || !row.task_id)
    fail(409, "ENGINE_CONFLICT", "Hồ sơ chưa gắn nhiệm vụ hợp lệ.");
  const tasks = await workflow.tasks(row.process_id!);
  const task = tasks[0];
  if (
    tasks.length !== 1 ||
    task?.id !== row.task_id ||
    task.taskDefinitionKey !== steps[row.status]
  )
    fail(
      409,
      "ENGINE_CONFLICT",
      "Bước trên engine không khớp hồ sơ. Cần đối soát.",
    );
  let expected: string | null = null;
  if (["verification", "assignment"].includes(row.status))
    expected = row.coordinator_id;
  if (row.status === "supplement") expected = row.reporter_id;
  if (["assigned", "in_progress"].includes(row.status))
    expected = row.technician_id;
  if (["acceptance", "budget_review"].includes(row.status))
    expected = row.approver_id;
  if ((task!.assignee || null) !== expected)
    fail(409, "ENGINE_CONFLICT", "Người xử lý trên engine không khớp hồ sơ.");
  if (row.status === "assigned" && row.team_id && !row.technician_id) {
    const links = await workflow.request<{ type: string; group: string }[]>(
      `runtime/tasks/${encodeURIComponent(task!.id)}/identitylinks`,
    );
    if (!links.some((l) => l.type === "candidate" && l.group === row.team_id))
      fail(409, "ENGINE_CONFLICT", "Nhóm ứng viên trên engine không khớp.");
  }
  return task!;
}
export function casesRouter({
  pool,
  workflow,
  definitionId,
  store,
  packId = "g01",
}: Options) {
  const router = Router();
  router.use("/cases", (req, res, next) => {
    if (req.method === "POST") {
      const requestId = randomUUID();
      res.locals.auditRequestId = requestId;
      res.setHeader("X-SchoolOps-Request-Id", requestId);
    }
    next();
  });
  if (packId === "g01") {
    router.use("/routing", facilityRoutingRouter(pool));
    router.use("/catalog/import", facilityCatalogRouter(pool));
  }
  router.get("/catalog", async (_req, res) => {
    const user = res.locals.principal as Principal;
    const [rooms, assets, people, teams, intakeTeams] = await Promise.all([
      pool.query(`SELECT r.*,d.code,d.floor_label AS "floorLabel",d.provenance->>'source' AS source FROM rooms r LEFT JOIN room_details d ON d.room_id=r.id ORDER BY r.id`),
      pool.query(
        "SELECT assets.*, details.state FROM assets LEFT JOIN asset_details details ON details.asset_id=assets.id ORDER BY assets.id",
      ),
      pool.query(
        "SELECT subject_id AS id,display_name AS name,roles FROM memberships WHERE enabled AND roles && $1::text[] ORDER BY display_name",
        [
          packId === "g03"
            ? ["safety_officer"]
            : ["coordinator", "technician", "approver"],
        ],
      ),
      pool.query(
        "SELECT t.id,t.name FROM teams t WHERE EXISTS(SELECT 1 FROM team_members tm JOIN memberships m ON m.subject_id=tm.subject_id WHERE tm.team_id=t.id AND m.enabled AND 'technician'=ANY(m.roles)) ORDER BY t.id",
      ),
      packId === "g01"
        ? pool.query("SELECT id,name FROM teams ORDER BY name,id")
        : Promise.resolve({ rows: [] }),
    ]);
    res.json({
      intakeTeams: intakeTeams.rows,
      canAssignBudgetApprover:
        packId === "g01" && user.roles.includes("coordinator"),
      rooms: rooms.rows,
      assets: assets.rows,
      people: people.rows.map((p) =>
        packId === "g03"
          ? { ...p, roles: ["coordinator", "technician", "approver"] }
          : p,
      ),
      teams: packId === "g03" ? [] : teams.rows,
      canCreate:
        ["g01", "g03"].includes(packId) &&
        user.roles.some(
          (r) => r === (packId === "g03" ? "safety_reporter" : "reporter"),
        ),
      canAudit: packId === "g03" && user.roles.includes("safety_officer"),
      versions: await activePack(pool, packId).then((r) => ({
        adapter: r.bundle.manifest.adapter,
        package: `${r.pack_id}@${r.version}`,
        schema: r.bundle.manifest.schema,
        workflow: r.bundle.manifest.workflow,
      })),
    });
  });
  router.use(evidenceRouter(pool, store, packId));
  if (packId === "g01") router.use(caseExportRouter(pool, packId, store));
  if (packId === "g01")
    router.use(facilityImpactRouter(pool), facilityAnalyticsRouter(pool));
  if (packId === "g01")
    router.get("/response-reminders", async (_req, res) => {
      const user = res.locals.principal as Principal;
      if (!user.roles.includes("coordinator"))
        fail(403, "FORBIDDEN", "Cần quyền điều phối.");
      const teams = await teamsFor(pool, user);
      const result = await pool.query(
        `SELECT c.id AS "caseId",c.code,c.title,c.response_due_at AS "dueAt",n.created_at AS "remindedAt"
        FROM cases c JOIN (SELECT case_id,due_at,created_at FROM facility_response_reminders UNION ALL SELECT case_id,due_at,created_at FROM facility_sla_reminders WHERE kind='response') n ON n.case_id=c.id AND n.due_at=c.response_due_at
        WHERE ${caseScopeSql} AND c.archived_at IS NULL AND coalesce(c.reference_batch_id,'') NOT LIKE 'technical-%' AND c.pack_id='g01' AND c.status='verification' AND c.first_response_at IS NULL
        ORDER BY c.response_due_at,c.id LIMIT 100`,
        [user.id, user.roles, teams],
      );
      res.json({ items: result.rows });
    });
  if (packId === "g01")
    router.get("/sla-reminders", async (_req, res) => {
      const user = res.locals.principal as Principal,
        teams = await teamsFor(pool, user);
      const result = await pool.query(
        `SELECT c.id AS "caseId",c.code,c.title,n.kind,n.due_at AS "dueAt",n.created_at AS "remindedAt"
      FROM cases c JOIN facility_sla_reminders n ON n.case_id=c.id
      WHERE ${caseScopeSql} AND c.pack_id='g01' AND c.archived_at IS NULL AND c.status<>'closed'
      AND ((n.kind='response' AND c.first_response_at IS NULL AND n.due_at=c.response_due_at)
        OR (n.kind='resolution' AND n.due_at=(c.facility_sla->>'resolutionDueAt')::timestamptz)
        OR (n.kind='review' AND n.due_at=(c.facility_work->'wait'->>'reviewAt')::timestamptz))
      ORDER BY n.due_at,c.id,n.kind LIMIT 100`,
        [user.id, user.roles, teams],
      );
      res.json({ items: result.rows });
    });
  router.get("/reports", async (req, res) => {
    const user = res.locals.principal as Principal,
      teams = await teamsFor(pool, user);
    const rows = await pool.query(
      `SELECT count(*) FILTER(WHERE status<>'closed')::int AS open,
      count(*) FILTER(WHERE status<>'closed' AND due_at<now())::int AS overdue,
      count(*) FILTER(WHERE outcome='resolved')::int AS completed,
      count(*) FILTER(WHERE status='closed')::int AS closed,
      count(*) FILTER(WHERE status='closed' AND outcome<>'resolved')::int AS closed_other,
      count(*) FILTER(WHERE status<>'closed' AND first_response_at IS NULL AND response_due_at<now())::int AS response_overdue,
      count(*) FILTER(WHERE first_response_at>response_due_at OR facility_sla->>'responseBreachedAt' IS NOT NULL)::int AS response_missed,
      count(*) FILTER(WHERE status='verification' AND first_response_at IS NULL AND EXISTS
        (SELECT 1 FROM facility_response_reminders n WHERE n.case_id=cases.id AND n.due_at=cases.response_due_at UNION ALL SELECT 1 FROM facility_sla_reminders n WHERE n.kind='response' AND n.case_id=cases.id AND n.due_at=cases.response_due_at))::int AS response_reminded,
      count(*) FILTER(WHERE status<>'closed' AND facility_work ? 'wait')::int AS waiting,
      count(*) FILTER(WHERE outcome='duplicate')::int AS duplicates,
      count(*)::int AS total FROM cases WHERE ${caseScopeSql} AND archived_at IS NULL AND coalesce(reference_batch_id,'') NOT LIKE 'technical-%' AND pack_id=$4`,
      [user.id, user.roles, teams, packId],
    );
    res.json({ ...rows.rows[0], generatedAt: new Date().toISOString() });
  });
  router.get("/cases", async (req, res) => {
    const user = res.locals.principal as Principal,
      teams = await teamsFor(pool, user);
    const filter = z
      .object({
        status: z
          .enum(Object.keys(steps) as [CaseStatus, ...CaseStatus[]])
          .optional(),
        q: z.string().trim().max(160).optional(),
        bucket: z
          .enum([
            "all",
            "open",
            "overdue",
            "completed",
            "closed_other",
            "response_overdue",
            "waiting",
            "budget_assignment",
          ])
          .default("all"),
        mine: z.enum(["true", "false"]).optional(),
        archived: z.enum(["true", "false"]).default("false"),
        page: z.coerce.number().int().min(1).max(100000).default(1),
      })
      .strict()
      .safeParse(req.query);
    if (!filter.success) fail(400, "INVALID_FILTER", "Bộ lọc không hợp lệ.");
    const { status, q, mine, page, bucket, archived } = filter.data;
    const result = await pool.query<CaseRow>(
      `${caseViewSelect} WHERE
      ${caseScopeSql} AND pack_id=$7 AND (CASE WHEN $8::boolean THEN archived_at IS NOT NULL OR coalesce(reference_batch_id,'') LIKE 'technical-%' ELSE archived_at IS NULL AND coalesce(reference_batch_id,'') NOT LIKE 'technical-%' END)
      AND ($4::text IS NULL OR status=$4) AND ($5::text IS NULL OR strpos(lower(code || ' ' || title || ' ' || description),lower($5))>0)
      AND ($6='all' OR ($6='open' AND status<>'closed') OR ($6='overdue' AND status<>'closed' AND due_at<now()) OR ($6='completed' AND outcome='resolved')
        OR ($6='closed_other' AND status='closed' AND outcome<>'resolved')
        OR ($6='response_overdue' AND status<>'closed' AND first_response_at IS NULL AND response_due_at<now())
        OR ($6='waiting' AND status<>'closed' AND facility_work ? 'wait')
        OR ($6='budget_assignment' AND status='budget_review' AND adapter='facility-v3'))
      ORDER BY created_at DESC,id`,
      [
        user.id,
        user.roles,
        teams,
        status || null,
        q || null,
        bucket,
        packId,
        archived === "true",
      ],
    );
    const items = result.rows
      .map((r) => view(r, user, teams))
      .filter((r) => bucket !== "budget_assignment" || r.requiresBudgetApprover)
      .filter((r) => mine !== "true" || r.requiresAction);
    res.json({
      items: items.slice((page - 1) * 25, page * 25),
      total: items.length,
      page,
      pageSize: 25,
    });
  });
  router.get("/cases/:id", async (req, res) => {
    parseId(req.params.id);
    const user = res.locals.principal as Principal,
      teams = await teamsFor(pool, user);
    const row = (
      await pool.query<CaseRow>(`${caseViewSelect} WHERE id=$1`, [
        req.params.id,
      ])
    ).rows[0];
    if (
      !row ||
      (row.pack_id || "g01") !== packId ||
      !canReadCase(user, row, teams)
    )
      fail(
        404,
        "NOT_FOUND",
        "Không tìm thấy hồ sơ hoặc bạn không có quyền xem.",
      );
    const events = await pool.query(
      `SELECT e.id::text,e.action,e.from_status AS "fromStatus",e.to_status AS "toStatus",e.actor_id AS "actorId",m.display_name AS "actorName",e.created_at AS "createdAt",e.details,e.revision FROM case_events e JOIN memberships m ON m.subject_id=e.actor_id WHERE case_id=$1 ORDER BY e.id`,
      [row.id],
    );
    const commands = await pool.query(
      `SELECT id,action,state,attempts,last_error AS "lastError",next_attempt_at AS "nextAttemptAt" FROM workflow_commands WHERE case_id=$1 AND state<>'done' ORDER BY created_at`,
      [row.id],
    );
    const linked =
      row.related_case_id &&
      (
        await pool.query<CaseRow>(
          "SELECT * FROM cases WHERE id=$1 AND pack_id=$2",
          [row.related_case_id, packId],
        )
      ).rows[0];
    const actions = caseActions(user, row, teams);
    const duplicateCandidates = actions.includes("mark_duplicate")
      ? (
          await pool.query(
            `SELECT id,code,title FROM cases WHERE ${caseScopeSql} AND archived_at IS NULL AND coalesce(reference_batch_id,'') NOT LIKE 'technical-%' AND pack_id='g01' AND id<>$4
        AND room_id=$5 AND asset_id IS NOT DISTINCT FROM $6 AND sync_status='ready'
        AND (outcome IS NULL OR outcome='resolved') ORDER BY created_at DESC,id LIMIT 50`,
            [user.id, user.roles, teams, row.id, row.room_id, row.asset_id],
          )
        ).rows
      : [];
    res.json({
      duplicateCandidates,
      item: {
        ...view(row, user, teams),
        relatedCase:
          linked && canReadCase(user, linked, teams)
            ? { id: linked.id, code: linked.code }
            : null,
      },
      timeline: events.rows,
      synchronization: commands.rows,
    });
  });
  router.post("/cases", async (req, res) => {
    const user = res.locals.principal as Principal;
    if (
      !["g01", "g03"].includes(packId) ||
      !user.roles.some(
        (r) => r === (packId === "g03" ? "safety_reporter" : "reporter"),
      )
    )
      fail(
        403,
        "FORBIDDEN",
        "Chỉ người báo được cấp quyền của gói mới được tạo hồ sơ.",
      );
    const input = report
        .extend({
          relatedCaseId: z.uuid().optional(),
          priority: prioritySchema.optional(),
          safety: safetyIntake.optional(),
        })
        .safeParse(req.body),
      key = z.uuid().safeParse(req.headers["idempotency-key"]);
    if (!input.success || !key.success)
      fail(
        400,
        "INVALID_REQUEST",
        "Nhập tiêu đề 5–160 ký tự, phòng, mô tả 10–4000 ký tự và Idempotency-Key UUID.",
      );
    const { relatedCaseId, priority, safety, equipmentType, ...payload } = input.data;
    const data = { ...payload, assetId: payload.assetId || null };
    const hash = createHash("sha256")
      .update(
        JSON.stringify({
          ...data,
          ...(equipmentType ? { equipmentType } : {}),
          ...(relatedCaseId ? { relatedCaseId } : {}),
          ...(priority ? { priority } : {}),
          ...(safety ? { safety } : {}),
        }),
      )
      .digest("hex");
    const existing = (
      await pool.query<CaseRow>(
        `${caseViewSelect} WHERE reporter_id=$1 AND idempotency_key=$2 AND pack_id=$3`,
        [user.id, key.data, packId],
      )
    ).rows[0];
    if (existing) {
      if (!canReadCase(user, existing, []))
        fail(404, "NOT_FOUND", "Hồ sơ không thuộc quyền hiện hành.");
      if (existing.request_hash !== hash)
        fail(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Khóa gửi đã dùng với nội dung khác.",
        );
      return res
        .status(existing.sync_status === "ready" ? 200 : 202)
        .json({ item: view(existing, user, []) });
    }

    const client = await pool.connect();
    let row: CaseRow;
    let commandId: string | undefined;
    try {
      await client.query("BEGIN");
      const active = await activePack(client, packId);
      validatePayload(active.bundle.schema, data);
      await validateCatalog(client, data, packId === "g01");
      const intakeRouting = usesFacilityRouting(active.bundle.manifest.adapter)
        ? await selectIntakeRoute(client, data.roomId, data.assetId)
        : undefined;
      const coordinator = intakeRouting
        ? undefined
        : (
            await client.query<{ subject_id: string }>(
              "SELECT subject_id FROM memberships WHERE enabled AND $1=ANY(roles) ORDER BY subject_id LIMIT 1",
              [packId === "g03" ? "safety_officer" : "coordinator"],
            )
          ).rows[0];
      if (!intakeRouting && !coordinator)
        fail(409, "NO_COORDINATOR", "Chưa có điều phối được cấp quyền.");
      if (usesSafetyTriage(active.bundle.manifest.adapter) !== !!safety)
        fail(
          400,
          "SAFETY_SCOPE_REQUIRED",
          "Chọn loại nguy cơ vật lý và xác nhận tình trạng khẩn trước khi gửi.",
        );
      if (priority && !intakeRouting)
        fail(400, "INVALID_PRIORITY", "Gói hiện tại chưa hỗ trợ mức ưu tiên.");
      if (relatedCaseId) {
        if (!intakeRouting)
          fail(
            400,
            "INVALID_RELATION",
            "Gói hiện tại chưa hỗ trợ báo tái phát.",
          );
        const related = (
          await client.query<CaseRow>(
            "SELECT * FROM cases WHERE id=$1 AND pack_id='g01' FOR SHARE",
            [relatedCaseId],
          )
        ).rows[0];
        if (
          !related ||
          !canReadCase(user, related, []) ||
          related.outcome !== "resolved" ||
          related.room_id !== data.roomId ||
          related.asset_id !== data.assetId
        )
          fail(
            400,
            "INVALID_RELATION",
            "Hồ sơ nguồn cần đã xử lý, cùng địa điểm và thuộc quyền xem.",
          );
      }
      const inserted = await createCaseRecord(client, {
        payload: data,
        equipmentType: equipmentType || null,
        pack: active,
        reporterId: user.id,
        coordinatorId: coordinator?.subject_id ?? null,
        intakeRouting,
        relatedCaseId,
        priority,
        safety,
        actorId: user.id,
        key: key.data,
        hash,
        requestId: res.locals.auditRequestId,
      });
      if (!inserted) {
        const old = (
          await client.query<CaseRow>(
            `${caseViewSelect} WHERE reporter_id=$1 AND idempotency_key=$2 AND pack_id=$3`,
            [user.id, key.data, packId],
          )
        ).rows[0]!;
        if (!canReadCase(user, old, []))
          fail(404, "NOT_FOUND", "Hồ sơ không thuộc quyền hiện hành.");
        if (old.request_hash !== hash)
          fail(
            409,
            "IDEMPOTENCY_CONFLICT",
            "Khóa gửi đã dùng với nội dung khác.",
          );
        await client.query("COMMIT");
        return res
          .status(old.sync_status === "ready" ? 200 : 202)
          .json({ item: view(old, user, []) });
      }
      row = inserted.row;
      commandId = inserted.commandId;
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await executeCommand(pool, workflow, commandId);
    row = (
      await pool.query<CaseRow>(`${caseViewSelect} WHERE id=$1`, [row.id])
    ).rows[0]!;
    return res.status(row.sync_status === "ready" ? 201 : 202).json({
      item: view(row, user, []),
      ...(row.sync_status !== "ready"
        ? {
            message:
              "Hồ sơ đã được lưu; hệ thống sẽ tự nối lại quy trình khi dịch vụ sẵn sàng.",
          }
        : {}),
    });
  });
  router.post("/cases/:id/actions", async (req, res) => {
    parseId(req.params.id);
    const parsed = actionSchema.safeParse(req.body);
    if (!parsed.success)
      fail(
        400,
        "INVALID_ACTION",
        "Dữ liệu thao tác thiếu hoặc không hợp lệ; lý do tối thiểu 5 ký tự, biện pháp/kết quả tối thiểu 5 ký tự.",
      );
    const input = parsed.data,
      user = res.locals.principal as Principal;
    const client = await pool.connect();
    let row: CaseRow,
      next: CaseRow,
      details: Record<string, unknown> = {},
      variables: Record<string, string | boolean> = {};
    let from: CaseStatus;
    let commandId: string | undefined;
    try {
      await client.query("BEGIN");
      const current = (
        await client.query<CaseRow>(
          "SELECT * FROM cases WHERE id=$1 FOR UPDATE",
          [req.params.id],
        )
      ).rows[0];
      const teams = await teamsFor(client, user);
      if (
        !current ||
        (current.pack_id || "g01") !== packId ||
        !canReadCase(user, current, teams)
      )
        fail(
          404,
          "NOT_FOUND",
          "Không tìm thấy hồ sơ hoặc bạn không có quyền xem.",
        );
      row = current;
      from = row.status;
      if (row.revision !== input.revision)
        fail(
          409,
          "STALE_REVISION",
          "Hồ sơ đã thay đổi. Làm mới trước khi thao tác tiếp.",
        );
      if (!caseActions(user, row, teams).includes(input.action))
        fail(
          403,
          "FORBIDDEN_ACTION",
          "Bạn không được thực hiện thao tác này ở bước hiện tại.",
        );
      next = { ...row, revision: row.revision + 1 };
      const facility =
        usesFacilityRouting(row.adapter) && row.pack_id === "g01";
      const versionedCosts = facility && row.adapter === "facility-v3";
      const safetyHandoff = packId === "g03" && row.adapter === "safety-v3";
      const workState: FacilityWork = { ...row.facility_work };
      if (facility) next.facility_work = workState;
      if (
        input.action === "claim_intake" ||
        input.action === "transfer_coordinator"
      ) {
        await requireRole(client, user.id, "coordinator");
        next.coordinator_id = user.id;
        details = {
          previousCoordinatorId: row.coordinator_id,
          coordinatorId: user.id,
          ...("reason" in input ? { reason: input.reason } : {}),
        };
      }
      if (input.action === "reassign_technician") {
        if (input.technicianId === row.approver_id)
          fail(
            400,
            "SELF_APPROVAL",
            "Người nghiệm thu không được nhận xử lý hồ sơ này.",
          );
        if (input.technicianId === row.technician_id)
          fail(400, "NO_ASSIGNMENT_CHANGE", "Hãy chọn kỹ thuật viên khác.");
        await requireRole(
          client,
          input.technicianId,
          safetyHandoff ? "safety_officer" : "technician",
        );
        if (
          row.team_id &&
          !(
            await client.query(
              "SELECT 1 FROM team_members WHERE team_id=$1 AND subject_id=$2",
              [row.team_id, input.technicianId],
            )
          ).rowCount
        )
          fail(400, "OUTSIDE_TEAM", "Kỹ thuật viên không thuộc tổ đang xử lý.");
        next.technician_id = input.technicianId;
        if (workState.wait)
          workState.wait = { ...workState.wait, ownerId: input.technicianId };
        details = {
          previousTechnicianId: row.technician_id,
          technicianId: input.technicianId,
          reason: input.reason,
        };
      }
      if (input.action === "replace_approver") {
        if (input.approverId === row.technician_id)
          fail(400, "SELF_APPROVAL", "Người xử lý không được tự nghiệm thu.");
        if (input.approverId === row.approver_id)
          fail(400, "NO_ASSIGNMENT_CHANGE", "Hãy chọn người nghiệm thu khác.");
        await requireRole(
          client,
          input.approverId,
          safetyHandoff ? "safety_officer" : "approver",
        );
        const estimate =
          row.adapter === "facility-v3" && row.status === "budget_review"
            ? latestEstimate(workState)
            : undefined;
        if (
          estimate &&
          hasBudgetReviewerConflict(workState, estimate, input.approverId)
        )
          fail(
            400,
            "SELF_APPROVAL",
            "Chọn người khác người lập dự toán và người ghi chi phí thực tế liên quan.",
          );
        if (estimate && !budgetAuthority(input.approverId, estimate.amount))
          fail(
            400,
            "APPROVAL_LIMIT_EXCEEDED",
            "Chọn người có hạn mức đủ cho dự toán đang chờ.",
          );
        if (
          row.team_id &&
          !row.technician_id &&
          !(
            await client.query(
              "SELECT 1 FROM team_members tm JOIN memberships m ON m.subject_id=tm.subject_id WHERE tm.team_id=$1 AND m.enabled AND 'technician'=ANY(m.roles) AND m.subject_id<>$2",
              [row.team_id, input.approverId],
            )
          ).rowCount
        )
          fail(
            409,
            "TEAM_UNAVAILABLE",
            "Nhóm cần một kỹ thuật viên khác người nghiệm thu.",
          );
        next.approver_id = input.approverId;
        details = {
          previousApproverId: row.approver_id,
          approverId: input.approverId,
          reason: input.reason,
        };
      }
      if (
        safetyHandoff &&
        (input.action === "reassign_technician" ||
          input.action === "replace_approver")
      ) {
        await requireRole(client, user.id, "safety_officer");
        next.access_ids = [
          ...new Set([
            next.reporter_id,
            next.coordinator_id!,
            next.technician_id!,
            next.approver_id!,
          ]),
        ];
      }
      if (
        input.action === "reject" ||
        input.action === "withdraw" ||
        input.action === "mark_duplicate"
      ) {
        if (input.action === "mark_duplicate") {
          const other = (
            await client.query<CaseRow>(
              "SELECT * FROM cases WHERE id=$1 AND pack_id='g01' FOR SHARE",
              [input.relatedCaseId],
            )
          ).rows[0];
          if (
            !other ||
            other.id === row.id ||
            !canReadCase(user, other, teams) ||
            other.room_id !== row.room_id ||
            other.asset_id !== row.asset_id ||
            other.sync_status !== "ready" ||
            (other.outcome && other.outcome !== "resolved")
          )
            fail(
              400,
              "INVALID_RELATION",
              "Hãy chọn hồ sơ gốc cùng thiết bị/phòng trong quyền xem.",
            );
          next.related_case_id = other.id;
        }
        next.status = "closed";
        next.outcome =
          input.action === "reject"
            ? "rejected"
            : input.action === "withdraw"
              ? "withdrawn"
              : "duplicate";
        next.decision_by = user.id;
        variables.closureOutcome = next.outcome;
        details = { reason: input.reason, outcome: next.outcome };
      }
      if (input.action === "save_diagnosis") {
        workState.diagnosis = input.diagnosis;
        details = { diagnosis: input.diagnosis };
      }
      if (input.action === "wait_work") {
        if (new Date(input.reviewAt).getTime() <= Date.now())
          fail(400, "INVALID_REVIEW_DATE", "Ngày xem lại phải ở tương lai.");
        workState.wait = {
          blocker: input.blocker,
          reason: input.reason,
          reviewAt: input.reviewAt,
          ownerId: user.id,
        };
        details = { ...workState.wait };
      }
      if (input.action === "resume_work") {
        details = {
          reason: input.reason,
          previousBlocker: workState.wait?.blocker,
        };
        delete workState.wait;
      }
      if (input.action === "record_actual_cost") {
        const actual = recordActualCost(
          workState,
          {
            amount: input.amount,
            reason: input.reason,
            scopeChanged: input.scopeChanged,
          },
          user.id,
          new Date().toISOString(),
        );
        details = {
          actual,
          currency: "VND",
          approvalRequired: !hasCurrentCostApproval(workState),
        };
      }
      if (input.action === "close_without_repair") {
        next.status = "closed";
        next.outcome = "unresolved";
        next.decision_by = user.id;
        variables.closureOutcome = "unresolved";
        details = {
          reason: input.reason,
          outcome: "unresolved",
          estimateRevision: latestEstimate(workState)?.revision,
        };
      }
      if (input.action === "request_budget") {
        if (
          !(versionedCosts
            ? needsCostApproval(workState)
            : requiresBudget(workState)) ||
          !workState.diagnosis ||
          !row.approver_id ||
          row.approver_id === user.id
        )
          fail(
            409,
            "BUDGET_NOT_READY",
            "Ghi chẩn đoán và chọn người duyệt phù hợp trước khi gửi dự toán.",
          );
        const at = new Date().toISOString();
        if (versionedCosts) {
          if (!input.scope)
            fail(
              400,
              "ESTIMATE_SCOPE_REQUIRED",
              "Ghi phạm vi công việc và hạng mục chi phí của dự toán.",
            );
          const estimate = requestEstimate(
            workState,
            { amount: input.amount, reason: input.reason, scope: input.scope },
            user.id,
            at,
          );
          details = { estimate, currency: "VND" };
        } else {
          await requireRole(client, row.approver_id, "approver");
          if (input.scope !== undefined)
            fail(
              400,
              "LEGACY_BUDGET_FORMAT",
              "Hồ sơ này dùng định dạng dự toán của gói cũ.",
            );
          workState.budget = {
            status: "requested",
            amount: input.amount,
            reason: input.reason,
            requestedBy: user.id,
            requestedAt: at,
          };
          details = {
            amount: input.amount,
            reason: input.reason,
            currency: "VND",
          };
        }
        next.status = "budget_review";
        variables.budgetRequested = true;
      }
      if (
        input.action === "approve_budget" ||
        input.action === "reject_budget"
      ) {
        const status =
            input.action === "approve_budget" ? "approved" : "rejected",
          at = new Date().toISOString();
        if (versionedCosts) {
          await requireRole(client, user.id, "approver");
          const decision = decideEstimate(
            workState,
            status,
            input.estimateRevision,
            input.estimateHash,
            input.reason,
            user.id,
            at,
          );
          details = { decision, currency: "VND" };
        } else {
          if (
            input.estimateRevision !== undefined ||
            input.estimateHash !== undefined
          )
            fail(
              400,
              "LEGACY_BUDGET_FORMAT",
              "Hồ sơ này dùng định dạng duyệt của gói cũ.",
            );
          if (
            workState.budget?.status !== "requested" ||
            workState.budget.requestedBy === user.id
          )
            fail(
              409,
              "BUDGET_NOT_READY",
              "Dự toán không ở bước duyệt hoặc do chính bạn lập.",
            );
          workState.budget = {
            ...workState.budget,
            status,
            decisionBy: user.id,
            decisionAt: at,
            decisionReason: input.reason,
          };
          details = {
            amount: workState.budget.amount,
            reason: input.reason,
            currency: "VND",
          };
        }
        next.status = "in_progress";
        variables.budgetRequested = false;
      }
      if (input.action === "triage_safety") {
        if (!row.safety_details)
          fail(
            409,
            "SAFETY_SCOPE_REQUIRED",
            "Hồ sơ chưa có phân loại nguy cơ vật lý.",
          );
        if (
          (row.safety_details.intake.immediate ||
            input.triage.severity === "urgent") &&
          (input.triage.severity !== "urgent" || !input.triage.referred)
        )
          fail(
            400,
            "SAFETY_REFERRAL_REQUIRED",
            "Nguy cơ khẩn cần ghi mức khẩn và xác nhận đã liên hệ đầu mối trực.",
          );
        next.safety_details = {
          ...row.safety_details,
          triage: {
            ...input.triage,
            actorId: user.id,
            recordedAt: new Date().toISOString(),
          },
        };
        details = {
          severity: input.triage.severity,
          referred: input.triage.referred,
        };
      }
      if (input.action === "set_priority") {
        next.priority = input.priority;
        if (!row.first_response_at && !row.facility_sla)
          next.response_due_at = responseDeadline(
            new Date(row.created_at),
            responsePolicy.parse(row.response_policy),
            input.priority,
          );
        details = {
          reason: input.reason,
          priority: input.priority,
          previousPriority: row.priority,
          responseDueAt: next.response_due_at,
        };
      }
      if (
        facility &&
        !row.first_response_at &&
        ["accept", "return_info", "reject", "mark_duplicate"].includes(
          input.action,
        )
      )
        next.first_response_at = new Date().toISOString();
      if (input.action === "confirm") {
        next.status = "in_progress";
        variables.confirmed = true;
      }
      if (input.action === "dismiss") {
        next.status = "closed";
        next.outcome = "dismissed";
        variables.confirmed = false;
        next.decision_by = user.id;
        details = { reason: input.reason };
      }
      if (input.action === "resolve") {
        details = {
          reason: input.reason,
          measures: input.measures,
          result: input.result,
          evidence: await requireCleanEvidence(client, row),
        };
        next.measures = input.measures;
        next.result = input.result;
        next.status = "closed";
        next.outcome = "resolved";
        next.decision_by = user.id;
      }
      if (input.action === "accept") {
        next.status = "assignment";
        variables.verified = true;
      }
      if (input.action === "return_info") {
        next.status = "supplement";
        variables.verified = false;
        details = { reason: input.reason };
      }
      if (input.action === "resubmit") {
        validatePayload((row as any).schema_snapshot, {
          title: input.title,
          roomId: input.roomId,
          assetId: input.assetId || null,
          description: input.description,
        });
        await validateCatalog(
          client,
          input,
          packId === "g01" &&
            (input.roomId !== row.room_id ||
              (input.assetId || null) !== row.asset_id),
        );
        next.status = "verification";
        next.title = input.title;
        next.room_id = input.roomId;
        next.asset_id = input.assetId || null;
        next.description = input.description;
        next.equipment_type = input.equipmentType === undefined ? row.equipment_type : input.equipmentType || null;
        if (usesSafetyTriage(row.adapter) && row.safety_details)
          next.safety_details = { intake: row.safety_details.intake };
        const intakeRouting = usesFacilityRouting(row.adapter)
          ? await selectIntakeRoute(client, next.room_id, next.asset_id)
          : undefined;
        if (intakeRouting) {
          next.intake_team_id = intakeRouting.teamId;
          if (row.intake_team_id !== next.intake_team_id) {
            next.coordinator_id = null;
            variables.coordinator = "";
          }
        }
        details = {
          title: input.title,
          roomId: input.roomId,
          assetId: input.assetId || null,
          description: input.description,
          intakeRouting,
          equipmentType: next.equipment_type,
        };
      }
      if (input.action === "assign") {
        if (packId === "g03" && input.teamId)
          fail(
            400,
            "RESTRICTED_ASSIGNMENT",
            "G03 chỉ giao người được ủy quyền ở bản này.",
          );
        if (Boolean(input.technicianId) === Boolean(input.teamId))
          fail(
            400,
            "INVALID_ASSIGNMENT",
            "Chọn một người hoặc một nhóm xử lý.",
          );
        if (new Date(input.dueAt).getTime() <= Date.now())
          fail(400, "INVALID_DEADLINE", "Hạn hoàn thành phải ở tương lai.");
        await requireRole(
          client,
          input.approverId,
          packId === "g03" ? "safety_officer" : "approver",
        );
        if (input.technicianId) {
          await requireRole(
            client,
            input.technicianId,
            packId === "g03" ? "safety_officer" : "technician",
          );
          if (input.approverId === input.technicianId)
            fail(400, "SELF_APPROVAL", "Người xử lý không được tự nghiệm thu.");
        }
        if (
          input.teamId &&
          !(
            await client.query(
              "SELECT 1 FROM team_members tm JOIN memberships m ON m.subject_id=tm.subject_id WHERE tm.team_id=$1 AND m.enabled AND 'technician'=ANY(m.roles) AND m.subject_id<>$2",
              [input.teamId, input.approverId],
            )
          ).rowCount
        )
          fail(
            409,
            "TEAM_UNAVAILABLE",
            "Nhóm chưa có kỹ thuật viên hợp lệ khác người nghiệm thu.",
          );
        next.status = "assigned";
        if (facility) workState.mode = input.repairMode || "internal";
        next.technician_id = input.technicianId || null;
        next.team_id = input.teamId || null;
        next.approver_id = input.approverId;
        if (packId === "g03")
          next.access_ids = [
            ...new Set([
              row.reporter_id,
              row.coordinator_id!,
              input.technicianId!,
              input.approverId,
            ]),
          ];
        next.due_at = new Date(input.dueAt).toISOString();
        variables = {
          technician: next.technician_id || "",
          team: next.team_id || "",
          approver: input.approverId,
          dueAt: next.due_at,
        };
        details = {
          technicianId: next.technician_id,
          teamId: next.team_id,
          approverId: input.approverId,
          dueAt: next.due_at,
        };
      }
      if (input.action === "receive") {
        if (row.approver_id === user.id)
          fail(
            403,
            "SELF_APPROVAL",
            "Người nghiệm thu không được nhận xử lý hồ sơ này.",
          );
        next.status = "in_progress";
        next.technician_id = user.id;
        variables.technician = user.id;
        details = { technicianId: user.id };
      }
      if (input.action === "save_work" || input.action === "submit") {
        next.measures = input.measures;
        next.result = input.result;
        details = { measures: input.measures, result: input.result };
        if (
          !facility &&
          input.action === "save_work" &&
          (input.measures.length < 5 || input.result.length < 5)
        )
          fail(
            400,
            "INVALID_ACTION",
            "Biện pháp và kết quả cần ít nhất 5 ký tự.",
          );
        if (input.action === "submit") {
          if (facility && !workState.diagnosis)
            fail(
              409,
              "DIAGNOSIS_REQUIRED",
              "Ghi chẩn đoán trước khi gửi nghiệm thu.",
            );
          if (versionedCosts) {
            if (!hasCurrentCostApproval(workState))
              fail(
                409,
                "COST_APPROVAL_REQUIRED",
                "Chi phí hiện tại cần được duyệt trước khi gửi nghiệm thu.",
              );
            const actual = latestActual(workState),
              estimate = latestEstimate(workState);
            if (requiresBudget(workState) && !actual)
              fail(
                409,
                "ACTUAL_COST_REQUIRED",
                "Ghi chi phí thực tế trước khi gửi nghiệm thu.",
              );
            details.costVerification = {
              estimateRevision: estimate?.revision ?? null,
              estimateHash: estimate?.hash ?? null,
              actualRevision: actual?.revision ?? null,
              actualHash: actual?.hash ?? null,
            };
          }
          if (facility) variables.budgetRequested = false;
          if (!row.approver_id)
            fail(409, "NO_APPROVER", "Chưa có người nghiệm thu.");
          await requireRole(
            client,
            row.approver_id,
            packId === "g03" ? "safety_officer" : "approver",
          );
          const evidence = await requireCleanEvidence(client, row);
          details.evidence = evidence;
          next.status = "acceptance";
        }
      }
      if (input.action === "return_work") {
        next.status = "in_progress";
        variables.approved = false;
        details = { reason: input.reason };
      }
      if (input.action === "approve") {
        if (facility) {
          if (!input.acceptance)
            fail(
              400,
              "ACCEPTANCE_REQUIRED",
              "Ghi kết quả kiểm tra chức năng và đơn vị nhận bàn giao.",
            );
          workState.acceptance = input.acceptance;
          details = { ...input.acceptance };
        }
        next.status = "closed";
        next.outcome = "resolved";
        variables.approved = true;
        next.decision_by = user.id;
      }
      if (row.facility_sla) {
        const previous = row.facility_sla;
        const updated = advanceSla(previous, new Date().toISOString(), {
          priority: next.priority ?? previous.priority,
          firstResponseAt: next.first_response_at
            ? new Date(next.first_response_at).toISOString()
            : undefined,
          waitReason: workState.wait?.blocker,
        });
        next.facility_sla = updated;
        next.response_due_at = updated.responseDueAt;
        if (
          input.action === "set_priority" ||
          input.action === "wait_work" ||
          input.action === "resume_work"
        )
          details = {
            ...details,
            sla: {
              policyRevision: updated.policyRevision,
              previousResponseDueAt: previous.responseDueAt,
              responseDueAt: updated.responseDueAt,
              previousResolutionDueAt: previous.resolutionDueAt,
              resolutionDueAt: updated.resolutionDueAt,
              responseBreachedAt: updated.responseBreachedAt ?? null,
              resolutionBreachedAt: updated.resolutionBreachedAt ?? null,
              paused: updated.resolutionDueAt === null,
            },
          };
      }
      try {
        await checkEngine(workflow, row);
      } catch (error) {
        // A proven mismatch is rejected. An unavailable engine must not discard
        // an otherwise valid request: the durable executor checks it on recovery.
        if (error instanceof HttpError) throw error;
      }
      details.requestId = res.locals.auditRequestId;
      // Commit the full command atomically with its pending projection before sending it.
      await client.query(
        "UPDATE cases SET sync_status='pending',revision=$2,updated_at=now() WHERE id=$1",
        [row.id, next.revision],
      );
      if (
        [
          "save_work",
          "save_diagnosis",
          "record_actual_cost",
          "wait_work",
          "resume_work",
          "set_priority",
          "triage_safety",
        ].includes(input.action)
      ) {
        const saved = (
          await client.query<CaseRow>(
            "UPDATE cases SET measures=$2,result=$3,facility_work=$4,priority=$5,response_due_at=$6,safety_details=$7,facility_sla=$8,sync_status='ready' WHERE id=$1 RETURNING *",
            [
              row.id,
              next.measures,
              next.result,
              JSON.stringify(next.facility_work || {}),
              next.priority,
              next.response_due_at,
              next.safety_details ? JSON.stringify(next.safety_details) : null,
              next.facility_sla ?? null,
            ],
          )
        ).rows[0]!;
        await event(client, saved, user.id, input.action, from, details);
        await client.query("COMMIT");
        return res.json({ item: view(saved, user, teams) });
      }
      commandId = await enqueueCommand(
        client,
        row,
        user.id,
        input.action,
        from,
        next,
        variables,
        details,
      );
      await event(
        client,
        { ...row, revision: next.revision },
        user.id,
        "action_requested",
        from,
        { ...details, action: input.action, commandId },
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    await executeCommand(pool, workflow, commandId);
    const saved = (
      await pool.query<CaseRow>(`${caseViewSelect} WHERE id=$1`, [row.id])
    ).rows[0]!;
    res.status(saved.sync_status === "ready" ? 200 : 202).json({
      item: view(saved, user, await teamsFor(pool, user)),
      ...(saved.sync_status !== "ready"
        ? {
            message:
              "Thao tác đã được lưu, đang tự đối soát. Làm mới để xem kết quả; không cần gửi lại.",
          }
        : {}),
    });
  });
  return router;
}
