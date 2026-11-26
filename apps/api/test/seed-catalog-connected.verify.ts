// SPDX-License-Identifier: Apache-2.0
// Explicit technical-demo verifier; uses a new SchoolOps database and existing test Core only.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { migrate, pool } from "../src/db.js";
import { createSchoolOpsApp } from "../src/schoolops.js";
import { remoteKey } from "../src/auth.js";
import { CoreConnection, RemoteWorkflow } from "../src/remote-core.js";
import {
  bootstrapPacks,
  installPack,
  activatePack,
  readPack,
} from "../src/packs.js";
import {
  notificationConfig,
  runNotificationBatch,
} from "../src/notifications.js";
import { seedCampusReference } from "../src/campus-reference.js";

assert.equal(
  process.env.NOTIFICATION_RECOVERY_SCOPE,
  "isolated-business-check",
);
const database = new URL(process.env.DATABASE_URL!);
assert.equal(database.hostname, "127.0.0.1");
assert.equal(
  database.pathname,
  "/schoolops_business_tests_notifications_seedcheck",
);
function env(source: string) {
  return Object.fromEntries(
    source
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index), line.slice(index + 1)];
      }),
  );
}
const checkout = resolve(process.env.NOTIFICATION_CONNECTED_CHECKOUT!);
const appEnv = env(await readFile(resolve(checkout, ".env"), "utf8"));
const connectorEnv = env(
  await readFile(resolve(checkout, ".local/core-connector.env"), "utf8"),
);
const coreEnv = env(await readFile(resolve(checkout, "../core/.env"), "utf8"));
assert.equal(appEnv.COMPOSE_PROJECT_NAME, "schoolops-continuity-connected");
assert.equal(coreEnv.COMPOSE_PROJECT_NAME, "sirocco-continuity-core");
assert.match(coreEnv.SIROCCO_WEB_PORT, /^\d+$/);
assert.match(coreEnv.SIROCCO_AUTH_PORT, /^\d+$/);
const auth = `http://localhost:${coreEnv.SIROCCO_AUTH_PORT}/realms/sirocco`;
assert.ok(
  connectorEnv.CORE_CONNECTOR_TOKEN?.length >= 32,
  "Missing technical-demo connector credential",
);
const core = new CoreConnection(
  `http://127.0.0.1:${coreEnv.SIROCCO_WEB_PORT}/api/core/connector`,
  connectorEnv.CORE_CONNECTOR_TOKEN,
  { contractVersion: "2.0" },
);
const workflow = new RemoteWorkflow(core);
const fixture = JSON.parse(
  await readFile(
    new URL(
      "../../../data/institutions/siu-rooms.import.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const checks: string[] = [];
await migrate();
await workflow.ready();
const definition = await workflow.deploy(
  fileURLToPath(
    new URL("../../../packs/g01/v1/workflow.bpmn20.xml", import.meta.url),
  ),
  "sirocco-g01-v1-0-0",
);
await bootstrapPacks(pool, workflow, definition);
const tokens = new Map<string, string>();
for (const username of [
  "reporter",
  "coordinator",
  "technician",
  "approver",
  "admin",
]) {
  const response = await fetch(auth + "/protocol/openid-connect/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "password",
      client_id: "schoolops-smoke",
      username,
      password: appEnv.DEMO_PASSWORD,
    }),
  });
  assert.equal(
    response.status,
    200,
    "Technical-demo login failed for " + username,
  );
  tokens.set(username, (await response.json()).access_token);
}
const app = createSchoolOpsApp({
  pool,
  workflow,
  issuer: auth,
  audience: "schoolops-api",
  key: remoteKey(auth + "/protocol/openid-connect/certs"),
  technicianId: "33333333-3333-4333-8333-333333333333",
  definitionId: () => definition,
  g01DefinitionId: () => definition,
  readiness: async () => ({}),
  enabledPacks: ["g01"],
});
const externalBase = process.env.NOTIFICATION_TEST_API_URL;
if (externalBase) assert.equal(externalBase, "http://127.0.0.1:19428/api");
const apiContainer = process.env.NOTIFICATION_TEST_API_CONTAINER;
if (apiContainer) assert.equal(apiContainer, "schoolops-seedcheck-api");
const server = externalBase ? undefined : app.listen(0, "127.0.0.1");
if (server) await once(server, "listening");
const base =
  externalBase ||
  `http://127.0.0.1:${(server!.address() as AddressInfo).port}/api`;
