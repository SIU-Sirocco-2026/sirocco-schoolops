// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { useEffect, useState, type FormEvent } from "react";
import {
  dateIct,
  minutesLabel,
  type WorkspaceRequest,
} from "./FacilityFacts.js";
import { useUnsavedChanges } from "./unsaved.js";
import { isVerifiedAccessDenial } from "./http.js";

const usageLabels = {
  restricted: "Hạn chế sử dụng",
  suspended: "Tạm ngưng sử dụng",
  restored: "Đã khôi phục",
  no_active_restriction: "Chưa có hạn chế đang hiệu lực",
};

type Scope = "room" | "asset";
type Item = {
  id: string;
  scope: Scope;
  roomId: string;
  assetId: string | null;
  revision: number;
  state: "restricted" | "suspended" | "restored";
  description: string;
  reason: string;
  temporaryMeasure: string;
  ownerId: string;
  reviewAt: string;
  confirmedStartAt: string | null;
  confirmedEndAt: string | null;
  confirmedMinutes: number | null;
  restorationNote: string | null;
};
type CaseUsage = { items: Item[]; canRestrict: boolean; canRestore: boolean };
type UsageProjection = {
  room: { status: "restricted" | "suspended" | "no_active_restriction" };
  asset: UsageProjection["room"] | null;
  effectiveStatus: UsageProjection["room"]["status"];
};

const scopeName = (scope: Scope) => (scope === "room" ? "Phòng" : "Thiết bị");
const asIctInput = (value: string) =>
  new Date(new Date(value).getTime() + 7 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 16);
const fromIctInput = (value: FormDataEntryValue | null) =>
  value ? String(value) + ":00+07:00" : undefined;

export function CampusUsage({
  request,
  roomId,
  assetId,
}: {
  request: WorkspaceRequest;
  roomId: string;
  assetId?: string;
}) {
  const [result, setResult] = useState<UsageProjection>();
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let current = true;
    setResult(undefined);
    setError("");
    const query = new URLSearchParams({ roomId });
    if (assetId) query.set("assetId", assetId);
    void request<UsageProjection>("/api/campus/usage?" + query)
      .then((data) => {
        if (current) setResult(data);
      })
      .catch((e: Error) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [request, roomId, assetId, reload]);
  return (
    <div className="case-facts" aria-label="Tình trạng sử dụng">
      <p>
        <strong>Tình trạng sử dụng</strong> ·{" "}
        {result
          ? usageLabels[result.effectiveStatus]
          : error
            ? "Chưa tải được"
            : "Đang kiểm tra"}
      </p>
      {result?.asset && (
        <p>
          Phòng: {usageLabels[result.room.status]} · Thiết bị:{" "}
          {usageLabels[result.asset.status]}
        </p>
      )}
      {error && (
        <p role="status">
          {error}{" "}
          <button
            type="button"
            className="text-button"
            onClick={() => setReload((n) => n + 1)}
          >
            Thử lại
          </button>
        </p>
      )}
    </div>
  );
}

