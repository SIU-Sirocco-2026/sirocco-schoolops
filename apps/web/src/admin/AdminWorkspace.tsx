// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from "react";
import { IconLayoutDashboard, IconActivity, IconMail, IconPackage, IconBuildingCommunity, IconMenu2, IconLogout, IconShieldLock, IconLayoutSidebar, IconX } from "@tabler/icons-react";
import { Campus, type Institution } from "../Campus.js";
import { EmailPreferences } from "../EmailPreferences.js";
import { RoleAvatar } from "../VisualIdentity.js";
import type { WorkspaceRequest } from "../FacilityFacts.js";
import { isVerifiedAccessDenial } from "../http.js";
import { confirmCaseRefresh } from "../unsaved.js";
import { AdminOverview } from "./AdminOverview.js";
import { OperationsDashboard } from "./OperationsDashboard.js";
import { EmailContacts } from "./EmailContacts.js";
import { PackAdministration } from "./PackAdministration.js";
import { AccountAdministration } from "./AccountAdministration.js";
import { IconUsers } from "@tabler/icons-react";
import { ErrorState, LoadingState, RefreshButton, StatusBadge } from "./components.js";
import { useAdminResource, type OperationsStatus } from "./data.js";
import { navigateAdmin, useAdminView } from "./navigation.js";

export type AdminUser = { id: string; username: string; name: string; roles: string[] };
const navigation = [
  { view: "admin-overview", title: "Tổng quan", hint: "Bức tranh vận hành", Icon: IconLayoutDashboard },
  { view: "admin-operations", title: "Vận hành", hint: "Dịch vụ & hàng đợi", Icon: IconActivity },
  { view: "admin-email", title: "Người nhận email", hint: "Địa chỉ & lựa chọn nhận", Icon: IconMail },
  { view: "admin-accounts", title: "Tài khoản & phân quyền", hint: "Danh tính & vai trò", Icon: IconUsers },
  { view: "admin-packs", title: "Gói nghiệp vụ", hint: "Phiên bản & cấu hình", Icon: IconPackage },
  { view: "admin-catalog", title: "Cơ sở & danh mục", hint: "Campus, tầng & phòng", Icon: IconBuildingCommunity },
] as const;

