// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import pg from "pg";
import { z } from "zod";
import { notificationMigration } from "../src/notification-db.js";
import {
  notificationInboxRouter,
  notificationOperatorRouter,
} from "../src/notification-http.js";
import { recordCaseEvent } from "../src/outbox.js";
import {
  claimNotifications,
  dispatchNotification,
  enqueueAssignmentNotifications,
  notificationConfig,
  runNotificationBatch,
} from "../src/notifications.js";

const url = process.env.NOTIFICATION_TEST_DATABASE_URL;
test(
  "Sprint A: transactional assignment, concurrency, recovery and inbox/operator ACL on PostgreSQL",
  { skip: !url },
  async (t) => {
    assert.equal(new URL(url!).hostname, "127.0.0.1");
    assert.match(
      new URL(url!).pathname,
      /^\/schoolops_business_tests_notifications(?:_[a-z0-9]+)?$/,
    );
    const schema = "notification_test_" + randomUUID().replaceAll("-", "");
    const admin = new pg.Pool({ connectionString: url });
    await admin.query(`CREATE SCHEMA ${schema}`);
    const pool = new pg.Pool({
      connectionString: url,
      options: `-c search_path=${schema}`,
      max: 10,
    });
    const ids = {
      tech: randomUUID(),
      second: randomUUID(),
      coordinator: randomUUID(),
      outsider: randomUUID(),
      operator: randomUUID(),
    };
    const config = notificationConfig({});
    const redriveRequestId = randomUUID();
    let actor = ids.tech;
    const app = express().use(express.json());
    app.use((_req, res, next) => {
      res.locals.principal = { id: actor, roles: ["admin"] };
      next();
    });
    app.use("/inbox", notificationInboxRouter(pool));
    app.use("/ops", notificationOperatorRouter(pool));
    app.use((error: any, _req: any, res: any, _next: any) =>
      res
        .status(error instanceof z.ZodError ? 400 : error.status || 500)
        .json({ code: error.code || "INVALID_REQUEST" }),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    async function request(
      path: string,
      body?: unknown,
      requestId = redriveRequestId,
    ) {
      return fetch(base + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": requestId,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    }
    async function transaction(job: (db: pg.PoolClient) => Promise<void>) {
      const db = await pool.connect();
      try {
        await db.query("BEGIN");
        await job(db);
        await db.query("COMMIT");
      } catch (error) {
        await db.query("ROLLBACK");
        throw error;
      } finally {
        db.release();
      }
    }
    async function reset() {
      actor = ids.tech;
      await pool.query(
        "TRUNCATE notification_redrive_events,case_notifications,notification_deliveries,case_events,cases",
      );
      await pool.query(
        "UPDATE memberships SET enabled=true,roles=ARRAY['technician'] WHERE subject_id=ANY($1::uuid[])",
        [[ids.tech, ids.second]],
      );
      await pool.query(
        "INSERT INTO team_members VALUES('facilities',$1),('facilities',$2) ON CONFLICT DO NOTHING",
        [ids.tech, ids.second],
      );
    }
    async function assignment(team = false, pack = "g01") {
      const row = {
        id: randomUUID(),
        pack_id: pack,
        status: "assigned",
        sync_status: "ready",
        revision: 1,
        reporter_id: ids.coordinator,
        coordinator_id: ids.coordinator,
        technician_id: team ? null : ids.tech,
        team_id: team ? "facilities" : null,
        approver_id: null,
      };
      await transaction(async (db) => {
        await db.query(
          `INSERT INTO cases(id,code,pack_id,status,sync_status,revision,reporter_id,coordinator_id,technician_id,team_id)
        VALUES($1,$2,$3,'assigned','ready',1,$4,$4,$5,$6)`,
          [
            row.id,
            "SYNTHETIC",
            pack,
            ids.coordinator,
            row.technician_id,
            row.team_id,
          ],
        );
        await recordCaseEvent(
          db,
          row,
          ids.coordinator,
          "assign",
          "assignment",
          { recipientId: ids.outsider, title: "synthetic-private-value" },
        );
      });
      return row;
    }
    try {
      // Minimal pre-26 schema isolates the migration and its policy dependencies.
      await pool.query(`
      CREATE TABLE schema_migrations(version integer PRIMARY KEY);
      CREATE TABLE memberships(subject_id uuid PRIMARY KEY,username text,display_name text,roles text[],enabled boolean DEFAULT true);
      CREATE TABLE team_members(team_id text,subject_id uuid REFERENCES memberships(subject_id),PRIMARY KEY(team_id,subject_id));
      CREATE TABLE cases(id uuid PRIMARY KEY,code text,pack_id text,status text,sync_status text,revision integer,
        reporter_id uuid,coordinator_id uuid,technician_id uuid,approver_id uuid,team_id text,adapter text,intake_team_id text,access_ids uuid[]);
      CREATE TABLE case_events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,case_id uuid REFERENCES cases(id),actor_id uuid,
        action text,from_status text,to_status text,details jsonb,revision integer,command_id uuid,created_at timestamptz DEFAULT now());
      CREATE TABLE case_notifications(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,case_id uuid REFERENCES cases(id),event_id bigint REFERENCES case_events(id),
        recipient_id uuid REFERENCES memberships(subject_id),created_at timestamptz DEFAULT now(),UNIQUE(event_id,recipient_id));
    `);
      for (const [name, id] of Object.entries(ids))
        await pool.query(
          "INSERT INTO memberships(subject_id,username,display_name,roles) VALUES($1,$2,$2,$3)",
          [
            id,
            name,
            [
              name === "tech" || name === "second"
                ? "technician"
                : name === "coordinator"
                  ? "coordinator"
                  : "admin",
            ],
          ],
        );
      await t.test(
        "migration on pre-existing G03 inbox data preserves every old value and repeats safely",
        async () => {
          const legacyId = randomUUID();
          await pool.query(
            "INSERT INTO cases(id,code,pack_id,status,revision) VALUES($1,'SYNTHETIC-LEGACY','g03','assigned',1)",
            [legacyId],
          );
          await transaction(async (db) => {
            await recordCaseEvent(
              db,
              {
                id: legacyId,
                pack_id: "g03",
                status: "assigned",
                revision: 1,
                access_ids: [ids.tech],
              },
              ids.coordinator,
              "assign",
              "assignment",
              {},
            );
          });
          const before = (
            await pool.query(
              "SELECT id::text,case_id,event_id::text,recipient_id,created_at FROM case_notifications",
            )
          ).rows;
          await transaction(notificationMigration);
          await transaction(notificationMigration);
          assert.deepEqual(
            (
              await pool.query(
                "SELECT version FROM schema_migrations WHERE version IN (26,29) ORDER BY version",
              )
            ).rows.map((row) => row.version),
            [26, 29],
          );
          const eventTypeConstraint = (
            await pool.query(
              `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
               WHERE conrelid='notification_deliveries'::regclass
                 AND conname='notification_deliveries_event_type_check'`,
            )
          ).rows[0].definition as string;
          for (const eventType of [
            "g01.assignment.created",
            "g01.case.created",
            "g01.supplement.requested",
            "g01.case.closed",
          ])
            assert.match(eventTypeConstraint, new RegExp(eventType));
          assert.deepEqual(
            (
              await pool.query(
                "SELECT id::text,case_id,event_id::text,recipient_id,created_at FROM case_notifications",
              )
            ).rows,
            before,
          );
          assert.equal(
            (await pool.query("SELECT * FROM notification_deliveries"))
              .rowCount,
            0,
          );
        },
      );
      // Current enqueue/redrive supports email, while this fixture tests in-app delivery.
      await pool.query(
        "CREATE TABLE notification_email_contacts(subject_id uuid PRIMARY KEY REFERENCES memberships(subject_id),email text,opted_in boolean DEFAULT false); ALTER TABLE notification_deliveries ADD COLUMN dispatch_started_at timestamptz; ALTER TABLE notification_redrive_events ADD COLUMN accept_duplicate_risk boolean NOT NULL DEFAULT false",
      );
      await pool.query(
        "INSERT INTO notification_operator_grants(subject_id,can_view,can_redrive) VALUES($1,true,true)",
        [ids.operator],
      );

      await t.test(
        "individual and team recipients are derived from current server policy; replay and revisions",
        async () => {
          await reset();
          const individual = await assignment();
          assert.deepEqual(
            (
              await pool.query(
                "SELECT recipient_id FROM notification_deliveries",
              )
            ).rows.map((row) => row.recipient_id),
            [ids.tech],
          );
          const event = (
            await pool.query("SELECT id FROM case_events WHERE case_id=$1", [
              individual.id,
            ])
          ).rows[0];
          await transaction(async (db) => {
            await enqueueAssignmentNotifications(db, individual, event.id);
          });
          assert.equal(
            (await pool.query("SELECT * FROM notification_deliveries"))
              .rowCount,
            1,
          );
          await assignment(true);
          assert.equal(
            (await pool.query("SELECT * FROM notification_deliveries"))
              .rowCount,
            3,
          );
          await transaction(async (db) => {
            await recordCaseEvent(
              db,
              { ...individual, revision: 2 },
              ids.coordinator,
              "assign",
              "assignment",
              {},
            );
          });
          assert.equal(
            (await pool.query("SELECT * FROM notification_deliveries"))
              .rowCount,
            4,
          );
          await assignment(false, "g03");
          assert.equal(
            (await pool.query("SELECT * FROM notification_deliveries"))
              .rowCount,
            4,
          );
        },
      );
      await t.test(
        "failed intent insertion rolls back domain state and audit",
        async () => {
          await reset();
          const row = await assignment();
          await pool.query(
            "CREATE FUNCTION fail_intent() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic failure'; END $$; CREATE TRIGGER fail_intent BEFORE INSERT ON notification_deliveries FOR EACH ROW EXECUTE FUNCTION fail_intent()",
          );
          try {
            await assert.rejects(
              transaction(async (db) => {
                await db.query("UPDATE cases SET revision=2 WHERE id=$1", [
                  row.id,
                ]);
                await recordCaseEvent(
                  db,
                  { ...row, revision: 2 },
                  ids.coordinator,
                  "assign",
                  "assignment",
                  {},
                );
              }),
            );
            assert.equal(
              (await pool.query("SELECT revision FROM cases")).rows[0].revision,
              1,
            );
            assert.equal(
              (await pool.query("SELECT * FROM case_events")).rowCount,
              1,
            );
            assert.equal(
              (await pool.query("SELECT * FROM notification_deliveries"))
                .rowCount,
              1,
            );
          } finally {
            await pool.query(
              "DROP TRIGGER fail_intent ON notification_deliveries; DROP FUNCTION fail_intent()",
            );
          }
        },
      );
      await t.test(
        "two workers claim disjoint leases, release row locks before dispatch and fence stale completion",
        async () => {
          await reset();
          await assignment(true);
          const batches = await Promise.all([
            claimNotifications(pool, config),
            claimNotifications(pool, config),
          ]);
          const claims = batches.flat();
          assert.equal(claims.length, 2);
          assert.equal(new Set(claims.map((row) => row.id)).size, 2);
          await transaction(async (db) => {
            await db.query(
              "SELECT id FROM notification_deliveries FOR UPDATE NOWAIT",
            );
          });
          assert.equal((await claimNotifications(pool, config)).length, 0);
          await pool.query(
            "UPDATE notification_deliveries SET lease_until=clock_timestamp()-interval '1 second'",
          );
          const recovered = await claimNotifications(pool, config);
          assert.equal(recovered.length, 2);
          assert.notEqual(recovered[0].lease_owner, claims[0].lease_owner);
          assert.equal(
            await dispatchNotification(pool, claims[0], config),
            false,
          );
          await Promise.all(
            recovered.map((row) => dispatchNotification(pool, row, config)),
          );
          assert.equal(
            (await pool.query("SELECT * FROM case_notifications")).rowCount,
            2,
          );
        },
      );
      await t.test(
        "lease expiry during inbox persistence rolls back the write before recovery",
        async () => {
          await reset();
          await assignment();
          const [claim] = await claimNotifications(pool, config);
          await pool.query(
            "CREATE FUNCTION slow_inbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(0.3); RETURN NEW; END $$; CREATE TRIGGER slow_inbox BEFORE INSERT ON case_notifications FOR EACH ROW EXECUTE FUNCTION slow_inbox()",
          );
          try {
            await pool.query(
              "UPDATE notification_deliveries SET lease_until=clock_timestamp()+interval '200 milliseconds'",
            );
            assert.equal(
              await dispatchNotification(pool, claim, config),
              false,
            );
            assert.equal(
              (await pool.query("SELECT * FROM case_notifications")).rowCount,
              0,
            );
          } finally {
            await pool.query(
              "DROP TRIGGER slow_inbox ON case_notifications; DROP FUNCTION slow_inbox()",
            );
          }
          await runNotificationBatch(pool, config);
          assert.equal(
            (await pool.query("SELECT * FROM case_notifications")).rowCount,
            1,
          );
        },
      );
      await t.test("recovery after an inbox write is idempotent", async () => {
        await reset();
        await assignment();
        const [claim] = await claimNotifications(pool, config);
        await pool.query(
          "INSERT INTO case_notifications(case_id,event_id,recipient_id,delivery_id) SELECT aggregate_id,event_id,recipient_id,id FROM notification_deliveries",
        );
        assert.equal(await dispatchNotification(pool, claim, config), true);
        assert.equal(
          (await pool.query("SELECT * FROM case_notifications")).rowCount,
          1,
        );
        assert.equal(await dispatchNotification(pool, claim, config), false);
      });
      await t.test(
        "transient errors are redacted, delayed and retried with a finite attempt budget",
        async () => {
          await reset();
          await assignment();
          await pool.query(
            "CREATE FUNCTION fail_inbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic-private-value access_token=private'; END $$; CREATE TRIGGER fail_inbox BEFORE INSERT ON case_notifications FOR EACH ROW EXECUTE FUNCTION fail_inbox()",
          );
          try {
            const bounded = { ...config, maxAttempts: 2 };
            await runNotificationBatch(pool, bounded);
            let row = (
              await pool.query("SELECT * FROM notification_deliveries")
            ).rows[0];
            assert.equal(row.status, "retry_wait");
            assert.equal(row.attempts, 1);
            assert.equal(row.last_error_code, "TEMPORARY_DELIVERY_FAILURE");
            assert.ok(row.next_attempt_at > row.last_error_at);
            assert.equal((await claimNotifications(pool, bounded)).length, 0);
            await pool.query(
              "UPDATE notification_deliveries SET next_attempt_at=clock_timestamp()-interval '1 second'",
            );
            await runNotificationBatch(pool, bounded);
            row = (await pool.query("SELECT * FROM notification_deliveries"))
              .rows[0];
            assert.equal(row.status, "dead_letter");
            assert.equal(row.attempts, 2);
            assert.equal(
              (await pool.query("SELECT * FROM case_notifications")).rowCount,
              0,
            );
          } finally {
            await pool.query(
              "DROP TRIGGER fail_inbox ON case_notifications; DROP FUNCTION fail_inbox()",
            );
          }
        },
      );
      await t.test(
        "repeated crashes also exhaust the retry budget",
        async () => {
          await reset();
          await assignment();
          const bounded = { ...config, maxAttempts: 1 };
          await claimNotifications(pool, bounded);
          await pool.query(
            "UPDATE notification_deliveries SET lease_until=clock_timestamp()-interval '1 second'",
          );
          assert.equal((await claimNotifications(pool, bounded)).length, 0);
          assert.equal(
            (
              await pool.query(
                "SELECT last_error_code FROM notification_deliveries",
              )
            ).rows[0].last_error_code,
            "ATTEMPTS_EXHAUSTED",
          );
        },
      );
      await t.test(
        "dispatch rejects revoked membership, team binding and unsupported event version",
        async () => {
          for (const mode of ["disabled", "team", "schema"]) {
            await reset();
            await assignment(mode === "team");
            if (mode === "disabled")
              await pool.query(
                "UPDATE memberships SET enabled=false WHERE subject_id=$1",
                [ids.tech],
              );
            if (mode === "team") await pool.query("DELETE FROM team_members");
            if (mode === "schema")
              await pool.query(
                "UPDATE notification_deliveries SET schema_version=2",
              );
            await runNotificationBatch(pool, config);
            assert.equal(
              (
                await pool.query(
                  "SELECT * FROM notification_deliveries WHERE status<>'dead_letter'",
                )
              ).rowCount,
              0,
            );
            assert.equal(
              (await pool.query("SELECT * FROM case_notifications")).rowCount,
              0,
            );
          }
        },
      );
      await t.test(
        "inbox ownership, keyset pagination, detail and idempotent read acknowledgements",
        async () => {
          await reset();
          for (let i = 0; i < 3; i++) await assignment();
          await runNotificationBatch(pool, config);
          const response = await request("/inbox?limit=2");
          const first = await response.json();
          assert.equal(response.status, 200, JSON.stringify(first));
          assert.equal(first.items.length, 2);
          assert.ok(BigInt(first.items[0].id) > BigInt(first.items[1].id));
          const second = await (
            await request("/inbox?limit=2&before=" + first.nextCursor)
          ).json();
          assert.equal(second.items.length, 1);
          assert.ok(BigInt(second.items[0].id) < BigInt(first.items[1].id));
          const id = first.items[0].id;
          assert.equal((await request("/inbox/" + id)).status, 200);
          const read = await (await request(`/inbox/${id}/read`, {})).json();
          assert.deepEqual(
            await (await request(`/inbox/${id}/read`, {})).json(),
            read,
          );
          assert.equal(
            (
              await pool.query(
                "SELECT * FROM notification_deliveries WHERE status='delivered'",
              )
            ).rowCount,
            3,
          );
          actor = ids.outsider;
          assert.deepEqual((await (await request("/inbox")).json()).items, []);
          assert.equal((await request("/inbox/" + id)).status, 404);
          assert.equal((await request(`/inbox/${id}/read`, {})).status, 404);
          assert.equal(
            (await request("/inbox?recipientId=" + ids.tech)).status,
            400,
          );
          assert.equal(
            (await request("/inbox/9223372036854775808")).status,
            400,
          );
        },
      );
      await t.test(
        "read-time membership, role, assignment and team ACL revocations hide old content",
        async () => {
          for (const mode of ["disabled", "role", "assignment", "team"]) {
            await reset();
            await assignment(mode === "team");
            await runNotificationBatch(pool, config);
            const inbox = await (await request("/inbox")).json();
            const id = inbox.items[0].id;
            if (mode === "disabled")
              await pool.query(
                "UPDATE memberships SET enabled=false WHERE subject_id=$1",
                [ids.tech],
              );
            if (mode === "role")
              await pool.query(
                "UPDATE memberships SET roles='{}' WHERE subject_id=$1",
                [ids.tech],
              );
            if (mode === "assignment")
              await pool.query("UPDATE cases SET technician_id=$1", [
                ids.second,
              ]);
            if (mode === "team")
              await pool.query("DELETE FROM team_members WHERE subject_id=$1", [
                ids.tech,
              ]);
            assert.equal(
              (await (await request("/inbox")).json()).items.length,
              0,
            );
            assert.equal((await request("/inbox/" + id)).status, 404);
            assert.equal((await request(`/inbox/${id}/read`, {})).status, 404);
          }
        },
      );
      await t.test(
        "dead-letter view and redrive have separate capabilities, reason, audit and stable identity",
        async () => {
          await reset();
          await assignment();
          await pool.query(
            "UPDATE notification_deliveries SET schema_version=2",
          );
          await runNotificationBatch(pool, config);
          const delivery = (
            await pool.query("SELECT id FROM notification_deliveries")
          ).rows[0];
          assert.equal((await request("/ops/dead-letter")).status, 403);
          assert.equal(
            (await request(`/ops/${delivery.id}/redrive`, { reason: "retry" }))
              .status,
            403,
          );
          assert.equal(
            (await pool.query("SELECT * FROM notification_redrive_events"))
              .rowCount,
            0,
          );
          actor = ids.operator;
          const list = await (await request("/ops/dead-letter")).json();
          assert.deepEqual(
            Object.keys(list.items[0]).sort(),
            [
              "id",
              "eventId",
              "attempts",
              "errorCode",
              "errorAt",
              "createdAt",
            ].sort(),
          );
          assert.equal(
            (await request(`/ops/${delivery.id}/redrive`, { reason: " " }))
              .status,
            400,
          );
          await pool.query(
            "UPDATE notification_operator_grants SET can_redrive=false",
          );
          assert.equal(
            (await request(`/ops/${delivery.id}/redrive`, { reason: "retry" }))
              .status,
            403,
          );
          await pool.query(
            "UPDATE notification_operator_grants SET can_redrive=true,can_view=false",
          );
          assert.equal((await request("/ops/dead-letter")).status, 403);
          assert.equal(
            (
              await request(`/ops/${delivery.id}/redrive`, {
                reason: "Synthetic schema fixed",
              })
            ).status,
            200,
          );
          const duplicate = await (
            await request(`/ops/${delivery.id}/redrive`, {
              reason: "Synthetic schema fixed",
            })
          ).json();
          assert.equal(duplicate.redriven, false);
          assert.equal(
            (
              await request(`/ops/${delivery.id}/redrive`, {
                reason: "Different reason",
              })
            ).status,
            409,
          );
          await runNotificationBatch(pool, config); // fails again with version 2
          assert.equal(
            (
              await (
                await request(`/ops/${delivery.id}/redrive`, {
                  reason: "Synthetic schema fixed",
                })
              ).json()
            ).redriven,
            false,
          );
          assert.equal(
            (await pool.query("SELECT * FROM notification_redrive_events"))
              .rowCount,
            1,
          );
          assert.equal(
            (await pool.query("SELECT id FROM notification_deliveries")).rows[0]
              .id,
            delivery.id,
          );
          await pool.query(
            "UPDATE notification_deliveries SET schema_version=1",
          );
          assert.equal(
            (
              await request(
                `/ops/${delivery.id}/redrive`,
                { reason: "Version corrected" },
                randomUUID(),
              )
            ).status,
            200,
          );
          await runNotificationBatch(pool, config);
          assert.equal(
            (await pool.query("SELECT status FROM notification_deliveries"))
              .rows[0].status,
            "delivered",
          );
          assert.equal(
            (await (await request("/inbox")).json()).items.length,
            0,
          );
          await pool.query(
            "UPDATE notification_operator_grants SET can_view=true",
          );
          assert.equal((await request("/ops/stats")).status, 200);
        },
      );
      await t.test(
        "disabled worker/channel retain durable pending intents and audit",
        async () => {
          await reset();
          await assignment();
          await runNotificationBatch(pool, { ...config, enabled: false });
          await runNotificationBatch(pool, {
            ...config,
            channelEnabled: false,
          });
          assert.equal(
            (await pool.query("SELECT status FROM notification_deliveries"))
              .rows[0].status,
            "pending",
          );
          assert.equal(
            (await pool.query("SELECT * FROM case_events")).rowCount,
            1,
          );
          await runNotificationBatch(pool, config);
          assert.equal(
            (await pool.query("SELECT * FROM case_notifications")).rowCount,
            1,
          );
        },
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end();
      // Schema was created above from a UUID; never touch application schemas.
      await admin.query(`DROP SCHEMA ${schema} CASCADE`);
      await admin.end();
    }
  },
);
