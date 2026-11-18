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
  const search = page.getByRole("searchbox", { name: "Tìm phòng" });
  const rooms = page.getByRole("combobox", { name: "Phòng", exact: true });
  await search.fill("Jack Kilby");
  await page.waitForFunction(
    () =>
      document.querySelectorAll('select[aria-label="Phòng"] option').length ===
      2,
  );
  await rooms.selectOption("MCCG01");
  await page
    .getByRole("combobox", { name: "Loại thiết bị" })
    .selectOption("PC_AUDIO");
  assert.equal(
    JSON.parse(await page.getByTestId("payload").textContent()).equipmentType,
    "PC_AUDIO",
  );
  await search.fill("mcc101");
  await rooms.selectOption("MCC101");
  assert.equal(
    await page.getByRole("combobox", { name: "Loại thiết bị" }).inputValue(),
    "",
  );
  await search.fill("phong y te");
  await rooms.selectOption("LEW201");
  await search.fill("nonexistent-room");
  await page.getByText("Không tìm thấy phòng phù hợp.").waitFor();
  assert.equal(await rooms.inputValue(), "LEW201");
  await search.fill("LEGACY101");
  await page.getByText("Không tìm thấy phòng phù hợp.").waitFor();
  await page.getByRole("checkbox", {name:"Gồm phòng demo/lịch sử"}).check();
  await rooms.selectOption("LEGACY101");
  await page.getByRole("checkbox", {name:"Gồm phòng demo/lịch sử"}).uncheck();
  assert.equal(await rooms.inputValue(), "LEGACY101");
  await search.fill("LEW201");
  await rooms.selectOption("LEW201");
  assert.deepEqual(errors, []);
  await mkdir(new URL("../../../test-results/rooms/", import.meta.url), {
    recursive: true,
  });
  await search.fill("LEW201");
  await page.screenshot({
    path: fileURLToPath(
      new URL("../../../test-results/rooms/report-fields.png", import.meta.url),
    ),
    fullPage: true,
  });
  console.log(
    "PASS: room name/code search, unaccented Vietnamese, unnamed room, device groups, reset and no-match handling",
  );
} finally {
  await browser.close();
  await server.close();
}
