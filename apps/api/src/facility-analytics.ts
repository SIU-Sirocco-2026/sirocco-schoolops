// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { HttpError } from "./errors.js";
import type { Principal } from "./auth.js";
import { caseScopeSql, steps, type CaseStatus } from "./g01-policy.js";

const minute = 60000,
  day = 24 * 60 * minute,
  offset = 7 * 60 * minute;
const date = z.iso.date();
const range = z.object({
  from: date.optional(),
  to: date.optional(),
  asOf: z.iso.datetime({ offset: true }).optional(),
});
const minimumStepCases = 5;
const outcomeKeys = [
  "resolved",
  "rejected",
  "withdrawn",
  "duplicate",
  "unresolved",
] as const;
const stepKeys = Object.keys(steps).filter((s) => s !== "closed") as Exclude<
  CaseStatus,
  "closed"
>[];
const metricKeys = [
  "firstResponse",
  "timeToResolution",
  "rework",
  "recurrence",
  "impactDuration",
  "waiting",
  "outcome:open",
  ...outcomeKeys.map((s) => "outcome:" + s),
  ...stepKeys.map((s) => "step:" + s),
];
const detail = range
  .extend({
    metric: z.string().refine((key) => metricKeys.includes(key)),
    page: z.coerce.number().int().min(1).max(401).default(1),
  })
  .strict();

type Time = string | Date;
export type AnalyticsCase = {
  id: string;
  code: string;
  title: string;
  status: string;
  created_at: Time;
  first_response_at: Time | null;
  closed_at: Time | null;
  outcome: string | null;
  recurrence: boolean;
  updated_at?: Time;
  current_wait?: unknown;
};
export type AnalyticsEvent = {
  case_id: string;
  action: string;
  from_status: string | null;
  to_status: string;
  created_at: Time;
  details?: unknown;
};
export type AnalyticsImpact = {
  case_id: string;
  incident_id: string;
  room_id: string;
  asset_id: string | null;
  confirmed_start_at: Time | null;
  confirmed_end_at: Time | null;
  restored_at: Time | null;
};
function millis(value: Time | null | undefined) {
  return value ? new Date(value).getTime() : NaN;
}
function elapsed(
  a: Time | null | undefined,
  b: Time | null | undefined,
  cutoff: number,
) {
  const from = millis(a),
    to = millis(b);
  return Number.isFinite(from) &&
    Number.isFinite(to) &&
    to >= from &&
    to <= cutoff
    ? (to - from) / minute
    : null;
}
function durationSummary(
  values: number[],
  eligible: number,
  sufficient = values.length > 0,
) {
  const sorted = [...values].sort((a, b) => a - b);
  const samples = sorted.length;
  return {
    eligible,
    samples,
    missing: eligible - samples,
    meanMinutes: sufficient
      ? sorted.reduce((sum, n) => sum + n, 0) / samples
      : null,
    p50Minutes: sufficient ? sorted[Math.ceil(samples * 0.5) - 1] : null,
    p95Minutes: sufficient ? sorted[Math.ceil(samples * 0.95) - 1] : null,
  };
}
function mergeIntervals(intervals: [number, number][]) {
  const sorted = [...intervals].sort(([a], [b]) => a - b);
  let total = 0,
    end = -Infinity;
  for (const [from, to] of sorted) {
    total += Math.max(0, to - Math.max(from, end));
    end = Math.max(end, to);
  }
  return total / minute;
}

const waitDetails = z.object({
  blocker: z.string().optional(),
  reason: z.string().optional(),
  ownerId: z.uuid().optional(),
  reviewAt: z.iso.datetime({ offset: true }).optional(),
});
const newWaitOwner = z.object({ technicianId: z.uuid() });

