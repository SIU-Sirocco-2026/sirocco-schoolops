// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { client, recorder, png } from "./test-client.mjs";
import { local } from "./local-config.mjs";
const profile = await fetch(local.webOrigin + "/api/institution").then((r) =>
  r.json(),
);
assert.equal(
  profile.dataMode,
  "reference",
  "Use only the explicitly configured reference environment",
);
const api = await client(),
  { check } = await recorder("g01-v4-operations");
const tech = "33333333-3333-4333-8333-333333333333",
  approver = "44444444-4444-4444-8444-444444444444";
let item;
await check(
  "new case pins G01 v4 with intake routing and SLA policy",
  async () => {
    const catalog = await api.call("reporter", "/g01/catalog");
    assert.equal(catalog.versions.package, "g01@4.0.0");
    const room =
      catalog.rooms.find((r) => r.code === "MCC101") || catalog.rooms[0];
    assert.ok(room);
    const response = await api.call(
      "reporter",
      "/g01/cases",
      {
        title: "[KIỂM THỬ] G01 v4 SLA và chi phí " + Date.now(),
        roomId: room.id,
        assetId: null,
        equipmentType: "AC",
        description:
          "Tình huống tổng hợp để kiểm chứng SLA, dự toán và nghiệm thu, không phải yêu cầu sửa chữa thực tế.",
        priority: "normal",
      },
      [201, 202],
      { "Idempotency-Key": crypto.randomUUID() },
    );
    item =
      response.item.syncStatus === "ready"
        ? response.item
        : await api.ready(response.item.id);
    assert.equal(item.packageVersion, "g01@4.0.0");
    assert.ok(item.intakeTeamId);
    assert.ok(item.sla);
    assert.ok(item.responseDueAt);
    item = await api.act(item, "coordinator", "claim_intake");
    item = await api.act(item, "coordinator", "accept");
    assert.ok(item.firstResponseAt);
    item = await api.act(item, "coordinator", "assign", {
      technicianId: tech,
      approverId: approver,
      repairMode: "funded",
      dueAt: new Date(Date.now() + 86400000).toISOString(),
    });
    item = await api.act(item, "technician", "receive");
    item = await api.act(item, "technician", "save_diagnosis", {
      diagnosis: "Kiểm thử: xác nhận cần vật tư và ghi nhận dự toán.",
    });
  },
);
await check(
  "estimate revision/hash and separation of duties protect budget approval",
  async () => {
    item = await api.act(item, "technician", "request_budget", {
      amount: 100000,
      scope: "Thay vật tư trong tình huống kiểm thử tổng hợp",
      reason: "Kiểm thử dự toán có kiểm soát",
    });
    assert.equal(item.status, "budget_review");
    const estimate = item.facilityWork.costs.estimates.at(-1);
    await api.call(
      "technician",
      `/g01/cases/${item.id}/actions`,
      {
        action: "approve_budget",
        revision: item.revision,
        estimateRevision: estimate.revision,
        estimateHash: estimate.hash,
        reason: "Không được tự duyệt",
      },
      403,
    );
    await api.call(
      "approver",
      `/g01/cases/${item.id}/actions`,
      {
        action: "approve_budget",
        revision: item.revision,
        estimateRevision: estimate.revision,
        estimateHash: "0".repeat(64),
        reason: "Hash sai phải bị chặn",
      },
      409,
    );
    item = await api.act(item, "approver", "approve_budget", {
      estimateRevision: estimate.revision,
      estimateHash: estimate.hash,
      reason: "Chấp thuận dự toán kiểm thử theo đúng phiên bản",
    });
    assert.equal(item.status, "in_progress");
  },
);
await check(
  "actual cost above approval requires a new estimate before handover",
  async () => {
    item = await api.act(item, "technician", "record_actual_cost", {
      amount: 120000,
      scopeChanged: false,
      reason: "Kiểm thử chi phí thực tế vượt dự toán ban đầu",
    });
    await api.call(
      "technician",
      `/g01/cases/${item.id}/actions`,
      {
        action: "submit",
        revision: item.revision,
        measures: "Biện pháp kiểm thử đã thực hiện",
        result: "Kết quả kiểm thử chức năng đạt",
      },
      [403, 409],
    );
    item = await api.act(item, "technician", "request_budget", {
      amount: 120000,
      scope: "Phạm vi vật tư kiểm thử đã đối chiếu với chi phí thực tế",
      reason: "Điều chỉnh dự toán theo số thực tế kiểm thử",
    });
    const estimate = item.facilityWork.costs.estimates.at(-1);
    assert.equal(estimate.revision, 2);
    item = await api.act(item, "approver", "approve_budget", {
      estimateRevision: estimate.revision,
      estimateHash: estimate.hash,
      reason: "Duyệt lại số thực tế đã đối chiếu",
    });
    await api.upload(item, "technician", png, "kiem-thu-v4.png");
    item = await api.act(item, "technician", "submit", {
      measures: "Ghi nhận biện pháp khắc phục trong kịch bản tổng hợp",
      result: "Kiểm thử chức năng sau xử lý đạt yêu cầu",
    });
    item = await api.acceptRepair(item);
    assert.equal(item.status, "closed");
    assert.equal(item.facilityWork.costs.actuals.at(-1).amount, 120000);
    assert.equal(
      item.facilityWork.costs.estimates.at(-1).decision.amount,
      120000,
    );
  },
);
console.log(
  "G01 v4 intake, SLA, versioned budget, actual cost and clean evidence verified on the real reference deployment.",
);
