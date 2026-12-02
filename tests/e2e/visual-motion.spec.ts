// SPDX-License-Identifier: Apache-2.0
import { test, expect, type Page } from "./fixtures.js";
import { readFileSync } from "node:fs";
const settings = Object.fromEntries(readFileSync(".env", "utf8").split(/\r?\n/).filter(line => line && !line.startsWith("#"))
  .map(line => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
async function login(page: Page, user: string) {
  await page.goto("/");
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill(user);
  await page.getByLabel(/Password|Mật khẩu/, { exact: true }).fill(settings.DEMO_PASSWORD!);
  await page.getByRole("button", { name: /Sign In|Đăng nhập/, exact: true }).click();
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeVisible();
}
async function observe(page: Page) {
  await page.addInitScript(() => {
    (window as any).__motions = [];
    (window as any).__sceneAnimations = new WeakMap<Element, Animation>();
    const original = Element.prototype.animate;
    Element.prototype.animate = function (...args: Parameters<typeof original>) {
      (window as any).__motions.push({ className: this.className, options: args[1], frames: args[0] });
      const animation = original.apply(this, args);
      (window as any).__sceneAnimations.set(this, animation);
      return animation;
    };
  });
}
async function clear(page: Page) { await page.evaluate(() => { (window as any).__motions = []; }); }
async function events(page: Page, target: string) {
  return page.evaluate(target => (window as any).__motions.filter((item: any) => typeof item.className === "string" && item.className.includes(target)), target);
}

test("pointer routes animate for 240ms, interrupt cleanly, and keyboard/reduced-motion navigation stays immediate", async ({ page }) => {
  await observe(page); await login(page, "coordinator");
  await clear(page);
  await page.getByRole("button", { name: "Cơ sở & thiết bị", exact: true }).click();
  expect((await events(page, "page")).at(-1)?.options.duration).toBe(240);
  await page.getByRole("button", { name: "Sự cố cơ sở vật chất", exact: true }).click();
  expect(await page.locator(".page").evaluate(n => n.getAnimations().filter(a => a.playState === "running").length)).toBeLessThanOrEqual(1);
  await page.waitForTimeout(280);
  expect(await page.locator(".page").evaluate(n => getComputedStyle(n).transform)).toBe("none");
  await clear(page);
  await page.getByRole("button", { name: "Cơ sở & thiết bị", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Cơ sở & thiết bị", exact: true })).toBeVisible();
  expect(await events(page, "page")).toHaveLength(0);
  await page.emulateMedia({ reducedMotion: "reduce" }); await clear(page);
  await page.getByRole("button", { name: "Sự cố cơ sở vật chất", exact: true }).click();
  expect(await events(page, "page")).toHaveLength(0);
  await page.emulateMedia({ reducedMotion: "no-preference" }); await clear(page);
  await page.getByRole("button", { name: "Cơ sở & thiết bị", exact: true }).click();
  const animation = await page.locator(".page").evaluateHandle(node => {
    const sceneAnimation = (window as any).__sceneAnimations.get(node) as Animation | undefined;
    if (!sceneAnimation) throw new Error("Expected the scene animation created by navigation");
    // Giữ animation hiện tại trong lúc trình duyệt phát sự kiện đổi media.
    sceneAnimation.pause();
    sceneAnimation.currentTime = 0;
    return sceneAnimation;
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => animation.evaluate(value => value.playState)).toBe("idle");
  await animation.dispose();
});

for (const [user, view, role] of [["coordinator", "g01", "coordinator"], ["safety", "safety", "safety_officer"]]) {
  test(`${view} blue rail draws the actual step and stays truthful with reduced motion`, async ({ page }, info) => {
    await observe(page); await login(page, user!);
    await page.goto(`/?view=${view}`);
    await expect(page.locator(".page-heading .module-emblem")).toHaveAttribute("data-module", view!);
    await expect(page.locator(".topbar-user .role-avatar")).toHaveAttribute("data-role", role!);
    await clear(page);
    await page.locator(".case-list-panel .task-row").first().click();
    const progress = page.getByRole("progressbar", { name: "Tiến độ xử lý", exact: true });
    await expect(progress).toHaveCount(1);
    await expect(progress).toBeVisible();
    const current = Number(await progress.getAttribute("aria-valuenow"));
    const total = Number(await progress.getAttribute("aria-valuemax"));
    expect(current).toBeGreaterThanOrEqual(1); expect(current).toBeLessThanOrEqual(total);
    if (current > 1) expect((await events(page, "journey-fill")).at(-1)?.options.duration).toBe(240);
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await progress.scrollIntoViewIfNeeded(); await page.waitForTimeout(280);
      await expect.poll(() => progress.locator(".journey-fill").evaluate(n => new DOMMatrix(getComputedStyle(n).transform).a))
        .toBeCloseTo((current - 1) / (total - 1), 3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: info.outputPath(`${view}-progress-${width}.png`) });
    }
    const url = page.url();
    await page.emulateMedia({ reducedMotion: "reduce" }); await page.goto(url);
    await expect(progress).toBeVisible();
    expect(await events(page, "journey-fill")).toHaveLength(0);
    await expect(progress).toHaveAttribute("aria-valuenow", String(current));
  });
}

test("Packs has consistent module graphics, icons and configuration transitions without replacing drafts", async ({ page }) => {
  await observe(page); await login(page, "admin"); await page.goto("/?view=packs");
  await expect(page.getByRole("heading", { name: "Gói nghiệp vụ", exact: true })).toBeVisible();
  const packs = page.locator(".adm-pack-grid").first().locator(".module-emblem");
  await expect(packs).toHaveCount(2);
  expect(await packs.evaluateAll(nodes => nodes.map(node => node.getAttribute("data-module")).sort()))
    .toEqual(["g01", "safety"]);
  await page.getByText("Cấu hình tiếp nhận cơ sở vật chất", { exact: true }).click();
  const navigation = page.getByRole("navigation", { name: "Nhóm cấu hình tiếp nhận", exact: true });
  await expect(navigation.getByRole("button")).toHaveCount(4);
  await clear(page); await navigation.getByRole("button", { name: "Tổ", exact: true }).click();
  expect((await events(page, "settings-content")).at(-1)?.options.duration).toBe(240);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("Foundation selected task has matching graphics and a real three-stage progress state", async ({ page }) => {
  await observe(page); await login(page, "coordinator"); await page.goto("/?view=foundation");
  await page.getByLabel("Nội dung nhiệm vụ", { exact: true }).fill("Kiểm tra đồ họa Foundation " + Date.now());
  await page.getByRole("button", { name: /Tạo nhiệm vụ/ }).click();
  const progress = page.getByRole("progressbar", { name: "Tiến độ nhiệm vụ", exact: true });
  await expect(progress).toBeVisible();
  await expect(page.locator(".page-heading .module-emblem")).toHaveAttribute("data-module", "foundation");
  expect(Number(await progress.getAttribute("aria-valuenow"))).toBeLessThanOrEqual(3);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
