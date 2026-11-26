// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { syncSiuRooms } from "./room-source.js";
import { remoteKey } from "./auth.js";
import { migrate, pool, technicianId } from "./db.js";
import { Flowable } from "./workflow.js";
import { ObjectStore } from "./storage.js";
import { createSchoolOpsApp, initializeSchoolOps } from "./schoolops.js";
import { RemoteObjectStore, RemoteWorkflow } from "./remote-core.js";

import { configuredCoreConnection } from "./core-connection.js";
import { configuredApprovalRecords } from "./approval-record.js";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}
const issuer = required("OIDC_ISSUER");
const connection = configuredCoreConnection();
const store = connection
  ? new RemoteObjectStore(connection)
  : new ObjectStore();
const workflow = connection
  ? new RemoteWorkflow(connection)
  : new Flowable(
      required("FLOWABLE_URL"),
      required("FLOWABLE_USER"),
      required("FLOWABLE_PASSWORD"),
    );
let definition: string | undefined;
let g01Definition: string | undefined;
let initializing = false;
let initialized = false;
async function initialize() {
  if (initializing || initialized) return;
  initializing = true;
  try {
    await migrate();
    await syncSiuRooms(pool);
    await store.ready();
    await workflow.ready();
    definition = await workflow.deploy(required("BPMN_PATH"));
    g01Definition = await initializeSchoolOps(pool, workflow);
    initialized = true;
    console.log("SchoolOps workflows ready.");
  } catch (error) {
    console.warn(
      "Waiting for core services:",
      error instanceof Error ? error.message : "Unavailable",
    );
  } finally {
    initializing = false;
  }
}
const app = createSchoolOpsApp({
  approvalRecords: configuredApprovalRecords(),
  store,
  pool,
  workflow,
  issuer,
  audience: required("OIDC_AUDIENCE"),
  key: remoteKey(required("OIDC_JWKS_URL")),
  technicianId,
  definitionId: () => definition,
  g01DefinitionId: () => g01Definition,
  readiness: async () => {
    if (!initialized || !definition || !g01Definition)
      throw new Error("Initializing");
    await Promise.all([
      pool.query("SELECT 1"),
      workflow.ready(),
      fetch(
        process.env.OIDC_DISCOVERY_URL ||
          `${issuer}/.well-known/openid-configuration`,
        { signal: AbortSignal.timeout(4000) },
      ).then((r) => {
        if (!r.ok) throw new Error("Identity unavailable");
      }),
    ]);
    return { database: "ready", identity: "ready", workflow: "ready" };
  },
});
const server = app.listen(Number(process.env.PORT || 3000), "0.0.0.0", () =>
  console.log(`SchoolOps API listening on ${process.env.PORT || 3000}`),
);
await initialize();
const timer = setInterval(() => void initialize(), 5000);
async function shutdown() {
  clearInterval(timer);
  server.close();
  await pool.end();
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
