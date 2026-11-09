// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import {
  requiresBudget,
  usesFacilityRouting,
  workMayProceed,
  type FacilityWork,
} from "./facility-lifecycle.js";
import {
  hasCurrentCostApproval,
  latestActual,
  latestEstimate,
  needsCostApproval,
} from "./facility-costs.js";
import { usesSafetyTriage, type SafetyDetails } from "./safety-scope.js";
import type { Principal } from "./auth.js";

// Shared by list and report/drill-down. Technical admin has no implicit access.
export const caseScopeSql = `(
 (pack_id='g01' AND (('reporter'=ANY($2::text[]) AND reporter_id=$1) OR ('coordinator'=ANY($2::text[]) AND ((adapter NOT IN ('facility-v2','facility-v3') AND coordinator_id=$1) OR (adapter IN ('facility-v2','facility-v3') AND intake_team_id=ANY($3::text[])))) OR ('approver'=ANY($2::text[]) AND approver_id=$1) OR ('technician'=ANY($2::text[]) AND (technician_id=$1 OR (status='assigned' AND technician_id IS NULL AND team_id=ANY($3::text[]))))))
 OR (pack_id='g03' AND $1=ANY(access_ids) AND (('safety_reporter'=ANY($2::text[]) AND reporter_id=$1) OR ('safety_officer'=ANY($2::text[]) AND (coordinator_id=$1 OR technician_id=$1 OR approver_id=$1))))
)`;

export const steps = {
  verification: "verify",
  supplement: "supplement",
  assignment: "assign",
  assigned: "receive",
  in_progress: "repair",
  budget_review: "budget",
  acceptance: "approve",
  closed: null,
} as const;
export type CaseStatus = keyof typeof steps;
export type CaseAccess = {
  pack_id?: string;
  access_ids?: string[];
  archived_at?: string | null;
  reporter_id: string;
  coordinator_id: string | null;
  adapter?: string;
  intake_team_id?: string | null;
  facility_work?: FacilityWork;
  safety_details?: SafetyDetails | null;
  technician_id: string | null;
  approver_id: string | null;
  team_id: string | null;
  status: CaseStatus;
  sync_status: string;
};
export const hasCaseRole = (user: Principal, name: string, row: CaseAccess) =>
  user.roles.some(
    (r) =>
      r ===
      (row.pack_id === "g03"
        ? name === "reporter"
          ? "safety_reporter"
          : "safety_officer"
        : name),
  );
const role = (user: Principal, name: string) =>
  user.roles.some((r) => r === name);
const coordinatesIntake = (user: Principal, row: CaseAccess, teams: string[]) =>
  row.pack_id === "g01" &&
  usesFacilityRouting(row.adapter) &&
  role(user, "coordinator") &&
  Boolean(row.intake_team_id && teams.includes(row.intake_team_id));
const ownsCoordination = (user: Principal, row: CaseAccess, teams: string[]) =>
  row.coordinator_id === user.id &&
  (usesFacilityRouting(row.adapter)
    ? coordinatesIntake(user, row, teams)
    : hasCaseRole(user, "coordinator", row));