function waitingSnapshot(
  row: AnalyticsCase,
  events: AnalyticsEvent[],
  cutoff: number,
) {
  let details: unknown;
  let startedAt: Time | null = null;
  let hasWaitHistory = false;
  let waiting = false;
  let reassignedOwner: string | undefined;
  for (const event of events) {
    if (event.action === "wait_work") {
      hasWaitHistory = true;
      waiting = true;
      details = event.details;
      startedAt = event.created_at;
      reassignedOwner = undefined;
    }
    if (event.action === "resume_work") {
      hasWaitHistory = true;
      waiting = false;
    }
    if (waiting && event.action === "reassign_technician")
      reassignedOwner =
        newWaitOwner.safeParse(event.details).data?.technicianId ?? reassignedOwner;
  }
  if (!hasWaitHistory && row.current_wait && millis(row.updated_at) <= cutoff) {
    waiting = true;
    details = row.current_wait;
  }
  if (!waiting) return;
  const wait = waitDetails.safeParse(details).data;
  const reviewAt = wait?.reviewAt ?? null;
  return {
    blocker: wait?.blocker ?? null,
    reason: wait?.reason ?? null,
    ownerId: reassignedOwner ?? wait?.ownerId ?? null,
    reviewAt,
    ageMinutes:
      millis(startedAt) >= millis(row.created_at)
        ? elapsed(startedAt, new Date(cutoff), cutoff)
        : null,
    overdueReview: reviewAt ? millis(reviewAt) <= cutoff : null,
  };
}

