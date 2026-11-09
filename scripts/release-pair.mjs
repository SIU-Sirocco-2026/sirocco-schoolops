// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, stat, readdir } from "node:fs/promises";
import { join, resolve, basename } from "node:path";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { root, run, sourceRevision } from "./ops-lib.mjs";
import { readCoreArtifact } from "./core-artifact.mjs";
import {
  assertBrowser,
  browserManifest,
  assertDependencyAudit,
} from "./release-gates.mjs";
import {
  pairIntegrationCounts,
  assertPairIntegration,
  assertPairRestore,
  assertPairInventory,
} from "./release-pair-gates.mjs";

const option = (name) => {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  assert.ok(
    process.argv[index + 1] && !process.argv[index + 1].startsWith("--"),
    `${name} requires a value`,
  );
  return process.argv[index + 1];
};
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const json = async (path) => JSON.parse(await readFile(path, "utf8"));
const source = sourceRevision();
const pkg = await json(join(root, "package.json"));
const dependency = await json(join(root, "infra/core-dependency.json"));
const coreDirectory = resolve(
  option("--core-directory") ||
    process.env.SIROCCO_CORE_DIRECTORY ||
    join(root, ".local/core-checkout"),
);
const coreSource = run("git", ["rev-parse", "HEAD"], {
  cwd: coreDirectory,
}).trim();
const corePkg = await json(join(coreDirectory, "package.json"));
for (const directory of [root, coreDirectory])
  assert.equal(
    run("git", ["status", "--porcelain"], { cwd: directory }).trim(),
    "",
    "Release requires two clean checkouts",
  );
assert.match(pkg.version, /^\d+\.\d+\.\d+(?:-rc\.\d+)?$/);
assert.equal(
  coreSource,
  dependency.source,
  "Core checkout differs from dependency manifest",
);
const artifact = await readCoreArtifact(root);
assert.ok(artifact, "SchoolOps must declare its locked Core artifact");
assert.equal(basename(artifact.path), dependency.package.name);
assert.equal(
  artifact.sha256,
  dependency.package.sha256,
  "Core artifact differs from dependency manifest",
);

const integration = {};
for (const name of Object.keys(pairIntegrationCounts)) {
  const isCore = name === "core-only-integration";
  const report = await json(
    join(isCore ? coreDirectory : root, `test-results/${name}.json`),
  );
  assertPairIntegration(
    report,
    name,
    isCore ? coreSource : source,
    isCore ? corePkg.version : pkg.version,
  );
  integration[name] = report;
}
const restored = await json(
  join(root, "test-results/pair-restore-report.json"),
);
assertPairRestore(restored, source, coreSource, pkg.version);
const sourceAudit = await json(join(root, "test-results/source-audit.json"));
assert.equal(sourceAudit.sourceSha, source);
assert.equal(sourceAudit.version, pkg.version);
assert.equal(sourceAudit.privateFilesTracked, false);
assert.equal(sourceAudit.imageDigestsPinned, true);
assert.equal(sourceAudit.openApiValid, true);
const browser = await json(join(root, "test-results/browser-results.json"));
const collected = JSON.parse(
  run(
    process.execPath,
    [
      join(root, "node_modules/@playwright/test/cli.js"),
      "test",
      "--list",
      "--reporter=json",
    ],
    {
      env: {
        ...process.env,
        SIROCCO_EXPECTED_PACKS: "",
        PLAYWRIGHT_JSON_OUTPUT_FILE: "",
        PLAYWRIGHT_JSON_OUTPUT_NAME: "",
        PLAYWRIGHT_JSON_OUTPUT_DIR: "",
      },
    },
  ),
);
assertBrowser(browser, source, pkg.version, browserManifest(collected));

const audits = {};
for (const [name, directory, revision] of [
  ["schoolops", root, source],
  ["core", coreDirectory, coreSource],
]) {
  const lockHash = hash(await readFile(join(directory, "pnpm-lock.yaml")));
  const legal = await json(
    join(directory, "test-results/legal/dependency-inventory.json"),
  );
  assertPairInventory(legal, revision, lockHash, source);
  assert.equal(
    legal.dependencyResolution,
    name === "core" ? "isolated" : "workspace",
  );
  const security = await json(
    join(directory, "test-results/dependency-audit.json"),
  );
  assert.equal(
    security.auditToolSourceSha,
    source,
    "Security tooling source differs",
  );
  assert.equal(
    security.auditToolSourceDirty,
    false,
    "Security tooling used dirty source",
  );
  audits[name] = {
    dependencyResolution: security.dependencyResolution,
    legal,
    security: assertDependencyAudit(security, revision, lockHash),
  };
  assert.equal(
    security.dependencyResolution,
    name === "core" ? "isolated" : "workspace",
  );
}

