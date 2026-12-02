// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Keycloak from "keycloak-js";
import "@tabler/core/dist/css/tabler.min.css";
import "./workspace.css";
import "./g01-workspace.css";
import "./motion.css";
import {
  IconBuilding,
  IconTool,
  IconShieldCheck,
  IconPackage,
  IconLogout,
  IconChevronDown,
  IconCircleCheck,
  IconClock,
} from "@tabler/icons-react";
import { Safety } from "./Safety.js";
import { EmailPreferences } from "./EmailPreferences.js";
import { NotificationInbox } from "./NotificationInbox.js";
import { Packs } from "./Packs.js";
import { CaseWorkspace } from "./CaseWorkspace.js";
import { Home } from "./Home.js";
import { Operations } from "./Operations.js";
import { Campus, type Institution } from "./Campus.js";
import {
  Startup,
  readStartupBrand,
  saveStartupBrand,
  startupBrand,
} from "./Startup.js";
import { ModuleEmblem, RoleAvatar } from "./VisualIdentity.js";
import { TaskProgress } from "./TaskProgress.js";
import { useSceneMotion, useMotionInput } from "./scene-motion.js";
import "./glass-workspace.css";
import "./liquid-campus.css";
import "./siu.css";
import "./operations.css";
import "./visual-system.css";
import { authenticatedRequest } from "./http.js";
import { adminEntryUrl } from "./admin/entry-route.js";
import {
  defaultView,
  navigate,
  useWorkspaceLocation,
  type View,
} from "./workspace-state.js";

type User = { id: string; username: string; name: string; roles: string[] };
type Task = {
  id: string;
  title: string;
  status: string;
  processId: string | null;
  packageVersion: string;
  createdAt: string;
  completedAt: string | null;
  canComplete: boolean;
};
const roleNames: Record<string, string> = {
  safety_reporter: "Người báo an toàn",
  safety_officer: "Cán bộ an toàn",
  reporter: "Người báo",
  coordinator: "Điều phối",
  technician: "Kỹ thuật viên",
  approver: "Nghiệm thu",
  admin: "Quản trị kỹ thuật",
};
function roleDescription(roles: string[]) {
  return (
    roles
      .map((role) => roleNames[role])
      .filter(Boolean)
      .join(", ") || "Chưa có vai trò tác nghiệp"
  );
}
const views = {
  g01: { title: "Sự cố cơ sở vật chất", code: "G01" },
  campus: { title: "Cơ sở & thiết bị", code: "" },
  operations: { title: "Giám sát vận hành", code: "" },
  retired: { title: "Chức năng đã ngừng", code: "" },
  safety: { title: "An toàn hạn chế", code: "G03" },
  packs: { title: "Gói nghiệp vụ", code: "" },
  foundation: { title: "Nhiệm vụ nền tảng", code: "" },
} satisfies Record<View, { title: string; code: string }>;

const statuses: Record<string, string> = {
  starting: "Đang đồng bộ",
  waiting: "Chờ kỹ thuật viên",
  completed: "Đã hoàn tất",
  needs_reconciliation: "Cần đối soát",
};
let keycloak: Keycloak;

const request = authenticatedRequest(() => keycloak);
function date(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
}

