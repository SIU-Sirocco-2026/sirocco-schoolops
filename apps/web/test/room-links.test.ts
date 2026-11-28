// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { roomReportFromSearch, roomReportUrl } from "../src/room-links.js";
test("room QR links retain internal identity and contain no authentication data", () => {
  const url = new URL(roomReportUrl("https://school.example/", "A101"));
  assert.equal(url.origin, "https://school.example");
  assert.equal(roomReportFromSearch(url.search), "A101");
  assert.equal(roomReportFromSearch("?view=g01&room=A101"), "A101");
  assert.equal(url.searchParams.get("case"), null);
  for (const query of [
    "?view=safety&report=new&room=A101",
    "?view=g01&report=other&room=A101",
    "?view=g01&report=new&room=../x",
    "?view=g01&report=new&room=A101&case=x",
  ])
    assert.equal(roomReportFromSearch(query), null);
  assert.throws(() => roomReportUrl("javascript:alert(1)", "A101"));
  assert.throws(() =>
    roomReportUrl("https://user:password@school.example", "A101"),
  );
});
