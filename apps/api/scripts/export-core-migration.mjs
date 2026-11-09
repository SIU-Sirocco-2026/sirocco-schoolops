// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import pg from "pg";

const [clientId, outputFile, ...extra] = process.argv.slice(2);
if (
  !/^[a-z][a-z0-9_-]{0,39}$/.test(clientId ?? "") ||
  extra.length ||
  process.env.SCHOOLOPS_OFFLINE_EXPORT !== "confirmed"
)
  throw new Error(
    "Usage: export-core-migration.mjs <target-client-id> [new-output-file]. Stop SchoolOps API and worker, then set SCHOOLOPS_OFFLINE_EXPORT=confirmed in the one-shot export container.",
  );
assert.equal(
  process.env.CORE_CONTRACT_VERSION ?? "1.0",
  "1.0",
  "Export requires the current legacy Core connection",
);
assert.ok(
  process.env.CORE_API_URL && process.env.CORE_CONNECTOR_TOKEN,
  "Configure the current server-only Core connector",
);
const store = {
  async get(key, clean) {
    // Frozen v1 object read also supports deployments predating contract discovery.
    const response = await fetch(
      process.env.CORE_API_URL.replace(/\/$/, "") + "/objects",
      {
        headers: {
          Authorization: "Bearer " + process.env.CORE_CONNECTOR_TOKEN,
          "X-Core-Contract-Version": "1.0",
          "X-Core-Object": key,
          "X-Core-Clean": String(clean),
        },
        redirect: "manual",
        signal: AbortSignal.timeout(30000),
      },
    );
    assert.equal(response.status, 200, "Legacy file read failed");
    return Buffer.from(await response.arrayBuffer());
  },
};
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
const db = await pool.connect();
const digest = (data) => createHash("sha256").update(data).digest("hex");
const definitions = new Map();
const addDefinition = (id, name, xml) => {
  assert.ok(id && name && xml, "A workflow reference is incomplete");
  const old = definitions.get(id);
  assert.ok(
    !old || (old.name === name && old.xml === xml),
    "Conflicting definition bytes",
  );
  definitions.set(id, { id, name, xml });
};
try {
  await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const revisions = (
    await db.query(
      "SELECT definition_id,pack_id,version,checksum,bundle FROM pack_revisions ORDER BY id",
    )
  ).rows;
  for (const pack of revisions) {
    let name =
      "sirocco-" +
      pack.pack_id +
      "-" +
      pack.version.replaceAll(".", "-") +
      "-" +
      pack.checksum.slice(0, 16);
    let xml = pack.bundle.workflow;
    if (pack.pack_id === "g01" && pack.version === "1.0.0") {
      name = "sirocco-g01-v1-0-0";
      xml = await readFile(
        new URL("../../../packs/g01/v1/workflow.bpmn20.xml", import.meta.url),
        "utf8",
      );
    }
    addDefinition(pack.definition_id, name, xml);
  }
  const cases = (
    await db.query(
      "SELECT c.id,c.process_id,c.definition_id,original.variables FROM cases c LEFT JOIN LATERAL (SELECT variables FROM workflow_commands WHERE case_id=c.id AND action='created' ORDER BY created_at LIMIT 1) original ON true ORDER BY c.id",
    )
  ).rows;
  const processes = cases.map((row) => {
    assert.ok(
      definitions.has(row.definition_id),
      "A case references an unknown package definition",
    );
    return {
      id: row.process_id,
      businessKey: row.id,
      definitionId: row.definition_id,
      variables: row.variables ?? null,
    };
  });
  const runs = (
    await db.query(
      "SELECT id,process_id,definition_id,assignee FROM foundation_runs ORDER BY id",
    )
  ).rows;
  for (const row of runs) {
    if (!row.definition_id) {
      assert.ok(
        !row.process_id,
        "Foundation process has no definition reference",
      );
      continue;
    }
    addDefinition(
      row.definition_id,
      "sirocco-foundation-v1-0-0",
      await readFile(
        process.env.BPMN_PATH ||
          new URL("../../../packs/foundation/task.bpmn20.xml", import.meta.url),
        "utf8",
      ),
    );
    processes.push({
      id: row.process_id,
      businessKey: row.id,
      definitionId: row.definition_id,
      variables: { assignee: row.assignee },
    });
  }
  const files = (
    await db.query(
      "SELECT object_key,checksum,size,scan_status='clean' AS clean FROM evidence UNION ALL SELECT object_key,checksum,size,scan_status='clean' AS clean FROM foundation_files ORDER BY object_key",
    )
  ).rows;
  const archived = (
    await db.query(
      "SELECT raw_archive_key AS object_key,request_hash AS checksum FROM environment_observations WHERE raw_archive_key IS NOT NULL ORDER BY id",
    )
  ).rows;
  const objects = [];
  for (const item of [
    ...files,
    ...archived.map((row) => ({ ...row, clean: true })),
  ]) {
    const data = await store.get(item.object_key, item.clean);
    assert.equal(
      digest(data),
      item.checksum,
      "File hash differs from the stored application reference",
    );
    if (item.size !== undefined)
      assert.equal(
        data.length,
        item.size,
        "File size differs from the stored application reference",
      );
    objects.push({
      key: item.object_key,
      checksum: item.checksum,
      size: data.length,
      clean: item.clean,
    });
  }
  await db.query("COMMIT");
  const manifest = {
    format: "sirocco.connector-migration@1",
    clientId,
    legacyObjectPrefix: "connector/schoolops",
    definitions: [...definitions.values()],
    processes,
    objects,
  };
  if (outputFile) {
    await writeFile(outputFile, JSON.stringify(manifest, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    console.log("Saved migration manifest to " + outputFile);
  } else console.log(JSON.stringify(manifest, null, 2));
} catch (error) {
  await db.query("ROLLBACK");
  throw error;
} finally {
  db.release();
  await pool.end();
}
