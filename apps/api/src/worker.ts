// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { remindOverdueIntake } from "./facility-response.js";
import { pool, migrate } from "./db.js";
import { Flowable } from "./workflow.js";
import { ObjectStore } from "./storage.js";
import { ClamScanner } from "./scanner.js";
import { scanNextFoundationFile } from "./foundation-files.js";
import { executeCommand } from "./outbox.js";
import { routeEnvironmentEpisode } from "./environment-routing.js";
import { enabledPacks } from "./enabled-packs.js";
import { scanNextEvidence } from "./evidence.js";
import {
  archiveNextObservation,
  environmentArchiveAge,
} from "./environment-archive.js";
import {
  CoreConnection,
  RemoteObjectStore,
  RemoteWorkflow,
  RemoteScanner,
} from "./remote-core.js";

const connection = process.env.CORE_API_URL
  ? new CoreConnection(
      process.env.CORE_API_URL,
      process.env.CORE_CONNECTOR_TOKEN || "",
    )
  : undefined;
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
const archiveAgeHours = environmentArchiveAge();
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
  lane(() => executeCommand(pool, workflow), 1000),
  lane(
    () =>
      enabledPacks().includes("g01")
        ? remindOverdueIntake(pool)
        : Promise.resolve(),
    15000,
  ),
  lane(async () => {
    if (!enabledPacks().includes("g02")) return;
    const routed = await routeEnvironmentEpisode(pool);
    if (routed) await executeCommand(pool, workflow, routed.commandId);
  }, 1000),
  lane(
    () => archiveNextObservation(pool, store, scanner, archiveAgeHours),
    5000,
  ),
  lane(async () => {
    await store.ready();
    await scanNextEvidence(pool, store, scanner);
  }, 1000),
  lane(async () => {
    await store.ready();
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
await pool.end();