export function canReadCase(user: Principal, row: CaseAccess, teams: string[]) {
  if (row.pack_id === "g02") return false;
  if (row.pack_id === "g03" && !row.access_ids?.includes(user.id)) return false;
  return (
    (hasCaseRole(user, "reporter", row) && row.reporter_id === user.id) ||
    ownsCoordination(user, row, teams) ||
    coordinatesIntake(user, row, teams) ||
    (hasCaseRole(user, "technician", row) &&
      (row.technician_id === user.id ||
        (row.status === "assigned" &&
          !row.technician_id &&
          !!row.team_id &&
          teams.includes(row.team_id)))) ||
    (hasCaseRole(user, "approver", row) && row.approver_id === user.id)
  );
}
export function caseActions(user: Principal, row: CaseAccess, teams: string[]) {
  if (
    row.archived_at ||
    row.sync_status !== "ready" ||
    !canReadCase(user, row, teams)
  )
    return [];
  const ordinary = ordinaryActions(user, row, teams);
  if (
    row.pack_id === "g03" &&
    row.adapter === "safety-v3" &&
    ownsCoordination(user, row, teams)
  ) {
    if (["assigned", "in_progress"].includes(row.status))
      return [...ordinary, "reassign_technician", "replace_approver"];
    if (row.status === "acceptance")
      return [...ordinary, "replace_approver"];
  }
  if (row.pack_id === "g01" && usesFacilityRouting(row.adapter)) {
    if (
      row.reporter_id === user.id &&
      role(user, "reporter") &&
      ["verification", "supplement"].includes(row.status)
    )
      ordinary.push("withdraw");
    if (ownsCoordination(user, row, teams) && row.status === "verification")
      ordinary.push("reject", "mark_duplicate", "set_priority");
  }
  if (!coordinatesIntake(user, row, teams) || row.status === "closed")
    return ordinary;
  if (!row.coordinator_id) return [...ordinary, "claim_intake"];
  if (row.coordinator_id !== user.id)
    return [...ordinary, "transfer_coordinator"];
  if (row.adapter === "facility-v3" && row.status !== "verification")
    ordinary.push("set_priority");
  if (["assigned", "in_progress"].includes(row.status)) {
    const rejectedEstimate =
      row.adapter === "facility-v3" &&
      row.status === "in_progress" &&
      latestEstimate(row.facility_work ?? {})?.decision?.status === "rejected";
    return [
      ...ordinary,
      "reassign_technician",
      "replace_approver",
      ...(rejectedEstimate ? ["close_without_repair"] : []),
    ];
  }
  if (["acceptance", "budget_review"].includes(row.status))
    return [...ordinary, "replace_approver"];
  return ordinary;
}
// Optional controls do not put a case in the user's work queue.
const optionalCaseActions = new Set([
  "withdraw",
  "set_priority",
  "transfer_coordinator",
  "reassign_technician",
  "replace_approver",
]);

export function requiresCaseAction(actions: readonly string[]) {
  return actions.some((action) => !optionalCaseActions.has(action));
}

function ordinaryActions(user: Principal, row: CaseAccess, teams: string[]) {
  if (row.status === "verification" && ownsCoordination(user, row, teams))
    return usesSafetyTriage(row.adapter)
      ? [
          ...(row.safety_details?.triage ? ["accept"] : []),
          "return_info",
          "triage_safety",
        ]
      : ["accept", "return_info"];
  if (
    row.status === "supplement" &&
    row.reporter_id === user.id &&
    hasCaseRole(user, "reporter", row)
  )
    return ["resubmit"];
  if (row.status === "assignment" && ownsCoordination(user, row, teams))
    return ["assign"];
  if (
    row.status === "assigned" &&
    row.approver_id !== user.id &&
    hasCaseRole(user, "technician", row) &&
    (row.technician_id === user.id ||
      (!row.technician_id && !!row.team_id && teams.includes(row.team_id)))
  )
    return ["receive"];
  if (
    row.status === "in_progress" &&
    row.technician_id === user.id &&
    hasCaseRole(user, "technician", row)
  )
    return !usesFacilityRouting(row.adapter)
      ? ["save_work", "submit"]
      : repairActions(row.facility_work || {}, row.adapter === "facility-v3");
  if (
    row.status === "budget_review" &&
    row.approver_id === user.id &&
    row.technician_id !== user.id &&
    role(user, "approver")
  )
    return ["approve_budget", "reject_budget"];
  if (
    row.status === "acceptance" &&
    row.approver_id === user.id &&
    row.technician_id !== user.id &&
    hasCaseRole(user, "approver", row)
  )
    return ["approve", "return_work"];
  return [];
}

function repairActions(work: FacilityWork, versioned: boolean) {
  const actions = ["save_diagnosis"];
  if (work.wait) return [...actions, "resume_work"];
  actions.push("wait_work");
  if (versioned) {
    actions.push("record_actual_cost");
    if (
      needsCostApproval(work) &&
      !work.costs?.estimates.some((estimate) => !estimate.decision)
    )
      actions.push("request_budget");
    if (hasCurrentCostApproval(work)) {
      actions.push("save_work");
      if (!requiresBudget(work) || latestActual(work)) actions.push("submit");
    }
    return actions;
  }
  if (workMayProceed(work)) return [...actions, "save_work", "submit"];
  if (requiresBudget(work) && work.budget?.status !== "requested")
    actions.push("request_budget");
  return actions;
}

export function canUploadCaseEvidence(
  user: Principal,
  row: CaseAccess,
  teams: string[],
) {
  return (
    !row.archived_at &&
    row.sync_status === "ready" &&
    canReadCase(user, row, teams) &&
    ((row.reporter_id === user.id &&
      hasCaseRole(user, "reporter", row) &&
      ["verification", "supplement"].includes(row.status)) ||
      caseActions(user, row, teams).some((a) =>
        ["submit", "resolve"].includes(a),
      ))
  );
}
