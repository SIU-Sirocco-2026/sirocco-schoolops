// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { local, parseLocalEnv } from "./local-config.mjs";
import { assertLocalStartup } from "./local-secrets.mjs";
import { startupRevision } from "./startup-revision.mjs";
import {
  root,
  compose,
  ensureDocker,
} from "./ops-lib.mjs";
await assertLocalStartup(root);
ensureDocker();
const source = await startupRevision();
const version = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
).version;
const connected = process.argv.includes("--connected");
let connectorEnv = {};
try {
  connectorEnv = parseLocalEnv(
    await readFile(join(root, ".local/core-connector.env"), "utf8"),
  );
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const runtimeEnv = { ...connectorEnv, ...process.env };
if (connected && !runtimeEnv.CORE_CONNECTOR_TOKEN)
  throw new Error("Chạy pnpm demo:core:link:init trước khi kết nối Core.");
const files = connected
  ? ["-f", "compose.yaml", "-f", "compose.connected.yaml"]
  : [];
if (
  connected &&
  compose(["ps", "-a", "-q", "keycloak", "flowable", "seaweedfs"]).trim()
)
  throw new Error("Dùng COMPOSE_PROJECT_NAME mới cho SchoolOps kết nối Core.");
console.log(`Building SchoolOps ${version} from ${source}.`);
console.log(`Web: ${local.webOrigin}; đăng nhập: ${local.authOrigin}.`);
console.log(
  compose(
    [...files, "up", "-d", "--build", "--wait", "--wait-timeout", "360"],
    {
      env: {
        ...runtimeEnv,
        SIROCCO_SOURCE_REVISION: source,
        SIROCCO_APP_VERSION: version,
      },
      timeout: 1200000,
    },
  ),
);
const readiness = await fetch(`${local.webOrigin}/api/health/ready`, {
  redirect: "manual",
  signal: AbortSignal.timeout(10000),
});
if (readiness.status !== 200)
  throw new Error(`SchoolOps gateway chưa sẵn sàng (HTTP ${readiness.status}).`);
