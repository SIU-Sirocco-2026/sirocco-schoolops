// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
export const approvalRecordCollection = "g01-repair-approvals";
export const approvalRecordSchema = {
  version: 1,
  requireEvidence: false,
  fields: {
    caseId: { type: "string", required: true },
    approvalCommandId: { type: "string", required: true },
    approvalRevision: { type: "integer", required: true },
    approvedAt: { type: "timestamp", required: true },
    functionPassed: { type: "boolean", required: true },
    handoverConfirmed: { type: "boolean", required: true },
  },
} as const;
