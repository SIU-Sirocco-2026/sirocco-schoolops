// SPDX-License-Identifier: Apache-2.0
import type { ReactNode } from "react";
import { IconAlertTriangle, IconCircleCheck, IconRefresh } from "@tabler/icons-react";
export function StatusBadge({ children, tone = "neutral" }: { children: ReactNode; tone?: "good" | "warn" | "bad" | "neutral" }) {
  return <span className={`adm-badge adm-${tone}`}>{children}</span>;
}
export function RefreshButton({ onClick, busy = false, label = "Làm mới dữ liệu" }: { onClick: () => void; busy?: boolean; label?: string }) {
  return <button className="adm-button adm-secondary" disabled={busy} onClick={onClick}><IconRefresh size={17} className={busy ? "adm-spin" : ""} aria-hidden="true" />{busy ? "Đang tải…" : label}</button>;
}
export function ErrorState({ error, retry }: { error: string; retry?: () => void }) {
  return <div className="adm-error" role="alert"><IconAlertTriangle size={21} aria-hidden="true" /><div><strong>Chưa thể tải dữ liệu</strong><p>{error}</p>{retry && <button className="adm-button adm-secondary" onClick={retry}>Thử lại</button>}</div></div>;
}
export function LoadingState() {
  return <div className="adm-loading" role="status"><span className="adm-skeleton" /><span className="adm-skeleton" /><span>Đang tải dữ liệu…</span></div>;
}
export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="adm-empty"><IconCircleCheck size={25} aria-hidden="true" /><p>{children}</p></div>;
}
export function Panel({ title, aside, children, className = "" }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`adm-panel ${className}`}><div className="adm-panel-heading"><h2>{title}</h2>{aside}</div>{children}</section>;
}
export function RoleBadges({ roles }: { roles: string[] }) {
  const labels: Record<string, string> = { reporter: "Người báo", technician: "Kỹ thuật viên", coordinator: "Điều phối", approver: "Nghiệm thu", admin: "Quản trị" };
  return <span className="adm-role-badges">{roles.filter(r => labels[r]).map(r => <StatusBadge key={r}>{labels[r]}</StatusBadge>)}</span>;
}
