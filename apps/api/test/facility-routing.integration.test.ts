// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import express from "express";
import { Flowable } from "@sirocco/core/workflow";
import { coreConnectorRouter } from "@sirocco/core/core-connector";
import { pool, migrate } from "../src/db.js";
import { safetyRouter } from "../src/safety.js";
import { casesRouter } from "../src/cases.js";
import { readPack, installPack, activatePack } from "../src/packs.js";
import { CoreConnection, RemoteWorkflow } from "../src/remote-core.js";
import { scanNextEvidence } from "../src/evidence.js";
import type { EvidenceStore } from "../src/storage.js";
import { remindOverdueIntake } from "../src/facility-response.js";
import { executeCommand } from "../src/outbox.js";

const dbUrl = process.env.SIROCCO_TEST_DATABASE_URL;
const flowableUrl = process.env.FLOWABLE_TEST_URL;

test(
  "G01 v3 persists and scopes intake, changes live assignments and preserves v2 cases",
  {
    skip: !dbUrl || !flowableUrl,
  },
  async (t) => {
    assert.equal(process.env.DATABASE_URL, dbUrl);
    assert.equal(new URL(dbUrl!).hostname, "127.0.0.1");
    assert.match(
      new URL(dbUrl!).pathname,
      /^\/schoolops_business_tests(?:_[a-z0-9]+)?$/,
    );
    assert.equal(new URL(flowableUrl!).hostname, "127.0.0.1");
    assert.equal(process.env.FLOWABLE_TEST_SCOPE, "isolated-business-check");
    t.after(() => pool.end());
    await migrate();
    const engine = new Flowable(
      flowableUrl!,
      process.env.FLOWABLE_TEST_USER!,
      process.env.FLOWABLE_TEST_PASSWORD!,
    );
    const secret = "synthetic-facility-workflow-connector-credential";
    const connector = express().use(express.json({ limit: "256kb" }));
    connector.use(
      "/api/core/connector",
      coreConnectorRouter(engine, {} as any, {} as any, secret),
    );
    const coreServer = connector.listen(0, "127.0.0.1");
    await once(coreServer, "listening");
    t.after(() => {
      coreServer.closeAllConnections();
      return new Promise<void>((resolve) => coreServer.close(() => resolve()));
    });
    const workflow = new RemoteWorkflow(
      new CoreConnection(
        "http://127.0.0.1:" +
          (coreServer.address() as AddressInfo).port +
          "/api/core/connector",
        secret,
      ),
    );
    const app = express().use(express.json());
    app.use(async (req, res, next) => {
      const user = (
        await pool.query(
          "SELECT * FROM memberships WHERE subject_id=$1 AND enabled",
          [req.header("X-Test-Member")],
        )
      ).rows[0];
      if (!user) return res.sendStatus(403);
      res.locals.principal = {
        id: user.subject_id,
        username: user.username,
        roles: user.roles,
      };
      next();
    });
    const bytes = new Map<string, Buffer>();
    const store: EvidenceStore = {
      ready: async () => {},
      put: async (key, data) => {
        bytes.set(key, data);
      },
      get: async (key) => {
        const file = bytes.get(key);
        if (!file) throw new Error("Missing fixture evidence");
        return file;
      },
      promote: async (key, data) => {
        bytes.set(key, data);
      },
    };
    app.use(
      "/api/g01",
      casesRouter({ pool, workflow, store, definitionId: () => undefined }),
    );
    app.use("/api/g03", safetyRouter(pool));
    app.use(
      "/api/g03",
      casesRouter({
        pool,
        workflow,
        store,
        packId: "g03",
        definitionId: () => undefined,
      }),
    );
    app.use((error: any, _req: any, res: any, _next: any) =>
      res
        .status(error.status || 500)
        .json({ error: { message: error.message, code: error.code } }),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    });

    const base =
      "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/g01";
    async function call(
      id: string,
      path: string,
      body?: unknown,
      key = randomUUID(),
      expected = 200,
      pack = "g01",
    ) {
      const res = await fetch(base.replace(/g01$/, pack) + path, {
        method: body ? "POST" : "GET",
        headers: {
          "X-Test-Member": id,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const text = await res.text();
      assert.equal(res.status, expected, text);
      return text.startsWith("{") ? JSON.parse(text) : undefined;
    }
    const reporter = "11111111-1111-4111-8111-111111111111";
    const admin = "55555555-5555-4555-8555-555555555555";
    async function member(role: string) {
      const id = randomUUID();
      await pool.query(
        "INSERT INTO memberships(subject_id,username,display_name,roles) VALUES($1,$2,$3,$4)",
        [id, id, role, [role]],
      );
      return id;
    }
    async function install(version: number) {
      const pack = await readPack(
        fileURLToPath(
          new URL("../../../packs/g01/v" + version, import.meta.url),
        ),
      );
      await installPack(pool, workflow, pack, null);
      await activatePack(pool, workflow, "g01", pack.manifest.version, null);
    }
    const suffix = randomUUID().slice(0, 8);
    const teamId = "routing-" + suffix,
      roomId = "room-" + suffix,
      assetId = "asset-" + suffix;
    const report = {
      title: "Máy chiếu lỗi hình ảnh",
      description: "Máy chiếu thử nghiệm mất tín hiệu trong giờ dạy.",
      roomId,
      assetId,
    };
    const coordinator = await member("coordinator"),
      secondCoordinator = await member("coordinator");
    const otherCoordinator = await member("coordinator");
    const technician = await member("technician"),
      secondTechnician = await member("technician");
    const approver = await member("approver"),
      secondApprover = await member("approver");
    await pool.query("INSERT INTO rooms(id,name) VALUES($1,$1)", [roomId]);
    await pool.query("INSERT INTO assets(id,room_id,name) VALUES($1,$2,$1)", [
      assetId,
      roomId,
    ]);
    const team = await call(admin, "/routing/teams", {
      id: teamId,
      name: teamId,
      members: [coordinator, secondCoordinator, technician, secondTechnician],
      revision: null,
    });

    await install(2);
    const v2 = (await call(reporter, "/cases", report, randomUUID(), 201)).item;
    assert.equal(v2.packageVersion, "g01@2.0.0");
    await install(3);
    const current = await call(admin, "/routing");
    const importRows = [
      {
        building: "Khối thử",
        roomId: "new-" + suffix,
        roomName: "Phòng thử",
        assetId: "new-device-" + suffix,
        assetName: "Máy chiếu thử",
      },
    ];
    await call(
      reporter,
      "/catalog/import",
      { rows: importRows },
      randomUUID(),
      403,
    );
    const preview = await call(admin, "/catalog/import", { rows: importRows });
    assert.equal(preview.preview, true);
    assert.equal(
      (
        await pool.query("SELECT 1 FROM rooms WHERE id=$1", [
          importRows[0]!.roomId,
        ])
      ).rowCount,
      0,
    );
    await call(admin, "/catalog/import", {
      rows: importRows,
      previewToken: preview.previewToken,
    });
    assert.equal(
      (
        await pool.query("SELECT 1 FROM rooms WHERE id=$1", [
          importRows[0]!.roomId,
        ])
      ).rowCount,
      1,
    );
    await call(
      admin,
      "/catalog/import",
      { rows: importRows, previewToken: preview.previewToken },
      randomUUID(),
      409,
    );
    const { config, revision: policyRevision } = current.responsePolicy;
    await call(admin, "/routing/response-policy", {
      revision: policyRevision,
      config,
    });
    await call(
      admin,
      "/routing/response-policy",
      { revision: policyRevision, config },
      randomUUID(),
      409,
    );
    const routes = [
      ...current.routes,
      { roomId, assetId: null, teamId: "facilities" },
      { roomId, assetId, teamId },
    ];
    await call(admin, "/routing", {
      revision: current.revision,
      routes,
      preview: true,
    });
    assert.equal((await call(admin, "/routing")).revision, current.revision);
    await call(admin, "/routing", {
      revision: current.revision,
      routes,
      preview: false,
    });
    await call(
      admin,
      "/routing",
      { revision: current.revision, routes, preview: false },
      randomUUID(),
      409,
    );

    const key = randomUUID();
    let item = (await call(reporter, "/cases", report, key, 201)).item;
    const get = (actor: string, expected = 200) =>
      call(actor, "/cases/" + item.id, undefined, randomUUID(), expected);
    const action = async (
      actor: string,
      name: string,
      fields = {},
      expected = 200,
      revision = item.revision,
    ) =>
      (
        await call(
          actor,
          "/cases/" + item.id + "/actions",
          { action: name, revision, ...fields },
          randomUUID(),
          expected,
        )
      )?.item;

    assert.equal(item.coordinatorId, null);
    assert.equal(item.intakeTeamId, teamId);
    assert.equal(
      (await call(reporter, "/cases", report, key)).item.id,
      item.id,
    );
    assert.equal(
      (await get(coordinator)).item.actions.includes("claim_intake"),
      true,
    );
    assert.ok(
      (await call(coordinator, "/cases?mine=true")).items.some(
        (x: any) => x.id === item.id,
      ),
    );
    await get(otherCoordinator, 404);
    await get(admin, 404);
    await action(reporter, "claim_intake", {}, 403);

    const verifyTask = item.taskId;
    const revision = item.revision;
    item = await action(coordinator, "claim_intake");
    await action(secondCoordinator, "claim_intake", {}, 409, revision);
    assert.equal(item.taskId, verifyTask);
    assert.equal(item.coordinatorId, coordinator);
    const updatedTeam = await call(admin, "/routing/teams", {
      id: teamId,
      name: teamId,
      members: [secondCoordinator, technician, secondTechnician],
      revision: team.revision,
    });
    await get(coordinator, 404);
    item = await action(secondCoordinator, "transfer_coordinator", {
      reason: "Điều phối ca chiều tiếp nhận",
    });
    assert.equal(item.taskId, verifyTask);
    assert.equal(item.coordinatorId, secondCoordinator);
    assert.equal(
      (await engine.tasks(item.processId))[0]!.assignee,
      secondCoordinator,
    );
    item = await action(secondCoordinator, "accept");
    assert.equal(
      (await engine.tasks(item.processId))[0]!.assignee,
      secondCoordinator,
    );
    item = await action(secondCoordinator, "assign", {
      teamId,
      repairMode: "external",
      approverId: approver,
      dueAt: new Date(Date.now() + 86400000).toISOString(),
    });
    item = await action(technician, "receive");
    const repairTask = item.taskId;
    await pool.query(
      "UPDATE memberships SET enabled=false WHERE subject_id=$1",
      [technician],
    );
    await get(technician, 403);
    await action(
      secondCoordinator,
      "reassign_technician",
      { technicianId: approver, reason: "Kiểm tra người nghiệm thu" },
      400,
    );

    // Inject the response loss after Core completed the assignment, then replay the stored outbox command.
    const change = workflow.changeTaskAssignment.bind(workflow);
    let loseOnce = true;
    workflow.changeTaskAssignment = async (input) => {
      const task = await change(input);
      if (loseOnce) {
        loseOnce = false;
        throw new Error("Lost response after engine assignment");
      }
      return task;
    };
    item = await action(
      secondCoordinator,
      "reassign_technician",
      { technicianId: secondTechnician, reason: "Kỹ thuật viên đã đổi ca" },
      202,
    );
    assert.equal(item.technicianId, technician);
    assert.equal(
      (await engine.tasks(item.processId))[0]!.assignee,
      secondTechnician,
    );
    const pending = (await get(secondCoordinator)).synchronization[0];
    assert.equal(pending.action, "reassign_technician");
    assert.equal(await executeCommand(pool, workflow, pending.id), true);
    item = (await get(secondTechnician)).item;
    assert.equal(item.taskId, repairTask);
    assert.equal(item.technicianId, secondTechnician);
    assert.equal(item.syncStatus, "ready");
    item = await action(secondCoordinator, "replace_approver", {
      approverId: secondApprover,
      reason: "Người nghiệm thu đổi ca",
    });
    assert.equal(item.taskId, repairTask);
    assert.equal(item.approverId, secondApprover);
    await get(approver, 404);
    assert.ok((await get(secondApprover)).item);
    assert.equal(
      (await engine.tasks(item.processId))[0]!.assignee,
      secondTechnician,
    );
    const timeline = (await get(secondCoordinator)).timeline;
    assert.ok(
      timeline.some(
        (e: any) =>
          e.action === "reassign_technician" &&
          e.details.previousTechnicianId === technician,
      ),
    );
    assert.equal(item.facilityWork.mode, "external");
    assert.ok(item.firstResponseAt);
    const work = {
      measures: "Thay bộ nguồn máy chiếu",
      result: "Hình ảnh đã ổn định sau kiểm tra",
    };
    await action(secondTechnician, "submit", work, 403);
    item = await action(secondTechnician, "save_diagnosis", {
      diagnosis: "Xác nhận bộ nguồn mất ổn định",
    });
    item = await action(secondTechnician, "wait_work", {
      blocker: "vendor",
      reviewAt: new Date(Date.now() + 86400000).toISOString(),
      reason: "Đợi nhà cung cấp xác nhận vật tư",
    });
    assert.equal(item.facilityWork.wait.ownerId, secondTechnician);
    assert.equal(
      (await call(secondCoordinator, "/cases?bucket=waiting")).items.some(
        (x: any) => x.id === item.id,
      ),
      true,
    );
    await action(
      secondTechnician,
      "request_budget",
      { amount: 1200000, reason: "Dự toán sửa bộ nguồn" },
      403,
    );
    item = await action(secondTechnician, "resume_work", {
      reason: "Đã có phương án và báo giá",
    });
    item = await action(secondTechnician, "request_budget", {
      amount: 1200000,
      reason: "Dự toán sửa bộ nguồn",
    });
    assert.equal(item.status, "budget_review");
    assert.equal(
      (await engine.tasks(item.processId))[0]!.assignee,
      secondApprover,
    );
    await action(
      secondTechnician,
      "approve_budget",
      { reason: "Không được tự duyệt dự toán" },
      403,
    );
    item = await action(secondApprover, "reject_budget", {
      reason: "Cần xác nhận công bảo hành",
    });
    assert.equal(item.facilityWork.budget.status, "rejected");
    await action(secondTechnician, "save_work", work, 403);
    item = await action(secondTechnician, "request_budget", {
      amount: 1100000,
      reason: "Đã xác nhận lại chi phí",
    });
    item = await action(secondApprover, "approve_budget", {
      reason: "Duyệt dự toán thử nghiệm",
    });
    assert.equal(item.status, "in_progress");
    item = await action(secondTechnician, "save_work", {
      measures: work.measures,
      result: "",
    });
    assert.equal(item.result, "");
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==",
      "base64",
    );
    async function uploadEvidence() {
      const res = await fetch(base + "/cases/" + item.id + "/evidence", {
        method: "POST",
        headers: {
          "X-Test-Member": secondTechnician,
          "Content-Type": "application/octet-stream",
          "Idempotency-Key": randomUUID(),
          "X-File-Name": "demo.png",
          "X-Task-Id": item.taskId,
        },
        body: png,
      });
      assert.equal(res.status, 201, await res.text());
      assert.equal(
        await scanNextEvidence(pool, store, {
          scan: async () => ({ clean: true, version: "synthetic-scanner" }),
          version: async () => "synthetic-scanner",
        }),
        true,
      );
    }
    await action(secondTechnician, "submit", work, 409);
    await uploadEvidence();
    item = await action(secondTechnician, "submit", work);
    const firstReviewTask = item.taskId;
    await action(secondApprover, "approve", {}, 400);
    item = await action(secondApprover, "return_work", {
      reason: "Kiểm tra lại khi chạy liên tục",
    });
    await action(secondTechnician, "submit", work, 409);
    await uploadEvidence();
    item = await action(secondTechnician, "submit", work);
    assert.notEqual(item.taskId, firstReviewTask);
    item = await action(secondApprover, "approve", {
      acceptance: {
        functionPassed: true,
        handoverConfirmed: true,
        functionTest: "Chiếu thử liên tục mười phút",
        handoverTo: "Đơn vị phụ trách giảng đường",
      },
    });
    assert.equal(item.outcome, "resolved");
    assert.equal(await engine.finished(item.processId), true);

    const original = item;
    const linked = (
      await call(
        reporter,
        "/cases",
        { ...report, relatedCaseId: original.id, priority: "urgent" },
        randomUUID(),
        201,
      )
    ).item;
    assert.equal(linked.priority, "urgent");
    assert.equal(
      (await call(reporter, "/cases/" + linked.id)).item.relatedCase.id,
      original.id,
    );
    item = linked;
    await pool.query(
      "UPDATE cases SET response_due_at=now()-interval '1 minute' WHERE id=$1",
      [item.id],
    );
    await remindOverdueIntake(pool);
    await remindOverdueIntake(pool);
    assert.equal(
      (await call(secondCoordinator, "/response-reminders")).items.filter(
        (r: any) => r.caseId === item.id,
      ).length,
      1,
    );
    await call(otherCoordinator, "/response-reminders").then((r) =>
      assert.equal(
        r.items.some((x: any) => x.caseId === item.id),
        false,
      ),
    );
    item = await action(secondCoordinator, "claim_intake");
    const duplicate = (await get(secondCoordinator)).duplicateCandidates.find(
      (x: any) => x.id === original.id,
    );
    assert.ok(duplicate);
    item = await action(secondCoordinator, "mark_duplicate", {
      relatedCaseId: original.id,
      reason: "Cùng thiết bị và cùng sự cố",
    });
    assert.equal(item.outcome, "duplicate");
    assert.equal(await engine.finished(item.processId), true);
    item = (await call(reporter, "/cases", report, randomUUID(), 201)).item;
    item = await action(reporter, "withdraw", {
      reason: "Người báo đã gửi nhầm",
    });
    assert.equal(item.outcome, "withdrawn");
    assert.equal(await engine.finished(item.processId), true);
    item = (await call(reporter, "/cases", report, randomUUID(), 201)).item;
    await call(admin, "/routing/teams", {
      id: teamId,
      name: teamId,
      members: [coordinator, secondCoordinator, secondTechnician],
      revision: updatedTeam.revision,
    });
    item = await action(coordinator, "claim_intake");
    item = await action(coordinator, "reject", {
      reason: "Kiểm tra không tái hiện lỗi",
    });
    assert.equal(item.outcome, "rejected");
    const reports = await call(secondCoordinator, "/reports");
    assert.equal(reports.completed, 1);
    assert.equal(reports.closed_other, 3);
    assert.equal(reports.closed, reports.completed + reports.closed_other);
    assert.equal(
      (await call(secondCoordinator, "/cases?bucket=completed")).items.some(
        (x: any) => x.outcome !== "resolved",
      ),
      false,
    );
    const v2After = await call(reporter, "/cases/" + v2.id);
    assert.equal(v2After.item.definitionId, v2.definitionId);
    assert.equal(v2After.item.packageVersion, "g01@2.0.0");
    assert.equal(v2After.item.taskId, v2.taskId);
    const g03 = await readPack(
      fileURLToPath(new URL("../../../packs/g03/v2", import.meta.url)),
    );
    await installPack(pool, workflow, g03, null);
    await activatePack(pool, workflow, "g03", g03.manifest.version, null);
    const safetyReporter = "88888888-8888-4888-8888-888888888888";
    const safetyCase = (
      await call(
        safetyReporter,
        "/cases",
        {
          ...report,
          title: "Dây điện bị hở tại hành lang",
          safety: { category: "electrical", immediate: true },
        },
        randomUUID(),
        201,
        "g03",
      )
    ).item;
    const safetyPath = "/cases/" + safetyCase.id;
    const safetyOfficer = safetyCase.coordinatorId;
    const deniedOfficer = await member("safety_officer");
    const safetyCall = (
      actor: string,
      path: string,
      body?: unknown,
      status = 200,
    ) => call(actor, path, body, randomUUID(), status, "g03");
    await safetyCall(admin, safetyPath, undefined, 404);
    await safetyCall(deniedOfficer, safetyPath, undefined, 404);
    await safetyCall(
      safetyOfficer,
      safetyPath + "/actions",
      { action: "accept", revision: safetyCase.revision },
      403,
    );
    await safetyCall(
      safetyOfficer,
      safetyPath + "/actions",
      {
        action: "triage_safety",
        revision: safetyCase.revision,
        triage: {
          severity: "routine",
          containment: "Khoanh vùng nguy cơ",
          referred: false,
        },
      },
      400,
    );
    const triaged = (
      await safetyCall(safetyOfficer, safetyPath + "/actions", {
        action: "triage_safety",
        revision: safetyCase.revision,
        triage: {
          severity: "urgent",
          containment: "Đã tách người dùng khỏi khu vực",
          referred: true,
        },
      })
    ).item;
    assert.equal(triaged.safetyDetails.triage.referred, true);
    assert.equal(triaged.taskId, safetyCase.taskId);
    const note = "Ghi chú nội bộ riêng " + suffix;
    await safetyCall(
      safetyOfficer,
      safetyPath + "/internal-notes",
      { body: note },
      201,
    );
    assert.equal(
      (await safetyCall(safetyOfficer, safetyPath + "/internal-notes")).items[0]
        .body,
      note,
    );
    await safetyCall(
      safetyReporter,
      safetyPath + "/internal-notes",
      undefined,
      403,
    );
    await safetyCall(
      deniedOfficer,
      safetyPath + "/internal-notes",
      undefined,
      404,
    );
    assert.equal(
      JSON.stringify(await safetyCall(safetyReporter, safetyPath)).includes(
        note,
      ),
      false,
    );
    assert.equal(
      JSON.stringify(
        await safetyCall(safetyReporter, "/notifications"),
      ).includes(note),
      false,
    );
    await safetyCall(safetyOfficer, safetyPath + "/actions", {
      action: "accept",
      revision: triaged.revision,
    });
  },
);
