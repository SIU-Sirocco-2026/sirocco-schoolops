// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { useEffect, useRef, useState } from "react";
import { CaseWorkspace, statusNames } from "./CaseWorkspace.js";
import { navigate } from "./workspace-state.js";
import { IconLeaf, IconRefresh } from "@tabler/icons-react";
type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export function Environment({ request }: { request: Request }) {
  const selectedSource = useRef("");
  const generation = useRef(0);
  const busy = useRef(false);
  const [sources, setSources] = useState<any[]>([]),
    [sourceId, setSourceId] = useState(""),
    [observations, setObservations] = useState<any[]>([]),
    [episodes, setEpisodes] = useState<any[]>([]),
    [rule, setRule] = useState<any>(null),
    [lineage, setLineage] = useState<any>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true);
  async function refresh(preferredSource?: string, silent = false) {
    if (silent && busy.current) return;
    busy.current = true;
    const current = ++generation.current;
    if (!silent) setLoading(true);
    try {
      const s = await request<any>("/api/g02/sources");
      const preferred = preferredSource || selectedSource.current;
      const selected = s.items.some((item: any) => item.id === preferred)
        ? preferred
        : s.items[0]?.id || "";
      const [o, e] = await Promise.all([
        selected
          ? request<any>(
              "/api/g02/sources/" +
                encodeURIComponent(selected) +
                "/observations",
            )
          : Promise.resolve({ items: [] }),
        request<any>("/api/g02/episodes"),
      ]);
      if (current !== generation.current) return;
      if (selectedSource.current !== selected) setLineage(null);
      selectedSource.current = selected;
      setSourceId(selected);
      setSources(s.items);
      setRule(s.rule);
      setObservations(o.items);
      setEpisodes(e.items);
      setError("");
    } catch (e) {
      if (current !== generation.current) return;
      setError((e as Error).message);
      setSources([]);
      setObservations([]);
      setEpisodes([]);
      setLineage(null);
    } finally {
      if (current === generation.current) {
        busy.current = false;
        setLoading(false);
      }
    }
  }
  const pollRefresh = useRef(refresh);
  pollRefresh.current = refresh;
  useEffect(() => {
    void pollRefresh.current();
    const timer = window.setInterval(() => {
      if (!document.hidden) void pollRefresh.current(undefined, true);
    }, 15000);
    return () => {
      generation.current++;
      busy.current = false;
      window.clearInterval(timer);
    };
  }, []);
  async function trace(e: any) {
    try {
      const nextLineage = await request(`/api/g02/episodes/${e.id}/lineage`);
      if (navigate("environment", e.caseId)) setLineage(nextLineage);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div>
      <section className="panel environment" aria-busy={loading}>
        <div className="section-heading">
          <h2>
            <IconLeaf size={21} aria-hidden="true" />
            Nguồn PM2.5
          </h2>
          <button
            className="button secondary"
            disabled={loading}
            onClick={() => void refresh()}
          >
            <IconRefresh size={16} aria-hidden="true" />
            Làm mới môi trường
          </button>
        </div>
        <details className="module-help">
          <summary>Dữ liệu phát lại · Quy tắc cảnh báo</summary>
          <p>
            Dữ liệu phát lại có nhãn. Số đo giảm chỉ kết thúc điều kiện cảnh
            báo; cán bộ phải xác minh và đóng hồ sơ.
          </p>
          {rule && (
            <p>
              {rule.label}. Quy tắc {rule.version}: {rule.openConsecutive} lần
              liên tiếp &gt; {rule.threshold} ug/m³; phục hồi sau{" "}
              {rule.recoveryConsecutive} lần bình thường.
            </p>
          )}
        </details>
        {error && (
          <p className="message error" role="alert">
            {error}
          </p>
        )}
        {sources.length > 1 && (
          <label>
            Nguồn dữ liệu
            <select
              value={sourceId}
              disabled={loading}
              onChange={(event) => void refresh(event.target.value)}
            >
              {sources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {sources.map((s) => (
          <p key={s.id}>
            <strong>{s.name}</strong> · Trạm {s.stationId} · Thời gian mẫu cuối:{" "}
            {s.watermark
              ? new Date(s.watermark).toLocaleString("vi-VN")
              : "Chưa nhận"}
            <span className="environment-source-health">
              {s.freshness === "fresh"
                ? "Đang nhận dữ liệu phát lại"
                : s.freshness === "stale"
                  ? "Nguồn đã ngừng gửi dữ liệu hợp lệ"
                  : "Chưa có dữ liệu hợp lệ"}
              {s.pendingRouting > 0 &&
                " · " + s.pendingRouting + " đợt đang chờ phân công"}
            </span>
          </p>
        ))}
        {loading && (
          <p className="module-status" role="status">
            Đang tải dữ liệu nguồn…
          </p>
        )}
        <h3>Đợt cảnh báo</h3>
        {!loading && !error && !episodes.length && (
          <p className="module-empty">Chưa có đợt cảnh báo.</p>
        )}
        <ul className="evidence-list episode-list">
          {episodes.map((e) => (
            <li key={e.id}>
              <strong>{e.code || "Đợt cảnh báo đang chờ phân công"}</strong>
              <p>
                {e.conditionEndedAt
                  ? "Điều kiện đã phục hồi"
                  : "Đang có điều kiện cảnh báo"}{" "}
                ·{" "}
                {e.routingStatus === "pending"
                  ? "Đã lưu dữ liệu; đang chờ cán bộ phụ trách"
                  : "Hồ sơ: " + (statusNames[e.status] || e.status)}
              </p>
              {e.caseId && (
                <button
                  className="button secondary"
                  onClick={() => void trace(e)}
                >
                  Truy nguồn và mở hồ sơ {e.code}
                </button>
              )}
            </li>
          ))}
        </ul>
        {lineage && (
          <section aria-label="Truy nguồn cảnh báo">
            <h3>Truy nguồn cảnh báo</h3>
            <p>
              Quy tắc {lineage.episode.rule.version} · Gói{" "}
              {lineage.episode.packVersion} · Nguồn {lineage.episode.sourceName}
            </p>
            <p className="mono">Checksum gói: {lineage.episode.packChecksum}</p>
            <p>
              {lineage.observations.length} phép đo liên quan;{" "}
              {
                lineage.attempts.filter((a: any) => a.outcome === "duplicate")
                  .length
              }{" "}
              lần gửi trùng.
            </p>
            <ul className="evidence-list">
              {lineage.observations.map((o: any) => (
                <li key={o.id}>
                  <strong>
                    {o.eventId}: {o.normalized?.value} {o.normalized?.unit}
                  </strong>
                  <small>
                    {o.observedAt} · {o.label} · {o.quality}
                  </small>
                  <details>
                    <summary>Dữ liệu gốc và kiểm tra chất lượng</summary>
                    <pre>
                      {JSON.stringify(
                        {
                          raw: o.raw,
                          normalized: o.normalized,
                          receivedAt: o.receivedAt,
                          qualityErrors: o.qualityErrors,
                        },
                        null,
                        2,
                      )}
                    </pre>
                  </details>
                </li>
              ))}
            </ul>
          </section>
        )}
        <details>
          <summary>
            Phép đo và chất lượng nguồn ({observations.length} bản tin gần nhất)
          </summary>
          <ul className="evidence-list">
            {observations.map((o) => (
              <li key={o.id}>
                <strong>{o.eventId}</strong>
                <span>
                  {o.normalized?.value ?? "—"} {o.normalized?.unit || ""} ·{" "}
                  {o.quality} · {o.label}
                </span>
                {o.gapDetected && (
                  <p>Khoảng mất tín hiệu; đã bắt đầu đếm liên tiếp lại.</p>
                )}
                {o.suppressed && <p>Đang trong khoảng chống lặp.</p>}
                <p>{o.qualityErrors.join("; ")}</p>
                <details>
                  <summary>Dữ liệu gốc</summary>
                  <pre>{JSON.stringify(o.raw, null, 2)}</pre>
                </details>
              </li>
            ))}
          </ul>
        </details>
      </section>
      <CaseWorkspace request={request} prefix="g02" />
    </div>
  );
}
