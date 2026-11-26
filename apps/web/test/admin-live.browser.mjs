// SPDX-License-Identifier: Apache-2.0
// Read-only smoke check against the existing local reference deployment.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { readLocalEnv, local } from "../../../scripts/local-config.mjs";
const env = readLocalEnv();
const origin = local.webOrigin;
const output = new URL("../../../test-results/admin-ui/", import.meta.url);
const profile = await fetch(origin + "/api/institution").then(r => r.json());
assert.equal(profile.dataMode, "reference", "Live UI smoke check uses reference accounts only");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [], checks = [];
async function login(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const adminCalls = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => { const p = new URL(r.url()).pathname; if (p.startsWith("/api/operations") || p.startsWith("/api/packs")) adminCalls.push(p); });
  await page.goto(origin + "/admin.html");
  await page.getByRole("button", { name: "Đăng nhập quản trị" }).click();
  await page.locator("#username").fill(role);
  await page.locator("#password").fill(env.DEMO_PASSWORD);
  await page.locator("#kc-login").click();
  await page.waitForURL(origin + "/admin.html**");
  return { page, context, adminCalls };
}
try {
  const { page } = await login("admin");
  await page.getByRole("heading", { name: "Tổng quan", exact: true, level: 1 }).waitFor();
  await page.locator(".adm-metrics").waitFor();
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: fileURLToPath(new URL("live-overview-desktop.png", output)), fullPage: true });
  for (const view of ["admin-operations", "admin-email", "admin-packs", "admin-catalog"]) {
    await page.locator(`.adm-nav a[href='?view=${view}']`).click();
    await page.waitForLoadState("networkidle");
    assert.equal(await page.locator(".adm-auth-card").count(), 0);
    assert.equal(await page.getByRole("alert").count(), 0, `Live error in ${view}`);
    if (view === "admin-packs") {
      const intake = page.locator(".adm-intake");
      assert.equal(await intake.evaluate(el => el.previousElementSibling?.querySelector("h2")?.textContent), "Phiên bản đang kích hoạt");
      await intake.locator(".facility-settings > summary").click();
      const tabs = intake.locator(".settings-navigation button");
      await tabs.first().waitFor();
      assert.equal(await tabs.count(), 4);
      for (let i = 0; i < 4; i++) {
        await tabs.nth(i).click();
        assert.equal(await tabs.nth(i).getAttribute("aria-pressed"), "true");
        assert.ok((await tabs.nth(i).boundingBox()).height >= 52);
        assert.ok(await tabs.nth(i).evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16));
      }
      await tabs.first().click();
      await intake.screenshot({ path: fileURLToPath(new URL("intake-settings-desktop.png", output)) });
      await page.setViewportSize({ width: 360, height: 800 });
      for (let i = 0; i < 4; i++) {
        await tabs.nth(i).click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Intake tab ${i} overflows at 360px`);
      }
      await tabs.first().click();
      await intake.screenshot({ path: fileURLToPath(new URL("intake-settings-mobile.png", output)) });
      await page.setViewportSize({ width: 1440, height: 1000 });
      checks.push("Intake settings follow active packs; four large tabs work on desktop and 360px");
    }
  }
  checks.push("Existing admin account signs in and all five admin views load from real APIs");
  await page.setViewportSize({ width: 360, height: 800 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: fileURLToPath(new URL("live-catalog-mobile.png", output)), fullPage: true });
  await page.getByRole("button", { name: "Không gian làm việc" }).click();
  await page.getByRole("link", { name: "Không gian tác nghiệp" }).click();
  await page.getByRole("heading", { name: "Phiên bản đang dùng", exact: true }).waitFor();
  await page.screenshot({ path: fileURLToPath(new URL("legacy-admin-preserved.png", output)), fullPage: true });
  checks.push("Old admin link opens original Packs UI; new catalog fits 360px");
  const reporter = await login("reporter");
  await reporter.page.getByRole("heading", { name: "Cần quyền quản trị" }).waitFor();
  assert.deepEqual(reporter.adminCalls, []);
  checks.push("Real reporter account cannot mount admin APIs");
  assert.deepEqual(errors, []);
  await writeFile(new URL("live-report.json", output), JSON.stringify({ checks, pageErrors: errors }, null, 2));
  for (const check of checks) console.log("PASS: " + check);
} finally { await browser.close(); }
