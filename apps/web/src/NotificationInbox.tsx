// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from "react";
import { IconBell, IconCheck } from "@tabler/icons-react";
import { RefreshButton } from "./ActionFeedback.js";
import {
  filterNotifications,
  type InboxFilter,
  type NotificationItem,
} from "./notification-inbox.js";
import { navigate, useWorkspaceLocation } from "./workspace-state.js";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

export function NotificationInbox({ request }: { request: Request }) {
  const { caseId } = useWorkspaceLocation();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [filter, setFilter] = useState<InboxFilter>("unread");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const visibleItems = useMemo(
    () => filterNotifications(items, filter),
    [items, filter],
  );
  const unreadCount = items.filter((item) => !item.readAt).length;

  async function load(before?: string) {
    const current = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const data = await request<{
        items: NotificationItem[];
        nextCursor: string | null;
      }>(
        "/api/g01/notifications" +
          (before ? `?before=${encodeURIComponent(before)}` : ""),
      );
      if (generation.current !== current) return;
      // Replace each page so refresh also removes entries whose ACL was revoked.
      setItems(data.items);
      setCursor(data.nextCursor);
    } catch (caught) {
      if (generation.current !== current) return;
      setItems([]);
      setCursor(null);
      setError((caught as Error).message);
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [caseId]);

  async function acknowledge(item: NotificationItem, open: boolean) {
    const currentGeneration = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const current = await request<NotificationItem>(
        `/api/g01/notifications/${item.id}`,
      );
      const result = await request<{ readAt: string }>(
        `/api/g01/notifications/${item.id}/read`,
        { method: "POST", body: JSON.stringify({}) },
      );
      if (generation.current !== currentGeneration) return;
      setItems((previous) =>
        previous.map((row) =>
          row.id === item.id ? { ...row, readAt: result.readAt } : row,
        ),
      );
      if (open) navigate("g01", current.caseId);
    } catch (caught) {
      if (generation.current !== currentGeneration) return;
      // Never retain content after a possible permission revocation.
      setItems([]);
      setCursor(null);
      setError((caught as Error).message);
    } finally {
      if (generation.current === currentGeneration) setBusy(false);
    }
  }

  async function acknowledgeVisible() {
    const unread = visibleItems.filter((item) => !item.readAt);
    if (!unread.length) return;
    const currentGeneration = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const acknowledged = new Map<string, string>();
      // One page has at most 25 rows; each write keeps the existing live ACL.
      for (const item of unread) {
        await request<NotificationItem>(`/api/g01/notifications/${item.id}`);
        const result = await request<{ readAt: string }>(
          `/api/g01/notifications/${item.id}/read`,
          { method: "POST", body: JSON.stringify({}) },
        );
        acknowledged.set(item.id, result.readAt);
      }
      if (generation.current !== currentGeneration) return;
      setItems((previous) =>
        previous.map((item) => ({
          ...item,
          readAt: acknowledged.get(item.id) ?? item.readAt,
        })),
      );
    } catch (caught) {
      if (generation.current !== currentGeneration) return;
      setItems([]);
      setCursor(null);
      setError((caught as Error).message);
    } finally {
      if (generation.current === currentGeneration) setBusy(false);
    }
  }

  return (
    <section
      className="panel module-strip notification-inbox"
      aria-busy={busy}
      hidden={!!caseId}
      aria-label="Thông báo giao việc"
    >
      <div className="section-heading">
        <div>
          <h2>
            <IconBell size={19} aria-hidden="true" /> Thông báo giao việc
          </h2>
          <small aria-live="polite">
            {unreadCount} chưa đọc trong trang hiện tại
          </small>
        </div>
        <RefreshButton
          label="Làm mới thông báo"
          busy={busy}
          onClick={() => void load()}
        />
      </div>

      <div className="notification-filters" aria-label="Lọc thông báo">
        {(
          [
            ["all", "Tất cả"],
            ["unread", `Chưa đọc (${unreadCount})`],
            ["read", "Đã đọc"],
          ] as const
        ).map(([value, label]) => (
          <button
            className="button"
            type="button"
            aria-pressed={filter === value}
            disabled={busy}
            key={value}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
        {!!visibleItems.some((item) => !item.readAt) && (
          <button
            className="button"
            type="button"
            disabled={busy}
            onClick={() => void acknowledgeVisible()}
          >
            <IconCheck size={17} aria-hidden="true" /> Đánh dấu phần đang xem đã
            đọc
          </button>
        )}
      </div>

      {error && (
        <p className="message error" role="alert">
          Không thể tải thông báo. {error}
        </p>
      )}
      {!busy && !error && !items.length && (
        <p className="module-empty">
          Chưa có thông báo trong phạm vi bạn được xem.
        </p>
      )}
      {!busy && !error && !!items.length && !visibleItems.length && (
        <p className="module-empty">Không có thông báo phù hợp bộ lọc này.</p>
      )}
      {!!visibleItems.length && (
        <ul className="notification-list" aria-label="Danh sách thông báo">
          {visibleItems.map((item) => (
            <li key={item.id} data-read={!!item.readAt}>
              <p>
                <strong>{item.code}</strong> ·{" "}
                {item.readAt ? "Đã đọc" : "Chưa đọc"} ·{" "}
                {new Date(item.createdAt).toLocaleString("vi-VN")}
              </p>
              <p>{item.message}</p>
              <button
                className="button"
                disabled={busy}
                onClick={() => void acknowledge(item, true)}
              >
                Mở hồ sơ {item.code}
              </button>{" "}
              {!item.readAt && (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void acknowledge(item, false)}
                >
                  Đánh dấu đã đọc
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {cursor && (
        <button
          className="button"
          disabled={busy}
          onClick={() => void load(cursor)}
        >
          Trang thông báo cũ hơn
        </button>
      )}
    </section>
  );
}
