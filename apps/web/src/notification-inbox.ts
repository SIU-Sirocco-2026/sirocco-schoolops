// SPDX-License-Identifier: Apache-2.0
export type NotificationItem = {
  id: string;
  caseId: string;
  code: string;
  message: string;
  createdAt: string;
  readAt: string | null;
};

export type InboxFilter = "all" | "unread" | "read";

export function filterNotifications(
  items: NotificationItem[],
  filter: InboxFilter,
) {
  if (filter === "unread") return items.filter((item) => !item.readAt);
  if (filter === "read") return items.filter((item) => !!item.readAt);
  return items;
}
