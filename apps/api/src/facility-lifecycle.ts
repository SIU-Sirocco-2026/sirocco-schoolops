// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { z } from "zod";

const revision = z.number().int().positive();
const reason = z.string().trim().min(5).max(2000);
const futureDate = z.iso.datetime({ offset: true });

export function usesFacilityRouting(adapter?: string) {
  return adapter === "facility-v2" || adapter === "facility-v3";
}

export const repairMode = z.enum([
  "internal",
  "funded",
  "external",
  "warranty",
]);
export const acceptanceRecord = z
  .object({
    functionPassed: z.literal(true),
    handoverConfirmed: z.literal(true),
    functionTest: z.string().trim().min(5).max(2000),
    handoverTo: z.string().trim().min(2).max(160),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

export const facilityLifecycleActions = [
  z.object({ action: z.literal("reject"), revision, reason }).strict(),
  z
    .object({
      action: z.literal("mark_duplicate"),
      revision,
      reason,
      relatedCaseId: z.uuid(),
    })
    .strict(),
  z.object({ action: z.literal("withdraw"), revision, reason }).strict(),
  z
    .object({
      action: z.literal("save_diagnosis"),
      revision,
      diagnosis: z.string().trim().min(5).max(4000),
    })
    .strict(),
  z
    .object({
      action: z.literal("wait_work"),
      revision,
      reason,
      reviewAt: futureDate,
      blocker: z.enum(["materials", "warranty", "vendor", "access"]),
    })
    .strict(),
  z.object({ action: z.literal("resume_work"), revision, reason }).strict(),
  z
    .object({
      action: z.literal("request_budget"),
      revision,
      reason,
      amount: z.number().int().min(1).max(1_000_000_000),
      scope: z.string().trim().min(5).max(2000).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("approve_budget"),
      revision,
      reason,
      estimateRevision: revision.optional(),
      estimateHash: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("reject_budget"),
      revision,
      reason,
      estimateRevision: revision.optional(),
      estimateHash: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("record_actual_cost"),
      revision,
      reason,
      amount: z.number().int().min(0).max(1_000_000_000),
      scopeChanged: z.boolean(),
    })
    .strict(),
  z
    .object({ action: z.literal("close_without_repair"), revision, reason })
    .strict(),
] as const;

export type FacilityWork = {
  mode?: z.infer<typeof repairMode>;
  diagnosis?: string;
  wait?: { blocker: string; reason: string; reviewAt: string; ownerId: string };
  budget?: {
    status: "requested" | "approved" | "rejected";
    amount: number;
    reason: string;
    requestedBy: string;
    requestedAt: string;
    decisionBy?: string;
    decisionAt?: string;
    decisionReason?: string;
  };
  costs?: import("./facility-costs.js").CostLedger;
  acceptance?: z.infer<typeof acceptanceRecord>;
};

export function requiresBudget(work: FacilityWork) {
  return work.mode === "funded" || work.mode === "external";
}

export function workMayProceed(work: FacilityWork) {
  return (
    !work.wait && (!requiresBudget(work) || work.budget?.status === "approved")
  );
}
