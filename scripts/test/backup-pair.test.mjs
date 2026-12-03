// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveCoreCheckout } from "../backup-pair.mjs";
import { root, sourceRevision } from "../ops-lib.mjs";

function git(args, cwd) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
  }).trim();
}

test("resolveCoreCheckout rejects an extracted Core archive placed inside the SchoolOps repo", async () => {
  const localRoot = join(root, ".local");
  await mkdir(localRoot, { recursive: true });
  const nestedArchive = await mkdtemp(join(localRoot, "test-core-archive-"));
  try {
    await writeFile(
      join(nestedArchive, "package.json"),
      JSON.stringify({ name: "@sirocco/core", version: "0.2.3" }),
    );
    await assert.rejects(
      resolveCoreCheckout(nestedArchive, root),
      /standalone Git checkout/i,
    );
  } finally {
    await rm(nestedArchive, { recursive: true, force: true });
  }
});

test("resolveCoreCheckout rejects an extracted archive outside SchoolOps and subdirectories of SchoolOps", async () => {
  const externalArchive = await mkdtemp(join(tmpdir(), "sirocco-core-archive-"));
  try {
    await writeFile(
      join(externalArchive, "package.json"),
      JSON.stringify({ name: "@sirocco/core", version: "0.2.3" }),
    );
    await assert.rejects(
      resolveCoreCheckout(externalArchive, root),
      /standalone Git checkout/i,
    );
    await assert.rejects(
      resolveCoreCheckout(root, root),
      /separate Core and SchoolOps checkouts/i,
    );
    await assert.rejects(
      resolveCoreCheckout(join(root, "apps"), root),
      /standalone Git checkout|root of a standalone/i,
    );
  } finally {
    await rm(externalArchive, { recursive: true, force: true });
  }
});

test("resolveCoreCheckout accepts a standalone Core Git repository and returns its own HEAD", async () => {
  const standaloneCore = await mkdtemp(join(tmpdir(), "sirocco-core-git-"));
  try {
    git(["init"], standaloneCore);
    git(["config", "user.name", "Test Operator"], standaloneCore);
    git(["config", "user.email", "test@example.org"], standaloneCore);
    await writeFile(
      join(standaloneCore, "package.json"),
      JSON.stringify({ name: "@sirocco/core", version: "0.2.3" }),
    );
    git(["add", "package.json"], standaloneCore);
    git(["commit", "-m", "Khởi tạo repo Core thử nghiệm"], standaloneCore);
    const expectedCoreHead = git(["rev-parse", "HEAD"], standaloneCore);
    const resolved = await resolveCoreCheckout(standaloneCore, root);
    assert.equal(resolved.coreSource, expectedCoreHead);
    assert.notEqual(resolved.coreSource, sourceRevision());
  } finally {
    await rm(standaloneCore, { recursive: true, force: true });
  }
});
