// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { createApp } from "./app.js";
import { remoteKey } from "./auth.js";
import { migrate, pool, technicianId } from "./db.js";
import { Flowable } from "./workflow.js";
import { ObjectStore } from "./storage.js";
import { ClamScanner } from "./scanner.js";
import { coreConnectorRouter } from "./core-connector.js";
import {
  CoreConnection,
  RemoteObjectStore,
  RemoteWorkflow,
} from "./remote-core.js";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}
const issuer = required("OIDC_ISSUER");
const coreOnly = process.env.SIROCCO_RUNTIME_MODE === "core";
const schoolops = coreOnly ? undefined : await import("./schoolops.js");
const connection = process.env.CORE_API_URL
  ? new CoreConnection(
      process.env.CORE_API_URL,
      required("CORE_CONNECTOR_TOKEN"),
    )
  : undefined;
const localStore = connection ? undefined : new ObjectStore();
const store = connection ? new RemoteObjectStore(connection) : localStore!;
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
    await migrate({ coreOnly });
    await store.ready();
    await workflow.ready();
    definition = await workflow.deploy(required("BPMN_PATH"));
    if (!coreOnly) {
      g01Definition = await schoolops!.initializeSchoolOps(pool, workflow);
    }
    initialized = true;
    console.log(
      coreOnly ? "Core foundation ready." : "SchoolOps workflows ready.",
    );
  } catch (error) {
    console.warn(
      "Waiting for core services:",
      error instanceof Error ? error.message : "Unavailable",
    );
  } finally {
    initializing = false;
  }
}
const createRuntime = schoolops?.createSchoolOpsApp || createApp;
const app = createRuntime({
  coreOnly,
  connector:
    coreOnly && process.env.CORE_CONNECTOR_TOKEN
      ? coreConnectorRouter(
          workflow,
          localStore!,
          new ClamScanner(),
          process.env.CORE_CONNECTOR_TOKEN,
        )
      : undefined,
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
    if (!initialized || !definition || (!coreOnly && !g01Definition))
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
