// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { roomReportFromSearch } from "./room-links.js";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActionButton,
  ActionFeedback,
  RefreshButton,
} from "./ActionFeedback.js";
import { SegmentedControl } from "./SegmentedControl.js";
import { CaseProgress } from "./CaseProgress.js";
import { useSceneMotion } from "./scene-motion.js";
import {
  IconAlarm,
  IconArrowLeft,
  IconArrowUpRight,
  IconArrowDown,
  IconCheck,
  IconChevronRight,
  IconPlus,
  IconSearch,
  IconListDetails,
  IconChartBar,
  IconAlertTriangle,
  IconClock,
  IconCircleCheck,
  IconClipboardList,
  IconAdjustmentsHorizontal,
  IconFilePlus,
  IconUserCheck,
  IconTool,
  IconClipboardCheck,
  IconFlagCheck,
  IconPhoto,
  IconLoader2,
  IconArrowRight,
  IconBuilding,
} from "@tabler/icons-react";
import {
  FacilityActions,
  amountVnd,
  type CostLedger,
  blockers,
  outcomes,
  priorities,
  repairModes,
} from "./FacilityActions.js";
import {
  CaseEvidenceDownload,
  CostFacts,
  SlaFacts,
  isFacilityRouting,
  type Sla,
} from "./FacilityFacts.js";
import { FacilityReminders, FacilityReport } from "./FacilityReport.js";
import { CaseUsagePanel } from "./FacilityUsage.js";
import { CaseDistribution, type CaseSummary } from "./CaseDistribution.js";
import {
  AccessLog,
  SafetyNotes,
  SafetyTriage,
  hazardNames,
  severityNames,
} from "./Safety.js";
import { Evidence } from "./Evidence.js";
import { ApiError, isVerifiedAccessDenial } from "./http.js";
import {
  confirmCaseRefresh,
  hasUnsavedCase,
  useUnsavedChanges,
} from "./unsaved.js";
import {
  caseLabels,
  caseViews,
  navigate,
  useWorkspaceLocation,
} from "./workspace-state.js";

type Person = { id: string; name: string; roles: string[] };
type Catalog = {
  rooms: {
    id: string;
    name: string;
    code?: string;
    building?: string;
    floorLabel?: string;
    source?: string;
  }[];
  assets: {
    id: string;
    room_id: string;
    name: string;
    state?: string | null;
  }[];
  people: Person[];
  teams: { id: string; name: string }[];
  intakeTeams?: { id: string; name: string }[];
  canCreate: boolean;
  canAudit?: boolean;
  canAssignBudgetApprover?: boolean;
  versions?: { adapter?: string };
};
type Case = {
  id: string;
  archivedAt?: string | null;
  technicalFixture?: boolean;
  requiresBudgetApprover?: boolean;
  code: string;
  title: string;
  description: string;
  roomId: string;
  assetId: string | null;
  equipmentType?: string | null;
  status: string;
  syncStatus: string;
  revision: number;
  reporterId: string;
  coordinatorId: string | null;
  intakeTeamId?: string | null;
  adapter?: string;
  outcome?: keyof typeof outcomes | null;
  relatedCase?: { id: string; code: string } | null;
  priority?: keyof typeof priorities | null;
  safetyDetails?: {
    intake: { category: keyof typeof hazardNames; immediate: boolean };
    triage?: {
      severity: keyof typeof severityNames;
      containment: string;
      referred: boolean;
    };
  };
  canReadInternalNotes?: boolean;
  responseDueAt?: string | null;
  firstResponseAt?: string | null;
  sla?: Sla | null;
  facilityWork?: {
    costs?: CostLedger;
    mode?: keyof typeof repairModes;
    diagnosis?: string;
    wait?: {
      blocker: keyof typeof blockers;
      reason: string;
      reviewAt: string;
      ownerId: string;
    };
    budget?: {
      status: "requested" | "approved" | "rejected";
      amount: number;
      reason: string;
      decisionReason?: string;
    };
    acceptance?: { functionTest: string; handoverTo: string; note?: string };
  };
  technicianId: string | null;
  teamId: string | null;
  approverId: string | null;
  dueAt: string | null;
  createdAt: string;
  closedAt: string | null;
  decisionBy: string | null;
  measures: string | null;
  result: string | null;
  actions: string[];
  requiresAction: boolean;
  evidencePolicy: { submit: { minClean: number; mimeTypes?: string[] } };
  packageVersion: string;
  schemaVersion: string;
  workflowVersion: string;
  processId: string | null;
  definitionId: string;
  taskId: string | null;
  taskKey: string | null;
};
type Event = {
  id: string;
  actorName: string;
  actorId: string;
  action: string;
  fromStatus: string | null;
  toStatus: string;
  createdAt: string;
  details: Record<string, string | null>;
  revision: number;
};
type Detail = {
  item: Case;
  timeline: Event[];
  synchronization?: { id: string; action: string; state: string }[];
  duplicateCandidates?: { id: string; code: string; title: string }[];
};
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export const statusNames: Record<string, string> = {
  verification: "Chờ xác minh",
  supplement: "Chờ bổ sung",
  assignment: "Chờ giao việc",
  assigned: "Chờ nhận việc",
  in_progress: "Đang xử lý",
  acceptance: "Chờ nghiệm thu",
  budget_review: "Chờ duyệt chi phí",
  closed: "Đã đóng",
};
const statusIcons: Record<string, typeof IconClock> = {
  verification: IconSearch,
  supplement: IconClipboardList,
  assignment: IconUserCheck,
  assigned: IconClock,
  in_progress: IconTool,
  acceptance: IconClipboardCheck,
  budget_review: IconClipboardCheck,
  closed: IconCircleCheck,
};
const actionNames: Record<string, string> = {
  created: "Báo sự cố",
  accept: "Tiếp nhận",
  return_info: "Yêu cầu bổ sung",
  resubmit: "Bổ sung và gửi lại",
  assign: "Giao việc",
  claim_intake: "Nhận hồ sơ từ tổ",
  transfer_coordinator: "Đổi điều phối",
  reassign_technician: "Đổi kỹ thuật viên",
  replace_approver: "Đổi người nghiệm thu",
  save_diagnosis: "Lưu chẩn đoán",
  wait_work: "Ghi tình trạng chờ",
  resume_work: "Tiếp tục xử lý",
  request_budget: "Gửi duyệt chi phí",
  approve_budget: "Duyệt chi phí",
  reject_budget: "Từ chối dự toán",
  record_actual_cost: "Ghi chi phí thực tế",
  close_without_repair: "Đóng khi chưa khắc phục",
  workflow_cancelled: "Đã huỷ yêu cầu chuyển bước",
  usage_restricted: "Cập nhật hạn chế sử dụng",
  usage_restored: "Khôi phục sử dụng",
  reject: "Đóng vì không xác nhận sự cố",
  mark_duplicate: "Đóng hồ sơ trùng",
  withdraw: "Rút yêu cầu",
  set_priority: "Đổi mức ưu tiên",
  triage_safety: "Phân loại nguy cơ",
  receive: "Nhận việc",
  save_work: "Lưu kết quả xử lý",
  submit: "Gửi nghiệm thu",
  return_work: "Trả lại xử lý",
  approve: "Phê duyệt và đóng",
  action_requested: "Đã gửi yêu cầu chuyển bước",
  workflow_started: "Đã khởi tạo quy trình",
  evidence_uploaded: "Đã tải bằng chứng",
  evidence_scanned: "Đã kiểm tra bằng chứng",
};
const date = (v: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(v));
const initial = {
  title: "",
  roomId: "",
  assetId: "",
  equipmentType: "",
  description: "",
};

