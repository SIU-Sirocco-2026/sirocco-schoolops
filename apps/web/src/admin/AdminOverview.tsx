// SPDX-License-Identifier: Apache-2.0
import type { WorkspaceRequest } from "../FacilityFacts.js";
import { OperationsFacts, AlertPanel, QueueSummary } from "./OperationsDashboard.js";
import { dateTime, useAdminResource, type Contact, type OperationsStatus, type PackData } from "./data.js";
import { EmptyState, ErrorState, LoadingState, Panel, StatusBadge } from "./components.js";
import { navigateAdmin } from "./navigation.js";
import { RuntimeVersion } from "./RuntimeVersion.js";

export function AdminOverview({ status, request, revision }: { status: OperationsStatus; request: WorkspaceRequest; revision: number }) {
  const packs = useAdminResource<PackData>(request, "/api/packs", revision);
  const contacts = useAdminResource<{ items: Contact[] }>(request, "/api/operations/email-contacts", revision);
  const active = packs.data?.items.filter(p => p.active && ["g01", "g03"].includes(p.packId)) || [];
  const configured = contacts.data?.items.filter(c => c.email && c.optedIn) || [];
  return <><p className="adm-updated">Cập nhật lúc {dateTime(status.asOf)} · Dữ liệu vận hành trực tiếp từ hệ thống.</p><RuntimeVersion request={request} revision={revision} /><OperationsFacts status={status} /><AlertPanel status={status} />
    <div className="adm-two-columns"><Panel title="Hàng đợi" aside={<button className="adm-text-button" onClick={() => navigateAdmin("admin-operations")}>Xem vận hành</button>}><QueueSummary status={status} /></Panel>
      <Panel title="Gói đang kích hoạt" aside={<button className="adm-text-button" onClick={() => navigateAdmin("admin-packs")}>Quản lý gói</button>}>{packs.error ? <ErrorState error={packs.error} retry={() => void packs.refresh()} /> : packs.loading && !packs.data ? <LoadingState /> : active.length ? <ul className="adm-active-packs">{active.map(p => <li key={p.id}><span className="adm-pack-code">{p.packId.toUpperCase()}</span><div><strong>{p.packId === "g01" ? "Sự cố cơ sở vật chất" : "An toàn hạn chế"}</strong><small>Phiên bản {p.version}</small></div><StatusBadge tone="good">Đang dùng</StatusBadge></li>)}</ul> : <EmptyState>Chưa có gói đang kích hoạt.</EmptyState>}</Panel></div>
    <Panel title="Cấu hình người nhận email" aside={<button className="adm-text-button" onClick={() => navigateAdmin("admin-email")}>Quản lý người nhận</button>}>{contacts.error ? <ErrorState error={contacts.error} retry={() => void contacts.refresh()} /> : contacts.loading && !contacts.data ? <LoadingState /> : <div className="adm-email-summary"><div className="adm-email-summary-text"><StatusBadge tone={status.smtpEnabled ? "good" : "neutral"}>{status.smtpEnabled ? "Gửi email đã bật" : "Gửi email đang tắt"}</StatusBadge><p>Người nhận đã có địa chỉ và đồng ý nhận thư.</p></div><div><strong>{configured.filter(c => c.roles.includes("reporter")).length}</strong><span>Người báo</span></div><div><strong>{configured.filter(c => c.roles.includes("technician")).length}</strong><span>Kỹ thuật viên</span></div></div>}</Panel>
  </>;
}
