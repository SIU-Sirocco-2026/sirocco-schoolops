// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { useEffect, useRef, useState } from "react";
import { IconDownload } from "@tabler/icons-react";
import {
  amountVnd,
  estimateStatus,
  type CostLedger,
} from "./FacilityActions.js";
import { saveBlob } from "./Evidence.js";
import { isVerifiedAccessDenial } from "./http.js";

export type WorkspaceRequest = <T>(
  path: string,
  init?: RequestInit,
) => Promise<T>;
export const dateIct = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(value));
export const minutesLabel = (minutes: number) =>
  new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(minutes) +
  " phút";
export const isFacilityRouting = (adapter?: string) =>
  adapter === "facility-v2" || adapter === "facility-v3";

export type Sla = {
  policyRevision: number;
  policyLabel: string;
  responseDueAt: string;
  resolutionDueAt: string | null;
  responseBreachedAt: string | null;
  resolutionBreachedAt: string | null;
  firstResponseAt: string | null;
  finishedAt: string | null;
  paused: boolean;
  responseElapsedMinutes: number;
  resolutionElapsedMinutes: number;
  pausedMinutes: number;
};

export function SlaFacts({ sla }: { sla: Sla }) {
  return (
    <section className="case-facts" aria-label="Mốc thời gian SLA">
      <h4>Mốc thời gian SLA</h4>
      <p className="hint">
        {sla.policyLabel} · bản {sla.policyRevision} · giờ Việt Nam
      </p>
      <dl className="facility-facts-list">
        <div>
          <dt>Hạn phản hồi</dt>
          <dd>{dateIct(sla.responseDueAt)}</dd>
          <dd>
            {sla.firstResponseAt
              ? "Đã phản hồi " + dateIct(sla.firstResponseAt)
              : "Chưa phản hồi"}
          </dd>
          {sla.responseBreachedAt && (
            <dd className="overdue">
              Trễ từ {dateIct(sla.responseBreachedAt)}
            </dd>
          )}
        </div>
        <div>
          <dt>Hạn hoàn thành</dt>
          <dd>
            {sla.resolutionDueAt
              ? dateIct(sla.resolutionDueAt)
              : sla.paused
                ? "Đang tạm dừng"
                : "Chưa có mốc"}
          </dd>
          {sla.finishedAt && <dd>Đã kết thúc {dateIct(sla.finishedAt)}</dd>}
          {sla.resolutionBreachedAt && (
            <dd className="overdue">
              Trễ từ {dateIct(sla.resolutionBreachedAt)}
            </dd>
          )}
        </div>
      </dl>
      <p>
        Phản hồi {minutesLabel(sla.responseElapsedMinutes)} · Xử lý{" "}
        {minutesLabel(sla.resolutionElapsedMinutes)} trong giờ làm việc.
      </p>
      {(sla.paused || sla.pausedMinutes > 0) && (
        <p>
          {sla.paused ? "Đang tạm dừng SLA xử lý" : "Đã tạm dừng"} ·{" "}
          {minutesLabel(sla.pausedMinutes)} trong giờ làm việc.
        </p>
      )}
    </section>
  );
}

export function CostFacts({ costs }: { costs: CostLedger }) {
  const estimate = costs.estimates.at(-1);
  const actual = costs.actuals.at(-1);
  if (!estimate && !actual) return null;
  const needsReapproval =
    estimate?.decision?.status === "approved" &&
    actual &&
    (actual.amount > estimate.amount ||
      (actual.scopeChanged && actual.hash !== estimate.actualHash));
  return (
    <section className="case-facts" aria-label="Chi phí xử lý">
      <h4>Chi phí xử lý</h4>
      {estimate && (
        <p>
          Dự toán bản {estimate.revision} · {amountVnd(estimate.amount)} ·{" "}
          {estimateStatus(estimate)}
        </p>
      )}
      {actual && (
        <p>
          Thực tế bản {actual.revision} · {amountVnd(actual.amount)}
          {actual.scopeChanged ? " · Đổi phạm vi" : ""}
        </p>
      )}
      {needsReapproval && (
        <p role="status">Cần duyệt dự toán mới trước khi gửi nghiệm thu.</p>
      )}
      <details className="report-scope">
        <summary>Lịch sử chi phí</summary>
        <ul className="facility-ledger">
          {costs.estimates
            .slice()
            .reverse()
            .map((entry) => (
              <li key={entry.hash}>
                <strong>
                  Dự toán bản {entry.revision} · {amountVnd(entry.amount)} ·{" "}
                  {estimateStatus(entry)}
                </strong>
                <p>
                  {dateIct(entry.requestedAt)} · {entry.scope}
                </p>
                <p>{entry.reason}</p>
                {entry.decision && <p>Ý kiến duyệt. {entry.decision.reason}</p>}
              </li>
            ))}
          {costs.actuals
            .slice()
            .reverse()
            .map((entry) => (
              <li key={entry.hash}>
                <strong>
                  Thực tế bản {entry.revision} · {amountVnd(entry.amount)}
                </strong>
                <p>
                  {dateIct(entry.recordedAt)} · {entry.reason}
                </p>
                {entry.scopeChanged && <p>Phạm vi thực hiện đã thay đổi.</p>}
              </li>
            ))}
        </ul>
      </details>
    </section>
  );
}

export function CaseEvidenceDownload({
  request,
  caseId,
  code,
  disabled,
  onDenied,
}: {
  request: WorkspaceRequest;
  caseId: string;
  code: string;
  disabled: boolean;
  onDenied: (error: Error) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const downloadController = useRef<AbortController | null>(null);
  useEffect(() => () => downloadController.current?.abort(), []);
  async function download() {
    setBusy(true);
    setMessage("");
    const controller = new AbortController();
    downloadController.current = controller;
    try {
      const archive = await request<unknown>(
        `/api/g01/cases/${caseId}/export`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      saveBlob(
        new Blob([JSON.stringify(archive)], { type: "application/json" }),
        `${code}-evidence.json`,
      );
      setMessage("Đã chuẩn bị gói hồ sơ để tải xuống.");
    } catch (error) {
      if (controller.signal.aborted) return;
      if (isVerifiedAccessDenial(error)) onDenied(error as Error);
      else setMessage((error as Error).message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section className="case-facts" aria-label="Gói hồ sơ">
      <h4>Gói hồ sơ</h4>
      <p className="hint">
        Tải lịch sử xử lý và tệp đã kiểm tra trong phạm vi bạn được xem.
      </p>
      <button
        type="button"
        className="button secondary"
        onClick={() => void download()}
        disabled={busy || disabled}
      >
        <IconDownload size={16} aria-hidden="true" />{" "}
        {busy ? "Đang chuẩn bị gói" : "Tải gói hồ sơ"}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
