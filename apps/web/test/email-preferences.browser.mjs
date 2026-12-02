// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";
const server = await createServer({ root: fileURLToPath(new URL("../", import.meta.url)), server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const role of ["reporter", "technician", "coordinator", "approver", "safety_reporter", "safety_officer", "admin"]) {
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/test/fixtures/email-preferences.html?role=${role}`);
    await page.getByRole("button", { name: "Email của tôi" }).click();
    const email = page.getByLabel("Email của bạn", { exact: true });
    await email.waitFor();
    await email.fill(`${role}@example.com`);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Lưu email" }).click();
    await page.getByRole("status").filter({ hasText: "Đã lưu" }).waitFor();
    await page.getByRole("button", { name: "Đóng", exact: true }).click();
    await page.getByRole("button", { name: "Email của tôi" }).click();
    await email.waitFor();
    await page.waitForFunction(value => document.querySelector('input[type=email]')?.value === value, `${role}@example.com`);
    assert.equal(await page.getByRole("checkbox").isChecked(), true);
    await page.getByRole("checkbox").uncheck();
    await page.getByRole("button", { name: "Lưu email" }).click();
    await page.getByRole("status").filter({ hasText: "Đã lưu" }).waitFor();
    await email.fill("conflict@example.com");
    await page.evaluate(() => window.conflict());
    await page.getByRole("button", { name: "Lưu email" }).click();
    await page.getByRole("alert").waitFor();
    assert.equal(await page.getByRole("button", { name: "Lưu email" }).isDisabled(), true);
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Tải lại", exact: true }).click();
    await page.waitForFunction(value => document.querySelector('input[type=email]')?.value === value, `${role}@example.com`);
    await email.fill("unsaved@example.com");
    page.once("dialog", dialog => dialog.dismiss());
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").isVisible(), true);
    page.once("dialog", dialog => dialog.accept());
    await page.keyboard.press("Escape");
    assert.equal(await page.getByRole("dialog").isVisible(), false);
    await page.getByRole("button", { name: "Email của tôi" }).click();
    await email.waitFor();
    await page.evaluate(() => window.deny());
    await page.getByRole("button", { name: "Tải lại", exact: true }).click();
    await page.getByRole("alert").filter({ hasText: "Quyền truy cập" }).waitFor();
    assert.equal(await email.count(), 0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    console.log(`PASS ${role}: save/reopen, opt-out, conflict, unsaved guard, revoked access, mobile`);
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); await server.close(); }
