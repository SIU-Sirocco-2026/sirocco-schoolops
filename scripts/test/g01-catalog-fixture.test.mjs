// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import test from "node:test";
import assert from "node:assert/strict";
import {
  verifyG01CatalogFixture,
  selectG01FixtureAsset,
} from "../g01-catalog-fixture.mjs";

const small = () => ({
  rooms: [{ id: "A101" }, { id: "B201" }],
  assets: [{ id: "A101-PROJECTOR" }, { id: "B201-PC" }],
});

test("generic G01 accepts a small catalog and an expanded 107-room catalog", () => {
  verifyG01CatalogFixture(small());
  const expanded = small();
  for (let i = 0; i < 105; i++) expanded.rooms.push({ id: `SIU-${i}` });
  verifyG01CatalogFixture(expanded);
});

test("extra institution records cannot hide missing workflow prerequisites", () => {
  const catalog = small();
  catalog.rooms = [{ id: "OTHER" }];
  assert.throws(() => verifyG01CatalogFixture(catalog), /fixture room/);
  for (const id of ["A101-PROJECTOR", "B201-PC"]) {
    const incomplete = small();
    incomplete.assets = incomplete.assets.filter((asset) => asset.id !== id);
    assert.throws(() => verifyG01CatalogFixture(incomplete));
  }
  assert.throws(() => verifyG01CatalogFixture({}), /provide rooms/);
});

test("retired reference assets are preserved while workflow uses an available room asset", () => {
  const catalog = small();
  catalog.assets[0].state = "retired";
  assert.throws(() => selectG01FixtureAsset(catalog), /non-retired/);
  catalog.assets.push({ id: "A101-AC", room_id: "A101", state: "operational" });
  assert.equal(selectG01FixtureAsset(catalog), "A101-AC");
  assert.equal(catalog.assets[0].state, "retired");
  assert.equal(selectG01FixtureAsset(small()), "A101-PROJECTOR");
});
