// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advanceSla,
  refreshSla,
  slaPolicySchema,
  slaView,
  startSla,
} from "../src/facility-sla.js";
const policy = slaPolicySchema.parse({
  shifts: [1, 2, 3, 4, 5].flatMap((weekday) => [
    { weekday, opensAt: "08:00", closesAt: "12:00" },
    { weekday, opensAt: "13:00", closesAt: "17:00" },
  ]),
  holidays: ["2026-11-09"],
  pauseReasons: ["vendor"],
  responseMinutes: { normal: 120, high: 60, urgent: 30 },
  resolutionMinutes: { normal: 240, high: 120, urgent: 60 },
});
const utc = (v: string) => new Date(v).toISOString();
test("ICT shifts skip lunch, weekends and configured holidays with exact deadline equality", () => {
  const state = startSla(utc("2026-11-06T16:30:00+07:00"), policy, 3, "normal");
  assert.equal(state.responseDueAt, utc("2026-11-10T09:30:00+07:00"));
  assert.equal(state.resolutionDueAt, utc("2026-11-10T11:30:00+07:00"));
  assert.equal(
    refreshSla(state, state.responseDueAt).responseBreachedAt,
    undefined,
  );
  assert.equal(
    refreshSla(state, utc("2026-11-10T09:30:00.001+07:00")).responseBreachedAt,
    state.responseDueAt,
  );
  const lunch = startSla(utc("2026-11-06T11:30:00+07:00"), policy, 3, "normal");
  assert.equal(lunch.responseDueAt, utc("2026-11-06T14:30:00+07:00"));
});
test("only configured waiting reason stops resolution clock and elapsed counts business time", () => {
  const state = startSla(utc("2026-11-06T08:00:00+07:00"), policy, 2, "normal");
  const waiting = advanceSla(state, utc("2026-11-06T09:00:00+07:00"), {
    priority: "normal",
    waitReason: "vendor",
  });
  assert.equal(waiting.resolutionDueAt, null);
  assert.equal(waiting.responseDueAt, state.responseDueAt);
  const projected = slaView(waiting, utc("2026-11-06T11:00:00+07:00"));
  assert.equal(projected.ageMinutes, 180);
  assert.equal(projected.resolutionElapsedMinutes, 60);
  assert.equal(projected.pausedMinutes, 120);
  const resumed = advanceSla(waiting, utc("2026-11-06T11:00:00+07:00"), {
    priority: "normal",
  });
  assert.equal(resumed.resolutionDueAt, utc("2026-11-06T15:00:00+07:00"));
  assert.equal(resumed.responseBreachedAt, state.responseDueAt);
  const blocked = advanceSla(state, utc("2026-11-06T09:00:00+07:00"), {
    priority: "normal",
    waitReason: "materials",
  });
  assert.deepEqual(blocked.pauses, []);
  assert.equal(blocked.resolutionDueAt, state.resolutionDueAt);
});
test("late priority changes cannot erase historical misses and finishing freezes age", () => {
  const initial = startSla(
    utc("2026-11-06T08:00:00+07:00"),
    policy,
    4,
    "urgent",
  );
  const next = advanceSla(initial, utc("2026-11-06T09:30:00+07:00"), {
    priority: "normal",
  });
  assert.equal(next.responseBreachedAt, initial.responseDueAt);
  assert.equal(next.resolutionBreachedAt, initial.resolutionDueAt);
  assert.equal(next.responseDueAt, utc("2026-11-06T10:00:00+07:00"));
  const finished = advanceSla(next, utc("2026-11-06T09:45:00+07:00"), {
    priority: "normal",
    finished: true,
  });
  assert.equal(
    slaView(finished, utc("2026-11-20T09:30:00+07:00")).ageMinutes,
    105,
  );
  assert.equal(
    slaView(finished, utc("2026-11-20T09:30:00+07:00")).resolutionBreachedAt,
    initial.resolutionDueAt,
  );
});
test("overlapping shifts and impossible priority limits fail configuration validation", () => {
  assert.equal(
    slaPolicySchema.safeParse({
      ...policy,
      shifts: [
        ...policy.shifts,
        { weekday: 1, opensAt: "11:30", closesAt: "13:30" },
      ],
    }).success,
    false,
  );
  assert.equal(
    slaPolicySchema.safeParse({
      ...policy,
      resolutionMinutes: { normal: 120, high: 59, urgent: 30 },
    }).success,
    false,
  );
});
