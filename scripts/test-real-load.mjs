// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { local, parseLocalEnv } from "./local-config.mjs";
import { loadEvidencePng } from "./load-fixtures.mjs";
import { evidenceContext } from "./evidence.mjs";
if (!process.argv.includes("--reference-environment"))
  throw Error(
    "Run only with --reference-environment; this creates synthetic cases and closes/tags them.",
  );
const profile = await fetch(local.webOrigin + "/api/institution").then((r) =>
  r.json(),
);
assert.equal(
  profile.dataMode,
  "reference",
  "Load mutations are restricted to reference deployments",
);
const env = parseLocalEnv(
  await readFile(new URL("../.env", import.meta.url), "utf8"),
);
const runId = "load-" + Date.now() + "-" + randomUUID().slice(0, 8),
  samples = [],
  stages = [],
  tokens = {},
  createdIds = new Set();
const budget = Number(process.env.LOAD_DIAGNOSTIC_P95_MS ?? 15000);
// Match CaseWorkspace's pending-workflow refresh. A 500 ms override is useful
// for deliberately testing polling amplification against the shared-IP quota.
const projectionPollMs = Number(process.env.LOAD_PROJECTION_POLL_MS ?? 3000);
assert.ok(
  Number.isInteger(projectionPollMs) &&
    projectionPollMs >= 500 &&
    projectionPollMs <= 10000,
  "Invalid workflow polling interval",
);
assert.ok(
  Number.isInteger(budget) && budget >= 1000 && budget <= 120000,
  "Invalid diagnostic latency threshold",
);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const percentile = (values, p) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length
    ? Math.round(
        sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)],
      )
    : null;
};
async function login(role, fresh = false) {
  if (!fresh && tokens[role]) return tokens[role];
  const start = performance.now();
  let status = 0;
  try {
    const response = await fetch(
      local.authOrigin + "/realms/sirocco/protocol/openid-connect/token",
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "password",
          client_id: "schoolops-smoke",
          username: role,
          password: env.DEMO_PASSWORD,
        }),
        signal: AbortSignal.timeout(30000),
      },
    );
    status = response.status;
    if (status !== 200) throw Error("LOGIN_HTTP_" + status);
    const token = (await response.json()).access_token;
    if (!fresh) tokens[role] = token;
    return token;
  } finally {
    samples.push({ operation: "login", status, ms: performance.now() - start });
  }
}
async function call(token, path, body, extra = {}) {
  const start = performance.now();
  let status = 0;
  let gatewayRejected = false;
  const operation = path.endsWith("/actions")
    ? "action." + body.action
    : path.includes("/evidence")
      ? body
        ? "upload"
        : "scan.read"
      : path === "/g01/cases"
        ? "case.create"
        : path.includes("/cases/")
          ? "case.read"
          : path;
  try {
    const response = await fetch(local.webOrigin + "/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": Buffer.isBuffer(body)
          ? "application/octet-stream"
          : "application/json",
        ...extra,
      },
      body:
        body === undefined
          ? undefined
          : Buffer.isBuffer(body)
            ? body
            : JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
    status = response.status;
    gatewayRejected =
      status === 429 && response.headers.get("X-Sirocco-Gateway") === "APISIX";
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw Error("HTTP_" + status + "_NON_JSON");
    }
    if (!response.ok)
      throw Error("HTTP_" + status + "_" + (data.error?.code || "ERROR"));
    return data;
  } finally {
    samples.push({
      operation,
      status,
      gatewayRejected,
      ms: performance.now() - start,
    });
  }
}
async function ready(token, item) {
  for (let i = 0; item.syncStatus !== "ready" && i < 60; i++) {
    await pause(projectionPollMs);
    item = (await call(token, "/g01/cases/" + item.id)).item;
  }
  assert.equal(item.syncStatus, "ready", "Workflow projection must settle");
  return item;
}
async function create(token, room, index) {
  const response = await call(
    token,
    "/g01/cases",
    {
      title: `[KIỂM THỬ TẢI] ${runId} ${index}`,
      roomId: room.id,
      assetId: null,
      equipmentType: "PROJECTOR",
      description:
        "Tình huống tổng hợp phục vụ đo tải, không phải yêu cầu sửa chữa thực tế.",
      priority: "normal",
    },
    { "Idempotency-Key": randomUUID() },
  );
  createdIds.add(response.item.id);
  return ready(token, response.item);
}
async function act(token, item, action, fields = {}) {
  return ready(
    token,
    (
      await call(token, `/g01/cases/${item.id}/actions`, {
        action,
        revision: item.revision,
        ...fields,
      })
    ).item,
  );
}
async function fullEvidence(room, index) {
  const png = loadEvidencePng();
  const reporter = await login("reporter"),
    coord = await login("coordinator"),
    tech = await login("technician"),
    approver = await login("approver");
  let item = await create(reporter, room, "evidence-" + index);
  assert.ok(item.sla);
  item = await act(coord, item, "claim_intake");
  item = await act(coord, item, "accept");
  item = await act(coord, item, "assign", {
    technicianId: "33333333-3333-4333-8333-333333333333",
    approverId: "44444444-4444-4444-8444-444444444444",
    dueAt: new Date(Date.now() + 86400000).toISOString(),
    repairMode: "internal",
  });
  item = await act(tech, item, "receive");
  item = await act(tech, item, "save_diagnosis", {
    diagnosis: "Kiểm thử tải và đường đi của tệp bằng chứng.",
  });
  const start = performance.now();
  const upload = await call(tech, `/g01/cases/${item.id}/evidence`, png, {
    "Idempotency-Key": randomUUID(),
    "X-File-Name": "load-proof.png",
    "X-Task-Id": item.taskId,
  });
  let clean = false;
  for (let i = 0; i < 90; i++) {
    const result = await call(tech, `/g01/cases/${item.id}/evidence`);
    const file = result.items.find((f) => f.id === upload.item.id);
    if (file?.scanStatus === "clean") {
      clean = true;
      break;
    }
    if (file?.scanStatus === "rejected") throw Error("SYNTHETIC_PNG_REJECTED");
    await pause(1000);
  }
  assert.ok(clean, "Scanner must confirm clean evidence");
  const scanMs = performance.now() - start;
  item = await act(tech, item, "submit", {
    measures: "Kiểm thử hoàn thành xử lý tổng hợp",
    result: "Kiểm thử chức năng sau xử lý đạt",
  });
  item = await act(approver, item, "approve", {
    acceptance: {
      functionPassed: true,
      handoverConfirmed: true,
      functionTest: "Đối chiếu kết quả kiểm thử tổng hợp",
      handoverTo: "Môi trường kiểm thử",
    },
  });
  assert.equal(item.status, "closed");
  return {
    caseId: item.id,
    scanMs: Math.round(scanMs),
    bytes: png.length,
    fixture: "synthetic 640x640 RGB PNG",
  };
}
const admin = await login("admin");
await call(admin, "/operations/status");
const reporter = await login("reporter");
const catalog = await call(reporter, "/g01/catalog");
assert.equal(
  catalog.versions.package,
  "g01@4.0.0",
  "Activate and verify G01 v4 before load testing",
);
const room =
  catalog.rooms.find((r) => r.code === "MCC101") ||
  catalog.rooms.find((r) => r.source === "room.txt") ||
  catalog.rooms[0];
