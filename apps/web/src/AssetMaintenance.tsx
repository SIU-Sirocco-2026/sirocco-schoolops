// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from "react";
import type { WorkspaceRequest } from "./FacilityFacts.js";
import { useUnsavedChanges } from "./unsaved.js";
type Record = {
  id: string;
  performedOn: string;
  nextServiceOn: string | null;
  summary: string;
  cost: string | null;
};
export function AssetMaintenance({
  request,
  assetId,
  revision,
  canEdit,
  saved,
}: {
  request: WorkspaceRequest;
  assetId: string;
  revision: number | null;
  canEdit: boolean;
  saved: () => void;
}) {
  const [records, setRecords] = useState<Record[]>([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [before, setBefore] = useState<string | null>(null),
    [nextCursor, setNextCursor] = useState<string | null>(null);
  const [summary, setSummary] = useState(""),
    [performedOn, setPerformed] = useState(""),
    [next, setNext] = useState(""),
    [cost, setCost] = useState("");
  const key = useRef(crypto.randomUUID());
  const clear = useUnsavedChanges(
    Boolean(summary || performedOn || next || cost),
    { view: "campus", caseId: null },
  );
  useEffect(() => {
    let current = true;
    setError("");
    void request<{ items: Record[]; nextCursor: string | null }>(
      `/api/campus/assets/${encodeURIComponent(assetId)}/maintenance${before ? "?before=" + before : ""}`,
    )
      .then((r) => {
        if (current) {
          setRecords(r.items);
          setNextCursor(r.nextCursor);
        }
      })
      .catch((e) => {
        if (current) {
          setRecords([]);
          setError(e.message);
        }
      });
    return () => {
      current = false;
    };
  }, [request, assetId, revision, before]);
  return (
    <section className="campus-service-card">
      <h3>Lịch sử bảo trì</h3>
      {error && <p role="alert">{error}</p>}
      {!records.length ? (
        <p>Chưa có biên bản bảo trì.</p>
      ) : (
        <ol>
          {records.map((r) => (
            <li key={r.id}>
              <strong>{r.performedOn.slice(0, 10)}</strong>
              <p>{r.summary}</p>
              <p>
                Lần tiếp theo:{" "}
                {r.nextServiceOn?.slice(0, 10) || "Chưa ghi nhận"}
                {r.cost !== null
                  ? ` · ${Number(r.cost).toLocaleString("vi-VN")} đ`
                  : ""}
              </p>
            </li>
          ))}
        </ol>
      )}
      {before && (
        <button
          type="button"
          className="button secondary"
          onClick={() => setBefore(null)}
        >
          Mới nhất
        </button>
      )}
      {nextCursor && (
        <button
          type="button"
          className="button secondary"
          onClick={() => setBefore(nextCursor)}
        >
          Cũ hơn
        </button>
      )}
      {canEdit && revision && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setError("");
            try {
              await request(
                `/api/campus/assets/${encodeURIComponent(assetId)}/maintenance`,
                {
                  method: "POST",
                  headers: { "Idempotency-Key": key.current },
                  body: JSON.stringify({
                    revision,
                    performedOn,
                    nextServiceOn: next || null,
                    summary,
                    cost: cost === "" ? null : Number(cost),
                  }),
                },
              );
              clear();
              setSummary("");
              setPerformed("");
              setNext("");
              setCost("");
              setBefore(null);
              key.current = crypto.randomUUID();
              saved();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <fieldset
            disabled={busy}
            onChange={() => {
              key.current = crypto.randomUUID();
            }}
          >
            <label>
              Ngày đã bảo trì
              <input
                type="date"
                required
                value={performedOn}
                onChange={(e) => setPerformed(e.target.value)}
              />
            </label>
            <label>
              Lần tiếp theo
              <input
                type="date"
                value={next}
                min={performedOn || undefined}
                onChange={(e) => setNext(e.target.value)}
              />
            </label>
            <label>
              Nội dung biên bản
              <textarea
                required
                minLength={10}
                maxLength={2000}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </label>
            <label>
              Chi phí thực tế (để trống nếu chưa biết)
              <input
                type="number"
                min={0}
                max={100000000000}
                step={1}
                value={cost}
                onChange={(e) => setCost(e.target.value)}
              />
            </label>
          </fieldset>
          <button type="submit" className="button primary" disabled={busy}>
            Ghi nhận bảo trì
          </button>
        </form>
      )}
    </section>
  );
}
