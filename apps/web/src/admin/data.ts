// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkspaceRequest } from "../FacilityFacts.js";

export type Queue = { state: string; count: number; oldestSeconds: number; channel?: string };
export type OperationsStatus = {
  asOf: string; databaseBytes: string; queryMs: number; workerAgeSeconds: number | null;
  pool: { total: number; idle: number; waiting: number };
  commands: Queue[]; scans: Queue[]; notifications: Queue[]; alerts: string[]; smtpEnabled: boolean;
};
export type Contact = { id: string; name: string; roles: string[]; email: string; optedIn: boolean; revision: number };
export type PackRevision = { id: string; packId: string; version: string; checksum: string; definitionId: string; active: boolean };
export type PackEvent = { id: string; packId: string; version: string; action: string; errors: string[]; createdAt: string };
export type PackData = { items: PackRevision[]; events: PackEvent[] };
export const alertNames: Record<string, string> = {
  WORKER_STALE: "Dịch vụ xử lý mất nhịp hoặc chưa sẵn sàng",
  WORKFLOW_BACKLOG: "Quy trình đang chờ lâu hoặc bị chặn",
  SCAN_BACKLOG: "Tệp quét bị lỗi hoặc đang chờ lâu",
  NOTIFICATION_BACKLOG: "Thông báo đang chờ lâu hoặc cần đối soát",
  DATABASE_POOL_WAIT: "Có yêu cầu đang chờ kết nối cơ sở dữ liệu",
};
export const stateNames: Record<string, string> = {
  pending: "Đang chờ", processing: "Đang xử lý", retry_wait: "Chờ thử lại", delivered: "Đã gửi",
  dead_letter: "Cần đối soát", done: "Đã đồng bộ", blocked: "Bị chặn", cancelled: "Đã hủy",
  clean: "Đã quét sạch", error: "Lỗi quét", rejected: "Bị từ chối",
};
export const attentionStates = ["pending", "processing", "retry_wait", "blocked", "error", "dead_letter"];
export const pendingCount = (rows: Queue[]) => rows.filter(r => attentionStates.includes(r.state)).reduce((n, r) => n + r.count, 0);
export const waitingTime = (seconds: number) => seconds < 60 ? `${Math.max(0, Math.round(seconds))} giây` : seconds < 3600 ? `${Math.round(seconds / 60)} phút` : `${Math.round(seconds / 3600)} giờ`;
export const dateTime = (value: string) => new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(value));
export function useAdminResource<T>(request: WorkspaceRequest, path: string, revision = 0, poll = false) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const mounted = useRef(false);
  const refresh = useCallback(async () => {
    const ticket = ++generation.current;
    setLoading(true);
    try {
      const result = await request<T>(path);
      if (mounted.current && ticket === generation.current) { setData(result); setError(""); }
    } catch (e) {
      if (mounted.current && ticket === generation.current) { setData(null); setError((e as Error).message); }
    } finally { if (mounted.current && ticket === generation.current) setLoading(false); }
  }, [request, path]);
  const fail = useCallback((message: string) => {
    generation.current++;
    if (mounted.current) { setData(null); setError(message); setLoading(false); }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void refresh();
    const timer = poll ? window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 15000) : null;
    return () => { mounted.current = false; generation.current++; if (timer !== null) window.clearInterval(timer); };
  }, [refresh, revision, poll]);
  return { data, error, loading, refresh, setData, fail };
}