export function AdminWorkspace(props: { request: WorkspaceRequest; user: AdminUser; institution: Institution | null; enabledPacks: readonly string[]; logout: () => void }) {
  // No admin API is mounted for non-admin accounts, including direct URL access.
  if (!props.user.roles.includes("admin")) return <div className="admin-app adm-auth-screen"><div className="adm-auth-card"><IconShieldLock size={38} /><h1>Cần quyền quản trị</h1><p>Tài khoản này chưa được cấp quyền quản trị SchoolOps.</p><a className="adm-button adm-primary" href="/">Về không gian làm việc</a></div></div>;
  return <AuthorizedAdmin {...props} />;
}
function AuthorizedAdmin({ request, user, institution, enabledPacks, logout }: Parameters<typeof AdminWorkspace>[0]) {
  const view = useAdminView();
  const [revision, setRevision] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [denied, setDenied] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const guardedRequest: WorkspaceRequest = useCallback(async <T,>(path: string, init?: RequestInit) => {
    try { return await request<T>(path, init); }
    catch (e) { if (isVerifiedAccessDenial(e)) setDenied((e as Error).message); throw e; }
  }, [request]);
  if (denied) return <div className="admin-app adm-auth-screen"><div className="adm-auth-card"><IconShieldLock size={38} /><h1>Quyền truy cập đã thay đổi</h1><p role="alert">{denied}</p><p>Dữ liệu quản trị đã được đóng. Đăng nhập lại để kiểm tra quyền hiện tại.</p><button className="adm-button adm-primary" onClick={logout}>Đăng xuất</button><a href="/">Về không gian làm việc</a></div></div>;
  return <AdminShell request={guardedRequest} user={user} institution={institution} enabledPacks={enabledPacks} logout={logout} view={view} revision={revision} refresh={() => { if (confirmCaseRefresh(view === "admin-catalog" ? "campus" : view, null)) setRevision(n => n + 1); }} mobileOpen={mobileOpen} setMobileOpen={setMobileOpen} heading={heading} mobileToggle={mobileToggle} />;
}
function AdminShell({ request, user, institution, enabledPacks, logout, view, revision, refresh, mobileOpen, setMobileOpen, heading, mobileToggle }: Parameters<typeof AdminWorkspace>[0] & { view: ReturnType<typeof useAdminView>; revision: number; refresh: () => void; mobileOpen: boolean; setMobileOpen: (open: boolean) => void; heading: React.RefObject<HTMLHeadingElement | null>; mobileToggle: React.RefObject<HTMLButtonElement | null> }) {
  const status = useAdminResource<OperationsStatus>(request, "/api/operations/status", revision, true);
  const selected = navigation.find(n => n.view === view)!;
  const brand = institution?.branding;
  useEffect(() => { setMobileOpen(false); heading.current?.focus({ preventScroll: true }); }, [view]);
  useEffect(() => { if (new URLSearchParams(window.location.search).get("view") !== view || new URLSearchParams(window.location.search).size !== 1 || window.location.hash) navigateAdmin(view, true); }, [view]);
  const health = status.error ? "Không phản hồi" : !status.data ? "Đang kiểm tra" : status.data.alerts.length ? "Cần chú ý" : "Ổn định";
  const subtitles = { "admin-overview": "Nắm bắt tình trạng hệ thống và những việc cần chú ý.", "admin-operations": "Theo dõi dịch vụ và tiến độ xử lý của các hàng đợi.", "admin-email": "Đúng người nhận. Đúng lựa chọn nhận thư.", "admin-packs": "Quản lý phiên bản và cấu hình các gói nghiệp vụ.", "admin-catalog": "Không gian, phòng và thiết bị trong cùng một danh mục.", "admin-accounts": "Cấp tài khoản qua Core. Phân quyền theo công việc." };
  return <div className="admin-app"><a className="adm-skip" href="#admin-content">Đến nội dung chính</a>
    <aside className="adm-sidebar"><a className="adm-brand" href="/admin.html" onClick={e => { e.preventDefault(); navigateAdmin("admin-overview"); }}>{brand?.markUrl ? <img src={brand.markUrl} alt="" /> : <IconBuildingCommunity size={38} />}<span><strong>{institution?.shortName || "SchoolOps"}</strong><small>School Operations</small></span></a>
      <div className="adm-sidebar-caption">KHÔNG GIAN QUẢN TRỊ</div><nav aria-label="Quản trị" className={mobileOpen ? "adm-nav adm-nav-open" : "adm-nav"} id="admin-navigation">{navigation.map(n => <a href={`?view=${n.view}`} key={n.view} aria-current={view === n.view ? "page" : undefined} onClick={e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); navigateAdmin(n.view); }}><n.Icon size={21} stroke={1.65} aria-hidden="true" /><span><strong>{n.title}</strong><small>{n.hint}</small></span></a>)}</nav>
      <button className="adm-mobile-toggle" ref={mobileToggle} aria-controls="admin-navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}>{mobileOpen ? <IconX size={20} /> : <IconMenu2 size={20} />}Không gian làm việc</button>
      <div className="adm-sidebar-bottom"><a className="adm-legacy" href="/?view=foundation"><IconLayoutSidebar size={18} />Không gian tác nghiệp</a><div className="adm-account"><RoleAvatar name={user.name} roles={user.roles} compact /><div><strong>{user.name}</strong><small>Quản trị kỹ thuật</small></div><button className="adm-logout" aria-label="Đăng xuất" title="Đăng xuất" onClick={logout}><IconLogout size={19} /></button></div></div>
    </aside>
    <div className="adm-workspace"><header className="adm-topbar"><span className="adm-breadcrumb">Quản trị <span>/</span> <strong>{selected.title}</strong></span><div className="adm-topbar-actions"><EmailPreferences key={user.id} request={request} /><StatusBadge tone={status.error ? "bad" : status.data?.alerts.length ? "warn" : status.data ? "good" : "neutral"}>{health}</StatusBadge><RefreshButton onClick={refresh} busy={status.loading} /><RoleAvatar name={user.name} roles={user.roles} compact /></div></header>
      <main id="admin-content" className="adm-content"><div className="adm-page-heading"><div><p className="adm-eyebrow">QUẢN TRỊ SCHOOLOPS</p><h1 ref={heading} tabIndex={-1}>{selected.title}</h1><p>{subtitles[view]}</p></div><span className="adm-institution-tag"><IconBuildingCommunity size={17} />{institution?.shortName || "SchoolOps"}</span></div>
        {view === "admin-overview" || view === "admin-operations" ? status.error ? <ErrorState error={status.error} retry={() => void status.refresh()} /> : status.data ? view === "admin-overview" ? <AdminOverview status={status.data} request={request} revision={revision} /> : <OperationsDashboard status={status.data} /> : <LoadingState /> : null}
        {view === "admin-email" && <EmailContacts request={request} revision={revision} actor={user.name} />}
        {view === "admin-accounts" && <AccountAdministration request={request} revision={revision} actorId={user.id} />}
        {view === "admin-packs" && <PackAdministration request={request} revision={revision} facilityEnabled={enabledPacks.includes("g01")} actor={user.name} />}
        {view === "admin-catalog" && <><div className="adm-note"><strong>Danh mục cơ sở</strong><p>Quản lý danh sách phòng, thiết bị và thông tin cơ sở. Thay đổi danh mục qua cấu hình tiếp nhận có bước xem trước và ghi nhật ký.</p></div><div className="adm-campus"><Campus key={revision} request={request} institution={institution} /></div></>}
        <footer className="adm-footer"><span>{institution?.shortName || "SchoolOps"} · Quản trị vận hành</span><span><IconShieldLock size={14} /> Truy cập theo vai trò được cấp</span></footer>
      </main>
    </div>
  </div>;
}
