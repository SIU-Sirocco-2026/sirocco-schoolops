// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { client, recorder, sleep } from "./test-client.mjs";
import { compose, ensureDocker, root, sourceRevision } from "./ops-lib.mjs";
import { replay } from "./replay-g02.mjs";

assert.ok(
  process.argv.includes("--isolated-demo"),
  "Use this verifier only on an isolated demo",
);
ensureDocker();
const c = await client();
const { check } = await recorder("g02-history-integration");
const source = "/g02/sources/demo-pm25/observations";
const run = await replay(c);
const event = run.observations["high-2"];
const recent = run.observations.normal;
const invalid = run.observations["bad-unit"];
const lineage = `/g02/episodes/${run.episodes[0].id}/lineage`;
const before = await c.call("environment", lineage);
const sql = (text) =>
  compose([
    "exec",
    "-T",
    "postgres",
    "psql",
    "-U",
    "postgres",
    "-d",
    "schoolops",
    "-v",
    "ON_ERROR_STOP=1",
    "-tAc",
    text,
  ]).trim();
const id = (value) => {
  assert.match(value, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  return `'${value}'::uuid`;
};
const read = (value) =>
  JSON.parse(
    sql(
      `SELECT json_build_object('raw', raw, 'archiveKey', raw_archive_key, 'archivedAt', raw_archived_at, 'sha256', request_hash) FROM environment_observations WHERE id=${id(value)}`,
    ),
  );

await check(
  "historical worker archives only eligible raw bytes while preserving the normalized index",
  async () => {
    assert.ok(before.observations.some((item) => item.id === event.id));
    assert.deepEqual(read(event.id).raw, event.raw);
    // Simulate elapsed retention for this verifier's two synthetic rows only.
    sql(
      `UPDATE environment_observations SET received_at=now()-interval '12 years' WHERE id IN (${id(event.id)}, ${id(invalid.id)})`,
    );
    let archived;
    for (let attempt = 0; attempt < 30; attempt++) {
      archived = read(event.id);
      if (archived.archiveKey) break;
      await sleep(1000);
    }
    assert.match(
      archived.archiveKey || "",
      /^history\/g02\/[a-f0-9-]+\/[a-f0-9]{64}\.json$/,
    );
    assert.equal(archived.raw, null);
    assert.ok(archived.archivedAt);
    assert.ok(archived.archiveKey.endsWith(`/${archived.sha256}.json`));
    for (const item of [recent, invalid]) {
      const record = read(item.id);
      assert.equal(record.archiveKey, null);
      assert.deepEqual(record.raw, item.raw);
    }
  },
);
await check(
  "authorized lineage hydrates checksum-verified raw data and still pins rule, identity and normalization",
  async () => {
    const after = await c.call("environment", lineage);
    assert.deepEqual(after.episode, before.episode);
    const old = before.observations.find((item) => item.id === event.id);
    const current = after.observations.find((item) => item.id === event.id);
    assert.ok(current);
    assert.deepEqual(current, { ...old, receivedAt: current.receivedAt });
    await c.call("reporter", lineage, undefined, 403);
  },
);
await check(
  "archived event remains idempotent and rejects conflicting replay",
  async () => {
    const duplicate = await c.call("sensor", source, run.payloads["high-2"]);
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.item.id, event.id);
    assert.deepEqual(duplicate.item.raw, event.raw);
    const conflict = await c.call(
      "sensor",
      source,
      { ...run.payloads["high-2"], value: 999 },
      409,
    );
    assert.equal(conflict.error.code, "EVENT_ID_CONFLICT");
    assert.equal(read(event.id).raw, null);
  },
);
await writeFile(
  join(root, "test-results/g02-history-probe.json"),
  JSON.stringify(
    {
      source: sourceRevision(),
      episodeId: run.episodes[0].id,
      observationId: event.id,
      expectedRaw: event.raw,
      expectedNormalized: event.normalized,
      packChecksum: before.episode.packChecksum,
    },
    null,
    2,
  ),
);
