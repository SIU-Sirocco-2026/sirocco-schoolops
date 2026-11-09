// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test, expect, type Page } from "./fixtures.js";
import { readFileSync } from "node:fs";
import { client } from "../../scripts/test-client.mjs";

const settings = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => [
      line.slice(0, line.indexOf("=")),
      line.slice(line.indexOf("=") + 1),
    ]),
);
async function login(page: Page, role: string) {
  await page.goto("/");
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page.getByLabel(/Username|Tên đăng nhập/).fill(role);
  await page
    .getByLabel(/Password|Mật khẩu/, { exact: true })
    .fill(settings.DEMO_PASSWORD!);
  await page
    .getByRole("button", { name: /Sign In|Đăng nhập/, exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Đăng xuất", exact: true }),
  ).toBeVisible();
}
async function open(page: Page, id: string) {
  await page.goto("/?view=g01&case=" + id);
  await expect(
    page.getByRole("heading", { name: "Mốc thời gian SLA", exact: true }),
  ).toBeVisible();
}

// The isolated browser suite runs serially and leaves the previous package active.
if (process.env.SIROCCO_TEST_G01_V4 === "1") {
  const v4Test = test.extend<{ v4: Awaited<ReturnType<typeof client>> }>({
    v4: async ({}, use) => {
      const c = await client();
      const { items } = await c.call("admin", "/packs");
      const previous = items.find((pack: { packId: string; active: boolean }) =>
        pack.packId === "g01" && pack.active,
      );
      expect(previous, "The demo needs an active G01 package").toBeTruthy();
      const activate = (version: string) =>
        c.call("admin", "/packs/g01/" + version + "/activate", {});
      const switched = previous.version !== "4.0.0";
      if (switched) await activate("4.0.0");
      try {
        await use(c);
      } finally {
        if (switched) await activate(previous.version);
      }
    },
  });
  v4Test("v4 forms submit the shown estimate scope/revision/hash and block handover after actual costs change", async ({
    browser, v4: c,
  }, info) => {
    test.setTimeout(120000);
    let row = await c.create();
    expect(row.adapter).toBe("facility-v3");
    const id = row.id;
    row = await c.ready(id, "coordinator");
    if (row.actions.includes("claim_intake"))
      row = await c.act(row, "coordinator", "claim_intake");
    row = await c.act(row, "coordinator", "accept");
    row = await c.act(row, "coordinator", "assign", {
      technicianId: "33333333-3333-4333-8333-333333333333",
      approverId: "44444444-4444-4444-8444-444444444444",
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      repairMode: "funded",
    });
    row = await c.act(row, "technician", "receive");
    row = await c.act(row, "technician", "save_diagnosis", {
      diagnosis: "Ca giả lập cần thay dây nguồn và kiểm tra máy chiếu.",
    });
    const techContext = await browser.newContext({ reducedMotion: "reduce" });
    const approvalContext = await browser.newContext({
      reducedMotion: "reduce",
    });
    try {
      const tech = await techContext.newPage();
      const approver = await approvalContext.newPage();
      await login(tech, "technician");
      await login(approver, "approver");
      await open(tech, id);
      const budget = tech.locator("details").filter({
        has: tech.locator("summary", { hasText: /^Gửi duyệt chi phí$/ }),
      });
      const scope = "Thay dây nguồn và kiểm tra chức năng máy chiếu.";
      await budget.getByLabel("Dự toán (VND)", { exact: true }).fill("100000");
      await budget.getByLabel("Phạm vi chi phí", { exact: true }).fill(scope);
      await budget
        .getByLabel("Lý do", { exact: true })
        .fill("Đã kiểm tra linh kiện và lập dự toán giả lập.");
      const sent = tech.waitForResponse(
        (r) => r.url().endsWith("/actions") && r.request().method() === "POST",
      );
      await budget
        .getByRole("button", { name: "Gửi duyệt chi phí", exact: true })
        .click();
      expect((await sent).status()).toBeLessThan(300);
      row = await c.ready(id, "approver");
      const estimate = row.facilityWork.costs.estimates.at(-1);
      expect(estimate.scope).toBe(scope);
      await open(approver, id);
      await expect(approver.getByLabel("Dự toán cần duyệt")).toContainText(
        scope,
      );
      for (const width of [1440, 768, 390, 320]) {
        await approver.setViewportSize({ width, height: 900 });
        await approver.getByLabel("Dự toán cần duyệt").scrollIntoViewIfNeeded();
        expect(
          await approver.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        await approver.locator(".case-task-column").screenshot({
          path: info.outputPath("v4-approval-" + width + ".png"),
        });
      }
      const decision = approver.locator("details").filter({
        has: approver.locator("summary", { hasText: /^Duyệt chi phí$/ }),
      });
      await decision
        .getByLabel("Lý do")
        .fill("Đã kiểm tra bản dự toán được hiển thị.");
      const approved = approver.waitForResponse(
        (r) => r.url().endsWith("/actions") && r.request().method() === "POST",
      );
      await decision
        .getByRole("button", { name: "Duyệt chi phí", exact: true })
        .click();
      const response = await approved;
      expect(response.status()).toBeLessThan(300);
      expect(response.request().postDataJSON()).toMatchObject({
        estimateRevision: estimate.revision,
        estimateHash: estimate.hash,
      });
      await c.ready(id, "technician");
      await open(tech, id);
      const actual = tech.locator("details").filter({
        has: tech.locator("summary", { hasText: /^Ghi chi phí thực tế$/ }),
      });
      await actual.locator("summary").click();
      await actual
        .getByLabel("Chi phí thực tế (VND)", { exact: true })
        .fill("125000");
      await actual.getByLabel("Phạm vi thực hiện đã thay đổi").check();
      await actual
        .getByLabel("Lý do", { exact: true })
        .fill("Phát sinh đầu nối, cần duyệt lại nội dung và chi phí.");
      const changed = tech.waitForResponse(
        (r) => r.url().endsWith("/actions") && r.request().method() === "POST",
      );
      await actual
        .getByRole("button", { name: "Ghi chi phí thực tế", exact: true })
        .click();
      expect((await changed).status()).toBeLessThan(300);
      await expect(
        tech.getByText("Cần duyệt dự toán mới trước khi gửi nghiệm thu.", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        tech.getByRole("button", { name: "Gửi nghiệm thu", exact: true }),
      ).toHaveCount(0);
      row = await c.ready(id, "technician");
      expect(row.facilityWork.costs.actuals.at(-1)).toMatchObject({
        amount: 125000,
        scopeChanged: true,
      });

      const reasonWaiting = "Chờ báo giá linh kiện của ca kiểm chứng";
      const reviewAt = new Date(Date.now() + 86400000).toISOString();
      row = await c.act(row, "technician", "wait_work", {
        blocker: "vendor",
        reason: reasonWaiting,
        reviewAt,
      });
      await tech.goto("/?view=g01");
      await tech
        .getByRole("button", { name: "Tổng quan", exact: true })
        .click();
      const report = tech.getByRole("region", {
        name: "Báo cáo xử lý G01",
        exact: true,
      });
      await expect(
        report.getByRole("button", { name: "Thời gian phản hồi", exact: true }),
      ).toBeVisible();
      await report.getByRole("button", { name: "Hồ sơ đang chờ", exact: true }).click();
      const source = report.getByRole("region", { name: "Hồ sơ nguồn", exact: true });
      const waiting = source.getByRole("listitem").filter({ hasText: row.code });
      await expect(waiting).toContainText(reasonWaiting);
      await expect(waiting).toContainText(/Đã chờ [\d,.]+ phút/);
      await expect(waiting).toContainText("Xem lại lúc");
      const originalViewport = tech.viewportSize()!;
      for (const width of [1440, 768, 390, 320]) {
        await tech.setViewportSize({ width, height: originalViewport.height });
        await expect(waiting).toBeVisible();
        expect(await tech.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await waiting.screenshot({ path: info.outputPath("waiting-report-" + width + ".png") });
      }
      for (const width of [1440, 320]) {
        await tech.setViewportSize({ width, height: originalViewport.height });
        await expect.poll(() => report.evaluate((panel) => {
          const container = panel.parentElement!;
          const range = panel.querySelector("form")!;
          return Math.min(
            panel.clientWidth / container.clientWidth,
            range.clientWidth / panel.clientWidth,
          );
        })).toBeGreaterThan(0.8);
      }
      await tech.setViewportSize(originalViewport);
      // This one intercepted denial exercises clearing the already rendered client snapshot.
      await tech.route("**/api/g01/analytics/cases?**", (route) =>
        route.fulfill({
          status: 403,
          contentType: "application/json",
          body: JSON.stringify({
            error: {
              code: "FORBIDDEN",
              message: "Quyền xem báo cáo đã thay đổi.",
            },
          }),
        }),
      );
      await report
        .getByRole("button", { name: "Thời gian phản hồi", exact: true })
        .click();
      await expect(report).toHaveCount(0);
      const warning = tech.getByRole("alert").filter({
        hasText: /^Quyền xem báo cáo đã thay đổi\.$/,
      });
      await expect(warning).toHaveCount(1);
      await expect(warning).toBeVisible();
    } finally {
      await Promise.all([techContext.close(), approvalContext.close()]);
    }
  });
}
