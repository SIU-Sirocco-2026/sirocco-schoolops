// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from "react";
import { IconLayoutDashboard, IconActivity, IconMail, IconPackage, IconBuildingCommunity, IconMenu2, IconLogout, IconShieldLock, IconLayoutSidebar, IconX } from "@tabler/icons-react";
import { Campus, type Institution } from "../Campus.js";
import { EmailPreferences } from "../EmailPreferences.js";
import { RoleAvatar } from "../VisualIdentity.js";
import type { WorkspaceRequest } from "../FacilityFacts.js";
import { isAdminPortalAccessDenial } from "../http.js";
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
  { view: "admin-overview", title: "Tổng quan", Icon: IconLayoutDashboard },
  { view: "admin-operations", title: "Vận hành", Icon: IconActivity },
  { view: "admin-email", title: "Người nhận email", Icon: IconMail },
  { view: "admin-accounts", title: "Tài khoản & phân quyền", Icon: IconUsers },
  { view: "admin-packs", title: "Gói nghiệp vụ", Icon: IconPackage },
  { view: "admin-catalog", title: "Cơ sở & danh mục", Icon: IconBuildingCommunity },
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
    catch (e) { if (isAdminPortalAccessDenial(e)) setDenied((e as Error).message); throw e; }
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
  const healthTone = status.error ? "bad" : status.data?.alerts.length ? "warn" : status.data ? "good" : "neutral";
  const subtitles = {
    "admin-overview": "Theo dõi sức khỏe dịch vụ, hàng đợi xử lý và các gói nghiệp vụ đang hoạt động.",
    "admin-operations": "Giám sát hàng đợi quy trình, quét tệp và thông báo theo thời gian thực.",
    "admin-email": "Quản lý địa chỉ đã xác nhận và lựa chọn nhận thư của người báo, kỹ thuật viên.",
    "admin-packs": "Quản lý phiên bản đang kích hoạt, cấu hình tiếp nhận G01 và lịch sử kiểm tra gói.",
    "admin-catalog": "Quản lý danh mục cơ sở, tầng, phòng và thiết bị trong cùng một không gian.",
    "admin-accounts": "Tạo tài khoản đăng nhập tại Sirocco Core và phân quyền tác nghiệp trong SchoolOps.",
  };
  return <div className="admin-app"><a className="adm-skip" href="#admin-content">Đến nội dung chính</a>
    <aside className="adm-sidebar"><a className="adm-brand" href="/admin.html" onClick={e => { e.preventDefault(); navigateAdmin("admin-overview"); }}>{brand?.markUrl ? <img src={brand.markUrl} alt="" /> : <IconBuildingCommunity size={34} stroke={1.65} />}<span><strong>{institution?.shortName || "SchoolOps"}</strong><small>Cổng quản trị</small></span></a>
      <div className="adm-sidebar-caption">Quản trị hệ thống</div><nav aria-label="Quản trị" className={mobileOpen ? "adm-nav adm-nav-open" : "adm-nav"} id="admin-navigation">{navigation.map(n => <a href={`?view=${n.view}`} key={n.view} aria-current={view === n.view ? "page" : undefined} onClick={e => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); navigateAdmin(n.view); }}><n.Icon size={19} stroke={1.7} aria-hidden="true" /><span>{n.title}</span></a>)}</nav>
      <button className="adm-mobile-toggle" ref={mobileToggle} aria-controls="admin-navigation" aria-expanded={mobileOpen} onClick={() => setMobileOpen(!mobileOpen)}>{mobileOpen ? <IconX size={18} /> : <IconMenu2 size={18} />}Không gian làm việc</button>
      <div className="adm-sidebar-bottom"><a className="adm-legacy" href="/?view=foundation"><IconLayoutSidebar size={17} stroke={1.7} aria-hidden="true" />Không gian tác nghiệp</a><div className="adm-account"><RoleAvatar name={user.name} roles={user.roles} compact /><div><strong>{user.name}</strong><small>Quản trị kỹ thuật</small></div><button className="adm-logout" aria-label="Đăng xuất" title="Đăng xuất" onClick={logout}><IconLogout size={18} stroke={1.7} /></button></div></div>
    </aside>
    <div className="adm-workspace"><header className="adm-topbar"><span className="adm-breadcrumb">Quản trị <span>/</span> <strong>{selected.title}</strong></span><div className="adm-topbar-actions"><StatusBadge tone={healthTone} dot>{health}</StatusBadge><EmailPreferences key={user.id} request={request} /><RefreshButton onClick={refresh} busy={status.loading} /><RoleAvatar name={user.name} roles={user.roles} compact /></div></header>
      <main id="admin-content" className="adm-content"><div className="adm-page-heading"><div><h1 ref={heading} tabIndex={-1}>{selected.title}</h1><p>{subtitles[view]}</p></div></div>
        <div className="adm-page-body">
          {view === "admin-overview" || view === "admin-operations" ? status.error ? <ErrorState error={status.error} retry={() => void status.refresh()} /> : status.data ? view === "admin-overview" ? <AdminOverview status={status.data} request={request} revision={revision} /> : <OperationsDashboard status={status.data} /> : <LoadingState /> : null}
          {view === "admin-email" && <EmailContacts request={request} revision={revision} actor={user.name} />}
          {view === "admin-accounts" && <AccountAdministration request={request} revision={revision} actorId={user.id} />}
          {view === "admin-packs" && <PackAdministration request={request} revision={revision} facilityEnabled={enabledPacks.includes("g01")} actor={user.name} />}
          {view === "admin-catalog" && <><div className="adm-note"><strong>Danh mục cơ sở</strong><p>Quản lý danh sách phòng, thiết bị và thông tin cơ sở. Thay đổi danh mục qua cấu hình tiếp nhận có bước xem trước và ghi nhật ký.</p></div><div className="adm-campus"><Campus key={revision} request={request} institution={institution} /></div></>}
        </div>
        <footer className="adm-footer"><span>{institution?.shortName || "SchoolOps"} · Quản trị vận hành</span><span><IconShieldLock size={14} aria-hidden="true" /> Truy cập theo vai trò được cấp</span></footer>
      </main>
    </div>
  </div>;
}
