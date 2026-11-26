// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { assertPackOperational } from "./retired-packs.js";
import { slaPolicySchema, startSla } from "./facility-sla.js";
import { usesFacilityRouting } from "./facility-lifecycle.js";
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
import type { IntakeRouting } from "./facility-routing.js";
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
    equipmentType?: string | null;
    reporterId: string;
    coordinatorId: string | null;
    intakeRouting?: IntakeRouting;
    relatedCaseId?: string;
    priority?: z.infer<typeof prioritySchema>;
    safety?: SafetyDetails["intake"];
    technicianId?: string | null;
    actorId: string;
    key: string;
    hash: string;
    requestId?: string;
  },
) {
  const { payload: p, pack: r } = input;
  assertPackOperational(r.pack_id);
  assertPackOperational(r.bundle.manifest.id);
  validatePayload(r.bundle.schema, p);
  const university = usesFacilityRouting(r.bundle.manifest.adapter);
  const priority = university ? input.priority || "normal" : null;
  const timing = university
    ? (
        await db.query(
          "SELECT config,now() AS started_at FROM facility_response_policy WHERE id",
        )
      ).rows[0]
    : null;
  const policy = timing ? responsePolicy.parse(timing.config) : null;
  const config =
    r.bundle.manifest.adapter === "facility-v3"
      ? (
          await db.query(
            "SELECT config,revision FROM facility_sla_policy ORDER BY revision DESC LIMIT 1",
          )
        ).rows[0]
      : undefined;
  const sla =
    config && priority
      ? startSla(
          timing.started_at.toISOString(),
          slaPolicySchema.parse(config.config),
          config.revision,
          priority,
        )
      : null;
  const responseDue =
    sla?.responseDueAt ??
    (policy && priority
      ? responseDeadline(timing.started_at, policy, priority)
      : null);
  const inserted = await db.query(
    `INSERT INTO cases(id,code,title,room_id,asset_id,description,reporter_id,coordinator_id,technician_id,status,sync_status,
  definition_id,package_version,schema_version,workflow_version,schema_snapshot,idempotency_key,request_hash,evidence_policy,evidence_policy_version,pack_revision_id,pack_id,access_ids,adapter,intake_team_id,related_case_id,priority,response_policy,response_due_at,safety_details,facility_sla,equipment_type)
  VALUES($1,upper($18)||'-'||lpad(nextval('g01_case_number')::text,6,'0'),$2,$3,$4,$5,$6,$7,$19,'verification','pending',$8,$9,$10,$11,$12,$13,$14,$15,$16, $17,$18,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29)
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
      input.intakeRouting?.teamId || null,
      input.relatedCaseId || null,
      priority,
      policy && JSON.stringify(policy),
      responseDue,
      input.safety ? JSON.stringify({ intake: input.safety }) : null,
      sla,
      input.equipmentType || null,
    ],
  );
  if (!inserted.rowCount) return null;
  const row = inserted.rows[0];
  const details = {
    ...p,
    equipmentType: input.equipmentType || null,
    requestId: input.requestId,
    intakeRouting: input.intakeRouting,
  };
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
      ...(usesFacilityRouting(r.bundle.manifest.adapter)
        ? { closureOutcome: "", budgetRequested: false }
        : {}),
    },
    details,
  );
  await recordCaseEvent(db, row, input.actorId, "created", null, {
    ...details,
    commandId,
  });
  return { row, commandId };
}
