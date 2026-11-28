// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { client, recorder, png } from "./test-client.mjs";
import { createHash } from "node:crypto";
import { local, readLocalEnv, parseLocalEnv } from "./local-config.mjs";
import { compose, docker, root } from "./ops-lib.mjs";
import { startupRevision } from "./startup-revision.mjs";

const env = readLocalEnv();
const coreProject = env.SIROCCO_CORE_PROJECT;
assert.match(
  coreProject || "",
  /^[a-z0-9][a-z0-9_-]*$/,
  "Set SIROCCO_CORE_PROJECT",
);
assert.notEqual(coreProject, env.COMPOSE_PROJECT_NAME);
const coreOrigin = env.SIROCCO_CORE_ORIGIN || "http://localhost:18089";
assert.match(
  coreOrigin,
  /^http:\/\/localhost:[0-9]+$/,
  "Use the local Core test stack",
);
const connector = parseLocalEnv(
  await readFile(join(root, ".local/core-connector.env"), "utf8"),
);
const contractVersion = connector.CORE_CONTRACT_VERSION ?? "1.0";
assert.ok(["1.0", "2.0"].includes(contractVersion));
const c = await client();
const { check } = await recorder("core-connection-integration");
const ids = (project) =>
  docker([
    "ps",
    "-q",
    "--filter",
    `label=com.docker.compose.project=${project}`,
  ])
    .trim()
    .split(/\s+/)
    .filter(Boolean);
const inspect = (project) => JSON.parse(docker(["inspect", ...ids(project)]));
const services = (project) =>
  inspect(project)
    .map((x) => x.Config.Labels["com.docker.compose.service"])
    .sort();
