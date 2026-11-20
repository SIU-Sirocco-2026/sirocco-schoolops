// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { usesFacilityRouting } from "./facility-lifecycle.js";
import type pg from "pg";
import {
  enqueueAssignmentNotifications,
  enqueueReporterLifecycleEmail,
} from "./notifications.js";
import type { Flowable, EngineTask } from "./workflow.js";
import {
  connectorCommandOperationId,
  withConnectorCommand,
} from "@sirocco/core/connector-command";
import { caseActions, steps } from "./g01-policy.js";
import { advanceSla, refreshSla } from "./facility-sla.js";
import type { Principal } from "./auth.js";
import { CoreConnectorError } from "@sirocco/core/connector-client";

type Command = {
  id: string;
  case_id: string;
  actor_id: string;
  action: string;
  from_status: string;
  target: Record<string, any>;
  variables: Record<string, string | boolean>;
  details: Record<string, unknown>;
  old_task_id: string | null;
  expected_revision: number;
  attempts: number;
};

function expectedAssignee(row: Record<string, any>) {
  return row.status === "supplement"
    ? row.reporter_id
    : ["verification", "assignment"].includes(row.status)
      ? row.coordinator_id
      : ["assigned", "in_progress"].includes(row.status)
        ? row.technician_id
        : row.approver_id;
}
export async function verifyTarget(
  workflow: Flowable,
  processId: string,
  row: Record<string, any>,
) {
  let task: EngineTask | undefined;
  if (row.status === "closed") {
    if (!(await workflow.finished(processId)))
      throw new Error("Process not finished");
  } else {
    const tasks = await workflow.tasks(processId);
    task = tasks[0];
    if (
      tasks.length !== 1 ||
      task?.taskDefinitionKey !== steps[row.status as keyof typeof steps] ||
      (task.assignee || null) !== (expectedAssignee(row) || null)
    )
      throw new Error("Target task mismatch");
    if (row.status === "assigned" && row.team_id && !row.technician_id) {
      const links = await workflow.request<{ type: string; group: string }[]>(
        `runtime/tasks/${encodeURIComponent(task.id)}/identitylinks`,
      );
      if (!links.some((l) => l.type === "candidate" && l.group === row.team_id))
        throw new Error("Target group mismatch");
    }
    if (
      ["assigned", "in_progress"].includes(row.status) &&
      row.due_at &&
      new Date(task.dueDate!).getTime() !== new Date(row.due_at).getTime()
    )
      throw new Error("Target deadline mismatch");
  }
  return task;
}

