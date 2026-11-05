# University workflow upgrade specification

Status: proposed operating model, not approved by a university. Existing pack revisions stay immutable; a new facility adapter/revision owns new topology and policies. The SchoolOps database owns institutional rules and case records; Core owns headless workflow, object storage and scanning services.

## G01 decisions

1. Route by accountable team and location/category, with a monitored unassigned queue. Never select a coordinator by UUID ordering.
2. Reassign technicians/reviewers through a durable command checked against the expected engine task and case revision. Preserve attribution and evidence history; no self-acceptance.
3. Keep diagnosis and draft progress separate from final repair results. Waiting needs a reason, owner and review date.
4. Simple internal work follows the short path. Work requiring approval under the configured policy needs an estimate and recorded authorization before execution. No claim of procurement/accounting compliance.
5. Acceptance records device-specific checks, result and handover. Failed acceptance creates a new repair round; evidence from an old round does not fulfill the new round.
6. Closed outcomes distinguish resolved, rejected/no fault, duplicate and authorized withdrawal. Recurrence creates a linked new case. SLA response/resolution goals are configurable assumptions until a university confirms them.

## G02 invariants

Validated raw input, quality and episode detection must survive missing/disabled officers. An episode can wait for routing without a case. A separate retryable worker creates exactly one case using the pinned pack/rule revision and a stable episode idempotency key. Source reconfiguration is audited and must not grant the technical administrator access to case contents. Source silence is shown as stale/unknown; replay freshness concerns data delivery, never real-world air safety.

## Evidence sources

- HUAF repair SOP: https://dvctt.huaf.edu.vn/xem-quy-trinh/40
- DUT facilities templates: https://dut.udn.vn/Phong/Vatchat/Thongbao/id/9134
- FMUCD version 1: https://doi.org/10.17632/cb8d2nsjss.1
- UCI incident event log: https://doi.org/10.24432/C57S4H

Public references motivate requirements; they do not endorse this implementation. Test fixtures are simulations unless explicitly identified as original records. Acceptance by target users remains pending.
