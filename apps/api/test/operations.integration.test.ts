// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import express from "express";
import pg from "pg";
import { pool, migrate } from "../src/db.js";
import { seedCampusReference } from "../src/campus-reference.js";
import { operationsRouter } from "../src/operations.js";
import { emailPreferencesRouter } from "../src/email-preferences.js";
import { assetMaintenanceRouter } from "../src/asset-maintenance.js";
import { notificationOperatorRouter } from "../src/notification-http.js";
import {
  notificationConfig,
  claimNotifications,
  dispatchNotification,
} from "../src/notifications.js";
import {
  claimEmailNotifications,
  dispatchEmailNotification,
  runEmailBatch,
} from "../src/email-notifications.js";
import { createSmtpSender, smtpConfig } from "../src/smtp.js";
import { recordCaseEvent } from "../src/outbox.js";
import { createCaseRecord } from "../src/case-create.js";
import { readPack, installPack, activatePack } from "../src/packs.js";

const url = process.env.OPS_TEST_DATABASE_URL;
test(
  "operations, maintenance and SMTP: real PostgreSQL, HTTP and local Mailpit inbox",
  { skip: !url },
  async (t) => {
    assert.equal(process.env.DATABASE_URL, url);
    assert.equal(new URL(url!).hostname, "127.0.0.1");
    assert.equal(
      new URL(url!).pathname,
      "/schoolops_business_tests_operations",
    );
    const schema = "operations_test_" + randomUUID().replaceAll("-", "");
    const adminPool = new pg.Pool({ connectionString: url });
    await adminPool.query(`CREATE SCHEMA ${schema}`);
    // Business dates use the institution's zone even when PostgreSQL runs elsewhere.
    pool.options.options = `-c search_path=${schema} -c timezone=Pacific/Honolulu`;
    t.after(async () => {
      await pool.end();
      await adminPool.query(`DROP SCHEMA ${schema} CASCADE`);
      await adminPool.end();
    });
    await migrate();
    await migrate();
    await seedCampusReference(pool);
    const admin = "55555555-5555-4555-8555-555555555555",
      tech = "33333333-3333-4333-8333-333333333333",
      reporter = "11111111-1111-4111-8111-111111111111",
      coordinator = "22222222-2222-4222-8222-222222222222";
    const app = express().use(express.json());
    app.use(async (req, res, next) => {
      const user = (
        await pool.query(
          "SELECT * FROM memberships WHERE subject_id=$1 AND enabled",
          [req.header("X-Test-Member")],
        )
      ).rows[0];
      if (!user) return res.sendStatus(403);
      res.locals.principal = {
        id: user.subject_id,
        username: user.username,
        roles: user.roles,
      };
      next();
    });
    app.use("/ops", operationsRouter(pool));
    app.use("/me/email-preferences", emailPreferencesRouter(pool));
    app.use("/assets", assetMaintenanceRouter(pool));
    app.use("/notifications", notificationOperatorRouter(pool));
    app.use((e: any, _req: any, res: any, _next: any) =>
      res
        .status(e.status || 500)
        .json({ error: { code: e.code, message: e.message } }),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(async () => {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    });
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    async function call(
      user: string,
      path: string,
      body?: unknown,
      method = body ? "POST" : "GET",
      key = randomUUID(),
    ) {
      const r = await fetch(base + path, {
        method,
        headers: {
          "X-Test-Member": user,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await r.text();
      return {
        status: r.status,
        body: r.headers.get("Content-Type")?.includes("json")
          ? JSON.parse(text)
          : text,
      };
    }
    assert.equal((await call(reporter, "/ops/status")).status, 403);
    assert.equal((await call(reporter, "/ops/metrics")).status, 403);
    assert.equal((await call(tech, "/ops/email-contacts")).status, 403);
    // Every active persona can manage only their own contact, including roles
    // which do not currently have email events. These accounts are test-only.
    for (const role of ["reporter", "coordinator", "technician", "approver", "safety_reporter", "safety_officer", "admin"]) {
      const id = randomUUID();
      await pool.query("INSERT INTO memberships(subject_id,username,display_name,roles) VALUES($1,$2,$2,$3)", [id, `email-check-${id}`, [role]]);
      const path = "/me/email-preferences";
      const initial = await call(id, path);
      assert.equal(initial.status, 200);
      assert.equal(initial.body.email, "");
      assert.equal(initial.body.emailSupported, ["reporter", "technician"].includes(role));
      const input = { email: `${role}@local.invalid`, optedIn: true, revision: 0 };
      assert.equal((await call(id, path, { ...input, subjectId: tech }, "PUT")).status, 400);
      assert.equal((await call(id, path, { ...input, email: "bad\r\nBcc:attacker@local.invalid" }, "PUT")).status, 400);
      assert.equal((await call(id, path, input, "PUT")).status, 200);
      assert.equal((await call(id, path, input, "PUT")).status, 409);
      assert.equal((await call(id, path)).body.email, input.email);
      const concurrent = await Promise.all([
        call(id, path, { ...input, email: "changed@local.invalid", revision: 1 }, "PUT"),
        call(id, path, { ...input, optedIn: false, revision: 1 }, "PUT"),
      ]);
      assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 409]);
      const current = (await call(id, path)).body;
      assert.equal((await call(id, path, { email: current.email, optedIn: false, revision: 2 }, "PUT")).status, 200);
      assert.equal((await call(id, path)).body.optedIn, false);
      assert.equal((await pool.query("SELECT count(*)::int AS n FROM campus_events WHERE entity_type='notification_contact' AND entity_id=$1::text AND actor_id=$1::uuid", [id])).rows[0].n, 3);
      assert.equal((await pool.query("SELECT count(*)::int AS n FROM notification_email_contacts WHERE subject_id=$1", [tech])).rows[0].n, 0);
      await pool.query("UPDATE memberships SET enabled=false WHERE subject_id=$1", [id]);
      assert.equal((await call(id, path)).status, 403);
      assert.equal((await call(id, path, { ...input, revision: 3 }, "PUT")).status, 403);
    }
    const contact = {
      email: "technician@local.invalid",
      optedIn: true,
      revision: 0,
    };
    assert.equal(
      (await call(admin, "/ops/email-contacts/" + tech, contact, "PUT")).status,
      200,
    );
    assert.equal(
      (await call(admin, "/ops/email-contacts/" + tech, contact, "PUT")).status,
      409,
    );
    assert.equal(
      (
        await call(
          admin,
          "/ops/email-contacts/" + reporter,
          {
            email: "reporter@local.invalid",
            optedIn: true,
            revision: 0,
          },
          "PUT",
        )
      ).status,
      200,
    );
    const workflow: any = {
      deployXml: async () => randomUUID(),
      request: async () => ({}),
    };
    const definition = await readPack(
      fileURLToPath(new URL("../../../packs/g01/v4", import.meta.url)),
    );
    const installed = await installPack(pool, workflow, definition, null);
    await activatePack(pool, workflow, "g01", "4.0.0", null);
    const db = await pool.connect();
    let assigned: any;
    try {
      await db.query("BEGIN");
      const created = await createCaseRecord(db, {
        payload: {
          title: "Synthetic private title not for email",
          roomId: "A101",
          description: "Synthetic private description must never be mailed",
        },
        pack: installed,
        reporterId: reporter,
        coordinatorId: coordinator,
        actorId: reporter,
        key: randomUUID(),
        hash: "test",
      });
      assert.ok(created);
      assigned = (
        await db.query(
          "UPDATE cases SET status='assigned',sync_status='ready',technician_id=$2 WHERE id=$1 RETURNING *",
          [created.row.id, tech],
        )
      ).rows[0];
      await db.query("COMMIT");
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
    async function assignment() {
      const db = await pool.connect();
      try {
        await db.query("BEGIN");
        await recordCaseEvent(
          db,
          assigned,
          coordinator,
          "assign",
          "assignment",
          {},
        );
        await db.query("COMMIT");
      } catch (e) {
        await db.query("ROLLBACK");
        throw e;
      } finally {
        db.release();
      }
    }
    const config = notificationConfig({ NOTIFICATION_JITTER_MS: "0" });
    const smtp = smtpConfig({
      SMTP_ENABLED: "true",
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: process.env.OPS_SMTP_PORT,
      SMTP_ALLOW_INSECURE_LOCAL: "true",
      SMTP_FROM: "schoolops@local.invalid",
      APP_PUBLIC_ORIGIN: "http://localhost:3001",
    });
    const mail = createSmtpSender(smtp);
    t.after(() => mail.close());
    await assignment();
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM notification_deliveries WHERE channel='email'",
        )
      ).rows[0].n,
      1,
    );
    const inApp = await claimNotifications(pool, config);
    assert.equal(inApp.length, 1);
    await dispatchNotification(pool, inApp[0]!, config);
    assert.equal(
      await runEmailBatch(pool, config, smtpConfig({}), mail.send),
      0,
    );
    const parallel = await Promise.all(
      Array.from({ length: 5 }, () =>
        claimEmailNotifications(pool, config, smtp),
      ),
    );
    assert.equal(parallel.flat().length, 1);
    await dispatchEmailNotification(
      pool,
      parallel.flat()[0]!,
      config,
      smtp,
      mail.send,
    );
    assert.equal(await runEmailBatch(pool, config, smtp, mail.send), 0);
    async function inbox() {
      const r = await fetch(process.env.OPS_MAILPIT_URL! + "/api/v1/messages");
      assert.equal(r.status, 200);
      return r.json();
    }
    const received = await inbox();
    assert.equal(received.total, 1);
    const message = await fetch(
      process.env.OPS_MAILPIT_URL! +
        "/api/v1/message/" +
        received.messages[0].ID,
    ).then((r) => r.json());
    assert.match(message.Text, /\?view=g01&case=/);
    assert.ok(!JSON.stringify(message).includes(assigned.title));
    assert.ok(!JSON.stringify(message).includes(assigned.description));
    await assignment();
    await pool.query(
      "UPDATE notification_email_contacts SET opted_in=false WHERE subject_id=$1",
      [tech],
    );
    await runEmailBatch(pool, config, smtp, mail.send);
    assert.equal((await inbox()).total, 1);
    assert.ok(
      (
        await pool.query(
          "SELECT 1 FROM notification_deliveries WHERE last_error_code='RECIPIENT_OPTED_OUT'",
        )
      ).rowCount,
    );
    await pool.query(
      "UPDATE notification_email_contacts SET opted_in=true WHERE subject_id=$1",
      [tech],
    );
    await assignment();
    await pool.query(
      "UPDATE memberships SET enabled=false WHERE subject_id=$1",
      [tech],
    );
    await runEmailBatch(pool, config, smtp, mail.send);
    assert.equal((await inbox()).total, 1);
    await pool.query(
      "UPDATE memberships SET enabled=true WHERE subject_id=$1",
      [tech],
    );
    await assignment();
    await runEmailBatch(pool, config, smtp, async () => {
      throw { code: "ESOCKET", command: "DATA" };
    });
    const uncertain = (
      await pool.query(
        "SELECT * FROM notification_deliveries WHERE last_error_code='SMTP_DELIVERY_UNCERTAIN'",
      )
    ).rows[0];
    assert.ok(uncertain);
    assert.equal(await runEmailBatch(pool, config, smtp, mail.send), 0);
    await pool.query(
      "INSERT INTO notification_operator_grants(subject_id,can_view,can_redrive) VALUES($1,true,true)",
      [admin],
    );
    assert.equal(
      (
        await call(admin, "/notifications/" + uncertain.id + "/redrive", {
          reason: "Operator checked local inbox",
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await call(admin, "/notifications/" + uncertain.id + "/redrive", {
          reason: "Operator checked local inbox",
          acceptDuplicateRisk: true,
        })
      ).status,
      200,
    );
    await runEmailBatch(pool, config, smtp, mail.send);
    assert.equal((await inbox()).total, 2);
    await assignment();
    const crashed = await claimEmailNotifications(pool, config, smtp);
    assert.equal(crashed.length, 1);
    await pool.query(
      "UPDATE notification_deliveries SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",
      [crashed[0]!.id],
    );
    assert.equal((await claimEmailNotifications(pool, config, smtp)).length, 0);
    assert.equal(
      (
        await pool.query(
          "SELECT last_error_code FROM notification_deliveries WHERE id=$1",
          [crashed[0]!.id],
        )
      ).rows[0].last_error_code,
      "SMTP_DELIVERY_UNCERTAIN",
    );
    assert.equal((await inbox()).total, 2);
    await assignment();
    await runEmailBatch(pool, config, smtp, async () => {
      throw { code: "ECONNREFUSED", command: "CONN" };
    });
    await pool.query(
      "UPDATE notification_deliveries SET next_attempt_at=now() WHERE channel='email' AND status='retry_wait'",
    );
    await runEmailBatch(pool, config, smtp, mail.send);
    assert.equal((await inbox()).total, 3);

    for (const lifecycle of [
      { action: "workflow_started", status: "assigned" },
      { action: "return_info", status: "supplement" },
      { action: "approve", status: "closed" },
    ]) {
      const lifecycleDb = await pool.connect();
      try {
        await lifecycleDb.query("BEGIN");
        await recordCaseEvent(
          lifecycleDb,
          { ...assigned, status: lifecycle.status },
          coordinator,
          lifecycle.action,
          assigned.status,
          {},
        );
        await lifecycleDb.query("COMMIT");
      } catch (error) {
        await lifecycleDb.query("ROLLBACK");
        throw error;
      } finally {
        lifecycleDb.release();
      }
      await runEmailBatch(pool, config, smtp, mail.send);
    }
    const reporterInbox = await inbox();
    assert.equal(reporterInbox.total, 6);
    const reporterMessages = await Promise.all(
      reporterInbox.messages
        .slice(0, 3)
        .map((item: { ID: string }) =>
          fetch(
            process.env.OPS_MAILPIT_URL! + "/api/v1/message/" + item.ID,
          ).then((response) => response.json()),
        ),
    );
    const reporterMail = JSON.stringify(reporterMessages);
    assert.match(reporterMail, /Đã tiếp nhận hồ sơ/);
    assert.match(reporterMail, /cần bổ sung/);
    assert.match(reporterMail, /đã đóng/);
    assert.ok(!reporterMail.includes(assigned.title));
    assert.ok(!reporterMail.includes(assigned.description));

    const asset = (
      await pool.query(
        "SELECT revision,(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date::text AS today FROM asset_details WHERE asset_id='A101-PROJECTOR'",
      )
    ).rows[0];
    const maintenance = {
      revision: asset.revision,
      performedOn: asset.today,
      nextServiceOn: null,
      summary: "Synthetic inspection and cleaning completed",
      cost: null,
    };
    const key = randomUUID();
    assert.equal(
      (await call(tech, "/assets/A101-PROJECTOR/maintenance", maintenance))
        .status,
      403,
    );
    const writes = await Promise.all([
      call(
        admin,
        "/assets/A101-PROJECTOR/maintenance",
        maintenance,
        "POST",
        key,
      ),
      call(
        admin,
        "/assets/A101-PROJECTOR/maintenance",
        maintenance,
        "POST",
        key,
      ),
    ]);
    assert.deepEqual(writes.map((r) => r.status).sort(), [200, 201]);
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM asset_maintenance_records",
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await call(
          admin,
          "/assets/A101-PROJECTOR/maintenance",
          { ...maintenance, summary: "Changed content for same key" },
          "POST",
          key,
        )
      ).status,
      409,
    );
    assert.equal(
      (await call(admin, "/assets/A101-PROJECTOR/maintenance", maintenance))
        .status,
      409,
    );
    const next = { ...maintenance, revision: asset.revision + 1, cost: 123456 };
    assert.equal(
      (await call(admin, "/assets/A101-PROJECTOR/maintenance", next)).status,
      201,
    );
    const adminHistory = await call(
      admin,
      "/assets/A101-PROJECTOR/maintenance",
    );
    assert.equal(adminHistory.body.items[0].cost, "123456");
    assert.equal(
      adminHistory.body.items[0].performedOn,
      maintenance.performedOn,
    );
    const staffHistory = await call(tech, "/assets/A101-PROJECTOR/maintenance");
    assert.ok(staffHistory.body.items.every((r: any) => r.cost === null));
    assert.equal(
      (
        await call(admin, "/assets/A101-PROJECTOR/maintenance", {
          ...next,
          revision: asset.revision + 2,
          performedOn: "2999-01-01",
        })
      ).status,
      400,
    );
    await pool.query(
      "INSERT INTO worker_heartbeat(id,last_seen) VALUES('phase3',now()-interval '30 seconds') ON CONFLICT(id) DO UPDATE SET last_seen=excluded.last_seen",
    );
    const status = await call(admin, "/ops/status");
    assert.equal(status.status, 200);
    assert.ok(status.body.alerts.includes("WORKER_STALE"));
    assert.ok(!JSON.stringify(status.body).includes(assigned.title));
    const metrics = await call(admin, "/ops/metrics");
    assert.equal(metrics.status, 200);
    assert.match(metrics.body, /schoolops_pool_waiting/);
    assert.ok(!metrics.body.includes(assigned.id));
    t.diagnostic(
      "PASS: in-app/email isolation, real local SMTP, concurrency, opt-out/revocation, uncertain-send recovery/redrive, maintenance replay/revision/cost ACL and admin-only metrics",
    );
  },
);
