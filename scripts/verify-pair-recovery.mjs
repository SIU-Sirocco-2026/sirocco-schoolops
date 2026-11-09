// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { existsSync } from "node:fs";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import {
  backupPair,
  restorePair,
  startPair,
  waitReady,
} from "./backup-pair.mjs";
import {
  compose,
  root,
  privateDirectory,
  runningServices,
  ensureDocker,
  sourceRevision,
} from "./ops-lib.mjs";
import { verifyRetirementArchive } from "./verify-retirement-archive.mjs";
import { local, readLocalEnv } from "./local-config.mjs";
import { client, recorder, png, base } from "./test-client.mjs";

const env = readLocalEnv(),
  core = env.SIROCCO_CORE_PROJECT,
  app = env.COMPOSE_PROJECT_NAME;
assert.match(core || "", /^[a-z][a-z0-9-]{2,50}$/);
assert.match(app || "", /^[a-z][a-z0-9-]{2,50}$/);
assert.notEqual(core, app);
const coreOrigin = env.SIROCCO_CORE_ORIGIN || "http://localhost:18089";
assert.match(coreOrigin, /^http:\/\/localhost:[0-9]+$/);
assert.ok(
  env.SIROCCO_CORE_DIRECTORY,
  "Set SIROCCO_CORE_DIRECTORY to the Core checkout",
);
const coreDirectory = resolve(env.SIROCCO_CORE_DIRECTORY);
const coreOptions = { project: core, cwd: coreDirectory };
const option = (name) => {
  const n = process.argv.indexOf(name);
  return n < 0 ? undefined : process.argv[n + 1];
};
const archiveFile = option("--archive"),
  archiveHash = option("--archive-sha256");
assert.ok(
  archiveFile && /^[a-f0-9]{64}$/.test(archiveHash || ""),
  "Provide --archive FILE --archive-sha256 TRUSTED_HASH for offline G02 retention verification",
);
const archiveBytes = await readFile(archiveFile);
assert.equal(
  createHash("sha256").update(archiveBytes).digest("hex"),
  archiveHash,
);
const archiveBundle = JSON.parse(archiveBytes);
verifyRetirementArchive(archiveBundle);
ensureDocker();
privateDirectory(join(root, ".local"));
const stamp = randomUUID().replaceAll("-", "").slice(0, 12);
const snapshot = join(root, `.local/backups/pair-${stamp}.sirocco`);
const target = join(root, `.local/recovered-${stamp}`);
const restoreCore = `core-recovery-${stamp}`,
  restoreApp = `schoolops-recovery-${stamp}`;
// Keep the random rehearsal key outside the archive, in a private local file.
// An operator can inspect the preserved recovery targets after a failed run.
const password = randomBytes(32).toString("hex");
await writeFile(join(root, `.local/pair-recovery-${stamp}.key`), password, {
  mode: 0o600,
  flag: "wx",
});
const c = await client(),
  { check } = await recorder("pair-recovery-integration");