export function CaseUsagePanel({
  request,
  caseId,
  assetId,
  owners,
  disabled,
  act,
  onDenied,
  name,
}: {
  request: WorkspaceRequest;
  caseId: string;
  assetId: string | null;
  owners: { id: string; name: string }[];
  disabled: boolean;
  act: (action: string, fields: Record<string, unknown>) => Promise<void>;
  onDenied: (error: Error) => void;
  name: (id: string) => string;
}) {
  const [data, setData] = useState<CaseUsage>();
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [reload, setReload] = useState(0);
  useUnsavedChanges(dirty, { view: "g01", caseId });
  useEffect(() => {
    let current = true;
    setError("");
    void request<CaseUsage>(`/api/g01/cases/${caseId}/impact`)
      .then((data) => {
        if (current) setData(data);
      })
      .catch((e: Error) => {
        if (!current) return;
        setData(undefined);
        if (isVerifiedAccessDenial(e)) onDenied(e);
        else setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [request, caseId, reload]);
  function submit(
    event: FormEvent<HTMLFormElement>,
    scope: Scope,
    prior?: Item,
    restore = false,
  ) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const common = {
      scope,
      revision: prior?.revision ?? null,
      reason: fields.get("reason"),
    };
    if (restore) {
      void act("usage_restored", {
        ...common,
        action: "restore",
        verification: fields.get("verification"),
        confirmedEndAt: fromIctInput(fields.get("confirmedEndAt")),
      });
    } else {
      void act("usage_restricted", {
        ...common,
        action: "restrict",
        state: fields.get("state"),
        description: fields.get("description"),
        temporaryMeasure: fields.get("temporaryMeasure"),
        ownerId: fields.get("ownerId"),
        reviewAt: fromIctInput(fields.get("reviewAt")),
        confirmedStartAt: fromIctInput(fields.get("confirmedStartAt")),
      });
    }
  }
  const scopes: Scope[] = assetId ? ["room", "asset"] : ["room"];
  return (
    <section className="case-facts" aria-label="Ảnh hưởng sử dụng">
      <h4>Ảnh hưởng sử dụng</h4>
      {error ? (
        <p role="status">
          {error}{" "}
          <button
            type="button"
            className="text-button"
            onClick={() => setReload((n) => n + 1)}
          >
            Thử lại
          </button>
        </p>
      ) : !data ? (
        <p role="status">Đang kiểm tra tình trạng sử dụng…</p>
      ) : (
        <>
          {!data.items.length && (
            <p>Chưa ghi nhận ảnh hưởng trong hồ sơ này.</p>
          )}
          <ul className="facility-ledger">
            {data.items.map((item) => (
              <li key={item.id}>
                <strong>
                  {scopeName(item.scope)} · {usageLabels[item.state]}
                </strong>
                <p>{item.description}</p>
                <p>Lý do. {item.reason}</p>
                <p>Tạm thời. {item.temporaryMeasure}</p>
                <p>
                  Phụ trách {name(item.ownerId)} · Xem lại{" "}
                  {dateIct(item.reviewAt)}
                </p>
                {item.confirmedStartAt && (
                  <p>Bắt đầu đã xác nhận {dateIct(item.confirmedStartAt)}</p>
                )}
                {item.confirmedEndAt && (
                  <p>Kết thúc đã xác nhận {dateIct(item.confirmedEndAt)}</p>
                )}
                {item.state === "restored" && (
                  <p>
                    {item.confirmedMinutes === null
                      ? "Chưa đủ mốc để tính thời lượng."
                      : minutesLabel(item.confirmedMinutes)}{" "}
                    {item.restorationNote}
                  </p>
                )}
                {item.state !== "restored" && data.canRestore && (
                  <details className="return-action">
                    <summary>
                      Khôi phục sử dụng {scopeName(item.scope).toLowerCase()}
                    </summary>
                    <form
                      onChange={() => setDirty(true)}
                      onSubmit={(event) =>
                        submit(event, item.scope, item, true)
                      }
                    >
                      <fieldset disabled={disabled}>
                        <label>
                          Lý do
                          <textarea
                            name="reason"
                            required
                            minLength={5}
                            maxLength={2000}
                          />
                        </label>
                        <label>
                          Xác nhận kiểm tra thực tế
                          <textarea
                            name="verification"
                            required
                            minLength={5}
                            maxLength={2000}
                          />
                        </label>
                        <label>
                          Mốc kết thúc đã xác nhận (giờ Việt Nam, nếu biết)
                          <input name="confirmedEndAt" type="datetime-local" />
                        </label>
                        <button
                          type="submit"
                          className="button secondary"
                          data-action="usage_restored"
                        >
                          Khôi phục sử dụng
                        </button>
                      </fieldset>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
          {data.canRestrict &&
            owners.length > 0 &&
            scopes.map((scope) => {
              const prior = data.items.find(
                (item) => item.scope === scope && item.state !== "restored",
              );
              return (
                <details key={scope} className="return-action">
                  <summary>
                    {prior ? "Cập nhật hạn chế" : "Ghi ảnh hưởng"} ·{" "}
                    {scopeName(scope)}
                  </summary>
                  <form
                    onChange={() => setDirty(true)}
                    onSubmit={(event) => submit(event, scope, prior)}
                  >
                    <fieldset disabled={disabled}>
                      <label>
                        Tình trạng
                        <select
                          name="state"
                          defaultValue={prior?.state || "restricted"}
                        >
                          <option value="restricted">Hạn chế sử dụng</option>
                          <option value="suspended">Tạm ngưng sử dụng</option>
                        </select>
                      </label>
                      <label>
                        Mô tả ảnh hưởng
                        <textarea
                          name="description"
                          defaultValue={prior?.description}
                          required
                          minLength={5}
                          maxLength={2000}
                        />
                      </label>
                      <label>
                        Lý do
                        <textarea
                          name="reason"
                          defaultValue={prior?.reason}
                          required
                          minLength={5}
                          maxLength={2000}
                        />
                      </label>
                      <label>
                        Biện pháp tạm thời
                        <textarea
                          name="temporaryMeasure"
                          defaultValue={prior?.temporaryMeasure}
                          required
                          minLength={5}
                          maxLength={2000}
                        />
                      </label>
                      <label>
                        Người phụ trách
                        <select
                          name="ownerId"
                          defaultValue={
                            owners.some(({ id }) => id === prior?.ownerId)
                              ? prior?.ownerId
                              : ""
                          }
                          required
                        >
                          <option value="">Chọn người phụ trách</option>
                          {owners.map((owner) => (
                            <option key={owner.id} value={owner.id}>
                              {owner.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Ngày xem lại (giờ Việt Nam)
                        <input
                          name="reviewAt"
                          type="datetime-local"
                          defaultValue={
                            prior ? asIctInput(prior.reviewAt) : undefined
                          }
                          required
                        />
                      </label>
                      {!prior?.confirmedStartAt && (
                        <label>
                          Mốc bắt đầu đã xác nhận (giờ Việt Nam, nếu biết)
                          <input
                            name="confirmedStartAt"
                            type="datetime-local"
                          />
                        </label>
                      )}
                      <button
                        type="submit"
                        className="button secondary"
                        data-action="usage_restricted"
                      >
                        Lưu ảnh hưởng sử dụng
                      </button>
                    </fieldset>
                  </form>
                </details>
              );
            })}
        </>
      )}
    </section>
  );
}
