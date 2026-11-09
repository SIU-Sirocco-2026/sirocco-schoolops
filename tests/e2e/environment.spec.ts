// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test, expect } from "./fixtures.js";
import { readFileSync } from "node:fs";
const env = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
test.beforeEach(async ({ page }) => {
  if (process.env.SIROCCO_FRONTEND_PREVIEW)
    await page.route("http://localhost:18228/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) return route.continue();
      // OIDC redirects can load the unchanged gateway index. Map its hashed assets
      // to the new production bundle for this opt-in frontend-only check.
      const html = readFileSync("apps/web/dist/index.html", "utf8");
      const asset = /^\/assets\/index-[^/]+\.js$/.test(url.pathname)
        ? html.match(/src="([^"]+\.js)"/)?.[1]
        : /^\/assets\/index-[^/]+\.css$/.test(url.pathname)
          ? html.match(/href="([^"]+\.css)"/)?.[1]
          : undefined;
      const response = await route.fetch({
        url: "http://127.0.0.1:5174" + (asset || url.pathname) + url.search,
      });
      await route.fulfill({ response });
    });
});
async function login(page: any) {
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill("reporter");
  await page
    .getByLabel(/Password|Mật khẩu/, { exact: true })
    .fill(process.env.SIROCCO_TEST_PASSWORD || env.DEMO_PASSWORD!);
  await page
    .getByRole("button", { name: /Sign In|Đăng nhập/, exact: true })
    .click();
}
test("retired G02 bookmarks show a safe exit across reload and browser history", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/g02")) requests.push(r.url());
  });
  await page.goto(
    "/?view=environment&case=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  );
  await login(page);
  await expect(
    page.getByRole("heading", {
      name: "Quan trắc đã ngừng hoạt động trong SchoolOps",
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Môi trường PM2.5", exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Quan trắc đã ngừng hoạt động trong SchoolOps",
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Về không gian làm việc" }).click();
  await expect(page).toHaveURL(/view=g01/);
  await page.goBack();
  await expect(
    page.getByRole("heading", {
      name: "Quan trắc đã ngừng hoạt động trong SchoolOps",
    }),
  ).toBeVisible();
  expect(requests).toEqual([]);
});
test("retirement state fits mobile and returns focus after navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/?view=g02");
  await login(page);
  await expect(
    page.getByRole("button", { name: "Về không gian làm việc" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/retirement-mobile-320.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Về không gian làm việc" }).click();
  await expect(page).toHaveURL(/view=g01/);
  await expect(page.locator("h1")).toBeFocused();
});