const sourceServices = {
  core: runningServices(coreOptions),
  app: runningServices({ project: app }),
};
const urls = { core: coreOrigin, app: local.webOrigin };
let row, file, safety, snapshotManifest, restored;
await check(
  "a stopped Core engine leaves an idempotent SchoolOps command pending and resumes it once after recovery",
  async () => {
    await c.login("reporter");
    const key = randomUUID();
    const payload = {
      title: `Diễn tập Core tạm ngừng ${stamp}`,
      roomId: "A101",
      assetId: null,
      description:
        "Dữ liệu giả lập dùng để kiểm phục hồi engine và outbox, không phải phản hồi người dùng thật.",
    };
    try {
      compose(["stop", "-t", "30", "flowable"], coreOptions);
      const first = await c.call(
        "reporter",
        "/g01/cases",
        payload,
        [201, 202],
        { "Idempotency-Key": key },
      );
      row = first.item;
      assert.ok(["pending", "needs_reconciliation"].includes(row.syncStatus));
      const queued = await c.call("reporter", `/g01/cases/${row.id}`);
      assert.equal(queued.synchronization.length, 1);
      assert.equal(queued.synchronization[0].state, "pending");
      assert.equal(queued.synchronization[0].action, "created");
      const again = await c.call(
        "reporter",
        "/g01/cases",
        payload,
        [200, 202],
        { "Idempotency-Key": key },
      );
      assert.equal(again.item.id, row.id);
    } finally {
      compose(["start", "flowable"], coreOptions);
    }
    await waitReady(coreOrigin);
    row = await c.ready(row.id);
    const replay = await c.call("reporter", "/g01/cases", payload, 200, {
      "Idempotency-Key": key,
    });
    assert.equal(replay.item.id, row.id);
    assert.equal(replay.item.processId, row.processId);
    assert.ok(row.processId && row.taskId);
    const settled = await c.call("reporter", `/g01/cases/${row.id}`);
    assert.equal(settled.synchronization.length, 0);
    assert.equal(
      settled.timeline.filter((event) => event.action === "workflow_started")
        .length,
      1,
    );
  },
);
await check(
  "prepare in-flight G01 evidence and a restricted G03 case for an encrypted, quiesced pair snapshot",
  async () => {
    row = await c.repair(row);
    file = await c.upload(row, "technician", png, `phuc-hoi-${stamp}.png`);
    safety = (
      await c.call(
        "safety_reporter",
        "/g03/cases",
        {
          title: `Hồ sơ hạn chế phục hồi ${stamp}`,
          roomId: "A101",
          assetId: null,
          ...await c.safetyIntake(),
          description:
            "Tình huống giả lập trung tính kiểm ACL sau phục hồi; không có thông tin cá nhân thật.",
        },
        [201, 202],
        { "Idempotency-Key": randomUUID() },
      )
    ).item;
    safety = await c.ready(safety.id, "safety_reporter", "g03");
    await c.call("reporter", `/g03/cases/${safety.id}`, undefined, 404);
    snapshotManifest = await backupPair(snapshot, core, app, password, {
      coreDirectory,
    });
    assert.equal(snapshotManifest.sourceDirty, false);
    assert.ok(snapshotManifest.databases.core.flowable);
    assert.ok(snapshotManifest.databases.app.schoolops.cases.rows > 0);
    assert.ok(snapshotManifest.files.length > 0);
  },
);

