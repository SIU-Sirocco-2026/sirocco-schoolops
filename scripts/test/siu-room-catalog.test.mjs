// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSiuRoomList,
  suppliedRoomCatalog,
  catalogCsv,
  roomSourceChecksum,
} from "../siu-room-catalog.mjs";

test("room source checksum ignores checkout line endings but detects name changes", () => {
  const source = "Lewis Campus\nTầng 1: LEW101 - Center\n";
  assert.equal(roomSourceChecksum(source), roomSourceChecksum(source.replaceAll("\n", "\r\n")));
  assert.notEqual(roomSourceChecksum(source), roomSourceChecksum(source.replace("Center", "Library")));
});

test("supplied room list retains actual codes, names and unmapped venues without inventing assets", async () => {
  const catalog = await suppliedRoomCatalog();
  assert.ok(
    catalog.rows.some(
      (row) => row.roomId === "MCCG01" && row.roomName === "Jack Kilby Lab",
    ),
  );
  assert.ok(
    catalog.rows.some(
      (row) => row.roomId === "FLE304" && row.roomName === "Thực hành Khách sạn",
    ),
  );
  assert.ok(catalog.rows.some((row) => row.roomId === "ELIM01"));
  assert.ok(catalog.rows.some((row) => row.roomId === "DOAG01" && row.roomName === "Dien Hong Theater (G-M)"));
  assert.ok(
    catalog.rows.every((row) => row.assetId === null && row.assetName === null),
  );
  assert.equal(
    catalog.rows.find((row) => row.roomId === "LEW101").roomName,
    "The E-Library of Melvil Dewey",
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

test("code-only rooms remain importable and gain names without changing identity", () => {
  const blank = parseSiuRoomList("McCarthy Campus\nTầng 1: MCC101");
  const named = parseSiuRoomList("McCarthy Campus\nTầng 1: MCC101 - New name");
  assert.equal(blank.rows.length, 1);
  assert.equal(blank.rows[0].roomId, named.rows[0].roomId);
  assert.equal(blank.rows[0].roomName, "MCC101");
  assert.equal(named.rows[0].roomName, "New name");
});
