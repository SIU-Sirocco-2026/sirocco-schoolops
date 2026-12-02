// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";
import { test, expect, type Page } from "./fixtures.js";
import { client, png } from "../../scripts/test-client.mjs";

const settings = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => [
      line.slice(0, line.indexOf("=")),
      line.slice(line.indexOf("=") + 1),
    ]),
);

async function login(page: Page, username: string, path = "/") {
  await page.goto(path);
  await page.getByRole("button", { name: /Đăng nhập vào SchoolOps/ }).click();
  await page
    .getByLabel("Tên đăng nhập hoặc email", { exact: true })
    .fill(username);
  await page
    .getByLabel("Mật khẩu", { exact: true })
    .fill(settings.DEMO_PASSWORD!);
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
}

test("real save feedback, recent history, task-first mobile and glass remain usable with reduced motion", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const c = await client();
  const row = await c.repair(await c.create());
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await login(page, "technician", `/?view=g01&case=${row.id}`);
  await expect(page.locator(".case-detail > .status")).toHaveText("Đang xử lý");
  const context = page.getByRole("region", {
    name: "Nội dung và bằng chứng",
    exact: true,
  });
  const task = page.getByRole("region", {
    name: "Thao tác hồ sơ",
    exact: true,
  });
  const [contextBox, taskBox] = await Promise.all([
    context.boundingBox(),
    task.boundingBox(),
  ]);
  expect(contextBox!.x).toBeLessThan(taskBox!.x);
  await expect
    .poll(async () =>
      Math.abs(
        (await context.boundingBox())!.y - (await task.boundingBox())!.y,
      ),
    )
    .toBeLessThan(3);
  await expect(page.locator(".timeline > li")).toHaveCount(3);
  const expand = page.getByRole("button", { name: /Xem toàn bộ lịch sử/ });
  await expand.click();
  expect(await page.locator(".timeline > li").count()).toBeGreaterThan(3);
  await page
    .getByRole("button", { name: "Thu gọn lịch sử", exact: true })
    .click();
  await page
    .getByLabel("Biện pháp xử lý", { exact: true })
    .fill("Đã thay cáp HDMI và kiểm tra kết nối.");
  await page
    .getByLabel("Kết quả xử lý", { exact: true })
    .fill("Máy chiếu đã hiển thị ổn định trong phép thử.");
  const save = page.locator('[data-action="save_work"]');
  const width = (await save.boundingBox())!.width;
  const network = await page.context().newCDPSession(page);
  // Real requests, slowed at the transport. No response or mutation is fabricated.
  await network.send("Network.enable");
  await network.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 800,
    downloadThroughput: 500000,
    uploadThroughput: 500000,
  });
  let posts = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().endsWith(`/cases/${row.id}/actions`)
    )
      posts++;
  });
  const currentStep =
    (await page
      .locator(".workflow-journey [aria-current=step]")
      .textContent()) || "";
  await save.click();
  await expect(page.locator(".workflow-journey")).toHaveAttribute(
    "data-pending",
    "true",
  );
  await expect(
    page.locator(".workflow-journey [aria-current=step]"),
  ).toHaveText(currentStep);
  expect(
    await page
      .locator(".workflow-journey")
      .evaluate((node) => getComputedStyle(node, "::after").animationName),
  ).toBe("journey-pending");
  await expect(save).toHaveAttribute("aria-busy", "true");
  await expect(save).toBeDisabled();
  expect((await save.boundingBox())!.width).toBeCloseTo(width, 0);
  await page.screenshot({ path: info.outputPath("save-pending.png") });
  await expect(page.locator(".work-save-feedback")).toContainText(
    "Lưu kết quả xử lý",
  );
  expect(posts).toBe(1);
  await expect(save).toBeEnabled();
  await expect(page.locator(".workflow-journey")).toHaveAttribute(
    "data-pending",
    "false",
  );
  await expect(
    page.locator(".workflow-journey [aria-current=step]"),
  ).toHaveText(currentStep);
  await expect(save).toBeFocused();
  await network.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await page
    .getByLabel("Kết quả xử lý", { exact: true })
    .fill("Bản nháp tiếp theo vẫn được giữ khi xem bằng chứng.");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("case-glass-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  const [mobileTask, mobileContext] = await Promise.all([
    task.boundingBox(),
    context.boundingBox(),
  ]);
  expect(mobileTask!.y).toBeLessThan(mobileContext!.y);
  await page
    .getByRole("button", { name: "Xem hoặc thêm bằng chứng", exact: true })
    .click();
  const dock = page.locator(".mobile-case-dock");
  await expect(dock).toBeVisible();
  await page.screenshot({ path: info.outputPath("case-mobile-dock.png") });
  await dock
    .getByRole("button", { name: "Đến bước xử lý", exact: true })
    .click();
  await expect(page.locator('[id="case-actions-g01"]')).toBeFocused();
  await expect(page.getByLabel("Kết quả xử lý", { exact: true })).toHaveValue(
    "Bản nháp tiếp theo vẫn được giữ khi xem bằng chứng.",
  );
  await page
    .getByLabel("Ảnh hoặc tài liệu bằng chứng (tối đa 10 MB)", { exact: true })
    .setInputFiles({
      name: "feedback-mobile.png",
      mimeType: "image/png",
      buffer: png,
    });
  await page.getByLabel("Kết quả xử lý", { exact: true }).focus();
  const [uploaded] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith(`/cases/${row.id}/evidence`),
    ),
    page.getByRole("button", { name: "Tải bằng chứng", exact: true }).click(),
  ]);
  expect(uploaded.status()).toBe(201);
  await expect(
    page
      .getByRole("region", { name: "Bằng chứng hồ sơ", exact: true })
      .getByText("feedback-mobile.png", { exact: true }),
  ).toBeVisible();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
  expect(
    await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((animation) => animation.playState === "running").length,
    ),
  ).toBe(0);
  await expect(save).toBeEnabled();
  await page.screenshot({
    path: info.outputPath("case-reduced-forced-colors.png"),
  });
  try {
    await page.context().setOffline(true);
    await save.click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(save).toHaveAttribute("data-feedback", "idle");
    await expect(
      page.locator(".feedback-button[data-feedback=success]"),
    ).toHaveCount(0);
    await expect(page.getByLabel("Kết quả xử lý", { exact: true })).toHaveValue(
      "Bản nháp tiếp theo vẫn được giữ khi xem bằng chứng.",
    );
    await expect(
      page.locator(".case-progress [aria-current=step]"),
    ).toContainText("Xử lý");
  } finally {
    await page.context().setOffline(false);
  }
  expect(pageErrors).toEqual([]);
});

