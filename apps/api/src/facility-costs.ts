// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { createHash } from "node:crypto";
import { z } from "zod";
import { HttpError } from "./errors.js";
import { requiresBudget, type FacilityWork } from "./facility-lifecycle.js";

export const costPolicy = "g01-budget-proposed@1.0.0";
type ApprovalAuthority = { policyVersion: string; limitVnd: number | null };

const approvalLimitSchema = z.record(
  z.uuid().refine((id) => id === id.toLowerCase()),
  z.number().int().min(0).max(1_000_000_000),
);

function readApprovalLimits(value: string | undefined) {
  if (!value?.trim()) return null;
  try {
    return approvalLimitSchema.parse(JSON.parse(value));
  } catch {
    throw new Error(
      "SIROCCO_G01_APPROVAL_LIMITS_JSON must map lowercase member UUIDs to integer VND limits from 0 to 1000000000.",
    );
  }
}

const approvalLimits = readApprovalLimits(
  process.env.SIROCCO_G01_APPROVAL_LIMITS_JSON,
);
const authorityPolicyVersion = approvalLimits
  ? costPolicy + ":" + createHash("sha256")
      .update(JSON.stringify(Object.entries(approvalLimits).sort()))
      .digest("hex")
  : costPolicy;

export function budgetAuthority(
  approverId: string | null,
  amount: number,
): ApprovalAuthority | null {
  if (!approverId) return null;
  if (!approvalLimits)
    return { policyVersion: authorityPolicyVersion, limitVnd: null };
  const limitVnd = approvalLimits[approverId];
  return typeof limitVnd === "number" && amount <= limitVnd
    ? { policyVersion: authorityPolicyVersion, limitVnd }
    : null;
}

type ActualCost = {
  revision: number;
  hash: string;
  amount: number;
  reason: string;
  scopeChanged: boolean;
  recordedBy: string;
  recordedAt: string;
};
type Estimate = {
  revision: number;
  hash: string;
  amount: number;
  scope: string;
  reason: string;
  actualHash: string | null;
  policyVersion: typeof costPolicy;
  requestedBy: string;
  requestedAt: string;
  decision?: {
    status: "approved" | "rejected";
    actorId: string;
    decidedAt: string;
    reason: string;
    revision: number;
    hash: string;
    amount: number;
    policyVersion: typeof costPolicy;
    authority?: ApprovalAuthority;
  };
};
export type CostLedger = { estimates: Estimate[]; actuals: ActualCost[] };
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ledger = (work: FacilityWork): CostLedger =>
  work.costs ?? { estimates: [], actuals: [] };
export const latestEstimate = (work: FacilityWork) =>
  work.costs?.estimates.at(-1);
export const latestActual = (work: FacilityWork) => work.costs?.actuals.at(-1);
export function needsCostApproval(work: FacilityWork) {
  const actual = latestActual(work);
  return (
    requiresBudget(work) ||
    (actual !== undefined && (actual.amount > 0 || actual.scopeChanged))
  );
}
export function hasCurrentCostApproval(work: FacilityWork) {
  if (!needsCostApproval(work)) return true;
  const estimate = latestEstimate(work),
    actual = latestActual(work);
  if (estimate?.decision?.status !== "approved") return false;
  if (
    estimate.decision.hash !== estimate.hash ||
    estimate.decision.amount !== estimate.amount ||
    estimate.decision.revision !== estimate.revision
  )
    return false;
  return (
    !actual ||
    (actual.amount <= estimate.amount &&
      (!actual.scopeChanged || estimate.actualHash === actual.hash))
  );
}
function checkCapacity(entries: readonly unknown[]) {
  if (entries.length >= 100)
    throw new HttpError(
      409,
      "COST_HISTORY_LIMIT",
      "Hồ sơ đã đạt giới hạn 100 phiên bản chi phí. Cần quản lý kiểm tra lịch sử.",
    );
}
export function recordActualCost(
  work: FacilityWork,
  input: Pick<ActualCost, "amount" | "reason" | "scopeChanged">,
  actorId: string,
  now: string,
) {
  const costs = ledger(work);
  checkCapacity(costs.actuals);
  const revision = costs.actuals.length + 1;
  const actual = {
    revision,
    ...input,
    recordedBy: actorId,
    recordedAt: now,
    hash: digest([
      revision,
      input.amount,
      input.reason,
      input.scopeChanged,
      actorId,
      now,
    ]),
  };
  work.costs = { ...costs, actuals: [...costs.actuals, actual] };
  return actual;
}
export function requestEstimate(
  work: FacilityWork,
  input: Pick<Estimate, "amount" | "scope" | "reason">,
  actorId: string,
  now: string,
) {
  const costs = ledger(work),
    actual = latestActual(work);
  checkCapacity(costs.estimates);
  if (actual && input.amount < actual.amount)
    throw new HttpError(
      409,
      "ESTIMATE_BELOW_ACTUAL",
      "Dự toán gửi duyệt phải bao gồm chi phí thực tế đã ghi nhận.",
    );
  const revision = costs.estimates.length + 1;
  const estimate = {
    revision,
    ...input,
    actualHash: actual?.hash ?? null,
    policyVersion: costPolicy,
    requestedBy: actorId,
    requestedAt: now,
    hash: digest([
      revision,
      input.amount,
      input.scope,
      input.reason,
      actual?.hash ?? null,
      costPolicy,
    ]),
  } as const;
  work.costs = { ...costs, estimates: [...costs.estimates, estimate] };
  return estimate;
}
export function hasBudgetReviewerConflict(
  work: FacilityWork,
  estimate: Estimate,
  reviewerId: string | null,
) {
  return (
    estimate.requestedBy === reviewerId ||
    ledger(work).actuals.some(
      (actual) =>
        actual.hash === estimate.actualHash && actual.recordedBy === reviewerId,
    )
  );
}

export function decideEstimate(
  work: FacilityWork,
  status: "approved" | "rejected",
  revision: number | undefined,
  hash: string | undefined,
  reason: string,
  actorId: string,
  now: string,
) {
  const costs = ledger(work),
    estimate = latestEstimate(work);
  if (
    !estimate ||
    estimate.decision ||
    estimate.revision !== revision ||
    estimate.hash !== hash
  )
    throw new HttpError(
      409,
      "STALE_ESTIMATE",
      "Phiên bản hoặc nội dung dự toán đã thay đổi. Hãy mở lại hồ sơ trước khi duyệt.",
    );
  if (hasBudgetReviewerConflict(work, estimate, actorId))
    throw new HttpError(
      403,
      "SELF_APPROVAL",
      "Người lập dự toán hoặc ghi chi phí thực tế trong dự toán không được tự duyệt.",
    );
  const authority = budgetAuthority(actorId, estimate.amount);
  if (!authority)
    throw new HttpError(
      403,
      "APPROVAL_LIMIT_EXCEEDED",
      "Hạn mức của bạn chưa đủ cho dự toán này. Điều phối viên cần chỉ định người duyệt phù hợp.",
    );
  const decision = {
    status,
    authority,
    actorId,
    decidedAt: now,
    reason,
    revision: estimate.revision,
    hash: estimate.hash,
    amount: estimate.amount,
    policyVersion: costPolicy,
  } as const;
  work.costs = {
    ...costs,
    estimates: [...costs.estimates.slice(0, -1), { ...estimate, decision }],
  };
  return decision;
}
