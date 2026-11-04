// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { local, readLocalEnv } from "./local-config.mjs";
import { assertLocalStartup } from "./local-secrets.mjs";
import {
  root,
  compose,
  ensureDocker,
  sourceRevision,
  run,
} from "./ops-lib.mjs";
await assertLocalStartup(root);
ensureDocker();
let source;
try {
  source =
    sourceRevision() +
    (run("git", ["status", "--porcelain"]).trim() ? "-dirty" : "");
} catch {
  source = (await readFile(join(root, "SOURCE-REVISION"), "utf8")).trim();
  if (!/^[a-f0-9]{40}$/.test(source))
    throw new Error("Source revision metadata is missing");
}
const version = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
).version;
const coreOnly = process.argv.includes("--core-only");
const files = coreOnly ? ["-f", "compose.yaml", "-f", "compose.core.yaml"] : [];
if (coreOnly) {
  const project = readLocalEnv(root).COMPOSE_PROJECT_NAME;
  if (!project || compose(["ps", "-a", "-q", "web", "worker"]).trim()) {
    throw new Error("Dùng COMPOSE_PROJECT_NAME riêng cho Core, không trùng project SchoolOps.");
  }
}
console.log(
  `Building ${coreOnly ? "Sirocco Core" : "SchoolOps"} ${version} from ${source}.`,
);
console.log(
  `${coreOnly ? "Gateway" : "Web"}: ${local.webOrigin}; đăng nhập: ${local.authOrigin}.`,
);
console.log(
  compose(
    [
      ...files,
      "up", "-d", "--build", "--wait", "--wait-timeout", "360",
      ...(coreOnly ? ["gateway", "clamav"] : []),
    ],
    {
      env: {
        ...process.env,
        SIROCCO_SOURCE_REVISION: source,
        SIROCCO_APP_VERSION: version,
      },
      timeout: 1200000,
    },
  ),
);
