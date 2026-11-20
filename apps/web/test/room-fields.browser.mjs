// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mkdir } from "node:fs/promises";
import { createServer } from "vite";
import { chromium } from "@playwright/test";

const server = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1100, height: 800 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const address = server.httpServer.address();
  await page.goto(
    `http://127.0.0.1:${address.port}/test/fixtures/room-fields.html`,
  );
  const campus = page.getByRole("combobox", { name: "Campus" });
  const floor = page.getByRole("combobox", { name: "Tầng" });
  const rooms = page.getByRole("combobox", { name: "Phòng", exact: true });
  assert.equal(await floor.isDisabled(), true);
  assert.equal(await rooms.isDisabled(), true);
  await campus.selectOption("Lewis Campus");
  await floor.selectOption("2");
  await rooms.selectOption("LEW201");
  assert.equal(
    JSON.parse(await page.getByTestId("payload").textContent()).roomId,
    "LEW201",
  );
  assert.equal(await page.getByRole("searchbox").count(), 0);
  assert.equal(
    await page.getByRole("combobox", { name: "Loại thiết bị" }).count(),
    0,
  );
  assert.equal(
    (await rooms.locator("option").allTextContents()).some((text) =>
      text.includes("LEGACY101"),
    ),
    false,
  );
  await campus.selectOption("McCarthy Campus");
  assert.equal(
    JSON.parse(await page.getByTestId("payload").textContent()).roomId,
    "",
  );
  assert.equal(await floor.inputValue(), "");
  await page.getByRole("button", { name: "Mô phỏng QR LEW201" }).click();
  await page.waitForFunction(
    () =>
      document.querySelector('select[aria-label="Campus"]')?.value ===
      "Lewis Campus",
  );
  assert.equal(await campus.inputValue(), "Lewis Campus");
  assert.equal(await floor.inputValue(), "2");
  assert.equal(await rooms.inputValue(), "LEW201");
  await page.setViewportSize({ width: 360, height: 760 });
  assert.equal(
    await page.evaluate(() => {
      const fields = document.querySelector("fieldset");
      return Boolean(fields && fields.scrollWidth <= fields.clientWidth);
    }),
    true,
  );
  assert.deepEqual(errors, []);
  await mkdir(new URL("../../../test-results/rooms/", import.meta.url), {
    recursive: true,
  });
  await page.screenshot({
    path: fileURLToPath(
      new URL("../../../test-results/rooms/report-fields.png", import.meta.url),
    ),
    fullPage: true,
  });
  console.log(
    "PASS: reporter Campus → Tầng → Phòng cascade, source-only rooms, reset and mobile layout",
  );
} finally {
  await browser.close();
  await server.close();
}
