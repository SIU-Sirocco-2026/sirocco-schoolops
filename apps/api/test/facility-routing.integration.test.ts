// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import express from "express";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { createSchoolOpsApp } from "../src/schoolops.js";
import { Flowable } from "@sirocco/core/workflow";
import { coreConnectorRouter } from "@sirocco/core/core-connector";
import { pool, migrate } from "../src/db.js";
import { campusRouter } from "../src/campus.js";
import { usageProjection } from "../src/facility-impact.js";
import { safetyRouter } from "../src/safety.js";
import { casesRouter } from "../src/cases.js";
import { readPack, installPack, activatePack } from "../src/packs.js";
import { CoreConnection, RemoteWorkflow } from "../src/remote-core.js";
import { scanNextEvidence } from "../src/evidence.js";
import {
  foundationFilesRouter,
  scanNextFoundationFile,
} from "../src/foundation-files.js";
import { checksum, type EvidenceStore } from "../src/storage.js";
import { remindFacilitySla } from "../src/facility-sla.js";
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
    let corruptReceipt = false;
    const store: EvidenceStore = {
      supportsScanReceipts: true,
      clientId: "synthetic-facility-client",
      promoteWithReceipt: async (key, data) => ({
        id: randomUUID(),
        clientId: corruptReceipt ? "wrong-client" : "synthetic-facility-client",
        objectKey: key,
        objectVersion: checksum(data),
        checksum: checksum(data),
        size: data.length,
        scanVersion: "synthetic-core-receipt",
        scannedAt: new Date().toISOString(),
      }),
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
    app.use("/api/foundation", foundationFilesRouter(pool, store));
    app.use(
      "/api/g01",
      casesRouter({ pool, workflow, store, definitionId: () => undefined }),
    );
    app.use("/api/campus", campusRouter(pool));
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
    const v2Key = randomUUID();
    const v2 = (await call(reporter, "/cases", report, v2Key, 201)).item;
    assert.equal(v2.packageVersion, "g01@2.0.0");

    await pool.query("INSERT INTO asset_categories VALUES($1,$1,12)", [
      assetId,
    ]);
    await pool.query(
      "INSERT INTO campus_units(id,name,kind) VALUES($1,$1,'service')",
      [assetId],
    );
    await pool.query(
      "INSERT INTO asset_details(asset_id,inventory_code,category_id,unit_id,manufacturer,model,acquired_on,state,criticality,purchase_cost) VALUES($1,$1,$1,$1,'Fixture','Fixture',CURRENT_DATE,'retired','normal',0)",
      [assetId],
    );
    const catalogBefore = await call(reporter, "/catalog");
    assert.equal(catalogBefore.assets.find((asset: { id: string }) => asset.id === assetId)?.state, "retired");
    const retiredKey = randomUUID();
    const retired = await call(reporter, "/cases", report, retiredKey, 409);
    assert.equal(retired.error.code, "ASSET_RETIRED");
    const rejectedRows = await pool.query(
      "SELECT 1 FROM cases WHERE idempotency_key=$1",
      [retiredKey],
    );
    assert.equal(rejectedRows.rowCount, 0);
    assert.equal(
      (await call(reporter, "/cases", report, v2Key)).item.taskId,
      v2.taskId,
    );
    const roomOnly = await call(
      reporter,
      "/cases",
      { ...report, assetId: null },
      randomUUID(),
      201,
    );
    assert.equal(roomOnly.item.assetId, null);
    await pool.query(
      "UPDATE asset_details SET state='operational' WHERE asset_id=$1",
      [assetId],
    );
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
      const upload = await res.json();
      assert.equal(res.status, 201, JSON.stringify(upload));
      const stored = (
        await pool.query("SELECT * FROM evidence WHERE id=$1", [upload.item.id])
      ).rows[0];
      assert.equal(stored.receipt_required, true);
      assert.equal(stored.scan_receipt, null);
      await assert.rejects(
        pool.query("UPDATE evidence SET scan_status='clean' WHERE id=$1", [
          upload.item.id,
        ]),
        { code: "23514" },
      );
      corruptReceipt = true;
      assert.equal(
        await scanNextEvidence(pool, store, {
          scan: async () => ({
            clean: true,
            message: "clean fixture",
            version: "preflight",
          }),
          version: async () => "preflight",
        }),
        false,
      );
      assert.equal(
        (
          await pool.query("SELECT scan_status FROM evidence WHERE id=$1", [
            upload.item.id,
          ])
        ).rows[0].scan_status,
        "error",
      );
      corruptReceipt = false;
      await pool.query(
        "UPDATE evidence SET next_attempt_at=now() WHERE id=$1",
        [upload.item.id],
      );
      assert.equal(
        await scanNextEvidence(pool, store, {
          scan: async () => ({ clean: true, version: "synthetic-scanner" }),
          version: async () => "synthetic-scanner",
        }),
        true,
      );
      const verified = (
        await pool.query("SELECT * FROM evidence WHERE id=$1", [upload.item.id])
      ).rows[0];
      assert.equal(verified.scan_status, "clean");
      assert.equal(verified.scan_receipt.clientId, "synthetic-facility-client");
      assert.equal(verified.scan_receipt.checksum, verified.checksum);
      assert.equal(verified.scan_receipt.objectKey, verified.object_key);
      assert.equal(verified.scan_receipt.scanVersion, verified.scan_version);
      assert.equal(verified.task_id, item.taskId);
      const scanned = (
        await pool.query(
          "SELECT details FROM case_events WHERE case_id=$1 AND action='evidence_scanned' ORDER BY id DESC LIMIT 1",
          [item.id],
        )
      ).rows[0].details;
      assert.equal(scanned.scanReceiptId, verified.scan_receipt.id);
      assert.equal(scanned.objectVersion, verified.checksum);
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
    const recurrent = (
      await call(
        reporter,
        "/cases",
        {
          ...report,
          description: "Máy chiếu mất tín hiệu trở lại sau khi hồ sơ trước đã hoàn tất.",
          relatedCaseId: original.id,
        },
        randomUUID(),
        201,
      )
    ).item;
    assert.notEqual(recurrent.id, original.id);
    assert.equal(recurrent.status, "verification");
    assert.equal(recurrent.outcome, null);
    assert.equal(
      (await call(reporter, "/cases/" + recurrent.id)).item.relatedCase.id,
      original.id,
    );
    assert.equal(
      (await call(reporter, "/cases/" + original.id)).item.outcome,
      "resolved",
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
    const previousSafety = (
      await call(safetyReporter, "/cases", {
        ...report,
        title: "G03 phiên bản cũ",
        safety: { category: "electrical", immediate: false },
      }, randomUUID(), 201, "g03")
    ).item;
    const g03V3 = await readPack(
      fileURLToPath(new URL("../../../packs/g03/v3", import.meta.url)),
    );
    await installPack(pool, workflow, g03V3, null);
    await activatePack(pool, workflow, "g03", g03V3.manifest.version, null);
    const pinnedSafety = (await call(
      safetyReporter, "/cases/" + previousSafety.id, undefined, randomUUID(), 200, "g03",
    )).item;
    assert.equal(pinnedSafety.adapter, "safety-v2");
    assert.equal(pinnedSafety.taskId, previousSafety.taskId);
    const safetyCase = (
      await call(
        safetyReporter,
        "/cases",
        {
          ...report,
          title: "Dây điện bị hở tại hành lang " + suffix,
          safety: { category: "electrical", immediate: true },
        },
        randomUUID(),
        201,
        "g03",
      )
    ).item;
    assert.equal(safetyCase.adapter, "safety-v3");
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
    const unconfirmed = await safetyCall(
      safetyOfficer, safetyPath + "/actions",
      {
        action: "triage_safety",
        revision: safetyCase.revision,
        triage: { severity: "urgent", containment: "Khoanh vùng nguy cơ", referred: false },
      }, 400,
    );
    assert.equal(unconfirmed.error.code, "SAFETY_REFERRAL_REQUIRED");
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
    const acceptedSafety = (
      await safetyCall(safetyOfficer, safetyPath + "/actions", {
        action: "accept",
        revision: triaged.revision,
      })
    ).item;
    await t.test(
      "G03 v3 transfers scoped access with a stable task and denies old file URLs with an unexpired JWT",
      async () => {
        const assigned = await member("safety_officer");
        const originalApprover = await member("safety_officer");
        const unrelatedReporter = await member("safety_reporter");
        const assignedCase = (
          await safetyCall(safetyOfficer, safetyPath + "/actions", {
            action: "assign",
            revision: acceptedSafety.revision,
            technicianId: assigned,
            approverId: originalApprover,
            dueAt: new Date(Date.now() + 86400000).toISOString(),
          })
        ).item;
        const received = (
          await safetyCall(assigned, safetyPath + "/actions", {
            action: "receive",
            revision: assignedCase.revision,
          })
        ).item;
        const safetyBase = base.replace(/g01$/, "g03");
        const evidencePath = safetyPath + "/evidence";
        const uploaded = await fetch(safetyBase + evidencePath, {
          method: "POST",
          headers: {
            "X-Test-Member": assigned,
            "Content-Type": "application/octet-stream",
            "Idempotency-Key": randomUUID(),
            "X-File-Name": "synthetic-safety.png",
            "X-Task-Id": received.taskId,
          },
          body: png,
        });
        const payload = await uploaded.json();
        assert.equal(uploaded.status, 201, JSON.stringify(payload));
        assert.equal(
          await scanNextEvidence(pool, store, {
            scan: async () => ({ clean: true, version: "synthetic-safety" }),
            version: async () => "synthetic-safety",
          }),
          true,
        );
        const download = evidencePath + "/" + payload.item.id + "/download";
        const file = (actor: string) =>
          fetch(safetyBase + download, { headers: { "X-Test-Member": actor } });
        const scoped = async (actor: string, visible: boolean) => {
          const list = await safetyCall(actor, "/cases?q=" + suffix);
          assert.equal(list.total, visible ? 1 : 0);
          assert.equal(list.items.some((entry: { id: string }) => entry.id === safetyCase.id), visible);
          const summary = await safetyCall(actor, "/reports");
          if (visible) assert.ok(summary.total >= 1);
          else assert.equal(summary.total, 0);
          const notices = await safetyCall(actor, "/notifications");
          assert.equal(
            notices.items.some((entry: { caseId: string }) => entry.caseId === safetyCase.id),
            visible,
          );
          assert.equal(JSON.stringify(notices).includes(note), false);
          await safetyCall(actor, safetyPath, undefined, visible ? 200 : 404);
          await safetyCall(actor, evidencePath, undefined, visible ? 200 : 404);
          await safetyCall(actor, safetyPath + "/export", undefined, 404);
          const response = await file(actor);
          assert.equal(response.status, visible ? 200 : 404);
          if (visible)
            assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
          else {
            assert.equal(response.headers.has("content-disposition"), false);
            assert.equal((await response.text()).includes("synthetic-safety.png"), false);
          }
        };
        for (const actor of [safetyReporter, safetyOfficer, assigned, originalApprover])
          await scoped(actor, true);
        for (const actor of [admin, deniedOfficer, unrelatedReporter, reporter])
          await scoped(actor, false);
        const { privateKey, publicKey } = await generateKeyPair("RS256");
        const issuer = "https://safety-identity.schoolops.test";
        const audience = "schoolops-api";
        const realApp = createSchoolOpsApp({
          pool, workflow, store, issuer, audience,
          key: createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "safety-test" }] }),
          technicianId: assigned,
          definitionId: () => undefined,
          readiness: async () => ({}),
          enabledPacks: ["g03"],
        });
        const realServer = realApp.listen(0, "127.0.0.1");
        await once(realServer, "listening");
        try {
          const realBase = "http://127.0.0.1:" +
            (realServer.address() as AddressInfo).port + "/api/g03";
          const expiry = Math.floor(Date.now() / 1000) + 300;
          const tokenFor = (id: string) => new SignJWT({ preferred_username: id })
            .setSubject(id).setIssuer(issuer).setAudience(audience).setIssuedAt()
            .setExpirationTime(expiry).setProtectedHeader({ alg: "RS256", kid: "safety-test" }).sign(privateKey);
          const oldToken = await tokenFor(assigned);
          const request = (path: string, token = oldToken) =>
            fetch(realBase + path, { headers: { Authorization: "Bearer " + token } });
          const beforeFile = await request(download);
          assert.equal(beforeFile.status, 200);
          assert.deepEqual(Buffer.from(await beforeFile.arrayBuffer()), png);
          const handoff = {
            action: "reassign_technician",
            revision: received.revision,
            technicianId: deniedOfficer,
            reason: "Bàn giao ca an toàn sau khi đổi ca trực",
          };
          await safetyCall(assigned, safetyPath + "/actions", handoff, 403);
          await safetyCall(admin, safetyPath + "/actions", handoff, 404);
          await safetyCall(safetyOfficer, safetyPath + "/actions", {
            ...handoff, technicianId: secondTechnician,
          }, 409);
          const switched = (await safetyCall(safetyOfficer, safetyPath + "/actions", handoff)).item;
          assert.equal(switched.technicianId, deniedOfficer);
          assert.equal(switched.taskId, received.taskId);
          assert.equal(switched.processId, received.processId);
          assert.equal((await engine.tasks(switched.processId))[0]!.assignee, deniedOfficer);
          await safetyCall(safetyOfficer, safetyPath + "/actions", handoff, 409);
          await scoped(assigned, false);
          await scoped(deniedOfficer, true);
          for (const path of [safetyPath, evidencePath, download])
            assert.equal((await request(path)).status, 404);
          assert.equal((await (await request("/cases?q=" + suffix)).json()).total, 0);
          const denied = await request(download);
          assert.equal(denied.headers.has("content-disposition"), false);
          assert.equal((await denied.text()).includes("synthetic-safety.png"), false);
          const updated = await safetyCall(safetyOfficer, safetyPath);
          assert.ok(updated.timeline.some((event: any) =>
            event.action === "reassign_technician" && event.details.reason === handoff.reason));
          const newToken = await tokenFor(deniedOfficer);
          assert.equal((await request(download, newToken)).status, 200);
          const work = (await safetyCall(deniedOfficer, safetyPath + "/actions", {
            action: "submit",
            revision: switched.revision,
            measures: "Dọn vật cản trong tình huống thử",
            result: "Đã kiểm tra lối thoát trong dữ liệu thử",
          })).item;
          assert.equal(work.status, "acceptance");
          const approvalToken = await tokenFor(originalApprover);
          assert.equal((await request(download, approvalToken)).status, 200);
          await safetyCall(safetyOfficer, safetyPath + "/actions", {
            action: "replace_approver", revision: work.revision,
            approverId: deniedOfficer, reason: "Kiểm tra tách người sửa và người duyệt",
          }, 400);
          const changedApprover = (await safetyCall(safetyOfficer, safetyPath + "/actions", {
            action: "replace_approver", revision: work.revision,
            approverId: safetyOfficer, reason: "Cán bộ nghiệm thu đã đổi ca",
          })).item;
          assert.equal(changedApprover.taskId, work.taskId);
          assert.equal((await engine.tasks(work.processId))[0]!.assignee, safetyOfficer);
          await scoped(originalApprover, false);
          assert.equal((await request(download, approvalToken)).status, 404);
          await pool.query("UPDATE memberships SET roles=ARRAY['technician'] WHERE subject_id=$1", [
            deniedOfficer,
          ]);
          await scoped(deniedOfficer, false);
          assert.equal((await request(download, newToken)).status, 404);
          await pool.query("UPDATE memberships SET enabled=false WHERE subject_id=$1", [
            deniedOfficer,
          ]);
          assert.equal((await request(download, newToken)).status, 403);
          assert.ok(Math.floor(Date.now() / 1000) < expiry);
        } finally {
          realServer.closeAllConnections();
          await new Promise<void>((resolve) => realServer.close(() => resolve()));
        }
      },
    );
    await t.test(
      "G01 v4 ties every budget decision and actual expense to a revision, while old cases keep their adapter",
      async () => {
        const prior = await call(reporter, "/cases/" + v2.id);
        const v4 = await readPack(
          fileURLToPath(new URL("../../../packs/g01/v4", import.meta.url)),
        );
        v4.manifest.version =
          "4.0." + Number.parseInt(randomUUID().slice(0, 8), 16);
        await installPack(pool, workflow, v4, null);
        await activatePack(pool, workflow, "g01", v4.manifest.version, null);
        const routing = (await call(admin, "/routing")).slaPolicy;
        const config = { ...routing.config, pauseReasons: ["vendor"] };
        await call(
          coordinator,
          "/routing/sla-policy",
          { revision: routing.revision, config },
          randomUUID(),
          403,
        );
        const pinned = await call(admin, "/routing/sla-policy", {
          revision: routing.revision,
          config,
        });
        await call(
          admin,
          "/routing/sla-policy",
          { revision: routing.revision, config },
          randomUUID(),
          409,
        );
        async function fundedCase() {
          item = (await call(reporter, "/cases", report, randomUUID(), 201))
            .item;
          assert.equal(item.packageVersion, "g01@" + v4.manifest.version);
          assert.equal(item.adapter, "facility-v3");
          item = await action(coordinator, "claim_intake");
          item = await action(coordinator, "accept");
          item = await action(coordinator, "assign", {
            technicianId: secondTechnician,
            approverId: secondApprover,
            dueAt: new Date(Date.now() + 86400000).toISOString(),
            repairMode: "funded",
          });
          item = await action(secondTechnician, "receive");
          item = await action(secondTechnician, "save_diagnosis", {
            diagnosis: "Nguồn máy chiếu hỏng trong môi trường thử",
          });
        }
        const reason = "Dự toán thay nguồn và kiểm định",
          scope = "Bộ nguồn máy chiếu và công thay thế";
        const request = (amount: number, otherScope = scope) =>
          action(secondTechnician, "request_budget", {
            amount,
            scope: otherScope,
            reason,
          });
        const estimate = () => item.facilityWork.costs.estimates.at(-1);
        const decide = (actionName: string, proposal = estimate()) =>
          action(secondApprover, actionName, {
            reason: "Đã xem chi tiết dự toán giả lập",
            estimateRevision: proposal.revision,
            estimateHash: proposal.hash,
          });
        const contested = (
          await call(reporter, "/cases", report, randomUUID(), 201)
        ).item;
        const claim = (actor: string) =>
          fetch(base + "/cases/" + contested.id + "/actions", {
            method: "POST",
            headers: {
              "X-Test-Member": actor,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              action: "claim_intake",
              revision: contested.revision,
            }),
          });
        const claims = await Promise.all([
          claim(coordinator),
          claim(secondCoordinator),
        ]);
        assert.equal(claims.filter((r) => r.status === 409).length, 1);
        assert.equal(
          claims.filter((r) => r.status === 200 || r.status === 202).length,
          1,
        );
        const winner = (await call(coordinator, "/cases/" + contested.id)).item;
        assert.ok(
          [coordinator, secondCoordinator].includes(winner.coordinatorId),
        );
        assert.equal(
          (await engine.tasks(winner.processId))[0]!.assignee,
          winner.coordinatorId,
        );
        assert.equal(
          (
            await pool.query(
              "SELECT count(*)::int AS count FROM case_events WHERE case_id=$1 AND action='claim_intake'",
              [contested.id],
            )
          ).rows[0].count,
          1,
        );
        await fundedCase();
        assert.equal(item.sla.policyRevision, pinned.revision);
        assert.ok(item.sla.firstResponseAt);
        const restriction = {
          action: "restrict",
          caseRevision: item.revision,
          revision: null,
          scope: "room",
          state: "restricted",
          description: "Lớp thử nghiệm cần tránh sử dụng phòng",
          reason: "Máy chiếu không đạt điều kiện sử dụng đã xác nhận",
          temporaryMeasure: "Chuyển lớp sang phòng dự phòng",
          ownerId: coordinator,
          reviewAt: new Date(Date.now() + 86400000).toISOString(),
        };
        const impactPath = (id: string) => "/cases/" + id + "/impact";
        await call(
          secondTechnician,
          impactPath(item.id),
          restriction,
          randomUUID(),
          403,
        );
        const restricted = await call(
          coordinator,
          impactPath(item.id),
          restriction,
        );
        assert.equal(restricted.item.confirmedMinutes, null);
        await call(
          coordinator,
          impactPath(item.id),
          restriction,
          randomUUID(),
          409,
        );
        item = (await get(coordinator)).item;
        const restore = {
          action: "restore",
          caseRevision: item.revision,
          revision: restricted.item.revision,
          scope: "room",
          reason: "Xác nhận đã kiểm tra điều kiện sử dụng",
          verification: "Đã kiểm tra tại phòng cùng bên tiếp nhận",
        };
        await call(
          coordinator,
          impactPath(item.id),
          restore,
          randomUUID(),
          409,
        );
        const mainId = item.id;
        async function extraImpact(state: string) {
          item = (await call(reporter, "/cases", report, randomUUID(), 201))
            .item;
          item = await action(coordinator, "claim_intake");
          await call(coordinator, impactPath(item.id), {
            ...restriction,
            caseRevision: item.revision,
            state,
          });
          return (await get(coordinator)).item;
        }
        const another = await extraImpact("suspended");
        await call(coordinator, impactPath(another.id), {
          ...restriction,
          caseRevision: another.revision,
          scope: "asset",
          state: "suspended",
        });
        const mainAsset = await call(coordinator, impactPath(mainId), {
          ...restriction,
          caseRevision: restore.caseRevision,
          scope: "asset",
        });
        assert.equal(
          (await usageProjection(pool, roomId, assetId)).room.activeIncidents,
          2,
        );
        const duplicate = await extraImpact("restricted");
        assert.equal(
          (await usageProjection(pool, roomId, assetId)).room.activeIncidents,
          3,
        );
        item = duplicate;
        item = await action(coordinator, "mark_duplicate", {
          relatedCaseId: another.id,
          reason: "Phản ánh cùng sự cố thiết bị ở phòng thử",
        });
        assert.equal(item.outcome, "duplicate");
        assert.equal(
          (await usageProjection(pool, roomId, assetId)).room.activeIncidents,
          2,
        );
        item = (await call(coordinator, "/cases/" + mainId)).item;
        const newer = await call(admin, "/routing/sla-policy", {
          revision: pinned.revision,
          config: { ...config, pauseReasons: [] },
        });
        item = await action(secondTechnician, "wait_work", {
          blocker: "vendor",
          reason: "Đang đợi báo giá từ đơn vị cung ứng",
          reviewAt: new Date(Date.now() + 3600000).toISOString(),
        });
        assert.equal(item.sla.paused, true);
        assert.equal(item.sla.resolutionDueAt, null);
        assert.equal(item.sla.policyRevision, pinned.revision);
        const repairTask = item.taskId;
        await action(
          coordinator,
          "reassign_technician",
          {
            technicianId: technician,
            reason: "Thử từ chối người đã bị vô hiệu",
          },
          409,
        );
        const relief = await member("technician");
        item = await action(coordinator, "reassign_technician", {
          technicianId: relief,
          reason: "Bàn giao người theo dõi khi đang chờ",
        });
        assert.equal(item.taskId, repairTask);
        assert.equal(item.facilityWork.wait.ownerId, relief);
        const waitingReport = await call(coordinator, "/analytics");
        const waitingPeriod = new URLSearchParams(waitingReport.period);
        waitingPeriod.delete("zone");
        waitingPeriod.set("metric", "waiting");
        const waitingPath = "/analytics/cases?" + waitingPeriod.toString();
        const waitingCases = await call(coordinator, waitingPath);
        assert.equal(waitingCases.total, waitingReport.waiting.cases);
        const waiting = waitingCases.items.find((entry: any) => entry.id === item.id).wait;
        assert.equal(waiting.ownerId, relief);
        assert.equal(waiting.ownerName, "technician");
        assert.equal(waiting.reason, "Đang đợi báo giá từ đơn vị cung ứng");
        assert.equal(waiting.reviewAt, item.facilityWork.wait.reviewAt);
        assert.ok(typeof waiting.ageMinutes === "number" && waiting.ageMinutes >= 0);
        assert.equal((await call(otherCoordinator, waitingPath)).total, 0);
        assert.equal(item.sla.paused, true);
        await get(secondTechnician, 404);
        item = await action(coordinator, "reassign_technician", {
          technicianId: secondTechnician,
          reason: "Chuyển lại người xử lý ban đầu",
        });
        assert.equal(item.facilityWork.wait.ownerId, secondTechnician);
        assert.equal(item.sla.paused, true);
        const overdue = new Date(Date.now() - 60000).toISOString();
        await pool.query(
          "UPDATE cases SET facility_work=jsonb_set(facility_work,'{wait,reviewAt}',to_jsonb($2::text)) WHERE id=$1",
          [item.id, overdue],
        );
        await Promise.all([remindFacilitySla(pool), remindFacilitySla(pool)]);
        assert.equal(
          (
            await pool.query(
              "SELECT count(*)::int AS count FROM facility_sla_reminders WHERE case_id=$1 AND kind='review'",
              [item.id],
            )
          ).rows[0].count,
          1,
        );
        assert.ok(
          (await call(secondTechnician, "/sla-reminders")).items.some(
            (n: any) => n.caseId === item.id && n.kind === "review",
          ),
        );
        assert.equal(
          (await call(otherCoordinator, "/sla-reminders")).items.some(
            (n: any) => n.caseId === item.id,
          ),
          false,
        );
        item = await action(secondTechnician, "resume_work", {
          reason: "Đã nhận báo giá từ đơn vị cung ứng",
        });
        assert.equal(item.sla.paused, false);
        assert.ok(item.sla.resolutionDueAt);
        await pool.query(
          "UPDATE cases SET facility_sla=jsonb_set(facility_sla,'{resolutionDueAt}',to_jsonb($2::text)) WHERE id=$1",
          [item.id, overdue],
        );
        item = await action(coordinator, "set_priority", {
          priority: "high",
          reason: "Phòng sắp đến ca học thử nghiệm",
        });
        assert.equal(item.sla.resolutionBreachedAt, overdue);
        assert.equal(item.sla.policyRevision, pinned.revision);
        await action(
          secondTechnician,
          "request_budget",
          { amount: 1000000, reason },
          400,
        );
        item = await request(1000000);
        const first = estimate();
        assert.equal(first.revision, 1);
        assert.match(first.hash, /^[a-f0-9]{64}$/);
        await action(
          secondTechnician,
          "approve_budget",
          {
            reason,
            estimateRevision: first.revision,
            estimateHash: first.hash,
          },
          403,
        );
        await action(
          secondApprover,
          "approve_budget",
          {
            reason,
            estimateRevision: first.revision,
            estimateHash: "0".repeat(64),
          },
          409,
        );
        item = await decide("approve_budget");
        assert.equal(estimate().decision.hash, first.hash);
        assert.equal(
          (await get(secondTechnician)).item.actions.includes("submit"),
          false,
        );
        item = await action(secondTechnician, "record_actual_cost", {
          amount: 1250000,
          reason: "Có thêm chi phí thực tế đã phát sinh",
          scopeChanged: true,
        });
        assert.equal(item.facilityWork.costs.actuals.length, 1);
        await action(secondTechnician, "submit", work, 403);
        await action(
          secondTechnician,
          "request_budget",
          { amount: 1249999, scope, reason },
          409,
        );
        item = await request(
          1250000,
          "Bộ nguồn máy chiếu và phí kiểm định bổ sung",
        );
        const second = estimate();
        assert.equal(second.revision, 2);
        assert.notEqual(second.hash, first.hash);
        assert.equal(
          second.actualHash,
          item.facilityWork.costs.actuals[0].hash,
        );
        await action(
          secondApprover,
          "approve_budget",
          {
            reason,
            estimateRevision: first.revision,
            estimateHash: first.hash,
          },
          409,
        );
        item = await decide("approve_budget");
        assert.equal(estimate().decision.amount, 1250000);
        assert.equal(
          item.facilityWork.costs.estimates[0].decision.amount,
          1000000,
        );
        const firstRepairTask = item.taskId;
        await uploadEvidence();
        item = await action(secondTechnician, "submit", work);
        const firstApprovalTask = item.taskId;
        const returnReason = "Cần kiểm tra lại máy chiếu sau khi chạy liên tục";
        item = await action(secondApprover, "return_work", { reason: returnReason });
        assert.notEqual(item.taskId, firstRepairTask);
        const secondRepairTask = item.taskId;
        const returned = (await get(secondTechnician)).timeline.find(
          (event: any) => event.action === "return_work",
        );
        assert.equal(returned.details.reason, returnReason);
        const beforeEvidence = await call(
          secondTechnician,
          "/cases/" + item.id + "/actions",
          { action: "submit", revision: item.revision, ...work },
          randomUUID(),
          409,
        );
        assert.equal(beforeEvidence.error.code, "EVIDENCE_REQUIRED");
        assert.equal((await get(secondTechnician)).item.revision, item.revision);
        await uploadEvidence();
        item = await action(secondTechnician, "submit", work);
        assert.notEqual(item.taskId, firstApprovalTask);
        const submissions = (await get(secondApprover)).timeline.filter(
          (event: any) => event.action === "submit",
        );
        assert.equal(submissions.length, 2);
        assert.equal(submissions[0].details.evidence.length, 1);
        const submitted = submissions[1];
        assert.equal(submitted.details.evidence.length, 1);
        assert.notEqual(
          submitted.details.evidence[0].scanReceiptId,
          submissions[0].details.evidence[0].scanReceiptId,
        );
        assert.equal(
          submitted.details.costVerification.estimateHash,
          second.hash,
        );
        assert.equal(
          submitted.details.costVerification.actualHash,
          second.actualHash,
        );
        item = await action(secondApprover, "approve", {
          acceptance: {
            functionPassed: true,
            handoverConfirmed: true,
            functionTest: "Đã thử máy chiếu hoạt động ổn định",
            handoverTo: "Phòng vận hành thử",
          },
        });
        assert.equal(item.outcome, "resolved");
        assert.equal(await engine.finished(item.processId), true);
        assert.equal(
          (await usageProjection(pool, roomId, assetId)).room.activeIncidents,
          2,
        );
        const restored = await call(coordinator, impactPath(item.id), {
          ...restore,
          caseRevision: item.revision,
          confirmedEndAt: new Date().toISOString(),
        });
        assert.equal(restored.item.state, "restored");
        assert.equal(restored.item.confirmedMinutes, null);
        assert.equal(restored.item.restoredBy, coordinator);
        assert.ok(Number.isFinite(Date.parse(restored.item.restoredAt)));
        const assetRestored = await call(coordinator, impactPath(item.id), {
          ...restore,
          caseRevision: restored.caseRevision,
          revision: mainAsset.item.revision,
          scope: "asset",
        });
        assert.equal(assetRestored.item.state, "restored");
        const stillRestricted = await usageProjection(pool, roomId, assetId);
        assert.equal(stillRestricted.room.status, "suspended");
        assert.equal(stillRestricted.room.activeIncidents, 1);
        assert.equal(stillRestricted.asset?.status, "suspended");
        assert.equal(stillRestricted.asset?.activeIncidents, 1);
        const location =
          base.replace(/g01$/, "campus") +
          "/usage?roomId=" +
          encodeURIComponent(roomId) +
          "&assetId=" +
          encodeURIComponent(assetId);
        const projection = await fetch(location, {
          headers: { "X-Test-Member": otherCoordinator },
        });
        assert.equal(projection.status, 200);
        assert.deepEqual(await projection.json(), {
          room: { status: "suspended" },
          asset: { status: "suspended" },
          effectiveStatus: "suspended",
        });
        await call(
          otherCoordinator,
          impactPath(item.id),
          undefined,
          randomUUID(),
          404,
        );
        const analytics = await call(coordinator, "/analytics");
        assert.equal(analytics.packId, "g01");
        assert.ok(analytics.firstResponse.samples > 0);
        assert.ok(analytics.outcomes.resolved > 0);
        assert.ok(analytics.impactDuration.missing > 0);
        const window =
          "&from=" +
          analytics.period.from +
          "&to=" +
          analytics.period.to +
          "&asOf=" +
          encodeURIComponent(analytics.period.asOf);
        const drill = await call(
          coordinator,
          "/analytics/cases?metric=outcome:resolved" + window,
        );
        assert.equal(drill.total, analytics.outcomes.resolved);
        assert.ok(drill.items.some((entry: any) => entry.id === item.id));
        const deniedDrill = await call(
          otherCoordinator,
          "/analytics/cases?metric=outcome:resolved" + window,
        );
        assert.equal(
          deniedDrill.items.some((entry: any) => entry.id === item.id),
          false,
        );
        await call(
          coordinator,
          "/analytics?from=2020-01-01&to=2026-01-01",
          undefined,
          randomUUID(),
          400,
        );
        await safetyCall(safetyOfficer, "/analytics", undefined, 404);
        const verifier = await import(
          new URL("../../../scripts/verify-case-evidence.mjs", import.meta.url)
            .href
        );
        const exportPath = "/cases/" + item.id + "/export";
        const exported = await call(secondApprover, exportPath);
        assert.equal(verifier.verifyCaseEvidence(exported).ok, true);
        assert.throws(
          () => verifier.verifyCaseEvidence({
            ...exported,
            manifest: { ...exported.manifest, packId: "g02" },
          }),
          /Unsupported pack/,
        );
        assert.equal(exported.manifest.caseId, item.id);
        const exportedFiles = exported.manifest.entries.filter((entry: any) =>
          entry.path.startsWith("evidence/"),
        );
        assert.equal(exportedFiles.length, 2);
        assert.deepEqual(
          exportedFiles.map((entry: any) => entry.file.taskId).sort(),
          [firstRepairTask, secondRepairTask].sort(),
        );
        const entryJson = (path: string) =>
          JSON.parse(Buffer.from(exported.content[path], "base64").toString("utf8"));
        const exportedCase = entryJson("case.json");
        assert.equal(exportedCase.outcome, "resolved");
        assert.equal(exportedCase.facilityWork.acceptance.handoverTo, "Phòng vận hành thử");
        assert.equal(exportedCase.facilityWork.acceptance.functionPassed, true);
        assert.ok(Number.isFinite(Date.parse(exportedCase.closedAt)));
        const handover = entryJson("audit.json").find((event: any) => event.action === "approve");
        assert.equal(handover.actor_id, secondApprover);
        assert.ok(Number.isFinite(Date.parse(handover.created_at)));
        assert.equal(handover.details.handoverTo, exportedCase.facilityWork.acceptance.handoverTo);
        assert.deepEqual(await call(secondApprover, exportPath), exported);
        await call(otherCoordinator, exportPath, undefined, randomUUID(), 404);
        await call(
          coordinator,
          "/cases/" + safetyCase.id + "/export",
          undefined,
          randomUUID(),
          404,
        );
        await safetyCall(safetyOfficer, safetyPath + "/export", undefined, 404);
        const bad = structuredClone(exported);
        const fileEntry = bad.manifest.entries.find((entry: any) =>
          entry.path.startsWith("evidence/"),
        );
        const mutated = Buffer.from(bad.content[fileEntry.path], "base64");
        mutated[0] ^= 1;
        bad.content[fileEntry.path] = mutated.toString("base64");
        assert.throws(
          () => verifier.verifyCaseEvidence(bad),
          /Checksum mismatch/,
        );
        const stored = (
          await pool.query("SELECT object_key FROM evidence WHERE id=$1", [
            fileEntry.file.id,
          ])
        ).rows[0];
        const preserved = bytes.get(stored.object_key)!;
        bytes.set(stored.object_key, mutated);
        try {
          const error = await call(
            secondApprover,
            exportPath,
            undefined,
            randomUUID(),
            409,
          );
          assert.equal(error.error.code, "FILE_INTEGRITY");
        } finally {
          bytes.set(stored.object_key, preserved);
        }
        assert.deepEqual(await call(secondApprover, exportPath), exported);
        await fundedCase();
        assert.equal(item.sla.policyRevision, newer.revision);
        item = await request(1000000);
        item = await decide("reject_budget");
        assert.equal(
          (await get(coordinator)).item.actions.includes(
            "close_without_repair",
          ),
          true,
        );
        await action(
          secondTechnician,
          "close_without_repair",
          { reason: "Dự toán bị từ chối và chưa có phương án sửa" },
          403,
        );
        item = await action(coordinator, "close_without_repair", {
          reason: "Dự toán bị từ chối và chưa có phương án sửa",
        });
        assert.equal(item.outcome, "unresolved");
        assert.equal(await engine.finished(item.processId), true);
        const old = await call(reporter, "/cases/" + v2.id);
        assert.equal(old.item.packageVersion, prior.item.packageVersion);
        assert.equal(old.item.taskId, prior.item.taskId);

        await fundedCase();
        const setApproverRole = (roles: string[]) =>
          pool.query("UPDATE memberships SET roles=$2 WHERE subject_id=$1", [
            secondApprover,
            roles,
          ]);
        try {
          await setApproverRole(["technician"]);
          assert.equal(
            (await call(coordinator, "/catalog")).canAssignBudgetApprover,
            true,
          );
          item = await request(1000000);
          assert.equal(item.status, "budget_review");
          assert.equal(item.requiresBudgetApprover, true);
          const pending = item;
          const proposal = estimate();
          const queue = "/cases?mine=true&bucket=budget_assignment&q=" + item.code;
          const decision = {
            reason,
            estimateRevision: proposal.revision,
            estimateHash: proposal.hash,
          };

          const checkQueue = async () => {
            const detail = (await get(coordinator)).item;
            assert.equal(detail.requiresBudgetApprover, true);
            assert.equal(detail.requiresAction, true);
            assert.ok(detail.actions.includes("replace_approver"));
            assert.deepEqual(
              (await call(coordinator, queue)).items.map(
                (entry: { id: string }) => entry.id,
              ),
              [pending.id],
            );
            assert.equal((await call(otherCoordinator, queue)).total, 0);
          };
          await checkQueue();
          await action(secondApprover, "approve_budget", decision, 404);

          await setApproverRole(["approver"]);
          assert.equal((await get(coordinator)).item.requiresBudgetApprover, false);
          assert.equal((await call(coordinator, queue)).total, 0);
          assert.ok(
            (await get(secondApprover)).item.actions.includes("approve_budget"),
          );

          await pool.query("UPDATE memberships SET enabled=false WHERE subject_id=$1", [
            secondApprover,
          ]);
          await checkQueue();
          await action(secondApprover, "approve_budget", decision, 403);

          item = await action(coordinator, "replace_approver", {
            approverId: approver,
            reason: "Người duyệt dự toán đã ngừng hoạt động",
          });
          assert.equal(item.revision, pending.revision + 1);
          assert.equal(item.processId, pending.processId);
          assert.equal(item.taskId, pending.taskId);
          assert.deepEqual(estimate(), proposal);
          assert.equal((await engine.tasks(item.processId))[0]!.assignee, approver);
          assert.equal((await call(coordinator, queue)).total, 0);
          item = await action(approver, "approve_budget", decision);
          assert.equal(item.status, "in_progress");
          assert.equal(estimate().decision.hash, proposal.hash);
          assert.equal(estimate().decision.actorId, approver);
          const repair = item;
          const alternatives = await Promise.all([
            member("technician"),
            member("technician"),
          ]);
          const changes = await Promise.all(
            alternatives.map((technicianId) =>
              fetch(base + "/cases/" + repair.id + "/actions", {
                method: "POST",
                headers: {
                  "X-Test-Member": coordinator,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  action: "reassign_technician",
                  technicianId,
                  reason: "Điều chỉnh người phụ trách ca thử",
                  revision: repair.revision,
                }),
              }),
            ),
          );
          assert.deepEqual(changes.map((r) => r.status).sort(), [200, 409]);
          const loser = await changes.find((r) => r.status === 409)!.json();
          assert.equal(loser.error.code, "STALE_REVISION");
          const switched = await get(coordinator);
          assert.equal(switched.item.revision, repair.revision + 1);
          assert.equal(switched.item.taskId, repair.taskId);
          assert.ok(alternatives.includes(switched.item.technicianId));
          assert.equal(
            (await engine.tasks(switched.item.processId))[0]!.assignee,
            switched.item.technicianId,
          );
          assert.equal(
            switched.timeline.filter(
              (event: { action: string }) => event.action === "reassign_technician",
            ).length,
            1,
          );
        } finally {
          await setApproverRole(["approver"]);
          await pool.query("UPDATE memberships SET enabled=true WHERE subject_id=$1", [
            secondApprover,
          ]);
        }
      },
    );
    await t.test(
      "G01 falls back from unstaffed routes and recovers a pinned case without widening access",
      async () => {
        const originalRouting = await call(admin, "/routing");
        const assetCoordinator = await member("coordinator");
        const roomCoordinator = await member("coordinator");
        const defaultCoordinator = await member("coordinator");
        const replacement = await member("coordinator");
        const assetTeam = "asset-team-" + suffix;
        const roomTeam = "room-team-" + suffix;
        const defaultTeam = "default-team-" + suffix;
        const assetRoster = await call(admin, "/routing/teams", {
          id: assetTeam,
          name: assetTeam,
          members: [assetCoordinator],
          revision: null,
        });
        for (const [id, coordinator] of [
          [roomTeam, roomCoordinator],
          [defaultTeam, defaultCoordinator],
        ]) {
          await call(admin, "/routing/teams", {
            id,
            name: id,
            members: [coordinator],
            revision: null,
          });
        }
        const routes = [
          { roomId: null, assetId: null, teamId: defaultTeam },
          { roomId, assetId: null, teamId: roomTeam },
          { roomId, assetId, teamId: assetTeam },
        ];
        const setEnabled = (id: string, enabled: boolean) =>
          pool.query("UPDATE memberships SET enabled=$2 WHERE subject_id=$1", [
            id,
            enabled,
          ]);
        const create = async () =>
          (await call(reporter, "/cases", report, randomUUID(), 201)).item;
        const path = (id: string) => "/cases/" + id;
        try {
          await call(admin, "/routing", {
            routes,
            revision: originalRouting.revision,
            preview: false,
          });
          const pinned = await create();
          assert.equal(pinned.intakeTeamId, assetTeam);
          const claimed = (
            await call(assetCoordinator, path(pinned.id) + "/actions", {
              action: "claim_intake",
              revision: pinned.revision,
            })
          ).item;
          assert.equal(claimed.coordinatorId, assetCoordinator);

          const removeLast = await call(
            admin,
            "/routing/teams",
            {
              id: assetTeam,
              name: assetTeam,
              members: [],
              revision: assetRoster.revision,
            },
            randomUUID(),
            409,
          );
          assert.equal(removeLast.error.code, "INTAKE_TEAM_NEEDS_COORDINATOR");

          await setEnabled(assetCoordinator, false);
          const metadata = (await call(admin, "/routing")).teams.find(
            (team: any) => team.id === assetTeam,
          );
          assert.equal(metadata.activeCoordinatorCount, 0);
          assert.equal(metadata.openIntakeCount, 1);
          assert.equal(JSON.stringify(metadata).includes(pinned.id), false);
          await call(admin, path(pinned.id), undefined, randomUUID(), 404);
          await call(
            roomCoordinator,
            path(pinned.id),
            undefined,
            randomUUID(),
            404,
          );
          await call(
            assetCoordinator,
            path(pinned.id),
            undefined,
            randomUUID(),
            403,
          );
          await call(reporter, "/routing", undefined, randomUUID(), 403);

          const roomFallback = await create();
          assert.equal(roomFallback.intakeTeamId, roomTeam);
          const created = (
            await call(reporter, path(roomFallback.id))
          ).timeline.find((event: any) => event.action === "created");
          assert.deepEqual(created.details.intakeRouting, {
            teamId: roomTeam,
            scope: "room",
            skipped: [{ teamId: assetTeam, scope: "asset" }],
          });
          await pool.query(
            "UPDATE memberships SET roles=ARRAY['technician'] WHERE subject_id=$1",
            [roomCoordinator],
          );
          const defaultFallback = await create();
          assert.equal(defaultFallback.intakeTeamId, defaultTeam);
          await setEnabled(defaultCoordinator, false);
          const key = randomUUID();
          const unstaffed = await call(reporter, "/cases", report, key, 503);
          assert.equal(unstaffed.error.code, "NO_INTAKE_ROUTE");
          assert.equal(
            (
              await pool.query("SELECT 1 FROM cases WHERE idempotency_key=$1", [
                key,
              ])
            ).rowCount,
            0,
          );

          await call(admin, "/routing/teams", {
            id: assetTeam,
            name: assetTeam,
            members: [replacement],
            revision: metadata.revision,
          });
          const recovered = await call(replacement, path(pinned.id));
          assert.equal(recovered.item.taskId, pinned.taskId);
          assert.equal(recovered.item.processId, pinned.processId);
          assert.ok(recovered.item.actions.includes("transfer_coordinator"));
          const moved = await call(replacement, path(pinned.id) + "/actions", {
            action: "transfer_coordinator",
            revision: recovered.item.revision,
            reason: "Điều phối cũ đã rời tổ, tiếp nhận lại hồ sơ.",
          });
          assert.equal(moved.item.coordinatorId, replacement);
          assert.equal(moved.item.taskId, pinned.taskId);
          const audit = (
            await call(replacement, path(pinned.id))
          ).timeline.find(
            (event: any) => event.action === "transfer_coordinator",
          );
          assert.equal(audit.details.previousCoordinatorId, assetCoordinator);
          assert.equal(
            (await call(reporter, "/cases", report, key, 201)).item
              .intakeTeamId,
            assetTeam,
          );
        } finally {
          const latest = await call(admin, "/routing");
          await call(admin, "/routing", {
            routes: originalRouting.routes,
            revision: latest.revision,
            preview: false,
          });
          await setEnabled(assetCoordinator, true);
          await setEnabled(defaultCoordinator, true);
          await pool.query(
            "UPDATE memberships SET roles=ARRAY['coordinator'] WHERE subject_id=$1",
            [roomCoordinator],
          );
        }
      },
    );
    await t.test(
      "Foundation keeps receipt/task binding and rejects wrong-client metadata on download",
      async () => {
        const taskId = randomUUID();
        await pool.query(
          "INSERT INTO foundation_runs(id,title,requested_by,assignee,idempotency_key,request_hash,status) VALUES($1,$2,$3,$4,$5,$6,'waiting')",
          [
            taskId,
            "Synthetic receipt file task",
            reporter,
            secondTechnician,
            randomUUID(),
            checksum(Buffer.from(taskId)),
          ],
        );
        const foundation = base.replace(/g01$/, "foundation"),
          data = Buffer.from("Synthetic Foundation receipt proof");
        const uploaded = await fetch(
          foundation + "/tasks/" + taskId + "/files",
          {
            method: "POST",
            headers: {
              "X-Test-Member": reporter,
              "Content-Type": "application/octet-stream",
              "Idempotency-Key": randomUUID(),
              "X-File-Name": "receipt-proof.txt",
            },
            body: data,
          },
        );
        assert.equal(uploaded.status, 201);
        const fileId = (await uploaded.json()).item.id;
        await assert.rejects(
          pool.query(
            "UPDATE foundation_files SET scan_status='clean' WHERE id=$1",
            [fileId],
          ),
          { code: "23514" },
        );
        for (let i = 0; i < 12; i++) {
          await scanNextFoundationFile(pool, store, {
            scan: async () => ({
              clean: true,
              message: "clean fixture",
              version: "preflight",
            }),
            version: async () => "preflight",
          });
          if (
            (
              await pool.query(
                "SELECT scan_status FROM foundation_files WHERE id=$1",
                [fileId],
              )
            ).rows[0].scan_status === "clean"
          )
            break;
        }
        const verified = (
          await pool.query("SELECT * FROM foundation_files WHERE id=$1", [
            fileId,
          ])
        ).rows[0];
        assert.equal(verified.scan_status, "clean");
        assert.equal(verified.receipt_required, true);
        assert.equal(verified.scan_receipt.objectKey, verified.object_key);
        assert.equal(verified.scan_receipt.checksum, verified.checksum);
        const url =
          foundation + "/tasks/" + taskId + "/files/" + fileId + "/download";
        const allowed = await fetch(url, {
          headers: { "X-Test-Member": secondTechnician },
        });
        assert.equal(allowed.status, 200);
        assert.ok(Buffer.from(await allowed.arrayBuffer()).equals(data));
        assert.equal(
          (await fetch(url, { headers: { "X-Test-Member": otherCoordinator } }))
            .status,
          404,
        );
        await pool.query(
          "UPDATE foundation_files SET scan_receipt=$2 WHERE id=$1",
          [fileId, { ...verified.scan_receipt, clientId: "other-client" }],
        );
        const corrupted = await fetch(url, {
          headers: { "X-Test-Member": reporter },
        });
        assert.equal(corrupted.status, 409);
        assert.equal(
          (await corrupted.json()).error.code,
          "FILE_RECEIPT_INVALID",
        );
        await pool.query(
          "UPDATE foundation_files SET scan_receipt=$2 WHERE id=$1",
          [fileId, verified.scan_receipt],
        );
      },
    );
  },
);
