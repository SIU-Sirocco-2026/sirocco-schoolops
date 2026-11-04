// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import YAML from "yaml";

async function artifactPath(directory) {
  const pkg = JSON.parse(
    await readFile(join(directory, "apps/api/package.json"), "utf8"),
  );
  const specifier = pkg.dependencies?.["@sirocco/core"];
  // Older source trees either contain Core or do not depend on its package.
  if (!specifier || specifier.startsWith("workspace:")) return undefined;
  const match = /^file:\.\.\/\.\.\/(vendor\/sirocco-core-[0-9][a-z0-9.-]*\.tgz)$/.exec(
    specifier,
  );
  assert.ok(match, "Unsupported Core artifact dependency");
  return match[1];
}

export async function readCoreArtifact(directory) {
  const path = await artifactPath(directory);
  if (!path) return undefined;
  const bytes = await readFile(join(directory, path));
  const integrity = "sha512-" + createHash("sha512").update(bytes).digest("base64");
  const lock = YAML.parse(await readFile(join(directory, "pnpm-lock.yaml"), "utf8"));
  assert.equal(
    lock.packages?.[`@sirocco/core@file:${path}`]?.resolution?.integrity,
    integrity,
    "Core package does not match SchoolOps lockfile",
  );
  return {
    path,
    integrity,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes,
  };
}

export async function restoreCoreArtifact(directory, metadata, bytes) {
  const path = await artifactPath(directory);
  assert.ok(path, "Source does not declare a Core tarball dependency");
  assert.equal(metadata?.path, path, "Backup Core artifact path differs from source");
  assert.equal(
    metadata.sha256,
    createHash("sha256").update(bytes).digest("hex"),
    "Backup Core artifact checksum mismatch",
  );
  const lock = YAML.parse(await readFile(join(directory, "pnpm-lock.yaml"), "utf8"));
  const integrity = "sha512-" + createHash("sha512").update(bytes).digest("base64");
  assert.equal(metadata.integrity, integrity, "Backup Core artifact integrity mismatch");
  assert.equal(
    lock.packages?.[`@sirocco/core@file:${path}`]?.resolution?.integrity,
    integrity,
    "Backup Core package does not match restored source lockfile",
  );
  await mkdir(dirname(join(directory, path)), { recursive: true });
  await writeFile(join(directory, path), bytes, { flag: "wx" });
}
