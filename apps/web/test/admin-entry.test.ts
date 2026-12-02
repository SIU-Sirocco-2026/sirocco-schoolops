// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { adminEntryUrl } from "../src/admin/entry-route.js";

test("admins enter the official admin UI from home and legacy management links", () => {
  assert.equal(adminEntryUrl(["admin"], ""), "/admin.html?view=admin-overview");
  assert.equal(adminEntryUrl(["admin", "reporter"], ""), "/admin.html?view=admin-overview");
  for (const [oldView, newView] of [["packs", "admin-packs"], ["operations", "admin-operations"], ["campus", "admin-catalog"], ["admin-accounts", "admin-accounts"]]) {
    assert.equal(adminEntryUrl(["admin"], `?view=${oldView}`), `/admin.html?view=${newView}`);
  }
});

test("operational users and explicit task or case links stay in their workspace", () => {
  for (const roles of [[], ["reporter"], ["coordinator"], ["technician"]]) {
    for (const search of ["", "?view=campus", "?view=packs", "?view=admin-accounts"]) {
      assert.equal(adminEntryUrl(roles, search), null);
    }
  }
  for (const search of ["?view=g01", "?view=safety", "?view=foundation", "?view=constructor", "?view=g01&case=private", "?case=private"]) {
    assert.equal(adminEntryUrl(["admin", "reporter"], search), null);
  }
});
