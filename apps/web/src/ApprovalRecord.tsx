// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { useEffect, useRef, useState } from "react";
import { dateIct, type WorkspaceRequest } from "./FacilityFacts.js";
import { ApiError, isVerifiedAccessDenial } from "./http.js";

type RecordSnapshot = {
  version: number;
  recordedAt: string;
  data: {
    approvalRevision: number;
    approvedAt: string;
    functionPassed: boolean;
    handoverConfirmed: boolean;
  };
};

export function ApprovalRecord({
  request, caseId, canArchive, disabled, onDenied,
}: {
  request: WorkspaceRequest;
  caseId: string;
  canArchive: boolean;
  disabled: boolean;
  onDenied: (error: Error) => void;
}) {
  const [record, setRecord] = useState<RecordSnapshot | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function query(method: "GET" | "POST") {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setRecord(null);
    setMessage("Đang kết nối với Core…");
    try {
      const response = await request<{ record: RecordSnapshot }>(
        `/api/g01/cases/${caseId}/approval-record`, { method, signal: controller.signal },
      );
      if (!controller.signal.aborted) {
        setRecord(response.record);
        setMessage(method === "POST" ? "Đã lưu bản nghiệm thu tại Core." : "Đã đọc bản nghiệm thu từ Core.");
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.code === "APPROVAL_RECORD_NOT_FOUND") {
        setMessage("Hồ sơ này chưa có bản nghiệm thu tại Core.");
      } else if (isVerifiedAccessDenial(error) && !(error as ApiError).code?.startsWith("APPROVAL_RECORD_")) {
        onDenied(error as Error);
      } else {
        setMessage((error as Error).message);
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <section className="case-facts" aria-label="Bản nghiệm thu tại Core" aria-busy={pending}>
      <h4>Bản nghiệm thu tại Core</h4>
      <div className="button-row">
        <button type="button" className="button secondary" disabled={disabled || pending}
          onClick={() => void query("GET")}>Đọc từ Core</button>
        {canArchive && !record && (
          <button type="button" className="button secondary" disabled={disabled || pending}
            onClick={() => void query("POST")}>Lưu bản nghiệm thu</button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {record && (
        <dl>
          <dt>Phiên bản Core</dt><dd>{record.version}</dd>
          <dt>Lần sửa hồ sơ khi nghiệm thu</dt><dd>{record.data.approvalRevision}</dd>
          <dt>SchoolOps ghi nhận nghiệm thu</dt><dd>{dateIct(record.data.approvedAt)}</dd>
          <dt>Core lưu bản nghiệm thu</dt><dd>{dateIct(record.recordedAt)}</dd>
          <dt>Kiểm tra chức năng</dt><dd>{record.data.functionPassed ? "Đạt" : "Chưa đạt"}</dd>
          <dt>Bàn giao</dt><dd>{record.data.handoverConfirmed ? "Đã xác nhận" : "Chưa xác nhận"}</dd>
        </dl>
      )}
    </section>
  );
}
