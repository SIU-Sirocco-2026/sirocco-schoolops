// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { spawnSync } from "node:child_process";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { root as toolRoot, run } from "./ops-lib.mjs";
import { startupRevision } from "./startup-revision.mjs";
const projectFlag = process.argv.indexOf("--project");
if (projectFlag >= 0 && !process.argv[projectFlag + 1])
  throw new Error("--project requires a checkout directory");
const root =
  projectFlag < 0 ? toolRoot : resolve(toolRoot, process.argv[projectFlag + 1]);

if (!process.env.npm_execpath) throw new Error("Run with pnpm security:audit.");
const result = spawnSync(
  process.execPath,
  [
    process.env.npm_execpath,
    ...(projectFlag < 0 ? [] : ["--ignore-workspace"]),
    "audit",
    "--prod",
    "--json",
  ],
  { cwd: root, encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024 },
);
if (result.error) throw result.error;
let audit;
try {
  audit = JSON.parse(result.stdout);
} catch {
  throw new Error("Dependency registry returned no valid audit report.");
}
const counts = audit.metadata?.vulnerabilities;
if (
  audit.error ||
  !counts ||
  ![0, 1].includes(result.status) ||
  ["info", "low", "moderate", "high", "critical"].some(
    (k) => !Number.isInteger(counts[k]) || counts[k] < 0,
  )
)
  throw new Error(
    "Dependency audit failed or returned incomplete vulnerability counts.",
  );
await mkdir(join(root, "test-results"), { recursive: true });
const revision = await startupRevision(root);
await writeFile(
  join(root, "test-results/dependency-audit.json"),
  JSON.stringify(
    {
      sourceSha: revision.split("-")[0],
      dependencyResolution: projectFlag < 0 ? "workspace" : "isolated",
      sourceDirty: revision.endsWith("-dirty"),
      auditToolSourceSha: run("git", ["rev-parse", "HEAD"], {
        cwd: toolRoot,
      }).trim(),
      auditToolSourceDirty: Boolean(
        run("git", ["status", "--porcelain"], { cwd: toolRoot }).trim(),
      ),
      lockfileSha256: createHash("sha256")
        .update(await readFile(join(root, "pnpm-lock.yaml")))
        .digest("hex"),
      checkedAt: new Date().toISOString(),
      scope:
        "pnpm audit --prod; registry advisories for production npm dependencies, not OS images or a penetration test",
      failAt: "moderate",
      audit,
    },
    null,
    2,
  ) + "\n",
);
console.log(`Production dependency audit: ${JSON.stringify(counts)}.`);
if (counts.moderate + counts.high + counts.critical > 0)
  throw new Error(
    "Production dependency advisories at moderate or above require review/fix.",
  );
