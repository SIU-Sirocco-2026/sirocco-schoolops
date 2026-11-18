// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifySeedSnapshots } from "../siu-seed-repeat.mjs";

const snapshot = () =>
  Object.fromEntries(
    [
      "rooms",
      "assets",
      "cases",
      "case_events",
      "workflow_commands",
      "evidence",
      "reference_batches",
      "campus_room_aliases",
    ].map((name) => [
      name,
      { count: name === "campus_room_aliases" ? 107 : 1, hash: "original" },
    ]),
  );
test("accepts unchanged catalog and existing operational records", () => {
  verifySeedSnapshots(snapshot(), snapshot());
});
test("rejects duplicates and overwritten operational rows even with equal counts", () => {
  for (const name of [
    "rooms",
    "assets",
    "cases",
    "case_events",
    "workflow_commands",
    "evidence",
  ])
    for (const field of ["count", "hash"]) {
      const changed = snapshot();
      changed[name][field] = field === "count" ? 2 : "changed";
      assert.throws(() => verifySeedSnapshots(snapshot(), changed));
    }
});
test("requires populated cases and complete snapshot coverage", () => {
  const empty = snapshot();
  empty.cases.count = 0;
  assert.throws(() => verifySeedSnapshots(empty, empty));
  const missing = snapshot();
  delete missing.evidence;
  assert.throws(() => verifySeedSnapshots(missing, missing));
});

test("real catalog sizes and notification data are checked without a 107-room assumption", () => {
  const before = snapshot();
  before.campus_room_aliases.count = 0;
  for (const table of [
    "notification_deliveries",
    "case_notifications",
    "notification_operator_grants",
    "notification_redrive_events",
  ])
    before[table] = { count: 1, hash: "preserved" };
  verifySeedSnapshots(before, structuredClone(before));
  const altered = structuredClone(before);
  altered.notification_deliveries.hash = "changed";
  assert.throws(() => verifySeedSnapshots(before, altered));
  const incomplete = structuredClone(before);
  delete incomplete.notification_redrive_events;
  assert.throws(() => verifySeedSnapshots(incomplete, incomplete));
});