export function CaseWorkspace({
  request,
  prefix = "g01",
  initialCase = null,
  defaultMine = false,
  caseContext,
}: {
  request: Request;
  prefix?: string;
  initialCase?: string | null;
  defaultMine?: boolean;
  caseContext?: ReactNode;
}) {
  const basePath = `/api/${prefix}`;
  const usesCaseLayout = ["g01", "g03"].includes(prefix);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<"cases" | "overview">(
    "cases",
  );
  const labels =
    caseLabels[prefix as keyof typeof caseLabels] || caseLabels.g01;
  const route = useWorkspaceLocation();
  const selected = route.view === caseViews[prefix] ? route.caseId : null;
  useEffect(() => {
    if (initialCase) chooseCase(initialCase);
  }, [initialCase]);
  const [bucket, setBucket] = useState("all"),
    [evidenceReady, setEvidenceReady] = useState(false);
  const [summary, setSummary] = useState<CaseSummary | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null),
    [items, setItems] = useState<Case[]>([]),
    [total, setTotal] = useState(0);
  const [loadedDetail, setDetail] = useState<Detail | null>(null);
  const detail = loadedDetail?.item.id === selected ? loadedDetail : null;
  const cancelledSync =
    detail?.item.syncStatus !== "ready" &&
    !!detail?.synchronization?.length &&
    detail.synchronization.every(({ state }) => state === "cancelled");
  const detailSurface = useRef<HTMLDivElement>(null);
  useSceneMotion(detailSurface, detail?.item.id || "");
  const detailSnapshot = useRef(detail);
  detailSnapshot.current = detail;
  const [revisionChanged, setRevisionChanged] = useState(false);
  const [discardGeneration, setDiscardGeneration] = useState(0);
  const [factsExpanded, setFactsExpanded] = useState(false);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [completedAction, setCompletedAction] = useState<string | null>(null);
  const actionInFlight = useRef(false);
  const [evidenceUploading, setEvidenceUploading] = useState(false);
  const actionFocus = useRef<string | null>(null);
  const taskColumn = useRef<HTMLElement | null>(null);
  const [taskVisible, setTaskVisible] = useState(true);
  useEffect(() => {
    setHistoryExpanded(false);
    setCompletedAction(null);
    actionFocus.current = null;
  }, [selected]);
  useEffect(() => {
    if (!completedAction) return;
    const timer = window.setTimeout(() => setCompletedAction(null), 2500);
    return () => window.clearTimeout(timer);
  }, [completedAction]);
  useEffect(() => {
    const node = taskColumn.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) =>
      setTaskVisible(!!entry?.isIntersecting),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [detail?.item.id, detail?.item.syncStatus]);
  const [detailError, setDetailError] = useState("");
  const [listError, setListError] = useState("");
  const [pollError, setPollError] = useState("");
  const [status, setStatus] = useState(""),
    [q, setQ] = useState(""),
    [search, setSearch] = useState(""),
    [mine, setMine] = useState(defaultMine),
    [archived, setArchived] = useState(false),
    [page, setPage] = useState(1);
  const [showCreate, setShowCreate] = useState(false),
    [form, setForm] = useState(initial),
    [proposedPriority, setProposedPriority] = useState("normal"),
    [hazard, setHazard] = useState(""),
    [immediate, setImmediate] = useState(false),
    [recurrence, setRecurrence] = useState<{ id: string; code: string } | null>(
      null,
    ),
    [key, setKey] = useState(() => crypto.randomUUID());
  const hasCreationDraft =
    JSON.stringify(form) !== JSON.stringify(initial) ||
    proposedPriority !== "normal" ||
    !!recurrence ||
    !!hazard ||
    immediate;
  const university =
    prefix === "g01" && isFacilityRouting(catalog?.versions?.adapter);
  const physicalSafety =
    prefix === "g03" &&
    ["safety-v2", "safety-v3"].includes(catalog?.versions?.adapter || "");
  const creationSaved = useUnsavedChanges(hasCreationDraft, {
    view: caseViews[prefix]!,
  });
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true),
    [refreshing, setRefreshing] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const generation = useRef(0),
    detailGeneration = useRef(0),
    previousSelection = useRef(selected);
  const currentSelection = useRef(selected);
  currentSelection.current = selected;
  function clearDeniedSnapshot(error: Error) {
    // Invalidate older successful reads so a denial cannot be undone by a late response.
    generation.current++;
    detailGeneration.current++;
    setDetail(null);
    setSummary(null);
    setItems([]);
    setTotal(0);
    setLoading(false);
    setEvidenceReady(false);
    setRevisionChanged(false);
    setDetailError(error.message);
    setListError(error.message);
  }
  const listPanel = useRef<HTMLElement | null>(null),
    detailPanel = useRef<HTMLElement | null>(null),
    listHeading = useRef<HTMLHeadingElement | null>(null),
    detailHeading = useRef<HTMLHeadingElement | null>(null),
    scrollRequested = useRef(false);
  function showDetail() {
    detailHeading.current?.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 1100px)").matches)
      detailPanel.current?.scrollIntoView({ block: "start" });
  }
  function chooseCase(id: string) {
    setWorkspaceTab("cases");
    if (detail?.item.id === id) showDetail();
    else scrollRequested.current = true;
    navigate(caseViews[prefix]!, id);
  }
  useEffect(() => {
    if (scrollRequested.current && detail?.item.id === selected) {
      scrollRequested.current = false;
      showDetail();
    }
  }, [selected, detail?.item.id]);
  async function loadList() {
    const n = ++generation.current;
    setLoading(true);
    setListError("");
    const params = new URLSearchParams({
      page: String(page),
      mine: String(mine),
      archived: String(archived),
      bucket,
    });
    if (status) params.set("status", status);
    if (search) params.set("q", search);
    try {
      const [list, report] = await Promise.all([
        request<{ items: Case[]; total: number }>(
          `${basePath}/cases?${params}`,
        ),
        request<CaseSummary>(`${basePath}/reports`),
      ]);
      if (n === generation.current) {
        setSummary(report);
        setItems(list.items);
        setTotal(list.total);
      }
    } catch (e) {
      if (n === generation.current) {
        setListError((e as Error).message);
        if (isVerifiedAccessDenial(e)) clearDeniedSnapshot(e as Error);
        throw e;
      }
    } finally {
      if (n === generation.current) setLoading(false);
    }
  }
  async function loadDetail(id: string, discardAccepted = false) {
    // A refresh/action may still be awaiting the list after the user opens another case.
    if (currentSelection.current !== id) return;
    const n = ++detailGeneration.current;
    try {
      const data = await request<Detail>(`${basePath}/cases/${id}`);
      if (n === detailGeneration.current) {
        setDetailError("");
        const previous = detailSnapshot.current;
        if (
          !discardAccepted &&
          previous?.item.id === id &&
          previous.item.revision !== data.item.revision &&
          hasUnsavedCase(caseViews[prefix]!, id)
        ) {
          setRevisionChanged(true);
          return;
        }
        setRevisionChanged(false);
        setDetail(data);
        setDetailError("");
        return data;
      }
    } catch (e) {
      if (n === detailGeneration.current) {
        if (isVerifiedAccessDenial(e)) clearDeniedSnapshot(e as Error);
        else setDetailError((e as Error).message);
      }
      throw e;
    }
  }
  const requestedRoom =
    prefix === "g01" ? roomReportFromSearch(window.location.search) : null;
  const handledRoomLink = useRef<string | null>(null);
  useEffect(() => {
    if (!catalog || !requestedRoom || handledRoomLink.current === requestedRoom)
      return;
    handledRoomLink.current = requestedRoom;
    if (!catalog.canCreate) {
      setError("Tài khoản chưa có quyền báo sự cố tại phòng từ mã QR.");
      return;
    }
    const room = catalog.rooms.find((r) => r.id === requestedRoom);
    if (!room) {
      setError(
        "Phòng trong mã QR không còn thuộc danh mục. Hãy tìm lại phòng hoặc liên hệ quản trị.",
      );
      return;
    }
    setForm({ ...initial, roomId: room.id });
    setShowCreate(true);
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    url.searchParams.delete("report");
    window.history.replaceState(window.history.state, "", url);
  }, [catalog, requestedRoom]);
  const latestListLoader = useRef(loadList);
  latestListLoader.current = loadList;
  useEffect(() => {
    void request<Catalog>(`${basePath}/catalog`)
      .then(setCatalog)
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    void loadList().catch(() => {});
    return () => {
      generation.current++;
    };
  }, [status, search, mine, page, bucket, archived]);
  useEffect(() => {
    setDetail(null);
    setRevisionChanged(false);
    setDetailError("");
    setPollError("");
    setEvidenceReady(false);
    scrollRequested.current = !!selected;
    if (selected) void loadDetail(selected).catch(() => {});
    else if (previousSelection.current)
      listHeading.current?.focus({ preventScroll: true });
    previousSelection.current = selected;
    return () => {
      detailGeneration.current++;
    };
  }, [selected]);
  useEffect(() => {
    setEvidenceReady(false);
  }, [detail?.item.taskId]);
  useEffect(() => {
    if (!selected || !detail || busy || refreshing || evidenceUploading) return;
    const syncing = detail.item.syncStatus !== "ready";
    if (cancelledSync) return;
    if (
      !syncing &&
      (prefix !== "g01" ||
        detail.item.status === "closed" ||
        detail.item.archivedAt)
    )
      return;
    const interval = syncing ? 3000 : 15000;
    let active = true,
      inFlight = false,
      stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      if (
        !active ||
        stopped ||
        inFlight ||
        document.hidden ||
        actionInFlight.current
      )
        return;
      inFlight = true;
      let delay = interval;
      try {
        const previous = detailSnapshot.current?.item;
        const data = await loadDetail(selected!);
        if (!active || currentSelection.current !== selected || document.hidden)
          return;
        setPollError("");
        if (
          data &&
          (data.item.revision !== previous?.revision ||
            data.item.syncStatus !== previous.syncStatus)
        ) {
          if (syncing && data.item.syncStatus === "ready") stopped = true;
          await latestListLoader.current();
        }
      } catch (e) {
        if (active && currentSelection.current === selected) {
          setPollError((e as Error).message);
          if (e instanceof ApiError) {
            if ([401, 403, 404].includes(e.status)) stopped = true;
            if (e.status === 429) delay = Math.max(delay, e.retryAfterMs);
          }
        }
      } finally {
        inFlight = false;
        if (active && !stopped && !document.hidden)
          timer = setTimeout(() => void poll(), delay);
      }
    }
    function visibilityChanged() {
      clearTimeout(timer);
      if (!document.hidden) void poll();
    }
    timer = setTimeout(() => void poll(), interval);
    document.addEventListener("visibilitychange", visibilityChanged);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [
    selected,
    detail?.item.syncStatus,
    detail?.item.status,
    detail?.item.archivedAt,
    cancelledSync,
    busy,
    refreshing,
    evidenceUploading,
  ]);
  async function refresh(discardAccepted = false) {
    const selection = selected;
    detailGeneration.current++;
    setRefreshing(true);
    setError("");
    setPollError("");
    setNotice("");
    try {
      await loadList();
      if (selection) {
        const updated = await loadDetail(selection, discardAccepted);
        if (updated && discardAccepted) {
          setDiscardGeneration((n) => n + 1);
          setEvidenceReady(false);
        }
      }
    } catch (e) {
      if (currentSelection.current === selection) {
        setError((e as Error).message);
        if (isVerifiedAccessDenial(e)) clearDeniedSnapshot(e as Error);
        else setDetailError((e as Error).message);
      }
    } finally {
      setRefreshing(false);
    }
  }
  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setPendingAction("create");
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await request<{ item: Case; message?: string }>(
        `${basePath}/cases`,
        {
          method: "POST",
          headers: { "Idempotency-Key": key },
          body: JSON.stringify({
            ...form,
            assetId: form.assetId || null,
            ...(university
              ? {
                  priority: proposedPriority,
                  ...(recurrence ? { relatedCaseId: recurrence.id } : {}),
                }
              : {}),
            ...(physicalSafety
              ? { safety: { category: hazard, immediate } }
              : {}),
          }),
        },
      );
      creationSaved();
      chooseCase(data.item.id);
      setKey(crypto.randomUUID());
      setForm(initial);
      setRecurrence(null);
      setProposedPriority("normal");
      setHazard("");
      setImmediate(false);
      setShowCreate(false);
      setNotice(
        data.message ||
          `Đã tạo hồ sơ ${data.item.code}. Điều phối sẽ xác minh sự cố.`,
      );
      await loadList();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      actionInFlight.current = false;
      setPendingAction(null);
      setBusy(false);
    }
  }
  async function act(action: string, fields: Record<string, unknown> = {}) {
    if (
      !detail ||
      detailError ||
      revisionChanged ||
      refreshing ||
      evidenceUploading ||
      actionInFlight.current
    )
      return;
    const caseId = detail.item.id;
    actionInFlight.current = true;
    detailGeneration.current++;
    actionFocus.current = action;
    setPendingAction(action);
    setCompletedAction(null);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const usageAction =
        action === "usage_restricted" || action === "usage_restored";
      const data = await request<{ item: Case; message?: string }>(
        `${basePath}/cases/${detail.item.id}/${usageAction ? "impact" : "actions"}`,
        {
          method: "POST",
          body: JSON.stringify({
            ...(usageAction
              ? { caseRevision: detail.item.revision }
              : { action, revision: detail.item.revision }),
            ...fields,
          }),
        },
      );
      setNotice(
        data.message ||
          (usageAction
            ? `${actionNames[action]}. Hồ sơ ${detail.item.code}.`
            : `${actionNames[action]}. Hồ sơ ${data.item.code}: ${statusNames[data.item.status]}.`),
      );
      const updated = await loadDetail(caseId, true);
      await loadList();
      if (
        updated?.item.syncStatus === "ready" &&
        currentSelection.current === caseId
      )
        setCompletedAction(action);
    } catch (e) {
      if (currentSelection.current === caseId) {
        await refresh();
        if (currentSelection.current === caseId)
          setError(
            e instanceof ApiError &&
              ["STALE_REVISION", "STALE_IMPACT", "STALE_IMPACT_CASE"].includes(
                e.code ?? "",
              )
              ? "Hồ sơ vừa thay đổi. Thao tác của bạn chưa được áp dụng. Kiểm tra bước hiện tại trước khi tiếp tục."
              : (e as Error).message,
          );
      }
    } finally {
      actionInFlight.current = false;
      setPendingAction(null);
      setBusy(false);
    }
  }
  useEffect(() => {
    if (busy || !actionFocus.current) return;
    const action = actionFocus.current;
    actionFocus.current = null;
    // A revision replaces the form. Restore focus only when it was lost there.
    if (document.activeElement !== document.body) return;
    const node = detailPanel.current?.querySelector<HTMLButtonElement>(
      `[data-action="${action}"]`,
    );
    if (node && !node.disabled && node.getClientRects().length)
      node.focus({ preventScroll: true });
    else detailHeading.current?.focus({ preventScroll: true });
  }, [busy, detail?.item.revision]);
  function focusTask() {
    const node = document.getElementById(`case-actions-${prefix}`);
    node?.focus({ preventScroll: true });
    node?.scrollIntoView({ block: "start", behavior: "instant" });
  }
  const timeline =
    detail?.timeline.filter(
      (event) =>
        event.action !== "action_requested" ||
        (detail.item.syncStatus !== "ready" &&
          event.revision === detail.item.revision),
    ) || [];
  const name = (id: string | null) =>
    catalog?.people.find((p) => p.id === id)?.name ||
    detail?.timeline.find((e) => e.actorId === id)?.actorName ||
    (id ? "Tài khoản đã thay đổi quyền" : "Chưa giao");
  const hasFilters = !!(
    q ||
    search ||
    status ||
    mine ||
    archived ||
    bucket !== "all" ||
    page !== 1
  );
  const current = detail?.item;
  const hasCurrentTask = !!current?.requiresAction;
  const taskState = cancelledSync
    ? "cancelled"
    : !current || current.syncStatus !== "ready"
      ? "syncing"
      : current.archivedAt || current.status === "closed"
        ? "finished"
        : hasCurrentTask
          ? "action"
          : "waiting";
  const canJumpToTask =
    taskState === "action" && !detailError && !revisionChanged;
  const responseDue =
    current && !current.firstResponseAt && current.responseDueAt;
  const resolutionDue = current?.sla
    ? current.sla.resolutionDueAt
    : current?.dueAt;
  const nextDeadline =
    current?.facilityWork?.wait?.reviewAt || responseDue || resolutionDue;
  const nextDeadlineLabel = current?.facilityWork?.wait
    ? "Xem lại lúc"
    : responseDue
      ? "Hạn phản hồi"
      : "Hạn hoàn thành";
  const taskLinkLabel = "Đến bước xử lý";
  const DetailStatusIcon = statusIcons[current?.status || ""] || IconClock;
  const activeStepLabels: Record<string, string> = {
    verification:
      current?.actions.includes("triage_safety") &&
      !current.safetyDetails?.triage
        ? "Phân loại nguy cơ"
        : current?.actions.includes("claim_intake")
          ? "Nhận hồ sơ từ tổ"
          : prefix === "g03"
            ? "Xác minh phản ánh"
            : "Xác minh sự cố",
    supplement: "Bổ sung và gửi lại",
    assignment: "Giao người xử lý",
    assigned: "Nhận việc",
    in_progress: "Cập nhật xử lý",
    budget_review: "Duyệt chi phí",
    acceptance: "Kiểm tra và nghiệm thu",
  };
  const visualNextStep = cancelledSync
    ? "Yêu cầu quy trình đã huỷ"
    : !current || taskState === "syncing"
      ? "Hệ thống đang xác nhận bước tiếp theo."
      : current.archivedAt
        ? "Hồ sơ đã lưu trữ"
        : current.status === "closed"
          ? current.outcome
            ? outcomes[current.outcome]
            : "Hồ sơ đã đóng"
          : current.facilityWork?.wait
            ? blockers[current.facilityWork.wait.blocker]
            : current.requiresBudgetApprover
              ? "Chỉ định người duyệt dự toán"
              : hasCurrentTask
                ? activeStepLabels[current.status]
                : current.status === "verification" && prefix === "g01"
                  ? current.coordinatorId
                    ? "Chờ điều phối xác minh"
                    : "Chờ tổ tiếp nhận và xác minh"
                  : statusNames[current.status];
  const NextStepIcon = cancelledSync
    ? IconAlertTriangle
    : taskState === "syncing"
      ? IconLoader2
      : taskState === "finished"
        ? IconCircleCheck
        : taskState === "waiting"
          ? IconClock
          : current?.status === "acceptance"
            ? IconClipboardCheck
            : IconUserCheck;
  const nextOwner =
    detail &&
    (detail.item.facilityWork?.wait
      ? name(detail.item.facilityWork.wait.ownerId)
      : detail.item.status === "supplement"
        ? name(detail.item.reporterId)
        : detail.item.requiresBudgetApprover
          ? name(detail.item.coordinatorId)
          : ["budget_review", "acceptance", "closed"].includes(
                detail.item.status,
              )
            ? name(detail.item.approverId)
            : ["assigned", "in_progress"].includes(detail.item.status)
              ? detail.item.technicianId
                ? name(detail.item.technicianId)
                : catalog?.teams.find((t) => t.id === detail.item.teamId)
                    ?.name || "Chưa giao"
              : detail.item.coordinatorId
                ? name(detail.item.coordinatorId)
                : catalog?.intakeTeams?.find(
                    (team) => team.id === detail.item.intakeTeamId,
                  )?.name || "Chờ tổ tiếp nhận");
  const bucketLabels: Record<string, string> = {
    all: "Tất cả",
    open: "Đang mở",
    overdue: "Quá hạn",
    completed: "Hoàn thành",
    closed_other: "Đóng theo kết quả khác",
    response_overdue: "Trễ phản hồi",
    waiting: "Đang chờ điều kiện xử lý",
    budget_assignment: "Cần chỉ định người duyệt",
  };
  function selectBucket(id: string) {
    setArchived(false);
    setBucket(id);
    setStatus("");
    setMine(false);
    setSearch("");
    setQ("");
    setPage(1);
    setWorkspaceTab("cases");
  }
  const appliedFilters = [
    bucketLabels[bucket],
    status && statusNames[status],
    mine && "Công việc của tôi",
    archived && "Hồ sơ kiểm thử / lưu trữ",
    search && `Tìm “${search}”`,
  ]
    .filter(Boolean)
    .join(" · ");
  function clearFilters() {
    setArchived(false);
    setBucket("all");
    setStatus("");
    setMine(false);
    setSearch("");
    setQ("");
    setPage(1);
  }
  const responseCount = summary?.response_overdue ?? 0;
  const responseFilter = bucket === "response_overdue";
  return (
    <div
      onChange={() => {
        setCompletedAction(null);
        setNotice("");
      }}
      className={`g01 ${selected ? "has-selection" : ""} ${usesCaseLayout ? "g01-redesign" : ""}`}
    >
      {usesCaseLayout && !selected && (
        <div className="workspace-viewbar">
          <SegmentedControl
            label="Góc nhìn hồ sơ"
            value={workspaceTab}
            options={[
              {
                value: "cases",
                label: "Hồ sơ",
                icon: <IconListDetails size={18} aria-hidden="true" />,
              },
              {
                value: "overview",
                label: "Tổng quan",
                icon: <IconChartBar size={18} aria-hidden="true" />,
              },
            ]}
            onChange={(value) => {
              if (value === "overview") setShowCreate(false);
              setWorkspaceTab(value);
            }}
          />
          {catalog?.canCreate && (
            <button
              className="button primary"
              aria-expanded={showCreate}
              aria-controls={showCreate ? `report-form-${prefix}` : undefined}
              onClick={() => {
                setShowCreate((v) => !v);
                setWorkspaceTab("cases");
              }}
              disabled={busy}
            >
              <IconPlus size={18} aria-hidden="true" />
              {showCreate
                ? "Đóng biểu mẫu"
                : hasCreationDraft
                  ? "Tiếp tục bản nháp"
                  : labels.create}
            </button>
          )}
        </div>
      )}
      {university &&
        !selected &&
        !showCreate &&
        workspaceTab === "cases" &&
        (responseCount > 0 || responseFilter) && (
          <button
            type="button"
            className="response-shortcut"
            aria-pressed={responseFilter}
            onClick={() => {
              if (responseFilter) {
                setBucket("all");
                setPage(1);
              } else {
                selectBucket("response_overdue");
              }
            }}
          >
            <span className="response-shortcut-icon">
              <IconAlarm size={22} aria-hidden="true" />
            </span>
            <span className="response-shortcut-copy">
              <strong>Cần phản hồi</strong>
              <span>{responseCount} hồ sơ trễ hạn</span>
            </span>
            <span className="response-shortcut-action" aria-hidden="true">
              {responseFilter ? "Đang lọc" : "Xem hồ sơ"}
              {responseFilter ? (
                <IconCheck size={17} />
              ) : (
                <IconArrowRight size={17} />
              )}
            </span>
          </button>
        )}
      {catalog?.versions?.adapter === "facility-v3" &&
        prefix === "g01" &&
        !selected &&
        !showCreate &&
        workspaceTab === "cases" && (
          <FacilityReminders
            request={request}
            openCase={chooseCase}
            onDenied={clearDeniedSnapshot}
          />
        )}
      {usesCaseLayout &&
        summary &&
        !selected &&
        !showCreate &&
        workspaceTab === "cases" && (
          <section className="queue-pulse" aria-label="Tóm tắt hàng đợi">
            {[
              {
                key: "open",
                label: "Đang mở",
                count: summary.open,
                icon: IconClock,
              },
              {
                key: "overdue",
                label: "Quá hạn",
                count: summary.overdue,
                icon: IconAlertTriangle,
              },
              {
                key: "waiting",
                label: "Chờ điều kiện",
                count: summary.waiting ?? 0,
                icon: IconTool,
              },
              {
                key: "completed",
                label: "Đã khắc phục",
                count: summary.completed,
                icon: IconCircleCheck,
              },
            ].map((s) => (
              <button
                type="button"
                key={s.key}
                aria-label={"Lọc hồ sơ: " + s.label}
                aria-pressed={bucket === s.key}
                onClick={() => selectBucket(bucket === s.key ? "all" : s.key)}
              >
                <span className={"queue-pulse-icon " + s.key}>
                  <s.icon size={21} aria-hidden="true" />
                </span>
                <span>
                  {s.label}
                  <strong>{s.count}</strong>
                </span>
                {bucket === s.key ? (
                  <IconCheck size={17} aria-hidden="true" />
                ) : (
                  <IconArrowUpRight size={17} aria-hidden="true" />
                )}
              </button>
            ))}
          </section>
        )}
      {summary && (
        <section
          className="report-summary"
          aria-label="Báo cáo hồ sơ"
          aria-describedby={`report-scope-${prefix}`}
          hidden={
            usesCaseLayout &&
            (!!selected || showCreate || workspaceTab !== "overview")
          }
        >
          {usesCaseLayout && (
            <div className="overview-heading">
              <div>
                <h2>Tổng quan xử lý</h2>
                <p>Trong quyền xem của bạn</p>
              </div>
            </div>
          )}
          {(
            [
              ["all", "Tất cả", summary.total],
              ["open", "Đang mở", summary.open],
              ["overdue", "Quá hạn", summary.overdue],
              ["completed", "Hoàn thành", summary.completed],
              ...(summary.closed_other
                ? [
                    [
                      "closed_other",
                      "Đóng theo kết quả khác",
                      summary.closed_other,
                    ] as const,
                  ]
                : []),
              ...(university
                ? [
                    [
                      "response_overdue",
                      "Trễ phản hồi",
                      summary.response_overdue ?? 0,
                    ] as const,
                    ["waiting", "Đang chờ", summary.waiting ?? 0] as const,
                  ]
                : []),
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              type="button"
              className="report-count"
              aria-pressed={bucket === id}
              onClick={() => selectBucket(id)}
            >
              <span>
                {usesCaseLayout &&
                  (id === "overdue" ? (
                    <IconAlertTriangle size={19} aria-hidden="true" />
                  ) : id === "completed" ? (
                    <IconCircleCheck size={19} aria-hidden="true" />
                  ) : id === "open" ? (
                    <IconClock size={19} aria-hidden="true" />
                  ) : (
                    <IconClipboardList size={19} aria-hidden="true" />
                  ))}
                {label}
              </span>
              <strong>{count}</strong>
              {usesCaseLayout && (
                <small>
                  <span className="visually-hidden">Xem danh sách</span>
                  <IconArrowUpRight size={16} aria-hidden="true" />
                </small>
              )}
            </button>
          ))}
          <details className="report-scope" id={`report-scope-${prefix}`}>
            <summary>Cách đọc số liệu</summary>
            {university && (
              <p>
                {summary.closed ?? 0} hồ sơ đã đóng, gồm {summary.completed} đã
                khắc phục và {summary.closed_other ?? 0} kết quả khác. Có{" "}
                {summary.response_reminded ?? 0} hồ sơ đang được nhắc phản hồi
                và {summary.response_missed ?? 0} hồ sơ đã phản hồi trễ.
              </p>
            )}
            <p>
              {usesCaseLayout
                ? "Số tổng không phụ thuộc bộ lọc danh sách. Quá hạn là một phần của đang mở; không cộng hai số này với nhau."
                : "Tổng hồ sơ bạn được phép xem, không phụ thuộc bộ lọc bên dưới. Chọn một thẻ để xem nhóm đó và bỏ các bộ lọc khác."}
            </p>
          </details>
          {usesCaseLayout && (
            <CaseDistribution summary={summary} select={selectBucket} />
          )}
          {prefix === "g01" &&
            !selected &&
            !showCreate &&
            workspaceTab === "overview" && (
              <FacilityReport
                request={request}
                openCase={chooseCase}
                statusNames={statusNames}
                onDenied={(error) => {
                  clearDeniedSnapshot(error);
                  setError(error.message);
                }}
              />
            )}
        </section>
      )}
      <div className="g01-toolbar" hidden={usesCaseLayout}>
        <div>
          <h2>{labels.heading}</h2>
          <p className="intro">
            {prefix === "g03"
              ? "Theo dõi phản ánh an toàn trong phạm vi được cấp quyền."
              : "Báo hỏng, phối hợp xử lý và nghiệm thu tại một nơi."}
          </p>
        </div>
        {catalog?.canCreate && (
          <button
            className="button primary"
            onClick={() => setShowCreate((v) => !v)}
            disabled={busy}
          >
            {showCreate ? "Đóng biểu mẫu" : labels.create}
          </button>
        )}
      </div>
      {(error || listError || pollError) && (
        <div role="alert" className="message error">
          {error || listError || pollError}
        </div>
      )}
      {notice &&
        !(
          detail &&
          catalog &&
          !detailError &&
          detail.item.syncStatus === "ready" &&
          detail.item.actions.includes("submit")
        ) && (
          <div role="status" className="message success">
            {notice}
          </div>
        )}
      {showCreate && catalog && (
        <section className="panel report-panel" id={`report-form-${prefix}`}>
          <div className="section-heading">
            <div>
              <h2>{labels.form}</h2>
              <p className="intro">
                Mô tả điều bạn quan sát được để người phụ trách có đủ thông tin
                xử lý.
              </p>
            </div>
          </div>
          <form onSubmit={create}>
            {recurrence && (
              <p className="hint">Báo tái phát từ hồ sơ {recurrence.code}.</p>
            )}
            {physicalSafety && (
              <>
                <label>
                  Loại nguy cơ vật lý
                  <select
                    value={hazard}
                    required
                    disabled={busy}
                    onChange={(e) => {
                      setHazard(e.target.value);
                      setKey(crypto.randomUUID());
                    }}
                  >
                    <option value="">Chọn loại nguy cơ</option>
                    {Object.entries(hazardNames).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="check-filter">
                  <input
                    type="checkbox"
                    checked={immediate}
                    disabled={busy}
                    onChange={(e) => {
                      setImmediate(e.target.checked);
                      setKey(crypto.randomUUID());
                    }}
                  />{" "}
                  Nguy cơ đang xảy ra, cần xử lý ngay
                </label>
                {immediate && (
                  <p className="message error">
                    Liên hệ ngay đầu mối trực hoặc bảo vệ tại cơ sở. Gửi hồ sơ
                    để lưu dấu vết xử lý.
                  </p>
                )}
              </>
            )}
            <ReportFields
              noun={labels.noun}
              value={form}
              catalog={catalog}
              prefix="new"
              disabled={busy}
              activeAssetsOnly={prefix === "g01"}
              change={(v) => {
                setForm(v);
                setKey(crypto.randomUUID());
              }}
            />
            {university && (
              <label>
                Mức ưu tiên đề xuất
                <select
                  value={proposedPriority}
                  disabled={busy}
                  onChange={(event) => {
                    setProposedPriority(event.target.value);
                    setKey(crypto.randomUUID());
                  }}
                >
                  {Object.entries(priorities).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <ActionButton
              action="create"
              pending={busy}
              type="submit"
              className="button primary"
              disabled={busy}
            >
              {labels.submit}
            </ActionButton>
          </form>
        </section>
      )}
      <div className="work-grid g01-grid">
        <section
          className="panel case-list-panel"
          ref={listPanel}
          hidden={
            usesCaseLayout &&
            (!!selected || showCreate || workspaceTab !== "cases")
          }
        >
          <div className="section-heading">
            <h2 ref={listHeading} tabIndex={-1}>
              Danh sách hồ sơ <span className="muted-count">{total}</span>
            </h2>
            {mine && <small>Cần bạn thao tác</small>}
            {catalog?.canAssignBudgetApprover && (
              <button
                type="button"
                className="button secondary"
                aria-pressed={bucket === "budget_assignment"}
                onClick={() =>
                  selectBucket(
                    bucket === "budget_assignment"
                      ? "all"
                      : "budget_assignment",
                  )
                }
              >
                Cần chỉ định người duyệt
              </button>
            )}
          </div>
          <form
            className="filters"
            hidden={
              usesCaseLayout &&
              (!!selected || showCreate || workspaceTab !== "cases")
            }
            onSubmit={(e) => {
              e.preventDefault();
              setPage(1);
              setSearch(q);
            }}
          >
            <div className="filter-search">
              <label>
                Tìm hồ sơ
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Mã, tiêu đề hoặc mô tả"
                  maxLength={160}
                />
              </label>
              <button className="button secondary" type="submit">
                {usesCaseLayout && <IconSearch size={17} aria-hidden="true" />}
                Tìm kiếm
              </button>
              {usesCaseLayout && (
                <button
                  type="button"
                  className="button secondary mobile-filter-toggle"
                  aria-label="Bộ lọc hồ sơ"
                  aria-expanded={filtersExpanded}
                  aria-controls={`case-filters-${prefix}`}
                  onClick={() => setFiltersExpanded((v) => !v)}
                >
                  <IconAdjustmentsHorizontal size={17} aria-hidden="true" />
                  Bộ lọc
                </button>
              )}
            </div>
            <div
              id={`case-filters-${prefix}`}
              className={`filter-options ${filtersExpanded ? "expanded" : ""}`}
            >
              <label>
                Trạng thái
                <select
                  aria-label="Trạng thái"
                  value={status}
                  onChange={(e) => {
                    setStatus(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Tất cả trạng thái</option>
                  {Object.entries(statusNames)
                    .filter(([k]) => k !== "budget_review" || prefix === "g01")
                    .map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                </select>
              </label>
              <label className="check-filter">
                <input
                  type="checkbox"
                  checked={mine}
                  onChange={(e) => {
                    setMine(e.target.checked);
                    setPage(1);
                  }}
                />
                Công việc của tôi
              </label>
              <label className="check-filter">
                <input
                  type="checkbox"
                  checked={archived}
                  onChange={(e) => {
                    setArchived(e.target.checked);
                    setMine(false);
                    setBucket("all");
                    setPage(1);
                  }}
                />
                Hồ sơ kiểm thử / lưu trữ
              </label>
              <RefreshButton
                label="Làm mới hồ sơ"
                busy={refreshing}
                data-list-refresh
                disabled={busy || loading}
                onClick={() => {
                  if (confirmCaseRefresh(caseViews[prefix]!, selected))
                    void refresh(true);
                }}
              />
              <button
                className="button secondary"
                type="button"
                disabled={!hasFilters}
                onClick={clearFilters}
              >
                Bỏ bộ lọc
              </button>
            </div>
          </form>
          {!loading && !listError && (
            <p
              className="filter-summary"
              hidden={
                usesCaseLayout &&
                (!!selected || showCreate || workspaceTab !== "cases")
              }
              aria-live="polite"
              aria-atomic="true"
              role="status"
              aria-label="Bộ lọc đang áp dụng"
            >
              Đang xem: {appliedFilters}. {total} hồ sơ phù hợp · Trang {page} /{" "}
              {Math.max(1, Math.ceil(total / 25))}.
            </p>
          )}
          {loading ? (
            <div className="workspace-loading" role="status">
              Đang tải hồ sơ…
            </div>
          ) : listError ? (
            <div className="empty">
              <h3>Chưa tải được danh sách hồ sơ</h3>
              <p>
                Kiểm tra thông báo lỗi rồi làm mới. Các bộ lọc của bạn vẫn được
                giữ.
              </p>
              <button
                type="button"
                className="button secondary"
                onClick={() => void loadList().catch(() => {})}
              >
                Thử tải lại danh sách
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="empty">
              <h3>
                {mine
                  ? "Chưa có việc cần bạn thao tác"
                  : "Chưa có hồ sơ phù hợp"}
              </h3>
              <p>
                {catalog?.canCreate
                  ? "Báo sự cố mới hoặc điều chỉnh bộ lọc."
                  : "Công việc được giao sẽ xuất hiện tại đây."}
              </p>
              {usesCaseLayout && mine && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={clearFilters}
                >
                  Xem tất cả hồ sơ
                </button>
              )}
            </div>
          ) : (
            <ul className="task-list">
              {usesCaseLayout && (
                <li className="case-list-columns" aria-hidden="true">
                  <span>Hồ sơ / Địa điểm</span>
                  <span>Trạng thái</span>
                  <span>Người phụ trách</span>
                  <span>Thời hạn</span>
                  <span />
                </li>
              )}
              {items.map((c) => {
                const responseDeadline =
                  university &&
                  c.status !== "closed" &&
                  !c.firstResponseAt &&
                  c.responseDueAt
                    ? c.responseDueAt
                    : null;
                const deadline = responseDeadline || c.dueAt;
                const overdue =
                  !!deadline &&
                  c.status !== "closed" &&
                  ((responseFilter && !!responseDeadline) ||
                    Date.parse(deadline) < Date.now());
                const RowStatusIcon =
                  c.syncStatus === "ready"
                    ? statusIcons[c.status] || IconClock
                    : IconClock;
                return (
                  <li key={c.id}>
                    <button
                      className={`task-row ${selected === c.id ? "selected" : ""}`}
                      aria-current={selected === c.id ? "true" : undefined}
                      onClick={() => chooseCase(c.id)}
                    >
                      <span className="task-copy">
                        <small>
                          {c.code} ·{" "}
                          {catalog?.rooms.find((r) => r.id === c.roomId)?.name}
                        </small>
                        <strong>{c.title}</strong>
                        <small
                          className={
                            usesCaseLayout ? "row-date-legacy" : undefined
                          }
                        >
                          {c.dueAt
                            ? `Hạn: ${date(c.dueAt)}`
                            : `Tạo: ${date(c.createdAt)}`}
                        </small>
                      </span>
                      <span
                        className={`status case-status ${c.syncStatus !== "ready" ? "needs_reconciliation" : c.status === "closed" ? "completed" : c.status}`}
                      >
                        <RowStatusIcon size={14} aria-hidden="true" />
                        {c.syncStatus === "ready"
                          ? c.requiresBudgetApprover
                            ? "Chờ chỉ định người duyệt"
                            : statusNames[c.status]
                          : "Đang xác nhận"}
                      </span>
                      {usesCaseLayout && (
                        <>
                          <span className="row-owner">
                            <small>Phụ trách</small>
                            {c.status === "closed"
                              ? "Đã hoàn tất"
                              : c.status === "supplement"
                                ? name(c.reporterId)
                                : !c.requiresBudgetApprover &&
                                    ["acceptance", "budget_review"].includes(
                                      c.status,
                                    )
                                  ? name(c.approverId)
                                  : ["assigned", "in_progress"].includes(
                                        c.status,
                                      )
                                    ? c.technicianId
                                      ? name(c.technicianId)
                                      : catalog?.teams.find(
                                          (t) => t.id === c.teamId,
                                        )?.name || "Chưa giao"
                                    : c.coordinatorId
                                      ? name(c.coordinatorId)
                                      : catalog?.intakeTeams?.find(
                                          (team) => team.id === c.intakeTeamId,
                                        )?.name ||
                                        (c.intakeTeamId
                                          ? "Chờ tiếp nhận"
                                          : "Chưa giao")}
                          </span>
                          <span
                            className={`row-due${overdue ? " overdue" : ""}${responseDeadline ? " response-deadline" : ""}`}
                          >
                            <small>
                              {responseDeadline
                                ? "Hạn phản hồi"
                                : c.dueAt
                                  ? "Hạn hoàn thành"
                                  : "Ngày tạo"}
                            </small>
                            <time dateTime={deadline || c.createdAt}>
                              {date(deadline || c.createdAt)}
                            </time>
                          </span>
                          <IconChevronRight
                            className="row-arrow"
                            size={18}
                            aria-hidden="true"
                          />
                        </>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {total > 25 && (
            <div className="pagination">
              <button
                className="button secondary"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Trang trước
              </button>
              <span>
                Trang {page} / {Math.ceil(total / 25)}
              </span>
              <button
                className="button secondary"
                disabled={page * 25 >= total}
                onClick={() => setPage((p) => p + 1)}
              >
                Trang sau
              </button>
            </div>
          )}
        </section>
        <section
          className="panel case-detail-panel"
          ref={detailPanel}
          hidden={usesCaseLayout && !selected}
        >
          <div className="section-heading">
            <h2>Chi tiết hồ sơ</h2>
            {selected && (
              <div className="detail-tools">
                <RefreshButton
                  label="Làm mới hồ sơ"
                  busyLabel="Đang làm mới hồ sơ…"
                  busy={refreshing}
                  disabled={busy || loading || evidenceUploading}
                  onClick={() => {
                    if (confirmCaseRefresh(caseViews[prefix]!, selected))
                      void refresh(true);
                  }}
                />
                <button
                  type="button"
                  className="button secondary case-list-return"
                  aria-label="Về danh sách hồ sơ"
                  onClick={() => navigate(caseViews[prefix]!)}
                >
                  {usesCaseLayout && (
                    <IconArrowLeft size={17} aria-hidden="true" />
                  )}
                  Về danh sách
                </button>
              </div>
            )}
          </div>
          {!detail ? (
            <div
              className={
                selected && !detailError ? "workspace-loading" : "detail-empty"
              }
            >
              <p>
                {detailError
                  ? "Chưa mở được hồ sơ. Thử làm mới hoặc về danh sách để chọn hồ sơ khác."
                  : selected
                    ? "Đang tải chi tiết…"
                    : "Chọn hồ sơ để xem bước tiếp theo và lịch sử."}
              </p>
              {detailError && <p role="alert">{detailError}</p>}
            </div>
          ) : (
            <div className="details case-detail" ref={detailSurface}>
              {detailError && (
                <p role="alert" className="message error case-read-error">
                  Chưa đọc được trạng thái mới. Nội dung đang nhập vẫn được giữ
                  và có thể tiếp tục soạn; hãy Làm mới hồ sơ để kiểm tra trước
                  khi gửi. {detailError}
                </p>
              )}
              {revisionChanged && (
                <p role="alert" className="message error">
                  Hồ sơ có phiên bản mới. Nội dung bạn đang nhập vẫn được giữ;
                  hãy chọn Làm mới hồ sơ để xem thay đổi và xác nhận bỏ nội dung
                  chưa lưu.
                </p>
              )}
              <span
                className={`status case-status ${detail.item.status === "closed" ? "completed" : detail.item.status}`}
              >
                <DetailStatusIcon size={14} aria-hidden="true" />
                {statusNames[detail.item.status]}
              </span>
              <span className="case-code">{detail.item.code}</span>
              {detail.item.technicalFixture && (
                <p className="message">
                  Hồ sơ kiểm thử kỹ thuật · Không tính vào số liệu công việc vận
                  hành.
                </p>
              )}
              {detail.item.archivedAt && (
                <p className="message">
                  Hồ sơ lưu trữ · Chỉ xem lịch sử, không xử lý tiếp.
                </p>
              )}
              {detail.item.priority && (
                <span
                  className={`priority-chip priority-${detail.item.priority}`}
                >
                  <IconAlertTriangle size={14} aria-hidden="true" /> Ưu tiên{" "}
                  {priorities[detail.item.priority]}
                </span>
              )}
              <h3 ref={detailHeading} tabIndex={-1}>
                {detail.item.title}
              </h3>
              <div
                className="next-step"
                data-sync={detail.item.syncStatus}
                data-task-state={taskState}
              >
                {usesCaseLayout && (
                  <span className="next-step-symbol" aria-hidden="true">
                    <NextStepIcon size={27} />
                  </span>
                )}
                <div role="status">
                  <span className="section-kicker">
                    {
                      {
                        action: "Cần bạn thực hiện",
                        waiting: "Bạn đang theo dõi",
                        syncing: "Đang chuyển bước",
                        cancelled: "Cần kiểm tra hồ sơ",
                        finished: "Đã kết thúc",
                      }[taskState]
                    }
                  </span>
                  <p>{visualNextStep}</p>
                  {(taskState === "action" || taskState === "waiting") && (
                    <dl className="next-facts">
                      <div>
                        <dt>Phụ trách</dt>
                        <dd>{nextOwner}</dd>
                      </div>
                      <div>
                        <dt>{nextDeadlineLabel}</dt>
                        <dd
                          className={
                            nextDeadline &&
                            Date.parse(nextDeadline) < Date.now()
                              ? "overdue"
                              : undefined
                          }
                        >
                          {nextDeadline ? (
                            <time dateTime={nextDeadline}>
                              {date(nextDeadline)}
                            </time>
                          ) : (
                            "Chưa đặt hạn"
                          )}
                        </dd>
                      </div>
                    </dl>
                  )}
                </div>
                {canJumpToTask && (
                  <button
                    className="button primary"
                    type="button"
                    onClick={focusTask}
                    disabled={busy || refreshing || evidenceUploading}
                  >
                    {taskLinkLabel}{" "}
                    <IconArrowDown size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              <p className="case-description">{detail.item.description}</p>
              {caseContext}
              {usesCaseLayout &&
                (!detail.item.outcome ||
                  detail.item.outcome === "resolved") && (
                  <CaseProgress
                    key={`journey-${detail.item.id}`}
                    owner={nextOwner ?? undefined}
                    status={detail.item.status}
                    pending={busy || detail.item.syncStatus !== "ready"}
                  />
                )}
              <dl
                id={`case-facts-${prefix}`}
                className={`case-facts ${usesCaseLayout && !factsExpanded ? "compact-facts" : ""}`}
              >
                <div className="secondary-fact">
                  <dt>Người báo</dt>
                  <dd>{name(detail.item.reporterId)}</dd>
                </div>
                <div>
                  <dt>
                    {usesCaseLayout && (
                      <IconBuilding size={16} aria-hidden="true" />
                    )}
                    Phòng / thiết bị
                  </dt>
                  <dd>
                    {catalog?.rooms.find(
                      (room) => room.id === detail.item.roomId,
                    )?.name || detail.item.roomId}{" "}
                    /{" "}
                    {catalog?.assets.find((a) => a.id === detail.item.assetId)
                      ?.name ||
                      (
                        {
                          AC: "Điều hòa",
                          PROJECTOR: "Máy chiếu",
                          PC_AUDIO: "Máy tính & loa",
                        } as Record<string, string>
                      )[detail.item.equipmentType || ""] ||
                      "Chưa xác định thiết bị"}
                  </dd>
                </div>
                <div className="secondary-fact">
                  <dt>Điều phối</dt>
                  <dd>
                    {detail.item.coordinatorId
                      ? name(detail.item.coordinatorId)
                      : catalog?.intakeTeams?.find(
                          (team) => team.id === detail.item.intakeTeamId,
                        )?.name || "Chờ tổ tiếp nhận"}
                  </dd>
                </div>
                <div>
                  <dt>
                    {usesCaseLayout && (
                      <IconUserCheck size={16} aria-hidden="true" />
                    )}
                    Người / nhóm xử lý
                  </dt>
                  <dd>
                    {detail.item.technicianId
                      ? name(detail.item.technicianId)
                      : catalog?.teams.find((t) => t.id === detail.item.teamId)
                          ?.name || "Chưa giao"}
                  </dd>
                </div>
                <div>
                  <dt>
                    {usesCaseLayout && (
                      <IconClock size={16} aria-hidden="true" />
                    )}
                    Hạn hoàn thành
                  </dt>
                  <dd
                    className={
                      resolutionDue &&
                      new Date(resolutionDue) < new Date() &&
                      detail.item.status !== "closed"
                        ? "overdue"
                        : ""
                    }
                  >
                    {resolutionDue
                      ? date(resolutionDue)
                      : detail.item.sla?.paused
                        ? "Đang tạm dừng SLA"
                        : "Chưa đặt hạn"}
                  </dd>
                </div>
                <div>
                  <dt>
                    {usesCaseLayout && (
                      <IconClipboardCheck size={16} aria-hidden="true" />
                    )}
                    Nghiệm thu
                  </dt>
                  <dd>{name(detail.item.approverId)}</dd>
                </div>
                <div className="secondary-fact">
                  <dt>Tạo lúc</dt>
                  <dd>{date(detail.item.createdAt)}</dd>
                </div>
              </dl>
              {usesCaseLayout && (
                <button
                  className="text-button facts-toggle"
                  type="button"
                  aria-expanded={factsExpanded}
                  aria-controls={`case-facts-${prefix}`}
                  onClick={() => setFactsExpanded((v) => !v)}
                >
                  {factsExpanded ? "Thu gọn thông tin" : "Thông tin khác"}
                  <IconChevronRight size={15} aria-hidden="true" />
                </button>
              )}
              <div className="case-workspace-body">
                <section
                  className="case-task-column"
                  aria-label="Thao tác hồ sơ"
                  ref={taskColumn}
                >
                  {detail.item.syncStatus !== "ready" ? (
                    <p className="message pending-confirmation" role="status">
                      {cancelledSync
                        ? "Yêu cầu quy trình đã huỷ do quyền của người gửi thay đổi. Hồ sơ được giữ để điều phối kiểm tra."
                        : "Yêu cầu đã được lưu. Hệ thống đang xác nhận kết quả và sẽ tự mở lại thao tác khi sẵn sàng. Hãy giữ nguyên hồ sơ, không gửi lại."}
                    </p>
                  ) : (
                    catalog && (
                      <ActionFeedback.Provider
                        value={{
                          pending: pendingAction,
                          completed: completedAction,
                        }}
                      >
                        <Actions
                          key={`${detail.item.id}:${detail.item.revision}:${discardGeneration}`}
                          item={detail.item}
                          catalog={catalog}
                          busy={busy || refreshing || evidenceUploading}
                          blocked={!!detailError || revisionChanged}
                          act={act}
                          evidenceReady={evidenceReady}
                          prefix={prefix}
                          notice={notice}
                          duplicates={detail.duplicateCandidates || []}
                        />
                      </ActionFeedback.Provider>
                    )
                  )}
                </section>
                <section
                  className="case-context-column"
                  aria-label="Nội dung và bằng chứng"
                >
                  {detail.item.sla && <SlaFacts sla={detail.item.sla} />}
                  {prefix === "g01" &&
                    detail.item.adapter === "facility-v3" && (
                      <CaseUsagePanel
                        key={`impact-${detail.item.id}:${detail.item.revision}:${discardGeneration}`}
                        request={request}
                        caseId={detail.item.id}
                        assetId={detail.item.assetId}
                        owners={(catalog?.people ?? []).filter(
                          (person) =>
                            (person.id === detail.item.coordinatorId &&
                              person.roles.includes("coordinator")) ||
                            (person.id === detail.item.technicianId &&
                              person.roles.includes("technician")),
                        )}
                        disabled={
                          busy ||
                          refreshing ||
                          evidenceUploading ||
                          !!detailError ||
                          revisionChanged
                        }
                        act={act}
                        onDenied={clearDeniedSnapshot}
                        name={name}
                      />
                    )}
                  {detail.item.facilityWork?.costs && (
                    <CostFacts costs={detail.item.facilityWork.costs} />
                  )}
                  {detail.item.facilityWork && (
                    <section
                      className="case-facts"
                      aria-label="Chẩn đoán và tiến độ"
                    >
                      {detail.item.priority && (
                        <p>Mức ưu tiên {priorities[detail.item.priority]}.</p>
                      )}
                      {!detail.item.sla && detail.item.responseDueAt && (
                        <p>
                          Hạn phản hồi {date(detail.item.responseDueAt)}.
                          {detail.item.firstResponseAt
                            ? " Đã phản hồi " +
                              date(detail.item.firstResponseAt) +
                              "."
                            : " Chưa phản hồi."}
                        </p>
                      )}
                      {detail.item.facilityWork.mode && (
                        <p>
                          Phương án {repairModes[detail.item.facilityWork.mode]}
                          .
                        </p>
                      )}
                      {detail.item.facilityWork.diagnosis && (
                        <p>Chẩn đoán. {detail.item.facilityWork.diagnosis}</p>
                      )}
                      {detail.item.facilityWork.wait && (
                        <p>
                          {blockers[detail.item.facilityWork.wait.blocker]}.{" "}
                          {detail.item.facilityWork.wait.reason}. Xem lại{" "}
                          {date(detail.item.facilityWork.wait.reviewAt)} ·{" "}
                          {name(detail.item.facilityWork.wait.ownerId)}
                        </p>
                      )}
                      {detail.item.facilityWork.budget && (
                        <p>
                          Dự toán{" "}
                          {new Intl.NumberFormat("vi-VN").format(
                            detail.item.facilityWork.budget.amount,
                          )}{" "}
                          ₫ ·
                          {
                            {
                              requested: " Chờ duyệt",
                              approved: " Đã duyệt",
                              rejected: " Đã từ chối",
                            }[detail.item.facilityWork.budget.status]
                          }
                          . {detail.item.facilityWork.budget.decisionReason}
                        </p>
                      )}
                      {detail.item.facilityWork.acceptance && (
                        <p>
                          Kiểm tra chức năng.{" "}
                          {detail.item.facilityWork.acceptance.functionTest}.
                          Bàn giao cho{" "}
                          {detail.item.facilityWork.acceptance.handoverTo}.{" "}
                          {detail.item.facilityWork.acceptance.note}
                        </p>
                      )}
                    </section>
                  )}

                  {detail.item.measures && (
                    <div className="work-result">
                      <h4>Biện pháp xử lý</h4>
                      <p>{detail.item.measures}</p>
                      <h4>Kết quả</h4>
                      <p>{detail.item.result}</p>
                    </div>
                  )}
                  {prefix === "g01" && detail.item.syncStatus === "ready" && (
                    <CaseEvidenceDownload
                      key={detail.item.id}
                      request={request}
                      caseId={detail.item.id}
                      code={detail.item.code}
                      disabled={
                        busy ||
                        refreshing ||
                        evidenceUploading ||
                        !!detailError ||
                        revisionChanged
                      }
                      onDenied={clearDeniedSnapshot}
                    />
                  )}
                  <Evidence
                    key={`evidence-${detail.item.id}:${detail.item.taskId}:${discardGeneration}`}
                    request={request}
                    caseId={detail.item.id}
                    taskId={detail.item.taskId}
                    prefix={prefix}
                    policy={detail.item.evidencePolicy.submit}
                    onReady={setEvidenceReady}
                    onUploadingChange={setEvidenceUploading}
                    onCaseChanged={() => {
                      if (!actionInFlight.current)
                        void loadDetail(detail.item.id).catch(() => {});
                    }}
                    disabled={
                      busy || refreshing || !!detailError || revisionChanged
                    }
                  />
                </section>
              </div>
              {detail.item.safetyDetails && (
                <section className="case-facts" aria-label="Phân loại nguy cơ">
                  <p>
                    {hazardNames[detail.item.safetyDetails.intake.category]} ·{" "}
                    {detail.item.safetyDetails.intake.immediate
                      ? "Người báo đánh dấu khẩn"
                      : "Theo quy trình tiếp nhận"}
                  </p>
                  {detail.item.safetyDetails.triage && (
                    <p>
                      {severityNames[detail.item.safetyDetails.triage.severity]}
                      . {detail.item.safetyDetails.triage.containment}
                    </p>
                  )}
                </section>
              )}
              {detail.item.canReadInternalNotes && (
                <SafetyNotes
                  key={detail.item.id}
                  caseId={detail.item.id}
                  request={request}
                />
              )}
              {detail.item.relatedCase && (
                <p>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => chooseCase(detail.item.relatedCase!.id)}
                  >
                    Xem hồ sơ liên quan {detail.item.relatedCase.code}
                  </button>
                </p>
              )}
              {university &&
                catalog?.canCreate &&
                detail.item.outcome === "resolved" && (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      if (!navigate(caseViews[prefix]!, null)) return;
                      setRecurrence({
                        id: detail.item.id,
                        code: detail.item.code,
                      });
                      setForm({
                        ...initial,
                        roomId: detail.item.roomId,
                        assetId: detail.item.assetId || "",
                        equipmentType: detail.item.equipmentType || "",
                      });
                      setKey(crypto.randomUUID());
                      setWorkspaceTab("cases");
                      setShowCreate(true);
                    }}
                  >
                    Báo tái phát
                  </button>
                )}
              {detail.item.closedAt && (
                <p className="closure">
                  {detail.item.outcome
                    ? outcomes[detail.item.outcome]
                    : "Đã đóng"}{" "}
                  lúc {date(detail.item.closedAt)} · Quyết định bởi{" "}
                  {name(detail.item.decisionBy)}
                </p>
              )}
              {catalog?.canAudit && (
                <AccessLog
                  key={`access-log-${detail.item.id}`}
                  request={request}
                  caseId={detail.item.id}
                />
              )}
              <h3 className="timeline-title">Lịch sử xử lý</h3>
              {timeline.length > 3 && (
                <div className="timeline-controls">
                  <span>
                    {historyExpanded
                      ? `${timeline.length} hoạt động`
                      : "3 hoạt động gần nhất"}
                  </span>
                  <button
                    type="button"
                    className="text-button"
                    aria-expanded={historyExpanded}
                    aria-controls={`case-timeline-${prefix}`}
                    onClick={() => setHistoryExpanded((value) => !value)}
                  >
                    {historyExpanded
                      ? "Thu gọn lịch sử"
                      : `Xem toàn bộ lịch sử (${timeline.length})`}
                    <IconChevronRight size={16} aria-hidden="true" />
                  </button>
                </div>
              )}
              <ol className="timeline" id={`case-timeline-${prefix}`}>
                {(historyExpanded ? timeline : timeline.slice(-3)).map((e) => {
                  const EventIcon = e.action.includes("evidence")
                    ? IconPhoto
                    : e.action === "assign"
                      ? IconUserCheck
                      : e.action.includes("return")
                        ? IconAlertTriangle
                        : e.action === "approve"
                          ? IconFlagCheck
                          : IconCheck;
                  return (
                    <li key={e.id}>
                      {usesCaseLayout && (
                        <span className="timeline-icon" aria-hidden="true">
                          <EventIcon size={16} />
                        </span>
                      )}
                      <strong>
                        {e.action === "evidence_scanned"
                          ? {
                              clean: "Bằng chứng đã quét an toàn",
                              infected: "Bằng chứng bị cách ly",
                              error: "Sẽ quét lại bằng chứng",
                            }[e.details.scanStatus || ""] ||
                            actionNames[e.action]
                          : actionNames[e.action] || e.action}
                      </strong>
                      <small>
                        {e.actorName} · {date(e.createdAt)}
                      </small>
                      {e.action !== "action_requested" &&
                        !e.action.startsWith("evidence_") && (
                          <span className="timeline-transition">
                            {e.fromStatus && e.fromStatus !== e.toStatus && (
                              <>
                                <span>{statusNames[e.fromStatus]}</span>
                                <IconArrowRight size={13} aria-hidden="true" />
                              </>
                            )}
                            <span>{statusNames[e.toStatus]}</span>
                          </span>
                        )}
                      {e.details.reason && (
                        <p className="timeline-reason">
                          <IconAlertTriangle size={14} aria-hidden="true" />
                          {e.details.reason}
                        </p>
                      )}
                      {Object.entries(e.details).some(
                        ([k, v]) =>
                          v &&
                          [
                            "description",
                            "measures",
                            "result",
                            "dueAt",
                            "technicianId",
                            "teamId",
                            "approverId",
                          ].includes(k),
                      ) && (
                        <details
                          className="timeline-details"
                          open={!usesCaseLayout}
                        >
                          <summary>Chi tiết</summary>
                          {Object.entries(e.details)
                            .filter(
                              ([k, v]) =>
                                v &&
                                [
                                  "description",
                                  "measures",
                                  "result",
                                  "dueAt",
                                  "technicianId",
                                  "teamId",
                                  "approverId",
                                ].includes(k),
                            )
                            .map(([k, v]) => (
                              <p key={k}>
                                <b>
                                  {
                                    {
                                      reason: "Lý do",
                                      description: "Mô tả",
                                      measures: "Biện pháp",
                                      result: "Kết quả",
                                      dueAt: "Hạn hoàn thành",
                                      technicianId: "Người xử lý",
                                      teamId: "Nhóm xử lý",
                                      approverId: "Người nghiệm thu",
                                    }[k]
                                  }
                                  :
                                </b>{" "}
                                {k === "dueAt"
                                  ? date(v!)
                                  : k.endsWith("Id")
                                    ? k === "teamId"
                                      ? catalog?.teams.find((t) => t.id === v)
                                          ?.name || v
                                      : name(v)
                                    : v}
                              </p>
                            ))}
                        </details>
                      )}
                    </li>
                  );
                })}
              </ol>
              <details className="technical-details">
                <summary>Thông tin phiên bản và liên kết quy trình</summary>
                <dl>
                  <div>
                    <dt>Gói / schema / workflow</dt>
                    <dd>
                      {detail.item.packageVersion} / {detail.item.schemaVersion}{" "}
                      / {detail.item.workflowVersion}
                    </dd>
                  </div>
                  <div>
                    <dt>Process / definition / task</dt>
                    <dd className="mono">
                      {detail.item.processId || "Chờ đồng bộ"}
                      <br />
                      {detail.item.definitionId}
                      <br />
                      {detail.item.taskId || "Đã kết thúc"} (
                      {detail.item.taskKey || "end"})
                    </dd>
                  </div>
                  <div>
                    <dt>Revision</dt>
                    <dd>{detail.item.revision}</dd>
                  </div>
                </dl>
              </details>
            </div>
          )}
        </section>
      </div>
      {detail && canJumpToTask && (
        <div className="mobile-case-dock" hidden={taskVisible}>
          <span>
            <strong>{visualNextStep}</strong>
            <small>{nextOwner}</small>
          </span>
          <button
            type="button"
            className="button primary"
            onClick={focusTask}
            disabled={busy || refreshing || evidenceUploading}
          >
            <IconArrowDown size={16} aria-hidden="true" /> {taskLinkLabel}
          </button>
        </div>
      )}
    </div>
  );
}
export function ReportFields({
  value,
  catalog,
  prefix,
  change,
  disabled,
  activeAssetsOnly,
  noun = "sự cố",
}: {
  value: typeof initial;
  catalog: Catalog;
  prefix: string;
  change: (v: typeof initial) => void;
  disabled: boolean;
  activeAssetsOnly: boolean;
  noun?: string;
}) {
  const [roomQuery, setRoomQuery] = useState("");
  const [includeLegacyRooms, setIncludeLegacyRooms] = useState(false);
  const selectedRoom = catalog.rooms.find((room) => room.id === value.roomId);
  const [campus, setCampus] = useState(selectedRoom?.building || "");
  const [floor, setFloor] = useState(selectedRoom?.floorLabel || "");
  const hasSourceRooms = catalog.rooms.some((r) => r.source === "room.txt");
  const reporterRooms = catalog.rooms.filter(
    (room) =>
      !hasSourceRooms || room.source === "room.txt" || room.id === value.roomId,
  );
  const campuses = [
    ...new Set(reporterRooms.map((room) => room.building).filter(Boolean)),
  ].sort((a, b) => a!.localeCompare(b!, "vi"));
  const floors = [
    ...new Set(
      reporterRooms
        .filter((room) => room.building === campus)
        .map((room) => room.floorLabel)
        .filter(Boolean),
    ),
  ].sort((a, b) => a!.localeCompare(b!, "vi", { numeric: true }));
  const reporterFloorRooms = reporterRooms.filter(
    (room) => room.building === campus && room.floorLabel === floor,
  );
  useEffect(() => {
    const room = catalog.rooms.find(
      (candidate) => candidate.id === value.roomId,
    );
    if (room) {
      setCampus(room.building || "");
      setFloor(room.floorLabel || "");
    } else if (!value.roomId) {
      setCampus("");
      setFloor("");
    }
  }, [value.roomId]);
  const normalized = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/đ/g, "d")
      .trim();
  const filteredRooms = catalog.rooms.filter(
    (r) =>
      (!hasSourceRooms || includeLegacyRooms || r.source === "room.txt") &&
      normalized(
        [r.id, r.code, r.name, r.building, r.floorLabel].join(" "),
      ).includes(normalized(roomQuery)),
  );
  const roomAssets = catalog.assets.filter(
    (asset) => asset.room_id === value.roomId,
  );
  const selectedRetired =
    activeAssetsOnly &&
    roomAssets.some(
      (asset) => asset.id === value.assetId && asset.state === "retired",
    );
  const retiredHint = prefix + "-retired-asset";
  return (
    <fieldset disabled={disabled} className="report-fields">
      <div className="field-pair">
        <div>
          {activeAssetsOnly ? (
            <>
              <label htmlFor={`${prefix}-campus`}>Campus</label>
              <select
                id={`${prefix}-campus`}
                aria-label="Campus"
                required
                value={campus}
                onChange={(e) => {
                  setCampus(e.target.value);
                  setFloor("");
                  change({
                    ...value,
                    roomId: "",
                    assetId: "",
                    equipmentType: "",
                  });
                }}
              >
                <option value="">Chọn campus</option>
                {campuses.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <label htmlFor={`${prefix}-floor`}>Tầng</label>
              <select
                id={`${prefix}-floor`}
                aria-label="Tầng"
                required
                disabled={!campus}
                value={floor}
                onChange={(e) => {
                  setFloor(e.target.value);
                  change({
                    ...value,
                    roomId: "",
                    assetId: "",
                    equipmentType: "",
                  });
                }}
              >
                <option value="">Chọn tầng</option>
                {floors.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <label htmlFor={`${prefix}-room`}>Phòng</label>
              <select
                id={`${prefix}-room`}
                aria-label="Phòng"
                required
                disabled={!floor}
                value={value.roomId}
                onChange={(e) =>
                  change({
                    ...value,
                    roomId: e.target.value,
                    assetId: "",
                    equipmentType: "",
                  })
                }
              >
                <option value="">Chọn phòng</option>
                {reporterFloorRooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.code || r.id}
                    {r.name !== (r.code || r.id) ? ` · ${r.name}` : ""}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <>
              <label htmlFor={`${prefix}-room-query`}>Tìm phòng</label>
              <input
                id={`${prefix}-room-query`}
                type="search"
                placeholder="Nhập mã hoặc tên phòng…"
                value={roomQuery}
                onChange={(e) => setRoomQuery(e.target.value)}
              />
              {hasSourceRooms && (
                <label>
                  <input
                    type="checkbox"
                    checked={includeLegacyRooms}
                    onChange={(e) => setIncludeLegacyRooms(e.target.checked)}
                  />{" "}
                  Gồm phòng demo/lịch sử
                </label>
              )}
              <label htmlFor={`${prefix}-room`}>Phòng</label>
              <select
                id={`${prefix}-room`}
                aria-label="Phòng"
                required
                value={value.roomId}
                onChange={(e) =>
                  change({
                    ...value,
                    roomId: e.target.value,
                    assetId: "",
                    equipmentType: "",
                  })
                }
              >
                <option value="">Chọn phòng</option>
                {catalog.rooms
                  .filter(
                    (r) => r.id === value.roomId || filteredRooms.includes(r),
                  )
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.code || r.id}
                      {r.name !== (r.code || r.id) ? ` · ${r.name}` : ""}
                      {r.floorLabel ? ` · Tầng ${r.floorLabel}` : ""}
                    </option>
                  ))}
              </select>
              {filteredRooms.length === 0 && (
                <p role="status">Không tìm thấy phòng phù hợp.</p>
              )}
            </>
          )}
        </div>
        {!activeAssetsOnly && (
          <div>
            {activeAssetsOnly && (
              <>
                <label htmlFor={`${prefix}-equipment`}>Thiết bị</label>
                <select
                  id={`${prefix}-equipment`}
                  aria-label="Loại thiết bị"
                  value={value.equipmentType}
                  onChange={(e) =>
                    change({
                      ...value,
                      equipmentType: e.target.value,
                      assetId: "",
                    })
                  }
                >
                  <option value="">Chưa xác định / sự cố tại phòng</option>
                  <option value="AC">Điều hòa</option>
                  <option value="PROJECTOR">Máy chiếu</option>
                  <option value="PC_AUDIO">Máy tính &amp; loa</option>
                </select>
              </>
            )}
            <label htmlFor={`${prefix}-asset`}>
              Thiết bị kiểm kê (nếu đã xác định)
            </label>
            <select
              id={`${prefix}-asset`}
              aria-label="Thiết bị"
              aria-describedby={selectedRetired ? retiredHint : undefined}
              value={value.assetId}
              onChange={(e) => change({ ...value, assetId: e.target.value })}
            >
              <option value="">Chưa xác định / sự cố tại phòng</option>
              {roomAssets.map((asset) => {
                const retired = activeAssetsOnly && asset.state === "retired";
                return (
                  <option key={asset.id} value={asset.id} disabled={retired}>
                    {asset.name}
                    {retired ? " · Đã ngừng sử dụng" : ""}
                  </option>
                );
              })}
            </select>
          </div>
        )}
      </div>
      {selectedRetired && (
        <p className="hint" id={retiredHint}>
          Thiết bị đã ngừng sử dụng. Chọn thiết bị khác hoặc báo theo phòng.
        </p>
      )}
      <label htmlFor={`${prefix}-title`}>Tiêu đề {noun}</label>
      <input
        id={`${prefix}-title`}
        placeholder="Mô tả ngắn điều cần xử lý"
        required
        minLength={5}
        maxLength={160}
        value={value.title}
        onChange={(e) => change({ ...value, title: e.target.value })}
      />
      <label htmlFor={`${prefix}-description`}>Mô tả {noun}</label>
      <textarea
        id={`${prefix}-description`}
        placeholder="Hiện tượng, thời điểm bắt đầu và ảnh hưởng bạn quan sát được…"
        required
        minLength={10}
        maxLength={4000}
        rows={4}
        value={value.description}
        onChange={(e) => change({ ...value, description: e.target.value })}
      />
    </fieldset>
  );
}
function Actions({
  evidenceReady,
  prefix,
  item,
  catalog,
  busy,
  blocked,
  act,
  notice,
  duplicates,
}: {
  item: Case;
  catalog: Catalog;
  busy: boolean;
  blocked: boolean;
  evidenceReady: boolean;
  prefix: string;
  notice: string;
  act: (action: string, fields?: Record<string, unknown>) => Promise<void>;
  duplicates: { id: string; code: string; title: string }[];
}) {
  const [reason, setReason] = useState(""),
    [assignment, setAssignment] = useState(""),
    [approver, setApprover] = useState(""),
    [due, setDue] = useState(""),
    [mode, setMode] = useState("internal"),
    [assignmentDirty, setAssignmentDirty] = useState(false);
  const university = prefix === "g01" && isFacilityRouting(item.adapter);
  const estimate = item.facilityWork?.costs?.estimates.at(-1);
  const [measures, setMeasures] = useState(item.measures || ""),
    [result, setResult] = useState(item.result || "");
  const [form, setForm] = useState({
    ...initial,
    title: item.title,
    roomId: item.roomId,
    assetId: item.assetId || "",
    equipmentType: item.equipmentType || "",
    description: item.description,
  });
  useUnsavedChanges(
    !!reason ||
      !!assignment ||
      !!approver ||
      !!due ||
      mode !== "internal" ||
      assignmentDirty ||
      measures !== (item.measures || "") ||
      result !== (item.result || "") ||
      form.title !== item.title ||
      form.roomId !== item.roomId ||
      form.assetId !== (item.assetId || "") ||
      form.equipmentType !== (item.equipmentType || "") ||
      form.description !== item.description,
    { view: caseViews[prefix]!, caseId: item.id },
  );
  const has = (a: string) => item.actions.includes(a);
  const assignmentChanges = [
    { action: "transfer_coordinator", role: null, field: null, current: null },
    {
      action: "reassign_technician",
      role: "technician",
      field: "technicianId",
      current: item.technicianId,
    },
    {
      action: "replace_approver",
      role: "approver",
      field: "approverId",
      current: item.approverId,
    },
  ].filter(({ action }) => has(action));
  if (!item.actions.length)
    return item.status === "closed" || prefix === "g01" ? null : (
      <p className="hint">
        Hồ sơ đang chờ người có trách nhiệm tại bước “{statusNames[item.status]}
        ”.
      </p>
    );
  return (
    <div className="action-panel" role="group" aria-label="Thao tác hồ sơ">
      <button
        type="button"
        className="text-button evidence-jump"
        onClick={() => {
          const node = document.getElementById(`case-evidence-${prefix}`);
          node?.focus({ preventScroll: true });
          node?.scrollIntoView({
            block: "start",
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
              .matches
              ? "auto"
              : "smooth",
          });
        }}
      >
        <IconPhoto size={17} aria-hidden="true" /> Xem hoặc thêm bằng chứng
      </button>
      <h3 id={`case-actions-${prefix}`} tabIndex={-1}>
        {prefix === "g03" && has("approve")
          ? "Nghiệm thu an toàn"
          : item.requiresAction
            ? "Bước tiếp theo"
            : "Thao tác tùy chọn"}
      </h3>
      {item.requiresBudgetApprover && (
        <p className="hint">
          Dự toán cần người duyệt có quyền và hạn mức phù hợp. Điều phối viên
          dùng mục “Đổi người duyệt dự toán” để giao lại.
        </p>
      )}
      {prefix === "g03" && has("approve") && (
        <p className="hint">
          Bạn được phân công nghiệm thu hồ sơ này. Kiểm tra kết quả và bằng
          chứng trước khi phê duyệt hoặc yêu cầu xử lý lại.
        </p>
      )}
      {university &&
        (has("approve_budget") || has("reject_budget")) &&
        item.facilityWork?.budget && (
          <div className="decision-summary" aria-label="Dự toán cần duyệt">
            <span>Dự toán cần duyệt</span>
            <strong>
              {new Intl.NumberFormat("vi-VN").format(
                item.facilityWork.budget.amount,
              )}{" "}
              ₫
            </strong>
            <p>{item.facilityWork.budget.reason}</p>
          </div>
        )}
      {university &&
        estimate &&
        (has("approve_budget") || has("reject_budget")) && (
          <div className="decision-summary" aria-label="Dự toán cần duyệt">
            <span>Dự toán bản {estimate.revision} cần duyệt</span>
            <strong>{amountVnd(estimate.amount)}</strong>
            <p>Phạm vi. {estimate.scope}</p>
            <p>{estimate.reason}</p>
          </div>
        )}
      {university && (
        <FacilityActions
          caseId={item.id}
          actions={item.actions}
          diagnosis={item.facilityWork?.diagnosis}
          versionedCosts={item.adapter === "facility-v3"}
          costs={item.facilityWork?.costs}
          priority={item.priority}
          duplicates={duplicates}
          blocked={busy || blocked}
          act={act}
        />
      )}
      {has("approve") && !university && (
        <ActionButton
          action="approve"
          className="button primary"
          disabled={busy || blocked}
          onClick={() => void act("approve")}
        >
          Phê duyệt và đóng hồ sơ
        </ActionButton>
      )}
      {has("triage_safety") && (
        <SafetyTriage
          caseId={item.id}
          immediate={!!item.safetyDetails?.intake.immediate}
          blocked={busy || blocked}
          act={act}
        />
      )}
      {has("accept") && (
        <ActionButton
          action="accept"
          className="button primary"
          disabled={busy || blocked}
          onClick={() => void act("accept")}
        >
          {prefix === "g03" ? "Tiếp nhận phản ánh" : "Tiếp nhận sự cố"}
        </ActionButton>
      )}
      {(has("return_info") || has("return_work")) && (
        <details className="return-action">
          <summary>
            {has("return_info")
              ? "Thông tin chưa đủ? Yêu cầu bổ sung"
              : "Kết quả chưa đạt? Trả lại xử lý"}
          </summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act(has("return_info") ? "return_info" : "return_work", {
                reason,
              });
            }}
          >
            <label>
              Lý do trả lại
              <textarea
                aria-label="Lý do trả lại"
                required
                minLength={5}
                maxLength={2000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={busy}
              />
            </label>
            <ActionButton
              action={has("return_info") ? "return_info" : "return_work"}
              className="button secondary"
              disabled={busy || blocked}
            >
              {has("return_info") ? "Trả bổ sung" : "Trả lại xử lý"}
            </ActionButton>
          </form>
        </details>
      )}
      {has("resubmit") && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act("resubmit", { ...form, assetId: form.assetId || null });
          }}
        >
          <ReportFields
            noun={caseLabels[prefix as keyof typeof caseLabels]?.noun}
            value={form}
            change={setForm}
            catalog={catalog}
            prefix="supplement"
            disabled={busy}
            activeAssetsOnly={prefix === "g01"}
          />
          <ActionButton
            action="resubmit"
            className="button primary"
            disabled={busy || blocked}
          >
            Bổ sung và gửi lại
          </ActionButton>
        </form>
      )}
      {has("assign") && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const [kind, id] = assignment.split(":");
            void act("assign", {
              technicianId: kind === "person" ? id : null,
              teamId: kind === "team" ? id : null,
              approverId: approver,
              dueAt: new Date(due).toISOString(),
              ...(university ? { repairMode: mode } : {}),
            });
          }}
        >
          <fieldset disabled={busy}>
            <label>
              Người hoặc nhóm xử lý
              <select
                aria-label="Người hoặc nhóm xử lý"
                required
                value={assignment}
                onChange={(e) => setAssignment(e.target.value)}
              >
                <option value="">Chọn người hoặc nhóm</option>
                <optgroup label="Kỹ thuật viên">
                  {catalog.people
                    .filter((p) => p.roles.includes("technician"))
                    .map((p) => (
                      <option key={p.id} value={`person:${p.id}`}>
                        {p.name}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Nhóm">
                  {catalog.teams.map((t) => (
                    <option key={t.id} value={`team:${t.id}`}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            <label>
              Người nghiệm thu
              <select
                aria-label="Người nghiệm thu"
                required
                value={approver}
                onChange={(e) => setApprover(e.target.value)}
              >
                <option value="">Chọn người nghiệm thu</option>
                {catalog.people
                  .filter((p) => p.roles.includes("approver"))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Hạn hoàn thành
              <input
                aria-label="Hạn hoàn thành"
                type="datetime-local"
                required
                value={due}
                onChange={(e) => setDue(e.target.value)}
              />
            </label>

            {university && (
              <label>
                Phương án xử lý
                <select value={mode} onChange={(e) => setMode(e.target.value)}>
                  {Object.entries(repairModes).map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </fieldset>
          <ActionButton
            action="assign"
            className="button primary"
            disabled={busy || blocked}
          >
            Giao xử lý
          </ActionButton>
        </form>
      )}
      {has("claim_intake") && (
        <ActionButton
          action="claim_intake"
          className="button primary"
          disabled={busy || blocked}
          onClick={() => void act("claim_intake")}
        >
          Nhận hồ sơ từ tổ
        </ActionButton>
      )}
      {assignmentChanges.map(({ action, role, field, current }) => (
        <details className="return-action" key={action}>
          <summary>
            {action === "replace_approver" && item.status === "budget_review"
              ? "Đổi người duyệt dự toán"
              : prefix === "g03" && action === "reassign_technician"
                ? "Đổi người xử lý"
                : actionNames[action]}
          </summary>
          <form
            onChange={() => setAssignmentDirty(true)}
            onSubmit={(e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              void act(action, {
                reason: fields.get("reason"),
                ...(field ? { [field]: fields.get("participant") } : {}),
              });
            }}
          >
            <fieldset disabled={busy || blocked}>
              {prefix === "g03" && (
                <p className="hint">
                  Quyền xem sẽ theo phân công mới sau khi hệ thống xác nhận.
                </p>
              )}
              {role && (
                <label>
                  {role === "technician"
                    ? prefix === "g03"
                      ? "Người xử lý mới"
                      : "Kỹ thuật viên mới"
                    : item.status === "budget_review"
                      ? "Người duyệt dự toán mới"
                      : "Người nghiệm thu mới"}
                  <select name="participant" required defaultValue="">
                    <option value="">Chọn người phụ trách</option>
                    {catalog.people
                      .filter(
                        (person) =>
                          person.roles.includes(role) &&
                          person.id !== current &&
                          person.id !==
                            (role === "technician"
                              ? item.approverId
                              : item.technicianId),
                      )
                      .map((person) => (
                        <option value={person.id} key={person.id}>
                          {person.name}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                Lý do đổi người phụ trách
                <textarea
                  name="reason"
                  required
                  minLength={5}
                  maxLength={2000}
                />
              </label>
              <ActionButton
                action={action}
                className="button secondary"
                type="submit"
              >
                {field ? "Xác nhận đổi người" : "Tiếp quản hồ sơ"}
              </ActionButton>
            </fieldset>
          </form>
        </details>
      ))}
      {has("receive") && (
        <ActionButton
          action="receive"
          className="button primary"
          disabled={busy || blocked}
          onClick={() => void act("receive")}
        >
          Nhận xử lý
        </ActionButton>
      )}
      {has("submit") && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const action =
              (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") ||
              "submit";
            void act(action, { measures, result });
          }}
        >
          <label>
            Biện pháp xử lý
            <textarea
              aria-label="Biện pháp xử lý"
              required={!university}
              minLength={university ? undefined : 5}
              maxLength={4000}
              value={measures}
              onChange={(e) => setMeasures(e.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            Kết quả xử lý
            <textarea
              aria-label="Kết quả xử lý"
              required={!university}
              minLength={university ? undefined : 5}
              maxLength={4000}
              value={result}
              onChange={(e) => setResult(e.target.value)}
              disabled={busy}
            />
          </label>
          <div className="action-buttons">
            <ActionButton
              action="save_work"
              className="button secondary"
              type="submit"
              value="save_work"
              aria-describedby={notice ? `work-feedback-${prefix}` : undefined}
              disabled={busy || blocked}
            >
              {university ? "Lưu bản nháp" : "Lưu kết quả"}
            </ActionButton>
            <ActionButton
              action="submit"
              className="button primary"
              type="submit"
              value="submit"
              disabled={
                busy ||
                blocked ||
                !evidenceReady ||
                (university &&
                  (!item.facilityWork?.diagnosis ||
                    measures.trim().length < 5 ||
                    result.trim().length < 5))
              }
            >
              Gửi nghiệm thu
            </ActionButton>
            {notice && (
              <div
                className="message success work-save-feedback"
                role="status"
                id={`work-feedback-${prefix}`}
              >
                {notice}
              </div>
            )}
            {!evidenceReady && (
              <p>
                Cần tải ít nhất một bằng chứng cho lần xử lý này và đợi quét
                sạch để gửi nghiệm thu.
              </p>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