export function calculateFacilityAnalytics(
  cases: AnalyticsCase[],
  events: AnalyticsEvent[],
  impacts: AnalyticsImpact[],
  asOf: Time,
) {
  const cutoff = millis(asOf);
  const members = new Map<string, Set<string>>();
  const waiting = new Map<
    string,
    NonNullable<ReturnType<typeof waitingSnapshot>>
  >();
  let overdueReview = 0;
  let missingWaitStart = 0;
  function include(metric: string, id: string) {
    if (!members.has(metric)) members.set(metric, new Set());
    members.get(metric)!.add(id);
  }
  const caseEvents = new Map<string, AnalyticsEvent[]>();
  for (const event of events)
    if (millis(event.created_at) <= cutoff) {
      if (!caseEvents.has(event.case_id)) caseEvents.set(event.case_id, []);
      caseEvents.get(event.case_id)!.push(event);
    }
  const first: number[] = [],
    resolution: number[] = [];
  const transitions = Object.fromEntries(
    stepKeys.map((key) => [key, { eligible: 0, values: [] as number[] }]),
  ) as Record<
    Exclude<CaseStatus, "closed">,
    { eligible: number; values: number[] }
  >;
  const outcomes: Record<string, number> = Object.fromEntries(
    ["open", ...outcomeKeys].map((s) => [s, 0]),
  );
  let reworkEligible = 0,
    reworked = 0,
    reworkCycles = 0,
    recurrences = 0,
    incompleteTimelines = 0;
  for (const row of cases) {
    const response = elapsed(row.created_at, row.first_response_at, cutoff);
    if (response !== null) {
      first.push(response);
      include("firstResponse", row.id);
    }
    const close = elapsed(row.created_at, row.closed_at, cutoff);
    const closed =
      row.status === "closed" &&
      (!row.closed_at || millis(row.closed_at) <= cutoff);
    const outcome =
      closed && row.outcome && outcomeKeys.some((key) => key === row.outcome)
        ? row.outcome
        : "open";
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
    include("outcome:" + outcome, row.id);
    const history = caseEvents.get(row.id) ?? [];
    if (outcome === "open") {
      const snapshot = waitingSnapshot(row, history, cutoff);
      if (snapshot) {
        waiting.set(row.id, snapshot);
        include("waiting", row.id);
        if (snapshot.overdueReview) overdueReview++;
        if (snapshot.ageMinutes === null) missingWaitStart++;
      }
    }
    if (outcome === "resolved" && close !== null) {
      resolution.push(close);
      include("timeToResolution", row.id);
    }
    if (row.recurrence) {
      recurrences++;
      include("recurrence", row.id);
    }
    let step: Exclude<CaseStatus, "closed"> = "verification",
      entered: Time = row.created_at,
      cycles = 0,
      acceptance = false,
      complete = false,
      broken = false;
    transitions[step].eligible++;
    for (const event of history) {
      if (!event.from_status || event.from_status === event.to_status) continue;
      if (
        complete ||
        event.from_status !== step ||
        !Object.hasOwn(steps, event.to_status)
      ) {
        broken = true;
        break;
      }
      const wait = elapsed(entered, event.created_at, cutoff);
      if (wait === null) {
        broken = true;
        break;
      }
      transitions[step].values.push(wait);
      include("step:" + step, row.id);
      if (
        event.action === "return_work" &&
        step === "acceptance" &&
        event.to_status === "in_progress"
      )
        cycles++;
      if (event.to_status === "closed") {
        complete = true;
        continue;
      }
      step = event.to_status as Exclude<CaseStatus, "closed">;
      entered = event.created_at;
      transitions[step].eligible++;
      acceptance ||= step === "acceptance";
    }
    if (broken || (outcome !== "open" && !complete)) incompleteTimelines++;
    else if (acceptance) {
      reworkEligible++;
      if (cycles) {
        reworked++;
        reworkCycles += cycles;
        include("rework", row.id);
      }
    }
  }
  const groups = new Map<string, AnalyticsImpact[]>();
  for (const impact of impacts) {
    const key = JSON.stringify([
      impact.incident_id,
      impact.room_id,
      impact.asset_id,
    ]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(impact);
  }
  const measured: number[] = [];
  for (const rows of groups.values()) {
    if (
      rows.some(
        (row) =>
          elapsed(row.confirmed_start_at, row.confirmed_end_at, cutoff) ===
            null || !(millis(row.restored_at) <= cutoff),
      )
    )
      continue;
    measured.push(
      mergeIntervals(
        rows.map((row) => [
          millis(row.confirmed_start_at),
          millis(row.confirmed_end_at),
        ]),
      ),
    );
    for (const row of rows) include("impactDuration", row.case_id);
  }
  return {
    members,
    waiting,
    summary: {
      total: cases.length,
      firstResponse: durationSummary(first, cases.length),
      timeToResolution: durationSummary(resolution, outcomes.resolved ?? 0),
      outcomes,
      stepWait: Object.fromEntries(
        stepKeys.map((key) => {
          const { values, eligible } = transitions[key];
          const sampleCases = members.get("step:" + key)?.size ?? 0;
          return [
            key,
            {
              ...durationSummary(values, eligible, sampleCases >= minimumStepCases),
              sampleCases,
              minimumSampleCases: minimumStepCases,
            },
          ];
        }),
      ),
      rework: {
        eligible: reworkEligible,
        cases: reworked,
        cycles: reworkCycles,
        rate: reworkEligible ? reworked / reworkEligible : null,
      },
      recurrence: {
        eligible: cases.length,
        cases: recurrences,
        rate: cases.length ? recurrences / cases.length : null,
      },
      impactDuration: durationSummary(measured, groups.size),
      waiting: { cases: waiting.size, overdueReview, missingStart: missingWaitStart },
      incompleteTimelines,
    },
  };
}

const definitions = {
  population:
    "Hồ sơ G01 theo ngày tạo tại Việt Nam và quyền hiện tại. Loại hồ sơ lưu trữ và bộ ca kỹ thuật.",
  firstResponse:
    "Phút thực từ tạo hồ sơ đến phản hồi đầu tiên đã ghi. Thiếu mốc được đếm riêng.",
  timeToResolution:
    "Phút thực từ tạo đến đóng với kết quả đã xử lý. Kết quả đóng khác có bộ đếm riêng.",
  stepWait:
    "Đo phút thực từ lúc vào đến lúc rời bước. Chỉ hiện thống kê thời gian khi có mốc đo từ ít nhất " +
    minimumStepCases +
    " hồ sơ khác nhau. Số lượt đo và hồ sơ nguồn vẫn truy được.",
  rework:
    "Tỷ lệ hồ sơ có lần trả làm lại trong nhóm đã tới nghiệm thu và có chuỗi sự kiện đủ để đọc.",
  recurrence:
    "Hồ sơ mới liên kết chủ động với một hồ sơ đã xử lý trước thời điểm báo lại. Đây là số liên kết được ghi nhận.",
  waiting:
    "Hồ sơ đang chờ tại mốc chốt trong nhóm theo ngày tạo. Tuổi chờ là phút thực từ lần bắt đầu chờ hiện hành. Hồ sơ thiếu mốc bắt đầu được đếm riêng.",
  impactDuration:
    "Phút đã xác nhận theo sự cố gốc và phạm vi phòng hoặc thiết bị. Gộp khoảng thời gian trùng nhau. Nhóm thiếu mốc không được đo.",
};
function queryRange(input: z.infer<typeof range>) {
  const now = Date.now();
  const localToday = new Date(now + offset).toISOString().slice(0, 10);
  const to = input.to ?? localToday;
  const from =
    input.from ?? new Date(millis(to) - 29 * day).toISOString().slice(0, 10);
  const start = millis(from) - offset,
    end = millis(to) - offset + day;
  const asOf = input.asOf ? millis(input.asOf) : now;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start >= end ||
    end - start > 366 * day ||
    asOf > now ||
    asOf < start
  )
    throw new HttpError(
      400,
      "INVALID_REPORT_PERIOD",
      "Chọn kỳ tối đa 366 ngày và mốc xem trong khoảng hợp lệ.",
    );
  return {
    from,
    to,
    zone: "Asia/Ho_Chi_Minh",
    asOf: new Date(asOf).toISOString(),
    start: new Date(start),
    end: new Date(Math.min(end, asOf)),
  };
}
async function readAnalytics(
  pool: pg.Pool,
  user: Principal,
  input: z.infer<typeof range>,
  includeWaitOwners = false,
) {
  const period = queryRange(input),
    db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const teams = (
      await db.query<{ team_id: string }>(
        "SELECT team_id FROM team_members WHERE subject_id=$1",
        [user.id],
      )
    ).rows.map((row) => row.team_id);
    const params = [user.id, user.roles, teams, period.start, period.end];
    const accessible =
      " WHERE " +
      caseScopeSql +
      " AND pack_id='g01' AND created_at >= $4 AND created_at < $5 ";
    const eligible =
      " AND archived_at IS NULL AND coalesce(reference_batch_id,'') NOT LIKE 'technical-%' ";
    const result = await db.query<AnalyticsCase>(
      "SELECT id,code,title,status,created_at,updated_at,facility_work->'wait' AS current_wait,first_response_at,closed_at,outcome,(outcome IS DISTINCT FROM 'duplicate' AND EXISTS(SELECT 1 FROM cases original WHERE original.id=cases.related_case_id AND original.pack_id='g01' AND original.outcome='resolved' AND original.closed_at<=cases.created_at)) AS recurrence FROM cases" +
        accessible +
        eligible +
        " ORDER BY created_at DESC,id LIMIT 10001",
      params,
    );
    if (result.rows.length > 10000)
      throw new HttpError(
        422,
        "REPORT_RANGE_TOO_LARGE",
        "Kỳ có hơn 10.000 hồ sơ trong quyền xem. Hãy chọn khoảng ngắn hơn.",
      );
    const excluded = (
      await db.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM cases" +
          accessible +
          " AND (archived_at IS NOT NULL OR coalesce(reference_batch_id,'') LIKE 'technical-%')",
        params,
      )
    ).rows[0]!.count;
    const ids = result.rows.map((row) => row.id);
    const events = (
      await db.query<AnalyticsEvent>(
        "SELECT case_id,action,from_status,to_status,created_at,CASE WHEN action IN ('wait_work','reassign_technician') THEN details END AS details FROM case_events WHERE case_id=ANY($1::uuid[]) AND created_at<=$2 ORDER BY case_id,id",
        [ids, period.asOf],
      )
    ).rows;
    const impacts = (
      await db.query<AnalyticsImpact>(
        "WITH RECURSIVE lineage AS (SELECT i.id,i.case_id,c.id AS root,c.related_case_id AS parent,c.outcome,ARRAY[c.id] AS path FROM facility_usage_impacts i JOIN cases c ON c.id=i.case_id WHERE i.case_id=ANY($1::uuid[]) AND i.confirmed_at<=$2" +
          " UNION ALL SELECT l.id,l.case_id,c.id,c.related_case_id,c.outcome,l.path||c.id FROM lineage l JOIN cases c ON c.id=l.parent AND c.pack_id='g01' AND c.closed_at<=$2 WHERE l.outcome='duplicate' AND NOT c.id=ANY(l.path))," +
          " canonical AS (SELECT DISTINCT ON(id) id,root FROM lineage ORDER BY id,cardinality(path) DESC)" +
          " SELECT i.case_id,c.root AS incident_id,i.room_id,i.asset_id,i.confirmed_start_at,i.confirmed_end_at,i.restored_at FROM canonical c JOIN facility_usage_impacts i ON i.id=c.id",
        [ids, period.asOf],
      )
    ).rows;
    const calculated = calculateFacilityAnalytics(
      result.rows,
      events,
      impacts,
      period.asOf,
    );
    const owners = new Map<string, string>();
    if (includeWaitOwners && calculated.waiting.size) {
      const ownerIds = [
        ...new Set(
          [...calculated.waiting.values()].flatMap((wait) =>
            wait.ownerId ? [wait.ownerId] : [],
          ),
        ),
      ];
      const roster = await db.query<{ subject_id: string; display_name: string }>(
        "SELECT subject_id,display_name FROM memberships WHERE subject_id=ANY($1::uuid[])",
        [ownerIds],
      );
      for (const owner of roster.rows) owners.set(owner.subject_id, owner.display_name);
    }
    await db.query("COMMIT");
    return {
      rows: result.rows,
      owners,
      ...calculated,
      period: {
        from: period.from,
        to: period.to,
        asOf: period.asOf,
        zone: period.zone,
      },
      excluded,
    };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
