// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test, expect } from "./fixtures.js";
import { readFileSync } from "node:fs";
const env = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => {
      const index = line.indexOf("=");
      return [line.slice(0, index), line.slice(index + 1)];
    }),
);

// Invoked only by the isolated deployment reconfiguration verifier.
if (process.env.SIROCCO_EXPECTED_PACKS === "g01,g03") {
  test("disabled G02 is hidden in navigation and direct URLs show its maintenance state", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
    await page
      .getByLabel("Tên đăng nhập hoặc email", { exact: true })
      .fill("environment");
    await page.getByLabel("Mật khẩu", { exact: true }).fill(env.DEMO_PASSWORD!);
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Đăng xuất", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Môi trường PM2.5", exact: true }),
    ).toHaveCount(0);
    await page.goto("/?view=environment");
    await expect(page.getByRole("status")).toContainText(
      "Không gian này đang tạm tắt",
    );
    await expect(
      page.getByRole("button", { name: "Môi trường PM2.5", exact: true }),
    ).toHaveCount(0);
  });
}
