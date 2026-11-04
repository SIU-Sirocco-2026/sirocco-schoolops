// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import test from "node:test";
import assert from "node:assert/strict";
import {
  assertPairIntegration,
  assertPairRestore,
  assertPairInventory,
} from "../release-pair-gates.mjs";

const source = "a".repeat(40),
  coreSource = "b".repeat(40),
  version = "0.2.0-rc.1";
test("Core license evidence must match its lockfile and the clean SchoolOps audit tooling", () => {
  const inventory = {
    source: coreSource,
    sourceDirty: false,
    auditToolSourceSha: source,
    auditToolSourceDirty: false,
    lockfileSha256: "c".repeat(64),
    components: [
      {
        name: "fixture",
        license: "MIT",
        licenseTexts: [{ name: "LICENSE", sha256: "d".repeat(64) }],
      },
    ],
  };
  assertPairInventory(inventory, coreSource, "c".repeat(64), source);
  for (const change of [
    (r) => (r.source = source),
    (r) => (r.lockfileSha256 = "e".repeat(64)),
    (r) => (r.auditToolSourceDirty = true),
    (r) => (r.components[0].licenseTexts = []),
  ]) {
    const candidate = structuredClone(inventory);
    change(candidate);
    assert.throws(() =>
      assertPairInventory(candidate, coreSource, "c".repeat(64), source),
    );
  }
});
test("pair release rejects incomplete or cross-version restoration evidence", () => {
  const report = {
    source,
    coreSource,
    version,
    files: 12,
    restoredAt: "2026-11-04T00:00:00Z",
    databaseFingerprintsMatch: true,
    fileChecksumsMatch: true,
    applicationReady: true,
    inFlightCaseCompleted: true,
    fileDownloadChecksumMatch: true,
    restrictedAclPreserved: true,
    archivedG02LineagePreserved: true,
  };
  assertPairRestore(report, source, coreSource, version);
  for (const change of [
    (r) => (r.coreSource = source),
    (r) => (r.source = coreSource),
    (r) => (r.archivedG02LineagePreserved = false),
    (r) => delete r.inFlightCaseCompleted,
    (r) => (r.files = 0),
  ]) {
    const candidate = structuredClone(report);
    change(candidate);
    assert.throws(() =>
      assertPairRestore(candidate, source, coreSource, version),
    );
  }
});

test("pair release requires complete Core and app suites from their own runtimes", () => {
  const core = {
    sourceSha: coreSource,
    version,
    sourceDirty: false,
    testedAt: "2026-11-04T00:00:00Z",
    runtimeRevisions: { api: coreSource, worker: coreSource },
    results: Array.from({ length: 7 }, (_, i) => ({
      name: `Core check ${i}`,
      status: "pass",
    })),
  };
  assertPairIntegration(core, "core-only-integration", coreSource, version);
  for (const change of [
    (r) => (r.runtimeRevisions.worker = source),
    (r) => (r.sourceDirty = true),
    (r) => r.results.pop(),
    (r) => (r.results[0].status = "fail"),
    (r) => (r.results[1].name = r.results[0].name),
  ]) {
    const candidate = structuredClone(core);
    change(candidate);
    assert.throws(() =>
      assertPairIntegration(
        candidate,
        "core-only-integration",
        coreSource,
        version,
      ),
    );
  }
  assert.throws(() =>
    assertPairIntegration(
      core,
      "core-connection-integration",
      coreSource,
      version,
    ),
  );
});