test("configuration sections retain the current draft and keyboard selection moves one indicator", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await login(page, "admin", "/?view=packs");
  await page.locator(".facility-settings > summary").click();
  const navigation = page.getByRole("navigation", {
    name: "Nhóm cấu hình tiếp nhận",
    exact: true,
  });
  await expect(navigation).toBeVisible();
  await navigation.getByRole("button", { name: "Tổ", exact: true }).click();
  const teamName = page.getByLabel("Tên tổ", { exact: true });
  await teamName.fill("Bản nháp tổ kiểm tra giao diện");
  const schedule = navigation.getByRole("button", {
    name: "Lịch",
    exact: true,
  });
  await schedule.focus();
  await page.keyboard.press("Enter");
  await expect(navigation.locator(".segment-indicator")).toHaveCSS(
    "transition-duration",
    "0s",
  );
  await expect(schedule).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Giờ bắt đầu", { exact: true })).toBeVisible();
  await expect(teamName).toBeHidden();
  await navigation.getByRole("button", { name: "Tổ", exact: true }).click();
  await expect(teamName).toHaveValue("Bản nháp tổ kiểm tra giao diện");
  await page.screenshot({
    path: info.outputPath("settings-sections-desktop.png"),
  });
  await page.setViewportSize({ width: 320, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("settings-sections-mobile.png"),
  });
});
