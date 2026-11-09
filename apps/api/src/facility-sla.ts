// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { z } from "zod";
import type pg from "pg";
import { HttpError } from "./errors.js";
import { prioritySchema } from "./facility-response.js";

const minute = 60_000;
const day = 24 * 60 * minute;
const ict = 7 * 60 * minute;
const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const toMinute = (value: string) =>
  Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
const blocker = z.enum(["materials", "warranty", "vendor", "access"]);
const limits = z
  .object({
    normal: z.number().int().min(5).max(12000),
    high: z.number().int().min(5).max(12000),
    urgent: z.number().int().min(5).max(12000),
  })
  .strict()
  .refine((p) => p.urgent <= p.high && p.high <= p.normal);
export const slaPolicySchema = z
  .object({
    shifts: z
      .array(
        z
          .object({
            weekday: z.number().int().min(1).max(7),
            opensAt: clock,
            closesAt: clock,
          })
          .strict(),
      )
      .min(1)
      .max(28),
    holidays: z.array(z.iso.date()).max(400),
    pauseReasons: z.array(blocker).max(4),
    responseMinutes: limits,
    resolutionMinutes: limits,
  })
  .strict()
  .superRefine((policy, ctx) => {
    const issue = (message: string) =>
      ctx.addIssue({ code: "custom", message });
    if (
      new Set(policy.holidays).size !== policy.holidays.length ||
      new Set(policy.pauseReasons).size !== policy.pauseReasons.length
    )
      issue("Ngày nghỉ và lý do tạm dừng không được trùng.");
    let weeklyMinutes = 0;
    for (let weekday = 1; weekday <= 7; weekday++) {
      let end = 0;
      for (const shift of policy.shifts
        .filter((s) => s.weekday === weekday)
        .sort((a, b) => a.opensAt.localeCompare(b.opensAt))) {
        const open = toMinute(shift.opensAt),
          close = toMinute(shift.closesAt);
        if (close - open < 15 || open < end)
          issue("Mỗi ca phải dài ít nhất 15 phút và không chồng giờ.");
        weeklyMinutes += close - open;
        end = close;
      }
    }
    if (weeklyMinutes < 60)
      issue("Lịch phải có ít nhất 60 phút làm việc mỗi tuần.");
    for (const priority of prioritySchema.options)
      if (policy.resolutionMinutes[priority] < policy.responseMinutes[priority])
        issue("Hạn hoàn thành không thể ngắn hơn hạn phản hồi.");
  });