function App() {
  useMotionInput();
  const location = useWorkspaceLocation();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileNavToggle = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pageSurface = useRef<HTMLDivElement>(null);
  const foundationSurface = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.view, location.caseId]);
  const [institution, setInstitution] = useState<Institution | null>(null);
  const [initialBrand] = useState(readStartupBrand);
  const brand = institution ? startupBrand(institution) : initialBrand;
  const [user, setUser] = useState<User | null>(null);
  const [approvalRecordsEnabled, setApprovalRecordsEnabled] = useState(false);
  const [enabledPacks, setEnabledPacks] = useState<readonly string[]>([
    "g01",
    "g03",
  ]);
  const mode =
    location.view ?? (user ? defaultView(user.roles, enabledPacks) : "g01");
  const selectedPack = (
    { g01: "g01", safety: "g03" } as Partial<Record<View, string>>
  )[mode];
  const disabledSpace = selectedPack && !enabledPacks.includes(selectedPack);
  const setMode = (view: View) => {
    if (!navigate(view)) return;
    if (mobileNavOpen) setMobileNavOpen(false);
    heading.current?.focus();
  };
  const [tasks, setTasks] = useState<Task[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [title, setTitle] = useState("Kiểm tra máy chiếu phòng A101");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  useSceneMotion(
    pageSurface,
    ["g01", "safety", "campus", "packs", "foundation", "retired", "operations"].indexOf(mode),
    "x",
    ready && !!user,
  );
  useEffect(() => {
    if (!brand) return;
    document.title =
      brand.code === "siu"
        ? "SIU SchoolOps | Cổng vận hành cơ sở vật chất"
        : "SchoolOps · Sirocco";
    let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!icon) {
      icon = document.createElement("link");
      icon.rel = "icon";
      document.head.append(icon);
    }
    icon.href = brand.markUrl;
  }, [brand?.code, brand?.markUrl]);
  const [selected, setSelected] = useState<string | null>(null);
  const [operationKey, setOperationKey] = useState(() => crypto.randomUUID());
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    if (!user) return;
    const adminUrl = adminEntryUrl(user.roles, window.location.search);
    if (adminUrl) window.location.replace(adminUrl);
    else if (!location.view)
      navigate(defaultView(user.roles, enabledPacks), location.caseId, true);
  }, [user, location.view, enabledPacks]);
  async function refresh() {
    setRefreshing(true);
    try {
      const [me, list, configuration] = await Promise.all([
        request<{ user: User }>("/api/me"),
        request<{ items: Task[] }>("/api/foundation/tasks"),
        request<{ enabledPacks: string[]; approvalRecordsEnabled?: boolean }>("/api/schoolops/config"),
      ]);
      setUser(me.user);
      setTasks(list.items);
      setEnabledPacks(configuration.enabledPacks);
      setApprovalRecordsEnabled(configuration.approvalRecordsEnabled === true);
    } finally {
      setRefreshing(false);
    }
  }
  useEffect(() => {
    void (async () => {
      try {
        const [response, profileResponse] = await Promise.all([
          fetch("/api/config"),
          fetch("/api/institution"),
        ]);
        if (!profileResponse.ok)
          throw new Error(
            "Chưa tải được thông tin cơ sở. Hãy thử kết nối lại.",
          );
        const profile = await profileResponse.json();
        setInstitution(profile);
        saveStartupBrand(profile);
        if (!response.ok)
          throw new Error(
            "Chưa kết nối được API. Kiểm tra các dịch vụ rồi tải lại.",
          );
        const config = await response.json();
        keycloak = new Keycloak(config.auth);
        const authenticated = await keycloak.init({
          onLoad: "check-sso",
          pkceMethod: "S256",
          checkLoginIframe: false,
        });
        if (authenticated) await refresh();
        setReady(true);
      } catch (error) {
        setError(
          error instanceof Error
            ? error.message
            : "Không thể kết nối hệ thống.",
        );
      } finally {
        setLoading(false);
      }
    })();
  }, []);
  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await request<{ item: Task; message?: string }>(
        "/api/foundation/tasks",
        {
          method: "POST",
          headers: { "Idempotency-Key": operationKey },
          body: JSON.stringify({ title }),
        },
      );
      setSelected(result.item.id);
      setOperationKey(crypto.randomUUID());
      setNotice(
        result.message ||
          "Đã tạo nhiệm vụ. Đăng nhập bằng tài khoản kỹ thuật viên để xử lý.",
      );
      await refresh();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Không thể tạo nhiệm vụ.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function complete(task: Task) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(`/api/foundation/tasks/${task.id}/complete`, {
        method: "POST",
      });
      setNotice("Đã hoàn tất nhiệm vụ và lưu lịch sử xử lý.");
      await refresh();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Chưa thể hoàn tất nhiệm vụ.",
      );
    } finally {
      setBusy(false);
    }
  }
  const focus = tasks.find((task) => task.id === selected) || tasks[0];
  useSceneMotion(
    foundationSurface,
    focus?.id || "",
    "x",
    ready && mode === "foundation",
  );
  const TaskStatusIcon =
    focus?.status === "completed" ? IconCircleCheck : IconClock;
  const canCreate = user?.roles.some(
    (role) => role === "reporter" || role === "coordinator",
  );
  // Pending identity is not a guest session. Render the real shell only after check-sso.
  if (loading || !ready || (user && adminEntryUrl(user.roles, window.location.search)))
    return <Startup brand={brand} error={loading ? "" : error} />;
  return (
    <div
      data-institution={institution?.branding?.code}
      data-ui-revision="siu-workspace-refinement-20261106"
      className={`workspace workspace-modern workspace-${mode} ${!user ? "guest-workspace" : ""} ${user && location.caseId && ["g01", "safety"].includes(mode) ? "has-open-case" : ""}`}
    >
      <a className="skip-link" href="#workspace">
        Đến nội dung chính
      </a>
      {user && (
        <aside
          className="sidebar"
          onKeyDown={(event) => {
            if (event.key === "Escape" && mobileNavOpen) {
              setMobileNavOpen(false);
              mobileNavToggle.current?.focus();
            }
          }}
        >
          <a
            className="brand"
            href="/"
            aria-label={
              institution?.branding?.code === "siu"
                ? "SIU Cổng vận hành · SchoolOps trang chủ"
                : "SchoolOps Sirocco · Trang chủ"
            }
          >
            <img
              className="brand-mark"
              src={
                institution?.branding?.markUrl || "/brand/schoolops-mark.png"
              }
              alt=""
              width="36"
              height="36"
            />
            <span>
              {institution?.branding?.code === "siu" ? "SIU" : "SchoolOps"}{" "}
              <small>
                {institution?.branding?.code === "siu"
                  ? "CỔNG VẬN HÀNH"
                  : "SIROCCO"}
              </small>
            </span>
          </a>
          {user && (
            <button
              className="mobile-workspace-toggle"
              ref={mobileNavToggle}
              aria-label={`Không gian làm việc · ${views[mode].title}`}
              aria-controls="schoolops-navigation"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen((open) => !open)}
            >
              <span>{views[mode].title}</span>
              <IconChevronDown size={16} aria-hidden="true" />
            </button>
          )}
          <div className="workspace-label">
            <span className="school-icon">
              <IconBuilding size={20} aria-hidden="true" />
            </span>
            <span>
              {institution?.shortName || "Cơ sở giáo dục"}
              <small>
                {institution?.term || "Vận hành nội bộ"} ·{" "}
                {institution?.academicYear || ""}
              </small>
            </span>
          </div>
          <div className="nav-label">Không gian làm việc</div>
          <nav
            id="schoolops-navigation"
            className={mobileNavOpen ? "mobile-open" : ""}
            aria-label="Điều hướng"
          >
            {user.roles.includes("admin") && <a className="nav-item" href="/admin.html"><IconShieldCheck size={19} aria-hidden="true" />Quản trị hệ thống</a>}
            {enabledPacks.includes("g01") && (
              <button
                className={`nav-item ${mode === "g01" ? "active" : ""}`}
                aria-current={mode === "g01" ? "page" : undefined}
                onClick={() => setMode("g01")}
              >
                <IconTool size={19} aria-hidden="true" />
                Sự cố cơ sở vật chất
              </button>
            )}
            {user.roles.some((r) =>
              [
                "admin",
                "reporter",
                "coordinator",
                "technician",
                "approver",
              ].includes(r),
            ) && (
              <button
                className={`nav-item ${mode === "campus" ? "active" : ""}`}
                aria-current={mode === "campus" ? "page" : undefined}
                onClick={() => user.roles.includes("admin") ? window.location.assign("/admin.html?view=admin-catalog") : setMode("campus")}
              >
                <IconBuilding size={19} aria-hidden="true" />
                Cơ sở & thiết bị
              </button>
            )}
            {user?.roles.includes("admin") && (
              <a className="nav-item" href="/admin.html?view=admin-packs">
                <IconPackage size={19} aria-hidden="true" />
                Gói nghiệp vụ
              </a>
            )}
            {enabledPacks.includes("g03") &&
              user?.roles.some((r) =>
                ["safety_reporter", "safety_officer"].includes(r),
              ) && (
                <button
                  className={`nav-item ${mode === "safety" ? "active" : ""}`}
                  aria-current={mode === "safety" ? "page" : undefined}
                  onClick={() => setMode("safety")}
                >
                  <IconShieldCheck size={19} aria-hidden="true" />
                  An toàn hạn chế
                </button>
              )}
            {user && (
              <details
                className="nav-tools"
                open={mode === "foundation" || undefined}
              >
                <summary>Công cụ kiểm tra</summary>
                <button
                  className={`nav-item ${mode === "foundation" ? "active" : ""}`}
                  aria-current={mode === "foundation" ? "page" : undefined}
                  onClick={() => setMode("foundation")}
                >
                  Nhiệm vụ nền tảng{" "}
                  <span className="count">
                    {tasks.filter((t) => t.status !== "completed").length}
                  </span>
                </button>
              </details>
            )}
          </nav>
          <div className="sidebar-footer">
            <RoleAvatar name={user.name} roles={user.roles} />
            <div>
              <strong>{user?.name || "Khách truy cập"}</strong>
              <small>
                {user ? roleDescription(user.roles) : "Chưa đăng nhập"}
              </small>
            </div>
          </div>
        </aside>
      )}
      <main id="workspace" tabIndex={-1}>
        <header className={user ? "topbar account-bar" : "topbar"}>
          {!user && (
            <>
              <a
                className="brand home-brand"
                href="/"
                aria-label={
                  institution?.branding?.code === "siu"
                    ? "SIU SchoolOps trang chủ"
                    : "SchoolOps trang chủ"
                }
              >
                <img
                  className="brand-mark"
                  src={
                    institution?.branding?.markUrl ||
                    "/brand/schoolops-mark.png"
                  }
                  alt=""
                  width="36"
                  height="36"
                />
                <span>
                  {institution?.branding?.code === "siu"
                    ? "SIU SchoolOps"
                    : "SchoolOps"}
                </span>
              </a>
              <nav
                className="home-header-links"
                aria-label="Giới thiệu SchoolOps"
              >
                <a href="#home-spaces">Tính năng</a>
                <a href="#home-access">Bắt đầu sử dụng</a>
              </nav>
            </>
          )}
          {user && (
            <span className="workspace-context">
              {institution?.term && institution?.academicYear
                ? `${institution.term} · ${institution.academicYear}`
                : "Không gian vận hành"}
            </span>
          )}
          <div className="topbar-tools">
            {user && <EmailPreferences key={user.id} request={request} />}
            {user && (
              <span className="topbar-user">
                <RoleAvatar name={user.name} roles={user.roles} compact />
                <span className="account-name">
                  <strong>{user.name}</strong>
                  <small>{roleDescription(user.roles)}</small>
                </span>
              </span>
            )}
            <span className="env-badge">
              <span className="small-dot" aria-hidden="true" />
              {institution?.shortName || "Vận hành nội bộ"}
            </span>
            {user && (
              <button
                className="text-button logout-control"
                onClick={() =>
                  void keycloak.logout({ redirectUri: window.location.origin })
                }
              >
                <IconLogout size={17} aria-hidden="true" />
                Đăng xuất
              </button>
            )}
          </div>
        </header>
        <div className="page" ref={pageSurface}>
          {user && (
            <div className="page-heading">
              <ModuleEmblem view={mode} />
              <div>
                <div className="workspace-title">
                  <h1 ref={heading} tabIndex={-1}>
                    {views[mode].title}
                  </h1>
                  {views[mode].code && <span>{views[mode].code}</span>}
                </div>
                <p className="intro">
                  {mode === "campus"
                    ? "Tra cứu phòng, thiết bị và lịch bảo trì."
                    : mode === "operations"
                      ? "Theo dõi dịch vụ, hàng đợi và thông báo giao việc."
                      : mode === "g01"
                        ? user.roles.includes("technician")
                          ? "Xử lý việc được giao và gửi nghiệm thu."
                          : user.roles.includes("approver")
                            ? "Kiểm tra kết quả và bằng chứng."
                            : user.roles.includes("coordinator")
                              ? "Xác minh, giao việc và theo dõi thời hạn."
                              : user.roles.includes("admin")
                                ? "Tài khoản quản trị quản lý gói nghiệp vụ và không có quyền đọc nội dung hồ sơ."
                                : "Báo sự cố và theo dõi tiến độ."
                        : mode === "safety"
                          ? "Hồ sơ chỉ hiển thị theo quyền truy cập."
                          : mode === "retired"
                            ? "Liên kết này thuộc chức năng đã ngừng hoạt động."
                            : mode === "packs"
                              ? "Xem phiên bản đang dùng và cấu hình tiếp nhận."
                              : "Tạo hoặc chọn nhiệm vụ để kiểm tra bước hiện tại và thao tác theo quyền."}
                </p>
              </div>
            </div>
          )}
          {error && (
            <div className="message error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="message success" role="status">
              {notice}
            </div>
          )}
          {!user ? (
            <Home
              institution={institution}
              ready={ready}
              login={() =>
                void keycloak.login({
                  redirectUri: window.location.href.split("#")[0],
                  locale: "vi",
                })
              }
              reconnect={() => window.location.reload()}
            />
          ) : disabledSpace ? (
            <div role="status" className="message">
              Không gian này đang tạm tắt. Liên hệ người vận hành để mở lại.
            </div>
          ) : mode === "operations" ? (
            user.roles.includes("admin") ? <Operations request={request} /> : <p role="alert">Chưa có quyền xem giám sát vận hành.</p>
          ) : mode === "campus" ? (
            <Campus request={request} institution={institution} />
          ) : mode === "safety" ? (
            <Safety request={request} />
          ) : mode === "retired" ? (
            <section
              className="panel retired-space"
              aria-labelledby="retired-title"
            >
              <h2 id="retired-title">
                Quan trắc đã ngừng hoạt động trong SchoolOps
              </h2>
              <p>
                Liên kết này không còn mở hồ sơ quan trắc. Liên hệ người vận
                hành nếu cần đối soát dữ liệu đã lưu trữ.
              </p>
              <button
                className="button primary"
                onClick={() => setMode(defaultView(user.roles, enabledPacks))}
              >
                Về không gian làm việc
              </button>
            </section>
          ) : mode === "packs" ? (
            <Packs
              request={request}
              facilityEnabled={enabledPacks.includes("g01")}
            />
          ) : mode === "g01" ? (
            <>
              <NotificationInbox request={request} />
              <CaseWorkspace
                request={request}
                approvalRecordsEnabled={approvalRecordsEnabled}
                currentApproverId={user.roles.includes("approver") ? user.id : undefined}
                defaultMine={user.roles.some((r) =>
                  ["technician", "approver"].includes(r),
                )}
              />
            </>
          ) : (
            <>
              {canCreate && (
                <section className="create-panel panel">
                  <div>
                    <h2>Tạo nhiệm vụ kiểm tra</h2>
                    <p>
                      Gửi một công việc cho kỹ thuật viên để kiểm tra luồng
                      phối hợp.
                    </p>
                  </div>
                  <form onSubmit={create}>
                    <label htmlFor="task-title">Nội dung nhiệm vụ</label>
                    <div className="form-row">
                      <input
                        id="task-title"
                        value={title}
                        onChange={(e) => {
                          setTitle(e.target.value);
                          setOperationKey(crypto.randomUUID());
                        }}
                        minLength={5}
                        maxLength={160}
                        required
                        disabled={busy}
                      />
                      <button
                        className="button primary"
                        type="submit"
                        disabled={busy}
                      >
                        {busy ? "Đang gửi…" : "Tạo nhiệm vụ"}
                        <span aria-hidden="true">+</span>
                      </button>
                    </div>
                  </form>
                </section>
              )}
              <div className="work-grid">
                <section className="panel task-panel">
                  <div className="section-heading">
                    <h2>
                      Danh sách nhiệm vụ{" "}
                      <span className="muted-count">{tasks.length}</span>
                    </h2>
                    <button
                      className="text-button"
                      disabled={refreshing || busy}
                      onClick={() =>
                        void refresh().catch((e) => setError(e.message))
                      }
                    >
                      {refreshing ? "Đang tải…" : "Làm mới"}
                    </button>
                  </div>
                  {tasks.length > 0 && (
                    <p className="foundation-totals">
                      {tasks.filter((t) => t.status === "waiting").length} đang
                      chờ ·{" "}
                      {tasks.filter((t) => t.status === "completed").length} đã
                      hoàn tất
                    </p>
                  )}
                  {tasks.length === 0 ? (
                    <div className="empty">
                      <h3>Chưa có nhiệm vụ</h3>
                      <p>
                        {canCreate
                          ? "Tạo nhiệm vụ đầu tiên ở biểu mẫu phía trên."
                          : "Nhiệm vụ được giao sẽ xuất hiện tại đây. Bạn có thể làm mới để kiểm tra."}
                      </p>
                    </div>
                  ) : (
                    <ul className="task-list">
                      {tasks.map((task) => (
                        <li key={task.id}>
                          <button
                            className={`task-row ${focus?.id === task.id ? "selected" : ""}`}
                            aria-current={
                              focus?.id === task.id ? "true" : undefined
                            }
                            aria-controls="foundation-detail"
                            onClick={() => setSelected(task.id)}
                          >
                            <span
                              className={`task-marker ${task.status === "completed" ? "done" : ""}`}
                            >
                              {task.status === "completed" ? (
                                <IconCircleCheck size={18} aria-hidden="true" />
                              ) : (
                                <IconClock size={18} aria-hidden="true" />
                              )}
                            </span>
                            <span className="task-copy">
                              <strong>{task.title}</strong>
                              <small>{date(task.createdAt)}</small>
                            </span>
                            <span className={`status ${task.status}`}>
                              {statuses[task.status] || task.status}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                {focus && (
                  <section
                    className="panel detail-panel"
                    id="foundation-detail"
                  >
                    <div className="section-heading">
                      <h2>Chi tiết nhiệm vụ</h2>
                    </div>
                    <div className="details" ref={foundationSurface}>
                      <span className={`status case-status ${focus.status}`}>
                        <TaskStatusIcon size={14} aria-hidden="true" />
                        {statuses[focus.status]}
                      </span>
                      <h3>{focus.title}</h3>
                      <TaskProgress key={focus.id} status={focus.status} />
                      <dl>
                        <div>
                          <dt>Người xử lý</dt>
                          <dd>Kỹ thuật viên</dd>
                        </div>
                        <div>
                          <dt>Thời gian tạo</dt>
                          <dd>{date(focus.createdAt)}</dd>
                        </div>
                        {focus.completedAt && (
                          <div>
                            <dt>Hoàn tất lúc</dt>
                            <dd>{date(focus.completedAt)}</dd>
                          </div>
                        )}
                        <div>
                          <dt>Gói quy trình</dt>
                          <dd>{focus.packageVersion}</dd>
                        </div>
                        <div>
                          <dt>Mã nhiệm vụ</dt>
                          <dd className="mono">{focus.id}</dd>
                        </div>
                        <div>
                          <dt>Process ID</dt>
                          <dd className="mono">
                            {focus.processId || "Chờ đối soát"}
                          </dd>
                        </div>
                      </dl>
                      {focus.canComplete ? (
                        <button
                          className="button primary full"
                          disabled={busy}
                          onClick={() => void complete(focus)}
                        >
                          {busy ? "Đang xác nhận…" : "Xác nhận hoàn tất"}
                        </button>
                      ) : focus.status === "waiting" ? (
                        <p className="hint">
                          Nhiệm vụ này đang chờ kỹ thuật viên được giao xác
                          nhận.
                        </p>
                      ) : focus.status === "needs_reconciliation" ? (
                        <p className="hint">
                          Kết quả đồng bộ chưa chắc chắn. Giữ nguyên hồ sơ và
                          kiểm tra workflow trước khi thao tác tiếp.
                        </p>
                      ) : null}
                    </div>
                  </section>
                )}
              </div>
            </>
          )}
          <footer className="page-footer">
            <span>
              Sirocco Core + SchoolOps
              {institution?.branding?.code === "siu" && " · Giao diện SIU"}
            </span>
            <span>
              {institution?.name || "SchoolOps"}
            </span>
          </footer>
        </div>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