let sourcePaused = false;
try {
  await check(
    "restore into fresh projects from the encrypted archive and its bundled source with exact database and object fingerprints",
    async () => {
      sourcePaused = true;
      compose(["stop", "-t", "30", ...sourceServices.app], { project: app });
      compose(["stop", "-t", "30", ...sourceServices.core], coreOptions);
      restored = await restorePair(
        snapshot,
        target,
        restoreCore,
        restoreApp,
        password,
        { networkConfig: option("--network-config") },
      );
      assert.equal(restored.report.source, snapshotManifest.source);
      assert.equal(restored.report.coreSource, snapshotManifest.coreSource);
      assert.equal(restored.report.databaseFingerprintsMatch, true);
      assert.equal(restored.report.fileChecksumsMatch, true);
      assert.equal(restored.report.applicationReady, true);
    },
  );
  await check(
    "restored identity, task/version references, clean file bytes and restricted ACL remain valid; the in-flight G01 completes",
    async () => {
      // Fresh tokens must come from the restored Identity, not its stopped source.
      for (const username of Object.keys(c.tokens)) delete c.tokens[username];
      let recovered = (await c.call("technician", `/g01/cases/${row.id}`)).item;
      for (const key of [
        "taskId",
        "processId",
        "definitionId",
        "packRevisionId",
        "packageVersion",
      ])
        assert.equal(recovered[key], row[key], `Restored ${key} changed`);
      const files = (
        await c.call("technician", `/g01/cases/${row.id}/evidence`)
      ).items;
      assert.equal(
        files.find((item) => item.id === file.id)?.scanStatus,
        "clean",
      );
      const download = await fetch(
        `${base}/g01/cases/${row.id}/evidence/${file.id}/download`,
        {
          headers: { Authorization: `Bearer ${c.tokens.technician}` },
          redirect: "manual",
          signal: AbortSignal.timeout(15000),
        },
      );
      assert.equal(download.status, 200);
      const bytes = Buffer.from(await download.arrayBuffer());
      assert.deepEqual(bytes, png);
      assert.equal(
        createHash("sha256").update(bytes).digest("hex"),
        file.checksum,
      );
      await c.call("safety_reporter", `/g03/cases/${safety.id}`);
      await c.call("reporter", `/g03/cases/${safety.id}`, undefined, 404);
      recovered = await c.act(recovered, "technician", "submit", {
        measures: "Tiếp tục đúng task sau phục hồi cặp Core và SchoolOps.",
        result: "Đã tải và đối chiếu byte bằng chứng trong bản phục hồi.",
      });
      recovered = await c.acceptRepair(recovered);
      assert.equal(recovered.status, "closed");
      const retiredState = JSON.parse(
        compose(
          [
            "exec",
            "-T",
            "postgres",
            "psql",
            "-U",
            "postgres",
            "-d",
            "schoolops",
            "-tAc",
            "SELECT json_build_object('marker',(SELECT count(*) FROM retired_modules WHERE pack_id='g02'),'active',(SELECT count(*) FROM active_packs WHERE pack_id='g02'),'sources',(SELECT count(*) FROM environment_sources WHERE enabled),'roles',(SELECT count(*) FROM memberships WHERE roles&&ARRAY['environment_officer','environment_ingestor']),'cases',(SELECT coalesce(json_agg(id ORDER BY id),'[]') FROM cases WHERE pack_id='g02'))",
          ],
          { project: restoreApp, cwd: target },
        ),
      );
      assert.equal(retiredState.marker, 1);
      for (const key of ["active", "sources", "roles"])
        assert.equal(retiredState[key], 0);
      assert.deepEqual(
        (await c.call("reporter", "/schoolops/config")).enabledPacks,
        ["g01", "g03"],
      );
      assert.equal(
        (await c.call("reporter", "/g02/sources", undefined, 410)).error.code,
        "PACK_RETIRED",
      );
      if (retiredState.cases.length)
        assert.deepEqual(
          retiredState.cases,
          archiveBundle.payload.records.cases.map((c) => c.id).sort(),
        );
      const preservedArchive = await readFile(archiveFile);
      assert.equal(
        createHash("sha256").update(preservedArchive).digest("hex"),
        archiveHash,
      );
      verifyRetirementArchive(JSON.parse(preservedArchive));
      const report = JSON.parse(
        await readFile(join(target, ".local/pair-restore-report.json"), "utf8"),
      );
      Object.assign(report, {
        inFlightCaseCompleted: true,
        fileDownloadChecksumMatch: true,
        restrictedAclPreserved: true,
        retirementStatePreserved: true,
        offlineArchiveVerified: true,
        offlineArchiveSha256: archiveHash,
        caseId: row.id,
        safetyCaseId: safety.id,
      });
      await writeFile(
        join(root, "test-results/pair-restore-report.json"),
        JSON.stringify(report, null, 2),
      );
    },
  );
} finally {
  // Preserve recovery volumes and workspace for inspection; release only ports.
  try {
    for (const options of [
      { project: restoreApp, cwd: target },
      { project: restoreCore, cwd: join(target, ".local/core-source") },
    ]) {
      if (!existsSync(join(options.cwd, "compose.yaml"))) continue;
      const services = runningServices(options);
      if (services.length) compose(["stop", "-t", "30", ...services], options);
    }
  } finally {
    if (sourcePaused)
      await startPair(core, app, sourceServices, urls, { coreDirectory });
  }
}
await check(
  "source pair resumes unchanged and still owns its original in-flight case",
  async () => {
    for (const username of Object.keys(c.tokens)) delete c.tokens[username];
    const original = (await c.call("technician", `/g01/cases/${row.id}`)).item;
    assert.equal(original.taskId, row.taskId);
    assert.equal(original.status, row.status);
    assert.notEqual(original.status, "closed");
  },
);
console.log(
  "Recovery rehearsal complete; encrypted snapshot, key and stopped recovery projects remain private and local.",
);
