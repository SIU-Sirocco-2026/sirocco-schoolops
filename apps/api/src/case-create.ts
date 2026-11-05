// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import type pg from "pg";
import { randomUUID } from "node:crypto";
import type { SafetyDetails } from "./safety-scope.js";
import {
  prioritySchema,
  responseDeadline,
  responsePolicy,
} from "./facility-response.js";
import type { z } from "zod";
import { enqueueCommand, recordCaseEvent } from "./outbox.js";
import { validatePayload, type PackRevision } from "./packs.js";

export async function createCaseRecord(
  db: pg.PoolClient,
  input: {
    payload: {
      title: string;
      roomId: string;
      assetId?: string | null;
      description: string;
    };
    pack: PackRevision;
    reporterId: string;
    coordinatorId: string | null;
    intakeTeamId?: string;
    relatedCaseId?: string;
    priority?: z.infer<typeof prioritySchema>;
    safety?: SafetyDetails["intake"];
    technicianId?: string | null;
    actorId: string;
    key: string;
    hash: string;
  },
) {
  const { payload: p, pack: r } = input;
  validatePayload(r.bundle.schema, p);
  const university = r.bundle.manifest.adapter === "facility-v2";
  const priority = university ? input.priority || "normal" : null;
  const timing = university
    ? (
        await db.query(
          "SELECT config,now() AS started_at FROM facility_response_policy WHERE id",
        )
      ).rows[0]
    : null;
  const policy = timing ? responsePolicy.parse(timing.config) : null;
  const responseDue =
    policy && priority
      ? responseDeadline(timing.started_at, policy, priority)
      : null;
  const inserted = await db.query(
    `INSERT INTO cases(id,code,title,room_id,asset_id,description,reporter_id,coordinator_id,technician_id,status,sync_status,
  definition_id,package_version,schema_version,workflow_version,schema_snapshot,idempotency_key,request_hash,evidence_policy,evidence_policy_version,pack_revision_id,pack_id,access_ids,adapter,intake_team_id,related_case_id,priority,response_policy,response_due_at,safety_details)
  VALUES($1,upper($18)||'-'||lpad(nextval('g01_case_number')::text,6,'0'),$2,$3,$4,$5,$6,$7,$19,'verification','pending',$8,$9,$10,$11,$12,$13,$14,$15,$16, $17,$18,$20,$21,$22,$23,$24,$25,$26,$27)
  ON CONFLICT(pack_id,reporter_id,idempotency_key) DO NOTHING RETURNING *`,
    [
      randomUUID(),
      p.title,
      p.roomId,
      p.assetId || null,
      p.description,
      input.reporterId,
      input.coordinatorId,
      r.definition_id,
      `${r.pack_id}@${r.version}`,
      r.bundle.manifest.schema,
      r.bundle.manifest.workflow,
      JSON.stringify(r.bundle.schema),
      input.key,
      input.hash,
      JSON.stringify(r.bundle.evidence),
      r.bundle.evidence.version,
      r.id,
      r.pack_id,
      input.technicianId || null,
      r.pack_id === "g03" ? [input.reporterId, input.coordinatorId] : [],
      r.bundle.manifest.adapter,
      input.intakeTeamId || null,
      input.relatedCaseId || null,
      priority,
      policy && JSON.stringify(policy),
      responseDue,
      input.safety ? JSON.stringify({ intake: input.safety }) : null,
    ],
  );
  if (!inserted.rowCount) return null;
  const row = inserted.rows[0];
  await recordCaseEvent(db, row, input.actorId, "created", null, p);
  const commandId = await enqueueCommand(
    db,
    row,
    input.actorId,
    "created",
    row.status,
    row,
    {
      coordinator: row.coordinator_id || "",
      reporter: row.reporter_id,
      technician: row.technician_id || "",
      team: "",
      approver: "",
      dueAt: "",
      ...(r.bundle.manifest.adapter === "facility-v2"
        ? { closureOutcome: "", budgetRequested: false }
        : {}),
    },
    p,
  );
  return { row, commandId };
}
