// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import pg from "pg";
import { generateKeyPair, SignJWT } from "jose";
import { pool, migrate } from "../src/db.js";
import { AccountCoreClient, accountAdminRouter, type AccountCore } from "../src/account-admin.js";
import { createApp } from "../src/app.js";
import { HttpError } from "../src/errors.js";

test("AccountCoreClient maps Core HTTP statuses cleanly without masking user authorization as 503", async (t) => {
  let nextResponse = { status: 200, body: { ok: true } as unknown };
  const stubCore = express();
  stubCore.use((_req, res) => {
    res.status(nextResponse.status).json(nextResponse.body);
  });
  const server = stubCore.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const client = new AccountCoreClient({
    CORE_API_URL: origin + "/api/core/connector",
    CORE_CONTRACT_VERSION: "2.0",
    CORE_CONNECTOR_TOKEN: "c".repeat(64),
  });
  const cases: Array<[number, string | undefined, number, string]> = [
    [403, "IDENTITY_ADMIN_REQUIRED", 403, "IDENTITY_ADMIN_REQUIRED"],
    [403, "MEMBERSHIP_DISABLED", 403, "CORE_MEMBERSHIP_REQUIRED"],
    [403, "CONNECTOR_SCOPE_DENIED", 503, "CONNECTOR_SCOPE_DENIED"],
    [401, "INVALID_CONNECTOR", 503, "INVALID_CONNECTOR"],
    [401, "INVALID_TOKEN", 503, "ACCOUNT_CORE_AUTH_MISMATCH"],
    [401, "UNAUTHENTICATED", 503, "ACCOUNT_CORE_AUTH_MISMATCH"],
    [404, "ACCOUNT_NOT_MANAGED", 404, "ACCOUNT_NOT_MANAGED"],
    [404, undefined, 503, "ACCOUNT_CORE_UNAVAILABLE"],
    [503, "IDENTITY_NOT_CONFIGURED", 503, "IDENTITY_NOT_CONFIGURED"],
  ];
  for (const [upstreamStatus, upstreamCode, expectedStatus, expectedCode] of cases) {
    nextResponse = {
      status: upstreamStatus,
      body: { error: { ...(upstreamCode ? { code: upstreamCode } : {}), message: "Upstream test error" } },
    };
    await assert.rejects(
      client.call("Bearer synthetic-token", "/accounts"),
      (err: unknown) =>
        err instanceof HttpError &&
        err.status === expectedStatus &&
        err.code === expectedCode,
    );
  }
});

