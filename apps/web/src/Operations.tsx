// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from "react";
import type { WorkspaceRequest } from "./FacilityFacts.js";
import { useUnsavedChanges } from "./unsaved.js";
import { isVerifiedAccessDenial } from "./http.js";
import "./operations-dashboard.css";
type Queue = {
  state: string;
  count: number;
  oldestSeconds: number;
  channel?: string;
};
type Status = {
  asOf: string;
  databaseBytes: string;
  queryMs: number;
  workerAgeSeconds: number | null;
  pool: { total: number; idle: number; waiting: number };
  commands: Queue[];
  scans: Queue[];
  notifications: Queue[];
  alerts: string[];
  smtpEnabled: boolean;
};
type Contact = {
  id: string;
  name: string;
  roles: string[];
  email: string;
  optedIn: boolean;
  revision: number;
};
const alerts: Record<string, string> = {
  WORKER_STALE: "Worker mất nhịp hoặc chưa sẵn sàng",
  WORKFLOW_BACKLOG: "Có quy trình đang chờ lâu hoặc bị chặn",
  SCAN_BACKLOG: "Có tệp quét lỗi hoặc chờ lâu",
  NOTIFICATION_BACKLOG: "Có thông báo chờ lâu hoặc cần xử lý lại",
  DATABASE_POOL_WAIT: "Có yêu cầu đang chờ kết nối database",
};
const stateNames: Record<string, string> = {
  pending: "Đang chờ",
  processing: "Đang gửi",
  retry_wait: "Chờ gửi lại",
  delivered: "Đã gửi",
  dead_letter: "Cần đối soát",
  done: "Đã đồng bộ",
  blocked: "Bị chặn",
  cancelled: "Đã hủy",
  clean: "Đã quét sạch",
  error: "Lỗi quét",
  rejected: "Bị từ chối",
};
export function Operations({ request }: { request: WorkspaceRequest }) {
  const [status, setStatus] = useState<Status | null>(null),
    [contacts, setContacts] = useState<Contact[]>([]),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(""),
    [email, setEmail] = useState(""),
    [optedIn, setOptedIn] = useState(false);
  const [original, setOriginal] = useState<Contact | null>(null);
  function clearDenied(error: unknown) {
    if (isVerifiedAccessDenial(error)) {
      setContacts([]);
      setOriginal(null);
      setSelected("");
      setEmail("");
      setOptedIn(false);
    }
  }
  const dirty = Boolean(
    original && (email !== original.email || optedIn !== original.optedIn),
  );
  const clearDirty = useUnsavedChanges(dirty, {
    view: "operations",
    caseId: null,
  });
  useEffect(() => {
    let current = true;
    let inFlight = false;
    const refresh = () => {
      if (inFlight) return Promise.resolve();
      inFlight = true;
      return Promise.all([
        request<Status>("/api/operations/status"),
        request<{ items: Contact[] }>("/api/operations/email-contacts"),
      ])
        .then(([s, c]) => {
          if (current) {
            setStatus(s);
            setContacts(c.items);
            setError("");
          }
        })
        .catch((e) => {
          if (current) {
            setStatus(null);
            clearDenied(e);
            setError(e.message);
          }
        })
        .finally(() => {
          inFlight = false;
        });
    };
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [request]);
  async function refresh() {
    setBusy(true);
    setError("");
    try {
      setStatus(await request<Status>("/api/operations/status"));
    } catch (e) {
      setStatus(null);
      clearDenied(e);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="operations-workspace">
      <section className="panel">
        <h2>Giám sát vận hành</h2>
        <p>
          Số liệu tổng hợp G01, không hiển thị nội dung hồ sơ hạn chế. Tự làm
          mới mỗi 15 giây khi cửa sổ đang mở.
        </p>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void refresh()}
        >
          Làm mới
        </button>
        {error && (
          <p role="alert" className="message error">
            {error}
          </p>
        )}
        {status && (
          <>
            <p>Cập nhật: {new Date(status.asOf).toLocaleString("vi-VN")}</p>
            <dl className="campus-facts">
              <div>
                <dt>Database</dt>
                <dd>
                  {(Number(status.databaseBytes) / 1024 / 1024).toFixed(1)} MiB
                  · truy vấn {status.queryMs} ms
                </dd>
              </div>
              <div>
                <dt>Kết nối</dt>
                <dd>
                  {status.pool.total} đang mở · {status.pool.idle} rảnh ·{" "}
                  {status.pool.waiting} yêu cầu đang chờ
                </dd>
              </div>
              <div>
                <dt>Nhịp worker</dt>
                <dd>
                  {status.workerAgeSeconds === null
                    ? "Chưa có"
                    : `${Math.max(0, Math.round(status.workerAgeSeconds))} giây trước`}
                </dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{status.smtpEnabled ? "Đã bật SMTP" : "SMTP đang tắt"}</dd>
              </div>
            </dl>
            {status.alerts.length ? (
              <ul role="status">
                {status.alerts.map((a) => (
                  <li key={a}>{alerts[a] || a}</li>
                ))}
              </ul>
            ) : (
              <p role="status">
                Chưa phát hiện cảnh báo theo các ngưỡng hiện tại.
              </p>
            )}
            {(
              [
                ["Quy trình", status.commands],
                ["Quét tệp", status.scans],
                ["Thông báo", status.notifications],
              ] as const
            ).map(([title, rows]) => (
              <section key={title}>
                <h3>{title}</h3>
                <div className="table-responsive">
                  <table>
                    <thead>
                      <tr>
                        <th>Trạng thái</th>
                        <th>Số lượng</th>
                        <th>Chờ lâu nhất</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={(r.channel || "") + r.state}>
                          <td>
                            {r.channel
                              ? (r.channel === "email"
                                  ? "Email"
                                  : "Trong ứng dụng") + " · "
                              : ""}
                            {stateNames[r.state] || r.state}
                          </td>
                          <td>{r.count}</td>
                          <td>
                            {[
                              "pending",
                              "processing",
                              "retry_wait",
                              "blocked",
                              "error",
                            ].includes(r.state)
                              ? `${Math.round(r.oldestSeconds)} giây`
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!rows.length && <p>Chưa có dữ liệu.</p>}
              </section>
            ))}
          </>
        )}
      </section>
      <section className="panel">
        <h2>Người nhận email SchoolOps</h2>
        <p>
          Cấu hình cho người báo nhận cập nhật vòng đời hồ sơ và kỹ thuật viên
          nhận thông báo giao việc. Chỉ bật địa chỉ đã được người nhận xác nhận
          và đồng ý; quyền được kiểm tra lại ngay trước khi gửi.
        </p>
        {notice && <p role="status">{notice}</p>}
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!original || busy) return;
            setBusy(true);
            setError("");
            try {
              const r = await request<{ revision: number }>(
                `/api/operations/email-contacts/${selected}`,
                {
                  method: "PUT",
                  body: JSON.stringify({
                    email,
                    optedIn,
                    revision: original.revision,
                  }),
                },
              );
              clearDirty();
              setOriginal({
                ...original,
                email,
                optedIn,
                revision: r.revision,
              });
              setContacts((rows) =>
                rows.map((c) =>
                  c.id === selected
                    ? { ...c, email, optedIn, revision: r.revision }
                    : c,
                ),
              );
              setNotice("Đã lưu lựa chọn nhận email.");
            } catch (e) {
              clearDenied(e);
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <fieldset disabled={busy}>
            <label>
              Người nhận
              <select
                value={selected}
                onChange={(e) => {
                  const c = contacts.find((c) => c.id === e.target.value);
                  if (dirty && !window.confirm("Bỏ thay đổi địa chỉ chưa lưu?"))
                    return;
                  setSelected(c?.id || "");
                  setOriginal(c ?? null);
                  setEmail(c?.email || "");
                  setOptedIn(c?.optedIn || false);
                  setNotice("");
                }}
              >
                <option value="">Chọn người nhận</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ·{" "}
                    {c.roles.includes("reporter")
                      ? "Người báo"
                      : "Kỹ thuật viên"}
                  </option>
                ))}
              </select>
            </label>
            {original && (
              <>
                <button
                  type="button"
                  className="button secondary"
                  onClick={async () => {
                    if (
                      dirty &&
                      !window.confirm(
                        "Bỏ thay đổi địa chỉ chưa lưu và tải bản hiện hành?",
                      )
                    )
                      return;
                    setBusy(true);
                    try {
                      const result = await request<{ items: Contact[] }>(
                        "/api/operations/email-contacts",
                      );
                      setContacts(result.items);
                      const current =
                        result.items.find((c) => c.id === selected) ?? null;
                      setOriginal(current);
                      setEmail(current?.email ?? "");
                      setOptedIn(current?.optedIn ?? false);
                      setError("");
                    } catch (e) {
                      clearDenied(e);
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Tải lại địa chỉ
                </button>
                <label>
                  Email đã xác nhận
                  <input
                    type="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={optedIn}
                    onChange={(e) => setOptedIn(e.target.checked)}
                  />{" "}
                  Người nhận đã đồng ý nhận email
                </label>
              </>
            )}
          </fieldset>
          <button
            type="submit"
            className="button primary"
            disabled={busy || !original || !dirty}
          >
            Lưu người nhận
          </button>
        </form>
      </section>
    </div>
  );
}
