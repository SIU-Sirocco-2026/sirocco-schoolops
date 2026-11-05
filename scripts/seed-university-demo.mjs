// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { resolve, join } from "node:path";
import { client, root } from "./test-client.mjs";
import { local, parseLocalEnv } from "./local-config.mjs";
import { compose, run } from "./ops-lib.mjs";

assert.equal(
  process.argv[2],
  "--isolated-demo",
  "Seed only a dedicated local demo deployment.",
);
const coreDirectory = resolve(
  process.argv[3] || join(root, ".local/core-checkout"),
);
const appEnv = parseLocalEnv(await readFile(join(root, ".env"), "utf8"));
const coreEnv = parseLocalEnv(
  await readFile(join(coreDirectory, ".env"), "utf8"),
);
assert.match(
  appEnv.COMPOSE_PROJECT_NAME,
  /^schoolops-.*(?:check|trial|demo)(?:-[a-z0-9]+)?$/,
);
assert.match(
  coreEnv.COMPOSE_PROJECT_NAME,
  /^sirocco-core-.*(?:check|trial|demo)(?:-[a-z0-9]+)?$/,
);
assert.equal(appEnv.SIROCCO_AUTH_PORT, coreEnv.SIROCCO_AUTH_PORT);
assert.equal(appEnv.SIROCCO_WEB_PORT, coreEnv.SIROCCO_APP_WEB_PORT);
assert.equal(appEnv.DEMO_PASSWORD, coreEnv.DEMO_PASSWORD);

const cfg = await fetch(local.webOrigin + "/api/config").then((r) => r.json());
const pin = JSON.parse(
  await readFile(join(root, "infra/core-dependency.json"), "utf8"),
);
const coreConfig = await fetch(
  "http://localhost:" + coreEnv.SIROCCO_WEB_PORT + "/api/config",
).then((r) => r.json());
assert.equal(coreConfig.sourceRevision, pin.source);
assert.match(cfg.sourceRevision, /^[a-f0-9]{40}$/);
const inGit = await access(join(root, ".git")).then(
  () => true,
  () => false,
);
const source = inGit
  ? run("git", ["rev-parse", "HEAD"]).trim()
  : (await readFile(join(root, "SOURCE-REVISION"), "utf8")).trim();
assert.equal(cfg.sourceRevision, source);

const tokenResponse = await fetch(
  local.authOrigin + "/realms/master/protocol/openid-connect/token",
  {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "admin-cli",
      username: "admin",
      password: coreEnv.KEYCLOAK_ADMIN_PASSWORD,
    }),
  },
);
assert.equal(
  tokenResponse.status,
  200,
  "Could not authenticate to the isolated identity service.",
);
const token = (await tokenResponse.json()).access_token;
async function identity(path, body) {
  const response = await fetch(
    local.authOrigin + "/admin/realms/sirocco/" + path,
    {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );
  if (!response.ok)
    throw Error("Isolated identity returned HTTP " + response.status);
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}
const extras = [
  {
    username: "technician_backup",
    name: "Kỹ thuật viên ca sau",
    role: "technician",
  },
  {
    username: "approver_backup",
    name: "Nghiệm thu dự phòng",
    role: "approver",
  },
  {
    username: "coordinator_backup",
    name: "Điều phối ca sau",
    role: "coordinator",
  },
  {
    username: "environment_backup",
    name: "Cán bộ môi trường dự phòng",
    role: "environment_officer",
  },
];
const records = [];
for (const user of extras) {
  const lookup =
    "users?exact=true&username=" + encodeURIComponent(user.username);
  let existing = await identity(lookup);
  if (!existing.length) {
    await identity("users", {
      username: user.username,
      firstName: user.name,
      lastName: "Demo",
      email: user.username + "@example.invalid",
      enabled: true,
      emailVerified: true,
      credentials: [
        { type: "password", value: appEnv.DEMO_PASSWORD, temporary: false },
      ],
    });
    existing = await identity(lookup);
  }
  assert.equal(existing.length, 1);
  const id = existing[0].id;
  assert.match(id, /^[0-9a-f-]{36}$/i);
  records.push({ ...user, id });
}

// The application authorizes membership from its own database after validating OIDC.
const body = `import { pool } from "./apps/api/dist/db.js";
const users = ${JSON.stringify(records)};
for(const user of users) {
  const existing = (await pool.query("SELECT subject_id FROM memberships WHERE username=$1",[user.username])).rows[0];
  if(existing && existing.subject_id!==user.id) throw new Error("Demo username already belongs to another identity");
  await pool.query("INSERT INTO memberships(subject_id,username,display_name,roles) VALUES($1,$2,$3,ARRAY[$4]::text[]) ON CONFLICT(subject_id) DO NOTHING",[user.id,user.username,user.name,user.role]);
}
await pool.end();`;
compose(["exec", "-T", "api", "node", "--input-type=module"], {
  project: appEnv.COMPOSE_PROJECT_NAME,
  input: body,
});
const c = await client();
for (const [id, version] of [
  ["g01", "3.0.0"],
  ["g03", "2.0.0"],
]) {
  const packDir = join(root, "packs", id, "v" + version.split(".")[0]);
  for (const args of [
    ["install", packDir],
    ["activate", id, version],
  ]) {
    run(process.execPath, ["scripts/packs.mjs", ...args]);
  }
}
const config = await c.call("admin", "/g01/routing");
const facilities = config.teams.find((team) => team.id === "facilities");
assert.ok(facilities);
const members = [
  ...new Set([
    ...facilities.members,
    ...records
      .filter((user) => ["technician", "coordinator"].includes(user.role))
      .map((user) => user.id),
  ]),
];
if (members.length !== facilities.members.length)
  await c.call("admin", "/g01/routing/teams", {
    id: facilities.id,
    name: facilities.name,
    members,
    revision: facilities.revision,
  });

const dataset = JSON.parse(
  await readFile(join(root, "packs/demo/university-scenarios.json"), "utf8"),
);
const cases = [];
for (const { scenario, idempotencyKey, sources, ...payload } of dataset.cases) {
  const res = await c.call("reporter", "/g01/cases", payload, [200, 201, 202], {
    "Idempotency-Key": idempotencyKey,
  });
  cases.push({ scenario, id: res.item.id, code: res.item.code });
}
console.log(
  JSON.stringify(
    {
      source: cfg.sourceRevision,
      cases,
      extraAccounts: extras.map((user) => user.username),
    },
    null,
    2,
  ),
);
