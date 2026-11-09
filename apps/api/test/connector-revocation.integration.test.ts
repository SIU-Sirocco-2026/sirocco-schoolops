// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import express from "express";
import pg from "pg";
import { z } from "zod";
import {
  ConnectorRegistry,
  connectorScopes,
  credentialHash,
  migrateConnectorRegistry,
  provisionConnectorClient,
} from "@sirocco/core/connector-registry";
import { scopedCoreConnectorRouter } from "@sirocco/core/scoped-connector";
import {
  connectorCommandOperationId,
  withConnectorCommand,
} from "@sirocco/core/connector-command";
import { CoreConnection, RemoteWorkflow } from "../src/remote-core.js";
import { Flowable } from "../src/workflow.js";
import { migrate, pool } from "../src/db.js";
import { createCaseRecord } from "../src/case-create.js";
import { readPack, installPack } from "../src/packs.js";
import {
  enqueueCommand,
  executeCommand,
  reconcileRetiredCommand,
} from "../src/outbox.js";

const dbUrl = process.env.SIROCCO_TEST_DATABASE_URL;
const coreUrl = process.env.CORE_CONNECTOR_TEST_DATABASE_URL;
const engineUrl = process.env.FLOWABLE_TEST_URL;

test(
  "revoking a SchoolOps actor cancels unsent intent and reconciles an accepted effect through scoped Core",
  { skip: !dbUrl || !coreUrl || !engineUrl, timeout: 60000 },
  async (t) => {
    assert.equal(process.env.DATABASE_URL, dbUrl);
    assert.equal(new URL(dbUrl!).hostname, "127.0.0.1");
    assert.equal(new URL(dbUrl!).pathname, "/schoolops_business_tests");
    assert.equal(new URL(coreUrl!).hostname, "127.0.0.1");
    assert.equal(new URL(coreUrl!).pathname, "/core_connector_tests");
    assert.equal(new URL(engineUrl!).hostname, "127.0.0.1");
    assert.equal(process.env.FLOWABLE_TEST_SCOPE, "isolated-business-check");
    const registryPool = new pg.Pool({ connectionString: coreUrl, max: 4 });
    t.after(async () => {
      await registryPool.end();
      await pool.end();
    });
    await migrate();
    await migrateConnectorRegistry(registryPool);
    const token = randomBytes(32).toString("hex"),
      clientId = "revocation-" + randomBytes(4).toString("hex");
    await provisionConnectorClient(registryPool, {
      id: clientId,
      credentialHash: credentialHash(token),
      scopes: connectorScopes,
    });
    const engine = new Flowable(
      engineUrl!,
      process.env.FLOWABLE_TEST_USER!,
      process.env.FLOWABLE_TEST_PASSWORD!,
    );
    const app = express().use(express.json({ limit: "256kb" }));
    app.use(
      "/api/core/connector",
      scopedCoreConnectorRouter(
        engine,
        {} as never,
        {} as never,
        new ConnectorRegistry(registryPool),
      ),
    );
    app.use((error: any, _req: any, res: any, _next: any) =>
      res
        .status(error.status ?? (error instanceof z.ZodError ? 400 : 503))
        .json({ error: { code: error.code ?? "FIXTURE_FAILURE" } }),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const connection = new CoreConnection(
      "http://127.0.0.1:" + address.port + "/api/core/connector",
      token,
      { contractVersion: "2.0" },
    );
    const workflow = new RemoteWorkflow(connection);
    const bundle = await readPack(
      fileURLToPath(new URL("../../../packs/g01/v1", import.meta.url)),
    );
    bundle.manifest.version =
      "1.0." + Number.parseInt(randomBytes(5).toString("hex"), 16);
    const pack = await installPack(pool, workflow, bundle, null);
    async function member(role: string) {
      const id = randomUUID();
      await pool.query(
        "INSERT INTO memberships(subject_id,username,display_name,roles) VALUES($1::uuid,$1::text,$2,$3)",
        [id, "Synthetic revocation fixture", [role]],
      );
      return id;
    }
    const reporter = await member("reporter"),
      roomId = "revoke-" + randomBytes(8).toString("hex");
    await pool.query("INSERT INTO rooms(id,name) VALUES($1,$1)", [roomId]);
    async function tx<T>(action: (db: pg.PoolClient) => Promise<T>) {
      const db = await pool.connect();
      try {
        await db.query("BEGIN");
        const result = await action(db);
        await db.query("COMMIT");
        return result;
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      } finally {
        db.release();
      }
    }
    async function createPendingAccept(
      coordinator: string,
      author = reporter,
      revisionPack = pack,
    ) {
      const created = await tx((db) =>
        createCaseRecord(db, {
          payload: {
            title: "Synthetic revocation case",
            description: "Synthetic data for exercising durable authorization.",
            roomId,
          },
          pack: revisionPack,
          reporterId: author,
          actorId: author,
          coordinatorId: coordinator,
          key: randomUUID(),
          hash: "synthetic-revocation",
        }),
      );
      assert.ok(created);
      assert.equal(
        await executeCommand(pool, workflow, created.commandId),
        true,
      );
      return tx(async (db) => {
        const row = (
          await db.query("SELECT * FROM cases WHERE id=$1 FOR UPDATE", [
            created.row.id,
          ])
        ).rows[0];
        assert.equal(row.status, "verification");
        assert.equal(row.sync_status, "ready");
        const next = {
          ...row,
          status: "assignment",
          revision: row.revision + 1,
        };
        const commandId = await enqueueCommand(
          db,
          row,
          coordinator,
          "accept",
          "verification",
          next,
          { verified: true },
          {},
        );
        await db.query(
          "UPDATE cases SET revision=$2,sync_status='pending' WHERE id=$1",
          [row.id, next.revision],
        );
        return { row, commandId, revision: next.revision };
      });
    }
    const revoke = async (id: string) =>
      pool.query("UPDATE memberships SET enabled=false WHERE subject_id=$1", [
        id,
      ]);
    const op = (commandId: string) =>
      "/operations/" + connectorCommandOperationId(commandId, "tasks.complete");
    const first = await member("coordinator"),
      unsent = await createPendingAccept(first);
    await revoke(first);
    assert.equal(await executeCommand(pool, workflow, unsent.commandId), true);
    const cancelled = (
      await pool.query(
        "SELECT state,last_error FROM workflow_commands WHERE id=$1",
        [unsent.commandId],
      )
    ).rows[0];
    assert.deepEqual(cancelled, {
      state: "cancelled",
      last_error: "ACTOR_REVOKED_BEFORE_DISPATCH",
    });
    assert.equal(
      (await workflow.tasks(unsent.row.process_id))[0]?.id,
      unsent.row.task_id,
    );
    assert.equal(
      (await connection.request(op(unsent.commandId))).state,
      "rejected",
    );
    await assert.rejects(
      withConnectorCommand(
        {
          commandId: unsent.commandId,
          actorId: first,
          revision: unsent.revision,
        },
        () => workflow.complete(unsent.row.task_id, { verified: true }),
      ),
      { code: "CONNECTOR_EFFECT_NOT_DISPATCHED" },
    );
    const second = await member("coordinator"),
      sent = await createPendingAccept(second);
    const original = engine.complete.bind(engine);
    let writes = 0;
    engine.complete = async (...args) => {
      writes++;
      await original(...args);
      throw new Error("Synthetic loss after engine effect");
    };
    try {
      assert.equal(await executeCommand(pool, workflow, sent.commandId), false);
      assert.equal(
        (await connection.request(op(sent.commandId))).state,
        "pending",
      );
      await revoke(second);
      assert.equal(await executeCommand(pool, workflow, sent.commandId), true);
      const after = (
        await pool.query(
          "SELECT status,sync_status,task_id FROM cases WHERE id=$1",
          [sent.row.id],
        )
      ).rows[0];
      assert.equal(after.status, "assignment");
      assert.equal(after.sync_status, "ready");
      assert.notEqual(after.task_id, sent.row.task_id);
      assert.equal(
        (await connection.request(op(sent.commandId))).state,
        "applied",
      );
      assert.equal(writes, 1);
      assert.equal(
        (
          await pool.query(
            "SELECT count(*)::int AS count FROM case_events WHERE command_id=$1",
            [sent.commandId],
          )
        ).rows[0].count,
        1,
      );
    } finally {
      engine.complete = original;
    }
    await t.test(
      "G03 projection and notifications recover once after losing the application commit",
      async () => {
        const safety = await readPack(
          fileURLToPath(new URL("../../../packs/g03/v1", import.meta.url)),
        );
        safety.manifest.version =
          "1.0." + Number.parseInt(randomBytes(5).toString("hex"), 16);
        const safetyPack = await installPack(pool, workflow, safety, null);
        const safetyReporter = await member("safety_reporter"),
          officer = await member("safety_officer");
        const pending = await createPendingAccept(
          officer,
          safetyReporter,
          safetyPack,
        );
        let injected = false;
        const faultyPool = {
          connect: async () => {
            const db = await pool.connect();
            let staged = false;
            return {
              release: () => db.release(),
              query: async (sql: string, values?: any[]) => {
                if (sql.startsWith("UPDATE workflow_commands SET state='done'"))
                  staged = true;
                if (staged && !injected && sql === "COMMIT") {
                  injected = true;
                  throw new Error(
                    "Synthetic connection loss before application commit",
                  );
                }
                return db.query(sql, values);
              },
            };
          },
        } as unknown as typeof pool;
        assert.equal(
          await executeCommand(faultyPool, workflow, pending.commandId),
          false,
        );
        assert.ok(injected);
        assert.equal(
          (await connection.request(op(pending.commandId))).state,
          "applied",
        );
        const journal = await connection.request(op(pending.commandId));
        assert.equal(journal.resource.taskId, pending.row.task_id);
        const countEvents = async () =>
          (
            await pool.query(
              "SELECT count(*)::int AS count FROM case_events WHERE command_id=$1",
              [pending.commandId],
            )
          ).rows[0].count;
        assert.equal(await countEvents(), 0);
        const renewed = new RemoteWorkflow(
          new CoreConnection(
            "http://127.0.0.1:" + address.port + "/api/core/connector",
            token,
            { contractVersion: "2.0" },
          ),
        );
        const attempts = await Promise.all([
          executeCommand(pool, renewed, pending.commandId),
          executeCommand(pool, renewed, pending.commandId),
        ]);
        assert.equal(attempts.filter(Boolean).length, 1);
        assert.equal(await countEvents(), 1);
        const notification = (
          await pool.query(
            "SELECT n.recipient_id FROM case_notifications n JOIN case_events e ON e.id=n.event_id WHERE e.command_id=$1 ORDER BY n.recipient_id",
            [pending.commandId],
          )
        ).rows.map((row) => row.recipient_id);
        assert.deepEqual(notification, [safetyReporter, officer].sort());
        const saved = (
          await pool.query(
            "SELECT status,sync_status,task_id FROM cases WHERE id=$1",
            [pending.row.id],
          )
        ).rows[0];
        assert.equal(saved.status, "assignment");
        assert.equal(saved.sync_status, "ready");
        assert.notEqual(saved.task_id, pending.row.task_id);
        assert.equal(
          (await renewed.tasks(pending.row.process_id))[0]?.id,
          saved.task_id,
        );
      },
    );
    await t.test(
      "retirement refuses a different payload under an accepted operation ID",
      async () => {
        const coordinator = await member("coordinator");
        const pending = await createPendingAccept(coordinator);
        await withConnectorCommand(
          {
            commandId: pending.commandId,
            actorId: coordinator,
            revision: pending.revision,
          },
          () => workflow.complete(pending.row.task_id, { verified: false }),
        );
        await pool.query("UPDATE cases SET pack_id='g02' WHERE id=$1", [
          pending.row.id,
        ]);
        await executeCommand(pool, workflow, pending.commandId);
        await assert.rejects(
          reconcileRetiredCommand(pool, workflow, pending.commandId),
          { code: "CONNECTOR_OPERATION_CONFLICT" },
        );
        const row = (
          await pool.query(
            "SELECT c.status,c.sync_status,w.state FROM cases c JOIN workflow_commands w ON w.case_id=c.id WHERE w.id=$1",
            [pending.commandId],
          )
        ).rows[0];
        assert.deepEqual(row, {
          status: "verification",
          sync_status: "needs_reconciliation",
          state: "blocked",
        });
      },
    );
    await t.test("retirement never cancels a legacy engine effect whose journal receipt is missing", async () => {
      const coordinator=await member("coordinator");const pending=await createPendingAccept(coordinator);
      // A pre-journal effect exists in engine history but has no matching Core operation.
      await engine.complete(pending.row.task_id,{verified:true});
      await pool.query("UPDATE cases SET pack_id='g02' WHERE id=$1",[pending.row.id]);
      await executeCommand(pool,workflow,pending.commandId);
      await assert.rejects(reconcileRetiredCommand(pool,workflow,pending.commandId),/engine history without a matching operation receipt/);
      const row=(await pool.query("SELECT c.status,c.sync_status,w.state FROM cases c JOIN workflow_commands w ON w.case_id=c.id WHERE w.id=$1",[pending.commandId])).rows[0];
      assert.deepEqual(row,{status:"verification",sync_status:"needs_reconciliation",state:"blocked"});
    });
    await t.test(
      "retirement cancels unsent intent and reads an accepted effect without another engine write",
      async () => {
        // Simulate a legacy pack marker on a generic two-step workflow fixture.
        // No monitoring package is installed or made operational by this test.
        const coordinator = await member("coordinator");
        const unsent = await createPendingAccept(coordinator);
        await pool.query("UPDATE cases SET pack_id='g02' WHERE id=$1", [
          unsent.row.id,
        ]);
        assert.equal(
          await executeCommand(pool, workflow, unsent.commandId),
          true,
        );
        assert.equal(
          (
            await pool.query(
              "SELECT state FROM workflow_commands WHERE id=$1",
              [unsent.commandId],
            )
          ).rows[0].state,
          "blocked",
        );
        assert.equal(
          await reconcileRetiredCommand(pool, workflow, unsent.commandId),
          true,
        );
        const cancelled = (
          await pool.query(
            "SELECT state,last_error FROM workflow_commands WHERE id=$1",
            [unsent.commandId],
          )
        ).rows[0];
        assert.deepEqual(cancelled, {
          state: "cancelled",
          last_error: "PACK_RETIRED_BEFORE_DISPATCH",
        });
        assert.equal(
          (await workflow.tasks(unsent.row.process_id))[0].id,
          unsent.row.task_id,
        );
        const sent = await createPendingAccept(coordinator);
        const complete = engine.complete.bind(engine);
        let writes = 0;
        engine.complete = async (...args) => {
          writes++;
          await complete(...args);
          throw Error("Synthetic loss after accepted retirement effect");
        };
        try {
          await assert.rejects(
            withConnectorCommand(
              {
                commandId: sent.commandId,
                actorId: coordinator,
                revision: sent.revision,
              },
              () => workflow.complete(sent.row.task_id, { verified: true }),
            ),
          );
          assert.equal(
            (await connection.request(op(sent.commandId))).state,
            "pending",
          );
          await pool.query("UPDATE cases SET pack_id='g02' WHERE id=$1", [
            sent.row.id,
          ]);
          await executeCommand(pool, workflow, sent.commandId);
          assert.equal(
            await reconcileRetiredCommand(pool, workflow, sent.commandId),
            true,
          );
          assert.equal(writes, 1);
          assert.equal(
            (await connection.request(op(sent.commandId))).state,
            "applied",
          );
          const row = (
            await pool.query(
              "SELECT status,sync_status FROM cases WHERE id=$1",
              [sent.row.id],
            )
          ).rows[0];
          assert.deepEqual(row, { status: "assignment", sync_status: "ready" });
          assert.equal(
            await reconcileRetiredCommand(pool, workflow, sent.commandId),
            false,
          );
          assert.equal(writes, 1);
        } finally {
          engine.complete = complete;
        }
      },
    );
  },
);
