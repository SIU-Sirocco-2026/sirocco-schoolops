// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { smtpConfig, smtpFailure, createSmtpSender } from "../src/smtp.js";
import { notificationEmailContent } from "../src/email-notifications.js";
import { createServer, type AddressInfo } from "node:net";
import { once } from "node:events";
test("SMTP stays off by default and rejects invalid or unsafe configuration", () => {
  assert.equal(smtpConfig({}).enabled, false);
  const local = {
    SMTP_ENABLED: "true",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: "1025",
    SMTP_ALLOW_INSECURE_LOCAL: "true",
    SMTP_FROM: "schoolops@local.invalid",
    APP_PUBLIC_ORIGIN: "http://localhost:3001",
  };
  assert.equal(smtpConfig(local).allowInsecureLocal, true);
  for (const extra of [
    { SMTP_ENABLED: "yes" },
    { SMTP_PORT: "NaN" },
    { SMTP_HOST: "mail.example" },
    { SMTP_FROM: "a@b.invalid\r\nBcc: victim@example.invalid" },
    { APP_PUBLIC_ORIGIN: "https://user:password@example.invalid" },
    { SMTP_USER: "user" },
  ])
    assert.throws(() => smtpConfig({ ...local, ...extra }));
});
test("known SMTP rejections are classified separately from uncertain DATA delivery", () => {
  assert.deepEqual(smtpFailure({ responseCode: 451, command: "DATA" }), {
    permanent: false,
    code: "SMTP_TEMPORARY_FAILURE",
  });
  assert.deepEqual(smtpFailure({ responseCode: 550, command: "DATA" }), {
    permanent: true,
    code: "SMTP_REJECTED",
  });
  assert.deepEqual(smtpFailure({ code: "ECONNREFUSED", command: "CONN" }), {
    permanent: false,
    code: "SMTP_TEMPORARY_FAILURE",
  });
  assert.deepEqual(smtpFailure({ code: "ESOCKET", command: "DATA" }), {
    permanent: true,
    code: "SMTP_DELIVERY_UNCERTAIN",
  });
});

test("reporter lifecycle templates contain only safe case metadata", () => {
  for (const eventType of [
    "g01.case.created",
    "g01.supplement.requested",
    "g01.case.closed",
  ] as const) {
    const content = notificationEmailContent({
      eventType,
      code: "G01-000123",
      occurredAt: "2026-11-20T02:30:00.000Z",
      url: "https://schoolops.example/?view=g01&case=safe-id",
    });
    assert.match(content.subject, /G01-000123/);
    assert.match(content.text, /G01-000123/);
    assert.match(content.text, /schoolops\.example/);
    assert.match(content.text, /20\/11\/2026/);
    assert.doesNotMatch(content.text, /title|description|evidence|token/i);
  }
});

test("SMTP cancels a stalled peer by the absolute delivery deadline", async (t) => {
  const sockets = new Set<import("node:net").Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.write("220 local-test SMTP\r\n");
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const config = smtpConfig({
    SMTP_ENABLED: "true",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String((server.address() as AddressInfo).port),
    SMTP_ALLOW_INSECURE_LOCAL: "true",
    SMTP_FROM: "schoolops@local.invalid",
    APP_PUBLIC_ORIGIN: "http://localhost:3001",
  });
  const mail = createSmtpSender(config, 100);
  t.after(async () => {
    mail.close();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((r) => server.close(() => r()));
  });
  const start = performance.now();
  await assert.rejects(
    mail.send({
      to: "technician@local.invalid",
      messageId: "<deadline@local.invalid>",
      subject: "Local deadline test",
      text: "Safe local test body",
    }),
  );
  assert.ok(
    performance.now() - start < 2500,
    "A stalled SMTP peer must not hold authorization locks indefinitely",
  );
});
