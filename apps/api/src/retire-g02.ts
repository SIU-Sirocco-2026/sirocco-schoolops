// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
// Operator cutover entry point; intentionally not exposed over the application API.
import { pool } from "./db.js";
import { configuredCoreConnection } from "./core-connection.js";
import { RemoteWorkflow } from "./remote-core.js";
import { reconcileRetiredCommand } from "./outbox.js";

try {
  const apply = process.argv.includes("--apply");
  const commandIndex = process.argv.indexOf("--command");
  const commandId =
    commandIndex >= 0 ? process.argv[commandIndex + 1] : undefined;
  if (
    apply &&
    (!commandId ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(commandId))
  )
    throw Error(
      "Apply requires one explicit --command UUID after a verified pair backup.",
    );
  const rows = (
    await pool.query(
      "SELECT w.id,w.case_id,w.state,w.action,w.expected_revision,w.last_error FROM workflow_commands w JOIN cases c ON c.id=w.case_id WHERE c.pack_id='g02' AND (w.state='pending' OR (w.state='blocked' AND w.last_error='PACK_RETIRED_RECONCILIATION_REQUIRED')) AND ($1::uuid IS NULL OR w.id=$1) ORDER BY w.created_at",
      [commandId ?? null],
    )
  ).rows;
  if (!apply || !rows.length) {
    console.log(
      JSON.stringify({
        mode: apply ? "no-action" : "inventory",
        commands: rows,
      }),
    );
  } else {
    const connection = configuredCoreConnection();
    if (!connection || connection.contractVersion !== "2.0")
      throw Error(
        "Retirement reconciliation requires scoped Core 2.0; legacy effects need independent readback.",
      );
    const result = await reconcileRetiredCommand(
      pool,
      new RemoteWorkflow(connection),
      commandId!,
    );
    const row = (
      await pool.query(
        "SELECT id,state,last_error FROM workflow_commands WHERE id=$1",
        [commandId],
      )
    ).rows[0];
    if (!result || !["done", "cancelled"].includes(row?.state))
      throw Error(
        "Retirement reconciliation remains unresolved; preserve the pair and original operation IDs.",
      );
    console.log(JSON.stringify({ mode: "readback-only", command: row }));
  }
} finally {
  await pool.end();
}