const url = process.env.ACCOUNT_TEST_DATABASE_URL;
test("account provisioning: signed JWTs, Core and SchoolOps databases, idempotency, failure recovery and revoked access", { skip: !url }, async t => {
  assert.equal(process.env.DATABASE_URL, url);
  assert.equal(new URL(url!).hostname, "127.0.0.1");
  assert.equal(new URL(url!).pathname, "/schoolops_business_tests_accounts");
  // Core is a separate runtime, not imported into the application's production SDK.
  const { identityAdminRouter, migrateIdentityAdmin } = await import("../../../../sirocco-core/dist/identity-admin.js");
  const { migrateConnectorRegistry, provisionConnectorClient, changeConnectorClientScopes, credentialHash } = await import("../../../../sirocco-core/dist/connector-registry.js");
  const coreDb = await import("../../../../sirocco-core/dist/db.js");
  const { createApp: coreApp } = await import("../../../../sirocco-core/dist/app.js");
  const root = new pg.Pool({ connectionString: url });
  const appSchema = "account_app_" + randomUUID().replaceAll("-", ""), coreSchema = "account_core_" + randomUUID().replaceAll("-", "");
  await root.query(`CREATE SCHEMA ${appSchema}; CREATE SCHEMA ${coreSchema}`);
  pool.options.options = `-c search_path=${appSchema}`; coreDb.pool.options.options = `-c search_path=${coreSchema}`;
  t.after(async () => { await pool.end(); await coreDb.pool.end(); await root.query(`DROP SCHEMA ${appSchema} CASCADE; DROP SCHEMA ${coreSchema} CASCADE`); await root.end(); });
  await migrate(); await migrate();
  await coreDb.migrate({ configure: async db => { await migrateConnectorRegistry(db); await migrateIdentityAdmin(db); } });
  const adminId = "55555555-5555-4555-8555-555555555555", reporterId = "11111111-1111-4111-8111-111111111111";
  const issuer = "http://identity.test/realms/sirocco", audience = "schoolops-api", secret = "test-connector-credential-" + "a".repeat(32);
  const connector = { id: "schoolops", credentialHash: credentialHash(secret) };
  await provisionConnectorClient(coreDb.pool, { ...connector, scopes: ["records.read", "records.write", "records.schema"] });
  await changeConnectorClientScopes(coreDb.pool, { ...connector, scopes: ["identity.manage"] }, "grant");
  await changeConnectorClientScopes(coreDb.pool, { ...connector, scopes: ["records.schema"] }, "revoke");
  assert.deepEqual((await coreDb.pool.query("SELECT scopes FROM connector_clients WHERE id='schoolops'")).rows[0].scopes.sort(), ["identity.manage", "records.read", "records.write"]);
  const keys = await generateKeyPair("RS256");
  async function jwt(id: string, tokenIssuer = issuer) { return new SignJWT({ preferred_username: id === adminId ? "admin" : "test" }).setSubject(id).setIssuer(tokenIssuer).setAudience(audience).setIssuedAt().setExpirationTime("5m").setProtectedHeader({ alg: "RS256" }).sign(keys.privateKey); }
  const tokens = { admin: await jwt(adminId), reporter: await jwt(reporterId) };
  const users = new Map<string, any>(); let createCount = 0, failAfterCreate = false;
  const provider = {
    configured: true,
    async find(username: string) { return [...users.values()].find(u => u.username === username); },
    async get(id: string) { assert.ok(users.has(id)); return users.get(id); },
    async create(input: any) { createCount++; const id = randomUUID(); users.set(id, { id, username: input.username, enabled: false, attributes: { siroccoProvisioningId: [input.requestId], siroccoApplication: [input.clientId] }, roles: [] }); if (failAfterCreate) { failAfterCreate = false; throw Error("Simulated timeout after identity creation"); } },
    async enabled(id: string, enabled: boolean) { users.get(id).enabled = enabled; },
    async roles(id: string, roles: string[]) { users.get(id).roles = roles; },
    async logout(id: string) { users.get(id).logouts = (users.get(id).logouts || 0) + 1; },
  };
  const workflow: any = {};
  const options = { pool: coreDb.pool, workflow, issuer, audience, key: async () => keys.publicKey, technicianId: reporterId, definitionId: () => undefined, readiness: async () => ({}) };
  const coreServer = coreApp({ ...options, business: express.Router().use("/identity-admin", identityAdminRouter(coreDb.pool, provider, issuer)) }).listen(0, "127.0.0.1");
  await once(coreServer, "listening"); const coreOrigin = `http://127.0.0.1:${(coreServer.address() as AddressInfo).port}`;
  const client = new AccountCoreClient({ CORE_API_URL: coreOrigin + "/api/core/connector", CORE_CONTRACT_VERSION: "2.0", CORE_CONNECTOR_TOKEN: secret });
  let dropComplete = false;
  const transport: AccountCore = { async call<T>(token: string, path: string, body?: unknown) { const result = await client.call<T>(token, path, body); if (path.endsWith("/complete") && dropComplete) { dropComplete = false; throw Error("Simulated lost completion response"); } return result; } };
  const appServer = createApp({ ...options, pool, business: express.Router().use("/admin/accounts", accountAdminRouter(pool, transport, issuer)) }).listen(0, "127.0.0.1");
  await once(appServer, "listening"); const origin = `http://127.0.0.1:${(appServer.address() as AddressInfo).port}`;
  t.after(async () => { coreServer.closeAllConnections(); appServer.closeAllConnections(); await Promise.all([new Promise<void>(r => coreServer.close(() => r())), new Promise<void>(r => appServer.close(() => r()))]); });
  async function call(path = "/admin/accounts", body?: unknown, token = tokens.admin) {
    const r = await fetch(origin + "/api" + path, { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, data: await r.json() };
  }
  const create = (username: string) => ({ requestId: randomUUID(), username, displayName: "Tài khoản kiểm thử", email: username + "@example.org", password: "Unique-Test-Password-123!", roles: ["reporter"], teamIds: [], enabled: true, reason: "Cấp quyền để kiểm thử liên kết Core" });
  assert.equal((await call(undefined, undefined, tokens.reporter)).status, 403);
  assert.equal((await call(undefined, create("bad-issuer"), await jwt(adminId, "http://forged.test"))).status, 401);
  assert.equal((await fetch(coreOrigin + "/api/identity-admin/accounts", { headers: { Authorization: "Bearer " + tokens.admin } })).status, 401);
  const initial = create("new-reporter"); const created = await call(undefined, initial); assert.equal(created.status, 200, JSON.stringify(created.data));
  const account = created.data; assert.equal(account.linked, true); assert.equal(createCount, 1); assert.equal(users.get(account.subjectId).enabled, true);
  for (const database of [pool, coreDb.pool]) {
    const m = (await database.query("SELECT * FROM memberships WHERE subject_id=$1", [account.subjectId])).rows[0]; assert.deepEqual(m.roles, database === pool ? ["reporter"] : []); assert.equal(m.enabled, true);
    assert.equal((await database.query("SELECT * FROM identity_bindings WHERE subject_id=$1 AND issuer=$2 AND member_id=$1", [account.subjectId, issuer])).rowCount, 1);
  }
  assert.equal((await call(undefined, initial)).status, 200); assert.equal(createCount, 1);
  // Vai trò admin SchoolOps và quyền quản trị Core được cấp riêng.
  const promotedInput = create("new-admin");
  const promotedReporter = await call(undefined, promotedInput);
  assert.equal(promotedReporter.status, 200);
  const promotion = { ...promotedInput, password: undefined, requestId: randomUUID(), accountId: promotedReporter.data.id, revision: 1, roles: ["admin"] };
  const promoted = await call(undefined, promotion);
  assert.equal(promoted.status, 200, JSON.stringify(promoted.data));
  const promotedToken = await jwt(promoted.data.subjectId);
  const directAdmin = await call(undefined, { ...create("direct-admin"), roles: ["admin"] });
  assert.equal(directAdmin.status, 200);
  const directAdminAccounts = await call(undefined, undefined, await jwt(directAdmin.data.subjectId));
  assert.equal(directAdminAccounts.status, 403);
  assert.equal(directAdminAccounts.data.error.code, "IDENTITY_ADMIN_REQUIRED");
  const unsynced = await call(undefined, undefined, promotedToken);
  assert.equal(unsynced.status, 403);
  assert.equal(unsynced.data.error.code, "IDENTITY_ADMIN_REQUIRED");
  const appSession = await call("/me", undefined, promotedToken);
  assert.equal(appSession.status, 200);
  assert.deepEqual(appSession.data.user.roles, ["admin"]);
  const blockedWrite = await call(undefined, create("unsynced-admin-denied"), promotedToken);
  assert.equal(blockedWrite.status, 403);
  assert.equal(blockedWrite.data.error.code, "IDENTITY_ADMIN_REQUIRED");
  assert.equal(await provider.find("unsynced-admin-denied"), undefined);
  assert.equal((await pool.query("SELECT 1 FROM account_provisioning WHERE state='pending'")).rowCount, 0);
  // T2.2: Admin SchoolOps thiếu quyền Core không được khóa oan tài khoản đang hoạt động hay để lại pending treo.
  const deniedEdit = await call(undefined, {
    requestId: randomUUID(),
    accountId: account.id,
    revision: account.revision,
    username: initial.username,
    displayName: initial.displayName,
    email: initial.email,
    roles: ["reporter"],
    teamIds: [],
    enabled: false,
    reason: "Thử chỉnh sửa khi chưa có quyền Core",
  }, promotedToken);
  assert.equal(deniedEdit.status, 403);
  assert.equal(deniedEdit.data.error.code, "IDENTITY_ADMIN_REQUIRED");
  assert.equal((await pool.query("SELECT enabled FROM memberships WHERE subject_id=$1", [account.subjectId])).rows[0].enabled, true);
  assert.equal((await call("/me", undefined, await jwt(account.subjectId))).status, 200);
  assert.equal((await pool.query("SELECT 1 FROM account_provisioning WHERE state='pending'")).rowCount, 0);
  // T2.3: Membership bị khóa tại Core nhưng còn hiệu lực tại SchoolOps trả 403 CORE_MEMBERSHIP_REQUIRED.
  await coreDb.pool.query("UPDATE memberships SET enabled=false WHERE subject_id=$1", [promoted.data.subjectId]);
  const disabledAtCore = await call(undefined, undefined, promotedToken);
  assert.equal(disabledAtCore.status, 403);
  assert.equal(disabledAtCore.data.error.code, "CORE_MEMBERSHIP_REQUIRED");
  assert.equal((await call("/me", undefined, promotedToken)).status, 200);
  await coreDb.pool.query("UPDATE memberships SET enabled=true, roles=ARRAY['admin'] WHERE subject_id=$1", [promoted.data.subjectId]);
  assert.equal((await call(undefined, undefined, promotedToken)).status, 200);
  assert.equal((await call(undefined, create("admin-created-reporter"), promotedToken)).status, 200);
  await coreDb.pool.query("UPDATE memberships SET roles='{}' WHERE subject_id=$1", [promoted.data.subjectId]);
  assert.equal((await call(undefined, undefined, promotedToken)).status, 403);
  assert.equal((await call("/me", undefined, promotedToken)).status, 200);
  // T2.6: Tài khoản không thuộc luồng quản lý trả 404 ACCOUNT_NOT_MANAGED (không biến thành 503).
  const unmanaged = await call(undefined, {
    requestId: randomUUID(),
    accountId: randomUUID(),
    revision: 1,
    username: "unknown-user",
    displayName: "Không tồn tại",
    email: "unknown-user@example.org",
    roles: ["reporter"],
    teamIds: [],
    enabled: true,
    reason: "Kiểm tra mã 404 cho tài khoản không thuộc luồng Core",
  });
  assert.equal(unmanaged.status, 404);
  assert.equal(unmanaged.data.error.code, "ACCOUNT_NOT_MANAGED");
  assert.equal((await call(undefined, { ...initial, displayName: "Different request" })).status, 409);
  assert.equal((await call(undefined, create("new-reporter"))).status, 409);
  assert.equal((await call(undefined, { ...create("invalid-role"), roles: ["realm-admin"] })).status, 400);
  assert.equal((await call(undefined, { ...create("missing-team"), roles: ["technician"] })).status, 400);
  const team = (await pool.query("SELECT id FROM teams LIMIT 1")).rows[0].id;
  const edit = { requestId: randomUUID(), accountId: account.id, revision: account.revision, username: initial.username, displayName: initial.displayName, email: initial.email, roles: ["technician"], teamIds: [team], enabled: true, reason: "Chuyển sang kỹ thuật viên" };
  const edited = await call(undefined, edit); assert.equal(edited.status, 200, JSON.stringify(edited.data)); assert.equal(edited.data.revision, 2);
  assert.deepEqual((await pool.query("SELECT team_id FROM team_members WHERE subject_id=$1", [account.subjectId])).rows.map(r => r.team_id), [team]);
  assert.equal((await call(undefined, { ...edit, requestId: randomUUID() })).status, 409);
  const lost = create("recover-created"); failAfterCreate = true;
  assert.equal((await call(undefined, lost)).status, 503); const beforeRetry = createCount;
  assert.equal((await call("/admin/accounts/retry", { requestId: lost.requestId })).status, 200); assert.equal(createCount, beforeRetry);
  const incomplete = create("recover-completion"); dropComplete = true;
  assert.equal((await call(undefined, incomplete)).status, 503);
  const incompleteMember = (await pool.query("SELECT * FROM memberships WHERE username=$1", [incomplete.username])).rows[0]; assert.equal(incompleteMember.enabled, false);
  assert.equal((await call("/me", undefined, await jwt(incompleteMember.subject_id))).status, 403);
  assert.equal((await call("/admin/accounts/retry", { requestId: incomplete.requestId })).status, 200);
  const newToken = await jwt(account.subjectId);
  assert.equal((await call("/me", undefined, newToken)).status, 200);
  const disabled = await call(undefined, { ...edit, requestId: randomUUID(), revision: 2, enabled: false, reason: "Thu hồi quyền đăng nhập kiểm thử" }); assert.equal(disabled.status, 200);
  assert.equal((await call("/me", undefined, newToken)).status, 403); assert.equal(users.get(account.subjectId).enabled, false);
  const appAdmin = await call(undefined, { ...create("schoolops-admin"), roles: ["admin"] });
  assert.equal(appAdmin.status, 200, JSON.stringify(appAdmin.data));
  assert.equal((await call("/me", undefined, await jwt(appAdmin.data.subjectId))).status, 200);
  const adminAtCore = await coreDb.pool.query("SELECT roles FROM memberships WHERE subject_id=$1", [appAdmin.data.subjectId]);
  assert.deepEqual(adminAtCore.rows[0].roles, []);
  assert.deepEqual(users.get(appAdmin.data.subjectId).roles, []);
  const listing = await call(); assert.equal(listing.status, 200); assert.equal(listing.data.connection.verified, true);
  assert.ok(!JSON.stringify(listing.data).includes(initial.password)); assert.ok(!JSON.stringify((await pool.query("SELECT input,result FROM account_provisioning")).rows).includes(initial.password));
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM campus_events WHERE entity_type='managed_account' AND entity_id=$1", [account.id])).rows[0].n, 3);
  const secondSecret = "other-client-" + "b".repeat(40);
  await provisionConnectorClient(coreDb.pool, { id: "other", credentialHash: credentialHash(secondSecret), scopes: ["identity.manage"] });
  const cross = await fetch(coreOrigin + "/api/identity-admin/accounts/prepare", { method: "POST", headers: { Authorization: "Bearer " + tokens.admin, "X-Core-Connector": secondSecret, "Content-Type": "application/json" }, body: JSON.stringify({ ...edit, requestId: randomUUID(), revision: 3, teamIds: undefined }) }); assert.equal(cross.status, 404);
  await coreDb.pool.query("UPDATE connector_clients SET scopes='{}' WHERE id='schoolops'");
  const count = createCount;
  const scopeDeniedCreate = await call(undefined, create("scope-denied"));
  assert.equal(scopeDeniedCreate.status, 503);
  assert.equal(scopeDeniedCreate.data.error.code, "CONNECTOR_SCOPE_DENIED");
  assert.equal(createCount, count);
  assert.equal((await pool.query("SELECT 1 FROM account_provisioning WHERE state='pending'")).rowCount, 0);
  // T2.4: Thu hồi scope connector cũng không được khóa oan tài khoản đang hoạt động khi thử sửa.
  const scopeDeniedEdit = await call(undefined, {
    requestId: randomUUID(),
    accountId: appAdmin.data.id,
    revision: appAdmin.data.revision,
    username: appAdmin.data.username,
    displayName: appAdmin.data.displayName,
    email: appAdmin.data.email,
    roles: ["reporter"],
    teamIds: [],
    enabled: true,
    reason: "Thử sửa khi connector bị thu hồi scope",
  });
  assert.equal(scopeDeniedEdit.status, 503);
  assert.equal(scopeDeniedEdit.data.error.code, "CONNECTOR_SCOPE_DENIED");
  assert.equal((await pool.query("SELECT enabled FROM memberships WHERE subject_id=$1", [appAdmin.data.subjectId])).rows[0].enabled, true);
  assert.equal((await pool.query("SELECT 1 FROM account_provisioning WHERE state='pending'")).rowCount, 0);
  // T2.5: Connector bị thu hồi (401 INVALID_CONNECTOR từ Core) ánh xạ thành 503 INVALID_CONNECTOR.
  await coreDb.pool.query("UPDATE connector_clients SET enabled=false WHERE id='schoolops'");
  const invalidConnector = await call();
  assert.equal(invalidConnector.status, 503);
  assert.equal(invalidConnector.data.error.code, "INVALID_CONNECTOR");
  await assert.rejects(changeConnectorClientScopes(coreDb.pool, { ...connector, scopes: ["identity.manage"] }, "grant"), /thu hồi/);
  t.diagnostic("PASS: JWT issuer verification; dual admin + connector scope; direct Core identity binding; roles/teams; no plaintext persistence; retries after creation and completion; cross-client isolation; existing-token revocation.");
});
