// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { useEffect, useState } from "react";
import { CaseWorkspace } from "./CaseWorkspace.js";
import { useUnsavedChanges } from "./unsaved.js";
import { navigate } from "./workspace-state.js";
import { IconShieldCheck, IconRefresh, IconBell } from "@tabler/icons-react";
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export function Safety({ request }: { request: Request }) {
  const [items, setItems] = useState<
      { id: string; caseId: string; code: string; message: string }[]
    >([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  async function refresh() {
    setLoading(true);
    try {
      setItems(
        (await request<{ items: typeof items }>("/api/g03/notifications"))
          .items,
      );
      setError("");
    } catch (e) {
      setItems([]);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  return (
    <div>
      <section className="panel safety" aria-busy={loading}>
        <div className="section-heading">
          <h2>
            <IconShieldCheck size={21} aria-hidden="true" />
            Phản ánh an toàn hạn chế
          </h2>
        </div>
        <details className="module-help">
          <summary>Chỉ người được cấp quyền truy cập</summary>
          <p>
            Dùng tình huống giả lập trung tính. Chỉ người báo và cán bộ được
            giao trên hồ sơ mới được truy cập; quản trị kỹ thuật không có quyền
            đọc ngầm.
          </p>
        </details>
        <div className="notification-heading">
          <h3>
            <IconBell size={18} aria-hidden="true" />
            Thông báo trong phạm vi được cấp quyền
          </h3>
          <button
            className="button secondary"
            disabled={loading}
            onClick={() => void refresh()}
          >
            <IconRefresh size={16} aria-hidden="true" />
            Làm mới thông báo
          </button>
        </div>
        {loading && (
          <p className="module-status" role="status">
            Đang tải thông báo…
          </p>
        )}
        {!loading && !error && !items.length && (
          <p className="module-empty">Chưa có thông báo mới.</p>
        )}
        {error && (
          <p role="alert" className="message error">
            {error}
          </p>
        )}
        <ul className="evidence-list notification-list">
          {items.slice(0, 15).map((n) => (
            <li key={n.id}>
              <span>{n.message}</span>
              <button
                className="button secondary"
                onClick={() => navigate("safety", n.caseId)}
              >
                Mở thông báo {n.code}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <CaseWorkspace request={request} prefix="g03" />
    </div>
  );
}
export function AccessLog({
  request,
  caseId,
}: {
  request: Request;
  caseId: string;
}) {
  const [items, setItems] = useState<any[] | null>(null),
    [error, setError] = useState("");
  async function load() {
    try {
      setItems(
        (await request<{ items: any[] }>(`/api/g03/cases/${caseId}/access-log`))
          .items,
      );
      setError("");
    } catch (e) {
      setItems(null);
      setError((e as Error).message);
    }
  }
  return (
    <section>
      <button className="button secondary" onClick={() => void load()}>
        Xem nhật ký truy cập
      </button>
      {error && <p role="alert">{error}</p>}
      {items && (
        <ul className="evidence-list">
          {items.map((e) => (
            <li key={e.id}>
              <strong>
                {e.operation} · {e.allowed ? "Được cấp quyền" : "Bị từ chối"}
              </strong>
              <small>
                {e.actorId} · {new Date(e.createdAt).toLocaleString("vi-VN")} ·
                HTTP {e.httpStatus ?? "Đang xử lý hoặc bị gián đoạn"}
              </small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export const hazardNames = {
  electrical: "Điện và thiết bị điện",
  fire_exit: "Lối thoát và vật cản",
  slip_fall: "Trượt, ngã hoặc vật rơi",
  structure: "Hư hỏng kết cấu",
  other_physical: "Nguy cơ vật lý khác",
};
export const severityNames = {
  routine: "Thông thường",
  priority: "Ưu tiên",
  urgent: "Khẩn",
};
export function SafetyTriage({
  caseId,
  immediate,
  blocked,
  act,
}: {
  caseId: string;
  immediate: boolean;
  blocked: boolean;
  act: (action: string, fields: Record<string, unknown>) => Promise<void>;
}) {
  const [dirty, setDirty] = useState(false);
  const [severity, setSeverity] = useState(immediate ? "urgent" : "routine");
  useUnsavedChanges(dirty, { view: "safety", caseId });
  return (
    <form
      onChange={() => setDirty(true)}
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        void act("triage_safety", {
          triage: {
            severity,
            containment: data.get("containment"),
            referred: data.has("referred"),
          },
        });
      }}
    >
      <fieldset disabled={blocked}>
        <label>
          Mức xử lý
          <select
            value={severity}
            onChange={(e) => setSeverity(e.target.value)}
          >
            {Object.entries(severityNames)
              .filter(([value]) => !immediate || value === "urgent")
              .map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        <label>
          Biện pháp kiểm soát ban đầu
          <textarea
            name="containment"
            required
            minLength={5}
            maxLength={2000}
          />
        </label>
        {severity === "urgent" && (
          <>
            <p className="hint">
              Liên hệ ngay đầu mối trực hoặc bảo vệ của trường theo thông báo
              tại cơ sở. Quy trình khẩn của trường triển khai cần được xác nhận.
            </p>
            <label className="check-filter">
              <input name="referred" type="checkbox" required /> Đã liên hệ đầu
              mối trực
            </label>
          </>
        )}
        <button className="button secondary" type="submit">
          Lưu phân loại
        </button>
      </fieldset>
    </form>
  );
}
export function SafetyNotes({
  request,
  caseId,
}: {
  request: Request;
  caseId: string;
}) {
  const [items, setItems] = useState<
    { id: string; body: string; actorName: string; createdAt: string }[] | null
  >(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const saved = useUnsavedChanges(Boolean(body), { view: "safety", caseId });
  const path = "/api/g03/cases/" + caseId + "/internal-notes";
  async function refresh() {
    setItems((await request<{ items: NonNullable<typeof items> }>(path)).items);
  }
  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await job();
    } catch (e) {
      setItems(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="return-action">
      <summary>Ghi chú nội bộ</summary>
      <p>Chỉ cán bộ an toàn được cấp quyền của hồ sơ xem phần này.</p>
      <button
        className="button secondary"
        type="button"
        disabled={busy}
        onClick={() => void run(refresh)}
      >
        Tải ghi chú
      </button>
      {error && (
        <p className="message error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="message success" role="status">
          {notice}
        </p>
      )}
      {items &&
        (items.length ? (
          <ul className="evidence-list">
            {items.map((item) => (
              <li key={item.id}>
                <p>{item.body}</p>
                <small>
                  {item.actorName} ·{" "}
                  {new Date(item.createdAt).toLocaleString("vi-VN")}
                </small>
              </li>
            ))}
          </ul>
        ) : (
          <p>Chưa có ghi chú.</p>
        ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await request(path, {
              method: "POST",
              body: JSON.stringify({ body }),
            });
            setBody("");
            saved();
            setNotice("Đã lưu ghi chú.");
            await refresh();
          });
        }}
      >
        <label>
          Nội dung ghi chú
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            disabled={busy}
            required
            minLength={5}
            maxLength={4000}
          />
        </label>
        <button className="button secondary" disabled={busy}>
          Lưu ghi chú nội bộ
        </button>
      </form>
    </details>
  );
}
