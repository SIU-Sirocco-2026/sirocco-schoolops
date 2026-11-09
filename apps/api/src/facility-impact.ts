// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { randomUUID } from "node:crypto";
import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import type { Principal } from "./auth.js";
import { HttpError } from "./errors.js";
import { canReadCase, type CaseAccess } from "./g01-policy.js";
import { recordCaseEvent } from "./outbox.js";

const scope = z.enum(["room", "asset"]);
const note = z.string().trim().min(5).max(2000);
const date = z.iso.datetime({ offset: true });
const revision = z.number().int().positive();
const change = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("restrict"),
      caseRevision: revision,
      revision: revision.nullable(),
      scope,
      state: z.enum(["restricted", "suspended"]),
      description: note,
      reason: note,
      temporaryMeasure: note,
      ownerId: z.uuid(),
      reviewAt: date,
      confirmedStartAt: date.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("restore"),
      caseRevision: revision,
      revision,
      scope,
      reason: note,
      verification: note,
      confirmedEndAt: date.optional(),
    })
    .strict(),
]);

type AccessRow = CaseAccess & {
  id: string;
  room_id: string;
  asset_id: string | null;
  outcome: string | null;
  related_case_id: string | null;
  revision: number;
};
export type Impact = {
  id: string;
  case_id: string;
  room_id: string;
  asset_id: string | null;
  scope: "room" | "asset";
  state: "restricted" | "suspended" | "restored";
  revision: number;
  description: string;
  reason: string;
  temporary_measure: string;
  owner_id: string;
  review_at: Date;
  confirmed_start_at: Date | null;
  confirmed_end_at: Date | null;
  confirmed_by: string;
  confirmed_at: Date;
  restored_by: string | null;
  restored_at: Date | null;
  restoration_note: string | null;
};
function view(row: Impact) {
  return {
    id: row.id,
    scope: row.scope,
    roomId: row.room_id,
    assetId: row.asset_id,
    state: row.state,
    revision: row.revision,
    description: row.description,
    reason: row.reason,
    temporaryMeasure: row.temporary_measure,
    ownerId: row.owner_id,
    reviewAt: row.review_at,
    confirmedStartAt: row.confirmed_start_at,
    confirmedEndAt: row.confirmed_end_at,
    confirmedBy: row.confirmed_by,
    confirmedAt: row.confirmed_at,
    restoredBy: row.restored_by,
    restoredAt: row.restored_at,
    restorationNote: row.restoration_note,
    confirmedMinutes:
      row.confirmed_start_at && row.confirmed_end_at
        ? (row.confirmed_end_at.getTime() - row.confirmed_start_at.getTime()) /
          60000
        : null,
  };
}
async function authorizedCase(
  db: pg.Pool | pg.PoolClient,
  id: string,
  user: Principal,
  write = false,
) {
  const row = (
    await db.query<AccessRow>(
      "SELECT * FROM cases WHERE id=$1 AND pack_id='g01'" +
        (write ? " FOR UPDATE" : ""),
      [z.uuid().parse(id)],
    )
  ).rows[0];
  const teams = (
    await db.query<{ team_id: string }>(
      "SELECT team_id FROM team_members WHERE subject_id=$1",
      [user.id],
    )
  ).rows.map((r) => r.team_id);
  if (!row || !canReadCase(user, row, teams))
    throw new HttpError(404, "NOT_FOUND", "Không tìm thấy hồ sơ.");
  return row;
}
async function rootCase(db: pg.PoolClient, row: AccessRow) {
  const seen = new Set<string>();
  let current = row;
  while (current.outcome === "duplicate" && current.related_case_id) {
    if (seen.has(current.id) || seen.size >= 64)
      throw new HttpError(
        409,
        "IMPACT_LINK_CONFLICT",
        "Cần kiểm tra liên kết hồ sơ trùng.",
      );
    seen.add(current.id);
    const next = (
      await db.query<AccessRow>(
        "SELECT * FROM cases WHERE pack_id='g01' AND id=$1 FOR SHARE",
        [current.related_case_id],
      )
    ).rows[0];
    if (!next)
      throw new HttpError(
        409,
        "IMPACT_LINK_CONFLICT",
        "Không xác định được hồ sơ gốc.",
      );
    current = next;
  }
  return current;
}

