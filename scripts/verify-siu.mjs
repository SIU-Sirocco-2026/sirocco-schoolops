// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { chromium, expect as rawExpect } from "@playwright/test";
import { parseLocalEnv, localUrls } from "./local-config.mjs";

const [directoryArg, outputArg] = process.argv.slice(2);
assert.ok(directoryArg && outputArg);
const directory = resolve(directoryArg),
  output = resolve(outputArg);
const env = parseLocalEnv(await readFile(join(directory, ".env"), "utf8"));
assert.equal(env.COMPOSE_PROJECT_NAME, "schoolops-university-check");
const { webOrigin } = localUrls(env);
assert.equal(webOrigin, "http://localhost:18098");
const fixture = JSON.parse(
  await readFile(
    new URL("../data/institutions/siu.json", import.meta.url),
    "utf8",
  ),
);
await mkdir(output, { recursive: true });
const expect = rawExpect.configure({ timeout: 20000 }),
  checks = [],
  errors = [];
const browser = await chromium.launch({ headless: true });
async function check(name, fn) {
  try {
    await fn();
    checks.push(name);
    console.log("PASS " + name);
  } catch (e) {
    for (const context of browser.contexts())
      for (const [i, page] of context.pages().entries())
        await page
          .screenshot({
            path: join(output, "failure-" + checks.length + "-" + i + ".png"),
            fullPage: true,
          })
          .catch(() => {});
    throw e;
  }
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
function db(code) {
  const r = spawnSync(
    "docker",
    [
      "exec",
      "-i",
      "schoolops-university-check-api-1",
      "node",
      "--input-type=module",
    ],
    {
      input: `import pg from './apps/api/node_modules/pg/lib/index.js';const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});try{${code}}finally{await pool.end();}`,
      encoding: "utf8",
      windowsHide: true,
      timeout: 30000,
    },
  );
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim());
}
try {
  const response = await fetch(webOrigin + "/api/institution"),
    profile = await response.json();
  await check(
    "SIU profile exposes sourced addresses and distinguishes verified floors from assumptions",
    async () => {
      assert.equal(response.status, 200);
      assert.equal(profile.name, fixture.name);
      assert.equal(profile.shortName, "SIU");
      assert.equal(profile.dataMode, "reference");
      assert.equal(profile.branding.code, "siu");
      assert.equal(profile.halls.length, 5);
      assert.deepEqual(profile.counts, {
        campuses: 1,
        buildings: 5,
        rooms: 107,
        assets: 536,
      });
      for (const hall of fixture.halls) {
        const actual = profile.halls.find((h) => h.id === hall.id);
        assert.equal(actual.address, hall.address);
        assert.equal(actual.floors, hall.floors);
        assert.equal(actual.provenance.floorBasis, hall.floorBasis);
        assert.equal(actual.provenance.addressBasis, hall.addressBasis);
        assert.ok(actual.roomCount >= 15);
      }
      assert.match(profile.branding.dataNotice, /giả lập/);
      assert.match(
        profile.halls.find((h) => h.name === "Eliot Hall").provenance
          .addressNote,
        /số 9/,
      );
      for (const path of [
        profile.branding.logoUrl,
        profile.branding.markUrl,
        "/brand/siu-lewis-hall.jpg",
      ]) {
        const r = await fetch(webOrigin + path);
        assert.equal(r.status, 200);
        assert.match(r.headers.get("content-type"), /^image\//);
        assert.ok((await r.arrayBuffer()).byteLength > 1000);
      }
    },
  );
  await check(
    "each configured floor has three or four rooms, unique display codes and intact links",
    async () => {
      const r = db(
        `const floors=(await pool.query("SELECT b.id,b.floors,d.floor,count(*)::int AS rooms FROM campus_buildings b JOIN room_details d ON d.building_id=b.id WHERE b.active GROUP BY b.id,d.floor ORDER BY b.id,d.floor")).rows;const aliases=(await pool.query("SELECT count(*)::int AS total,count(DISTINCT display_code)::int AS codes FROM campus_room_aliases")).rows[0];const dangling=(await pool.query("SELECT count(*)::int AS total FROM cases c LEFT JOIN rooms r ON r.id=c.room_id LEFT JOIN assets a ON a.id=c.asset_id WHERE r.id IS NULL OR (c.asset_id IS NOT NULL AND (a.id IS NULL OR a.room_id<>c.room_id))")).rows[0];console.log(JSON.stringify({floors,aliases,dangling}));`,
      );
      assert.equal(r.floors.length, 31);
      assert.ok(
        r.floors.every(
          (f) =>
            [3, 4].includes(f.rooms) && f.floor >= 1 && f.floor <= f.floors,
        ),
      );
      assert.deepEqual(r.aliases, { total: 107, codes: 107 });
      assert.equal(r.dangling.total, 0);
    },
  );
  const guest = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  guest.on("pageerror", (e) => errors.push(e.message));
  await guest.goto(webOrigin);
  await check(
    "SIU portal renders official logo, Lewis photo, all halls and explicit reference provenance",
    async () => {
      await expect(guest).toHaveTitle(/SIU SchoolOps/);
      await expect(guest.locator(".siu-wordmark img")).toBeVisible();
      await expect(guest.locator(".siu-campus-photo img")).toBeVisible();
      await expect(guest.locator(".hall-card")).toHaveCount(5);
      await expect(guest.locator(".home-label")).toContainText(
        "Quốc tế Sài Gòn",
      );
      const images = await guest
        .locator(".siu-wordmark img,.siu-campus-photo img,.brand-mark")
        .evaluateAll((nodes) =>
          nodes.every((n) => n.complete && n.naturalWidth > 0),
        );
      assert.equal(images, true);
      const notes = guest.locator(".institution-data-note");
      await notes.locator("summary").click();
      await expect(notes).toContainText("không phải sơ đồ mặt bằng");
      await expect(notes).toContainText("5 lầu giả định");
      await capture(guest, "siu-portal-desktop", false);
      for (const width of [320, 390, 768]) {
        await guest.setViewportSize({ width, height: 900 });
        await expect(
          guest.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }),
        ).toBeVisible();
        await capture(guest, "siu-portal-" + width);
      }
      await guest.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(
        await guest
          .locator(".hall-card")
          .evaluateAll((nodes) =>
            nodes.every((n) => getComputedStyle(n).animationName === "none"),
          ),
        true,
      );
    },
  );
  const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    }),
    page = await context.newPage();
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
  await check(
    "operational shell uses SIU identity while synthetic work orders retain their scope",
    async () => {
      await expect(page.locator(".workspace")).toHaveAttribute(
        "data-institution",
        "siu",
      );
      await expect(page.locator(".env-badge")).toContainText("Dữ liệu giả lập");
      assert.ok(
        (await page.locator(".brand-mark").getAttribute("src")).endsWith(
          "siu-seal.png",
        ),
      );
      await capture(page, "siu-work-queue-desktop", false);
      await page
        .getByRole("button", { name: "Cơ sở & thiết bị", exact: true })
        .click();
      await expect(
        page.locator(".campus-register .campus-asset-row"),
      ).toHaveCount(25);
      await expect(page.locator(".campus-overview")).toContainText(
        "Quốc tế Sài Gòn",
      );
      await capture(page, "siu-campus-desktop", false);
    },
  );
  await check(
    "hall and floor controls drill into the correct room register on desktop and mobile",
    async () => {
      for (const hall of fixture.halls) {
        await page
          .getByRole("button", {
            name: "Xem phòng tại " + hall.name,
            exact: true,
          })
          .click();
        await expect(page.getByLabel("Tòa nhà", { exact: true })).toHaveValue(
          hall.id,
        );
        await expect(page.locator(".campus-room-grid article")).toHaveCount(
          hall.floors === 8 ? 28 : 17,
        );
        await page.getByLabel("Tầng", { exact: true }).selectOption("2");
        await expect(page.locator(".campus-room-grid article")).toHaveCount(4);
        assert.ok(
          (await page.locator(".campus-room-grid h3").allTextContents()).every(
            (t) => t.includes(hall.code + "2"),
          ),
        );
      }
      await page.setViewportSize({ width: 390, height: 900 });
      await capture(page, "siu-campus-mobile");
      await page
        .getByRole("button", { name: "Xem phòng tại Lewis Hall", exact: true })
        .click();
      await page.getByLabel("Tầng", { exact: true }).selectOption("1");
      await expect(page.locator(".campus-room-grid article")).toHaveCount(3);
      await capture(page, "siu-lewis-floor-mobile");
      await page.setViewportSize({ width: 320, height: 900 });
      await capture(page, "siu-campus-320");
    },
  );
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "verification.json"),
    JSON.stringify(
      {
        profile,
        passed: checks.length,
        checks,
        errors,
        verifiedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
