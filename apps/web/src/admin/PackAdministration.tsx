// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import type { WorkspaceRequest } from "../FacilityFacts.js";
import { FacilitySettings } from "../FacilitySettings.js";
import { ModuleEmblem } from "../VisualIdentity.js";
import { dateTime, useAdminResource, type PackData, type PackRevision } from "./data.js";
import { EmptyState, ErrorState, LoadingState, Panel, StatusBadge } from "./components.js";

const eventNames: Record<string, string> = { installed: "Đã nạp", activated: "Đã kích hoạt", validated: "Kiểm tra đạt", validation_failed: "Kiểm tra chưa đạt", activation_failed: "Kích hoạt chưa thành công", install_failed: "Nạp chưa thành công" };
export function PackAdministration({ request, revision, facilityEnabled, actor }: { request: WorkspaceRequest; revision: number; facilityEnabled: boolean; actor: string }) {
  const resource = useAdminResource<PackData>(request, "/api/packs", revision);
  const [pending, setPending] = useState<PackRevision | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  useEffect(() => { if (pending) dialog.current?.showModal(); else if (dialog.current?.open) { dialog.current.close(); returnFocus.current?.focus(); } }, [pending]);
  const items = resource.data?.items.filter(p => ["g01", "g03"].includes(p.packId)) || [];
  const events = resource.data?.events.filter(p => ["g01", "g03"].includes(p.packId)) || [];
  async function activate() {
    if (!pending || busy) return;
    setBusy(true); setError("");
    try {
      await request(`/api/packs/${encodeURIComponent(pending.packId)}/${encodeURIComponent(pending.version)}/activate`, { method: "POST" });
      setNotice(`${actor} đã kích hoạt ${pending.packId.toUpperCase()} · ${pending.version} lúc ${dateTime(new Date().toISOString())}.`);
      setPending(null); await resource.refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  function packCard(p: PackRevision) {
    return <article className="adm-pack-card" key={p.id}><div className="adm-pack-card-top"><ModuleEmblem view={p.packId === "g01" ? "g01" : "safety"} small /><StatusBadge tone={p.active ? "good" : "neutral"}>{p.active ? "Đang kích hoạt" : "Đã nạp"}</StatusBadge></div><h3>{p.packId === "g01" ? "Sự cố cơ sở vật chất" : "An toàn hạn chế"}</h3><p><strong>{p.packId.toUpperCase()}</strong> · Phiên bản {p.version}</p><details className="adm-technical"><summary>Chi tiết kỹ thuật</summary><p>Checksum: <code>{p.checksum}</code></p><p>Định nghĩa: <code>{p.definitionId}</code></p></details>{!p.active && <button className="adm-button adm-secondary" onClick={() => { returnFocus.current = document.activeElement as HTMLElement; setError(""); setPending(p); }}>Kích hoạt {p.packId.toUpperCase()} {p.version}</button>}</article>;
  }
  return <><p className="adm-intro">Theo dõi phiên bản đang dùng, các bản đã nạp và lịch sử kiểm tra.</p>{notice && <p className="adm-success" role="status">{notice}</p>}
    {resource.error ? <ErrorState error={resource.error} retry={() => void resource.refresh()} /> : resource.loading && !resource.data ? <LoadingState /> : <>
      <Panel title="Phiên bản đang kích hoạt" aside={<StatusBadge>{items.filter(p => p.active).length} gói</StatusBadge>}>{items.some(p => p.active) ? <div className="adm-pack-grid">{items.filter(p => p.active).map(packCard)}</div> : <EmptyState>Chưa có phiên bản đang kích hoạt.</EmptyState>}</Panel>
    </>}
    {facilityEnabled && <Panel title="Cấu hình tiếp nhận G01" className="adm-intake"><FacilitySettings request={request} /></Panel>}
    {!resource.error && resource.data && <>
      <Panel title="Phiên bản đã nạp">{items.some(p => !p.active) ? <div className="adm-pack-grid">{items.filter(p => !p.active).map(packCard)}</div> : <EmptyState>Không có phiên bản khác đã nạp.</EmptyState>}</Panel>
      <Panel title="Lịch sử kiểm tra và kích hoạt">{events.length ? <ol className="adm-timeline">{events.map(e => <li key={e.id}><span className={`adm-timeline-dot ${e.action.includes("failed") ? "adm-failed" : ""}`} /><div><strong>{e.packId.toUpperCase()} · {e.version}</strong><p>{eventNames[e.action] || "Cập nhật gói"}</p>{e.errors.length > 0 && <details className="adm-technical"><summary>Chi tiết lỗi ({e.errors.length})</summary>{e.errors.map((s, i) => <p key={i}>{s}</p>)}</details>}</div><time dateTime={e.createdAt}>{dateTime(e.createdAt)}</time></li>)}</ol> : <EmptyState>Chưa có lịch sử kiểm tra.</EmptyState>}</Panel>
    </>}
    <dialog className="adm-confirm" ref={dialog} aria-labelledby="pack-confirm-title" onCancel={e => { e.preventDefault(); if (!busy) setPending(null); }}>{pending && <><h2 id="pack-confirm-title">Kích hoạt phiên bản này?</h2><p>Hồ sơ mới sẽ dùng {pending.packId.toUpperCase()} · {pending.version}. Hồ sơ hiện có tiếp tục dùng phiên bản đã gắn.</p>{error && <p className="adm-error" role="alert">{error}</p>}<div className="adm-drawer-actions"><button autoFocus className="adm-button adm-secondary" disabled={busy} onClick={() => setPending(null)}>Hủy</button><button className="adm-button adm-primary" disabled={busy} onClick={() => void activate()}>{busy ? "Đang kích hoạt…" : "Xác nhận kích hoạt"}</button></div></>}</dialog>
  </>;
}
