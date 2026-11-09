// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import test from "node:test";
import type { FacilityWork } from "../src/facility-lifecycle.js";
import { HttpError } from "../src/errors.js";

test("G01 budget authority applies inclusive limits and excludes both cost authors", async () => {
  const reviewer = "44444444-4444-4444-8444-444444444444";
  const estimator = "55555555-5555-4555-8555-555555555555";
  const recorder = "66666666-6666-4666-8666-666666666666";
  const omitted = "77777777-7777-4777-8777-777777777777";
  const previous = process.env.SIROCCO_G01_APPROVAL_LIMITS_JSON;
  process.env.SIROCCO_G01_APPROVAL_LIMITS_JSON = JSON.stringify({
    [reviewer]: 100000,
    [estimator]: 100000,
    [recorder]: 100000,
  });
  const { budgetAuthority, decideEstimate, recordActualCost, requestEstimate } =
    await import("../src/facility-costs.js").finally(() => {
      if (previous === undefined)
        delete process.env.SIROCCO_G01_APPROVAL_LIMITS_JSON;
      else process.env.SIROCCO_G01_APPROVAL_LIMITS_JSON = previous;
    });
  const work: FacilityWork = {};
  const at = "2026-11-08T00:00:00.000Z";
  recordActualCost(
    work,
    {
      amount: 100000,
      reason: "Chi phí linh kiện giả lập",
      scopeChanged: true,
    },
    recorder,
    at,
  );
  const input = {
    amount: 100001,
    scope: "Thay nguồn và kiểm tra máy chiếu",
    reason: "Dự toán thử theo hạn mức",
  };
  const propose = (amount: number) =>
    requestEstimate(work, { ...input, amount }, estimator, at);
  const decide = (estimate: ReturnType<typeof propose>, actor: string) =>
    decideEstimate(
      work,
      "approved",
      estimate.revision,
      estimate.hash,
      input.reason,
      actor,
      at,
    );
  const code = (expected: string) => (error: unknown) =>
    error instanceof HttpError && error.code === expected;
  const aboveLimit = propose(input.amount);
  assert.throws(
    () => decide(aboveLimit, reviewer),
    code("APPROVAL_LIMIT_EXCEEDED"),
  );
  const exact = propose(100000);
  assert.throws(() => decide(exact, omitted), code("APPROVAL_LIMIT_EXCEEDED"));
  for (const author of [estimator, recorder])
    assert.throws(() => decide(exact, author), code("SELF_APPROVAL"));
  assert.equal(work.costs?.estimates.at(-1)?.decision, undefined);
  const approved = decide(exact, reviewer);
  assert.deepEqual(approved.authority, budgetAuthority(reviewer, exact.amount));
  assert.equal(approved.authority.limitVnd, exact.amount);
  assert.equal(approved.hash, exact.hash);
});
