// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";

export const pairIntegrationCounts = {
  "core-only-integration": 7,
  "core-connection-integration": 3,
  "g02-retirement-integration": 7,
  "g02-retirement-upgrade-integration": 7,
  "phase4-integration": 7,
  "module-switch-integration": 3,
  "pair-recovery-integration": 5,
};

export function assertPairIntegration(report, name, source, version) {
  assert.equal(report?.sourceSha, source, `Stale evidence: ${name}`);
  assert.equal(report.version, version);
  assert.equal(report.sourceDirty, false);
  const services =
    name === "core-only-integration"
      ? ["api", "worker"]
      : ["api", "web", "worker"];
  assert.deepEqual(Object.keys(report.runtimeRevisions).sort(), services);
  assert.ok(
    Object.values(report.runtimeRevisions).every(
      (revision) => revision === source,
    ),
    `Runtime/source mismatch: ${name}`,
  );
  assert.ok(
    Number.isFinite(Date.parse(report.testedAt)),
    `Missing timestamp: ${name}`,
  );
  assert.ok(
    Object.hasOwn(pairIntegrationCounts, name),
    "Unknown acceptance suite",
  );
  assert.equal(
    report.results.length,
    pairIntegrationCounts[name],
    `Incomplete suite: ${name}`,
  );
  assert.equal(
    new Set(report.results.map((item) => item.name)).size,
    report.results.length,
  );
  assert.ok(
    report.results.every((item) => item.status === "pass"),
    `Failed suite: ${name}`,
  );
  if (name.startsWith("g02-retirement-")) {
    const retirement = report.retirement;
    assert.equal(
      retirement?.mode,
      name.includes("upgrade") ? "upgrade" : "fresh",
    );
    assert.equal(retirement.archiveVerified, true);
    assert.match(retirement.archiveSha256, /^[a-f0-9]{64}$/);
    assert.ok(
      Number.isInteger(retirement.archivedCases) &&
        retirement.archivedCases > 0,
    );
    assert.equal(retirement.runtime.retired, 1);
    assert.equal(retirement.runtime.events, 1);
    for (const key of ["active", "enabledSources", "roles"])
      assert.equal(retirement.runtime[key], 0);
    if (retirement.mode === "fresh") assert.equal(retirement.runtime.cases, 0);
    else assert.ok(retirement.runtime.cases > 0);
  }
}

export function assertPairRestore(report, source, coreSource, version) {
  assert.equal(report?.source, source, "Stale application restore evidence");
  assert.equal(report.coreSource, coreSource, "Stale Core restore evidence");
  assert.equal(report.version, version);
  assert.ok(Number.isFinite(Date.parse(report.restoredAt)));
  for (const field of [
    "databaseFingerprintsMatch",
    "fileChecksumsMatch",
    "applicationReady",
    "inFlightCaseCompleted",
    "fileDownloadChecksumMatch",
    "restrictedAclPreserved",
    "retirementStatePreserved",
    "offlineArchiveVerified",
  ])
    assert.equal(report[field], true, `Incomplete restore evidence: ${field}`);
  assert.match(report.offlineArchiveSha256, /^[a-f0-9]{64}$/);
  assert.ok(
    Number.isInteger(report.files) && report.files > 0,
    "Restore did not check any files",
  );
}

export function assertPairInventory(
  report,
  source,
  lockfileSha256,
  toolSource,
) {
  assert.equal(report?.source, source, "Stale license inventory source");
  assert.equal(
    report.sourceDirty,
    false,
    "License inventory used dirty source",
  );
  assert.equal(
    report.lockfileSha256,
    lockfileSha256,
    "License inventory lockfile differs",
  );
  assert.equal(
    report.auditToolSourceSha,
    toolSource,
    "License tooling source differs",
  );
  assert.equal(
    report.auditToolSourceDirty,
    false,
    "License tooling used dirty source",
  );
  assert.ok(report.components.length > 0, "Empty dependency inventory");
  assert.ok(
    report.components.every(
      (item) => item.license && item.licenseTexts?.length > 0,
    ),
    "Dependency license text missing",
  );
}
