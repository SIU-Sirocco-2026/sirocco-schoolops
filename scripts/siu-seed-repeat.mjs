// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";

// Compare counts and full-row fingerprints: equal counts alone miss overwritten data.
export function verifySeedSnapshots(before, after) {
  for (const required of [
    "rooms",
    "assets",
    "cases",
    "case_events",
    "workflow_commands",
    "evidence",
    "reference_batches",
    "campus_room_aliases",
  ])
    assert.ok(before[required], `Missing snapshot table: ${required}`);
  assert.ok(
    before.cases.count > 0,
    "Use an isolated fixture with an existing operational case",
  );
  // Real catalogs do not necessarily use the demo's 107 display aliases.
  assert.ok(
    Number.isInteger(before.campus_room_aliases.count) &&
      before.campus_room_aliases.count >= 0,
  );
  const notificationTables = [
    "notification_deliveries",
    "case_notifications",
    "notification_operator_grants",
    "notification_redrive_events",
  ];
  if (notificationTables.some((table) => before[table]))
    for (const table of notificationTables)
      assert.ok(before[table], `Missing notification snapshot table: ${table}`);
  assert.deepEqual(
    after,
    before,
    "Repeated SIU seed changed catalog or operational data",
  );
}
