// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import {
  filterNotifications,
  type NotificationItem,
} from "../src/notification-inbox.js";

const items: NotificationItem[] = [
  {
    id: "2",
    caseId: "case-2",
    code: "G01-002",
    message: "new",
    createdAt: "2026-11-19T01:00:00Z",
    readAt: null,
  },
  {
    id: "1",
    caseId: "case-1",
    code: "G01-001",
    message: "old",
    createdAt: "2026-11-18T01:00:00Z",
    readAt: "2026-11-18T02:00:00Z",
  },
];

test("notification filters retain server order and separate read state", () => {
  assert.deepEqual(
    filterNotifications(items, "all").map((item) => item.id),
    ["2", "1"],
  );
  assert.deepEqual(
    filterNotifications(items, "unread").map((item) => item.id),
    ["2"],
  );
  assert.deepEqual(
    filterNotifications(items, "read").map((item) => item.id),
    ["1"],
  );
  assert.equal(items[0].readAt, null, "filtering must not mutate API data");
});
