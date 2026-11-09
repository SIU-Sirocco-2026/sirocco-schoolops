// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { useEffect, useRef, useState } from "react";
import { isVerifiedAccessDenial } from "./http.js";
import {
  dateIct,
  minutesLabel,
  type WorkspaceRequest,
} from "./FacilityFacts.js";

type Duration = {
  eligible: number;
  samples: number;
  missing: number;
  p50Minutes: number | null;
  p95Minutes: number | null;
  sampleCases?: number;
  minimumSampleCases?: number;
};
type Rate = { eligible: number; cases: number; rate: number | null };
type Report = {
  period: { from: string; to: string; asOf: string };
  total: number;
  excluded: number;
  firstResponse: Duration;
  timeToResolution: Duration;
  impactDuration: Duration;
  waiting?: { cases: number; overdueReview: number; missingStart: number };
  stepWait: Record<string, Duration>;
  outcomes: Record<string, number>;
  rework: Rate & { cycles: number };
  recurrence: Rate;
  incompleteTimelines: number;
  definitions: Record<string, string>;
};
type Drilldown = {
  items: {
    id: string;
    code: string;
    title: string;
    wait?: {
      ownerName: string | null;
      reason: string | null;
      ageMinutes: number | null;
      reviewAt: string | null;
      overdueReview: boolean | null;
    };
  }[];
  page: number;
  total: number;
};
type Reminder = {
  caseId: string;
  code: string;
  title: string;
  kind: "response" | "resolution" | "review";
  dueAt: string;
};
type ReportProps = {
  request: WorkspaceRequest;
  openCase: (id: string) => void;
  onDenied: (error: Error) => void;
};
const reminderNames = {
  response: "Phản hồi",
  resolution: "Hoàn thành",
  review: "Xem lại việc đang chờ",
};
const resultNames: Record<string, string> = {
  open: "Đang mở",
  resolved: "Đã khắc phục",
  rejected: "Không xác nhận sự cố",
  withdrawn: "Đã rút",
  duplicate: "Trùng hồ sơ",
  unresolved: "Chưa khắc phục",
};
const percent = new Intl.NumberFormat("vi-VN", {
  style: "percent",
  maximumFractionDigits: 1,
});

