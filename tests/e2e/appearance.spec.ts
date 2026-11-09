// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test, expect } from "./fixtures.js";

test("G01 uses frosted navigation, opaque reading surfaces and responsive keyboard navigation", async ({
  page,
}, info) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /^(?:Vận hành trường học|Cổng vận hành cơ sở SIU)$/, exact: true }),
  ).toBeVisible();
  const logo = page.locator(".brand-mark");
  await expect(logo).toBeVisible();
  expect(
    await logo.evaluate(
      (node: HTMLImageElement) => node.complete && node.naturalWidth > 0,
    ),
  ).toBe(true);
  expect(
    await page
      .locator(".topbar")
      .evaluate((node) => getComputedStyle(node).backdropFilter),
  ).toContain("blur(");
  expect(
    await page
      .locator(".welcome")
      .evaluate((node) => getComputedStyle(node).backdropFilter),
  ).toBe("none");
  await expect(
    page.getByRole("button", { name: "Giảm hiệu ứng", exact: true }),
  ).toHaveCount(0);
  for (const width of [320, 390, 712, 768, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(
      page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath(`welcome-${width}.png`),
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const media = await page.context().newCDPSession(page);
  await media.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
  });
  expect(
    await page.evaluate(
      () => matchMedia("(prefers-reduced-transparency: reduce)").matches,
    ),
  ).toBe(true);
  await expect(page.locator(".topbar")).toHaveCSS("backdrop-filter", "none");
  // Chromium serializes opaque sRGB colors as rgb() and translucent ones as rgba().
  await expect(page.locator(".topbar")).toHaveCSS("background-color", /^rgb\(/);
  await media.send("Emulation.setEmulatedMedia", { features: [] });
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await expect(
    page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }),
  ).toBeEnabled();
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }),
  ).toBeEnabled();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("link", { name: "Đến nội dung chính", exact: true }),
  ).toBeFocused();
});
