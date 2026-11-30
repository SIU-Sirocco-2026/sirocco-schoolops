// SPDX-License-Identifier: Apache-2.0
import { test, expect } from "./fixtures.js";
import { readFileSync } from "node:fs";
import { parseLocalEnv } from "../../scripts/local-config.mjs";

test("admin signs in to the official workspace and can open account creation", async ({ page }) => {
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
  await page.getByRole("button", { name: "Tạo tài khoản", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Tạo tài khoản mới" })).toBeVisible();
  await page.getByRole("button", { name: "Đóng tài khoản", exact: true }).click();
  await page.goto("/?view=packs");
  await expect(page).toHaveURL(/\/admin\.html\?view=admin-packs/);
  await page.getByRole("link", { name: "Không gian tác nghiệp" }).click();
  await expect(page).toHaveURL(/view=foundation/);
  await expect(page.getByRole("heading", { name: "Nhiệm vụ nền tảng", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Quản trị hệ thống", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tổng quan", exact: true })).toBeVisible();
});
