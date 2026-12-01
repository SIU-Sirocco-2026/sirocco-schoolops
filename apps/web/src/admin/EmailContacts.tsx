// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { IconSearch, IconX } from "@tabler/icons-react";
import type { WorkspaceRequest } from "../FacilityFacts.js";
import { ApiError, isVerifiedAccessDenial } from "../http.js";
import { useUnsavedChanges } from "../unsaved.js";
import { dateTime, useAdminResource, type Contact } from "./data.js";
import { EmptyState, ErrorState, LoadingState, Panel, RoleBadges, StatusBadge } from "./components.js";

export function EmailContacts({ request, revision, actor }: { request: WorkspaceRequest; revision: number; actor: string }) {
  const resource = useAdminResource<{ items: Contact[] }>(request, "/api/operations/email-contacts", revision);
  const [selected, setSelected] = useState<Contact | null>(null);
  const [email, setEmail] = useState("");
  const [optedIn, setOptedIn] = useState(false);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [receipt, setReceipt] = useState("");
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const dirty = !!selected && (selected.email !== email || selected.optedIn !== optedIn);
  const clearDirty = useUnsavedChanges(dirty, { view: "admin-email", caseId: null });
  const previousRevision = useRef(revision);
  useEffect(() => { if (previousRevision.current !== revision) { clearDirty(); setSelected(null); setError(""); setConflict(false); previousRevision.current = revision; } }, [revision]);
  useEffect(() => {
    if (selected && !dialog.current?.open) dialog.current?.showModal();
    if (!selected && dialog.current?.open) { dialog.current.close(); returnFocus.current?.focus(); }
  }, [selected]);
  function choose(contact: Contact) {
    if (dirty && !window.confirm("Bỏ thay đổi người nhận chưa lưu?")) return;
    returnFocus.current = document.activeElement as HTMLElement;
    setSelected(contact); setEmail(contact.email); setOptedIn(contact.optedIn); setError(""); setConflict(false);
  }
  function close() {
    if (busy || (dirty && !window.confirm("Bỏ thay đổi người nhận chưa lưu?"))) return;
    clearDirty(); setSelected(null); setError(""); setConflict(false);
  }
  async function reloadContact() {
    if (dirty && !window.confirm("Bỏ thay đổi chưa lưu và tải địa chỉ hiện hành?")) return;
    setBusy(true);
    try {
      const data = await request<{ items: Contact[] }>("/api/operations/email-contacts");
      resource.setData(data);
      const contact = data.items.find(c => c.id === selected?.id);
      clearDirty(); setSelected(contact || null); setEmail(contact?.email || ""); setOptedIn(contact?.optedIn || false); setError(""); setConflict(false);
    } catch (e) { if (isVerifiedAccessDenial(e)) { clearDirty(); setSelected(null); resource.setData(null); } setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!selected || busy || conflict) return;
    setBusy(true); setError("");
    try {
      const result = await request<{ revision: number }>(`/api/operations/email-contacts/${encodeURIComponent(selected.id)}`, { method: "PUT", body: JSON.stringify({ email, optedIn, revision: selected.revision }) });
      const updated = { ...selected, email, optedIn, revision: result.revision };
      clearDirty(); setSelected(updated); resource.setData(data => data && ({ items: data.items.map(c => c.id === updated.id ? updated : c) }));
      setReceiptId(selected.id);
      setReceipt(`${actor} đã lưu người nhận ${selected.name} lúc ${dateTime(new Date().toISOString())} · phiên bản ${result.revision}. Thay đổi được ghi nhận trong nhật ký hệ thống.`);
    } catch (e) {
      if (isVerifiedAccessDenial(e)) { clearDirty(); setSelected(null); resource.setData(null); }
      if (e instanceof ApiError && e.status === 409) setConflict(true);
      setError((e as Error).message);
    } finally { setBusy(false); }
  }
  const contacts = resource.data?.items.filter(c => (role === "all" || c.roles.includes(role)) && c.name.toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi"))) || [];
  function contactGroup(groupRole: string, title: string) {
    const items = contacts.filter(c => c.roles.includes(groupRole));
    if (role !== "all" && role !== groupRole) return null;
    return <Panel title={title} aside={<StatusBadge>{items.length} người</StatusBadge>}>{items.length ? <div className="adm-table-wrap"><table className="adm-table adm-contacts"><thead><tr><th>Người nhận</th><th>Vai trò</th><th>Email</th><th>Đồng ý nhận</th><th><span className="adm-sr-only">Thao tác</span></th></tr></thead><tbody>{items.map(c => <tr key={c.id}><td data-label="Người nhận"><strong>{c.name}</strong></td><td data-label="Vai trò"><RoleBadges roles={c.roles} /></td><td data-label="Email">{c.email ? `${c.email.slice(0, 1)}••••@••••` : "Chưa cấu hình"}</td><td data-label="Đồng ý nhận"><StatusBadge tone={c.optedIn ? "good" : "neutral"}>{c.optedIn ? "Đã đồng ý" : "Chưa đồng ý"}</StatusBadge></td><td><button className="adm-text-button" aria-label={`Chỉnh sửa ${c.name}`} onClick={() => choose(c)}>Chỉnh sửa</button></td></tr>)}</tbody></table></div> : <EmptyState>Không có người nhận phù hợp.</EmptyState>}</Panel>;
  }
  return <><p className="adm-intro">Quản lý địa chỉ đã xác nhận và lựa chọn nhận thư của người báo, kỹ thuật viên.</p>
    <div className="adm-toolbar"><label className="adm-search"><IconSearch size={19} aria-hidden="true" /><input type="search" aria-label="Tìm người nhận" placeholder="Tìm theo tên người nhận…" value={query} onChange={e => setQuery(e.target.value)} /></label><label className="adm-filter">Vai trò<select value={role} onChange={e => setRole(e.target.value)}><option value="all">Tất cả vai trò</option><option value="reporter">Người báo</option><option value="technician">Kỹ thuật viên</option></select></label></div>
    {receipt && <p className="adm-success" role="status">{receipt}</p>}
    {resource.error ? <ErrorState error={resource.error} retry={() => void resource.refresh()} /> : resource.loading && !resource.data ? <LoadingState /> : <>{contactGroup("reporter", "Người báo")}{contactGroup("technician", "Kỹ thuật viên")}</>}
    {error && !selected && <ErrorState error={error} />}
    <dialog ref={dialog} className="adm-drawer" aria-labelledby="contact-title" onCancel={e => { e.preventDefault(); close(); }}>
      {selected && <><div className="adm-drawer-heading"><div><p className="adm-eyebrow">NGƯỜI NHẬN EMAIL</p><h2 id="contact-title">{selected.name}</h2><RoleBadges roles={selected.roles} /></div><button type="button" className="adm-icon-button" aria-label="Đóng người nhận" disabled={busy} onClick={close}><IconX size={22} /></button></div>
        <form onSubmit={save}><fieldset disabled={busy}><label>Email đã xác nhận<input type="email" autoFocus required maxLength={254} autoComplete="off" value={email} onChange={e => setEmail(e.target.value)} /></label><p className="adm-muted">Chỉ sử dụng địa chỉ đã được người nhận xác nhận.</p><label className="adm-checkbox"><input type="checkbox" checked={optedIn} onChange={e => setOptedIn(e.target.checked)} /><span>Người nhận đã đồng ý nhận email</span></label><div className="adm-note">Quyền tác nghiệp và lựa chọn nhận thư được kiểm tra lại trước mỗi lần gửi.</div></fieldset>
          {dirty && <p className="adm-dirty" role="status">Có thay đổi chưa lưu.</p>}
          {error && <div className="adm-error" role="alert"><div><strong>{conflict ? "Dữ liệu đã thay đổi ở phiên khác" : "Chưa lưu được người nhận"}</strong><p>{error}</p></div></div>}
          <div className="adm-drawer-actions"><button type="submit" className="adm-button adm-primary" disabled={busy || !dirty || conflict}>{busy ? "Đang lưu…" : "Lưu người nhận"}</button><button type="button" className="adm-button adm-secondary" disabled={busy} onClick={() => void reloadContact()}>Tải lại địa chỉ</button></div>
          {receipt && receiptId === selected.id && <p role="status" className="adm-success">{receipt}</p>}
        </form></>}
    </dialog>
  </>;
}
