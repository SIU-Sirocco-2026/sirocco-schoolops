// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const buildings = new Map([
  ["Lewis Campus", "LEW"],
  ["McCarthy Campus", "MCC"],
  ["Fleming Campus", "FLE"],
  ["Đông A Campus", "DOA"],
  ["Eliot Campus", "ELI"],
]);

/** Only explicit room codes become import rows; unnamed venues keep their source text. */
export function parseSiuRoomList(source) {
  const rows = [],
    venues = [],
    evidence = [],
    seen = new Set();
  let building, floor;
  for (const [index, raw] of source
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .entries()) {
    let value = raw.trim();
    if (!value) continue;
    if (buildings.has(value)) {
      building = value;
      floor = undefined;
      continue;
    }
    assert.ok(building, `Missing campus heading at line ${index + 1}`);
    const level = value.match(/^Tầng\s+([^:]+):\s*(.*)$/iu);
    if (level) {
      floor = level[1].trim();
      value = level[2].trim();
    }
    if (!value) continue;
    assert.ok(floor, `Missing floor at line ${index + 1}`);
    const room = value.match(
      /^((?:LEW|MCC|FLE|DOA|ELI)(?:[A-Z]?\d{2,3}))(?:\s+-\s+(.+))?$/u,
    );
    if (!room) {
      assert.ok(
        !/^(?:LEW|MCC|FLE|DOA|ELI)[A-Z0-9]/.test(value),
        `Invalid room code at line ${index + 1}`,
      );
      venues.push({ building, floor, name: value, sourceLine: index + 1 });
      continue;
    }
    const roomId = room[1];
    assert.ok(
      roomId.startsWith(buildings.get(building)),
      `Campus/code mismatch at line ${index + 1}`,
    );
    assert.ok(!seen.has(roomId), `Duplicate room code ${roomId}`);
    seen.add(roomId);
    rows.push({
      building,
      roomId,
      roomName: room[2]?.trim() || roomId,
      assetId: null,
      assetName: null,
    });
    evidence.push({ roomId, floor, sourceLine: index + 1 });
  }
  assert.ok(
    rows.length > 0 && rows.length <= 150,
    "Expected 1–150 explicit room codes",
  );
  return { rows, venues, evidence };
}

export function catalogCsv(rows) {
  const cell = (value) => '"' + String(value ?? "").replaceAll('"', '""') + '"';
  return (
    "building,roomId,roomName,assetId,assetName\n" +
    rows
      .map((row) =>
        [row.building, row.roomId, row.roomName, row.assetId, row.assetName]
          .map(cell)
          .join(","),
      )
      .join("\n") +
    "\n"
  );
}

export async function suppliedRoomCatalog() {
  const source = await readFile(
    new URL("../data/surveys/room.txt", import.meta.url),
    "utf8",
  );
  return {
    ...parseSiuRoomList(source),
    sourceSha256: createHash("sha256").update(source).digest("hex"),
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  assert.equal(
    process.argv.length,
    2,
    "Usage: node scripts/siu-room-catalog.mjs",
  );
  const catalog = await suppliedRoomCatalog();
  await writeFile(
    new URL("../data/institutions/siu-rooms.import.json", import.meta.url),
    JSON.stringify({ rows: catalog.rows }, null, 2) + "\n",
  );
  await writeFile(
    new URL("../data/institutions/siu-rooms.import.csv", import.meta.url),
    catalogCsv(catalog.rows),
  );
  await writeFile(
    new URL("../data/institutions/siu-rooms.source.json", import.meta.url),
    JSON.stringify(
      {
        source: "data/surveys/room.txt",
        basis: "user-supplied; not independently verified",
        sourceSha256: catalog.sourceSha256,
        rooms: catalog.evidence,
        venuesWithoutCodes: catalog.venues,
        assets: [],
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    JSON.stringify({
      rooms: catalog.rows.length,
      venuesWithoutCodes: catalog.venues.length,
      databaseModified: false,
    }),
  );
}
