// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const maxBytes = 32 * 1024 * 1024;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const hash = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonical(value[key]))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
export function verifyCaseEvidence(bundle) {
  const { manifest, manifestSha256, content } = bundle ?? {};
  assert.ok(
    manifest &&
      content &&
      typeof content === "object" &&
      !Array.isArray(content),
    "Invalid bundle envelope",
  );
  assert.equal(
    manifest.format,
    "schoolops.case-evidence@1",
    "Unsupported evidence format",
  );
  assert.equal(manifest.packId, "g01", "Unsupported pack");
  assert.match(manifest.caseId, uuid);
  assert.ok(
    Number.isSafeInteger(manifest.caseRevision) && manifest.caseRevision >= 1,
    "Invalid case revision",
  );
  assert.match(manifest.packChecksum, hash);
  assert.match(manifestSha256, hash);
  assert.equal(
    digest(canonical(manifest)),
    manifestSha256,
    "Manifest checksum mismatch",
  );
  assert.ok(
    Array.isArray(manifest.entries) && manifest.entries.length <= 512,
    "Invalid manifest entries",
  );
  const required = [
    "case.json",
    "pack.json",
    "audit.json",
    "usage-impact.json",
  ];
  const paths = new Set(),
    docs = {};
  let total = 0;
  for (const item of manifest.entries) {
    assert.ok(
      required.includes(item.path) ||
        (item.path.startsWith("evidence/") && uuid.test(item.path.slice(9))),
      "Invalid entry path",
    );
    assert.ok(!paths.has(item.path), "Duplicate manifest path");
    paths.add(item.path);
    assert.ok(
      Number.isSafeInteger(item.size) &&
        item.size >= 0 &&
        item.size <= maxBytes,
      "Invalid entry size",
    );
    total += item.size;
    assert.ok(total <= maxBytes, "Bundle exceeds decoded size limit");
    assert.match(item.sha256, hash);
    assert.ok(
      Object.hasOwn(content, item.path),
      "Missing content for " + item.path,
    );
    const encoded = content[item.path];
    assert.ok(
      typeof encoded === "string" &&
        encoded.length === Math.ceil(item.size / 3) * 4,
      "Invalid base64 length for " + item.path,
    );
    const bytes = Buffer.from(encoded, "base64");
    assert.equal(
      bytes.toString("base64"),
      encoded,
      "Invalid base64 for " + item.path,
    );
    assert.equal(bytes.length, item.size, "Size mismatch for " + item.path);
    assert.equal(
      digest(bytes),
      item.sha256,
      "Checksum mismatch for " + item.path,
    );
    if (required.includes(item.path))
      docs[item.path] = JSON.parse(bytes.toString("utf8"));
    else {
      assert.equal(
        item.file?.id,
        item.path.slice(9),
        "File metadata path mismatch",
      );
      const receipt = item.file?.scanReceipt;
      if (receipt) {
        assert.equal(
          receipt.checksum,
          item.sha256,
          "Scan receipt checksum mismatch",
        );
        assert.equal(receipt.size, item.size, "Scan receipt size mismatch");
        assert.equal(
          receipt.objectVersion,
          item.sha256,
          "Scan receipt content version mismatch",
        );
      }
    }
  }
  assert.ok(
    required.every((path) => paths.has(path)),
    "Required document missing",
  );
  assert.equal(
    Object.keys(content).length,
    paths.size,
    "Unexpected extra content",
  );
  assert.equal(docs["case.json"].id, manifest.caseId, "Case ID mismatch");
  assert.equal(
    docs["case.json"].revision,
    manifest.caseRevision,
    "Case revision mismatch",
  );
  for (const key of [
    "packageVersion",
    "schemaVersion",
    "workflowVersion",
    "evidencePolicyVersion",
  ])
    assert.equal(docs["case.json"][key], manifest[key], key + " mismatch");
  const pack = docs["pack.json"];
  assert.equal(
    pack.checksum,
    manifest.packChecksum,
    "Pack checksum reference mismatch",
  );
  assert.equal(pack.manifest.id, manifest.packId, "Pack identity mismatch");
  assert.equal(
    pack.manifest.id + "@" + pack.manifest.version,
    manifest.packageVersion,
    "Pack version mismatch",
  );
  assert.equal(
    pack.schema.$id,
    manifest.schemaVersion,
    "Schema reference mismatch",
  );
  assert.equal(
    pack.manifest.workflow,
    manifest.workflowVersion,
    "Workflow reference mismatch",
  );
  assert.equal(
    pack.evidencePolicy.version,
    manifest.evidencePolicyVersion,
    "Evidence policy reference mismatch",
  );
  return {
    ok: true,
    caseId: manifest.caseId,
    caseRevision: manifest.caseRevision,
    packId: manifest.packId,
    entries: paths.size,
    decodedBytes: total,
    manifestSha256,
  };
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    assert.equal(
      process.argv.length,
      3,
      "Usage: node scripts/verify-case-evidence.mjs export.json",
    );
    const path = process.argv[2];
    assert.ok(
      (await stat(path)).size <= 48 * 1024 * 1024,
      "Export exceeds verifier input limit",
    );
    console.log(
      JSON.stringify(
        verifyCaseEvidence(JSON.parse(await readFile(path, "utf8"))),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error("Evidence verification failed: " + error.message);
    process.exitCode = 1;
  }
}
