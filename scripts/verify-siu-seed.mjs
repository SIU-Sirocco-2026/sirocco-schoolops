// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile, realpath } from "node:fs/promises";
import { resolve, join } from "node:path";
import { run, docker, sourceRevision, root } from "./ops-lib.mjs";
import { parseLocalEnv, localUrls } from "./local-config.mjs";
import { verifySeedSnapshots } from "./siu-seed-repeat.mjs";

const [checkout, destination, flag, ...extra] = process.argv.slice(2);
assert.ok(
  checkout && destination && flag === "--isolated-demo" && !extra.length,
  "Usage: node scripts/verify-siu-seed.mjs <checkout> <private-output> --isolated-demo",
);
const directory = await realpath(resolve(checkout));
const output = resolve(destination);
const env = parseLocalEnv(await readFile(join(directory, ".env"), "utf8"));
const project = env.COMPOSE_PROJECT_NAME;
assert.match(project || "", /^[a-z][a-z0-9-]{2,50}$/);
assert.ok(
  !["schoolops-siu", "sirocco-siu"].includes(project),
  "Use a separate technical demo, not the shared SIU deployment",
);
const id = docker([
  "ps",
  "-q",
  "--filter",
  `label=com.docker.compose.project=${project}`,
  "--filter",
  "label=com.docker.compose.service=api",
]).trim();
assert.match(id, /^[a-f0-9]{12,64}$/);
const container = JSON.parse(docker(["inspect", id]))[0];
const owner = await realpath(
  container.Config.Labels["com.docker.compose.project.working_dir"],
);
assert.equal(
  process.platform === "win32" ? owner.toLowerCase() : owner,
  process.platform === "win32" ? directory.toLowerCase() : directory,
);
const profile = await fetch(localUrls(env).webOrigin + "/api/institution", {
  signal: AbortSignal.timeout(10000),
});
assert.equal(profile.status, 200);
assert.equal(
  (await profile.json()).branding.code,
  "siu",
  "Seed SIU once before this repeat-only check",
);
const fixture = JSON.parse(
  await readFile(
    new URL("../data/institutions/siu.json", import.meta.url),
    "utf8",
  ),
);
function snapshot() {
  return JSON.parse(
    docker(["exec", "-i", id, "node", "--input-type=module"], {
      input: `
import pg from './apps/api/node_modules/pg/lib/index.js';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
try {
  await pool.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const batch=await pool.query('SELECT 1 FROM reference_batches WHERE id=$1',[${JSON.stringify(fixture.batchId)}]);
  if(!batch.rowCount)throw Error('SIU batch must already exist');
  const tables=(await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND (tablename IN ('institution_profile','rooms','assets','room_details','asset_details','asset_categories','reference_batches','cases','case_events','workflow_commands','evidence','teams','team_members','case_notifications','notification_deliveries','notification_operator_grants','notification_redrive_events') OR tablename LIKE 'campus_%') ORDER BY tablename")).rows;
  const result={};
  for(const {tablename} of tables){
    const table='"'+tablename.replaceAll('"','""')+'"';
    result[tablename]=(await pool.query("SELECT count(*)::int AS count, md5(coalesce(string_agg(row_to_json(t)::text, chr(10) ORDER BY row_to_json(t)::text),'')) AS hash FROM public."+table+' t')).rows[0];
  }
  await pool.query('COMMIT');console.log(JSON.stringify(result));
}finally{await pool.end();}
`,
    }),
  );
}
await mkdir(output, { recursive: true });
const before = snapshot();
verifySeedSnapshots(before, before);
for (let attempt = 1; attempt <= 2; attempt++) {
  const attemptOutput = join(output, `repeat-${attempt}`);
  run(process.execPath, [
    join(root, "scripts/configure-siu.mjs"),
    directory,
    attemptOutput,
    "--isolated-demo",
  ]);
  const manifest = JSON.parse(
    await readFile(join(attemptOutput, "siu-configuration.json"), "utf8"),
  );
  assert.equal(manifest.alreadyApplied, true);
  verifySeedSnapshots(before, snapshot());
}
await writeFile(
  join(output, "verification.json"),
  JSON.stringify(
    {
      checkedAt: new Date().toISOString(),
      sourceSha: sourceRevision(),
      sourceDirty: Boolean(run("git", ["status", "--porcelain"]).trim()),
      runtimeRevision:
        container.Config.Labels["org.opencontainers.image.revision"] ||
        "unknown",
      project,
      passed: true,
      repetitions: 2,
      tables: before,
    },
    null,
    2,
  ),
);
console.log(
  "PASS SIU seed repeated twice without catalog or operational data changes",
);
