// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { useState, type FormEvent } from "react";
import { useUnsavedChanges } from "./unsaved.js";
import { blockers, priorities } from "./FacilityActions.js";

type Shift = { weekday: number; opensAt: string; closesAt: string };
type Limits = Record<keyof typeof priorities, number>;
export type SlaPolicy = {
  revision: number;
  config: {
    shifts: Shift[];
    holidays: string[];
    pauseReasons: (keyof typeof blockers)[];
    responseMinutes: Limits;
    resolutionMinutes: Limits;
  };
};
const weekdays = [
  "Thứ hai",
  "Thứ ba",
  "Thứ tư",
  "Thứ năm",
  "Thứ sáu",
  "Thứ bảy",
  "Chủ nhật",
];
const groups = [
  ["responseMinutes", "Hạn phản hồi"],
  ["resolutionMinutes", "Hạn hoàn thành"],
] as const;

export function FacilitySlaSettings({
  policy,
  busy,
  save,
  reload,
}: {
  policy: SlaPolicy;
  busy: boolean;
  save: (policy: SlaPolicy) => void;
  reload: () => void;
}) {
  const [shifts, setShifts] = useState(() =>
    policy.config.shifts.map((shift, id) => ({ ...shift, id })),
  );
  const [nextShift, setNextShift] = useState(shifts.length);
  const [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty, { view: "packs", caseId: null });
  function changeShift(id: number, next: Partial<Shift>) {
    setShifts((current) =>
      current.map((shift) => (shift.id === id ? { ...shift, ...next } : shift)),
    );
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const limits = (group: string): Limits => ({
      normal: Number(data.get(group + "-normal")),
      high: Number(data.get(group + "-high")),
      urgent: Number(data.get(group + "-urgent")),
    });
    save({
      revision: policy.revision,
      config: {
        shifts: shifts.map(({ weekday, opensAt, closesAt }) => ({
          weekday,
          opensAt,
          closesAt,
        })),
        holidays: String(data.get("holidays"))
          .split(/\r?\n/)
          .map((entry) => entry.trim())
          .filter(Boolean),
        pauseReasons: data.getAll("pauseReasons") as (keyof typeof blockers)[],
        responseMinutes: limits("responseMinutes"),
        resolutionMinutes: limits("resolutionMinutes"),
      },
    });
  }
  return (
    <details className="report-scope">
      <summary>Lịch SLA cho hồ sơ G01 phiên bản 4</summary>
      <p>
        Lịch đề xuất cho bản thử · bản {policy.revision} · giờ Việt Nam. Thay
        đổi áp dụng cho hồ sơ tạo sau khi lưu.
      </p>
      <form onSubmit={submit} onChange={() => setDirty(true)}>
        <fieldset disabled={busy}>
          <fieldset>
            <legend>Ca làm việc trong tuần</legend>
            {shifts.map((shift, index) => (
              <div
                className="facility-report-range"
                key={shift.id}
                role="group"
                aria-label={"Ca " + (index + 1)}
              >
                <label>
                  Ngày
                  <select
                    value={shift.weekday}
                    onChange={(e) =>
                      changeShift(shift.id, { weekday: Number(e.target.value) })
                    }
                  >
                    {weekdays.map((day, index) => (
                      <option key={day} value={index + 1}>
                        {day}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Bắt đầu
                  <input
                    type="time"
                    value={shift.opensAt}
                    required
                    onChange={(e) =>
                      changeShift(shift.id, { opensAt: e.target.value })
                    }
                  />
                </label>
                <label>
                  Kết thúc
                  <input
                    type="time"
                    value={shift.closesAt}
                    required
                    onChange={(e) =>
                      changeShift(shift.id, { closesAt: e.target.value })
                    }
                  />
                </label>
                <button
                  type="button"
                  className="text-button"
                  disabled={shifts.length === 1}
                  aria-label={"Bỏ ca " + (index + 1)}
                  onClick={() => {
                    setShifts(shifts.filter(({ id }) => id !== shift.id));
                    setDirty(true);
                  }}
                >
                  Bỏ ca
                </button>
              </div>
            ))}
            <button
              type="button"
              className="button secondary"
              disabled={shifts.length >= 28}
              onClick={() => {
                setShifts([
                  ...shifts,
                  {
                    weekday: 1,
                    opensAt: "08:00",
                    closesAt: "12:00",
                    id: nextShift,
                  },
                ]);
                setNextShift(nextShift + 1);
                setDirty(true);
              }}
            >
              Thêm ca làm việc
            </button>
          </fieldset>
          <label>
            Ngày nghỉ (mỗi dòng một ngày dạng YYYY-MM-DD)
            <textarea
              name="holidays"
              rows={3}
              maxLength={4400}
              defaultValue={policy.config.holidays.join("\n")}
            />
          </label>
          <fieldset>
            <legend>Lý do tạm dừng hạn hoàn thành</legend>
            {Object.entries(blockers).map(([key, label]) => (
              <label className="check-filter" key={key}>
                <input
                  name="pauseReasons"
                  type="checkbox"
                  value={key}
                  defaultChecked={policy.config.pauseReasons.includes(
                    key as keyof typeof blockers,
                  )}
                />{" "}
                {label}
              </label>
            ))}
          </fieldset>
          {groups.map(([group, label]) => (
            <fieldset key={group}>
              <legend>{label} (phút làm việc)</legend>
              {Object.entries(priorities).map(([key, title]) => (
                <label key={key}>
                  {title}
                  <input
                    name={group + "-" + key}
                    type="number"
                    min={5}
                    max={12000}
                    required
                    defaultValue={policy.config[group][key as keyof Limits]}
                  />
                </label>
              ))}
            </fieldset>
          ))}
          <button className="button primary" type="submit">
            Lưu lịch SLA đề xuất
          </button>
          <button
            className="button secondary"
            type="button"
            onClick={() => {
              if (
                window.confirm(
                  "Tải lịch mới sẽ bỏ các chỉnh sửa chưa lưu. Tiếp tục?",
                )
              )
                reload();
            }}
          >
            Tải lại cấu hình
          </button>
        </fieldset>
      </form>
    </details>
  );
}