export function facilityImpactRouter(pool: pg.Pool) {
  const router = Router();
  router.get("/cases/:id/impact", async (req, res) => {
    const user = res.locals.principal as Principal;
    const row = await authorizedCase(pool, req.params.id, user);
    const impacts = await pool.query<Impact>(
      "SELECT * FROM facility_usage_impacts WHERE case_id=$1 ORDER BY confirmed_at DESC,id LIMIT 100",
      [row.id],
    );
    res.json({
      items: impacts.rows.map(view),
      canRestrict:
        row.adapter === "facility-v3" &&
        !row.archived_at &&
        user.roles.includes("coordinator") &&
        row.coordinator_id === user.id &&
        row.status !== "closed" &&
        row.sync_status === "ready",
      canRestore:
        row.adapter === "facility-v3" &&
        !row.archived_at &&
        user.roles.includes("coordinator") &&
        row.status === "closed" &&
        row.sync_status === "ready",
    });
  });
  router.post("/cases/:id/impact", async (req, res) => {
    const input = change.parse(req.body),
      user = res.locals.principal as Principal;
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const row = await authorizedCase(db, req.params.id, user, true);
      if (
        row.adapter !== "facility-v3" ||
        row.archived_at ||
        !user.roles.includes("coordinator") ||
        (input.action === "restrict" && row.coordinator_id !== user.id)
      )
        throw new HttpError(
          403,
          "IMPACT_FORBIDDEN",
          "Cần điều phối viên thuộc phạm vi hồ sơ để xác nhận tình trạng sử dụng.",
        );
      if (row.revision !== input.caseRevision || row.sync_status !== "ready")
        throw new HttpError(
          409,
          "STALE_IMPACT_CASE",
          "Hồ sơ đã đổi hoặc đang chờ đồng bộ. Hãy tải lại.",
        );
      const prior = (
        await db.query<Impact>(
          "SELECT * FROM facility_usage_impacts WHERE case_id=$1 AND scope=$2 AND state<>'restored' FOR UPDATE",
          [row.id, input.scope],
        )
      ).rows[0];
      if ((prior?.revision ?? null) !== input.revision)
        throw new HttpError(
          409,
          "STALE_IMPACT",
          "Tình trạng sử dụng đã đổi. Hãy tải lại.",
        );
      const now = new Date();
      let saved: Impact;
      if (input.action === "restrict") {
        if (row.status === "closed")
          throw new HttpError(
            409,
            "IMPACT_CASE_CLOSED",
            "Chỉ hồ sơ đang mở mới ghi nhận hạn chế mới.",
          );
        if (
          prior &&
          (prior.room_id !== row.room_id ||
            (input.scope === "asset" && prior.asset_id !== row.asset_id))
        )
          throw new HttpError(
            409,
            "IMPACT_LOCATION_PINNED",
            "Hạn chế đã xác nhận được giữ ở vị trí đã ghi nhận.",
          );
        if (input.scope === "asset" && !row.asset_id)
          throw new HttpError(
            400,
            "IMPACT_ASSET_REQUIRED",
            "Hồ sơ chưa chọn thiết bị.",
          );
        if (
          new Date(input.reviewAt) <= now ||
          (input.confirmedStartAt && new Date(input.confirmedStartAt) > now)
        )
          throw new HttpError(
            400,
            "IMPACT_DATE_INVALID",
            "Ngày xem lại phải ở tương lai và mốc bắt đầu đã xác nhận không thể ở tương lai.",
          );
        const owner = await db.query(
          "SELECT 1 FROM memberships WHERE subject_id=$1 AND enabled AND roles && ARRAY['coordinator','technician'] FOR SHARE",
          [input.ownerId],
        );
        if (
          !owner.rowCount ||
          ![row.coordinator_id, row.technician_id].includes(input.ownerId)
        )
          throw new HttpError(
            409,
            "IMPACT_OWNER_INVALID",
            "Chọn điều phối viên hoặc kỹ thuật viên đang phụ trách hồ sơ.",
          );
        const start = input.confirmedStartAt
          ? new Date(input.confirmedStartAt)
          : null;
        if (
          prior?.confirmed_start_at &&
          start &&
          prior.confirmed_start_at.getTime() !== start.getTime()
        )
          throw new HttpError(
            409,
            "IMPACT_START_LOCKED",
            "Mốc bắt đầu đã xác nhận được giữ trong lịch sử.",
          );
        saved = (
          await db.query<Impact>(
            "INSERT INTO facility_usage_impacts(id,case_id,room_id,asset_id,scope,state,description,reason,temporary_measure,owner_id,review_at,confirmed_start_at,confirmed_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT(case_id,scope) WHERE state<>'restored' DO UPDATE SET state=excluded.state,description=excluded.description,reason=excluded.reason,temporary_measure=excluded.temporary_measure,owner_id=excluded.owner_id,review_at=excluded.review_at,confirmed_start_at=coalesce(facility_usage_impacts.confirmed_start_at,excluded.confirmed_start_at),revision=facility_usage_impacts.revision+1 RETURNING *",
            [
              randomUUID(),
              row.id,
              row.room_id,
              input.scope === "asset" ? row.asset_id : null,
              input.scope,
              input.state,
              input.description,
              input.reason,
              input.temporaryMeasure,
              input.ownerId,
              input.reviewAt,
              start,
              user.id,
            ],
          )
        ).rows[0]!;
      } else {
        if (!prior || row.status !== "closed")
          throw new HttpError(
            409,
            "IMPACT_HANDOVER_REQUIRED",
            "Hồ sơ cần kết thúc và có xác nhận bàn giao hoặc kiểm tra độc lập trước khi mở lại.",
          );
        const root = await rootCase(db, row);
        if (
          root.status !== "closed" ||
          (root.outcome === "resolved" &&
            (!root.facility_work?.acceptance?.functionPassed ||
              !root.facility_work.acceptance.handoverConfirmed))
        )
          throw new HttpError(
            409,
            "IMPACT_HANDOVER_REQUIRED",
            "Hồ sơ gốc cần hoàn tất kiểm tra chức năng và bàn giao trước khi mở lại.",
          );
        const end = input.confirmedEndAt
          ? new Date(input.confirmedEndAt)
          : null;
        if (
          end &&
          (end > now ||
            (prior.confirmed_start_at && end < prior.confirmed_start_at))
        )
          throw new HttpError(
            400,
            "IMPACT_DATE_INVALID",
            "Mốc kết thúc phải sau khi bắt đầu và không ở tương lai.",
          );
        saved = (
          await db.query<Impact>(
            "UPDATE facility_usage_impacts SET state='restored',restored_at=now(),restored_by=$2,restoration_note=$3,confirmed_end_at=$4,revision=revision+1 WHERE id=$1 RETURNING *",
            [prior.id, user.id, input.verification, end],
          )
        ).rows[0]!;
      }
      const projected = (
        await db.query(
          "UPDATE cases SET revision=revision+1,updated_at=now() WHERE id=$1 RETURNING *",
          [row.id],
        )
      ).rows[0];
      await recordCaseEvent(
        db,
        projected,
        user.id,
        input.action === "restore" ? "usage_restored" : "usage_restricted",
        row.status,
        { impact: view(saved), reason: input.reason },
      );
      await db.query("COMMIT");
      res.json({ item: view(saved), caseRevision: projected.revision });
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  });
  return router;
}

