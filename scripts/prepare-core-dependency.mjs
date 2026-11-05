// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdir, copyFile, access, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { root as workspaceRoot, run, privateDirectory } from "./ops-lib.mjs";

export async function prepareCoreDependency({
  projectRoot = workspaceRoot,
  targetDirectory,
  assetsDirectory,
} = {}) {
  const manifest = JSON.parse(
    await readFile(join(projectRoot, "infra/core-dependency.json"), "utf8"),
  );
  const directory = resolve(
    targetDirectory || join(projectRoot, ".local/core-checkout"),
  );
  assert.match(manifest.source, /^[a-f0-9]{40}$/);
  assert.match(manifest.releaseRepository, /^[\w.-]+\/[\w.-]+$/);
  assert.match(manifest.release, /^[\w.-]+$/);
  for (const artifact of [manifest.bundle, manifest.package]) {
    assert.match(artifact.name, /^[\w.-]+$/);
    assert.match(artifact.sha256, /^[a-f0-9]{64}$/);
  }
  let download;
  if (assetsDirectory) download = resolve(assetsDirectory);
  else {
    assert.notEqual(
      manifest.distribution,
      "local-candidate",
      "Core artifacts are a local candidate. Pass --assets-dir with the supplied bundle and SDK; no release has been published.",
    );
    download = join(projectRoot, ".local/core-dependency");
    privateDirectory(download);
    run("gh", [
      "release",
      "download",
      manifest.release,
      "--repo",
      manifest.releaseRepository,
      "--pattern",
      manifest.bundle.name,
      "--pattern",
      manifest.package.name,
      "--dir",
      download,
      "--skip-existing",
    ]);
  }
  for (const artifact of [manifest.bundle, manifest.package]) {
    const digest = createHash("sha256")
      .update(await readFile(join(download, artifact.name)))
      .digest("hex");
    assert.equal(
      digest,
      artifact.sha256,
      "Core asset checksum mismatch: " + artifact.name,
    );
  }
  let existing = false;
  try {
    await access(directory);
    existing = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  if (!existing) {
    await mkdir(resolve(directory, ".."), { recursive: true });
    run("git", [
      "clone",
      "--no-hardlinks",
      join(download, manifest.bundle.name),
      directory,
    ]);
    run("git", ["-C", directory, "checkout", "--detach", manifest.source]);
  }
  const gitRoot = run("git", [
    "-C",
    directory,
    "rev-parse",
    "--show-toplevel",
  ]).trim();
  assert.equal(
    (await realpath(gitRoot)).toLowerCase(),
    (await realpath(directory)).toLowerCase(),
    "Core target must be its own repository",
  );
  assert.equal(
    run("git", ["-C", directory, "rev-parse", "HEAD"]).trim(),
    manifest.source,
    "Existing Core checkout is a different revision; preserve it and select a new target.",
  );
  assert.equal(
    run("git", ["-C", directory, "status", "--porcelain"]).trim(),
    "",
    "Existing Core checkout has changes; preserve them and select a new target.",
  );
  await mkdir(join(projectRoot, "vendor"), { recursive: true });
  await copyFile(
    join(download, manifest.package.name),
    join(projectRoot, "vendor", manifest.package.name),
  );
  return {
    source: manifest.source,
    packageSha256: manifest.package.sha256,
    directory,
    reused: existing,
  };
}
export function parsePrepareArguments(args) {
  let targetDirectory, assetsDirectory;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--assets-dir") {
      assert.ok(
        !assetsDirectory && args[i + 1] && !args[i + 1].startsWith("--"),
        "--assets-dir requires one directory",
      );
      assetsDirectory = args[++i];
    } else {
      assert.ok(
        !args[i].startsWith("--") && !targetDirectory,
        "Usage: core:prepare [new-checkout] [--assets-dir directory]",
      );
      targetDirectory = args[i];
    }
  }
  return { targetDirectory, assetsDirectory };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const result = await prepareCoreDependency(
    parsePrepareArguments(process.argv.slice(2)),
  );
  console.log(
    "Verified Core " +
      result.source +
      "; package " +
      result.packageSha256 +
      "; " +
      (result.reused ? "reused matching checkout" : "created checkout") +
      ".",
  );
}
