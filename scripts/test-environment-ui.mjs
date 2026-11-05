// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
// Component checks with explicit synthetic responses; not a substitute for connected E2E or user acceptance.
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
const root = fileURLToPath(new URL("../", import.meta.url));
const web = resolve(root, "apps/web");
const webRequire = createRequire(resolve(web, "package.json"));
const { createServer } = await import(
  pathToFileURL(webRequire.resolve("vite")).href
);
const out = resolve(root, "test-results/g02-component");
await mkdir(out, { recursive: true });
const fixture = `
import React from 'react';
import {createRoot} from 'react-dom/client';
import {Environment} from '/src/Environment.tsx';
import '@tabler/core/dist/css/tabler.min.css';
import '/src/workspace.css';
import '/src/g01-workspace.css';
const state=(window as any).__g02_ui={freshness:'fresh',denied:false,seen:[]};
const request=async(path:string)=>{
 state.seen.push(path);
 if(path==='/api/g02/sources') {
  if(state.denied) throw new Error('Không còn quyền đọc nguồn');
  return {items:[{id:'sensor-a',name:'Nguồn khu A',stationId:'A',watermark:null,freshness:state.freshness,pendingRouting:1},{id:'sensor-b',name:'Nguồn khu B',stationId:'B',watermark:null,freshness:'stale',pendingRouting:0}],rule:{label:'Ngưỡng minh họa',version:'test@1.0.0',openConsecutive:2,threshold:35,recoveryConsecutive:2}};
 }
 if(path.includes('/observations')) return {items:[{id:'reading',eventId:path.includes('sensor-b')?'MẪU-KHU-B':'MẪU-KHU-A',quality:'valid',label:'replayed',qualityErrors:[],normalized:{value:40,unit:'ug/m3'},raw:{fixture:true}}]};
 if(path==='/api/g02/episodes') return {items:[{id:'pending',code:null,caseId:null,routingStatus:'pending',conditionEndedAt:null}]};
 if(path.endsWith('/catalog')) return {rooms:[],assets:[],people:[],teams:[],canCreate:false};
 if(path.includes('/cases?')) return {items:[],total:0};
 if(path.endsWith('/reports')) return {open:0,overdue:0,completed:0,total:0};
 throw new Error('Unexpected fixture path '+path);
};
createRoot(document.getElementById('root')!).render(<div className="workspace workspace-modern workspace-environment"><aside className="sidebar" aria-label="Không gian kiểm thử">SchoolOps · Kiểm thành phần G02</aside><main><div className="page"><Environment request={request as any}/></div></main></div>);
`;
const server = await createServer({
  root: web,
  configFile: resolve(web, "vite.config.ts"),
  server: { host: "127.0.0.1", port: 0 },
  plugins: [
    {
      name: "g02-component-fixture",
      resolveId(id) {
        if (id === "/__g02-ui-entry.tsx") return id;
      },
      load(id) {
        if (id === "/__g02-ui-entry.tsx") return fixture;
      },
      configureServer(dev) {
        dev.middlewares.use(async (req, res, next) => {
          if (req.url !== "/__g02-ui") return next();
          const html = await dev.transformIndexHtml(
            req.url,
            '<!doctype html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module" src="/__g02-ui-entry.tsx"></script></body></html>',
          );
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(html);
        });
      },
    },
  ],
});
let browser;
const results = [];
try {
  await server.listen();
  const address = server.httpServer.address();
  const base = "http://127.0.0.1:" + address.port;
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 1365, height: 900 },
  });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.goto(base + "/__g02-ui");
  await page
    .getByText("Đợt cảnh báo đang chờ phân công", { exact: true })
    .waitFor();
  assert.equal(
    await page.getByRole("button", { name: /Truy nguồn và mở hồ sơ/ }).count(),
    0,
  );
  results.push(
    "Pending episode displays queued state and has no invalid case link",
  );
  await page
    .getByRole("combobox", { name: "Nguồn dữ liệu" })
    .selectOption("sensor-b");
  await page
    .getByText("MẪU-KHU-B", { exact: true })
    .waitFor({ state: "attached" });
  assert.equal(await page.getByText("MẪU-KHU-A", { exact: true }).count(), 0);
  assert.ok(
    !(await page.evaluate(() => window.__g02_ui.seen)).some((x) =>
      x.includes("demo-pm25"),
    ),
  );
  results.push(
    "Source selector loads permitted source; no hardcoded demo source request",
  );
  await page.evaluate(() => {
    window.__g02_ui.freshness = "stale";
  });
  await page.waitForTimeout(15500);
  assert.equal(
    await page
      .getByText("Nguồn đã ngừng gửi dữ liệu hợp lệ", { exact: false })
      .count(),
    2,
  );
  results.push("Source silence refreshes on timer without a new observation");
  await page.screenshot({ path: resolve(out, "desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Mobile horizontal overflow",
  );
  await page.screenshot({ path: resolve(out, "mobile.png"), fullPage: true });
  for (const health of await page.locator(".environment-source-health").all()) {
    assert.equal(
      await health.evaluate((el) => getComputedStyle(el).position),
      "static",
    );
    assert.ok(
      (await health.boundingBox()).width > 250,
      "Health message must have room to wrap",
    );
  }
  results.push(
    "Desktop and 390px mobile render without horizontal overflow or overlaid source health",
  );
  await page.evaluate(() => {
    window.__g02_ui.denied = true;
  });
  await page
    .getByRole("button", { name: "Làm mới môi trường", exact: true })
    .click();
  await page
    .getByRole("alert")
    .filter({ hasText: "Không còn quyền đọc nguồn" })
    .waitFor();
  assert.equal(await page.getByText("MẪU-KHU-B", { exact: true }).count(), 0);
  assert.equal(
    await page.getByRole("combobox", { name: "Nguồn dữ liệu" }).count(),
    0,
  );
  assert.deepEqual(pageErrors, []);
  results.push(
    "Read denial clears source observations and selection; no page errors",
  );
  await writeFile(
    resolve(out, "result.json"),
    JSON.stringify(
      { scope: "synthetic component checks", passed: results },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ passed: results, output: out }, null, 2));
} finally {
  await browser?.close();
  await server.close();
}