export async function usageProjection(
  pool: pg.Pool,
  roomId: string,
  assetId?: string,
) {
  const room = await pool.query("SELECT 1 FROM rooms WHERE id=$1", [roomId]);
  const asset = assetId
    ? await pool.query("SELECT 1 FROM assets WHERE id=$1 AND room_id=$2", [
        assetId,
        roomId,
      ])
    : null;
  if (!room.rowCount || (asset && !asset.rowCount))
    throw new HttpError(
      404,
      "USAGE_LOCATION_NOT_FOUND",
      "Không tìm thấy phòng hoặc thiết bị tại vị trí này.",
    );
  const result = await pool.query<{
    scope: "room" | "asset";
    severity: number;
    incidents: number;
  }>(
    "WITH RECURSIVE lineage AS (" +
      " SELECT i.id,i.scope,CASE i.state WHEN 'suspended' THEN 2 ELSE 1 END AS severity,c.id AS root,c.related_case_id AS parent,c.outcome,ARRAY[c.id] AS path" +
      " FROM facility_usage_impacts i JOIN cases c ON c.id=i.case_id" +
      " WHERE i.room_id=$1 AND i.state<>'restored' AND (i.scope='room' OR i.asset_id=$2) AND c.pack_id='g01'" +
      " UNION ALL SELECT l.id,l.scope,l.severity,c.id,c.related_case_id,c.outcome,l.path||c.id" +
      " FROM lineage l JOIN cases c ON c.id=l.parent AND c.pack_id='g01' WHERE l.outcome='duplicate' AND NOT c.id=ANY(l.path)" +
      "), canonical AS (SELECT DISTINCT ON(id) id,scope,severity,root FROM lineage ORDER BY id,cardinality(path) DESC)" +
      " SELECT scope,max(severity)::int AS severity,count(DISTINCT root)::int AS incidents FROM canonical GROUP BY scope",
    [roomId, assetId ?? null],
  );
  const label = (severity: number) =>
    severity === 2
      ? "suspended"
      : severity === 1
        ? "restricted"
        : "no_active_restriction";
  const roomImpact = result.rows.find((r) => r.scope === "room"),
    assetImpact = result.rows.find((r) => r.scope === "asset");
  return {
    room: {
      status: label(roomImpact?.severity ?? 0),
      activeIncidents: roomImpact?.incidents ?? 0,
    },
    asset: assetId
      ? {
          status: label(assetImpact?.severity ?? 0),
          activeIncidents: assetImpact?.incidents ?? 0,
        }
      : null,
    effectiveStatus: label(
      Math.max(roomImpact?.severity ?? 0, assetImpact?.severity ?? 0),
    ),
  };
}
