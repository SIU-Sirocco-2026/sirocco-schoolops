// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { client, recorder, sleep } from "./test-client.mjs";
import { compose, ensureDocker, root } from "./ops-lib.mjs";
import { local } from "./local-config.mjs";
import { waitReady } from "./backup-pair.mjs";
import { verifyRetirementArchive } from "./verify-retirement-archive.mjs";
assert.ok(
  process.argv.includes("--isolated-demo"),
  "Use an isolated deployment with no concurrent tests",
);
const option = (k) => {
  const n = process.argv.indexOf(k);
  return n < 0 ? undefined : process.argv[n + 1];
};
const archivePath = option("--archive"),
  trustedHash = option("--archive-sha256");
assert.ok(
  archivePath && /^[a-f0-9]{64}$/.test(trustedHash || ""),
  "Provide --archive FILE --archive-sha256 TRUSTED_HASH",
);
const legacy = process.argv.includes("--legacy");
const name = legacy
  ? "g02-retirement-upgrade-integration"
  : "g02-retirement-integration";
ensureDocker();
const c = await client();
const { check } = await recorder(name);
const sql = (text) =>
  compose([
    "exec",
    "-T",
    "postgres",
    "psql",
    "-U",
    "postgres",
    "-d",
    "schoolops",
    "-v",
    "ON_ERROR_STOP=1",
    "-tAc",
    text,
  ]).trim();
const state = () =>
  JSON.parse(
    sql(
      "SELECT json_build_object('retired',(SELECT count(*) FROM retired_modules WHERE pack_id='g02'),'active',(SELECT count(*) FROM active_packs WHERE pack_id='g02'),'enabledSources',(SELECT count(*) FROM environment_sources WHERE enabled),'roles',(SELECT count(*) FROM memberships WHERE roles&&ARRAY['environment_officer','environment_ingestor']),'cases',(SELECT count(*) FROM cases WHERE pack_id='g02'),'events',(SELECT count(*) FROM pack_events WHERE pack_id='g02' AND action='retired'))",
    ),
  );
