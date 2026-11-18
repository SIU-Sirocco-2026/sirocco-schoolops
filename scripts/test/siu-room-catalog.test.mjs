// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSiuRoomList,
  suppliedRoomCatalog,
  catalogCsv,
} from "../siu-room-catalog.mjs";

test("supplied room list retains actual codes, names and unmapped venues without inventing assets", async () => {
  const catalog = await suppliedRoomCatalog();
  assert.ok(
    catalog.rows.some(
      (row) => row.roomId === "MCCG01" && row.roomName === "Jack Kilby Lab",
    ),
  );
  assert.ok(
    catalog.rows.some(
      (row) => row.roomId === "FLEB02" && row.roomName === "Roger Kornberg Lab",
    ),
  );
  assert.ok(catalog.rows.some((row) => row.roomId === "ELIM01"));
  assert.ok(catalog.venues.some((row) => row.name === "Nhà hát Diên Hồng"));
  assert.ok(
    catalog.rows.every((row) => row.assetId === null && row.assetName === null),
  );
  assert.equal(
    catalog.rows.find((row) => row.roomId === "LEW101").roomName,
    "LEW101",
  );
});
test("room parsing rejects duplicates, bad codes, wrong campuses and missing context", () => {
  for (const input of [
    "LEW101",
    "Lewis Campus\nLEW101",
    "Lewis Campus\nTầng 1: FLE101",
    "Lewis Campus\nTầng 1: LEW101\nLEW101",
    "Lewis Campus\nTầng 1: LEW101 typo",
  ])
    assert.throws(() => parseSiuRoomList(input));
});
test("CSV quotes accented names and embedded quotes without changing the import schema", () => {
  assert.match(
    catalogCsv([
      {
        building: "Tòa A",
        roomId: "A1",
        roomName: 'Phòng "A", lab',
        assetId: null,
        assetName: null,
      },
    ]),
    /"Phòng ""A"", lab"/,
  );
});
