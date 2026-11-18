// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { IconBell } from "@tabler/icons-react";
import { RefreshButton } from "./ActionFeedback.js";
import { navigate, useWorkspaceLocation } from "./workspace-state.js";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
type Item = {
  id: string;
  caseId: string;
  code: string;
  message: string;
  createdAt: string;
  readAt: string | null;
};
export function NotificationInbox({ request }: { request: Request }) {
  const { caseId } = useWorkspaceLocation();
  const [items, setItems] = useState<Item[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const generation = useRef(0);
  async function load(before?: string) {
    const current = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const data = await request<{ items: Item[]; nextCursor: string | null }>(
        "/api/g01/notifications" +
          (before ? `?before=${encodeURIComponent(before)}` : ""),
      );
      if (generation.current !== current) return;
      // Replace each page so a refresh always removes entries whose ACL was revoked.
      setItems(data.items);
      setCursor(data.nextCursor);
    } catch (e) {
      if (generation.current !== current) return;
      setItems([]);
      setCursor(null);
      setError((e as Error).message);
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
  async function read(item: Item, open: boolean) {
    const currentGeneration = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const current = await request<Item>(`/api/g01/notifications/${item.id}`);
      const result = await request<{ readAt: string }>(
        `/api/g01/notifications/${item.id}/read`,
        {
          method: "POST",
          body: JSON.stringify({}),
        },
      );
      if (generation.current !== currentGeneration) return;
      setItems((previous) =>
        previous.map((row) =>
          row.id === item.id ? { ...row, readAt: result.readAt } : row,
        ),
      );
      if (open) navigate("g01", current.caseId);
    } catch (e) {
      if (generation.current !== currentGeneration) return;
      setItems([]);
      setCursor(null);
      setError((e as Error).message);
    } finally {
      if (generation.current === currentGeneration) setBusy(false);
    }
  }
  return (
    <section
      className="panel module-strip"
      aria-busy={busy}
      hidden={!!caseId}
      aria-label="Thông báo giao việc"
    >
      <div className="section-heading">
        <h2>
          <IconBell size={19} aria-hidden="true" /> Thông báo giao việc
        </h2>
        <RefreshButton
          label="Làm mới thông báo"
          busy={busy}
          onClick={() => void load()}
        />
      </div>
      {error && (
        <p className="message error" role="alert">
          {error}
        </p>
      )}
      {!busy && !error && !items.length && (
        <p className="module-empty">
          Chưa có thông báo trong phạm vi bạn được xem.
        </p>
      )}
      {!!items.length && (
        <details className="module-disclosure">
          <summary>
            {items.filter((item) => !item.readAt).length} chưa đọc trong trang
            này · Xem thông báo
          </summary>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <p>
                  <strong>{item.code}</strong> ·{" "}
                  {item.readAt ? "Đã đọc" : "Chưa đọc"} ·{" "}
                  {new Date(item.createdAt).toLocaleString("vi-VN")}
                </p>
                <p>{item.message}</p>
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => void read(item, true)}
                >
                  Mở hồ sơ {item.code}
                </button>{" "}
                {!item.readAt && (
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() => void read(item, false)}
                  >
                    Đánh dấu đã đọc
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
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
