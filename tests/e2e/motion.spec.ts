// SPDX-License-Identifier: Apache-2.0
import { test, expect, type Page } from "./fixtures.js";
import { readFileSync } from "node:fs";

const settings = Object.fromEntries(readFileSync(".env", "utf8").split(/\r?\n/)
  .filter(line => line && !line.startsWith("#"))
  .map(line => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
async function login(page: Page, user: string) {
  await page.goto("/");
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill(user);
  await page.getByLabel(/Password|Mật khẩu/, { exact: true }).fill(settings.DEMO_PASSWORD!);
  await page.getByRole("button", { name: /Sign In|Đăng nhập/, exact: true }).click();
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeVisible();
}
const moving = (node: HTMLElement) => node.getAnimations().filter(animation => animation.playState === "running").length;

test("guest and gallery motion is interruptible, keyboard immediate and reduced-motion static", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".home-stage")).toHaveCount(4);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.locator(".home-stage").nth(1).click();
    await page.locator(".home-stage").nth(2).click();
    await expect(page.locator(".home-stage").nth(2)).toHaveAttribute("aria-pressed", "true");
    const transition = page.locator(".home-stage-description");
    expect(await transition.evaluate(node =>
      node.getAnimations().every(animation => animation.effect?.getTiming().duration === 240),
    )).toBe(true);
    await expect.poll(() => transition.evaluate(moving)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.locator(".home-stage").first().focus();
  await page.keyboard.press("Enter");
  expect(await page.locator(".home-stage-description").evaluate(moving)).toBe(0);
  await page.locator(".hall-cover").first().click();
  const thumbs = page.locator(".hall-gallery-thumbs button");
  await thumbs.nth(1).click();
  expect(await page.locator(".hall-gallery-frame").evaluate(moving)).toBeGreaterThan(0);
  await thumbs.first().click();
  await expect.poll(() => page.locator(".hall-gallery-frame").evaluate(moving)).toBe(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await thumbs.nth(1).click();
  expect(await page.locator(".hall-gallery-frame").evaluate(moving)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".hall-cover").first()).toBeFocused();
});

test("Campus floor map follows the selected floor and room without losing scope or focus", async ({ page }) => {
  await login(page, "coordinator");
  await page.goto("/?view=campus");
  await page.locator(".hall-cover").first().click();
  await page.getByRole("dialog").locator(".hall-floor-stack").getByRole("button", { name: /^Tầng 2\b/ }).click();
  await expect(page.getByLabel("Tầng", { exact: true })).toHaveValue("2");
  const floor2 = await page.locator(".campus-floor-marker").getAttribute("style");
  await page.getByLabel("Tầng", { exact: true }).selectOption("3");
  await expect(page.locator(".campus-context")).toContainText("Tầng 3");
  expect(await page.locator(".campus-floor-marker").getAttribute("style")).not.toBe(floor2);
  const room = page.locator(".campus-room-grid article").first();
  const title = await room.locator("h3").innerText();
  await room.getByRole("button", { name: /Xem thiết bị của phòng/ }).click();
  const roomLabel = title.includes(" · ") ? title.split(" · ").slice(1).join(" · ") : title;
  await expect(page.locator(".campus-context")).toContainText(roomLabel);
  await expect(page.getByRole("heading", { name: "Danh mục cơ sở vật chất", exact: true })).toBeFocused();
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
