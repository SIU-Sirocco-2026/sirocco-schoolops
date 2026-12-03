// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { IconPlus, IconSearch, IconShieldCheck, IconX } from "@tabler/icons-react";
import type { WorkspaceRequest } from "../FacilityFacts.js";
import { isCoreAccountAccessDenial } from "../http.js";
import { useUnsavedChanges } from "../unsaved.js";
import { dateTime, useAdminResource } from "./data.js";
import { EmptyState, ErrorState, LoadingState, Panel, StatusBadge } from "./components.js";

const roles = [
  { id: "reporter", name: "Người báo", description: "Báo và theo dõi sự cố G01 của mình." },
  { id: "coordinator", name: "Điều phối", description: "Tiếp nhận và giao việc G01 theo tổ được cấp." },
  { id: "technician", name: "Kỹ thuật viên", description: "Xử lý công việc được giao hoặc thuộc tổ." },
  { id: "approver", name: "Nghiệm thu", description: "Nghiệm thu hồ sơ được giao, giữ nguyên kiểm tra độc lập." },
  { id: "safety_reporter", name: "Người báo an toàn", description: "Báo G03; chỉ truy cập hồ sơ trong phạm vi được cấp." },
  { id: "safety_officer", name: "Cán bộ an toàn", description: "Xử lý G03 theo quyền trên từng hồ sơ." },
  { id: "admin", name: "Quản trị kỹ thuật", description: "Quản lý vận hành và cấu hình SchoolOps. Quản lý danh tính cần thêm quyền quản trị Core." },
] as const;
type Draft = { requestId: string; accountId?: string; revision?: number; username: string; displayName: string; email: string; roles: string[]; teamIds: string[]; enabled: boolean; reason: string };
type Account = { id: string; subjectId: string; issuer: string; username: string; displayName: string; email: string; roles: string[]; teamIds: string[]; enabled: boolean; revision: number; linked: boolean; syncState: string; pendingRequestId?: string; pendingInput?: Draft };
type Data = {
  items: Account[]; roles: string[]; teams: { id: string; name: string }[];
  existingMembers: { id: string; username: string; name: string; roles: string[]; enabled: boolean }[];
  pending: { requestId: string; input: Draft }[];
  events: { id: string; actor: string; reason: string; created_at: string; data: { username: string; roles: string[]; enabled: boolean } }[];
  connection: { provider: string; issuer: string; verified: boolean };
};
const emptyDraft = (): Draft => ({ requestId: crypto.randomUUID(), username: "", displayName: "", email: "", roles: ["reporter"], teamIds: [], enabled: true, reason: "" });
const labels = (items: string[]) => items.map(id => roles.find(r => r.id === id)?.name || id).join(", ");
export function AccountAdministration({ request, revision, actorId }: { request: WorkspaceRequest; revision: number; actorId: string }) {
  const resource = useAdminResource<Data>(request, "/api/admin/accounts", revision);
  const [draft, setDraft] = useState<Draft | null>(null), [original, setOriginal] = useState("");
  const [password, setPassword] = useState(""), [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [attempted, setAttempted] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null), returnFocus = useRef<HTMLElement | null>(null);
  const dirty = !!draft && (JSON.stringify(draft) !== original || !!password);
  const clearDirty = useUnsavedChanges(dirty, { view: "admin-accounts", caseId: null });
  useEffect(() => {
    if (draft && !dialog.current?.open) dialog.current?.showModal();
    if (!draft && dialog.current?.open) { dialog.current.close(); returnFocus.current?.focus(); }
  }, [draft]);
  function open(value: Draft, pending = false) {
    returnFocus.current = document.activeElement as HTMLElement;
    setDraft(value); setOriginal(JSON.stringify(value)); setPassword(""); setError(""); setNotice(""); setAttempted(pending);
  }
  function close() {
    if (busy || (!resource.error && dirty && !window.confirm("Bỏ thông tin tài khoản chưa lưu?"))) return;
    clearDirty(); setDraft(null); setPassword(""); setError(""); setAttempted(false);
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!draft || busy) return;
    if (!window.confirm(`${attempted ? "Đồng bộ lại" : draft.accountId ? "Cập nhật quyền cho" : "Tạo tài khoản"} ${draft.username}?\nVai trò: ${labels(draft.roles)}\n${draft.enabled ? "Cho phép đăng nhập" : "Khóa tài khoản"}`)) return;
    setBusy(true); setError("");
    try {
      await request(attempted ? "/api/admin/accounts/retry" : "/api/admin/accounts", { method: "POST", body: JSON.stringify(attempted ? { requestId: draft.requestId, ...(password ? { password } : {}) } : { ...draft, ...(!draft.accountId ? { password } : {}) }) });
      clearDirty(); setPassword(""); setDraft(null); setNotice(`Đã ${draft.accountId ? "cập nhật" : "tạo"} tài khoản ${draft.username}. Danh tính Core và quyền SchoolOps đã đồng bộ.`); await resource.refresh();
    } catch (e) {
      const message = (e as Error).message;
      setError(message);
      if (isCoreAccountAccessDenial(e)) {
        // Khi mất quyền hoặc thiếu cấu hình Core, xóa ngay danh sách cũ và không gắn trạng thái chờ đồng bộ.
        resource.fail(message);
        setAttempted(false);
        return;
      }
      // Read back durable intents. Never blindly replay a new account request.
      try {
        const current = await request<Data>("/api/admin/accounts"); resource.setData(current);
        const pending = current.pending.some(p => p.requestId === draft.requestId) || current.items.some(a => a.pendingRequestId === draft.requestId);
        setAttempted(pending);
        if (!pending) setDraft(value => value && ({ ...value, requestId: crypto.randomUUID() }));
      } catch (reloadError) {
        if (isCoreAccountAccessDenial(reloadError)) {
          resource.fail((reloadError as Error).message);
          setAttempted(false);
        } else {
          /* Preserve the form and its request ID if Core cannot be reached. */
          setAttempted(true);
        }
      }
    } finally { setBusy(false); }
  }
  const needsTeam = !!draft?.roles.some(r => ["coordinator", "technician"].includes(r));
  const items = resource.data?.items.filter(a => (a.username + " " + a.displayName).toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi"))) || [];
  return <>
    {resource.error ? <ErrorState error={resource.error} retry={() => void resource.refresh()} /> : resource.loading && !resource.data ? <LoadingState /> : resource.data && <>
      <div className="adm-account-connection"><IconShieldCheck size={20} stroke={1.75} aria-hidden="true" /><div><strong>Đã xác thực kết nối Sirocco Core</strong><p>Danh tính và membership dùng cùng issuer. Tài khoản chỉ mở khi hoàn tất đồng bộ.</p><small>{resource.data.connection.issuer}</small></div><StatusBadge tone="good" dot>Đã liên kết</StatusBadge></div>
      <div className="adm-toolbar"><label className="adm-search"><IconSearch size={18} stroke={1.75} aria-hidden="true" /><input type="search" aria-label="Tìm tài khoản" placeholder="Tên hoặc tên đăng nhập…" value={query} onChange={e => setQuery(e.target.value)} /></label><button className="adm-button adm-primary" onClick={() => open(emptyDraft())}><IconPlus size={17} stroke={1.9} />Tạo tài khoản</button></div>
      {notice && <p className="adm-success" role="status">{notice}</p>}
      {!!resource.data.pending.length && <Panel title="Yêu cầu chưa hoàn tất">{resource.data.pending.map(p => <div className="adm-pending-account" key={p.requestId}><div><strong>{p.input.displayName}</strong><p>{p.input.username} · Đang chờ đồng bộ Core</p></div><button className="adm-button adm-secondary" onClick={() => open(p.input, true)}>Đồng bộ lại {p.input.username}</button></div>)}</Panel>}
      <Panel title="Tài khoản quản lý qua Core" aside={<StatusBadge>{items.length} tài khoản</StatusBadge>}>{items.length ? <div className="adm-table-wrap"><table className="adm-table"><thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Trạng thái</th><th>Liên kết Core</th><th><span className="adm-sr-only">Thao tác</span></th></tr></thead><tbody>{items.map(a => <tr key={a.id}><td data-label="Tài khoản"><div><strong>{a.displayName}</strong><small className="adm-account-username">{a.username}</small></div></td><td data-label="Vai trò">{labels(a.roles)}</td><td data-label="Trạng thái"><StatusBadge tone={a.syncState !== "ready" ? "warn" : a.enabled ? "good" : "neutral"} dot>{a.syncState !== "ready" ? "Đang đồng bộ · giữ khóa" : a.enabled ? "Hoạt động" : "Đã khóa"}</StatusBadge></td><td data-label="Liên kết Core"><StatusBadge tone={a.linked ? "good" : "warn"}>{a.linked ? "Đã xác minh" : "Chờ liên kết"}</StatusBadge></td><td>{a.pendingInput ? <button className="adm-text-button" onClick={() => open(a.pendingInput!, true)}>Đồng bộ lại</button> : <button className="adm-text-button" disabled={a.subjectId === actorId || a.syncState !== "ready"} onClick={() => open({ requestId: crypto.randomUUID(), accountId: a.id, revision: a.revision, username: a.username, displayName: a.displayName, email: a.email, roles: a.roles, teamIds: a.teamIds, enabled: a.enabled, reason: "" })}>Phân quyền {a.username}</button>}</td></tr>)}</tbody></table></div> : <EmptyState>Chưa có tài khoản phù hợp. Tạo tài khoản để liên kết danh tính qua Core.</EmptyState>}</Panel>
      <Panel title="Lịch sử cấp tài khoản và phân quyền">{resource.data.events.length ? <ol className="adm-timeline">{resource.data.events.map(e => <li key={e.id}><span className="adm-timeline-dot" /><div><strong>{e.data.username} · {e.data.enabled ? "Cho phép đăng nhập" : "Đã khóa"}</strong><p>{labels(e.data.roles)}</p><p>{e.actor} · {e.reason}</p></div><time dateTime={e.created_at}>{dateTime(e.created_at)}</time></li>)}</ol> : <EmptyState>Chưa có thay đổi được ghi nhận.</EmptyState>}</Panel>
      <details className="adm-technical"><summary>Tài khoản có sẵn ({resource.data.existingMembers.length})</summary><p>Các membership trước khi có luồng này được giữ nguyên. Quản lý danh tính của các tài khoản đó tại Core/Keycloak; không tự ghép tài khoản chỉ theo tên đăng nhập.</p><ul>{resource.data.existingMembers.map(m => <li key={m.id}>{m.name} · {m.username} · {labels(m.roles)} · {m.enabled ? "Đang hoạt động" : "Đã khóa"}</li>)}</ul></details>
    </>}
    <dialog ref={dialog} className="adm-account-dialog" aria-labelledby="account-editor-title" onCancel={e => { e.preventDefault(); close(); }}>{draft && <><div className="adm-drawer-heading"><div><h2 id="account-editor-title">{attempted ? "Tiếp tục đồng bộ tài khoản" : draft.accountId ? "Phân quyền tài khoản" : "Tạo tài khoản mới"}</h2></div><button className="adm-icon-button" aria-label="Đóng tài khoản" disabled={busy} onClick={close}><IconX size={20} /></button></div>
      <form onSubmit={save}><fieldset disabled={busy}><div className="adm-account-fields"><label>Tên đăng nhập<input autoFocus required minLength={3} maxLength={64} pattern="[a-z0-9][a-z0-9._-]{2,63}" autoComplete="off" readOnly={!!draft.accountId || attempted} value={draft.username} onChange={e => setDraft({ ...draft, username: e.target.value.toLowerCase() })} /></label><label>Họ tên<input required minLength={2} maxLength={160} readOnly={!!draft.accountId || attempted} value={draft.displayName} onChange={e => setDraft({ ...draft, displayName: e.target.value })} /></label><label>Email<input type="email" required maxLength={254} readOnly={!!draft.accountId || attempted} value={draft.email} onChange={e => setDraft({ ...draft, email: e.target.value })} /></label>{!draft.accountId && <label>Mật khẩu ban đầu<input type="password" required={!attempted} minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /><small>Tối thiểu 12 ký tự. Bắt buộc đổi khi đăng nhập lần đầu.</small></label>}</div>
        <fieldset className="adm-role-picker" disabled={attempted}><legend>Vai trò tác nghiệp</legend><div>{roles.filter(r => resource.data?.roles.includes(r.id)).map(r => <label key={r.id}><input type="checkbox" checked={draft.roles.includes(r.id)} onChange={e => { const next = e.target.checked ? [...draft.roles, r.id] : draft.roles.filter(v => v !== r.id); setDraft({ ...draft, roles: next, teamIds: next.some(v => ["coordinator", "technician"].includes(v)) ? draft.teamIds : [] }); }} /><span><strong>{r.name}</strong><small>{r.description}</small></span></label>)}</div></fieldset>
        {needsTeam && <fieldset className="adm-team-picker" disabled={attempted}><legend>Tổ phụ trách</legend><p>Điều phối viên và kỹ thuật viên cần ít nhất một tổ.</p>{resource.data?.teams.map(t => <label key={t.id}><input type="checkbox" checked={draft.teamIds.includes(t.id)} onChange={e => setDraft({ ...draft, teamIds: e.target.checked ? [...draft.teamIds, t.id] : draft.teamIds.filter(id => id !== t.id) })} />{t.name}</label>)}</fieldset>}
        <label className="adm-checkbox"><input type="checkbox" disabled={attempted} checked={draft.enabled} onChange={e => setDraft({ ...draft, enabled: e.target.checked })} /><span>Cho phép tài khoản đăng nhập sau khi đồng bộ</span></label><label className="adm-account-reason">Lý do cấp / thay đổi quyền<textarea required minLength={5} maxLength={500} readOnly={attempted} rows={2} value={draft.reason} onChange={e => setDraft({ ...draft, reason: e.target.value })} /></label>
        <div className="adm-note">Vai trò không thay thế quyền trên từng hồ sơ. G03 vẫn cần phạm vi truy cập; nghiệm thu vẫn kiểm tra độc lập. Tạo tài khoản không tự bật nhận email.</div>
      </fieldset>{error && <div className="adm-error" role="alert">{error}</div>}{attempted && <p className="adm-dirty">Yêu cầu đang chờ đồng bộ. Thông tin đã gửi được giữ nguyên để tránh tạo trùng. Nếu Core đã tạo danh tính, mật khẩu ban đầu không được đặt lại khi thử tiếp.</p>}
      <div className="adm-drawer-actions"><button className="adm-button adm-primary" type="submit" disabled={busy || !!resource.error || !draft.roles.length || (needsTeam && !draft.teamIds.length)}>{busy ? "Đang đồng bộ…" : attempted ? "Đồng bộ lại" : draft.accountId ? "Lưu phân quyền" : "Tạo và liên kết Core"}</button><button className="adm-button adm-secondary" type="button" disabled={busy} onClick={close}>Đóng</button></div></form>
    </>}</dialog>
  </>;
}