export function facilityAnalyticsRouter(pool: pg.Pool) {
  const router = Router();
  router.get("/analytics", async (req, res) => {
    const result = await readAnalytics(
      pool,
      res.locals.principal,
      range.strict().parse(req.query),
    );
    res.json({
      packId: "g01",
      dataSource: "schoolops-audit",
      period: result.period,
      excluded: result.excluded,
      definitions,
      ...result.summary,
    });
  });
  router.get("/analytics/cases", async (req, res) => {
    const input = detail.parse(req.query);
    const result = await readAnalytics(
      pool,
      res.locals.principal,
      input,
      input.metric === "waiting",
    );
    const members = result.members.get(input.metric);
    const matching = result.rows.filter((row) => members?.has(row.id));
    res.json({
      metric: input.metric,
      period: result.period,
      total: matching.length,
      page: input.page,
      items: matching
        .slice((input.page - 1) * 25, input.page * 25)
        .map((row) => {
          const wait =
            input.metric === "waiting" ? result.waiting.get(row.id) : undefined;
          return {
            id: row.id,
            code: row.code,
            title: row.title,
            createdAt: row.created_at,
            ...(wait
              ? {
                  wait: {
                    ...wait,
                    ownerName: wait.ownerId
                      ? result.owners.get(wait.ownerId) ?? null
                      : null,
                  },
                }
              : {}),
          };
        }),
    });
  });
  return router;
}
