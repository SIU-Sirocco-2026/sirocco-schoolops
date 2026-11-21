// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "@playwright/test";

const server = await createServer({ root: fileURLToPath(new URL("../", import.meta.url)), server: { host: "127.0.0.1", port: 0 } });
await server.listen();
const browser = await chromium.launch({ headless: true });
const output = new URL("../../../test-results/admin-ui/", import.meta.url);
await mkdir(output, { recursive: true });
const status = { asOf: "2026-11-21T02:30:00.000Z", databaseBytes: "15938355", queryMs: 4, workerAgeSeconds: 3, pool: { total: 4, idle: 3, waiting: 0 }, commands: [{ state: "done", count: 20, oldestSeconds: 0 }, { state: "pending", count: 3, oldestSeconds: 12 }], scans: [{ state: "clean", count: 10, oldestSeconds: 0 }], notifications: [{ channel: "email", state: "retry_wait", count: 2, oldestSeconds: 20 }], alerts: [], smtpEnabled: true };
let contacts = [{ id: "11111111-1111-4111-8111-111111111111", name: "Nguyễn An", roles: ["reporter"], email: "an@example.org", optedIn: true, revision: 3 }, { id: "22222222-2222-4222-8222-222222222222", name: "Trần Minh", roles: ["technician"], email: "minh@example.org", optedIn: true, revision: 1 }];
const packs = { items: [{ id: "g01-current", packId: "g01", version: "4.0.0", active: true, checksum: "test-checksum", definitionId: "test-definition" }, { id: "g01-old", packId: "g01", version: "3.0.0", active: false, checksum: "test-old-checksum", definitionId: "test-old-definition" }, { id: "g03-current", packId: "g03", version: "3.0.0", active: true, checksum: "test-safety-checksum", definitionId: "test-safety-definition" }], events: [{ id: "1", packId: "g01", version: "4.0.0", action: "activated", errors: [], createdAt: status.asOf }] };
const accountData = { items: [], existingMembers: [], pending: [], events: [], roles: ["reporter", "coordinator", "technician", "approver", "admin", "safety_reporter", "safety_officer"], teams: [{ id: "facilities", name: "Tổ cơ sở vật chất" }], connection: { provider: "sirocco-core", issuer: "http://identity.test/realms/sirocco", verified: true } };
let deny = false, offline = false, stale = false, empty = false;
const writes = [], calls = [], errors = [], checks = [];
const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
page.on("pageerror", e => errors.push(e.message));
await page.route("**/api/**", async route => {
  const req = route.request(), path = new URL(req.url()).pathname;
  calls.push(path);
  const json = (body, code = 200) => route.fulfill({ status: code, contentType: "application/json", body: JSON.stringify(body) });
  if (deny) return json({ error: { message: "Quyền quản trị đã bị thu hồi" } }, 403);
  if (path === "/api/admin/accounts") {
    if (req.method() === "GET") return json(accountData);
    const body = req.postDataJSON(); writes.push({ path, body });
    const account = { ...body, id: body.accountId || body.requestId, subjectId: "99999999-9999-4999-8999-999999999999", issuer: accountData.connection.issuer, revision: (body.revision || 0) + 1, linked: true, syncState: "ready" };
    delete account.password;
    accountData.items = [account];
    return json(account);
  }
  if (path === "/api/operations/status") return offline ? json({ error: { message: "Dịch vụ đang gián đoạn" } }, 503) : json(status);
  if (path === "/api/operations/email-contacts") return json({ items: empty ? [] : contacts });
  if (path.startsWith("/api/operations/email-contacts/")) {
    const body = req.postDataJSON(); writes.push({ path, body });
    if (stale) return json({ error: { message: "Địa chỉ đã thay đổi. Tải lại trước khi lưu.", code: "STALE_REVISION" } }, 409);
    const contact = contacts.find(c => path.endsWith(c.id));
    assert.equal(body.revision, contact.revision);
    Object.assign(contact, body, { revision: contact.revision + 1 });
    return json({ revision: contact.revision });
  }
  if (path === "/api/packs") return json(packs);
  if (path.endsWith("/activate")) { writes.push({ path }); return json({ id: "g01-old", packId: "g01", version: "3.0.0" }); }
  if (path === "/api/campus/catalog") return json({ sites: [], buildings: [], units: [], categories: [], rooms: [], canEdit: true });
  if (path === "/api/campus/assets") return json({ items: [], total: 0, page: 1, pageSize: 20, summary: { total: 0, operational: 0, maintenance: 0, due: 0 } });
  return json({ items: [], rows: [], byRoom: [], buildings: [] });
});
const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
const fixture = "/test/fixtures/admin-workspace.html";
async function nav(label) { if (await page.locator(".adm-mobile-toggle").isVisible() && !(await page.getByRole("navigation", { name: "Quản trị", exact: true }).isVisible())) await page.getByRole("button", { name: "Không gian làm việc" }).click(); await page.getByRole("navigation", { name: "Quản trị", exact: true }).getByRole("link", { name: new RegExp("^" + label) }).click(); }
async function fits() { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `Overflow: ${page.url()}`); }
try {
  await page.goto(origin + fixture + "?view=admin-overview&case=private&email=private");
  await page.getByText("Các dịch vụ đang trong ngưỡng theo dõi.").waitFor();
  assert.equal(new URL(page.url()).search, "?view=admin-overview");
  assert.equal(calls.some(p => /\/g0[13]\/cases/.test(p)), false);
  await fits(); await page.screenshot({ path: fileURLToPath(new URL("overview-desktop.png", output)), fullPage: true });
  checks.push("Overview uses aggregate endpoints and removes private URL fields");
  await nav("Vận hành");
  await page.getByRole("tab", { name: /Thông báo/ }).click();
  await page.getByText("Chờ thử lại", { exact: true }).waitFor();
  await page.getByRole("tab", { name: /Thông báo/ }).press("Home");
  assert.equal(await page.getByRole("tab", { name: /Quy trình/ }).getAttribute("aria-selected"), "true");
  await nav("Người nhận email"); await page.getByRole("button", { name: "Chỉnh sửa Nguyễn An" }).click();
  const dialog = page.getByRole("dialog", { name: "Nguyễn An" });
  const email = dialog.getByRole("textbox", { name: "Email đã xác nhận" });
  await email.fill("new@example.org");
  page.once("dialog", d => d.dismiss()); await page.keyboard.press("Escape"); assert.equal(await dialog.isVisible(), true);
  page.once("dialog", d => d.dismiss()); await dialog.getByRole("button", { name: "Tải lại địa chỉ" }).click(); assert.equal(await email.inputValue(), "new@example.org");
  page.once("dialog", d => d.dismiss()); await page.evaluate(() => history.back()); await page.waitForTimeout(200); assert.equal(new URL(page.url()).searchParams.get("view"), "admin-email");
  await dialog.getByRole("button", { name: "Lưu người nhận" }).click();
  await dialog.getByText(/phiên bản 4/).waitFor(); assert.equal(writes[0].body.revision, 3);
  await email.fill("conflict@example.org"); stale = true;
  await dialog.getByRole("button", { name: "Lưu người nhận" }).click(); await dialog.getByText("Dữ liệu đã thay đổi ở phiên khác").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Lưu người nhận" }).isDisabled(), true);
  page.once("dialog", d => d.accept()); await dialog.getByRole("button", { name: "Tải lại địa chỉ" }).click();
  assert.equal(await email.inputValue(), "new@example.org"); stale = false;
  await page.keyboard.press("Escape"); await dialog.waitFor({ state: "hidden" });
  await page.getByRole("searchbox", { name: "Tìm người nhận" }).fill("Không có người này");
  await page.getByText("Không có người nhận phù hợp.").first().waitFor();
  await page.getByRole("searchbox", { name: "Tìm người nhận" }).fill("");
  checks.push("Email modal protects dirty Escape/reload/Back, saves revision, blocks stale writes and recovers");
  await nav("Gói nghiệp vụ"); await page.getByRole("button", { name: "Kích hoạt G01 3.0.0" }).click();
  assert.equal(writes.some(w => w.path.endsWith("/activate")), false);
  await page.getByRole("dialog").getByRole("button", { name: "Hủy", exact: true }).click();
  await page.getByRole("button", { name: "Kích hoạt G01 3.0.0" }).click();
  await page.getByRole("button", { name: "Xác nhận kích hoạt" }).click();
  await page.getByText(/Quản trị SIU đã kích hoạt/).waitFor(); assert.equal(writes.filter(w => w.path.endsWith("/activate")).length, 1);
  checks.push("Pack activation requires explicit confirmation and records a success receipt");
  await nav("Tài khoản & phân quyền");
  await page.getByRole("button", { name: "Tạo tài khoản", exact: true }).click();
  const accountDialog = page.getByRole("dialog", { name: "Tạo tài khoản mới" });
  await accountDialog.getByLabel("Tên đăng nhập", { exact: true }).fill("new-ui-user");
  await accountDialog.getByLabel("Họ tên", { exact: true }).fill("Người kiểm thử UI");
  await accountDialog.getByLabel("Email", { exact: true }).fill("new-ui-user@example.org");
  await accountDialog.getByLabel(/^Mật khẩu ban đầu/).fill("Strong-Unique-Password!2026");
  await accountDialog.getByRole("checkbox", { name: /^Kỹ thuật viên/ }).check();
  assert.equal(await accountDialog.getByRole("button", { name: "Tạo và liên kết Core" }).isDisabled(), true);
  await accountDialog.getByRole("checkbox", { name: "Tổ cơ sở vật chất" }).check();
  await accountDialog.getByLabel("Lý do cấp / thay đổi quyền").fill("Cấp quyền kỹ thuật để làm việc");
  page.once("dialog", d => d.dismiss()); await page.keyboard.press("Escape"); assert.equal(await accountDialog.isVisible(), true);
  await page.setViewportSize({ width: 360, height: 800 }); await fits();
  await page.screenshot({ path: fileURLToPath(new URL("accounts-create-mobile.png", output)), fullPage: true });
  page.once("dialog", d => d.accept()); await accountDialog.getByRole("button", { name: "Tạo và liên kết Core" }).click();
  await accountDialog.waitFor({ state: "hidden" });
  const accountWrite = writes.find(w => w.path === "/api/admin/accounts");
  assert.deepEqual(accountWrite.body.roles, ["reporter", "technician"]); assert.deepEqual(accountWrite.body.teamIds, ["facilities"]);
  assert.equal(new URL(page.url()).searchParams.size, 1);
  await page.getByRole("button", { name: "Phân quyền new-ui-user" }).click();
  const editAccount = page.getByRole("dialog", { name: "Phân quyền tài khoản" });
  assert.equal(await editAccount.getByLabel("Tên đăng nhập", { exact: true }).getAttribute("readonly"), "");
  assert.equal(await editAccount.locator('input[type="password"]').count(), 0);
  await page.keyboard.press("Escape"); await editAccount.waitFor({ state: "hidden" });
  checks.push("Account creation requires team assignment, protects unsaved credentials, works at 360px and edits roles without exposing passwords");
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.setViewportSize({ width: 360, height: 800 });
  for (const label of ["Tổng quan", "Vận hành", "Người nhận email", "Gói nghiệp vụ", "Cơ sở & danh mục"]) {
    await nav(label); await page.getByRole("heading", { name: label, exact: true, level: 1 }).waitFor(); await page.waitForTimeout(150); await fits();
    if (label === "Tổng quan" || label === "Người nhận email") await page.screenshot({ path: fileURLToPath(new URL(label === "Tổng quan" ? "overview-mobile.png" : "email-mobile.png", output)), fullPage: true });
  }
  await nav("Người nhận email"); await page.getByRole("button", { name: "Chỉnh sửa Nguyễn An" }).click(); await fits();
  await page.keyboard.press("Tab"); assert.equal(await page.evaluate(() => !!document.activeElement?.closest("dialog")), true);
  await page.screenshot({ path: fileURLToPath(new URL("email-drawer-mobile.png", output)), fullPage: true });
  await page.keyboard.press("Escape");
  checks.push("All five admin pages and modal fit 360px; modal keeps keyboard focus");
  await page.setViewportSize({ width: 1440, height: 1050 });
  await nav("Tổng quan"); offline = true; await page.getByRole("button", { name: "Làm mới dữ liệu" }).click(); await page.getByRole("alert").getByText("Dịch vụ đang gián đoạn").waitFor();
  assert.equal(await page.getByText("Các dịch vụ đang trong ngưỡng theo dõi.").count(), 0);
  offline = false; await page.getByRole("button", { name: "Thử lại" }).click(); await page.getByText("Các dịch vụ đang trong ngưỡng theo dõi.").waitFor();
  await page.waitForLoadState("networkidle");
  deny = true; await page.getByRole("button", { name: "Làm mới dữ liệu" }).evaluate(button => button.click()); await page.getByRole("heading", { name: "Quyền truy cập đã thay đổi" }).waitFor();
  assert.equal(await page.locator(".adm-metrics").count(), 0); assert.equal(await page.locator(".adm-sidebar").count(), 0);
  checks.push("Failed refresh clears old status; revoked access unmounts all admin data");
  deny = false; calls.length = 0; await page.goto(origin + fixture + "?view=admin-overview&role=reporter"); await page.getByRole("heading", { name: "Cần quyền quản trị" }).waitFor(); assert.deepEqual(calls, []);
  checks.push("Non-admin makes no admin API calls");
  const hashes = await readFile(new URL("../../../.local/admin-ui-backup-20261121/hashes.json", import.meta.url), "utf8").then(JSON.parse).catch(e => { if (e.code === "ENOENT") return null; throw e; });
  if (hashes) {
    for (const [file, hash] of Object.entries(hashes)) assert.equal(createHash("sha256").update(await readFile(new URL("../../../" + file, import.meta.url))).digest("hex"), hash, `Old UI changed: ${file}`);
    checks.push("Original admin UI files retain exact hashes");
  }
  assert.deepEqual(errors, []);
  await writeFile(new URL("browser-report.json", output), JSON.stringify({ checks, pageErrors: errors }, null, 2));
  for (const check of checks) console.log("PASS: " + check);
} finally { await browser.close(); await server.close(); }
