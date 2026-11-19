// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { assessRoomQuality, roomQualityMarkdown } from "../room-quality.mjs";

const policy = {
  basis: "user-supplied; not independently verified",
  minimumCodedRooms: 2,
  maximumUnnamedRooms: 1,
  maximumUncodedVenues: 1,
  allowGeneratedAssets: false,
};
const catalog = {
  rows: [
    { roomId: "LEW101", roomName: "Phòng học" },
    { roomId: "LEW102", roomName: "LEW102" },
  ],
  venues: [{ building: "Lewis", floor: "1", name: "Sảnh", sourceLine: 4 }],
  evidence: [
    { roomId: "LEW101", sourceLine: 2 },
    { roomId: "LEW102", sourceLine: 3 },
  ],
  sourceSha256: "abc",
};
const provenance = { source: "room.txt", basis: policy.basis, assets: [] };

test("room quality reports known verification debt without inventing data", () => {
  const report = assessRoomQuality(catalog, provenance, policy);
  assert.equal(report.valid, true);
  assert.deepEqual(report.unnamedRooms, ["LEW102"]);
  assert.equal(report.requiresIndependentVerification, true);
  assert.match(roomQualityMarkdown(report), /LEW102/);
  assert.match(roomQualityMarkdown(report), /Sảnh/);
});

test("room quality fails when debt grows or generated assets appear", () => {
  const report = assessRoomQuality(
    {
      ...catalog,
      rows: catalog.rows.map((room) => ({ ...room, roomName: room.roomId })),
    },
    { ...provenance, assets: [{ id: "invented" }] },
    policy,
  );
  assert.equal(report.valid, false);
  assert.equal(report.findings.length, 2);
});
