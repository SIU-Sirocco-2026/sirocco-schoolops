// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { adminViews, parseAdminView } from "../src/admin/navigation.js";
test("independent admin entry defaults to overview and accepts only admin routes", () => {
  for (const search of ["", "?view=packs", "?view=g01&case=private", "?view=unknown"]) assert.equal(parseAdminView(search), "admin-overview");
  for (const view of adminViews) assert.equal(parseAdminView(`?view=${view}`), view);
});
