// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from "jose";
import type pg from "pg";
import { createSchoolOpsApp as createApp } from "../src/schoolops.js";
import type { Flowable } from "../src/workflow.js";
import type { Role } from "../src/auth.js";
import { enabledPacks, type PackId } from "../src/enabled-packs.js";
import type { ApprovalRecordService } from "../src/approval-record.js";
import { CoreConnectorError } from "../src/remote-core.js";
const issuer = "https://test.invalid/realm",
  audience = "schoolops-api";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const key = createLocalJWKSet({
  keys: [{ ...(await exportJWK(publicKey)), kid: "test" }],
});
const ids = {
  reporter: "11111111-1111-4111-8111-111111111111",
  coordinator: "22222222-2222-4222-8222-222222222222",
  technician: "33333333-3333-4333-8333-333333333333",
  approver: "44444444-4444-4444-8444-444444444444",
  admin: "55555555-5555-4555-8555-555555555555",
  outsider: "66666666-6666-4666-8666-666666666666",
};
const caseId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
async function fixture(
  overrides: Partial<{
    status: string;
    revision: number;
    pack_id: string;
    adapter: string;
    coordinator_id: string | null;
    outcome: string;
    decision_by: string;
  }> = {},
  packs?: readonly PackId[],
  approval?: { service: ApprovalRecordService; events: Record<string, unknown>[] },
) {
  let actor = { id: ids.coordinator, role: "coordinator" as Role },
    writes = 0,
    engineCalls = 0;
  const row = {
    id: caseId,
    reporter_id: ids.reporter,
    coordinator_id: ids.coordinator,
    technician_id: ids.technician,
    approver_id: ids.approver,
    team_id: null,
    status: "verification",
    sync_status: "ready",
    revision: 1,
    process_id: "p1",
    task_id: "t1",
    task_key: "verify",
    ...overrides,
  };
  const query = async (sql: string) => {
    if (sql.startsWith("SELECT * FROM memberships"))
      return {
        rows: [
          {
            subject_id: actor.id,
            username: "test",
            display_name: "Test",
            roles: [actor.role],
            enabled: true,
          },
        ],
        rowCount: 1,
      };
    if (sql.includes("FROM team_members")) return { rows: [], rowCount: 0 };
    if (sql.includes("FROM case_events e JOIN workflow_commands")) return { rows: approval?.events ?? [] };
    if (sql.includes("FROM cases")) return { rows: [row], rowCount: 1 };
    if (/^(INSERT|UPDATE|DELETE)/.test(sql)) writes++;
    return { rows: [], rowCount: 0 };
  };
  const pool = {
    query,
    connect: async () => ({ query, release() {} }),
  } as unknown as pg.Pool;
  const workflow = {
    tasks: async () => {
      engineCalls++;
      return [
        {
          id: "different-task",
          taskDefinitionKey: "repair",
          assignee: ids.technician,
        },
      ];
    },
  } as unknown as Flowable;
  const app = createApp({
    enabledPacks: packs,
    approvalRecords: approval?.service,
    pool,
    workflow,
    issuer,
    audience,
    key,
    technicianId: ids.technician,
    definitionId: () => "def",
    g01DefinitionId: () => "g01-def",
    readiness: async () => ({}),
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  async function call(id: string, role: Role, path: string, body?: unknown, packId = "g01") {
    actor = { id, role };
    const token = await new SignJWT({ preferred_username: "test" })
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setSubject(id)
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime("2m")
      .sign(privateKey);
    return fetch(`${base}/api/${packId}${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  return {
    call,
    writes: () => writes,
    engineCalls: () => engineCalls,
    close: async () => {
      server.close();
      await once(server, "close");
    },
  };
}
test("disabled module blocks case reads, actions and files before business queries", async () => {
  const f = await fixture({}, ["g02", "g03"]);
  try {
    for (const [path, body] of [
      [`/cases/${caseId}`, undefined],
      [`/cases/${caseId}/actions`, { action: "accept", revision: 1 }],
      [`/cases/${caseId}/evidence`, undefined],
    ] as const) {
      const response = await f.call(ids.coordinator, "coordinator", path, body);
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.code, "PACK_DISABLED");
    }
    assert.equal(f.writes(), 0);
    assert.equal(f.engineCalls(), 0);
  } finally {
    await f.close();
  }
  const enabled = await fixture();
  try {
    const response = await enabled.call(
      ids.coordinator,
      "coordinator",
      `/cases/${caseId}`,
    );
    assert.equal(response.status, 200);
  } finally {
    await enabled.close();
  }
});

test("lưu đúng sự kiện nghiệm thu khi mất phản hồi và chỉ đọc bản ghi sau khi kiểm quyền hồ sơ", async () => {
  const event = { command_id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", revision: 8,
    created_at: new Date("2026-11-19T10:00:00Z"),
    function_passed: true, handover_confirmed: true };
  const operations: { body: unknown; headers: Record<string, string> | undefined }[] = [];
  let stored: Record<string, unknown> | undefined;
  let failRead = false;
  let reads = 0;
  const key = "/records/g01-repair-approvals/" + caseId;
  const service: ApprovalRecordService = {
    clientId: "schoolops",
    connection: {
      clientId: "schoolops", async negotiate() {},
      async request(path, body, headers) {
        if (body !== undefined) {
          assert.equal(path, key);
          operations.push({ body, headers });
          const input = body as { data: Record<string, unknown> };
          stored = { recordKey: caseId, schemaVersion: 1, version: 1,
            recordedAt: "2026-11-19T11:00:00.000Z", data: input.data, evidence: null };
          if (operations.length === 1) throw new CoreConnectorError("CONNECTOR_TIMEOUT", "timeout");
          return stored;
        }
        assert.equal(path, key + "/versions/1");
        reads++;
        if (failRead) throw new CoreConnectorError("CONNECTOR_SCOPE_REQUIRED", "denied", 403);
        if (!stored) throw new CoreConnectorError("RECORD_NOT_FOUND", "missing", 404);
        return stored;
      },
    },
  };
  const events = [event];
  const f = await fixture({ status: "closed", adapter: "facility-v3", pack_id: "g01",
    outcome: "resolved", decision_by: ids.approver }, ["g01"], { events, service });
  const route = "/cases/" + caseId + "/approval-record";
  try {
    assert.equal((await f.call(ids.outsider, "approver", route)).status, 404);
    assert.equal((await f.call(ids.reporter, "reporter", route, {})).status, 403);
    assert.equal((await f.call(ids.approver, "approver", route, { functionPassed: true })).status, 400);
    assert.equal(reads, 0);
    assert.equal(operations.length, 0);
    const missing = await f.call(ids.reporter, "reporter", route);
    assert.equal((await missing.json()).error.code, "APPROVAL_RECORD_NOT_FOUND");
    assert.equal((await f.call(ids.approver, "approver", route, {})).status, 503);
    const replay = await f.call(ids.approver, "approver", route, {});
    assert.equal(replay.status, 200);
    assert.deepEqual(operations[0], operations[1]);
    assert.deepEqual(operations[1], { headers: { "X-Core-Operation-Id": "g01-approval-" + event.command_id }, body: {
      schemaVersion: 1, expectedVersion: 0,
      data: { caseId, approvalCommandId: event.command_id, approvalRevision: 8,
        approvedAt: event.created_at.toISOString(), functionPassed: true, handoverConfirmed: true },
    } });
    const read = await f.call(ids.reporter, "reporter", route);
    assert.deepEqual(await read.json(), await replay.json());
    failRead = true;
    assert.equal((await f.call(ids.reporter, "reporter", route)).status, 503);
    failRead = false;
    stored = { ...stored, recordKey: ids.outsider };
    assert.equal((await (await f.call(ids.reporter, "reporter", route)).json()).error.code, "APPROVAL_RECORD_MISMATCH");
    events.length = 0;
    assert.equal((await (await f.call(ids.approver, "approver", route, {})).json()).error.code, "APPROVAL_RECORD_INELIGIBLE");
    assert.equal(operations.length, 2);
    assert.equal(f.writes(), 0);
  } finally {
    await f.close();
  }
});

test("deployment module configuration rejects typos and supports zero or selected modules", () => {
  assert.deepEqual(enabledPacks("g03,g01,g03"), ["g01", "g03"]);
  assert.deepEqual(enabledPacks(""), []);
  assert.throws(() => enabledPacks("g01,g04"), /SIROCCO_ENABLED_PACKS/);
});
test("HTTP case detail and actions reject unrelated people in each otherwise valid role without engine or database mutation", async () => {
  const f = await fixture();
  try {
    for (const role of [
      "reporter",
      "coordinator",
      "technician",
      "approver",
      "admin",
    ] as Role[]) {
      assert.equal(
        (await f.call(ids.outsider, role, `/cases/${caseId}`)).status,
        404,
      );
      assert.equal(
        (
          await f.call(ids.outsider, role, `/cases/${caseId}/actions`, {
            action: "accept",
            revision: 1,
          })
        ).status,
        404,
      );
    }
    assert.equal(
      (
        await f.call(ids.reporter, "reporter", `/cases/${caseId}/actions`, {
          action: "accept",
          revision: 1,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await f.call(
          ids.coordinator,
          "coordinator",
          `/cases/${caseId}/actions`,
          { action: "approve", revision: 1 },
        )
      ).status,
      403,
    );
    assert.equal(
      (await f.call(ids.coordinator, "admin", `/cases/${caseId}`)).status,
      404,
    );
    assert.equal(f.writes(), 0);
    assert.equal(f.engineCalls(), 0);
  } finally {
    await f.close();
  }
});
test("HTTP case transition checks the actual engine task before recording a command", async () => {
  const f = await fixture();
  try {
    const response = await f.call(
      ids.coordinator,
      "coordinator",
      `/cases/${caseId}/actions`,
      { action: "accept", revision: 1 },
    );
    assert.equal(response.status, 409);
    assert.equal((await response.json()).error.code, "ENGINE_CONFLICT");
    assert.equal(f.engineCalls(), 1);
    assert.equal(f.writes(), 0);
  } finally {
    await f.close();
  }
});

test("a stale tab receives a revision conflict before action eligibility, while unrelated callers still receive no case details", async () => {
  const f = await fixture({ status: "assignment", revision: 2 });
  try {
    const stale = await f.call(
      ids.coordinator,
      "coordinator",
      `/cases/${caseId}/actions`,
      {
        action: "accept",
        revision: 1,
      },
    );
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error.code, "STALE_REVISION");
    const forbidden = await f.call(
      ids.coordinator,
      "coordinator",
      `/cases/${caseId}/actions`,
      {
        action: "accept",
        revision: 2,
      },
    );
    assert.equal(forbidden.status, 403);
    const outsider = await f.call(
      ids.outsider,
      "coordinator",
      `/cases/${caseId}/actions`,
      {
        action: "accept",
        revision: 1,
      },
    );
    assert.equal(outsider.status, 404);
    assert.equal(f.writes(), 0);
    assert.equal(f.engineCalls(), 0);
  } finally {
    await f.close();
  }
});

test("G01 my work distinguishes a pending handoff from the option to withdraw", async () => {
  const facility = {
    pack_id: "g01",
    adapter: "facility-v2",
    coordinator_id: null,
  };
  const f = await fixture(facility);
  try {
    const detail = await f.call(ids.reporter, "reporter", `/cases/${caseId}`);
    assert.equal(detail.status, 200);
    const { item } = await detail.json();
    assert.deepEqual(item.actions, ["withdraw"]);
    assert.equal(item.requiresAction, false);
    const mine = await f.call(ids.reporter, "reporter", "/cases?mine=true");
    assert.equal(mine.status, 200);
    assert.equal((await mine.json()).total, 0);
  } finally {
    await f.close();
  }

  const supplement = await fixture({ ...facility, status: "supplement" });
  try {
    const mine = await supplement.call(
      ids.reporter,
      "reporter",
      "/cases?mine=true",
    );
    assert.equal(mine.status, 200);
    const { items, total } = await mine.json();
    assert.equal(total, 1);
    assert.deepEqual(items[0].actions, ["resubmit", "withdraw"]);
    assert.equal(items[0].requiresAction, true);
  } finally {
    await supplement.close();
  }
});

test("retired G02 rejects direct reads, ingest and actions even with an injected enabled option", async () => {
  const f = await fixture({}, ["g01", "g02", "g03"]);
  try {
    for (const [route, body] of [
      ["/sources", undefined],
      ["/sources/demo-pm25/observations", { eventId: "cannot-ingest" }],
      ["/cases/" + caseId, undefined],
      ["/cases/" + caseId + "/actions", { action: "accept", revision: 1 }],
      ["/cases/" + caseId + "/evidence", undefined],
    ] as const) {
      const response = await f.call(ids.coordinator, "coordinator", route, body, "g02");
      assert.equal(response.status, 410);
      assert.equal((await response.json()).error.code, "PACK_RETIRED");
    }
    assert.equal(f.writes(), 0);
    assert.equal(f.engineCalls(), 0);
  } finally { await f.close(); }
});
