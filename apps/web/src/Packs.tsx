// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { FacilitySettings } from "./FacilitySettings.js";
import { useEffect, useState } from "react";
import { RefreshButton } from "./ActionFeedback.js";
import { ModuleEmblem } from "./VisualIdentity.js";
import { IconCircleCheck, IconHistory, IconPackage } from "@tabler/icons-react";
const eventNames: Record<string, string> = {
  activated: "Đã kích hoạt",
  installed: "Đã nạp",
  validation_failed: "Kiểm tra chưa đạt",
  activation_failed: "Chưa thể kích hoạt",
};
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
type Revision = {
  id: string;
  packId: string;
  version: string;
  checksum: string;
  definitionId: string;
  active: boolean;
};
type PackEvent = {
  id: string;
  packId: string;
  version: string;
  action: string;
  errors: string[];
  createdAt: string;
};
export function Packs({
  request,
  facilityEnabled = false,
}: {
  request: Request;
  facilityEnabled?: boolean;
}) {
  const [data, setData] = useState<{ items: Revision[]; events: PackEvent[] }>({
      items: [],
      events: [],
    }),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  async function refresh() {
    setLoading(true);
    try {
      const result = await request<{ items: Revision[]; events: PackEvent[] }>(
        "/api/packs",
      );
      setData({
        items: result.items.filter((item) =>
          ["g01", "g03"].includes(item.packId),
        ),
        events: result.events.filter((event) =>
          ["g01", "g03"].includes(event.packId),
        ),
      });
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const active = data.items.filter((revision) => revision.active);
  const installed = data.items.filter((revision) => !revision.active);
  return (
    <div className="packs-workspace">
      <section className="panel packs" aria-busy={loading}>
        <div className="section-heading">
          <h2>
            <IconPackage size={21} aria-hidden="true" />
            Phiên bản đang dùng
          </h2>
          <RefreshButton
            label="Làm mới gói"
            busy={loading}
            onClick={() => void refresh()}
          />
        </div>
        <details className="module-help">
          <summary>Cách sử dụng phiên bản</summary>
          <p>
            Phiên bản đã nạp giữ nguyên nội dung. Hồ sơ mới dùng bản đang kích
            hoạt; hồ sơ cũ tiếp tục với bản đã gắn.
          </p>
        </details>
        {loading && (
          <p className="module-status workspace-loading" role="status">
            Đang tải gói nghiệp vụ…
          </p>
        )}
        {!loading && !error && !data.items.length && (
          <p className="module-empty">Chưa có gói nghiệp vụ.</p>
        )}
        {error && (
          <p className="message error" role="alert">
            {error}
          </p>
        )}
        {active.length > 0 && (
          <ul className="evidence-list pack-register">
            {active.map((r) => (
              <li key={r.id}>
                <div className="pack-identity">
                  <ModuleEmblem
                    view={
                      r.packId === "g01"
                        ? "g01"
                        : r.packId === "g03"
                          ? "safety"
                          : "packs"
                    }
                    small
                  />
                  <h3>
                    {r.packId.toUpperCase()} · {r.version}
                  </h3>
                </div>
                <span className="scan-state scan-clean">
                  <IconCircleCheck size={15} aria-hidden="true" /> Đang kích
                  hoạt
                </span>
                <details>
                  <summary>Kiểm chứng gói</summary>
                  <p className="mono">SHA-256: {r.checksum}</p>
                  <p className="mono">{r.definitionId}</p>
                </details>
              </li>
            ))}
          </ul>
        )}
        <details className="module-disclosure">
          <summary>
            Phiên bản đã nạp trước đây{" "}
            <span className="muted-count">{installed.length}</span>
          </summary>
          {installed.length > 0 ? (
            <ul className="evidence-list pack-register">
              {installed.map((r) => (
                <li key={r.id}>
                  <h3>
                    {r.packId.toUpperCase()} · {r.version}
                  </h3>
                  <span className="scan-state">
                    <IconHistory size={15} aria-hidden="true" /> Đã nạp
                  </span>
                  <details>
                    <summary>Kiểm chứng gói</summary>
                    <p className="mono">SHA-256: {r.checksum}</p>
                    <p className="mono">{r.definitionId}</p>
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <p>Chưa có phiên bản cũ.</p>
          )}
        </details>
        <details className="module-disclosure">
          <summary>
            Lịch sử kiểm tra và kích hoạt{" "}
            <span className="muted-count">{data.events.length}</span>
          </summary>
          <ol className="timeline">
            {data.events.map((e) => (
              <li key={e.id}>
                <strong>
                  {e.packId} {e.version} ·{" "}
                  {eventNames[e.action] || "Cập nhật gói"}
                </strong>
                <small>{new Date(e.createdAt).toLocaleString("vi-VN")}</small>
                {!!e.errors.length && (
                  <>
                    <p className="message error pack-error-summary">
                      {e.action === "validation_failed"
                        ? "Gói chưa hợp lệ. Kiểm tra thông tin và cấu trúc gói trước khi nạp lại."
                        : "Thao tác với gói chưa hoàn tất. Xem chi tiết để xác định nguyên nhân trước khi thử lại."}
                    </p>
                    <details>
                      <summary>Chi tiết kỹ thuật ({e.errors.length})</summary>
                      {e.errors.map((x, i) => (
                        <p key={i} className="mono">
                          {x}
                        </p>
                      ))}
                    </details>
                  </>
                )}
              </li>
            ))}
          </ol>
        </details>
      </section>
      {facilityEnabled && (
        <section
          className="panel packs-settings"
          aria-labelledby="pack-settings-heading"
        >
          <h2 id="pack-settings-heading">Cấu hình tiếp nhận</h2>
          <FacilitySettings request={request} />
        </section>
      )}
    </div>
  );
}
