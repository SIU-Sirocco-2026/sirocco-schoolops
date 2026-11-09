// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calculateFacilityAnalytics,
  type AnalyticsCase,
  type AnalyticsEvent,
  type AnalyticsImpact,
} from "../src/facility-analytics.js";
const origin = Date.parse("2026-11-06T01:00:00Z");
const at = (minutes: number) =>
  new Date(origin + minutes * 60000).toISOString();
const row = (
  id: string,
  patch: Partial<AnalyticsCase> = {},
): AnalyticsCase => ({
  id,
  code: id,
  title: id,
  status: "verification",
  created_at: at(0),
  first_response_at: null,
  closed_at: null,
  outcome: null,
  recurrence: false,
  ...patch,
});
const edge = (
  case_id: string,
  action: string,
  from_status: string,
  to_status: string,
  n: number,
): AnalyticsEvent => ({
  case_id,
  action,
  from_status,
  to_status,
  created_at: at(n),
});
const impact = (
  case_id: string,
  incident_id: string,
  from: number | null,
  to: number | null,
): AnalyticsImpact => ({
  case_id,
  incident_id,
  room_id: "room-a",
  asset_id: null,
  confirmed_start_at: from === null ? null : at(from),
  confirmed_end_at: to === null ? null : at(to),
  restored_at: to === null ? null : at(to),
});
test("known event timing yields exact outcomes, rework, recurrence and drill-down membership", () => {
  const cases = [
    row("resolved", {
      status: "closed",
      first_response_at: at(10),
      closed_at: at(100),
      outcome: "resolved",
    }),
    row("recurrence", { recurrence: true }),
    row("dup", {
      status: "closed",
      first_response_at: at(5),
      closed_at: at(8),
      outcome: "duplicate",
    }),
    row("missing", { status: "closed", outcome: "resolved" }),
  ];
  const events = [
    edge("resolved", "action_requested", "verification", "verification", 2),
    edge("resolved", "accept", "verification", "assignment", 10),
    edge("resolved", "assign", "assignment", "assigned", 15),
    edge("resolved", "receive", "assigned", "in_progress", 20),
    edge("resolved", "submit", "in_progress", "acceptance", 45),
    edge("resolved", "return_work", "acceptance", "in_progress", 55),
    edge("resolved", "submit", "in_progress", "acceptance", 80),
    edge("resolved", "approve", "acceptance", "closed", 100),
    edge("dup", "mark_duplicate", "verification", "closed", 8),
  ];
  const impacts = [
    impact("resolved", "resolved", 0, 60),
    impact("dup", "resolved", 30, 90),
    impact("recurrence", "recurrence", null, 20),
  ];
  const result = calculateFacilityAnalytics(cases, events, impacts, at(110));
  assert.deepEqual(result.summary.outcomes, {
    open: 1,
    resolved: 2,
    rejected: 0,
    withdrawn: 0,
    duplicate: 1,
    unresolved: 0,
  });
  assert.deepEqual(result.summary.firstResponse, {
    eligible: 4,
    samples: 2,
    missing: 2,
    meanMinutes: 7.5,
    p50Minutes: 5,
    p95Minutes: 10,
  });
  assert.equal(result.summary.timeToResolution.eligible, 2);
  assert.equal(result.summary.timeToResolution.missing, 1);
  assert.equal(result.summary.timeToResolution.meanMinutes, 100);
  assert.deepEqual(result.summary.rework, {
    eligible: 1,
    cases: 1,
    cycles: 1,
    rate: 1,
  });
  assert.deepEqual(result.summary.recurrence, {
    eligible: 4,
    cases: 1,
    rate: 0.25,
  });
  assert.equal(result.summary.stepWait.in_progress.samples, 2);
  assert.equal(result.summary.stepWait.in_progress.sampleCases, 1);
  assert.equal(result.summary.stepWait.in_progress.meanMinutes, null);
  assert.equal(result.summary.stepWait.budget_review.meanMinutes, null);
  assert.equal(result.summary.incompleteTimelines, 1);
  assert.equal(result.summary.impactDuration.eligible, 2);
  assert.equal(result.summary.impactDuration.samples, 1);
  assert.equal(result.summary.impactDuration.meanMinutes, 90);
  assert.deepEqual(
    [...result.members.get("impactDuration")!],
    ["resolved", "dup"],
  );
  assert.deepEqual([...result.members.get("rework")!], ["resolved"]);
});
test("report cutoff excludes subsequent events and unconfirmed duration stays null", () => {
  const cases = [
    row("future", {
      status: "closed",
      outcome: "resolved",
      closed_at: at(90),
      first_response_at: at(15),
    }),
  ];
  const result = calculateFacilityAnalytics(
    cases,
    [edge("future", "accept", "verification", "assignment", 15)],
    [impact("future", "future", 1, null)],
    at(10),
  );
  assert.equal(result.summary.outcomes.open, 1);
  assert.equal(result.summary.firstResponse.meanMinutes, null);
  assert.equal(result.summary.stepWait.verification.missing, 1);
  assert.equal(result.summary.impactDuration.meanMinutes, null);
  assert.equal(result.summary.rework.rate, null);
  assert.equal(result.summary.timeToResolution.samples, 0);
});