await check(
  "operational config and database retirement agree for this installation",
  async () => {
    assert.deepEqual(
      (await c.call("reporter", "/schoolops/config")).enabledPacks,
      ["g01", "g03"],
    );
    const s = state();
    assert.equal(s.retired, 1);
    assert.equal(s.active, 0);
    assert.equal(s.enabledSources, 0);
    assert.equal(s.roles, 0);
    assert.equal(s.events, 1);
    if (legacy) assert.ok(s.cases > 0);
    else assert.equal(s.cases, 0);
  },
);
await check(
  "all former G02 reads, mutations, exports and files fail with PACK_RETIRED",
  async () => {
    const before = sql("SELECT count(*) FROM cases");
    for (const [path, body] of [
      ["/g02/sources", undefined],
      ["/g02/sources/demo-pm25/observations", {}],
      ["/g02/routing", undefined],
      ["/g02/sources/demo-pm25/routing", {}],
      ["/g02/episodes", undefined],
      ["/g02/episodes/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/lineage", undefined],
      ["/g02/cases", {}],
      ["/g02/cases/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/actions", {}],
      ["/g02/cases/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/export", undefined],
      ["/g02/cases/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/evidence", undefined],
      ["/g02/reports", undefined],
      ["/g02/catalog", undefined],
    ]) {
      const r = await c.call("reporter", path, body, 410);
      assert.equal(r.error.code, "PACK_RETIRED");
    }
    assert.equal(sql("SELECT count(*) FROM cases"), before);
  },
);
await check(
  "admin cannot validate install or activate the historical G02 fixture",
  async () => {
    const folder = join(root, "apps/api/test/fixtures/retired-g02");
    const files = await Promise.all(
      [
        "manifest.json",
        "schema.json",
        "workflow.bpmn20.xml",
        "evidence-policy.json",
        "seed.json",
        "labels.json",
      ].map((f) => readFile(join(folder, f), "utf8")),
    );
    const bundle = {
      manifest: JSON.parse(files[0]),
      schema: JSON.parse(files[1]),
      workflow: files[2],
      evidence: JSON.parse(files[3]),
      seed: JSON.parse(files[4]),
      labels: JSON.parse(files[5]),
    };
    for (const path of [
      "/packs/validate",
      "/packs/install",
      "/packs/g02/1.0.0/activate",
    ])
      assert.equal(
        (
          await c.call(
            "admin",
            path,
            path.endsWith("/activate") ? {} : bundle,
            410,
          )
        ).error.code,
        "PACK_RETIRED",
      );
    const list = await c.call("admin", "/packs");
    assert.ok(list.items.every((x) => x.packId !== "g02"));
  },
);
await check(
  "runtime has no monitoring pack or ingestion/routing code and no raw archive job progresses",
  async () => {
    const layout = JSON.parse(
      compose([
        "exec",
        "-T",
        "api",
        "node",
        "-e",
        "const f=require('fs');console.log(JSON.stringify(['/app/packs/g02','/app/apps/api/dist/environment.js','/app/apps/api/dist/environment-routing.js','/app/apps/api/dist/environment-archive.js'].map(p=>f.existsSync(p))))",
      ]),
    );
    assert.deepEqual(layout, [false, false, false, false]);
    const before = sql(
      "SELECT md5(coalesce(string_agg(to_jsonb(o)::text,E'\n' ORDER BY id),'')) FROM environment_observations o",
    );
    await sleep(6500);
    assert.equal(
      sql(
        "SELECT md5(coalesce(string_agg(to_jsonb(o)::text,E'\n' ORDER BY id),'')) FROM environment_observations o",
      ),
      before,
    );
  },
);
await check(
  "API and worker restart preserves retirement without bootstrap or duplicate audit",
  async () => {
    const before = state();
    compose(["restart", "api", "worker"]);
    await waitReady(local.webOrigin);
    assert.deepEqual(state(), before);
    assert.deepEqual(
      (await c.call("reporter", "/schoolops/config")).enabledPacks,
      ["g01", "g03"],
    );
    assert.equal(
      (await c.call("reporter", "/g02/sources", undefined, 410)).error.code,
      "PACK_RETIRED",
    );
  },
);
await check(
  "G01 and G03 still start workflows after retirement and restart",
  async () => {
    for (const [prefix, user] of [
      ["g01", "reporter"],
      ["g03", "safety_reporter"],
    ]) {
      const response = await c.call(
        user,
        "/" + prefix + "/cases",
        {
          title: "Synthetic retirement regression",
          description:
            "Synthetic isolated regression after removing monitoring.",
          roomId: "A101",
          assetId: null,
          ...(prefix === "g03" ? await c.safetyIntake() : {}),
        },
        [201, 202],
        { "Idempotency-Key": randomUUID() },
      );
      const row = await c.ready(response.item.id, user, prefix);
      assert.equal(row.syncStatus, "ready");
      assert.ok(row.processId);
    }
  },
);
let archive;
await check(
  "offline archive verifies independently and matches retained legacy identities when upgrading",
  async () => {
    const bytes = await readFile(archivePath);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), trustedHash);
    const bundle = JSON.parse(bytes);
    archive = verifyRetirementArchive(bundle);
    if (legacy) {
      const ids = JSON.parse(
        sql(
          "SELECT coalesce(json_agg(id ORDER BY id),'[]') FROM cases WHERE pack_id='g02'",
        ),
      );
      assert.deepEqual(
        ids,
        bundle.payload.records.cases.map((c) => c.id).sort(),
      );
    }
  },
);
const file = join(root, "test-results", name + ".json");
const report = JSON.parse(await readFile(file, "utf8"));
report.retirement = {
  mode: legacy ? "upgrade" : "fresh",
  archiveSha256: trustedHash,
  archiveVerified: true,
  archivedCases: archive.cases,
  runtime: state(),
};
await writeFile(file, JSON.stringify(report, null, 2));
console.log("G02 retirement runtime suite passed");
