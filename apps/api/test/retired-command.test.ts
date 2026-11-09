// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { executeCommand } from "../src/outbox.js";
for (const attempts of [0, 3])
  test(
    "retired command remains blocked without replay, including unknown effects: " +
      attempts,
    async () => {
      const writes: { sql: string; args: any[] }[] = [];
      const row = {
        id: "case",
        pack_id: "g02",
        revision: 2,
        sync_status: "pending",
        status: "in_progress",
      };
      const command = {
        id: "command",
        case_id: "case",
        actor_id: "actor",
        expected_revision: 2,
        attempts,
        action: "submit",
        target: { status: "closed" },
      };
      const query = async (sql: string, args: any[] = []) => {
        if (sql.startsWith("SELECT * FROM workflow_commands"))
          return { rows: [command] };
        if (sql.startsWith("SELECT * FROM cases")) return { rows: [row] };
        writes.push({ sql, args });
        return { rows: [{ id: 1 }], rowCount: 1 };
      };
      const pool = { connect: async () => ({ query, release() {} }) } as any;
      const workflow = new Proxy(
        {},
        {
          get() {
            throw Error("Retired commands must not reach engine");
          },
        },
      ) as any;
      assert.equal(await executeCommand(pool, workflow), true);
      assert.ok(
        writes.some(
          (x) =>
            x.sql.includes("state='blocked'") &&
            x.sql.includes("PACK_RETIRED_RECONCILIATION_REQUIRED"),
        ),
      );
      assert.ok(
        writes.some((x) =>
          x.sql.includes("sync_status='needs_reconciliation'"),
        ),
      );
      assert.ok(
        !writes.some((x) => /UPDATE cases SET .*status='closed'/.test(x.sql)),
      );
      assert.ok(!writes.some((x) => x.sql.includes("state='done'")));
      assert.ok(
        writes.some(
          (x) =>
            x.sql.includes("INSERT INTO case_events") &&
            x.args.includes("workflow_blocked"),
        ),
      );
    },
  );

test("retirement readback refuses a legacy engine and never falls back to a mutation", async () => {
  const { reconcileRetiredCommand } = await import("../src/outbox.js");
  const statements: string[] = [];
  const command = {
    id: "command",
    case_id: "case",
    actor_id: "actor",
    expected_revision: 2,
    action: "submit",
  };
  const row = {
    id: "case",
    pack_id: "g02",
    revision: 2,
    sync_status: "pending",
    status: "in_progress",
  };
  const query = async (sql: string) => {
    statements.push(sql);
    return {
      rows: sql.startsWith("SELECT * FROM workflow_commands")
        ? [command]
        : sql.startsWith("SELECT * FROM cases")
          ? [row]
          : [],
    };
  };
  const pool = { connect: async () => ({ query, release() {} }) } as any;
  const workflow = new Proxy(
    { durableConnectorCommands: false },
    {
      get(target, key) {
        if (key === "durableConnectorCommands") return false;
        throw Error("Legacy engine must not be invoked");
      },
    },
  ) as any;
  await assert.rejects(
    reconcileRetiredCommand(pool, workflow, "command"),
    /scoped Core contract/,
  );
  assert.ok(!statements.some((sql) => /^(UPDATE|INSERT)/.test(sql)));
});
test("retirement readback requires a specific command before connecting to DB", async () => {
  const pool = {
    connect: () => {
      throw Error("Unexpected DB connection");
    },
  } as any;
  await assert.rejects(
    executeCommand(pool, {} as any, undefined, { retirementReadback: true }),
    /explicit command ID/,
  );
});
