// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { useState, type FormEvent, type ReactNode } from "react";
import { useUnsavedChanges } from "./unsaved.js";

export const priorities = {
  normal: "Thông thường",
  high: "Cao",
  urgent: "Khẩn",
};
export const repairModes = {
  internal: "Sửa nội bộ",
  funded: "Cần duyệt kinh phí",
  external: "Thuê ngoài",
  warranty: "Bảo hành",
};
export const blockers = {
  materials: "Chờ vật tư",
  warranty: "Chờ bảo hành",
  vendor: "Chờ nhà cung cấp",
  access: "Chờ tiếp cận thiết bị",
};
export const outcomes = {
  resolved: "Đã khắc phục",
  rejected: "Không xác nhận sự cố",
  duplicate: "Trùng hồ sơ",
  withdrawn: "Người báo đã rút",
  dismissed: "Đóng sau xác minh",
};

type Act = (name: string, fields?: Record<string, unknown>) => Promise<void>;
export function FacilityActions({
  caseId,
  actions,
  diagnosis,
  priority,
  duplicates,
  blocked,
  act,
}: {
  caseId: string;
  actions: string[];
  diagnosis?: string;
  priority?: string | null;
  duplicates: { id: string; code: string; title: string }[];
  blocked: boolean;
  act: Act;
}) {
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty, { view: "g01", caseId });
  const has = (action: string) => actions.includes(action);
  const reason = (
    <label>
      Lý do
      <textarea name="reason" required minLength={5} maxLength={2000} />
    </label>
  );
  function form(
    action: string,
    label: string,
    fields: ReactNode,
    values: (data: FormData) => Record<string, unknown>,
    primary = false,
  ) {
    if (!has(action)) return null;
    function submit(e: FormEvent<HTMLFormElement>) {
      e.preventDefault();
      void act(action, values(new FormData(e.currentTarget)));
    }
    return (
      <details className="return-action" open={primary || undefined}>
        <summary>{label}</summary>
        <form onChange={() => setDirty(true)} onSubmit={submit}>
          <fieldset disabled={blocked}>
            {fields}
            <button
              className={primary ? "button primary" : "button secondary"}
              type="submit"
            >
              {label}
            </button>
          </fieldset>
        </form>
      </details>
    );
  }
  const withReason = (data: FormData) => ({ reason: data.get("reason") });
  return (
    <>
      {form(
        "set_priority",
        "Cập nhật mức ưu tiên",
        <>
          <label>
            Mức ưu tiên
            <select name="priority" defaultValue={priority || "normal"}>
              {Object.entries(priorities).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {reason}
        </>,
        (data) => ({ ...withReason(data), priority: data.get("priority") }),
      )}
      {form(
        "save_diagnosis",
        "Lưu chẩn đoán",
        <label>
          Chẩn đoán
          <textarea
            name="diagnosis"
            required
            minLength={5}
            maxLength={4000}
            defaultValue={diagnosis || ""}
          />
        </label>,
        (data) => ({ diagnosis: data.get("diagnosis") }),
        !diagnosis,
      )}
      {form(
        "wait_work",
        "Ghi tình trạng chờ",
        <>
          <label>
            Đang chờ
            <select name="blocker">
              {Object.entries(blockers).map(([id, label]) => (
                <option value={id} key={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Ngày xem lại
            <input name="reviewAt" type="datetime-local" required />
          </label>
          {reason}
        </>,
        (data) => ({
          ...withReason(data),
          blocker: data.get("blocker"),
          reviewAt: new Date(String(data.get("reviewAt"))).toISOString(),
        }),
      )}
      {form("resume_work", "Tiếp tục xử lý", reason, withReason, true)}
      {form(
        "request_budget",
        "Gửi duyệt chi phí",
        <>
          <label>
            Dự toán (VND)
            <input
              name="amount"
              type="number"
              step={1}
              min={1}
              max={1000000000}
              required
            />
          </label>
          {reason}
        </>,
        (data) => ({ ...withReason(data), amount: Number(data.get("amount")) }),
        true,
      )}
      {form("approve_budget", "Duyệt chi phí", reason, withReason, true)}
      {form("reject_budget", "Từ chối dự toán", reason, withReason)}
      {form(
        "approve",
        "Nghiệm thu và bàn giao",
        <>
          <label className="check-filter">
            <input name="functionPassed" type="checkbox" required /> Đã kiểm tra
            chức năng và đạt
          </label>
          <label>
            Kết quả kiểm tra chức năng
            <textarea
              name="functionTest"
              required
              minLength={5}
              maxLength={2000}
            />
          </label>
          <label className="check-filter">
            <input name="handoverConfirmed" type="checkbox" required /> Đã bàn
            giao cho đơn vị sử dụng
          </label>
          <label>
            Người hoặc đơn vị nhận bàn giao
            <input name="handoverTo" required minLength={2} maxLength={160} />
          </label>
          <label>
            Nhận xét
            <textarea name="note" maxLength={2000} />
          </label>
        </>,
        (data) => ({
          acceptance: {
            functionPassed: data.has("functionPassed"),
            handoverConfirmed: data.has("handoverConfirmed"),
            functionTest: data.get("functionTest"),
            handoverTo: data.get("handoverTo"),
            note: data.get("note"),
          },
        }),
        true,
      )}
      {form("reject", "Đóng vì không xác nhận sự cố", reason, withReason)}
      {has("mark_duplicate") && duplicates.length === 0 && (
        <p className="hint">
          Chưa thấy hồ sơ gốc cùng vị trí hoặc thiết bị trong quyền xem.
        </p>
      )}
      {duplicates.length > 0 &&
        form(
          "mark_duplicate",
          "Đóng hồ sơ trùng",
          <>
            <label>
              Hồ sơ gốc
              <select name="relatedCaseId" required defaultValue="">
                <option value="">Chọn hồ sơ cùng phòng hoặc thiết bị</option>
                {duplicates.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.code} · {row.title}
                  </option>
                ))}
              </select>
            </label>
            {reason}
          </>,
          (data) => ({
            ...withReason(data),
            relatedCaseId: data.get("relatedCaseId"),
          }),
        )}
      {form("withdraw", "Rút yêu cầu", reason, withReason)}
    </>
  );
}
