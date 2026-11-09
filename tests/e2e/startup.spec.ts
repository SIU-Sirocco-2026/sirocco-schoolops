// SPDX-License-Identifier: Apache-2.0
import { test, expect, type Page } from "./fixtures.js";
import { readFileSync } from "node:fs";

const settings = Object.fromEntries(readFileSync(".env", "utf8").split(/\r?\n/)
  .filter(line => line && !line.startsWith("#"))
  .map(line => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
const cacheKey = "schoolops:startup-brand:v1";
async function login(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill("coordinator");
  await page.getByLabel(/Password|Mật khẩu/, { exact: true }).fill(settings.DEMO_PASSWORD!);
  await page.getByRole("button", { name: /Sign In|Đăng nhập/, exact: true }).click();
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeVisible();
}

test("cold startup never renders the old logo or guest navigation while identity is pending", async ({ page }, info) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const oldMarks: string[] = [];
  page.on("request", r => { if (r.url().includes("/brand/schoolops-mark")) oldMarks.push(r.url()); });
  await page.route(/\/api\/(config|institution)$/, async route => { await gate; await route.continue(); });
  await page.goto("/?view=campus");
  await expect(page.locator(".startup-workspace")).toBeVisible();
  await expect(page.locator(".guest-workspace, .home-header-links, .sidebar")).toHaveCount(0);
  await expect(page.locator(".startup-mark-placeholder")).toHaveCount(1);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await page.locator(".startup-card").boundingBox();
    expect(Math.abs(box!.x + box!.width / 2 - width / 2)).toBeLessThan(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`cold-${width}.png`) });
  }
  release();
  await expect(page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ })).toBeVisible();
  await expect(page.locator(".home-brand img")).toHaveAttribute("src", "/brand/siu-seal.png");
  expect(oldMarks).toEqual([]);
  const cached = await page.evaluate(key => JSON.parse(localStorage.getItem(key)!), cacheKey);
  expect(Object.keys(cached).sort()).toEqual(["code", "markUrl", "savedAt", "title"]);
});

test("authenticated F5 keeps SIU identity, deep route and a stable startup until membership is ready", async ({ page }, info) => {
  await login(page);
  await page.goto("/?view=campus");
  await expect(page.getByRole("heading", { name: "Cơ sở & thiết bị", exact: true })).toBeVisible();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/me", async route => { await gate; await route.continue(); });
  const me = page.waitForRequest("**/api/me");
  await page.reload();
  await me;
  await expect(page.locator(".startup-brand img")).toHaveAttribute("src", "/brand/siu-seal.png");
  await expect(page.locator(".startup-brand h1")).toHaveText("SIU SchoolOps");
  await expect(page.locator(".guest-workspace, .home-header-links, .sidebar")).toHaveCount(0);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`refresh-${width}.png`) });
  }
  release();
  await expect(page.getByRole("heading", { name: "Cơ sở & thiết bị", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await page.reload();
    await expect(page.getByRole("heading", { name: "Cơ sở & thiết bị", exact: true })).toBeVisible();
    await expect(page.locator(".brand-mark").first()).toHaveAttribute("src", "/brand/siu-seal.png");
    expect(new URL(page.url()).searchParams.get("view")).toBe("campus");
  }
});

test("startup errors keep the approved brand and retry restores the application", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ })).toBeVisible();
  await page.route("**/api/institution", route => route.fulfill({ status: 503, contentType: "application/json", body: "{}" }));
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Chưa tải được thông tin cơ sở");
  await expect(page.locator(".startup-brand img")).toHaveAttribute("src", "/brand/siu-seal.png");
  await expect(page.locator(".guest-workspace")).toHaveCount(0);
  await page.unroute("**/api/institution");
  await page.getByRole("button", { name: "Thử kết nối lại", exact: true }).click();
  await expect(page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ })).toBeVisible();
});

test("blocked brand storage still boots using the live profile", async ({ page }) => {
  await page.addInitScript(key => {
    const get = Storage.prototype.getItem, set = Storage.prototype.setItem;
    Storage.prototype.getItem = function (name) { if (name === key) throw new Error("Storage unavailable"); return get.call(this, name); };
    Storage.prototype.setItem = function (name, value) { if (name === key) throw new Error("Storage unavailable"); return set.call(this, name, value); };
  }, cacheKey);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ })).toBeVisible();
  await expect(page.locator(".home-brand img")).toHaveAttribute("src", "/brand/siu-seal.png");
});
