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
    retirementStatePreserved: true,
    offlineArchiveVerified: true,
    offlineArchiveSha256: "d".repeat(64),
  };
  assertPairRestore(report, source, coreSource, version);
  for (const change of [
    (r) => (r.coreSource = source),
    (r) => (r.source = coreSource),
    (r) => (r.retirementStatePreserved = false),
    (r) => delete r.inFlightCaseCompleted,
    (r) => (r.offlineArchiveVerified = false),
    (r) => (r.offlineArchiveSha256 = "invalid"),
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

test("retirement gates require offline integrity and actual retired runtime state in both modes", () => {
  for (const mode of ["fresh", "upgrade"]) {
    const name =
      mode === "fresh"
        ? "g02-retirement-integration"
        : "g02-retirement-upgrade-integration";
    const report = {
      sourceSha: source,
      version,
      sourceDirty: false,
      testedAt: "2026-11-08T00:00:00Z",
      runtimeRevisions: { api: source, worker: source, web: source },
      results: Array.from({ length: 7 }, (_, i) => ({
        name: "Retirement check " + i,
        status: "pass",
      })),
      retirement: {
        mode,
        archiveVerified: true,
        archiveSha256: "c".repeat(64),
        archivedCases: 46,
        runtime: {
          retired: 1,
          events: 1,
          active: 0,
          enabledSources: 0,
          roles: 0,
          cases: mode === "fresh" ? 0 : 46,
        },
      },
    };
    assertPairIntegration(report, name, source, version);
    for (const mutate of [
      (r) => delete r.retirement,
      (r) => (r.retirement.archiveVerified = false),
      (r) => (r.retirement.archiveSha256 = "bad"),
      (r) => (r.retirement.runtime.active = 1),
      (r) => (r.retirement.runtime.roles = 1),
      (r) => (r.retirement.runtime.events = 2),
      (r) => (r.retirement.runtime.cases = mode === "fresh" ? 1 : 0),
      (r) => (r.retirement.mode = mode === "fresh" ? "upgrade" : "fresh"),
    ]) {
      const changed = structuredClone(report);
      mutate(changed);
      assert.throws(() =>
        assertPairIntegration(changed, name, source, version),
      );
    }
  }
});
