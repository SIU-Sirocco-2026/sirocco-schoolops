// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  verifyRetirementArchive,
  canonical,
  digest,
} from "../verify-retirement-archive.mjs";
function fixture() {
  const raw = { value: 42, label: "replayed" };
  return {
    format: "schoolops.retired-g02@1",
    records: {
      cases: [{ id: "c", pack_id: "g02", pack_revision_id: "p" }],
      pack_revisions: [{ id: "p" }],
      environment_sources: [{ id: "s" }],
      environment_observations: [
        {
          id: "o",
          source_id: "s",
          rule_revision_id: "p",
          raw,
          request_hash: digest(canonical(raw)),
        },
      ],
      environment_episodes: [
        { id: "e", source_id: "s", case_id: "c", rule_revision_id: "p" },
      ],
      environment_episode_observations: [
        { episode_id: "e", observation_id: "o" },
      ],
      workflow_commands: [{ id: "w", case_id: "c", state: "done" }],
      case_events: [{ id: 1, case_id: "c" }],
      evidence: [
        {
          id: "f",
          case_id: "c",
          scan_status: "clean",
          size: 3,
          checksum: digest("abc"),
          object_key: "file/f",
        },
      ],
    },
    objects: [
      {
        id: "f",
        key: "file/f",
        sha256: digest("abc"),
        bytes: 3,
        base64: Buffer.from("abc").toString("base64"),
      },
    ],
  };
}
function seal(payload) {
  const manifest = {
    packId: "g02",
    payloadSha256: digest(canonical(payload)),
    tables: Object.fromEntries(
      Object.entries(payload.records).map(([k, v]) => [
        k,
        { rows: v.length, sha256: digest(canonical(v)) },
      ]),
    ),
    objects: payload.objects.length,
  };
  return { manifest, manifestSha256: digest(canonical(manifest)), payload };
}
test("offline archive keeps raw, lineage, commands and clean file bytes", () => {
  const r = verifyRetirementArchive(seal(fixture()));
  assert.equal(r.cases, 1);
  assert.equal(r.objects, 1);
  assert.equal(r.objectBytes, 3);
});
test("tampered envelope is rejected", () => {
  const b = seal(fixture());
  b.payload.records.cases[0].pack_id = "g01";
  assert.throws(() => verifyRetirementArchive(b), /Payload checksum/);
});
test("rehashed archive still rejects corrupted raw, missing links, missing files, duplicate IDs and pending effects", () => {
  for (const [mutate, error] of [
    [
      (p) => (p.records.environment_observations[0].raw.value = 0),
      /Raw observation checksum/,
    ],
    [
      (p) =>
        (p.records.environment_episode_observations[0].observation_id =
          "missing"),
      /Orphan lineage/,
    ],
    [(p) => (p.objects = []), /Missing clean evidence/],
    [(p) => p.records.cases.push(p.records.cases[0]), /Duplicate row ID/],
    [
      (p) => (p.records.workflow_commands[0].state = "pending"),
      /Pending command/,
    ],
    [(p) => (p.records.workflow_commands[0].state = "blocked"), /Blocked command/],
    [
      (p) => (p.objects[0].base64 = Buffer.from("xyz").toString("base64")),
      /Object checksum/,
    ],
  ]) {
    const p = fixture();
    mutate(p);
    assert.throws(() => verifyRetirementArchive(seal(p)), error);
  }
});
