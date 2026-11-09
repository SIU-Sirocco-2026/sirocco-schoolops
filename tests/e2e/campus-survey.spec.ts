// SPDX-License-Identifier: Apache-2.0
import { test, expect, type Page } from "./fixtures.js";
import { readFileSync } from "node:fs";
const settings = Object.fromEntries(readFileSync(".env", "utf8").split(/\r?\n/).filter(x => x && !x.startsWith("#"))
  .map(x => [x.slice(0, x.indexOf("=")), x.slice(x.indexOf("=") + 1)]));
async function login(page: Page) {
  await page.goto("/"); await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill("coordinator");
  await page.getByLabel(/Password|Mật khẩu/, { exact: true }).fill(settings.DEMO_PASSWORD!);
  await page.getByRole("button", { name: /Sign In|Đăng nhập/, exact: true }).click();
  await expect(page.getByRole("button", { name: "Đăng xuất", exact: true })).toBeVisible();
}

test("supplied survey is available on Home and has six campuses with sourced unknowns and original notes", async ({ page }) => {
  await page.goto("/"); await page.getByRole("button", { name: "Bản đồ & khảo sát", exact: true }).click();
  const survey = page.getByRole("region", { name: "Bản đồ và khảo sát cơ sở SIU", exact: true });
  await expect(survey.getByRole("group", { name: "Chọn cơ sở khảo sát", exact: true }).getByRole("button")).toHaveCount(6);
  await survey.getByRole("button", { name: "Đông A", exact: true }).click();
  const floors = survey.getByRole("region", { name: "Khảo sát tầng của Đông A Campus", exact: true });
  await expect(floors.locator(".survey-floor-list > li")).toHaveCount(7);
  await expect(floors.locator(".survey-floor-list > li").nth(1)).toContainText("Chưa ghi số phòng");
  await expect(floors.locator(".survey-floor-list > li").nth(5)).toContainText("4 phòng ghi nhận");
  await expect(floors).toContainText("sàn khởi nghiệp");
  await floors.getByText("Ghi chú gốc trong bảng khảo sát", { exact: true }).click();
  await expect(floors).toContainText("A7 Tầng 4: 4 phòng + sàn khởi nghiệp");
  await survey.getByRole("button", { name: "SIU Graduate School", exact: true }).click();
  await expect(survey).toContainText("Bảng ghi 2 tầng");
  await expect(survey.locator(".survey-floor-list")).toHaveCount(0);
  await expect(survey).toContainText("chưa có phòng hoặc tài sản tương ứng");
  await expect(survey.getByRole("link", { name: "Nguồn khảo sát", exact: true })).toHaveAttribute("href", /1HZKsRf0zyd1d8sEgu3ClmGtqKlcWwXlfbM117Rbq2qg/);
});

test("map zoom, native scrolling, Escape and return focus work at all four widths", async ({ page }, info) => {
  await login(page); await page.goto("/?view=campus");
  await page.getByRole("button", { name: "Bản đồ & khảo sát", exact: true }).click();
  const survey = page.getByRole("region", { name: "Bản đồ và khảo sát cơ sở SIU", exact: true });
  const opener = survey.locator(".campus-map-open");
  await opener.scrollIntoViewIfNeeded();
  await expect.poll(() => opener.locator("img").evaluate(image => ({
    ready: image.complete && image.naturalWidth > 0,
    source: new URL(image.currentSrc).pathname,
  }))).toEqual({ ready: true, source: "/brand/siu-thao-dien-map-preview.webp" });
  for(const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Bản đồ SIU Thảo Điền", exact: true });
    await expect(dialog).toBeVisible(); await expect(dialog.getByRole("button", { name: "Đóng bản đồ", exact: true })).toBeFocused();
    await expect.poll(() => dialog.locator("img").evaluate(n => n.complete && n.naturalWidth > 0)).toBe(true);
    await expect(dialog.locator("img")).toHaveAttribute("src", "/brand/siu-thao-dien-map.png");
    await dialog.getByRole("button", { name: "Phóng to bản đồ", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Vừa khung bản đồ", exact: true })).toHaveText("150%");
    expect(await dialog.locator(".campus-map-canvas").evaluate(n => n.scrollWidth > n.clientWidth)).toBe(true);
    await dialog.locator(".campus-map-canvas").evaluate(n => { n.scrollLeft = 100; });
    expect(await dialog.locator(".campus-map-canvas").evaluate(n => n.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`map-${width}.png`) });
    await dialog.getByRole("button", { name: "Vừa khung bản đồ", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Thu nhỏ bản đồ", exact: true })).toBeDisabled();
    await dialog.getByRole("link", { name: "Mở ảnh gốc", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Vừa khung bản đồ", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("link", { name: "Mở ảnh gốc", exact: true })).toBeFocused();
    await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(opener).toBeFocused();
  }
  await survey.getByRole("button", { name: "Eliot", exact: true }).click();
  await expect(survey).toContainText("7, 9 Tống Hữu Định");
  await survey.getByRole("button", { name: "Xem ảnh và danh mục Eliot", exact: true }).click();
  const hall = page.getByRole("dialog", { name: "Eliot Hall", exact: true });
  await expect(hall.getByRole("region", { name: "Khảo sát tầng của Eliot Campus", exact: true })).toBeVisible();
  await expect(hall.getByRole("region", { name: "Khảo sát tầng của Eliot Campus", exact: true }).locator(".survey-floor-list > li")).toHaveCount(4);
  await hall.getByText("Danh mục phòng giả lập", { exact: true }).click();
  await hall.getByRole("button", { name: "Xem phòng tầng 2 tại Eliot Hall", exact: true }).click();
  await expect(page.getByLabel("Tầng", { exact: true })).toHaveValue("2");
  await expect(page.locator(".campus-room-grid article")).toHaveCount(4);
});

test("survey and demo data remain visually separate without horizontal overflow", async ({ page }, info) => {
  await login(page); await page.goto("/?view=campus");
  for(const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole("button", { name: "Bản đồ & khảo sát", exact: true }).click();
    const survey = page.getByRole("region", { name: "Bản đồ và khảo sát cơ sở SIU", exact: true });
    await survey.getByRole("button", { name: "Lewis", exact: true }).click();
    await expect(survey).toContainText("1 hội trường, 1 phòng học, 2 phòng giáo viên");
    await survey.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`survey-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "Ảnh các tòa nhà", exact: true }).click();
    await expect(page.locator(".hall-card")).toHaveCount(5);
    await expect(page.locator(".hall-card").first()).toContainText("Phòng giả lập");
  }
});
