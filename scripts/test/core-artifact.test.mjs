// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { readCoreArtifact, restoreCoreArtifact } from "../core-artifact.mjs";
import { removeOwnedDirectory } from "../ops-lib.mjs";

test("backup restores its pinned Core artifact offline and rejects tampered bytes before writing", async () => {
  const directory = await mkdtemp(join(tmpdir(), "schoolops-artifact-"));
  const bytes = Buffer.from("fixture for artifact integrity, not an npm package");
  const path = "vendor/sirocco-core-0.1.0-rc.2.tgz";
  const integrity = "sha512-" + createHash("sha512").update(bytes).digest("base64");
  try {
    for (const name of ["source", "restored", "damaged", "wrong-path"] ) {
      const root = join(directory, name);
      await mkdir(join(root, "apps/api"), { recursive: true });
      await writeFile(join(root, "apps/api/package.json"), JSON.stringify({
        dependencies: { "@sirocco/core": `file:../../${path}` },
      }));
      await writeFile(join(root, "pnpm-lock.yaml"), JSON.stringify({
        packages: { [`@sirocco/core@file:${path}`]: { resolution: { integrity } } },
      }));
    }
    await mkdir(join(directory, "source/vendor"));
    await writeFile(join(directory, "source", path), bytes);
    const artifact = await readCoreArtifact(join(directory, "source"));
    const { bytes: stored, ...metadata } = artifact;
    await restoreCoreArtifact(join(directory, "restored"), metadata, stored);
    assert.deepEqual(await readFile(join(directory, "restored", path)), bytes);
    await assert.rejects(
      restoreCoreArtifact(join(directory, "damaged"), metadata, Buffer.from("damage")),
      /checksum mismatch/,
    );
    await assert.rejects(stat(join(directory, "damaged/vendor")), { code: "ENOENT" });
    await assert.rejects(
      restoreCoreArtifact(join(directory, "wrong-path"), { ...metadata, path: "../outside.tgz" }, stored),
      /path differs/,
    );
    await assert.rejects(stat(join(directory, "wrong-path/vendor")), { code: "ENOENT" });
    await writeFile(join(directory, "source", path), Buffer.from("changed vendor package"));
    await assert.rejects(readCoreArtifact(join(directory, "source")), /lockfile/);
  } finally {
    await removeOwnedDirectory(directory, tmpdir(), "schoolops-artifact-");
  }
});

test("source before the Core package split requires no extra backup member", async () => {
  const directory = await mkdtemp(join(tmpdir(), "schoolops-artifact-"));
  try {
    await mkdir(join(directory, "apps/api"), { recursive: true });
    await writeFile(join(directory, "apps/api/package.json"), "{}");
    assert.equal(await readCoreArtifact(directory), undefined);
  } finally {
    await removeOwnedDirectory(directory, tmpdir(), "schoolops-artifact-");
  }
});