const coreBefore = inspect(coreProject).find(
  (x) => x.Config.Labels["com.docker.compose.service"] === "api",
);
assert.ok(coreBefore);
assert.ok(
  Object.values(coreBefore.NetworkSettings.Networks).some((network) =>
    network.Aliases?.includes("sirocco-foundation-api"),
  ),
  "Core API needs a unique upstream alias because the gateway also sees the application network",
);
const applicationServices = services(env.COMPOSE_PROJECT_NAME);
await check(
  "SchoolOps deployment uses Core over HTTP without its own identity, engine, object store or scanner",
  async () => {
    assert.deepEqual(applicationServices, [
      "api",
      "gateway",
      "postgres",
      "web",
      "worker",
    ]);
    const flags = JSON.parse(
      compose([
        "exec",
        "-T",
        "api",
        "node",
        "-e",
        "console.log(JSON.stringify({url:process.env.CORE_API_URL,workflowSecret:Boolean(process.env.FLOWABLE_PASSWORD),objectSecret:Boolean(process.env.S3_SECRET_KEY)}))",
      ]),
    );
    assert.equal(
      flags.url,
      "http://sirocco-core-gateway:9080/api/core/connector",
    );
    assert.equal(flags.workflowSecret, false);
    assert.equal(flags.objectSecret, false);
    const config = await (await fetch(`${local.webOrigin}/api/config`)).json();
    assert.equal(config.auth.url, "http://localhost:" + env.SIROCCO_AUTH_PORT);
    assert.equal(
      (await (await fetch(`${coreOrigin}/api/config`)).json()).runtime,
      "core",
    );
  },
);
await check(
  "Core connector rejects end-user tokens and supports the trusted server credential",
  async () => {
    const user = await c.login("admin");
    const path = `${coreOrigin}/api/core/connector/ready`;
    const denied = await fetch(path, {
      headers: { Authorization: `Bearer ${user}` },
    });
    assert.equal(denied.status, 401);
    const allowed = await fetch(path, {
      headers: {
        Authorization: `Bearer ${connector.CORE_CONNECTOR_TOKEN}`,
        "X-Core-Contract-Version": contractVersion,
      },
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(allowed.status, 200);
  },
);
await check(
  "G01 closes with clean checksum-verified evidence in the existing Core engine",
  async () => {
    let createRequestId, uploadRequestId;
    let row = await c.create((headers) => {
      createRequestId = headers.get("X-SchoolOps-Request-Id");
    });
    row = await c.repair(row);
    const file = await c.upload(
      row,
      "technician",
      png,
      "core-proof.png",
      "g01",
      (headers) => {
        uploadRequestId = headers.get("X-SchoolOps-Request-Id");
      },
    );
    row = await c.act(row, "technician", "submit", {
      measures: "Thay cáp trong tình huống giả lập.",
      result: "Đã kiểm tra ảnh minh chứng qua Core.",
    });
    row = await c.acceptRepair(row);
    assert.equal(row.status, "closed");
    const download = await fetch(
      `${local.webOrigin}/api/g01/cases/${row.id}/evidence/${file.id}/download`,
      { headers: { Authorization: `Bearer ${c.tokens.technician}` } },
    );
    assert.equal(download.status, 200);
    const bytes = Buffer.from(await download.arrayBuffer());
    assert.equal(
      createHash("sha256").update(bytes).digest("hex"),
      file.checksum,
    );
    assert.deepEqual(bytes, png);
    const response = await fetch(`${coreOrigin}/api/core/connector/workflow`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${connector.CORE_CONNECTOR_TOKEN}`,
        "Content-Type": "application/json",
        "X-Core-Contract-Version": contractVersion,
      },
      body: JSON.stringify(
        contractVersion === "2.0"
          ? { operation: "processes.find", businessKey: row.id }
          : {
              path: `history/historic-process-instances?businessKey=${row.id}&finished=true&size=10`,
            },
      ),
    });
    assert.equal(response.status, 200);
    const readback = await response.json();
    const found = readback.data.data;
    assert.ok(
      found.some(
        (x) =>
          x.id === row.processId && x.processDefinitionId === row.definitionId,
      ),
    );
    const { timeline } = await c.call("reporter", `/g01/cases/${row.id}`);
    const details = (action) => {
      const match = timeline.find((event) => event.action === action);
      assert.ok(match, `Missing audit event ${action}`);
      return match.details;
    };
    const created = details("created");
    const started = details("workflow_started");
    const uploaded = details("evidence_uploaded");
    const submitted = details("submit");
    const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
    assert.match(createRequestId || "", uuid);
    assert.match(uploadRequestId || "", uuid);
    assert.equal(created.requestId, createRequestId);
    assert.equal(started.requestId, createRequestId);
    assert.match(started.commandId, uuid);
    assert.equal(started.commandId, created.commandId);
    assert.equal(started.processId, row.processId);
    assert.equal(uploaded.requestId, uploadRequestId);
    assert.equal(uploaded.processId, row.processId);
    assert.equal(uploaded.evidenceId, file.id);
    assert.equal(uploaded.checksum, file.checksum);
    assert.equal(submitted.processId, row.processId);
    assert.ok(submitted.evidence.some((reference) => reference.id === file.id));
    if (contractVersion === "2.0") {
      const operationId = started.connectorOperations["processes.start"];
      assert.match(operationId, /^[a-f0-9]{64}$/);
      const status = await fetch(
        `${coreOrigin}/api/core/connector/operations/${operationId}`,
        {
          headers: {
            Authorization: `Bearer ${connector.CORE_CONNECTOR_TOKEN}`,
            "X-Core-Contract-Version": contractVersion,
          },
          signal: AbortSignal.timeout(10000),
        },
      );
      assert.equal(status.status, 200);
      const operation = await status.json();
      assert.equal(operation.state, "applied");
      assert.equal(operation.commandId, started.commandId);
      assert.equal(operation.resource.processId, row.processId);
      await writeFile(
        join(root, "test-results/reconciliation-report.json"),
        JSON.stringify(
          {
            state: "PASS",
            source: await startupRevision(),
            scope: "synthetic connected G01 workflow",
            createRequestId,
            uploadRequestId,
            commandId: started.commandId,
            operationId,
            processId: row.processId,
            fileId: file.id,
            fileChecksum: file.checksum,
          },
          null,
          2,
        ),
      );
    }
    const coreAfter = inspect(coreProject).find(
      (x) => x.Config.Labels["com.docker.compose.service"] === "api",
    );
    assert.equal(coreAfter.Id, coreBefore.Id);
    assert.equal(coreAfter.Image, coreBefore.Image);
    const tables = JSON.parse(
      docker([
        "compose",
        "-p",
        coreProject,
        "exec",
        "-T",
        "postgres",
        "psql",
        "-U",
        "postgres",
        "-d",
        "schoolops",
        "-tAc",
        "SELECT json_agg(tablename ORDER BY tablename) FROM pg_tables WHERE schemaname='public'",
      ]),
    );
    assert.ok(
      !tables.includes("cases"),
      "Core database must not acquire SchoolOps domain tables",
    );
  },
);
console.log(
  "Core connection checks passed. Run the G01/G03 browser suites on this deployment to verify complete user flows.",
);
