// SPDX-License-Identifier: Apache-2.0
// Explicit reference-environment validation. Leaves the verification account disabled.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { readLocalEnv, local } from "../../../scripts/local-config.mjs";
const env = readLocalEnv(), origin = local.webOrigin;
assert.equal((await fetch(origin + "/api/institution").then(r => r.json())).dataMode, "reference", "Live account verification is restricted to reference deployments");
const output = new URL("../../../test-results/accounts/", import.meta.url); await mkdir(output, { recursive: true });
const username = "account-check-" + Date.now().toString(36);
const password = randomBytes(22).toString("base64url") + "!A1", changedPassword = randomBytes(22).toString("base64url") + "!B2";
async function loginToken(user, secret) {
  return fetch(local.authOrigin + "/realms/sirocco/protocol/openid-connect/token", { method: "POST", body: new URLSearchParams({ grant_type: "password", client_id: "schoolops-smoke", username: user, password: secret }) });
}
const adminResponse = await loginToken("admin", env.DEMO_PASSWORD); assert.equal(adminResponse.status, 200);
const adminToken = (await adminResponse.json()).access_token;
async function api(path, body, bearer = adminToken) {
  const response = await fetch(origin + "/api" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + bearer, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, data: await response.json() };
}
const browser = await chromium.launch({ headless: true });
const errors = [], checks = [];
let account;
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); page.on("pageerror", e => errors.push(e.message));
  await page.goto(origin + "/admin.html?view=admin-accounts"); await page.getByRole("button", { name: "Đăng nhập quản trị" }).click();
  await page.locator("#username").fill("admin"); await page.locator("#password").fill(env.DEMO_PASSWORD); await page.locator("#kc-login").click();
  await page.getByRole("heading", { name: "Tài khoản & phân quyền", exact: true }).waitFor();
  await page.getByText("Đã xác thực kết nối Sirocco Core", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Tạo tài khoản", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Tạo tài khoản mới" });
  await dialog.getByLabel("Tên đăng nhập", { exact: true }).fill(username);
  await dialog.getByLabel("Họ tên", { exact: true }).fill("Kiểm thử liên kết Core");
  await dialog.getByLabel("Email", { exact: true }).fill(username + "@example.org");
  await dialog.getByLabel(/^Mật khẩu ban đầu/).fill(password);
  await dialog.getByLabel("Lý do cấp / thay đổi quyền").fill("Kiểm thử tạo tài khoản, xác thực Core và thu hồi quyền; khóa sau kiểm tra");
  page.once("dialog", d => d.accept());
  const response = page.waitForResponse(r => new URL(r.url()).pathname === "/api/admin/accounts" && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Tạo và liên kết Core" }).click();
  const created = await response; const payload = await created.json();
  assert.equal(created.status(), 200, JSON.stringify(payload)); account = payload;
  await dialog.waitFor({ state: "hidden" });
  assert.equal(account.linked, true); assert.equal(account.issuer, local.authOrigin + "/realms/sirocco");
  await page.screenshot({ path: fileURLToPath(new URL("accounts-live-desktop.png", output)), fullPage: true });
  checks.push("Admin UI creates an account through Core with matching issuer, subject and linked membership");
  const temporary = await loginToken(username, password); assert.equal(temporary.status, 400);
  checks.push("Temporary password cannot obtain a token before first-login password change");
  const userContext = await browser.newContext({ viewport: { width: 1200, height: 850 } });
  const userPage = await userContext.newPage(); userPage.on("pageerror", e => errors.push(e.message));
  await userPage.goto(origin + "/"); await userPage.getByRole("button", { name: /Đăng nhập/ }).first().click();
  await userPage.locator("#username").fill(username); await userPage.locator("#password").fill(password); await userPage.locator("#kc-login").click();
  await userPage.locator("#password-new").fill(changedPassword); await userPage.locator("#password-confirm").fill(changedPassword);
  await userPage.locator('input[type="submit"],button[type="submit"]').first().click();
  await userPage.waitForURL(origin + "/**"); await userPage.getByRole("button", { name: /Đăng xuất/ }).waitFor();
  const signedIn = await loginToken(username, changedPassword); assert.equal(signedIn.status, 200); const reporterToken = (await signedIn.json()).access_token;
  const me = await api("/me", undefined, reporterToken); assert.equal(me.status, 200); assert.equal(me.data.user.id, account.subjectId); assert.deepEqual(me.data.user.roles, ["reporter"]);
  for (const path of ["/admin/accounts", "/operations/status", "/packs"]) assert.equal((await api(path, undefined, reporterToken)).status, 403);
  checks.push("New account completes Core password change and signs in; reporter cannot call admin APIs");
  const listing = await api("/admin/accounts"); assert.equal(listing.status, 200); const team = listing.data.teams[0]; assert.ok(team);
  const update = { requestId: randomUUID(), accountId: account.id, revision: account.revision, username: account.username, displayName: account.displayName, email: account.email, roles: ["technician"], teamIds: [team.id], enabled: true, reason: "Kiểm thử phân quyền kỹ thuật viên và liên kết tổ" };
  const updated = await api("/admin/accounts", update); assert.equal(updated.status, 200, JSON.stringify(updated.data)); account = updated.data;
  const current = await api("/me", undefined, reporterToken); assert.equal(current.status, 200); assert.deepEqual(current.data.user.roles, ["technician"]);
  const refreshed = await loginToken(username, changedPassword); assert.equal(refreshed.status, 200); const technicianToken = (await refreshed.json()).access_token;
  const claims = JSON.parse(Buffer.from(technicianToken.split(".")[1], "base64url").toString("utf8"));
  const realmRoles = claims.realm_access?.roles || [];
  assert.ok(!realmRoles.some(role => ["admin", "technician", "reporter"].includes(role)));
  checks.push("SchoolOps updates the local role and team; Keycloak keeps its realm roles and an older JWT reads the current membership");
  const disabled = await api("/admin/accounts", { ...update, requestId: randomUUID(), revision: account.revision, enabled: false, reason: "Kết thúc kiểm thử; giữ khóa tài khoản và bảo toàn nhật ký" }); assert.equal(disabled.status, 200, JSON.stringify(disabled.data)); account = disabled.data;
  assert.equal((await api("/me", undefined, technicianToken)).status, 403); assert.equal((await loginToken(username, changedPassword)).status, 400);
  const final = await api("/admin/accounts"); const entry = final.data.items.find(a => a.id === account.id); assert.equal(entry.enabled, false); assert.equal(entry.syncState, "ready");
  assert.equal(final.data.events.filter(e => e.account_id === account.id).length, 3);
  await page.getByRole("button", { name: "Làm mới dữ liệu" }).click();
  await page.setViewportSize({ width: 360, height: 800 }); await page.waitForLoadState("networkidle");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: fileURLToPath(new URL("accounts-live-mobile.png", output)), fullPage: true });
  checks.push("Disabling account immediately blocks existing JWTs and new sign-ins; Core/SchoolOps are synchronized and audit has all three actions");
  assert.deepEqual(errors, []);
  await writeFile(new URL("live-verification.json", output), JSON.stringify({ checks, account: { username, id: account.id, subjectId: account.subjectId, issuer: account.issuer, enabled: false, revision: account.revision }, pageErrors: errors }, null, 2));
  for (const check of checks) console.log("PASS: " + check);
} finally {
  // A failed browser assertion must not leave a usable verification account behind.
  if (account?.enabled) {
    const list = await api("/admin/accounts"); const current = list.data?.items?.find(a => a.id === account.id);
    if (current?.syncState === "ready") {
      const locked = await api("/admin/accounts", { requestId: randomUUID(), accountId: current.id, revision: current.revision, username: current.username, displayName: current.displayName, email: current.email, roles: current.roles, teamIds: current.teamIds, enabled: false, reason: "Khóa tài khoản kiểm thử sau khi dừng kiểm tra" });
      assert.equal(locked.status, 200, "Verification account must be disabled after testing");
    }
  }
  await browser.close();
}
