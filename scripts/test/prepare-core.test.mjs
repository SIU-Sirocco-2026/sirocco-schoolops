// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  rm,
  realpath,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join, dirname, basename } from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  prepareCoreDependency,
  parsePrepareArguments,
} from "../prepare-core-dependency.mjs";
const git = (args, cwd) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  }).trim();
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), "sirocco-core-prepare-"));
  t.after(async () => {
    const actual = await realpath(temp);
    assert.equal(
      dirname(actual).toLowerCase(),
      (await realpath(tmpdir())).toLowerCase(),
    );
    assert.ok(basename(actual).startsWith("sirocco-core-prepare-"));
    await rm(actual, { recursive: true, force: true });
  });
  const source = join(temp, "source"),
    assets = join(temp, "assets"),
    project = join(temp, "project"),
    target = join(project, ".local/core-checkout");
  await mkdir(source);
  await mkdir(assets);
  await mkdir(join(project, "infra"), { recursive: true });
  git(["init"], source);
  git(["config", "user.name", "Integration fixture"], source);
  git(["config", "user.email", "test@example.invalid"], source);
  await writeFile(join(source, "README.md"), "Synthetic Core source fixture\n");
  git(["add", "README.md"], source);
  git(["-c", "commit.gpgsign=false", "commit", "-m", "fixture"], source);
  const head = git(["rev-parse", "HEAD"], source),
    bundle = "core.bundle",
    sdk = "sirocco-core-0.1.0-test.tgz";
  git(["bundle", "create", join(assets, bundle), "HEAD"], source);
  await writeFile(join(assets, sdk), "synthetic package bytes");
  const manifest = {
    source: head,
    releaseRepository: "fixture/core",
    release: "candidate",
    distribution: "local-candidate",
    bundle: { name: bundle, sha256: sha(await readFile(join(assets, bundle))) },
    package: { name: sdk, sha256: sha(await readFile(join(assets, sdk))) },
  };
  await writeFile(
    join(project, "infra/core-dependency.json"),
    JSON.stringify(manifest),
  );
  return {
    source,
    assets,
    project,
    target,
    manifest,
    sdk,
    options: {
      projectRoot: project,
      assetsDirectory: assets,
      targetDirectory: target,
    },
  };
}
test("local Core artifacts clone independently, reuse matching source and refuse to overwrite user edits", async (t) => {
  const f = await fixture(t);
  const first = await prepareCoreDependency(f.options);
  assert.equal(first.reused, false);
  assert.equal(git(["rev-parse", "HEAD"], f.target), f.manifest.source);
  assert.equal(
    sha(await readFile(join(f.project, "vendor", f.sdk))),
    f.manifest.package.sha256,
  );
  const second = await prepareCoreDependency(f.options);
  assert.equal(second.reused, true);
  await writeFile(join(f.target, "README.md"), "User edits must survive");
  await assert.rejects(prepareCoreDependency(f.options), /has changes/);
  assert.equal(
    await readFile(join(f.target, "README.md"), "utf8"),
    "User edits must survive",
  );
});
test("corrupt or unpublished dependency artifacts fail before creating a checkout", async (t) => {
  const f = await fixture(t);
  await assert.rejects(
    prepareCoreDependency({
      projectRoot: f.project,
      targetDirectory: f.target,
    }),
    /local candidate/,
  );
  await writeFile(join(f.assets, f.sdk), "tampered");
  await assert.rejects(prepareCoreDependency(f.options), /checksum mismatch/);
  await assert.rejects(realpath(f.target), /ENOENT/);
});
test("gói nguồn Core cài được khi không có Git và phát hiện tệp đã sửa khi dùng lại", async (t) => {
  const f = await fixture(t);
  const name = "core-source.tar.gz";
  git(
    [
      "archive",
      "--format=tar.gz",
      "--prefix=sirocco-core/",
      `--add-virtual-file=sirocco-core/SOURCE-REVISION:${f.manifest.source}\n`,
      "-o",
      join(f.assets, name),
      "HEAD",
    ],
    f.source,
  );
  delete f.manifest.bundle;
  f.manifest.sourceArchive = {
    name,
    sha256: sha(await readFile(join(f.assets, name))),
  };
  await writeFile(
    join(f.project, "infra/core-dependency.json"),
    JSON.stringify(f.manifest),
  );

  const first = await prepareCoreDependency(f.options);
  assert.equal(first.sourceType, "archive");
  assert.equal(first.reused, false);
  await assert.rejects(realpath(join(f.target, ".git")), /ENOENT/);
  assert.equal((await prepareCoreDependency(f.options)).reused, true);
  await writeFile(join(f.target, "README.md"), "Tệp nguồn đã sửa");
  await assert.rejects(prepareCoreDependency(f.options), /has changes/);
  assert.equal(
    await readFile(join(f.target, "README.md"), "utf8"),
    "Tệp nguồn đã sửa",
  );
});
test("Core preparation CLI accepts explicit local assets and rejects ambiguous arguments", () => {
  assert.deepEqual(
    parsePrepareArguments(["target", "--assets-dir", "assets"]),
    { targetDirectory: "target", assetsDirectory: "assets" },
  );
  for (const args of [
    ["--assets-dir"],
    ["a", "b"],
    ["--unknown"],
    ["--assets-dir", "a", "--assets-dir", "b"],
  ])
    assert.throws(() => parsePrepareArguments(args));
});
