// SPDX-License-Identifier: Apache-2.0
import React from "react";
import { createRoot } from "react-dom/client";
import { NotificationInbox } from "../../src/NotificationInbox.js";
import type { NotificationItem } from "../../src/notification-inbox.js";
import "../../src/workspace.css";
import "../../src/operations.css";

let items: NotificationItem[] = [
  {
    id: "2",
    caseId: "00000000-0000-4000-8000-000000000002",
    code: "G01-002",
    message: "Bạn được giao xử lý một hồ sơ cơ sở vật chất.",
    createdAt: "2026-11-19T01:00:00Z",
    readAt: null,
  },
  {
    id: "1",
    caseId: "00000000-0000-4000-8000-000000000001",
    code: "G01-001",
    message: "Bạn được giao xử lý một hồ sơ cơ sở vật chất.",
    createdAt: "2026-11-18T01:00:00Z",
    readAt: "2026-11-18T02:00:00Z",
  },
];

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  if (path === "/api/g01/notifications")
    return { items: structuredClone(items), nextCursor: null } as T;
  const match = path.match(/^\/api\/g01\/notifications\/(\d+)(\/read)?$/);
  if (!match) throw new Error("Unexpected fixture request");
  const item = items.find((candidate) => candidate.id === match[1]);
  if (!item) throw new Error("Notification not found");
  if (match[2]) {
    if (init?.method !== "POST") throw new Error("Expected POST");
    item.readAt ??= "2026-11-19T02:00:00Z";
    return { readAt: item.readAt } as T;
  }
  return structuredClone(item) as T;
}

createRoot(document.getElementById("root")!).render(
  <NotificationInbox request={request} />,
);
