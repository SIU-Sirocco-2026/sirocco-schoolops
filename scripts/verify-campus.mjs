// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { chromium, expect as rawExpect } from "@playwright/test";
import { parseLocalEnv, localUrls } from "./local-config.mjs";
const [directoryArg, outputArg] = process.argv.slice(2);
assert.ok(directoryArg && outputArg);
const directory = resolve(directoryArg),
  output = resolve(outputArg);
const env = parseLocalEnv(await readFile(join(directory, ".env"), "utf8"));
assert.equal(env.COMPOSE_PROJECT_NAME, "schoolops-university-check");
const { webOrigin, authOrigin } = localUrls(env);
assert.equal(webOrigin, "http://localhost:18098");
await mkdir(output, { recursive: true });
const expect = rawExpect.configure({ timeout: 20000 }),
  checks = [],
  tokens = {};
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS " + name);
}
async function token(user) {
  if (!tokens[user]) {
    const r = await fetch(
      authOrigin + "/realms/sirocco/protocol/openid-connect/token",
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "password",
          client_id: "schoolops-smoke",
          username: user,
          password: env.DEMO_PASSWORD,
        }),
      },
    );
    assert.equal(r.status, 200);
    tokens[user] = (await r.json()).access_token;
  }
  return tokens[user];
}
async function api(user, path, body, method = "GET", expected = 200) {
  const r = await fetch(webOrigin + "/api" + path, {
    method,
    headers: {
      Authorization: "Bearer " + (await token(user)),
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json();
  assert.equal(r.status, expected, JSON.stringify(data));
  return data;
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
const browser = await chromium.launch({ headless: true }),
  errors = [];
async function signIn(user, width = 1440) {
  const context = await browser.newContext({
    viewport: { width, height: 1000 },
    baseURL: webOrigin,
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill(user);
  await page
    .getByLabel(/Password|Mật khẩu/, { exact: true })
    .fill(env.DEMO_PASSWORD);
  await page
    .getByRole("button", { name: /Sign In|Đăng nhập/, exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Đăng xuất", exact: true }),
  ).toBeVisible();
  return page;
}
async function screenshot(page, name) {
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
    "Horizontal overflow: " + name,
  );
  await page.screenshot({ path: join(output, name + ".png"), fullPage: true });
  if (name === "campus-desktop" || name === "university-portal") await page.screenshot({path:join(output,name+"-preview.png"),fullPage:false});
}
try {
  await check(
    "public institution profile exposes fictional provenance and aggregate resource counts only",
    async () => {
      const r = await fetch(webOrigin + "/api/institution"),
        p = await r.json();
      assert.equal(r.status, 200);
      assert.equal(p.name, "Đại học An Phú");
      assert.equal(p.dataMode, "reference");
      assert.deepEqual(
        Object.keys(p).sort(),
        [
          "academicYear",
          "counts",
          "dataMode",
          "name",
          "revision",
          "shortName",
          "term",
          "timezone",
        ].sort(),
      );
      assert.equal(p.counts.campuses, 2);
      assert.equal(p.counts.buildings, 8);
      assert.equal(p.counts.rooms, 96);
      assert.ok(p.counts.assets >= 480);
    },
  );
  await check(
    "master data is connected, constrained and repeatable without rewriting operational records",
    async () => {
      const result = db(
        `const before=(await pool.query("SELECT (SELECT count(*) FROM rooms)::int AS rooms,(SELECT count(*) FROM assets)::int AS assets,(SELECT count(*) FROM cases)::int AS cases")).rows[0];const {seedCampusReference}=await import('./apps/api/dist/campus-reference.js');const seed=await seedCampusReference(pool);const after=(await pool.query("SELECT (SELECT count(*) FROM rooms)::int AS rooms,(SELECT count(*) FROM assets)::int AS assets,(SELECT count(*) FROM cases)::int AS cases")).rows[0];const d=await pool.connect();const codes=[];try{await d.query('BEGIN');for(const sql of ["UPDATE room_details SET capacity=-1 WHERE room_id='A101'","UPDATE room_details SET building_id='missing-building' WHERE room_id='A101'","UPDATE asset_details SET inventory_code=(SELECT inventory_code FROM asset_details WHERE asset_id='A101-AC') WHERE asset_id='A101-LIGHT'","UPDATE asset_details SET next_service_on=last_service_on-1 WHERE asset_id='A101-AC'"]){await d.query('SAVEPOINT constraint_check');try{await d.query(sql);codes.push('NOT_REJECTED');}catch(e){codes.push(e.code);}await d.query('ROLLBACK TO SAVEPOINT constraint_check');}await d.query('ROLLBACK');}finally{d.release();}console.log(JSON.stringify({before,after,seed,codes}));`,
      );
      assert.deepEqual(result.before, result.after);
      assert.equal(result.seed.alreadyApplied, true);
      assert.deepEqual(result.codes, ["23514", "23503", "23505", "23514"]);
    },
  );
  await check(
    "campus API checks roles, filters by real location and paginates consistently",
    async () => {
      await api("safety", "/campus/catalog", undefined, "GET", 403);
      const all = await api("coordinator", "/campus/assets");
      assert.equal(all.items.length, 25);
      assert.ok(all.total >= 480);
      assert.ok(all.items.every((a) => a.purchaseCost === null));
      const second = await api("coordinator", "/campus/assets?page=2");
      assert.ok(
        second.items.every((a) => !all.items.some((b) => b.id === a.id)),
      );
      const filtered = await api(
        "coordinator",
        "/campus/assets?campus=SCIENCE&building=E&category=PC",
      );
      assert.ok(filtered.total > 0);
      assert.ok(
        filtered.items.every(
          (a) =>
            a.campusId === "SCIENCE" &&
            a.buildingId === "E" &&
            a.categoryId === "PC",
        ),
      );
      await api("coordinator", "/campus/assets?page=0", undefined, "GET", 400);
      await api(
        "coordinator",
        "/campus/assets?unknown=1",
        undefined,
        "GET",
        400,
      );
      const asset = all.items.find((a) => a.revision);
      await api(
        "coordinator",
        "/campus/assets/" + asset.id,
        {
          revision: asset.revision,
          state: "limited",
          criticality: "normal",
          lastServiceOn: null,
          nextServiceOn: null,
          reason: "Unauthorized inventory update should be rejected.",
        },
        "PATCH",
        403,
      );
    },
  );
  const admin = await signIn("admin");
  await check(
    "admin registers a legacy inventory record through the visible form",
    async () => {
      await admin
        .getByRole("button", { name: "Cơ sở & thiết bị", exact: true })
        .click();
      await admin
        .getByLabel("Tìm trong danh mục", { exact: true })
        .fill("B201-PC");
      await admin
        .getByRole("button", { name: "Tìm danh mục", exact: true })
        .click();
      await expect(admin.locator(".campus-asset-row")).toHaveCount(1);
      await admin.locator(".campus-asset-row").click();
      if (
        await admin
          .getByRole("button", { name: "Lập hồ sơ kiểm kê", exact: true })
          .count()
      ) {
        await admin
          .getByLabel("Mã kiểm kê", { exact: true })
          .fill("APU-LEGACY-B201-PC");
        await admin
          .getByLabel("Loại thiết bị", { exact: true })
          .selectOption("PC");
        await admin
          .getByLabel("Đơn vị quản lý", { exact: true })
          .selectOption("CNTT");
        await admin
          .getByLabel("Nhà sản xuất", { exact: true })
          .fill("Nhà cung cấp tham chiếu");
        await admin.getByLabel("Model", { exact: true }).fill("AP-PC-LEGACY");
        await admin
          .getByLabel("Số sê-ri", { exact: true })
          .fill("REF-LEGACY-B201-PC");
        await admin.getByLabel("Ngày mua", { exact: true }).fill("2022-08-15");
        await admin
          .getByLabel("Bảo hành đến", { exact: true })
          .fill("2025-08-15");
        await admin
          .getByLabel("Nguyên giá (đồng)", { exact: true })
          .fill("14500000");
        await admin
          .getByLabel("Căn cứ lập hồ sơ", { exact: true })
          .fill(
            "Chuẩn hóa thiết bị danh mục cũ vào dữ liệu đại học giả định; thông tin kiểm kê tham chiếu.",
          );
        const [saved] = await Promise.all([
          admin.waitForResponse(
            (r) =>
              r.request().method() === "PUT" &&
              r.url().endsWith("/B201-PC/details"),
          ),
          admin
            .getByRole("button", { name: "Lập hồ sơ kiểm kê", exact: true })
            .click(),
        ]);
        assert.equal(saved.status(), 201);
        await expect(admin.getByRole("status")).toContainText(
          "Đã lưu hồ sơ tài sản",
        );
      }
      const asset = (await api("admin", "/campus/assets?q=B201-PC")).items[0];
      assert.equal(asset.inventoryCode, "APU-LEGACY-B201-PC");
      const back = admin.getByRole("button", {
        name: "Về danh mục",
        exact: true,
      });
      if (await back.isVisible()) await back.click();
    },
  );
  await check(
    "maintenance editing preserves a rejected draft, saves with audit and rejects stale revisions",
    async () => {
      await admin
        .getByLabel("Tìm trong danh mục", { exact: true })
        .fill("A101-AC");
      await admin
        .getByRole("button", { name: "Tìm danh mục", exact: true })
        .click();
      await expect(admin.locator(".campus-asset-row")).toHaveCount(1);
      await admin.locator(".campus-asset-row").click();
      const before = (await api("admin", "/campus/assets?q=A101-AC")).items[0];
      await admin
        .getByLabel("Tình trạng tài sản", { exact: true })
        .selectOption("limited");
      await admin
        .getByLabel("Lý do cập nhật", { exact: true })
        .fill(
          "Kiểm chứng giao diện cập nhật bảo trì trên dữ liệu tham chiếu; sẽ khôi phục tình trạng ban đầu.",
        );
      admin.once("dialog", (dialog) => dialog.dismiss());
      await admin
        .getByRole("button", { name: "Về danh mục", exact: true })
        .click();
      await expect(
        admin.getByLabel("Tình trạng tài sản", { exact: true }),
      ).toHaveValue("limited");
      const [saved] = await Promise.all([
        admin.waitForResponse(
          (r) =>
            r.request().method() === "PATCH" && r.url().endsWith("/A101-AC"),
        ),
        admin
          .getByRole("button", { name: "Lưu hồ sơ tài sản", exact: true })
          .click(),
      ]);
      assert.equal(saved.status(), 200);
      await expect(admin.getByRole("status")).toContainText(
        "Đã lưu hồ sơ tài sản",
      );
      const fields = {
        revision: before.revision,
        state: before.state,
        criticality: before.criticality,
        lastServiceOn: before.lastServiceOn,
        nextServiceOn: before.nextServiceOn,
        reason: "Khôi phục tình trạng tham chiếu sau kiểm chứng form bảo trì.",
      };
      await api("admin", "/campus/assets/A101-AC", fields, "PATCH", 409);
      const now = (await api("admin", "/campus/assets?q=A101-AC")).items[0];
      assert.equal(now.revision, before.revision + 1);
      assert.equal(now.state, "limited");
      await api(
        "admin",
        "/campus/assets/A101-AC",
        {
          ...fields,
          revision: now.revision,
          lastServiceOn: "2026-10-20",
          nextServiceOn: "2026-10-19",
        },
        "PATCH",
        400,
      );
      await api(
        "admin",
        "/campus/assets/A101-AC",
        { ...fields, revision: now.revision },
        "PATCH",
      );
      const audit = db(
        `console.log(JSON.stringify((await pool.query("SELECT count(*)::int AS count FROM campus_events WHERE entity_type='asset' AND entity_id='A101-AC'")).rows[0]));`,
      );
      assert.ok(audit.count >= 2);
    },
  );
  await check(
    "desktop and mobile campus layouts show connected rooms, filters and readable asset records",
    async () => {
      await admin.getByLabel("Tìm trong danh mục", { exact: true }).fill("");
      await admin
        .getByRole("button", { name: "Tìm danh mục", exact: true })
        .click();
      await expect(admin.locator(".campus-asset-row")).toHaveCount(25);
      await screenshot(admin, "campus-desktop");
      for (const width of [320, 390, 768]) {
        await admin.setViewportSize({ width, height: 900 });
        await screenshot(admin, "campus-" + width);
      }
      await admin.setViewportSize({ width: 390, height: 900 });
      await admin
        .getByRole("button", { name: "Phòng & không gian", exact: true })
        .click();
      await expect(admin.locator(".campus-room-grid article")).toHaveCount(96);
      await screenshot(admin, "campus-rooms-mobile");
      await admin.getByLabel("Cơ sở", { exact: true }).selectOption("SCIENCE");
      await expect(admin.locator(".campus-room-grid article")).toHaveCount(48);
      await admin.getByLabel("Tòa nhà", { exact: true }).selectOption("E");
      await expect(admin.locator(".campus-room-grid article")).toHaveCount(12);
    },
  );
  const coordinator = await signIn("coordinator");
  await check(
    "reference work queue excludes technical fixtures and shows a budget branch as the processing step",
    async () => {
      await expect(coordinator.locator(".queue-pulse")).toBeVisible();
      const active = await api("coordinator", "/g01/cases");
      assert.ok(active.items.length > 0);
      assert.ok(
        active.items.every((c) => !c.technicalFixture && !c.archivedAt),
      );
      const technical = await api("coordinator", "/g01/cases?archived=true");
      assert.ok(technical.total > 0);
      assert.ok(
        technical.items.every((c) => c.technicalFixture || c.archivedAt),
      );
      const budgetTitle = "Dàn lạnh giảng đường cần thay bo điều khiển";
      await coordinator
        .getByLabel("Tìm hồ sơ", { exact: true })
        .fill(budgetTitle);
      await coordinator
        .getByRole("button", { name: "Tìm kiếm", exact: true })
        .click();
      await coordinator
        .locator(".task-row")
        .filter({ hasText: budgetTitle })
        .click();
      await expect(
        coordinator.locator('.workflow-journey [aria-current="step"]'),
      ).toContainText("Xử lý");
      await expect(coordinator.locator(".journey-heading")).toContainText(
        "Chờ phê duyệt chi phí",
      );
      await expect(coordinator.locator(".journey-position")).toContainText(
        "Bước 4",
      );
      await screenshot(coordinator, "budget-journey-desktop");
      await coordinator.setViewportSize({ width: 390, height: 900 });
      await screenshot(coordinator, "budget-journey-mobile");
      await coordinator.emulateMedia({ reducedMotion: "reduce" });
      assert.equal(
        await coordinator
          .locator(".progress-marker")
          .evaluateAll((nodes) =>
            nodes.every((n) => getComputedStyle(n).animationName === "none"),
          ),
        true,
      );
    },
  );
  await check(
    "guest portal uses institution metadata and preserves usable glass fallbacks",
    async () => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 1000 },
      });
      await page.goto(webOrigin);
      await expect(page.locator(".home-label")).toContainText("Đại học An Phú");
      await expect(page.locator(".institution-strip")).toContainText(
        "96 phòng",
      );
      await screenshot(page, "university-portal");
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
      });
      await expect(page.locator(".topbar")).toHaveCSS(
        "backdrop-filter",
        "none",
      );
      await expect(page.locator(".topbar")).toHaveCSS(
        "background-color",
        "rgb(244, 248, 255)",
      );
      await page.close();
    },
  );
  assert.deepEqual(errors, []);
  await writeFile(
    join(output, "verification.json"),
    JSON.stringify(
      {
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
