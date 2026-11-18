// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { Router } from "express";
import type pg from "pg";
import type { Principal } from "./auth.js";
import { HttpError } from "./errors.js";
import { readCleanEvidenceBytes, requireEvidenceCase } from "./evidence.js";
import { canonical } from "./packs.js";
import { checksum, type EvidenceStore } from "./storage.js";

const maxBytes = 32 * 1024 * 1024;
const maxEntries = 512;
const maxRecords = 5000;
function oversized(): never {
  throw new HttpError(
    413,
    "CASE_EXPORT_TOO_LARGE",
    "Gói hồ sơ vượt giới hạn 32 MiB hoặc số bản ghi của bản thử.",
  );
}
function rowLimit<T>(items: T[]) {
  if (items.length > maxRecords) oversized();
  return items;
}
async function capture(
  pool: pg.Pool,
  caseId: string,
  packId: "g01",
  user: Principal,
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { row } = await requireEvidenceCase(db, caseId, user, false, packId);
    if (row.sync_status !== "ready")
      throw new HttpError(
        409,
        "CASE_EXPORT_PENDING",
        "Hồ sơ cần đối soát xong trước khi xuất.",
      );
    const pack = (
      await db.query(
        "SELECT id,pack_id,version,checksum,bundle,definition_id FROM pack_revisions WHERE id=$1 AND pack_id=$2",
        [row.pack_revision_id, packId],
      )
    ).rows[0];
    if (!pack || pack.definition_id !== row.definition_id)
      throw new HttpError(
        409,
        "CASE_EXPORT_PACK_MISSING",
        "Không xác minh được gói đã ghim của hồ sơ.",
      );
    const audit = rowLimit(
      (
        await db.query(
          "SELECT id::text,actor_id,action,from_status,to_status,details,revision,command_id,created_at FROM case_events WHERE case_id=$1 ORDER BY id LIMIT $2",
          [caseId, maxRecords + 1],
        )
      ).rows,
    );
    const files = (
      await db.query(
        "SELECT id,filename,mime,size,checksum,object_key,step_key,task_id,policy_version,package_version,scan_status,scan_version,scan_receipt,receipt_required,created_at,scanned_at FROM evidence WHERE case_id=$1 AND scan_status='clean' ORDER BY id LIMIT $2",
        [caseId, maxEntries],
      )
    ).rows;
    if (files.length >= maxEntries) oversized();
    const excludedFiles = (
      await db.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM evidence WHERE case_id=$1 AND scan_status<>'clean'",
        [caseId],
      )
    ).rows[0]!.count;
    const impacts = rowLimit(
      (
        await db.query(
          "SELECT * FROM facility_usage_impacts WHERE case_id=$1 ORDER BY confirmed_at,id LIMIT $2",
          [caseId, maxRecords + 1],
        )
      ).rows,
    );
    await db.query("COMMIT");
    return { row, pack, audit, files, excludedFiles, impacts };
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

function json(value: unknown) {
  return Buffer.from(canonical(JSON.parse(JSON.stringify(value))));
}
export function caseExportRouter(
  pool: pg.Pool,
  packId: "g01",
  store?: EvidenceStore,
) {
  const router = Router();
  router.get("/cases/:id/export", async (req, res) => {
    const user = res.locals.principal as Principal,
      caseId = req.params.id;
    const { row, pack, audit, files, excludedFiles, impacts } = await capture(
      pool,
      caseId,
      packId,
      user,
    );
    const filesBytes = files.reduce((sum, file) => sum + file.size, 0);
    if (filesBytes > maxBytes) oversized();
    const entries: {
      path: string;
      size: number;
      sha256: string;
      mediaType: string;
      file?: Record<string, unknown>;
    }[] = [];
    const content: Record<string, string> = {};
    let totalBytes = 0;
    function append(
      path: string,
      bytes: Buffer,
      mediaType = "application/json",
      file?: Record<string, unknown>,
    ) {
      totalBytes += bytes.length;
      if (totalBytes > maxBytes || entries.length >= maxEntries) oversized();
      entries.push({
        path,
        size: bytes.length,
        sha256: checksum(bytes),
        mediaType,
        ...(file ? { file } : {}),
      });
      content[path] = bytes.toString("base64");
    }
    append(
      "case.json",
      json({
        id: row.id,
        code: row.code,
        title: row.title,
        description: row.description,
        status: row.status,
        outcome: row.outcome,
        revision: row.revision,
        roomId: row.room_id,
        assetId: row.asset_id,
          equipmentType: row.equipment_type ?? null,
        reporterId: row.reporter_id,
        coordinatorId: row.coordinator_id,
        technicianId: row.technician_id,
        approverId: row.approver_id,
        createdAt: row.created_at,
        closedAt: row.closed_at,
        processId: row.process_id,
        taskId: row.task_id,
        definitionId: row.definition_id,
        packageVersion: row.package_version,
        schemaVersion: row.schema_version,
        workflowVersion: row.workflow_version,
        evidencePolicyVersion: row.evidence_policy_version,
        facilityWork: row.facility_work,
        sla: row.facility_sla,
        measures: row.measures,
        result: row.result,
        referenceBatchId: row.reference_batch_id,
      }),
    );
    append(
      "pack.json",
      json({
        id: pack.id,
        checksum: pack.checksum,
        manifest: pack.bundle.manifest,
        schema: row.schema_snapshot,
        workflow: pack.bundle.workflow,
        evidencePolicy: row.evidence_policy,
      }),
    );
    append("audit.json", json(audit));
    append("usage-impact.json", json(impacts));
    for (const file of files) {
      const bytes = await readCleanEvidenceBytes(file, store);
      append("evidence/" + file.id, bytes, file.mime, {
        id: file.id,
        filename: file.filename,
        taskId: file.task_id,
        step: file.step_key,
        packageVersion: file.package_version,
        policyVersion: file.policy_version,
        scanVersion: file.scan_version,
        scanReceipt: file.scan_receipt,
      });
    }
    const member = (
      await pool.query(
        "SELECT roles,enabled FROM memberships WHERE subject_id=$1",
        [user.id],
      )
    ).rows[0];
    if (!member?.enabled)
      throw new HttpError(
        403,
        "MEMBERSHIP_DISABLED",
        "Quyền truy cập đã bị thu hồi.",
      );
    const current = (
      await requireEvidenceCase(
        pool,
        caseId,
        { ...user, roles: member.roles },
        false,
        packId,
      )
    ).row;
    if (current.revision !== row.revision || current.sync_status !== "ready")
      throw new HttpError(
        409,
        "CASE_EXPORT_CHANGED",
        "Hồ sơ đã đổi trong lúc xuất. Hãy thử lại.",
      );
    const manifest = {
      format: "schoolops.case-evidence@1",
      packId,
      caseId,
      caseRevision: row.revision,
      packageVersion: row.package_version,
      schemaVersion: row.schema_version,
      workflowVersion: row.workflow_version,
      evidencePolicyVersion: row.evidence_policy_version,
      packChecksum: pack.checksum,
      excludedNonCleanFiles: excludedFiles,
      entries,
    };
    const body = JSON.stringify({
      manifest,
      manifestSha256: checksum(json(manifest)),
      content,
    });
    res
      .set({
        "Cache-Control": "no-store",
        "Content-Type": "application/json",
        "Content-Disposition":
          'attachment; filename="schoolops-case-' + caseId + '.json"',
        "Content-Security-Policy": "sandbox",
      })
      .send(body);
  });
  return router;
}
