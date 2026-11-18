// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { smtpConfig, createSmtpSender } from "./smtp.js";
import { runEmailBatch } from "./email-notifications.js";
import { remindFacilitySla } from "./facility-sla.js";
import { remindOverdueIntake } from "./facility-response.js";
import { pool, migrate } from "./db.js";
import { Flowable } from "./workflow.js";
import { ObjectStore } from "./storage.js";
import { ClamScanner } from "./scanner.js";
import { scanNextFoundationFile } from "./foundation-files.js";
import { executeCommand } from "./outbox.js";
import { enabledPacks } from "./enabled-packs.js";
import { scanNextEvidence } from "./evidence.js";
import {
  RemoteObjectStore,
  RemoteWorkflow,
  RemoteScanner,
} from "./remote-core.js";

import { configuredCoreConnection } from "./core-connection.js";
import { notificationConfig, runNotificationBatch } from "./notifications.js";

const connection = configuredCoreConnection();
const workflow = connection
  ? new RemoteWorkflow(connection)
  : new Flowable(
      process.env.FLOWABLE_URL!,
      process.env.FLOWABLE_USER!,
      process.env.FLOWABLE_PASSWORD!,
    );
const store = connection
    ? new RemoteObjectStore(connection)
    : new ObjectStore(),
  scanner = connection ? new RemoteScanner(connection) : new ClamScanner();
let stopping = false;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});
await migrate();
const notifications = notificationConfig();
const smtp = smtpConfig();
const mail = smtp.enabled ? createSmtpSender(smtp) : null;
console.log("Workflow and evidence worker started");
// Separate lanes: scanner outage must not block workflow reconciliation or heartbeats.
async function lane(job: () => Promise<unknown>, interval: number) {
  while (!stopping) {
    try {
      await job();
    } catch (e) {
      console.warn("Worker retry:", (e as Error).message);
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}
await Promise.all([
  lane(() => mail && enabledPacks().includes("g01") ? runEmailBatch(pool, notifications, smtp, mail.send) : Promise.resolve(), notifications.pollMs),
  lane(async () => {
    if (!enabledPacks().includes("g01")) return;
    try {
      await runNotificationBatch(pool, notifications);
    } catch {
      console.warn("Notification batch unavailable");
    }
  }, notifications.pollMs),
  lane(() => executeCommand(pool, workflow), 1000),
  lane(
    () =>
      enabledPacks().includes("g01")
        ? Promise.all([remindOverdueIntake(pool), remindFacilitySla(pool)])
        : Promise.resolve(),
    15000,
  ),
  lane(async () => {
    // A remote readiness check includes the scanner. Let the file attempt
    // record the outage and schedule a retry instead of leaving it pending.
    if (!connection) await store.ready();
    await scanNextEvidence(pool, store, scanner);
  }, 1000),
  lane(async () => {
    if (!connection) await store.ready();
    await scanNextFoundationFile(pool, store, scanner);
  }, 1000),
  lane(
    () =>
      pool.query(
        "INSERT INTO worker_heartbeat(id) VALUES($1) ON CONFLICT(id) DO UPDATE SET last_seen=now()",
        ["phase3"],
      ),
    3000,
  ),
]);
mail?.close();
await pool.end();
