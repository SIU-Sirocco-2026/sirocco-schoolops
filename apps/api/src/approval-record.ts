// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { isDeepStrictEqual } from "node:util";
import { Router, type RequestHandler } from "express";
import type pg from "pg";
import { z } from "zod";
import type { Principal } from "./auth.js";
import { HttpError } from "./errors.js";
import { requireEvidenceCase } from "./evidence.js";
import { usesFacilityRouting } from "./facility-lifecycle.js";
import { CoreConnection, CoreConnectorError } from "./remote-core.js";
import {
  approvalRecordCollection,
  approvalRecordSchema,
} from "./approval-record-schema.js";

export type ApprovalRecordConnection = Pick<
  CoreConnection,
  "request" | "negotiate" | "clientId"
>;
export type ApprovalRecordService = {
  connection: ApprovalRecordConnection;
  clientId: string;
};

export function configuredApprovalRecords(
  env: NodeJS.ProcessEnv = process.env,
): ApprovalRecordService | undefined {
  if (
    env.SIROCCO_G01_RECORDS !== "true" ||
    env.CORE_CONTRACT_VERSION !== "2.0" ||
    !env.CORE_API_URL
  )
    return;
  return {
    connection: new CoreConnection(
      env.CORE_API_URL,
      env.CORE_CONNECTOR_TOKEN ?? "",
      {
        contractVersion: "2.0",
        requiredCapabilities: [],
      },
    ),
    clientId: env.CORE_CONNECTOR_CLIENT_ID ?? "schoolops",
  };
}

const ineligible = () =>
  new HttpError(
    409,
    "APPROVAL_RECORD_INELIGIBLE",
    "Hồ sơ chưa có quyết định nghiệm thu G01 đã hoàn tất và đồng bộ.",
  );
const unavailable = () =>
  new HttpError(
    503,
    "APPROVAL_RECORD_UNAVAILABLE",
    "Chưa thể truy cập dịch vụ bản ghi nghiệm thu tại Core.",
  );
const mismatch = () =>
  new HttpError(
    409,
    "APPROVAL_RECORD_MISMATCH",
    "Bản ghi tại Core không khớp với sự kiện nghiệm thu của hồ sơ.",
  );

export function approvalRecordRouter(
  pool: pg.Pool,
  service?: ApprovalRecordService,
) {
  const router = Router();
  const endpoint = router.route("/cases/:id/approval-record");
  const readOrPublish: RequestHandler = async (req, res) => {
    const user = res.locals.principal as Principal;
    const { row } = await requireEvidenceCase(pool, req.params.id, user);
    const publish = req.method === "POST";
    if (
      !usesFacilityRouting(row.adapter) ||
      row.status !== "closed" ||
      row.sync_status !== "ready" ||
      row.outcome !== "resolved" ||
      !row.decision_by
    )
      throw ineligible();
    if (
      publish &&
      (row.archived_at ||
        row.decision_by !== user.id ||
        row.approver_id !== user.id ||
        !user.roles.includes("approver"))
    )
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Chỉ người đã nghiệm thu và còn quyền phê duyệt mới được lưu bản ghi.",
      );
    if (!service) throw unavailable();
    if (publish && !z.strictObject({}).safeParse(req.body ?? {}).success)
      throw new HttpError(
        400,
        "INVALID_REQUEST",
        "Dữ liệu lưu được lấy từ quyết định nghiệm thu của hồ sơ.",
      );

    const { rows } = await pool.query(
      `SELECT e.command_id, e.revision, e.created_at,
              e.details->'functionPassed' AS function_passed, e.details->'handoverConfirmed' AS handover_confirmed
       FROM case_events e JOIN workflow_commands c ON c.id=e.command_id AND c.case_id=e.case_id
       WHERE e.case_id=$1 AND e.actor_id=$2 AND e.action='approve' AND e.from_status='acceptance'
         AND e.to_status='closed' AND c.state='done' AND c.action='approve' AND c.actor_id=e.actor_id
         AND c.from_status=e.from_status AND c.expected_revision=e.revision
       LIMIT 2`,
      [row.id, row.decision_by],
    );
    const event = rows[0];
    if (
      rows.length !== 1 ||
      event.function_passed !== true ||
      event.handover_confirmed !== true ||
      !z.uuid().safeParse(event.command_id).success ||
      !Number.isSafeInteger(event.revision) ||
      event.revision < 1
    )
      throw ineligible();
    const data = {
      caseId: row.id,
      approvalCommandId: event.command_id,
      approvalRevision: event.revision,
      approvedAt: event.created_at.toISOString(),
      functionPassed: true,
      handoverConfirmed: true,
    };
    const version = approvalRecordSchema.version;
    const path = `/records/${approvalRecordCollection}/${row.id}`;
    let record;
    try {
      await service.connection.negotiate();
      if (service.connection.clientId !== service.clientId) throw unavailable();
      record = publish
        ? await service.connection.request(
            path,
            { schemaVersion: version, expectedVersion: 0, data },
            { "X-Core-Operation-Id": `g01-approval-${event.command_id}` },
          )
        : await service.connection.request(path + "/versions/1");
    } catch (error) {
      if (error instanceof CoreConnectorError) {
        if (
          !publish &&
          error.status === 404 &&
          error.code === "RECORD_NOT_FOUND"
        )
          throw new HttpError(
            404,
            "APPROVAL_RECORD_NOT_FOUND",
            "Chưa có bản nghiệm thu tại Core.",
          );
        if (
          error.code === "RECORD_VERSION_CHANGED" ||
          error.code === "RECORD_OPERATION_CONFLICT"
        )
          throw mismatch();
      }
      throw unavailable();
    }
    if (
      record?.recordKey !== row.id ||
      record.version !== 1 ||
      record.schemaVersion !== version ||
      !z.iso.datetime().safeParse(record.recordedAt).success ||
      !isDeepStrictEqual(record.data, data) ||
      record.evidence !== null
    )
      throw mismatch();
    res.json({
      record: {
        recordKey: record.recordKey,
        version: record.version,
        schemaVersion: version,
        recordedAt: record.recordedAt,
        data: record.data,
      },
    });
  };
  endpoint.get(readOrPublish).post(readOrPublish);
  return router;
}