export function FacilityReminders({
  request,
  openCase,
  onDenied,
}: ReportProps) {
  const [items, setItems] = useState<Reminder[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function load() {
    if (busy) return;
    setBusy(true);
    setError("");
    setItems(undefined);
    try {
      const current = new AbortController();
      controller.current = current;
      const data = await request<{ items: Reminder[] }>(
        "/api/g01/sla-reminders",
        { signal: current.signal },
      );
      if (!current.signal.aborted) setItems(data.items);
    } catch (e) {
      if (controller.current?.signal.aborted) return;
      if (isVerifiedAccessDenial(e)) onDenied(e as Error);
      else setError((e as Error).message);
    } finally {
      if (!controller.current?.signal.aborted) setBusy(false);
    }
  }
  return (
    <details
      className="case-facts report-scope"
      onToggle={(event) => {
        if (event.currentTarget.open) void load();
      }}
    >
      <summary>Nhắc việc SLA</summary>
      {busy && <p role="status">Đang tải nhắc việc…</p>}
      {error && <p role="status">{error}</p>}
      {items?.length === 0 && (
        <p>Chưa có nhắc việc đang hiệu lực trong quyền xem.</p>
      )}
      {!!items?.length && (
        <ul className="facility-ledger">
          {items.map((item) => (
            <li key={item.caseId + item.kind}>
              <button
                className="text-button"
                type="button"
                onClick={() => openCase(item.caseId)}
              >
                {item.code} · {item.title}
              </button>
              <p>
                {reminderNames[item.kind]} · Hạn {dateIct(item.dueAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="button secondary"
        disabled={busy}
        onClick={() => void load()}
      >
        Tải lại nhắc việc
      </button>
    </details>
  );
}

export function FacilityReport({
  request,
  openCase,
  statusNames,
  onDenied,
}: ReportProps & { statusNames: Record<string, string> }) {
  const [periodQuery, setPeriodQuery] = useState({ query: "" });
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  const [metric, setMetric] = useState<{ key: string; label: string }>();
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<Drilldown>();
  const [detailError, setDetailError] = useState("");
  useEffect(() => {
    let active = true;
    void request<Report>("/api/g01/analytics" + periodQuery.query)
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((e: Error) => {
        if (!active) return;
        if (isVerifiedAccessDenial(e)) onDenied(e);
        else setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [request, periodQuery]);
  useEffect(() => {
    if (!report || !metric) return;
    let active = true;
    const query = new URLSearchParams({
      from: report.period.from,
      to: report.period.to,
      asOf: report.period.asOf,
      metric: metric.key,
      page: String(page),
    });
    void request<Drilldown>("/api/g01/analytics/cases?" + query)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch((e: Error) => {
        if (!active) return;
        if (isVerifiedAccessDenial(e)) onDenied(e);
        else setDetailError(e.message);
      });
    return () => {
      active = false;
    };
  }, [request, report, metric, page]);
  function changePeriod(query: string) {
    setReport(undefined);
    setError("");
    setMetric(undefined);
    setPeriodQuery({ query });
  }
  function clearDrilldown() {
    setDetail(undefined);
    setDetailError("");
  }
  function show(key: string, label: string) {
    clearDrilldown();
    setPage(1);
    setMetric({ key, label });
  }
  function drill(key: string, label: string) {
    return (
      <button
        type="button"
        className="text-button"
        aria-pressed={metric?.key === key}
        onClick={() => show(key, label)}
      >
        {label}
      </button>
    );
  }
  function duration(key: string, label: string, value: Duration) {
    const missingData = value.minimumSampleCases
      ? `Chưa đủ dữ liệu đo · ${value.sampleCases}/${value.minimumSampleCases} hồ sơ có mốc`
      : "Chưa đủ dữ liệu đo";
    return (
      <li key={key}>
        {drill(key, label)}
        <p>
          {value.samples} mẫu đo / {value.eligible} đủ phạm vi · {value.missing}{" "}
          thiếu mốc
        </p>
        <p>
          {value.p50Minutes === null || value.p95Minutes === null
            ? missingData
            : "Trung vị " +
              minutesLabel(value.p50Minutes) +
              " · P95 " +
              minutesLabel(value.p95Minutes)}
        </p>
      </li>
    );
  }
  return (
    <section className="case-facts facility-report" aria-label="Báo cáo xử lý G01">
      <h3>Báo cáo xử lý G01</h3>
      <form
        className="facility-report-range"
        key={report?.period.asOf ?? "range"}
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          changePeriod(
            "?" +
              new URLSearchParams({
                from: String(fields.get("from")),
                to: String(fields.get("to")),
              }),
          );
        }}
      >
        <label>
          Từ ngày
          <input
            name="from"
            type="date"
            defaultValue={report?.period.from}
            required
          />
        </label>
        <label>
          Đến ngày
          <input
            name="to"
            type="date"
            defaultValue={report?.period.to}
            required
          />
        </label>
        <button type="submit" className="button secondary">
          Xem báo cáo
        </button>
      </form>
      {error ? (
        <p role="status">
          {error}{" "}
          <button
            type="button"
            className="text-button"
            onClick={() => changePeriod(periodQuery.query)}
          >
            Thử lại
          </button>
        </p>
      ) : !report ? (
        <p role="status">Đang tải báo cáo…</p>
      ) : (
        <>
          <p>
            {report.total} hồ sơ · Loại {report.excluded} hồ sơ lưu trữ hoặc ca
            kiểm thử · Chốt lúc {dateIct(report.period.asOf)}
          </p>
          {report.incompleteTimelines > 0 && (
            <p>
              {report.incompleteTimelines} hồ sơ có lịch sử chưa đủ để tính mọi
              chỉ số.
            </p>
          )}
          <ul className="facility-ledger">
            {report.waiting && (
              <li>
                {drill("waiting", "Hồ sơ đang chờ")}
                <p>
                  {report.waiting.cases} hồ sơ · {report.waiting.overdueReview}{" "}
                  quá ngày xem lại · {report.waiting.missingStart} thiếu mốc bắt đầu
                </p>
              </li>
            )}
            {duration(
              "firstResponse",
              "Thời gian phản hồi",
              report.firstResponse,
            )}
            {duration(
              "timeToResolution",
              "Thời gian khắc phục",
              report.timeToResolution,
            )}
            {duration(
              "impactDuration",
              "Thời lượng ảnh hưởng",
              report.impactDuration,
            )}
            {(
              [
                ["rework", "Làm lại"],
                ["recurrence", "Tái diễn có liên kết"],
              ] as const
            ).map(([key, label]) => (
              <li key={key}>
                {drill(key, label)}
                <p>
                  {report[key].cases} / {report[key].eligible} hồ sơ ·{" "}
                  {report[key].rate === null
                    ? "Chưa có mẫu số"
                    : percent.format(report[key].rate)}
                </p>
                {key === "rework" && (
                  <p>{report.rework.cycles} lượt trả lại xử lý</p>
                )}
              </li>
            ))}
          </ul>
          <details className="report-scope">
            <summary>Kết quả đóng và thời gian theo bước</summary>
            <ul className="facility-ledger">
              {Object.entries(report.outcomes).map(([key, count]) => (
                <li key={key}>
                  {drill(
                    "outcome:" + key,
                    (resultNames[key] || key) + " · " + count,
                  )}
                </li>
              ))}
              {Object.entries(report.stepWait).map(([key, value]) =>
                duration("step:" + key, statusNames[key] || key, value),
              )}
            </ul>
          </details>
          <details className="report-scope">
            <summary>Định nghĩa và nguồn số liệu</summary>
            <p>
              Nguồn hồ sơ và nhật ký sự kiện SchoolOps. Chỉ số tính theo phút
              thực, tách với lịch SLA.
            </p>
            {Object.values(report.definitions).map((definition) => (
              <p key={definition}>{definition}</p>
            ))}
          </details>
          {metric && (
            <section aria-label="Hồ sơ nguồn">
              <h4>Hồ sơ nguồn · {metric.label}</h4>
              {detailError ? (
                <p role="status">
                  {detailError}{" "}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => {
                      clearDrilldown();
                      setMetric({ ...metric });
                    }}
                  >
                    Thử lại
                  </button>
                </p>
              ) : !detail ? (
                <p role="status">Đang tải hồ sơ nguồn…</p>
              ) : (
                <>
                  <p>{detail.total} hồ sơ trong nhóm</p>
                  <ul className="facility-ledger">
                    {detail.items.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => openCase(item.id)}
                        >
                          {item.code} · {item.title}
                        </button>
                        {item.wait && (
                          <>
                            <p>
                              {item.wait.ownerName ?? "Chưa rõ người phụ trách"} ·{" "}
                              {item.wait.ageMinutes === null
                                ? "Thiếu mốc bắt đầu chờ"
                                : "Đã chờ " + minutesLabel(item.wait.ageMinutes)}
                            </p>
                            <p>{item.wait.reason ?? "Chưa có lý do chờ"}</p>
                            <p>
                              {item.wait.reviewAt
                                ? (item.wait.overdueReview ? "Quá ngày xem lại · " : "Xem lại lúc ") +
                                  dateIct(item.wait.reviewAt)
                                : "Chưa có ngày xem lại"}
                            </p>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                  {detail.total > 25 && (
                    <div className="pagination">
                      <button
                        type="button"
                        className="button secondary"
                        disabled={page === 1}
                        onClick={() => {
                          clearDrilldown();
                          setPage(page - 1);
                        }}
                      >
                        Trang trước
                      </button>
                      <span>
                        Trang {page} / {Math.ceil(detail.total / 25)}
                      </span>
                      <button
                        type="button"
                        className="button secondary"
                        disabled={page * 25 >= detail.total}
                        onClick={() => {
                          clearDrilldown();
                          setPage(page + 1);
                        }}
                      >
                        Trang sau
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
