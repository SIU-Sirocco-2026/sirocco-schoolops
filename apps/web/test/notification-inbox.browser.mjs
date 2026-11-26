// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";

const server = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  server: { host: "127.0.0.1", port: 0 },
});
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const address = server.httpServer.address();
  await page.goto(
    `http://127.0.0.1:${address.port}/test/fixtures/notification-inbox.html`,
  );
  await page.getByText("G01-002", { exact: true }).waitFor();
  assert.equal(await page.getByText("G01-001", { exact: true }).count(), 0);
  await page.getByRole("button", { name: "Tất cả" }).click();
  assert.equal(await page.getByText("G01-001", { exact: true }).count(), 1);
  await page
    .getByRole("button", { name: "Đánh dấu phần đang xem đã đọc" })
    .click();
  await page.getByText("0 chưa đọc trong trang hiện tại").waitFor();
  await page.getByRole("button", { name: "Chưa đọc (0)" }).click();
  await page.getByText("Không có thông báo phù hợp bộ lọc này.").waitFor();
  assert.deepEqual(errors, []);
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  console.log(
    "PASS: inbox filters, bulk acknowledgement, empty state and mobile width",
  );
} finally {
  await browser.close();
  await server.close();
}
