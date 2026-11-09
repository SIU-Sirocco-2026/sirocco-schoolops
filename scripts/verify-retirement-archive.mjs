// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
export const canonical = (value) =>
  Array.isArray(value)
    ? "[" + value.map(canonical).join(",") + "]"
    : value && typeof value === "object"
      ? "{" +
        Object.keys(value)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + canonical(value[k]))
          .join(",") +
        "}"
      : JSON.stringify(value);
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
export function verifyRetirementArchive(bundle) {
  assert.equal(bundle?.payload?.format, "schoolops.retired-g02@1");
  assert.equal(
    digest(canonical(bundle.manifest)),
    bundle.manifestSha256,
    "Manifest checksum mismatch",
  );
  assert.equal(
    digest(canonical(bundle.payload)),
    bundle.manifest.payloadSha256,
    "Payload checksum mismatch",
  );
  assert.equal(bundle.manifest.packId, "g02");
  const { records, objects } = bundle.payload;
  const index = {};
  for (const [table, rows] of Object.entries(records)) {
    assert.ok(Array.isArray(rows), "Invalid table");
    assert.equal(
      rows.length,
      bundle.manifest.tables[table]?.rows,
      "Row count mismatch",
    );
    assert.equal(
      digest(canonical(rows)),
      bundle.manifest.tables[table]?.sha256,
      "Table checksum mismatch",
    );
    index[table] = new Map();
    for (const row of rows)
      if (row.id !== undefined) {
        assert.ok(!index[table].has(row.id), "Duplicate row ID");
        index[table].set(row.id, row);
      }
  }
  assert.deepEqual(
    Object.keys(records).sort(),
    Object.keys(bundle.manifest.tables).sort(),
  );
  for (const table of [
    "cases",
    "pack_revisions",
    "environment_sources",
    "environment_observations",
    "environment_episodes",
    "environment_episode_observations",
    "workflow_commands",
    "case_events",
    "evidence",
  ])
    assert.ok(Array.isArray(records[table]), "Missing table " + table);
  const has = (table, id) => index[table]?.has(id);
  for (const row of records.cases) {
    assert.equal(row.pack_id, "g02");
    assert.ok(has("pack_revisions", row.pack_revision_id), "Missing case pack");
  }
  for (const row of records.workflow_commands) {
    assert.ok(has("cases", row.case_id), "Orphan command");
    assert.notEqual(
      row.state,
      "pending",
      "Pending command requires reconciliation",
    );
    assert.notEqual(row.state, "blocked", "Blocked command requires reconciliation");
  }
  for (const row of records.case_events)
    assert.ok(has("cases", row.case_id), "Orphan case event");
  for (const row of records.environment_observations) {
    assert.ok(has("environment_sources", row.source_id), "Orphan observation");
    assert.ok(has("pack_revisions", row.rule_revision_id), "Missing rule");
    assert.equal(
      digest(canonical(row.raw)),
      row.request_hash,
      "Raw observation checksum mismatch",
    );
  }
  for (const row of records.environment_episodes) {
    assert.ok(row.case_id === null || has("cases", row.case_id), "Orphan episode case");
    assert.ok(
      has("environment_sources", row.source_id),
      "Orphan episode source",
    );
    assert.ok(
      has("pack_revisions", row.rule_revision_id),
      "Missing episode rule",
    );
  }
  const links = new Set();
  for (const row of records.environment_episode_observations) {
    assert.ok(
      has("environment_episodes", row.episode_id) &&
        has("environment_observations", row.observation_id),
      "Orphan lineage link",
    );
    const k = row.episode_id + ":" + row.observation_id;
    assert.ok(!links.has(k), "Duplicate lineage link");
    links.add(k);
  }
  for (const row of records.environment_ingest_attempts || [])
    assert.ok(
      has("environment_observations", row.observation_id),
      "Orphan ingest attempt",
    );
  const objectIds = new Set();
  let bytes = 0;
  for (const obj of objects) {
    assert.ok(!objectIds.has(obj.id), "Duplicate object");
    objectIds.add(obj.id);
    const file = index.evidence.get(obj.id);
    assert.ok(
      file && file.scan_status === "clean",
      "Unexpected evidence object",
    );
    const raw = Buffer.from(obj.base64, "base64");
    assert.equal(raw.toString("base64"), obj.base64, "Invalid base64");
    assert.equal(raw.length, obj.bytes);
    assert.equal(raw.length, file.size);
    assert.equal(digest(raw), obj.sha256, "Object checksum mismatch");
    assert.equal(obj.sha256, file.checksum);
    assert.equal(obj.key, file.object_key);
    bytes += raw.length;
  }
  for (const file of records.evidence) {
    assert.ok(has("cases", file.case_id), "Orphan evidence");
    if (file.scan_status === "clean")
      assert.ok(objectIds.has(file.id), "Missing clean evidence bytes");
  }
  assert.equal(objects.length, bundle.manifest.objects);
  return {
    state: "PASS",
    cases: records.cases.length,
    observations: records.environment_observations.length,
    episodes: records.environment_episodes.length,
    objects: objects.length,
    objectBytes: bytes,
    tables: Object.keys(records).length,
    scope:
      "Offline integrity and graph checks; not signature or legal certification",
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const option = (k) => process.argv[process.argv.indexOf(k) + 1];
  assert.ok(
    process.argv.includes("--input") &&
      process.argv.includes("--expect-sha256"),
    "Use --input FILE --expect-sha256 TRUSTED_HASH",
  );
  const bytes = await readFile(option("--input"));
  assert.ok(bytes.length <= 32 * 1024 * 1024, "Archive too large");
  assert.equal(
    digest(bytes),
    option("--expect-sha256"),
    "Trusted archive hash mismatch",
  );
  console.log(
    JSON.stringify(verifyRetirementArchive(JSON.parse(bytes)), null, 2),
  );
}
