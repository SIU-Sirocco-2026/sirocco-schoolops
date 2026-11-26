// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";

// Generic workflow prerequisites; institution catalog sizes are checked separately.
export const g01CatalogFixture = Object.freeze({
  roomId: "A101",
  assetId: "A101-PROJECTOR",
  otherRoomAssetId: "B201-PC",
});

export function verifyG01CatalogFixture(catalog) {
  assert.ok(Array.isArray(catalog.rooms), "G01 catalog must provide rooms");
  assert.ok(Array.isArray(catalog.assets), "G01 catalog must provide assets");
  assert.ok(
    catalog.rooms.some((room) => room.id === g01CatalogFixture.roomId),
    `G01 fixture room ${g01CatalogFixture.roomId} must exist; additional SIU rooms are allowed`,
  );
  assert.ok(
    catalog.assets.some((asset) => asset.id === g01CatalogFixture.assetId),
    `G01 fixture asset ${g01CatalogFixture.assetId} must exist`,
  );
  assert.ok(
    catalog.assets.some(
      (asset) => asset.id === g01CatalogFixture.otherRoomAssetId,
    ),
    "G01 cross-room validation requires its negative-test asset",
  );
}

export function selectG01FixtureAsset(catalog) {
  verifyG01CatalogFixture(catalog);
  const available = (asset) =>
    asset.state !== "retired" &&
    (asset.room_id === g01CatalogFixture.roomId ||
      (asset.room_id === undefined && asset.id === g01CatalogFixture.assetId));
  const asset =
    catalog.assets.find(
      (asset) => asset.id === g01CatalogFixture.assetId && available(asset),
    ) || catalog.assets.find(available);
  assert.ok(
    asset,
    "G01 fixture requires a non-retired asset in its fixture room",
  );
  return asset.id;
}