export type SlaPolicy = z.infer<typeof slaPolicySchema>;
type Priority = z.infer<typeof prioritySchema>;
type Pause = { reason: z.infer<typeof blocker>; from: string; to?: string };
export type FacilitySla = {
  policy: SlaPolicy;
  policyRevision: number;
  priority: Priority;
  startedAt: string;
  responseDueAt: string;
  resolutionDueAt: string | null;
  firstResponseAt?: string;
  finishedAt?: string;
  responseBreachedAt?: string;
  resolutionBreachedAt?: string;
  pauses: Pause[];
};
const midnight = (ms: number) => Math.floor((ms + ict) / day) * day;
function windows(policy: SlaPolicy, localMidnight: number) {
  const d = new Date(localMidnight);
  if (policy.holidays.includes(d.toISOString().slice(0, 10))) return [];
  return policy.shifts
    .filter((s) => s.weekday === (d.getUTCDay() || 7))
    .sort((a, b) => a.opensAt.localeCompare(b.opensAt))
    .map((shift) => ({
      start: localMidnight - ict + toMinute(shift.opensAt) * minute,
      end: localMidnight - ict + toMinute(shift.closesAt) * minute,
    }));
}
export function workingTime(from: number, to: number, policy: SlaPolicy) {
  if (to <= from) return 0;
  let elapsed = 0;
  for (let local = midnight(from); local <= midnight(to); local += day)
    for (const { start, end } of windows(policy, local))
      elapsed += Math.max(0, Math.min(end, to) - Math.max(start, from));
  return elapsed;
}
export function addWorkingTime(
  from: number,
  remaining: number,
  policy: SlaPolicy,
) {
  if (remaining <= 0) return new Date(from).toISOString();
  for (let local = midnight(from); ; local += day) {
    for (const { start, end } of windows(policy, local)) {
      const cursor = Math.max(from, start);
      if (cursor >= end) continue;
      if (remaining <= end - cursor)
        return new Date(cursor + remaining).toISOString();
      remaining -= end - cursor;
    }
  }
}
function time(value: string) {
  return new Date(value).getTime();
}
export function startSla(
  at: string,
  policy: SlaPolicy,
  policyRevision: number,
  priority: Priority,
): FacilitySla {
  return {
    policy,
    policyRevision,
    priority,
    startedAt: at,
    pauses: [],
    responseDueAt: addWorkingTime(
      time(at),
      policy.responseMinutes[priority] * minute,
      policy,
    ),
    resolutionDueAt: addWorkingTime(
      time(at),
      policy.resolutionMinutes[priority] * minute,
      policy,
    ),
  };
}
function elapsed(state: FacilitySla, until: number) {
  const clock = workingTime(time(state.startedAt), until, state.policy);
  const pauses = state.pauses.reduce(
    (total, p) =>
      total +
      workingTime(
        time(p.from),
        Math.min(until, p.to ? time(p.to) : until),
        state.policy,
      ),
    0,
  );
  return { clock, resolution: Math.max(0, clock - pauses), paused: pauses };
}
export function refreshSla(state: FacilitySla, at: string) {
  const response = state.firstResponseAt ?? state.finishedAt ?? at,
    finish = state.finishedAt ?? at;
  return {
    ...state,
    responseBreachedAt:
      state.responseBreachedAt ??
      (time(response) > time(state.responseDueAt)
        ? state.responseDueAt
        : undefined),
    resolutionBreachedAt:
      state.resolutionBreachedAt ??
      (state.resolutionDueAt && time(finish) > time(state.resolutionDueAt)
        ? state.resolutionDueAt
        : undefined),
  };
}
export function advanceSla(
  previous: FacilitySla,
  at: string,
  input: {
    priority: Priority;
    firstResponseAt?: string;
    finished?: boolean;
    waitReason?: string;
  },
) {
  const state = refreshSla(
    {
      ...previous,
      firstResponseAt: previous.firstResponseAt ?? input.firstResponseAt,
    },
    at,
  );
  const open = state.pauses.at(-1),
    wasPaused = Boolean(open && !open.to);
  const parsed = blocker.safeParse(input.waitReason);
  const reason =
    !input.finished &&
    parsed.success &&
    state.policy.pauseReasons.includes(parsed.data)
      ? parsed.data
      : undefined;
  if (wasPaused && open!.reason !== reason)
    state.pauses = [...state.pauses.slice(0, -1), { ...open!, to: at }];
  if (reason && (!wasPaused || open!.reason !== reason)) {
    if (state.pauses.length >= 100)
      throw new HttpError(
        409,
        "SLA_PAUSE_LIMIT",
        "Đã đạt giới hạn 100 lần tạm dừng SLA cho hồ sơ.",
      );
    state.pauses = [...state.pauses, { from: at, reason }];
  }
  if (input.finished) state.finishedAt = at;
  const changed = input.priority !== state.priority;
  state.priority = input.priority;
  const now = time(at),
    used = elapsed(state, now);
  if (changed && !state.firstResponseAt) {
    const remaining =
      state.policy.responseMinutes[state.priority] * minute - used.clock;
    state.responseDueAt = addWorkingTime(now, remaining, state.policy);
    if (remaining < 0) state.responseBreachedAt ??= at;
  }
  if (reason) state.resolutionDueAt = null;
  else if (changed || wasPaused) {
    const remaining =
      state.policy.resolutionMinutes[state.priority] * minute - used.resolution;
    state.resolutionDueAt = addWorkingTime(now, remaining, state.policy);
    if (remaining < 0) state.resolutionBreachedAt ??= at;
  }
  return state;
}
export function slaView(state: FacilitySla, at: string) {
  const current = refreshSla(state, at),
    end = time(current.finishedAt ?? at),
    used = elapsed(current, end);
  return {
    policyRevision: current.policyRevision,
    priority: current.priority,
    responseDueAt: current.responseDueAt,
    resolutionDueAt: current.resolutionDueAt,
    responseBreachedAt: current.responseBreachedAt ?? null,
    resolutionBreachedAt: current.resolutionBreachedAt ?? null,
    firstResponseAt: current.firstResponseAt ?? null,
    finishedAt: current.finishedAt ?? null,
    paused: current.pauses.some((p) => !p.to),
    zone: "Asia/Ho_Chi_Minh",
    policyLabel: "Lịch SLA đề xuất cho bản thử",
    ageMinutes: (end - time(current.startedAt)) / minute,
    responseElapsedMinutes:
      workingTime(
        time(current.startedAt),
        time(current.firstResponseAt ?? current.finishedAt ?? at),
        current.policy,
      ) / minute,
    resolutionElapsedMinutes: used.resolution / minute,
    pausedMinutes: used.paused / minute,
  };
}

export async function remindFacilitySla(pool: pg.Pool) {
  await pool.query(
    "WITH due AS (" +
      " SELECT c.id AS case_id, reminder.kind, reminder.due_at FROM cases c CROSS JOIN LATERAL (VALUES " +
      " ('response',CASE WHEN c.first_response_at IS NULL THEN c.response_due_at END)," +
      " ('resolution',(c.facility_sla->>'resolutionDueAt')::timestamptz)," +
      " ('review',(c.facility_work->'wait'->>'reviewAt')::timestamptz)" +
      " ) AS reminder(kind,due_at) " +
      " WHERE c.pack_id='g01' AND c.facility_sla IS NOT NULL AND c.status<>'closed' AND c.archived_at IS NULL" +
      " AND reminder.due_at<now() AND NOT EXISTS (SELECT 1 FROM facility_sla_reminders r WHERE r.case_id=c.id AND r.kind=reminder.kind AND r.due_at=reminder.due_at)" +
      " ORDER BY reminder.due_at,c.id,reminder.kind LIMIT 100)" +
      " INSERT INTO facility_sla_reminders(case_id,kind,due_at) SELECT case_id,kind,due_at FROM due ON CONFLICT DO NOTHING",
  );
}
