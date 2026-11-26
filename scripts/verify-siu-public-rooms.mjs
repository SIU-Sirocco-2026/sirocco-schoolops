// SPDX-License-Identifier: Apache-2.0
// Compatibility entry point. Source is the supplied list, not a verified public inventory.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  suppliedRoomCatalog,
  catalogCsv,
  runtimeModule,
} from "./siu-room-catalog.mjs";
const catalog = await suppliedRoomCatalog();
const read = (name) =>
  readFile(new URL("../data/institutions/" + name, import.meta.url), "utf8");
assert.deepEqual(JSON.parse(await read("siu-rooms.import.json")), {
  rows: catalog.rows,
});
assert.equal(await read("siu-rooms.import.csv"), catalogCsv(catalog.rows));
const provenance = JSON.parse(await read("siu-rooms.source.json"));
assert.equal(provenance.sourceSha256, catalog.sourceSha256);
assert.deepEqual(provenance.rooms, catalog.evidence);
assert.deepEqual(provenance.venuesWithoutCodes, catalog.venues);
assert.deepEqual(provenance.assets, []);
for (const path of [
  "../apps/api/src/siu-rooms.generated.ts",
  "../apps/web/src/siu-rooms.generated.ts",
])
  assert.equal(
    await readFile(new URL(path, import.meta.url), "utf8"),
    runtimeModule(catalog),
  );
assert.equal(
  await readFile(
    new URL("../apps/web/public/data/room.txt", import.meta.url),
    "utf8",
  ),
  await readFile(new URL("../data/surveys/room.txt", import.meta.url), "utf8"),
);
console.log(
  JSON.stringify({
    valid: true,
    basis: "user-supplied",
    rooms: catalog.rows.length,
    venuesWithoutCodes: catalog.venues.length,
    databaseModified: false,
  }),
);