assert.ok(room);
let failure;
try {
  for (const concurrency of [10, 25, 50]) {
    if (stages.length) {
      for (let left = 65; left > 0; left -= 5) {
        console.log("Cooldown for shared-IP gateway quota: " + left + "s");
        await pause(5000);
      }
    }
    console.log(
      "Starting " + concurrency + " concurrent authenticated sessions",
    );
    const offset = samples.length,
      start = performance.now();
    const snapshots = [];
    let monitoring = Promise.resolve(),
      monitorBusy = false;
    const timer = setInterval(() => {
      if (monitorBusy) return;
      monitorBusy = true;
      monitoring = call(admin, "/operations/status")
        .then((s) => {
          snapshots.push(s);
        })
        .catch(() => {})
        .finally(() => {
          monitorBusy = false;
        });
    }, 2000);
    const results = await Promise.allSettled(
      Array.from({ length: concurrency }, async (_, i) => {
        const token = await login("reporter", true);
        await call(token, "/g01/catalog");
        let item = await create(token, room, concurrency + "-" + i);
        item = (await call(token, "/g01/cases/" + item.id)).item;
        item = await act(token, item, "withdraw", {
          reason: "Kết thúc tình huống tổng hợp phục vụ đo tải",
        });
        assert.equal(item.status, "closed");
        return item.id;
      }),
    );
    let evidence;
    try {
      evidence = await fullEvidence(room, concurrency);
    } catch (e) {
      evidence = { error: e.message };
    }
    clearInterval(timer);
    await monitoring;
    let status, statusError;
    try {
      status = await call(admin, "/operations/status");
      snapshots.push(status);
    } catch (e) {
      statusError = e.message;
    }
    const measured = samples.slice(offset),
      durations = measured.map((x) => x.ms),
      errors = results
        .filter((r) => r.status === "rejected")
        .map((r) => r.reason.message);
    const operations = Object.fromEntries(
      [...new Set(measured.map((x) => x.operation))].map((op) => {
        const rows = measured.filter((x) => x.operation === op);
        return [
          op,
          {
            requests: rows.length,
            errors: rows.filter((x) => x.status === 0 || x.status >= 400)
              .length,
            p50Ms: percentile(
              rows.map((x) => x.ms),
              0.5,
            ),
            p95Ms: percentile(
              rows.map((x) => x.ms),
              0.95,
            ),
          },
        ];
      }),
    );
    const stage = {
      concurrency,
      distinctAccounts: 1,
      identity: "fresh OIDC sessions using the reference reporter account",
      completed: results.filter((r) => r.status === "fulfilled").length,
      errors,
      evidence,
      requests: measured.length,
      requestErrors: measured.filter((r) => r.status === 0 || r.status >= 400)
        .length,
      rateLimited: measured.filter((r) => r.status === 429).length,
      elapsedMs: Math.round(performance.now() - start),
      p50Ms: percentile(durations, 0.5),
      p95Ms: percentile(durations, 0.95),
      sampledPoolWaitingMax: snapshots.length
        ? Math.max(...snapshots.map((s) => s.pool.waiting))
        : null,
      sampledWorkerAgeMaxSeconds: Math.max(
        ...snapshots.map((s) => s.workerAgeSeconds ?? 0),
      ),
      monitorSamples: snapshots.length,
      operations,
      operationalAlerts: status?.alerts ?? null,
      statusError,
    };
    stages.push(stage);
    console.log(JSON.stringify(stage));
  }
} catch (e) {
  failure = e.message;
} finally {
  // Tag only this run's synthetic cases. No existing case, asset or file is removed.
  const source = `import pg from './apps/api/node_modules/pg/lib/index.js';const run=${JSON.stringify(runId)},batch='technical-'+run;const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});const db=await pool.connect();try{await db.query('BEGIN');if((await db.query("SELECT data_mode FROM institution_profile WHERE id")).rows[0].data_mode!=='reference')throw Error('Reference mode required');await db.query('INSERT INTO reference_batches(id,description,provenance) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[batch,'Synthetic real-chain load test',JSON.stringify({run})]);await db.query("UPDATE cases SET reference_batch_id=$1 WHERE pack_id='g01' AND strpos(title,$2)>0",[batch,run]);await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();await pool.end();}`;
  try {
    execFileSync(
      "docker",
      ["compose", "exec", "-T", "api", "node", "--input-type=module"],
      { input: source, encoding: "utf8", windowsHide: true, timeout: 30000 },
    );
  } catch {
    failure = (failure ? failure + "; " : "") + "SYNTHETIC_CASE_TAGGING_FAILED";
  }
  let machine;
  try {
    const info = JSON.parse(
      execFileSync("docker", ["info", "--format", "{{json .}}"], {
        encoding: "utf8",
      }),
    );
    machine = {
      cpus: info.NCPU,
      memoryMiB: Math.round(info.MemTotal / 1024 / 1024),
    };
  } catch {}
  const report = {
    ...await evidenceContext(),
    runId,
    machine,
    testedAt: new Date().toISOString(),
    gatewayLimit: "300 requests/minute per shared source IP; quota unchanged",
    projectionPollMs,
    thresholdForThisRun: {
      requestP95Ms: budget,
      meaning: "diagnostic threshold, not an approved production SLO",
    },
    stages,
    samples,
    syntheticCases: createdIds.size,
    failure,
    passed:
      !failure &&
      stages.length === 3 &&
      stages.every(
        (s) =>
          s.errors.length === 0 &&
          s.requestErrors === 0 &&
          !s.evidence.error &&
          s.p95Ms <= budget,
      ),
  };
  await mkdir(new URL("../test-results/operations/", import.meta.url), {
    recursive: true,
  });
  await writeFile(
    new URL("../test-results/operations/real-load.json", import.meta.url),
    JSON.stringify(report, null, 2),
  );
  if (!report.passed) process.exitCode = 1;
  console.log("Real-chain load report written; passed=" + report.passed);
}
