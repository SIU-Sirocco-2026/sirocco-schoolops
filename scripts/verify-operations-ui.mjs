// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { readLocalEnv, local } from "./local-config.mjs";
import { client } from "./test-client.mjs";
const env = readLocalEnv(),
  api = await client();
const profile = await fetch(local.webOrigin + "/api/institution").then((r) =>
  r.json(),
);
assert.equal(
  profile.dataMode,
  "reference",
  "UI verification uses reference accounts only",
);
const catalog = await api.call("reporter", "/g01/catalog");
const room =
  catalog.rooms.find((r) => r.code === "MCC101") ||
  catalog.rooms.find((r) => r.source === "room.txt");
assert.ok(room);
await mkdir(new URL("../test-results/operations/", import.meta.url), {
  recursive: true,
});
const browser = await chromium.launch({ headless: true }),
  errors = [],
  checks = [];
async function login(role, search) {
  const ctx = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    }),
    page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(local.webOrigin + "/" + search);
  await page
    .getByRole("button", { name: /Đăng nhập/ })
    .first()
    .click({ timeout: 30000 });
  await page.locator("#username").fill(role);
  await page.locator("#password").fill(env.DEMO_PASSWORD);
  await page.locator("#kc-login").click();
  await page.waitForURL(local.webOrigin + "/**");
  await page.getByRole("button", { name: /Đăng xuất/ }).waitFor();
  return { ctx, page };
}
try {
  const { page: reporter } = await login(
    "reporter",
    `?view=g01&report=new&room=${encodeURIComponent(room.id)}`,
  );
  const selected = reporter.getByRole("combobox", {
    name: "Phòng",
    exact: true,
  });
  await selected.waitFor();
  assert.equal(await selected.inputValue(), room.id);
  assert.equal(await reporter.getByLabel("Tiêu đề sự cố").inputValue(), "");
  checks.push(
    "QR link survives SSO and prefills only an authorized room without submitting",
  );
  await reporter.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await reporter.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await reporter.screenshot({
    path: "test-results/operations/qr-prefill-mobile.png",
    fullPage: false,
  });
  const { page: admin } = await login("admin", "?view=operations");
  await admin
    .getByRole("heading", { name: "Giám sát vận hành", exact: true, level: 2 })
    .waitFor();
  await admin.getByText("Database", { exact: true }).waitFor();
  assert.ok(
    (await admin
      .getByRole("combobox", { name: "Người nhận", exact: true })
      .locator("option")
      .count()) > 1,
  );
  checks.push(
    "Admin can read operations and confirmed-recipient configuration",
  );
  await admin.screenshot({
    path: "test-results/operations/dashboard-desktop.png",
    fullPage: true,
  });
  await admin.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await admin.screenshot({
    path: "test-results/operations/dashboard-mobile.png",
    fullPage: true,
  });
  await admin.setViewportSize({ width: 1440, height: 1000 });
  await admin
    .getByRole("button", { name: "Cơ sở & thiết bị", exact: true })
    .click();
  await admin
    .getByRole("button", { name: "Phòng & không gian", exact: true })
    .click();
  await admin
    .getByRole("combobox", { name: "Tòa nhà", exact: true })
    .selectOption("SIU-MCC");
  await admin
    .getByRole("button", { name: "In QR các phòng đang lọc", exact: true })
    .click();
  const dialog = admin.getByRole("dialog", {
    name: "Mã QR báo sự cố theo phòng",
  });
  await dialog.waitFor();
  await dialog.getByRole("button", { name: /^In \d+ mã QR$/ }).waitFor();
  await admin.waitForFunction(() => {
    const images = [...document.querySelectorAll(".room-qr-grid img")];
    return (
      images.length > 0 && images.every((i) => i.complete && i.naturalWidth > 0)
    );
  });
  assert.equal(
    await dialog.locator(".room-qr-grid article").count(),
    catalog.rooms.filter(
      (r) => r.source === "room.txt" && r.code?.startsWith("MCC"),
    ).length,
  );
  checks.push("Filtered batch QR images render locally with stable room URLs");
  const links = await dialog
    .locator(".room-qr-grid a")
    .evaluateAll((nodes) => nodes.map((a) => a.href));
  assert.ok(
    links.every(
      (url) =>
        new URL(url).searchParams.get("report") === "new" &&
        !url.includes("token="),
    ),
  );
  await admin.emulateMedia({ media: "print" });
  await admin.pdf({
    path: "test-results/operations/mcc-room-qr.pdf",
    format: "A4",
    printBackground: true,
  });
  await admin.emulateMedia({ media: "screen" });
  await dialog.screenshot({
    path: "test-results/operations/room-qr-preview.png",
  });
  await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
  await admin.getByRole("button", { name: "Thiết bị", exact: true }).click();
  await admin
    .getByRole("combobox", { name: "Tòa nhà", exact: true })
    .selectOption("");
  // The maintenance form is verified against the real API separately; opening an
  // inventory card also confirms the append-only history is present in the UI.
  const candidates = admin.getByRole("button").filter({ hasText: /Máy chiếu/ });
  await candidates.first().waitFor({ timeout: 20000 });
  await candidates.first().click();
  await admin
    .getByRole("heading", { name: "Lịch sử bảo trì", exact: true })
    .waitFor();
  checks.push("Asset detail includes maintenance history");
  const { page: denied } = await login("reporter", "?view=operations");
  await denied
    .getByRole("alert")
    .filter({ hasText: "Chưa có quyền" })
    .waitFor();
  assert.equal(
    await denied
      .getByRole("heading", {
        name: "Giám sát vận hành",
        exact: true,
        level: 2,
      })
      .count(),
    0,
  );
  checks.push("Non-admin cannot open operations UI");
  assert.deepEqual(errors, []);
  await writeFile(
    new URL("../test-results/operations/browser.json", import.meta.url),
    JSON.stringify(
      {
        testedAt: new Date().toISOString(),
        checks,
        pageErrors: errors,
        physicalPhoneTest: false,
      },
      null,
      2,
    ),
  );
  console.log("PASS " + checks.join("; "));
} finally {
  await browser.close();
}