export async function recordCaseEvent(
  db: pg.PoolClient,
  row: Record<string, any>,
  actor: string,
  action: string,
  from: string | null,
  details: Record<string, unknown>,
  commandId?: string,
) {
  const audit = await db.query(
    `INSERT INTO case_events(case_id,actor_id,action,from_status,to_status,details,revision,command_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [
      row.id,
      actor,
      action,
      from,
      row.status,
      JSON.stringify({
        ...details,
        packageVersion: row.package_version,
        schemaVersion: row.schema_version,
        workflowVersion: row.workflow_version,
        evidencePolicyVersion: row.evidence_policy_version,
      }),
      row.revision,
      commandId || null,
    ],
  );
  if (row.pack_id === "g01" && action === "assign")
    await enqueueAssignmentNotifications(db, row, audit.rows[0].id);
  if (row.pack_id === "g01")
    await enqueueReporterLifecycleEmail(db, row, audit.rows[0].id, action);
  if (row.pack_id === "g03")
    for (const recipient of [...new Set<string>(row.access_ids || [])])
      await db.query(
        "INSERT INTO case_notifications(case_id,event_id,recipient_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [row.id, audit.rows[0].id, recipient],
      );
}

async function canDispatch(
  db: pg.PoolClient,
  row: Record<string, any>,
  command: Command,
) {
  // Hold the member and existing team bindings until this attempt settles. A
  // concurrent revocation orders before this dispatch or after the accepted attempt.
  const actor = (
    await db.query(
      "SELECT subject_id AS id,username,display_name AS name,roles,enabled FROM memberships WHERE subject_id=$1 FOR SHARE",
      [command.actor_id],
    )
  ).rows[0] as (Principal & { enabled: boolean }) | undefined;
  if (!actor?.enabled) return false;
  if (command.action === "created") {
    const role = row.pack_id === "g03" ? "safety_reporter" : "reporter";
    return (
      actor.id === row.reporter_id &&
      actor.roles.some((current) => current === role)
    );
  }
  const teams = (
    await db.query<{ team_id: string }>(
      "SELECT team_id FROM team_members WHERE subject_id=$1 ORDER BY team_id FOR SHARE",
      [actor.id],
    )
  ).rows.map((team) => team.team_id);
  return caseActions(
    actor,
    { ...row, sync_status: "ready" } as Parameters<typeof caseActions>[1],
    teams,
  ).includes(command.action);
}

// API and workers use the same durable command executor. Locks span the network mutation;
// a crash rolls back only this projection, leaving the already-committed command replayable.
export async function executeCommand(
  pool: pg.Pool,
  workflow: Flowable,
  commandId?: string,
  options: { retirementReadback?: boolean } = {},
) {
  const retirementReadback = options.retirementReadback === true;
  if (retirementReadback && !commandId)
    throw new Error("Retirement readback requires an explicit command ID");
  const db = await pool.connect();
  let command: Command | undefined;
  try {
    await db.query("BEGIN");
    command = (
      await db.query<Command>(
        `SELECT * FROM workflow_commands WHERE (state='pending' OR ($2::boolean AND state='blocked' AND last_error='PACK_RETIRED_RECONCILIATION_REQUIRED'))
      AND ($1::uuid IS NULL OR id=$1) AND ($1::uuid IS NOT NULL OR next_attempt_at<=now())
      ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [commandId || null, retirementReadback],
      )
    ).rows[0];
    if (!command) {
      await db.query("COMMIT");
      return false;
    }
    const row = (
      await db.query("SELECT * FROM cases WHERE id=$1 FOR UPDATE", [
        command.case_id,
      ])
    ).rows[0];
    // Retirement must never replay an unknown legacy effect. Preserve the
    // business outcome and IDs for the offline cutover reconciliation.
    if (row?.pack_id === "g02" && !retirementReadback) {
      await db.query(
        "UPDATE workflow_commands SET state='blocked',last_error='PACK_RETIRED_RECONCILIATION_REQUIRED' WHERE id=$1",
        [command.id],
      );
      await db.query(
        "UPDATE cases SET sync_status='needs_reconciliation',updated_at=now() WHERE id=$1",
        [row.id],
      );
      await recordCaseEvent(
        db,
        row,
        command.actor_id,
        "workflow_blocked",
        row.status,
        {
          reason: "PACK_RETIRED_RECONCILIATION_REQUIRED",
          requestedAction: command.action,
          commandId: command.id,
        },
      );
      await db.query("COMMIT");
      return true;
    }
    if (
      !row ||
      row.revision !== command.expected_revision ||
      row.sync_status === "ready"
    )
      throw new Error("Command projection mismatch");
    if (
      retirementReadback &&
      (row.pack_id !== "g02" || !workflow.durableConnectorCommands)
    )
      throw new Error(
        "Retirement readback requires a retired case and scoped Core contract",
      );
    const next = command.target;
    const actorAuthorized =
      !retirementReadback && (await canDispatch(db, row, command));
    const safetyRecipients =
      row.pack_id === "g03" && row.adapter === "safety-v3"
        ? command.action === "assign"
          ? [next.technician_id, next.approver_id]
          : command.action === "reassign_technician"
            ? [next.technician_id]
            : command.action === "replace_approver"
              ? [next.approver_id]
              : []
        : [];
    // The request and its dispatch are separate transactions. Hold the recipient
    // memberships while dispatching so a retry cannot grant access after revocation.
    const recipientsAuthorized =
      !safetyRecipients.length ||
      (actorAuthorized &&
        (
          await db.query(
            "SELECT subject_id FROM memberships WHERE subject_id=ANY($1::uuid[]) AND enabled AND 'safety_officer'=ANY(roles) ORDER BY subject_id FOR SHARE",
            [safetyRecipients],
          )
        ).rowCount === safetyRecipients.length);
    const authorized = actorAuthorized && recipientsAuthorized;
    const context = {
      commandId: command.id,
      actorId: command.actor_id,
      revision: command.expected_revision,
    };
    const connectorOperations: Record<string, string> = {};
    function effect<T>(
      operation: string,
      perform: () => Promise<T>,
      continuingAcceptedEffect = false,
    ) {
      if (!authorized && !workflow.durableConnectorCommands)
        throw new Error(
          "Revoked actor requires readback on the legacy connector",
        );
      if (!workflow.durableConnectorCommands) return perform();
      connectorOperations[operation] = connectorCommandOperationId(
        context.commandId,
        operation,
      );
      return withConnectorCommand(
        {
          ...context,
          reconcileOnly:
            retirementReadback || (!authorized && !continuingAcceptedEffect),
        },
        perform,
      );
    }
    let processId = row.process_id as string | null;
    try {
      if (command.action === "created") {
        // The engine-side unique business-key guard also covers an in-flight start whose
        // HTTP response was lost. Lookup alone is not sufficient to prevent that race.
        const history = await workflow.processesByBusinessKey(row.id);
        if (history.length > 1)
          throw new Error("Duplicate process requires operator review");
        if (history.length) {
          if (history[0]!.processDefinitionId !== row.definition_id)
            throw new Error("Definition mismatch");
          processId = history[0]!.id;
        }
        if (!processId || workflow.durableConnectorCommands)
          processId = (
            await effect("processes.start", () =>
              workflow.startWithVariables(
                row.definition_id,
                row.id,
                command!.variables,
              ),
            )
          ).id;
      } else if (
        [
          "claim_intake",
          "transfer_coordinator",
          "reassign_technician",
          "replace_approver",
        ].includes(command.action)
      ) {
        if (
          !processId ||
          !command.old_task_id ||
          !row.task_key ||
          !(
            usesFacilityRouting(row.adapter) ||
            (row.pack_id === "g03" && row.adapter === "safety-v3")
          )
        )
          throw new Error("Missing assignment engine reference");
        const binding =
          command.action === "reassign_technician"
            ? "technician"
            : command.action === "replace_approver"
              ? "approver"
              : "coordinator";
        const field = binding + "_id";
        await effect("tasks.assign", () =>
          workflow.changeTaskAssignment({
            businessKey: row.id,
            processId: processId!,
            definitionId: row.definition_id,
            taskId: command!.old_task_id!,
            taskKey: row.task_key,
            expectedAssignee: expectedAssignee(row) || null,
            assignee: expectedAssignee(next) || null,
            bindings: [
              {
                name: binding,
                expectedValue: row[field] || "",
                value: next[field] || "",
              },
            ],
          }),
        );
      } else {
        if (!processId || !command.old_task_id)
          throw new Error("Missing command engine reference");
        const history = await workflow.processesByBusinessKey(row.id);
        if (
          history.length !== 1 ||
          history[0]!.id !== processId ||
          history[0]!.processDefinitionId !== row.definition_id
        )
          throw new Error("Process identity mismatch");
        const tasks = await workflow.tasks(processId),
          old = tasks.find((t) => t.id === command!.old_task_id);
        if (old) {
          if (old.taskDefinitionKey !== row.task_key)
            throw new Error("Source task mismatch");
          const expected =
            command.action === "receive"
              ? row.technician_id || command.actor_id
              : expectedAssignee(row);
          let acceptedClaim = false;
          if (
            command.action === "receive" &&
            !row.technician_id &&
            (!old.assignee ||
              (workflow.durableConnectorCommands && old.assignee === expected))
          ) {
            await effect("tasks.claim", () =>
              workflow.claim(old.id, command!.actor_id),
            );
            acceptedClaim = true;
          } else if ((old.assignee || null) !== (expected || null))
            throw new Error("Source assignee mismatch");
          await effect(
            "tasks.complete",
            () => workflow.complete(old.id, command!.variables),
            acceptedClaim,
          );
        } else {
          if (!(await workflow.taskEnded(command.old_task_id, processId)))
            throw new Error("Source task has no completion proof");
          if (workflow.durableConnectorCommands)
            await effect("tasks.complete", () =>
              workflow.complete(command!.old_task_id!, command!.variables),
            );
        }
      }
    } catch (error) {
      if (
        authorized ||
        !(error instanceof CoreConnectorError) ||
        error.code !== "CONNECTOR_EFFECT_NOT_DISPATCHED"
      )
        throw error;
      if (
        retirementReadback &&
        (command.action === "created"
          ? Boolean(processId)
          : Boolean(
              processId &&
                command.old_task_id &&
                (await workflow.taskEnded(command.old_task_id, processId)),
            ))
      )
        throw new Error(
          "Retirement found engine history without a matching operation receipt; preserve the command for independent reconciliation",
        );
      const status =
        command.action === "created" ? "needs_reconciliation" : "ready";
      const reason = retirementReadback
        ? "PACK_RETIRED_BEFORE_DISPATCH"
        : actorAuthorized
          ? "RECIPIENT_REVOKED_BEFORE_DISPATCH"
          : "ACTOR_REVOKED_BEFORE_DISPATCH";
      await db.query(
        "UPDATE workflow_commands SET state='cancelled',last_error=$2,completed_at=now() WHERE id=$1",
        [command.id, reason],
      );
      await db.query(
        "UPDATE cases SET sync_status=$2,updated_at=now() WHERE id=$1",
        [row.id, status],
      );
      await recordCaseEvent(
        db,
        row,
        command.actor_id,
        "workflow_cancelled",
        row.status,
        {
          reason,
          requestedAction: command.action,
          connectorOperations,
        },
        command.id,
      );
      await db.query("COMMIT");
      return true;
    }
    const task = await verifyTarget(workflow, processId!, next);
    if (next.facility_sla) {
      const at = new Date().toISOString();
      next.facility_sla =
        next.status === "closed"
          ? advanceSla(next.facility_sla, at, {
              priority: next.facility_sla.priority,
              finished: true,
            })
          : refreshSla(next.facility_sla, at);
    }
    const saved = (
      await db.query(
        `UPDATE cases SET title=$2,room_id=$3,asset_id=$4,description=$5,
      technician_id=$6,team_id=$7,approver_id=$8,due_at=$9,status=$10,task_id=$11,task_key=$12,
      measures=$13,result=$14,decision_by=$15,closed_at=CASE WHEN $10='closed' THEN now() ELSE closed_at END,
      process_id=$16,access_ids=$17,coordinator_id=$18,intake_team_id=$19,outcome=$20,related_case_id=$21,facility_work=$22,first_response_at=$23,safety_details=$24,facility_sla=$25,equipment_type=$26,sync_status='ready',updated_at=now() WHERE id=$1 RETURNING *`,
        [
          row.id,
          next.title,
          next.room_id,
          next.asset_id,
          next.description,
          next.technician_id,
          next.team_id,
          next.approver_id,
          next.due_at,
          next.status,
          task?.id || null,
          task?.taskDefinitionKey || null,
          next.measures,
          next.result,
          next.decision_by,
          processId,
          next.access_ids || [],
          next.coordinator_id,
          next.intake_team_id ?? null,
          next.outcome ||
            (next.status === "closed"
              ? command.action === "dismiss"
                ? "dismissed"
                : "resolved"
              : null),
          next.related_case_id ?? null,
          JSON.stringify(next.facility_work || {}),
          next.first_response_at ?? null,
          next.safety_details ? JSON.stringify(next.safety_details) : null,
          next.facility_sla ?? null,
          next.equipment_type ?? null,
        ],
      )
    ).rows[0];
    const tracing = {
      commandId: command.id,
      processId,
      ...(Object.keys(connectorOperations).length
        ? { connectorOperations }
        : {}),
    };
    if (command.action !== "created")
      await recordCaseEvent(
        db,
        saved,
        command.actor_id,
        command.action,
        command.from_status,
        { ...command.details, ...tracing },
        command.id,
      );
    else
      await recordCaseEvent(
        db,
        saved,
        command.actor_id,
        "workflow_started",
        null,
        { requestId: command.details.requestId, ...tracing },
        command.id,
      );
    await db.query(
      "UPDATE workflow_commands SET state='done',attempts=attempts+1,last_error=NULL,completed_at=now() WHERE id=$1",
      [command.id],
    );
    await db.query("COMMIT");
    return true;
  } catch (error) {
    await db.query("ROLLBACK");
    if (!command || retirementReadback) throw error;
    const message =
      error instanceof Error
        ? error.message.slice(0, 250)
        : "Engine unavailable";
    // Update both rows under the same locks; a competing successful executor wins.
    await db.query("BEGIN");
    const still = await db.query(
      "SELECT id FROM workflow_commands WHERE id=$1 AND state='pending' FOR UPDATE",
      [command.id],
    );
    if (still.rowCount) {
      await db.query(
        `UPDATE workflow_commands SET attempts=attempts+1,last_error=$2,
        next_attempt_at=now()+make_interval(secs=>LEAST(60,POWER(2,LEAST(attempts+1,6))::int)) WHERE id=$1`,
        [command.id, message],
      );
      await db.query(
        "UPDATE cases SET sync_status='needs_reconciliation',updated_at=now() WHERE id=$1",
        [command.case_id],
      );
    }
    await db.query("COMMIT");
    return false;
  } finally {
    db.release();
  }
}

/** Operator-only cutover readback. Never mounted as an end-user mutation route. */
export async function reconcileRetiredCommand(
  pool: pg.Pool,
  workflow: Flowable,
  commandId: string,
) {
  return executeCommand(pool, workflow, commandId, {
    retirementReadback: true,
  });
}

export async function enqueueCommand(
  db: pg.PoolClient,
  row: Record<string, any>,
  actor: string,
  action: string,
  from: string,
  next: Record<string, any>,
  variables: Record<string, string | boolean>,
  details: Record<string, unknown>,
) {
  const id = crypto.randomUUID();
  await db.query(
    `INSERT INTO workflow_commands(id,case_id,actor_id,action,from_status,target,variables,details,old_task_id,expected_revision)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      id,
      row.id,
      actor,
      action,
      from,
      JSON.stringify(next),
      JSON.stringify(variables),
      JSON.stringify(details),
      row.task_id,
      next.revision,
    ],
  );
  return id;
}
