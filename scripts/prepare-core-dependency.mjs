// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdir, copyFile, access } from "node:fs/promises";
import { join, resolve } from "node:path";
import { root, run, privateDirectory } from "./ops-lib.mjs";

const manifest = JSON.parse(
  await readFile(join(root, "infra/core-dependency.json"), "utf8"),
);
const download = join(root, ".local/core-dependency");
const directory = resolve(
  process.argv[2] || join(root, ".local/core-checkout"),
);
try {
  await access(directory);
  throw new Error("Core checkout target must be new");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
assert.match(manifest.source, /^[a-f0-9]{40}$/);
assert.match(manifest.releaseRepository, /^[\w.-]+\/[\w.-]+$/);
assert.match(manifest.release, /^[\w.-]+$/);
for (const asset of [manifest.bundle, manifest.package]) {
  assert.match(asset.name, /^[\w.-]+$/);
  assert.match(asset.sha256, /^[a-f0-9]{64}$/);
}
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
for (const asset of [manifest.bundle, manifest.package]) {
  const digest = createHash("sha256")
    .update(await readFile(join(download, asset.name)))
    .digest("hex");
  assert.equal(
    digest,
    asset.sha256,
    `Core asset checksum mismatch: ${asset.name}`,
  );
}
run("git", [
  "clone",
  "--no-hardlinks",
  join(download, manifest.bundle.name),
  directory,
]);
run("git", ["-C", directory, "checkout", "--detach", manifest.source]);
assert.equal(
  run("git", ["-C", directory, "rev-parse", "HEAD"]).trim(),
  manifest.source,
);
assert.equal(run("git", ["-C", directory, "status", "--porcelain"]).trim(), "");
await mkdir(join(root, "vendor"), { recursive: true });
await copyFile(
  join(download, manifest.package.name),
  join(root, "vendor", manifest.package.name),
);
console.log(
  `Verified Core ${manifest.source}; package ${manifest.package.sha256}.`,
);
