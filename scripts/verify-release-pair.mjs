// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import {
  readFile,
  writeFile,
  mkdtemp,
  stat,
  copyFile,
  mkdir,
  readdir,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { randomUUID, createHash } from "node:crypto";
import {
  root,
  run,
  compose,
  docker,
  privateDirectory,
  runningServices,
  sourceRevision,
  ensureDocker,
} from "./ops-lib.mjs";
import { checkArchive } from "./backup.mjs";
import { startPair } from "./backup-pair.mjs";
import { readLocalEnv, localUrls, parseLocalEnv } from "./local-config.mjs";

assert.ok(
  process.argv.includes("--isolated-demo"),
  "Archive verification stops the source pair; use --isolated-demo on a dedicated demo",
);
assert.ok(process.env.npm_execpath, "Run with pnpm release:verify:pair");
ensureDocker();
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const outputIndex = process.argv.indexOf("--output");
const output = resolve(
  root,
  outputIndex < 0
    ? `test-results/release-pair/${pkg.version}`
    : process.argv[outputIndex + 1],
);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const manifest = JSON.parse(
  await readFile(join(output, "release-manifest.json"), "utf8"),
);
assert.equal(manifest.deploymentMode, "connected-two-repo");
assert.equal(
  manifest.archiveInstall,
  "pending",
  "Archive verification can finalize a candidate only once",
);
assert.equal(manifest.schoolops.source, sourceRevision());
assert.equal(run("git", ["status", "--porcelain"]).trim(), "");
const sums = (await readFile(join(output, "SHA256SUMS"), "utf8"))
  .trim()
  .split(/\r?\n/);
for (const line of sums) {
  const match = /^([a-f0-9]{64})  ([A-Za-z0-9_.-]+)$/.exec(line);
  assert.ok(match && !match[2].includes(".."), "Unsafe checksum entry");
  assert.equal(
    hash(await readFile(join(output, match[2]))),
    match[1],
    `Release checksum differs: ${match[2]}`,
  );
}
for (const asset of manifest.assets) {
  assert.match(asset.name, /^[A-Za-z0-9_.-]+$/);
  const bytes = await readFile(join(output, asset.name));
  assert.equal(hash(bytes), asset.sha256);
  assert.equal(bytes.length, asset.bytes);
}
const archive = (prefix) => {
  const assets = manifest.assets.filter(
    (asset) =>
      asset.name.startsWith(prefix) && asset.name.endsWith("-source.tar.gz"),
  );
  assert.equal(assets.length, 1);
  return join(output, assets[0].name);
};
const workspace = await mkdtemp(join(tmpdir(), "sirocco-release-proof-"));
privateDirectory(workspace);
for (const path of [archive("sirocco-schoolops-"), archive("sirocco-core-")]) {
  checkArchive(path);
  run("tar", ["-xf", path, "-C", workspace]);
}
const app = join(workspace, "sirocco-schoolops"),
  core = join(workspace, "sirocco-core");
for (const [directory, revision] of [
  [app, manifest.schoolops.source],
  [core, manifest.core.source],
]) {
  await assert.rejects(stat(join(directory, ".git")), { code: "ENOENT" });
  assert.equal(
    (await readFile(join(directory, "SOURCE-REVISION"), "utf8")).trim(),
    revision,
  );
}
await mkdir(join(app, "vendor"), { recursive: true });
await copyFile(
  join(output, manifest.dependency.name),
  join(app, "vendor", manifest.dependency.name),
);
const sourceEnv = readLocalEnv();
const coreDirectory = resolve(
  sourceEnv.SIROCCO_CORE_DIRECTORY || join(root, ".local/core-checkout"),
);
const coreProject = sourceEnv.SIROCCO_CORE_PROJECT,
  appProject = sourceEnv.COMPOSE_PROJECT_NAME;
assert.match(coreProject || "", /^[a-z][a-z0-9-]+$/);
assert.match(appProject || "", /^[a-z][a-z0-9-]+$/);
assert.notEqual(coreProject, appProject);
const urls = {
  core: sourceEnv.SIROCCO_CORE_ORIGIN,
  app: localUrls(sourceEnv).webOrigin,
};
const coreUrl = new URL(urls.core);
assert.equal(coreUrl.hostname, "localhost");
const nonce = randomUUID().slice(0, 8);
const trial = { core: `release-core-${nonce}`, app: `release-app-${nonce}` };
const coreEnv = {
  ...process.env,
  COMPOSE_PROJECT_NAME: trial.core,
  SIROCCO_WEB_PORT: coreUrl.port,
  SIROCCO_AUTH_PORT: String(localUrls(sourceEnv).authPort),
  SIROCCO_APP_WEB_PORT: String(localUrls(sourceEnv).webPort),
};
const appEnv = { ...process.env, COMPOSE_PROJECT_NAME: trial.app };
delete appEnv.SIROCCO_WEB_PORT;
delete appEnv.SIROCCO_AUTH_PORT;
delete appEnv.SIROCCO_APP_WEB_PORT;
const sourceServices = {
  core: runningServices({ cwd: coreDirectory, project: coreProject }),
  app: runningServices({ project: appProject }),
};
assert.ok(
  sourceServices.core.includes("api") && sourceServices.app.includes("api"),
  "Both source deployments must be running",
);
const node = (directory, script, env, args = []) =>
  run(process.execPath, [script, ...args], {
    cwd: directory,
    env,
    timeout: 1200000,
  });
