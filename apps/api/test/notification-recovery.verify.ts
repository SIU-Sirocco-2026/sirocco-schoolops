// SPDX-License-Identifier: Apache-2.0
// Explicit verifier only. Never included in the ordinary *.test.ts suite.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import pg from "pg";
import { migrate, pool } from "../src/db.js";
import { recordCaseEvent } from "../src/outbox.js";
import {
  notificationConfig,
  runNotificationBatch,
} from "../src/notifications.js";

assert.equal(
  process.env.NOTIFICATION_RECOVERY_SCOPE,
  "isolated-business-check",
);
const url = new URL(process.env.NOTIFICATION_TEST_DATABASE_URL!);
assert.equal(process.env.DATABASE_URL, url.href);
assert.equal(url.hostname, "127.0.0.1");
assert.match(
  url.pathname,
  /^\/schoolops_business_tests_notifications(?:_[a-z0-9]+)?$/,
);
const container = process.env.NOTIFICATION_TEST_POSTGRES_CONTAINER!;
assert.match(container, /^schoolops-sprint-a-postgres(?:-[a-z0-9]+)?$/);
const docker = (...args: string[]) =>
  execFileSync("docker", args, { encoding: "utf8", windowsHide: true });
const inspected = JSON.parse(docker("inspect", container))[0];
assert.ok(
  inspected.NetworkSettings.Ports["5432/tcp"].some(
    (port: any) => port.HostIp === "127.0.0.1" && port.HostPort === url.port,
  ),
);
const suffix = randomUUID().replaceAll("-", "");
const database =
  "schoolops_business_tests_notifications_restore" + suffix.slice(0, 8);
const dump = "/tmp/notification-recovery-" + suffix + ".dump";
const restoredUrl = new URL(url);
restoredUrl.pathname = "/" + database;
const restored = new pg.Pool({ connectionString: restoredUrl.href });
const id = randomUUID();
const actor = "22222222-2222-4222-8222-222222222222";
try {
  await migrate();
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const row = (
      await db.query(
        `INSERT INTO cases(id,title,room_id,description,reporter_id,coordinator_id,technician_id,status,sync_status,
      definition_id,package_version,schema_version,workflow_version,schema_snapshot,idempotency_key,request_hash)
      VALUES($1,'Synthetic recovery fixture','A101','Synthetic only','11111111-1111-4111-8111-111111111111',$2,
      '33333333-3333-4333-8333-333333333333','assigned','ready','synthetic','g01@1.0.0','synthetic','synthetic','{}',$3,'synthetic') RETURNING *`,
        [id, actor, randomUUID()],
      )
    ).rows[0];
    await recordCaseEvent(db, row, actor, "assign", "assignment", {});
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
  const fingerprint = async (source: pg.Pool) =>
    (
      await source.query(
        `SELECT md5(row_to_json(d)::text) AS delivery,md5(row_to_json(e)::text) AS event
     FROM notification_deliveries d JOIN case_events e ON e.id=d.event_id WHERE d.aggregate_id=$1`,
        [id],
      )
    ).rows;
  const before = await fingerprint(pool);
  assert.equal(before.length, 1);
  docker(
    "exec",
    container,
    "pg_dump",
    "-U",
    "postgres",
    "-d",
    url.pathname.slice(1),
    "-Fc",
    "-f",
    dump,
  );
  docker("exec", container, "createdb", "-U", "postgres", database);
  docker(
    "exec",
    container,
    "pg_restore",
    "-U",
    "postgres",
    "-d",
    database,
    "--exit-on-error",
    dump,
  );
  assert.deepEqual(await fingerprint(restored), before);
  await runNotificationBatch(restored, notificationConfig({}));
  await runNotificationBatch(restored, notificationConfig({}));
  assert.equal(
    (
      await restored.query(
        "SELECT status FROM notification_deliveries WHERE aggregate_id=$1",
        [id],
      )
    ).rows[0].status,
    "delivered",
  );
  assert.equal(
    (
      await restored.query(
        "SELECT * FROM case_notifications WHERE case_id=$1",
        [id],
      )
    ).rowCount,
    1,
  );
  assert.deepEqual(await fingerprint(pool), before);
  assert.equal(
    (
      await pool.query(
        "SELECT status FROM notification_deliveries WHERE aggregate_id=$1",
        [id],
      )
    ).rows[0].status,
    "pending",
  );
  const revision = execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
    windowsHide: true,
  }).trim();
  const dirty =
    execFileSync("git", ["status", "--porcelain"], {
      encoding: "utf8",
      windowsHide: true,
    }).trim().length > 0;
  const report = {
    date: new Date().toISOString(),
    revision,
    dirty,
    node: process.version,
    migration: 26,
    postgres: (await pool.query("SHOW server_version")).rows[0].server_version,
    checks: [
      "pending delivery and event fingerprints survive pg_dump/pg_restore",
      "restored worker resumes pending delivery",
      "worker replay creates one inbox entry",
      "source remains pending and unchanged",
    ],
    restoredDatabase: database,
    config: notificationConfig({}),
    limits: [
      "Synthetic isolated PostgreSQL only; no full Core/SchoolOps deployment or object-store restore",
      "Source is a working tree, not a release commit",
    ],
  };
  const directory = new URL("../../../test-results/", import.meta.url);
  await mkdir(directory, { recursive: true });
  await writeFile(
    new URL("notification-recovery.json", directory),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await restored.end();
  await pool.end();
}
