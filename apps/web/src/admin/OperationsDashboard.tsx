// SPDX-License-Identifier: Apache-2.0
import { useState } from "react";
import { IconActivity, IconAlertTriangle, IconCircleCheck, IconDatabase, IconFileCheck, IconMail } from "@tabler/icons-react";
import { alertNames, attentionStates, dateTime, pendingCount, stateNames, waitingTime, type OperationsStatus, type Queue } from "./data.js";
import { EmptyState, Panel, StatusBadge } from "./components.js";

export function OperationsFacts({ status }: { status: OperationsStatus }) {
  const cards = [
    { title: "Dịch vụ xử lý", value: status.workerAgeSeconds === null ? "Chưa có nhịp" : waitingTime(status.workerAgeSeconds), detail: "Từ nhịp worker gần nhất", Icon: IconActivity, good: status.workerAgeSeconds !== null && status.workerAgeSeconds <= 20 },
    { title: "Cơ sở dữ liệu", value: `${(Number(status.databaseBytes) / 1024 / 1024).toFixed(1)} MiB`, detail: `Truy vấn ${status.queryMs} ms · ${status.pool.waiting} chờ kết nối`, Icon: IconDatabase, good: status.pool.waiting === 0 },
    { title: "Quét tệp", value: `${pendingCount(status.scans)}`, detail: "Tệp chờ xử lý hoặc cần kiểm tra", Icon: IconFileCheck, good: !status.alerts.includes("SCAN_BACKLOG") },
    { title: "Gửi thông báo", value: `${pendingCount(status.notifications)}`, detail: status.smtpEnabled ? "Email đang bật" : "Email đang tắt", Icon: IconMail, good: !status.alerts.includes("NOTIFICATION_BACKLOG") },
  ];
  return <div className="adm-metrics">{cards.map(({ title, value, detail, Icon, good }) => <section className={`adm-metric${good ? "" : " adm-metric-warn"}`} key={title}><div className="adm-metric-label"><span><span className={`adm-dot adm-dot-${good ? "good" : "warn"}`} aria-hidden="true" />{title}</span><Icon size={17} stroke={1.65} aria-hidden="true" /></div><div className="adm-metric-value"><strong>{value}</strong>{!good && <StatusBadge tone="warn">Cần chú ý</StatusBadge>}</div><p>{detail}</p></section>)}</div>;
}
export function AlertPanel({ status }: { status: OperationsStatus }) {
  return <Panel title="Cảnh báo cần xử lý" aside={<StatusBadge tone={status.alerts.length ? "warn" : "good"} dot>{status.alerts.length ? `${status.alerts.length} cảnh báo` : "Không có cảnh báo"}</StatusBadge>}>
    {status.alerts.length ? <ul className="adm-alert-list">{status.alerts.map(a => <li key={a}><IconAlertTriangle size={18} stroke={1.8} className="adm-alert-icon" aria-hidden="true" /><div><strong>{alertNames[a] || "Hệ thống cần kiểm tra"}</strong><p>Mở trang Vận hành để xem trạng thái hàng đợi và thời gian chờ.</p></div></li>)}</ul> : <div className="adm-all-clear" role="status"><IconCircleCheck size={20} stroke={1.8} className="adm-check-icon" aria-hidden="true" /><div><strong>Các dịch vụ đang trong ngưỡng theo dõi.</strong><p>Chưa phát hiện cảnh báo trong lần kiểm tra gần nhất.</p></div></div>}
  </Panel>;
}
export function QueueSummary({ status }: { status: OperationsStatus }) {
  return <div className="adm-queue-summary">{([["Quy trình", status.commands], ["Quét tệp", status.scans], ["Thông báo", status.notifications]] as const).map(([title, rows]) => <div key={title}><span>{title}</span><strong>{pendingCount(rows)}</strong><small>đang chờ / cần kiểm tra</small></div>)}</div>;
}
export function QueueTabs({ status }: { status: OperationsStatus }) {
  const [tab, setTab] = useState<"commands" | "scans" | "notifications">("commands");
  const tabs = [{ id: "commands", label: "Quy trình" }, { id: "scans", label: "Quét tệp" }, { id: "notifications", label: "Thông báo" }] as const;
  const rows: Queue[] = status[tab];
  const problematic = rows.filter(r => ["dead_letter", "blocked", "error"].includes(r.state) && r.count > 0);
  return <Panel title="Hàng đợi xử lý" aside={<span className="adm-muted">{pendingCount(rows)} cần xử lý</span>}>
    <div className="adm-tabs" role="tablist" aria-label="Loại hàng đợi">{tabs.map((t, i) => <button key={t.id} id={`queue-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="queue-panel" tabIndex={tab === t.id ? 0 : -1} onClick={() => setTab(t.id)} onKeyDown={e => { if (["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) { e.preventDefault(); const n = e.key === "Home" ? 0 : e.key === "End" ? 2 : (i + (e.key === "ArrowRight" ? 1 : 2)) % 3; setTab(tabs[n]!.id); document.getElementById(`queue-${tabs[n]!.id}`)?.focus(); } }}>{t.label}<span>{pendingCount(status[t.id])}</span></button>)}</div>
    <div role="tabpanel" id="queue-panel" aria-labelledby={`queue-${tab}`} tabIndex={0}>
      {!rows.length ? <EmptyState>Chưa có dữ liệu trong hàng đợi này.</EmptyState> : <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Trạng thái</th><th>Số lượng</th><th>Chờ lâu nhất</th></tr></thead><tbody>{rows.map(r => <tr key={`${r.channel || ""}-${r.state}`}><td data-label="Trạng thái"><StatusBadge tone={["error", "blocked", "dead_letter"].includes(r.state) ? "bad" : attentionStates.includes(r.state) ? "warn" : "good"}>{stateNames[r.state] || r.state}</StatusBadge>{r.channel && <small className="adm-channel">{r.channel === "email" ? "Email" : "Trong ứng dụng"}</small>}</td><td data-label="Số lượng"><strong>{r.count.toLocaleString("vi-VN")}</strong></td><td data-label="Chờ lâu nhất">{attentionStates.includes(r.state) ? waitingTime(r.oldestSeconds) : "—"}</td></tr>)}</tbody></table></div>}
      {!!problematic.length && <details className="adm-technical"><summary>Thông tin đối soát ({problematic.reduce((n, r) => n + r.count, 0)})</summary><p>Các trạng thái cần kiểm tra: {problematic.map(r => `${stateNames[r.state]} (${r.count})`).join(", ")}. Đối soát qua công cụ vận hành được cấp quyền.</p></details>}
    </div>
  </Panel>;
}
export function OperationsDashboard({ status }: { status: OperationsStatus }) {
  return <><p className="adm-updated">Cập nhật lúc {dateTime(status.asOf)} · Tự làm mới mỗi 15 giây khi cửa sổ đang mở.</p><OperationsFacts status={status} /><AlertPanel status={status} /><QueueTabs status={status} /><details className="adm-technical"><summary>Chi tiết kết nối cơ sở dữ liệu</summary><p>{status.pool.total} kết nối đang mở · {status.pool.idle} kết nối rảnh · {status.pool.waiting} yêu cầu đang chờ.</p></details></>;
}
