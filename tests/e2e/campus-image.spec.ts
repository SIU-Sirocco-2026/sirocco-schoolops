// SPDX-License-Identifier: Apache-2.0
import { test, expect, type Page } from "./fixtures.js";
import { readFileSync } from "node:fs";

const settings = Object.fromEntries(readFileSync(".env", "utf8").split(/\r?\n/)
  .filter(line => line && !line.startsWith("#"))
  .map(line => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]));
async function openAsset(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill("coordinator");
  await page.getByLabel(/Password|Mật khẩu/, { exact: true }).fill(settings.DEMO_PASSWORD!);
  await page.getByRole("button", { name: /Sign In|Đăng nhập/, exact: true }).click();
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeVisible();
  await page.goto("/?view=campus");
  await page.getByLabel("Tìm trong danh mục", { exact: true }).fill("SIU-REF-10001");
  await page.getByRole("button", { name: "Tìm danh mục", exact: true }).click();
  await page.locator(".campus-asset-row").first().click();
  await expect(page.locator(".campus-detail h2")).toHaveText("Điều hòa LEW101");
}

test("asset image opens larger at every viewport and returns focus after keyboard, button and backdrop close", async ({ page }, info) => {
  await openAsset(page);
  const opener = page.getByRole("button", { name: "Phóng to ảnh minh họa: Điều hòa LEW101", exact: true });
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const thumbnail = await opener.boundingBox();
    await opener.focus();
    await page.keyboard.press("Enter");
    const viewer = page.getByRole("dialog", { name: "Ảnh minh họa: Điều hòa LEW101", exact: true });
    await expect(viewer).toBeVisible();
    const image = viewer.locator("img");
    await expect.poll(() => image.evaluate(n => n.complete && n.naturalWidth > 0)).toBe(true);
    expect((await image.boundingBox())!.width).toBeGreaterThan(thumbnail!.width * 1.5);
    await expect(viewer.getByRole("button", { name: "Đóng xem ảnh", exact: true })).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(viewer.getByRole("link", { name: "Nguồn ảnh minh họa", exact: true })).toHaveAttribute("href", /commons.wikimedia.org/);
    await page.keyboard.press("Shift+Tab");
    await expect(viewer.getByRole("link", { name: "Nguồn ảnh minh họa", exact: true })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(viewer.getByRole("button", { name: "Đóng xem ảnh", exact: true })).toBeFocused();
    await page.screenshot({ path: info.outputPath(`zoom-${width}.png`) });
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
  }
  await opener.click();
  await page.getByRole("button", { name: "Đóng xem ảnh", exact: true }).click();
  await expect(opener).toBeFocused();
  await opener.click();
  await page.mouse.click(4, 4);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(page.getByRole("button", { name: "Lưu hồ sơ", exact: true })).toHaveCount(0);
});

test("failed catalog image can retry without losing the asset detail", async ({ page }) => {
  await page.route("**/brand/catalog/ac.jpg", route => route.abort());
  await openAsset(page);
  await page.getByRole("button", { name: "Phóng to ảnh minh họa: Điều hòa LEW101", exact: true }).click();
  const viewer = page.getByRole("dialog", { name: "Ảnh minh họa: Điều hòa LEW101", exact: true });
  await expect(viewer.getByRole("alert")).toContainText("Chưa tải được ảnh minh họa");
  await page.unroute("**/brand/catalog/ac.jpg");
  await viewer.getByRole("button", { name: "Thử tải lại ảnh", exact: true }).click();
  await expect.poll(() => viewer.locator("img").evaluate(n => n.complete && n.naturalWidth > 0)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".campus-detail h2")).toHaveText("Điều hòa LEW101");
});