const install = (directory, env) =>
  run(
    process.execPath,
    [
      process.env.npm_execpath,
      ...(directory === core ? ["--ignore-workspace"] : []),
      "install",
      "--frozen-lockfile",
    ],
    { cwd: directory, env, timeout: 600000 },
  );
let sourceStopped = false;
let report;
async function stopArchive(directory, project, connected) {
  const ids = docker([
    "ps",
    "-q",
    "--filter",
    `label=com.docker.compose.project=${project}`,
  ]).trim();
  if (!ids) return;
  const connector = parseLocalEnv(
    await readFile(join(directory, ".local/core-connector.env"), "utf8"),
  );
  compose(
    [
      ...(connected
        ? ["-f", "compose.yaml", "-f", "compose.connected.yaml"]
        : []),
      "stop",
      "-t",
      "30",
    ],
    {
      cwd: directory,
      project,
      env: { ...process.env, ...connector },
    },
  );
}
try {
  sourceStopped = true;
  compose(["stop", "-t", "30"], { project: appProject });
  compose(["stop", "-t", "30"], { cwd: coreDirectory, project: coreProject });
  console.log(
    "Installing the two source archives into a fresh workspace without Git metadata.",
  );
  install(core, coreEnv);
  node(core, "scripts/init.mjs", coreEnv);
  node(core, "scripts/init-core-link.mjs", coreEnv);
  node(core, "scripts/up.mjs", coreEnv);
  node(core, "scripts/register-core-link.mjs", coreEnv);
  install(app, appEnv);
  node(app, "scripts/connect-external-core.mjs", appEnv, [core]);
  node(app, "scripts/up.mjs", appEnv, ["--connected"]);
  const configs = {};
  for (const [name, origin, revision, version] of [
    ["core", urls.core, manifest.core.source, manifest.core.version],
    [
      "schoolops",
      urls.app,
      manifest.schoolops.source,
      manifest.schoolops.version,
    ],
  ]) {
    assert.equal(
      (
        await fetch(`${origin}/api/health/ready`, {
          signal: AbortSignal.timeout(5000),
        })
      ).status,
      200,
    );
    const config = await (
      await fetch(`${origin}/api/config`, { signal: AbortSignal.timeout(5000) })
    ).json();
    assert.equal(
      config.sourceRevision,
      revision,
      `Archive runtime source differs: ${name}`,
    );
    assert.equal(
      config.version,
      version,
      `Archive runtime version differs: ${name}`,
    );
    configs[name] = { source: config.sourceRevision, version: config.version };
  }
  // The archive's own client reads its new demo credential; no source config is overwritten.
  const { client, png } = await import(
    pathToFileURL(join(app, "scripts/test-client.mjs")).href
  );
  const c = await client();
  let row = await c.create();
  row = await c.repair(row);
  const file = await c.upload(
    row,
    "technician",
    png,
    "source-archive-proof.png",
  );
  const response = await fetch(
    `${urls.app}/api/g01/cases/${row.id}/evidence/${file.id}/download`,
    {
      headers: { Authorization: `Bearer ${c.tokens.technician}` },
      signal: AbortSignal.timeout(5000),
    },
  );
  assert.equal(response.status, 200);
  assert.equal(hash(Buffer.from(await response.arrayBuffer())), file.checksum);
  row = await c.act(row, "technician", "submit", {
    measures: "Kiểm tra bản cài từ source archive giả lập.",
    result: "Bằng chứng sạch và hệ thống hoạt động trong bài kiểm.",
  });
  row = await c.act(row, "approver", "approve");
  assert.equal(row.status, "closed");
  report = {
    verifiedAt: new Date().toISOString(),
    source: manifest.schoolops.source,
    coreSource: manifest.core.source,
    version: manifest.schoolops.version,
    coreVersion: manifest.core.version,
    configs,
    checksumVerified: true,
    noGitMetadata: true,
    frozenInstall: true,
    bothReady: true,
    g01Completed: true,
    evidenceBytesMatch: true,
    caseId: row.id,
    projects: trial,
    sourcePairResumed: false,
  };
} finally {
  try {
    await stopArchive(app, trial.app, true);
    await stopArchive(core, trial.core, false);
  } finally {
    if (sourceStopped)
      await startPair(coreProject, appProject, sourceServices, urls, {
        coreDirectory,
      });
  }
}
assert.ok(report, "Archive verification did not complete");
report.sourcePairResumed = true;
const name = "archive-install-integration.json";
const bytes = Buffer.from(JSON.stringify(report, null, 2) + "\n");
await writeFile(join(output, name), bytes, { flag: "wx" });
manifest.archiveInstall = "passed";
manifest.assets.push({ name, bytes: bytes.length, sha256: hash(bytes) });
await writeFile(
  join(output, "release-manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
const updatedSums = [];
for (const filename of (await readdir(output))
  .filter((item) => item !== "SHA256SUMS")
  .sort())
  updatedSums.push(
    `${hash(await readFile(join(output, filename)))}  ${filename}`,
  );
await writeFile(join(output, "SHA256SUMS"), updatedSums.join("\n") + "\n");
console.log(
  `Archive installation passed; original pair resumed. Preserved trial workspace: ${workspace}`,
);
