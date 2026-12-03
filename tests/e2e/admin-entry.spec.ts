// SPDX-License-Identifier: Apache-2.0
import { test, expect } from "./fixtures.js";
import { readFileSync } from "node:fs";
import { parseLocalEnv } from "../../scripts/local-config.mjs";

test("admin enters the official workspace, saves email and keeps access to operational tools", async ({ page }, info) => {
  test.setTimeout(90000);
  const env = parseLocalEnv(readFileSync(".env", "utf8"));
  await page.goto("/");
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill("admin");
  await page.getByLabel(/Password|Mật khẩu/, { exact: true }).fill(env.DEMO_PASSWORD!);
  await page.getByRole("button", { name: /Sign In|Đăng nhập/, exact: true }).click();
  await expect(page).toHaveURL(/\/admin\.html\?view=admin-overview/);
  await expect(page.getByRole("heading", { name: "Tổng quan", exact: true })).toBeVisible();
  await page.getByRole("link", { name: /Tài khoản & phân quyền/ }).click();
  await expect(page.getByRole("heading", { name: "Tài khoản & phân quyền" })).toBeVisible();
  if (process.env.SIROCCO_CORE_DIRECTORY) {
    await page.getByRole("button", { name: "Tạo tài khoản", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Tạo tài khoản mới" })).toBeVisible();
    await page.getByRole("button", { name: "Đóng tài khoản", exact: true }).click();
  } else {
    await expect(page.getByRole("alert")).toContainText("Quản lý tài khoản cần kết nối Sirocco Core");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Email của tôi" }).click();
  const dialog = page.getByRole("dialog", { name: "Email nhận thông báo" });
  const address = dialog.getByLabel("Email của bạn", { exact: true });
  const email = `admin-${Date.now()}@example.invalid`;
  await address.fill(email);
  await dialog.getByRole("button", { name: "Lưu email" }).click();
  await expect(dialog.getByRole("status")).toContainText("Đã lưu");
  await dialog.getByRole("button", { name: "Đóng", exact: true }).click();
  await page.getByRole("button", { name: "Email của tôi" }).click();
  await expect(address).toHaveValue(email);
  await page.screenshot({ path: info.outputPath("admin-email-mobile.png") });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: /Cơ sở & danh mục/ }).click();
  await expect(page).toHaveURL(/\/admin\.html\?view=admin-catalog/);
  await expect(page.locator(".adm-campus .campus-overview h2")).toHaveCSS(
    "color",
    "rgb(255, 255, 255)",
  );
  await page.goto("/?view=packs");
  await expect(page).toHaveURL(/\/admin\.html\?view=admin-packs/);
  await page.getByRole("link", { name: "Không gian tác nghiệp" }).click();
  await expect(page).toHaveURL(/view=foundation/);
  await expect(page.getByRole("heading", { name: "Nhiệm vụ nền tảng", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Quản trị hệ thống", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tổng quan", exact: true })).toBeVisible();
});
