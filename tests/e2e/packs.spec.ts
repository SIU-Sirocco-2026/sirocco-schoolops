// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test, expect } from "./fixtures.js";
import { readFileSync } from "node:fs";
import { client } from "../../scripts/test-client.mjs";
const env = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
test("admin sees active and installed pack revisions and rejected validation errors", async ({
  page,
}) => {
  const c = await client();
  const rejected = await c.call(
    "admin",
    "/packs/validate",
    { manifest: { id: "g01", version: "broken" } },
    400,
  );
  await page.goto("/");
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill("admin");
  await page
    .getByLabel(/Password|Mật khẩu/, { exact: true })
    .fill(env.DEMO_PASSWORD!);
  await page
    .getByRole("button", { name: /Sign In|Đăng nhập/, exact: true })
    .click();
  await page
    .getByRole("link", { name: /^Gói nghiệp vụ/ })
    .click();
  const revisions = page.locator(".adm-pack-card");
  const activated = revisions.filter({ hasText: "Đang kích hoạt" });
  await expect(activated.filter({ hasText: "G01 · Phiên bản" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Phiên bản đã nạp" })).toBeVisible();
  const invalid = page
    .locator(".adm-timeline > li")
    .filter({ hasText: "Kiểm tra chưa đạt" })
    .first();
  await expect(invalid.locator(".adm-failed")).toBeVisible();
  await invalid.getByText(/Chi tiết lỗi/).click();
  const errors = rejected.errors || rejected.error?.details?.errors;
  expect(Array.isArray(errors) && errors.length > 0).toBe(true);
  for (const error of errors)
    await expect(invalid).toContainText(typeof error === "string" ? error : error.message);
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/phase4-pack-admin-mobile.png",
    fullPage: true,
  });
});