async function dispatch() {
  if (!apiContainer) return runNotificationBatch(pool, notificationConfig({}));
  execFileSync(
    "docker",
    ["exec", "-i", apiContainer, "node", "--input-type=module"],
    {
      input:
        "import {pool} from './apps/api/dist/db.js'; import {runNotificationBatch,notificationConfig} from './apps/api/dist/notifications.js'; try { await runNotificationBatch(pool,notificationConfig()); } finally { await pool.end(); }",
      encoding: "utf8",
      windowsHide: true,
    },
  );
}
async function call(
  user: string,
  path: string,
  body?: unknown,
  expected = 200,
  key?: string,
) {
  const response = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: "Bearer " + tokens.get(user),
      "Content-Type": "application/json",
      Connection: "close",
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = await response.json();
  assert.equal(
    response.status,
    expected,
    `${user} ${path}: ${JSON.stringify(result)}`,
  );
  return result;
}
async function importRooms() {
  const preview = await call("admin", "/g01/catalog/import", fixture);
  await call("admin", "/g01/catalog/import", {
    ...fixture,
    previewToken: preview.previewToken,
  });
}
async function snapshot() {
  const result: Record<string, unknown> = {};
  for (const table of [
    "cases",
    "case_events",
    "workflow_commands",
    "evidence",
    "notification_deliveries",
    "case_notifications",
    "notification_operator_grants",
    "notification_redrive_events",
  ])
    result[table] = (
      await pool.query(
        `SELECT count(*)::int AS count,md5(coalesce(string_agg(row_to_json(t)::text,chr(10) ORDER BY row_to_json(t)::text),'')) AS hash FROM ${table} t`,
      )
    ).rows[0];
  return result;
}
try {
  await call("reporter", "/g01/catalog/import", fixture, 403);
  await call(
    "admin",
    "/g01/catalog/import",
    { rows: [{ roomId: "invalid room" }] },
    400,
  );
  await importRooms();
  const catalog = await call("reporter", "/g01/catalog");
  for (const room of fixture.rows)
    assert.ok(
      catalog.rooms.some(
        (actual: any) =>
          actual.id === room.roomId && actual.name === room.roomName,
      ),
    );
  assert.equal(
    (
      await pool.query("SELECT * FROM assets WHERE room_id=ANY($1::text[])", [
        fixture.rows.map((row: any) => row.roomId),
      ])
    ).rowCount,
    0,
  );
  checks.push(
    "71 supplied room codes and names imported through preview/commit; no invented assets; invalid imports return 400",
  );
  await pool.query("UPDATE institution_profile SET data_mode='live' WHERE id");
  await assert.rejects(seedCampusReference(pool), /live institution/);
  checks.push("live mode refuses reference demo seeding");
  for (const version of ["1.0.0", "4.0.0"]) {
    if (version === "4.0.0") {
      await installPack(
        pool,
        workflow,
        await readPack(
          fileURLToPath(new URL("../../../packs/g01/v4", import.meta.url)),
        ),
        null,
      );
    }
    await activatePack(pool, workflow, "g01", version, null);
    for (const team of [false, true]) {
      let row = (
        await call(
          "reporter",
          "/g01/cases",
          {
            title: "Kiểm chứng phòng theo danh sách SIU",
            roomId: team ? "FLEB02" : "LEW101",
            description:
              "Hồ sơ kiểm thử kỹ thuật riêng; phòng chưa có danh mục thiết bị.",
          },
          201,
          randomUUID(),
        )
      ).item;
      async function act(action: string, fields: Record<string, unknown> = {}) {
        row = (
          await call("coordinator", `/g01/cases/${row.id}/actions`, {
            action,
            revision: row.revision,
            ...fields,
          })
        ).item;
      }
      row = (await call("coordinator", `/g01/cases/${row.id}`)).item;
      if (row.actions.includes("claim_intake")) await act("claim_intake");
      await act("accept");
      await act("assign", {
        ...(team
          ? { teamId: "facilities" }
          : { technicianId: "33333333-3333-4333-8333-333333333333" }),
        approverId: "44444444-4444-4444-8444-444444444444",
        dueAt: new Date(Date.now() + 86400000).toISOString(),
        ...(version === "4.0.0" ? { repairMode: "internal" } : {}),
      });
      assert.equal(row.status, "assigned");
      assert.equal(
        (
          await pool.query(
            "SELECT status FROM notification_deliveries WHERE aggregate_id=$1",
            [row.id],
          )
        ).rows[0].status,
        "pending",
      );
      await dispatch();
      await dispatch();
      const inbox = (await call("technician", "/g01/notifications")).items.find(
        (item: any) => item.caseId === row.id,
      );
      assert.ok(inbox);
      await call("technician", `/g01/notifications/${inbox.id}/read`, {});
      await call("admin", `/g01/notifications/${inbox.id}`, undefined, 404);
      assert.equal(
        (
          await pool.query(
            "SELECT * FROM case_notifications WHERE case_id=$1",
            [row.id],
          )
        ).rowCount,
        1,
      );
      checks.push(
        `pack ${version} ${team ? "team" : "individual"}: real SSO → supplied room without asset → real Core/Flowable assignment → worker → authorized inbox/read, no duplicates`,
      );
    }
  }
  const before = await snapshot();
  const roomCount = (
    await pool.query("SELECT count(*)::int AS count FROM rooms")
  ).rows[0].count;
  await importRooms();
  await importRooms();
  await migrate();
  assert.deepEqual(await snapshot(), before);
  assert.equal(
    (await pool.query("SELECT count(*)::int AS count FROM rooms")).rows[0]
      .count,
    roomCount,
  );
  assert.equal(
    (await pool.query("SELECT data_mode FROM institution_profile WHERE id"))
      .rows[0].data_mode,
    "live",
  );
  checks.push(
    "repeated real-catalog import and repeat migration preserve case/event/command/evidence/delivery/inbox fingerprints and live mode",
  );
  const report = {
    checkedAt: new Date().toISOString(),
    passed: true,
    rooms: fixture.rows.length,
    apiRuntime: apiContainer
      ? execFileSync("docker", ["exec", apiContainer, "node", "--version"], {
          encoding: "utf8",
          windowsHide: true,
        }).trim()
      : process.version,
    apiImageId: apiContainer
      ? JSON.parse(
          execFileSync("docker", ["inspect", apiContainer], {
            encoding: "utf8",
            windowsHide: true,
          }),
        )[0].Image
      : null,
    checks,
    operationalSnapshots: before,
    limits: [
      "Room data is user-supplied, not independently verified",
      "Personnel and incident content are synthetic; no production data or deployment was modified",
      "Does not verify submit/evidence/acceptance for the new source",
    ],
  };
  const destination = new URL(
    "../../../test-results/notifications/",
    import.meta.url,
  );
  await mkdir(destination, { recursive: true });
  await writeFile(
    new URL("seed-connected.json", destination),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  await pool.end();
}
