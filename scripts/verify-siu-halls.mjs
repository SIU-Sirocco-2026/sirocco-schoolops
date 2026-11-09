// SPDX-License-Identifier: Apache-2.0
// Read-only verification of the local SIU photo directory and room navigation.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { chromium, expect as rawExpect } from "@playwright/test";
import { parseLocalEnv, localUrls } from "./local-config.mjs";

const [directoryArg, outputArg] = process.argv.slice(2);
assert.ok(
  directoryArg && outputArg,
  "Usage: node scripts/verify-siu-halls.mjs <demo-directory> <output>",
);
const directory = resolve(directoryArg),
  output = resolve(outputArg);
const env = parseLocalEnv(await readFile(join(directory, ".env"), "utf8"));
assert.equal(env.COMPOSE_PROJECT_NAME, "schoolops-university-check");
const { webOrigin } = localUrls(env);
assert.equal(webOrigin, "http://localhost:18098");
await mkdir(output, { recursive: true });
const expect = rawExpect.configure({ timeout: 20000 });
const browser = await chromium.launch({ headless: true });
const errors = [],
  checks = [];
async function check(label, fn) {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
}
async function capture(page, name, fullPage = true) {
  await page.evaluate(async () => {
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    );
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
    name + " horizontal overflow",
  );
  await page.screenshot({ path: join(output, name + ".png"), fullPage });
}
try {
  const profile = await (await fetch(webOrigin + "/api/institution")).json();
  const halls = profile.halls;
  assert.equal(halls.length, 5);
  const guest = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  guest.on("pageerror", (e) => errors.push(e.message));
  guest.on("response", (response) => {
    if (response.url().includes("/brand/") && !response.ok())
      errors.push("Image HTTP " + response.status() + " " + response.url());
  });
  await guest.goto(webOrigin);
  await expect(guest.locator(".hall-cover")).toHaveCount(5);
  await check(
    "five distinct sourced pictures load directly in the hall cards",
    async () => {
      await expect
        .poll(() =>
          guest
            .locator(".hall-cover img")
            .evaluateAll(
              (nodes) =>
                nodes.filter((n) => n.complete && n.naturalWidth > 0).length,
            ),
        )
        .toBe(5);
      assert.equal(
        new Set(
          await guest
            .locator(".hall-cover img")
            .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("src"))),
        ).size,
        5,
      );
      await expect(
        guest
          .locator(".hall-card")
          .filter({ hasText: "McCarthy Hall" })
          .locator(".hall-cover-caption"),
      ).toContainText("Phối cảnh");
      await expect(
        guest
          .locator(".hall-card")
          .filter({ hasText: "Eliot Hall" })
          .locator(".hall-cover-caption"),
      ).toContainText("Phối cảnh");
      for (const picture of await guest.locator(".hall-cover img").all()) {
        await picture.scrollIntoViewIfNeeded();
        await picture.evaluate((node) => node.decode());
      }
      await guest
        .locator(".hall-directory")
        .screenshot({ path: join(output, "hall-cards-desktop.png") });
    },
  );
  await check(
    "each hall opens its own accessible gallery, labels and source; Escape restores focus",
    async () => {
      for (const hall of halls) {
        const opener = guest.getByRole("button", {
          name: new RegExp("Khám phá " + hall.name + "$"),
        });
        await opener.click();
        const dialog = guest.getByRole("dialog", {
          name: hall.name,
          exact: true,
        });
        await expect(dialog).toBeVisible();
        await expect(
          dialog.getByRole("heading", { name: hall.name, exact: true }),
        ).toBeVisible();
        await expect(dialog.locator(".hall-gallery-stage img")).toBeVisible();
        await expect
          .poll(() =>
            dialog
              .locator(".hall-gallery-stage img")
              .evaluate((n) => n.complete && n.naturalWidth > 0),
          )
          .toBe(true);
        await expect(dialog.locator(".hall-floor-stack > div")).toHaveCount(
          hall.floors,
        );
        const thumbs = dialog.locator(".hall-gallery-thumbs button");
        for (let i = 0; i < (await thumbs.count()); i++) {
          await thumbs.nth(i).click();
          await expect(thumbs.nth(i)).toHaveAttribute("aria-pressed", "true");
          await expect
            .poll(() =>
              dialog
                .locator(".hall-gallery-stage img")
                .evaluate((n) => n.complete && n.naturalWidth > 0),
            )
            .toBe(true);
        }
        await expect(dialog.locator(".hall-media-source")).toHaveAttribute(
          "href",
          /file\.siu\.edu\.vn.*#page=/,
        );
        await guest.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        await expect(opener).toBeFocused();
      }
    },
  );
  await check(
    "gallery traps keyboard focus and honours reduced motion",
    async () => {
      await guest.emulateMedia({
        reducedMotion: "reduce",
        colorScheme: "dark",
      });
      const opener = guest.getByRole("button", {
        name: /Khám phá Lewis Hall$/,
      });
      await opener.focus();
      await guest.keyboard.press("Enter");
      const dialog = guest.getByRole("dialog", { name: "Lewis Hall" });
      await expect(dialog).toBeVisible();
      for (let i = 0; i < 12; i++) {
        await guest.keyboard.press("Tab");
        assert.equal(
          await dialog.evaluate((n) => n.contains(document.activeElement)),
          true,
        );
      }
      assert.equal(
        await dialog.evaluate((n) => getComputedStyle(n).animationName),
        "none",
      );
      assert.equal(
        await dialog
          .locator(".hall-gallery-stage")
          .evaluate((n) => getComputedStyle(n).animationName),
        "none",
      );
      await guest.keyboard.press("Escape");
      await guest.emulateMedia({
        reducedMotion: "no-preference",
        colorScheme: "light",
      });
    },
  );
  await check(
    "cards and galleries remain usable at 320, 390 and 768 pixels",
    async () => {
      for (const width of [320, 390, 768]) {
        await guest.setViewportSize({ width, height: 900 });
        await capture(guest, "hall-portal-" + width);
        await guest
          .getByRole("button", { name: /Khám phá Đông A Hall$/ })
          .click();
        const dialog = guest.getByRole("dialog", { name: "Đông A Hall" });
        await expect(dialog).toBeVisible();
        assert.equal(
          await dialog.evaluate((n) => n.scrollWidth <= n.clientWidth + 1),
          true,
        );
        await capture(guest, "hall-gallery-" + width, false);
        await dialog
          .getByRole("button", { name: "Đóng chi tiết tòa nhà" })
          .click();
        await expect(dialog).toHaveCount(0);
      }
    },
  );
  await check(
    "missing media shows an accessible fallback without breaking exploration",
    async () => {
      const page = await browser.newPage({
        viewport: { width: 390, height: 900 },
      });
      await page.route("**/brand/halls/eliot-perspective-card.webp", (route) =>
        route.abort(),
      );
      await page.goto(webOrigin);
      const opener = page.getByRole("button", {
        name: /Khám phá Eliot Hall$/,
      });
      await opener.scrollIntoViewIfNeeded();
      await expect(
        opener.getByRole("img", { name: /Không tải được hình/ }),
      ).toBeVisible();
      await opener.click();
      await expect(
        page.getByRole("dialog", { name: "Eliot Hall" }),
      ).toBeVisible();
      await expect(page.locator(".hall-gallery-stage img")).toBeVisible();
      await page.close();
    },
  );
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(webOrigin);
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill("coordinator");
  await page
    .getByLabel(/Password|Mật khẩu/, { exact: true })
    .fill(env.DEMO_PASSWORD);
  await page
    .getByRole("button", { name: /Sign In|Đăng nhập/, exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Đăng xuất", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Cơ sở & thiết bị", exact: true })
    .click();
  await check(
    "gallery floor navigation selects the correct building, floor and room register",
    async () => {
      for (const hall of halls) {
        await page
          .getByRole("button", {
            name: new RegExp("Khám phá " + hall.name + "$"),
          })
          .click();
        const dialog = page.getByRole("dialog", {
          name: hall.name,
          exact: true,
        });
        await dialog
          .getByRole("button", {
            name: `Xem phòng tầng 2 tại ${hall.name}`,
            exact: true,
          })
          .click();
        await expect(page.locator(".hall-explorer")).toHaveCount(0);
        await expect(page.getByLabel("Tòa nhà", { exact: true })).toHaveValue(
          hall.id,
        );
        await expect(page.getByLabel("Tầng", { exact: true })).toHaveValue("2");
        await expect(page.locator(".campus-room-grid article")).toHaveCount(4);
        await expect(page.locator("#campus-register h2")).toBeFocused();
        await page
          .getByRole("button", {
            name: "Xem phòng tại " + hall.name,
            exact: true,
          })
          .click();
        await expect(page.getByLabel("Tầng", { exact: true })).toHaveValue("");
        await expect(page.locator(".campus-room-grid article")).toHaveCount(
          hall.roomCount,
        );
      }
      await capture(page, "hall-campus-desktop");
      await page.getByRole("button", { name: /Khám phá Lewis Hall$/ }).click();
      await capture(page, "hall-lewis-detail-desktop", false);
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 390, height: 900 });
      await page
        .getByRole("button", { name: /Khám phá Fleming Hall$/ })
        .click();
      await page
        .getByRole("dialog", { name: "Fleming Hall" })
        .getByRole("button", {
          name: "Xem phòng tầng 8 tại Fleming Hall",
          exact: true,
        })
        .click();
      await expect(page.getByLabel("Tầng", { exact: true })).toHaveValue("8");
      await expect(page.locator(".campus-room-grid article")).toHaveCount(4);
      await capture(page, "hall-campus-mobile");
    },
  );
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "verification.json"),
    JSON.stringify(
      {
        checkedAt: new Date().toISOString(),
        webOrigin,
        passed: checks.length,
        checks,
        errors,
        counts: profile.counts,
        businessDataWrites: false,
      },
      null,
      2,
    ),
  );
} catch (error) {
  for (const [i, context] of browser.contexts().entries())
    for (const [j, page] of context.pages().entries())
      await page
        .screenshot({
          path: join(output, `failure-${i}-${j}.png`),
          fullPage: true,
        })
        .catch(() => {});
  throw error;
} finally {
  await browser.close();
}