test("step statistics require five distinct cases with measured transitions", () => {
  const cases = Array.from({ length: 5 }, (_, i) => row("case-" + i));
  const events = cases.map(({ id }, i) =>
    edge(id, "verify", "verification", "assignment", i + 1),
  );
  const few = calculateFacilityAnalytics(cases, events.slice(0, 4), [], at(60));
  assert.deepEqual(few.summary.stepWait.verification, {
    eligible: 5,
    samples: 4,
    missing: 1,
    meanMinutes: null,
    p50Minutes: null,
    p95Minutes: null,
    sampleCases: 4,
    minimumSampleCases: 5,
  });
  assert.equal(few.members.get("step:verification")?.size, 4);
  const enough = calculateFacilityAnalytics(cases, events, [], at(60));
  assert.equal(enough.summary.stepWait.verification.p50Minutes, 3);
  assert.equal(enough.summary.stepWait.verification.p95Minutes, 5);
});

test("waiting age and ownership use the selected cutoff, with legacy unknown age kept null", () => {
  const owner = "33333333-3333-4333-8333-333333333333";
  const replacement = "44444444-4444-4444-8444-444444444444";
  const details = { blocker: "vendor", reason: "Chờ báo giá", reviewAt: at(45), ownerId: owner };
  const cases = [
    row("active"),
    row("resumed"),
    row("future"),
    row("legacy", { updated_at: at(35), current_wait: details }),
  ];
  const wait = (id: string, atMinute: number) => ({
    ...edge(id, "wait_work", "in_progress", "in_progress", atMinute),
    details,
  });
  const events = [
    wait("active", 15),
    { ...edge("active", "reassign_technician", "in_progress", "in_progress", 25),
      details: { technicianId: replacement } },
    wait("resumed", 20),
    edge("resumed", "resume_work", "in_progress", "in_progress", 39),
    wait("future", 61),
  ];
  const before = calculateFacilityAnalytics(cases, events, [], at(22));
  assert.equal(before.waiting.get("active")?.ownerId, owner);
  assert.equal(before.waiting.get("active")?.ageMinutes, 7);
  assert.equal(before.waiting.get("active")?.overdueReview, false);
  assert.ok(before.waiting.has("resumed"));

  const current = calculateFacilityAnalytics(cases, events, [], at(60));
  assert.deepEqual(current.summary.waiting, { cases: 2, overdueReview: 2, missingStart: 1 });
  assert.deepEqual([...current.members.get("waiting")!], ["active", "legacy"]);
  assert.equal(current.waiting.get("active")?.ownerId, replacement);
  assert.equal(current.waiting.get("active")?.ageMinutes, 45);
  assert.equal(current.waiting.get("legacy")?.ageMinutes, null);
});
