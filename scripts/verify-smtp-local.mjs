// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { client, base, png, sleep } from "./test-client.mjs";
import { local } from "./local-config.mjs";
const inbox = "http://localhost:18025";
assert.equal(
  (await fetch(local.webOrigin + "/api/institution").then((r) => r.json()))
    .dataMode,
  "reference",
);
const api = await client(),
  token = await api.login("admin");
const tech = "33333333-3333-4333-8333-333333333333";
const contacts = () => api.call("admin", "/operations/email-contacts");
const original = (await contacts()).items.find((c) => c.id === tech);
assert.ok(original);
// Never overwrite a real contact or borrow its consent for a test.
assert.ok(
  !original.optedIn &&
    (!original.email || original.email === "technician@local.invalid"),
);
async function contact(email, optedIn) {
  const old = (await contacts()).items.find((c) => c.id === tech);
  const r = await fetch(base + "/operations/email-contacts/" + tech, {
    method: "PUT",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, optedIn, revision: old.revision }),
  });
  assert.equal(r.status, 200, await r.text());
}
let item, message;
try {
  await contact("technician@local.invalid", true);
  const catalog = await api.call("reporter", "/g01/catalog");
  const room = catalog.rooms.find((r) => r.code === "MCC101");
  assert.ok(room);
  const created = await api.call(
    "reporter",
    "/g01/cases",
    {
      title: "[KIỂM THỬ SMTP] " + Date.now(),
      roomId: room.id,
      assetId: null,
      equipmentType: "PROJECTOR",
      description:
        "Tình huống tổng hợp kiểm thử hộp thư cục bộ, không phải yêu cầu sửa chữa thực tế.",
      priority: "normal",
    },
    [201, 202],
    { "Idempotency-Key": crypto.randomUUID() },
  );
  item = await api.ready(created.item.id);
  item = await api.repair(item);
  for (let n = 0; n < 45 && !message; n++) {
    const list = await fetch(inbox + "/api/v1/messages").then((r) => r.json());
    for (const candidate of list.messages) {
      const detail = await fetch(
        inbox + "/api/v1/message/" + candidate.ID,
      ).then((r) => r.json());
      const body = (detail.Text || "") + (detail.HTML || "");
      if (body.includes(item.id)) {
        assert.ok(!body.includes(item.title));
        assert.ok(!body.includes(item.description));
        assert.ok(
          detail.To.some((to) => to.Address === "technician@local.invalid"),
        );
        message = candidate.ID;
        break;
      }
    }
    if (!message) await sleep(1000);
  }
  assert.ok(message, "Assigned case must arrive in local Mailpit");
  await api.upload(item, "technician", png, "smtp-local-proof.png");
  item = await api.act(item, "technician", "submit", {
    measures: "Kiểm thử luồng gửi email cục bộ",
    result: "Hộp thư cục bộ nhận thông báo và liên kết cần đăng nhập",
  });
  item = await api.acceptRepair(item);
  assert.equal(item.status, "closed");
} finally {
  await contact("technician@local.invalid", false);
}
const report = {
  testedAt: new Date().toISOString(),
  passed: true,
  inbox,
  caseId: item.id,
  messageId: message,
  caseClosed: item.status === "closed",
  optedOutAfterTest: true,
  externalRelayConfigured: false,
};
await mkdir("test-results/operations", { recursive: true });
await writeFile(
  "test-results/operations/smtp-local.json",
  JSON.stringify(report, null, 2),
);
console.log(
  "Local SMTP delivery, private-content exclusion, clean evidence and opt-out verified.",
);
