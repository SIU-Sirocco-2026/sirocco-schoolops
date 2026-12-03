// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import { IconMail, IconX } from "@tabler/icons-react";
import type { WorkspaceRequest } from "./FacilityFacts.js";
import { isVerifiedAccessDenial } from "./http.js";
import "./email-preferences.css";

type Preferences = { email: string; optedIn: boolean; revision: number; emailSupported: boolean };
export function EmailPreferences({ request }: { request: WorkspaceRequest }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<Preferences | null>(null);
  const [email, setEmail] = useState("");
  const [optedIn, setOptedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const dirty = !!saved && (email.trim() !== saved.email || optedIn !== saved.optedIn);
  function close() {
    if (busy || (dirty && !window.confirm("Email chưa được lưu. Đóng và bỏ thay đổi?"))) return;
    dialog.current?.close(); setOpen(false); setSaved(null); setEmail(""); setOptedIn(false); setError(""); setMessage("");
  }
  function failure(e: unknown) {
    setError((e as Error).message);
    if (isVerifiedAccessDenial(e)) { setSaved(null); setEmail(""); setOptedIn(false); setDenied(true); }
  }
  async function load() {
    if (dirty && !window.confirm("Tải lại sẽ bỏ email đang chỉnh. Tiếp tục?")) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const data = await request<Preferences>("/api/me/email-preferences");
      setSaved(data); setEmail(data.email); setOptedIn(data.optedIn); setStale(false); setDenied(false);
    } catch (e) { failure(e); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    if (!open) return;
    dialog.current?.showModal();
    void load();
  }, [open]);
  useEffect(() => {
    if (!open || !dirty) return;
    const guard = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [open, dirty]);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!saved || busy || stale || denied) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await request<{ revision: number }>("/api/me/email-preferences", { method: "PUT", body: JSON.stringify({ email: email.trim(), optedIn, revision: saved.revision }) });
      setSaved({ ...saved, email: email.trim(), optedIn, revision: result.revision });
      setMessage("Đã lưu email và lựa chọn nhận thông báo của bạn.");
    } catch (e) {
      if ((e as { status?: number }).status === 409) setStale(true);
      failure(e);
    } finally { setBusy(false); }
  }
  return <>
    <button type="button" className="email-preferences-trigger" onClick={() => setOpen(true)}><IconMail size={16} stroke={1.75} aria-hidden="true" />Email của tôi</button>
    <dialog ref={dialog} className="email-preferences-dialog" aria-labelledby="email-preferences-title" onCancel={event => { event.preventDefault(); close(); }}>
      <form onSubmit={save}>
        <div className="email-preferences-head">
          <h2 id="email-preferences-title">Email nhận thông báo</h2>
          <button type="button" className="email-preferences-close" aria-label="Đóng hộp thoại email" onClick={close} disabled={busy}><IconX size={18} aria-hidden="true" /></button>
        </div>
        <p className="email-preferences-lead">Đặt địa chỉ nhận thư cho tài khoản đang đăng nhập. Thay đổi này không đổi email đăng nhập.</p>
        {saved && !denied && <>
          {!saved.emailSupported && <p className="email-preferences-note">Vai trò hiện tại chưa có sự kiện gửi email. Bạn vẫn có thể lưu địa chỉ; thư chỉ gửi khi có sự kiện và quyền phù hợp.</p>}
          <label className="email-preferences-label" htmlFor="personal-notification-email">Email của bạn</label>
          <input id="personal-notification-email" type="email" autoComplete="email" maxLength={254} required value={email} disabled={busy || stale} onChange={event => { setEmail(event.target.value); setMessage(""); }} />
          <label className="email-preferences-consent"><input type="checkbox" checked={optedIn} disabled={busy || stale} onChange={event => { setOptedIn(event.target.checked); setMessage(""); }} /><span>Tôi đồng ý nhận thông báo SchoolOps tại địa chỉ này.</span></label>
          <p className="email-preferences-hint">Bỏ chọn để ngừng nhận email. Việc lưu địa chỉ không tự gửi thư xác minh.</p>
        </>}
        {error && <p className="email-preferences-alert" role="alert">{error}</p>}
        {message && <p className="email-preferences-status" role="status">{message}</p>}
        {busy && <p className="email-preferences-hint" role="status">Đang xử lý…</p>}
        <div className="email-preferences-actions">
          <button type="button" onClick={close} disabled={busy}>Đóng</button>
          <button type="button" onClick={() => void load()} disabled={busy || denied}>Tải lại</button>
          <button type="submit" disabled={!saved || busy || stale || denied || !dirty}>Lưu email</button>
        </div>
      </form>
    </dialog>
  </>;
}