const output = resolve(
  root,
  option("--output") || `test-results/release-pair/${pkg.version}`,
);
try {
  await stat(output);
  throw new Error("Release output must be new; preserve previous candidates");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
const protectedPath =
  /(^|\/)(AGENTS\.md|SKILL\.md|QUY-TAC-CHON-SKILL[^/]*|THONG-KE-SKILL[^/]*|inventory_skills\.(py|json)|\.git|\.env|\.local|node_modules|generated|test-results|playwright-report)(\/|$)/i;
const archives = [];
for (const [name, directory, revision, version] of [
  ["sirocco-schoolops", root, source, pkg.version],
  ["sirocco-core", coreDirectory, coreSource, corePkg.version],
]) {
  const tree = run("git", ["ls-tree", "-r", revision], { cwd: directory })
    .trim()
    .split(/\r?\n/);
  for (const entry of tree) {
    const [metadata, path] = entry.split("\t");
    assert.ok(
      !protectedPath.test(path) && !/^(120000|160000) /.test(metadata),
      `Private file, symlink or submodule in source: ${path}`,
    );
  }
  const prefix = `${name}/`;
  const args = [
    "archive",
    "--format=tar",
    `--prefix=${prefix}`,
    `--add-virtual-file=${prefix}SOURCE-REVISION:${revision}\n`,
    revision,
  ];
  const bytes = run("git", args, { cwd: directory, binary: true });
  assert.equal(
    hash(bytes),
    hash(run("git", args, { cwd: directory, binary: true })),
    "Source archive is not reproducible",
  );
  archives.push({
    name: `${name}-${version}-${revision.slice(0, 7)}-source.tar.gz`,
    bytes: gzipSync(bytes, { level: 9 }),
  });
}
await mkdir(output, { recursive: true });
for (const archive of archives)
  await writeFile(join(output, archive.name), archive.bytes);
await writeFile(join(output, dependency.package.name), artifact.bytes);
for (const [name, directory] of [
  ["schoolops", root],
  ["core", coreDirectory],
])
  for (const file of [
    "dependency-inventory.json",
    "sbom.cdx.json",
    "THIRD_PARTY_NOTICES.txt",
  ])
    await writeFile(
      join(output, `${name}-${file}`),
      await readFile(join(directory, "test-results/legal", file)),
    );
await writeFile(
  join(output, "acceptance-evidence.json"),
  JSON.stringify(
    {
      schemaVersion: 1,
      source,
      coreSource,
      version: pkg.version,
      coreVersion: corePkg.version,
      automatedChecks: "passed",
      userAcceptance: "pending actual role feedback",
      independentReview: "pending",
      integration,
      restore: restored,
      sourceAudit,
      browser: {
        passed: browser.stats.expected,
        failed: 0,
        flaky: 0,
        skipped: 0,
        scenarios: browserManifest(collected),
      },
      dependencyAudits: Object.fromEntries(
        Object.entries(audits).map(([name, audit]) => [name, audit.security]),
      ),
    },
    null,
    2,
  ) + "\n",
);
await writeFile(
  join(output, "RELEASE_NOTES.md"),
  await readFile(join(root, `docs/releases/${pkg.version}.md`), "utf8"),
);
const instructions = `# Cài ứng viên hai repo ${pkg.version}

SchoolOps source: ${source}
Core source: ${coreSource}; version ${corePkg.version}
Core package SHA-256: ${artifact.sha256}

Đây là ứng viên kỹ thuật, phản hồi người dùng và review độc lập đang chờ.
Cần Node 22.16.0, pnpm 11.25.0, Git, Docker Linux containers và Compose >=2.24.4.
Cần mạng để lấy dependency npm và image. Source/tarball Core nằm trong bộ này.
Kiểm SHA256SUMS trước khi giải nén. Chọn thư mục mới ngoài mọi Git checkout.

Giải nén hai source archive vào cùng thư mục và đặt tarball Core vào vendor:

\`\`\`powershell
tar -xzf ${archives[0].name}
tar -xzf ${archives[1].name}
New-Item -ItemType Directory -Path sirocco-schoolops/vendor
Copy-Item ${dependency.package.name} sirocco-schoolops/vendor/
$releaseDirectory = (Get-Location).Path
$coreDirectory = Join-Path $releaseDirectory 'sirocco-core'
$appDirectory = Join-Path $releaseDirectory 'sirocco-schoolops'
Set-Location $coreDirectory
$env:COMPOSE_PROJECT_NAME = 'sirocco-release-core'
$env:SIROCCO_WEB_PORT = '18095'
$env:SIROCCO_AUTH_PORT = '18185'
$env:SIROCCO_APP_WEB_PORT = '18096'
pnpm --ignore-workspace install --frozen-lockfile
pnpm demo:init
pnpm demo:core:link:init
pnpm demo:up
pnpm demo:core:link:register
Set-Location $appDirectory
$env:COMPOSE_PROJECT_NAME = 'sirocco-release-app'
Remove-Item Env:SIROCCO_WEB_PORT, Env:SIROCCO_AUTH_PORT, Env:SIROCCO_APP_WEB_PORT -ErrorAction SilentlyContinue
pnpm install --frozen-lockfile
pnpm demo:connect:init $coreDirectory
pnpm demo:up:connected
\`\`\`

Trên Linux, sau khi kiểm checksum, dùng Bash từ thư mục chứa asset:

\`\`\`bash
tar -xzf ${archives[0].name}
tar -xzf ${archives[1].name}
mkdir -p sirocco-schoolops/vendor
cp ${dependency.package.name} sirocco-schoolops/vendor/
schoolops_dir="$PWD/sirocco-schoolops"
core_dir="$PWD/sirocco-core"
cd "$core_dir"
export COMPOSE_PROJECT_NAME=sirocco-release-core
export SIROCCO_WEB_PORT=18095 SIROCCO_AUTH_PORT=18185 SIROCCO_APP_WEB_PORT=18096
pnpm --ignore-workspace install --frozen-lockfile
pnpm demo:init
pnpm demo:core:link:init
pnpm demo:up
pnpm demo:core:link:register
cd "$schoolops_dir"
export COMPOSE_PROJECT_NAME=sirocco-release-app
unset SIROCCO_WEB_PORT SIROCCO_AUTH_PORT SIROCCO_APP_WEB_PORT
pnpm install --frozen-lockfile
pnpm demo:connect:init "$core_dir"
pnpm demo:up:connected
\`\`\`

Mở http://localhost:18096. Mật khẩu DEMO_PASSWORD ở .env local; tài khoản theo docs/USER-GUIDE.md.
Ba cổng/tên project trên phải chưa dùng. Nếu đã có bản cài, chọn ba cổng và hai tên khác trước init.
Kiểm /api/health/ready của Core/SchoolOps và sourceRevision ở /api/config khớp hai SHA phía trên.
Nguồn archive có SOURCE-REVISION để startup; kiểm provenance/backup cần Git checkout đúng SHA.
Không chạy script chuẩn bị Core trong archive: hai source và tarball đã có trong bộ bàn giao.
Xem docs/CONNECTED-CORE.md, docs/BUSINESS-MODULES.md và RELEASE_NOTES.md cho hợp đồng, giới hạn và vận hành.
Giữ .env/cấu hình/volume; không dùng down -v. Dừng app trước Core, mở Core trước app.
`;
await writeFile(join(output, "START-HERE.md"), instructions);
const assets = [];
for (const name of (await readdir(output)).sort()) {
  const bytes = await readFile(join(output, name));
  assets.push({ name, bytes: bytes.length, sha256: hash(bytes) });
}
await writeFile(
  join(output, "release-manifest.json"),
  JSON.stringify(
    {
      schemaVersion: 1,
      deploymentMode: "connected-two-repo",
      releaseType: "candidate",
      archiveInstall: "pending",
      userAcceptance: "pending",
      independentReview: "pending",
      schoolops: {
        repository: "SIU-Sirocco-2026/sirocco-schoolops",
        source,
        version: pkg.version,
        license: pkg.license,
      },
      core: {
        repository: dependency.repository,
        source: coreSource,
        version: corePkg.version,
        license: corePkg.license,
      },
      dependency: { ...dependency.package, integrity: artifact.integrity },
      toolchain: { node: process.version, pnpm: pkg.packageManager },
      images: {
        schoolops: await json(join(root, "infra/images.lock.json")),
        core: await json(join(coreDirectory, "infra/images.lock.json")),
      },
      assets,
    },
    null,
    2,
  ) + "\n",
);
const sums = [];
for (const name of (await readdir(output)).sort())
  sums.push(`${hash(await readFile(join(output, name)))}  ${name}`);
await writeFile(join(output, "SHA256SUMS"), sums.join("\n") + "\n");
console.log(
  `Two-repo candidate prepared: ${output}; SchoolOps ${source}; Core ${coreSource}. User acceptance remains pending.`,
);
