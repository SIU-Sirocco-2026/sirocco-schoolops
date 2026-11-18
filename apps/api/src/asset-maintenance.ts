// SPDX-License-Identifier: Apache-2.0
import { Router } from "express";
import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";
import { z } from "zod";
import { HttpError } from "./errors.js";
import { canonical } from "./packs.js";
import type { Principal } from "./auth.js";
const readers = ["admin", "reporter", "coordinator", "technician", "approver"];
const entry = z
  .object({
    revision: z.number().int().positive(),
    performedOn: z.iso.date(),
    nextServiceOn: z.iso.date().nullable(),
    summary: z.string().trim().min(10).max(2000),
    cost: z.number().int().min(0).max(100_000_000_000).nullable(),
  })
  .strict()
  .refine((v) => !v.nextServiceOn || v.nextServiceOn > v.performedOn);
export function assetMaintenanceRouter(pool: pg.Pool) {
  const router = Router();
  router.get("/:id/maintenance", async (req, res) => {
    const user = res.locals.principal as Principal;
    if (!user.roles.some((r) => readers.includes(r)))
      throw new HttpError(
        403,
        "CAMPUS_FORBIDDEN",
        "Chưa có quyền xem tài sản.",
      );
    const input = z
      .object({ before: z.uuid().optional() })
      .strict()
      .safeParse(req.query);
    if (!input.success)
      throw new HttpError(400, "INVALID_CURSOR", "Mã phân trang không hợp lệ.");
    const parsed = input.data;
    const rows = (
      await pool.query(
        `SELECT id,performed_on::text AS "performedOn",next_service_on::text AS "nextServiceOn",summary,
      ${user.roles.includes("admin") ? "cost::text" : "NULL::text"} AS cost,asset_revision AS "assetRevision",created_at AS "createdAt"
      FROM asset_maintenance_records WHERE asset_id=$1 AND ($2::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM asset_maintenance_records WHERE id=$2 AND asset_id=$1)) ORDER BY created_at DESC,id DESC LIMIT 51`,
        [req.params.id, parsed.before ?? null],
      )
    ).rows;
    res.json({
      items: rows.slice(0, 50),
      nextCursor: rows.length > 50 ? rows[49].id : null,
    });
  });
  router.post("/:id/maintenance", async (req, res) => {
    const user = res.locals.principal as Principal;
    if (!user.roles.includes("admin"))
      throw new HttpError(
        403,
        "CAMPUS_ADMIN_REQUIRED",
        "Cần quyền quản trị tài sản để ghi bảo trì.",
      );
    const data = entry.safeParse(req.body),
      key = z.uuid().safeParse(req.get("Idempotency-Key"));
    if (!data.success || !key.success)
      throw new HttpError(
        400,
        "INVALID_MAINTENANCE",
        "Kiểm tra ngày, nội dung, chi phí, phiên bản và mã yêu cầu UUID.",
      );
    const v = data.data,
      hash = createHash("sha256").update(canonical(v)).digest("hex");
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const asset = (
        await db.query(
          "SELECT revision,acquired_on::text,last_service_on::text,next_service_on::text,(clock_timestamp() AT TIME ZONE (SELECT timezone FROM institution_profile WHERE id))::date::text AS today FROM asset_details WHERE asset_id=$1 FOR UPDATE",
          [req.params.id],
        )
      ).rows[0];
      if (!asset)
        throw new HttpError(
          404,
          "ASSET_NOT_FOUND",
          "Tài sản chưa có hồ sơ kiểm kê.",
        );
      const previous = (
        await db.query(
          "SELECT id,request_hash,asset_revision FROM asset_maintenance_records WHERE asset_id=$1 AND request_id=$2",
          [req.params.id, key.data],
        )
      ).rows[0];
      if (previous) {
        if (previous.request_hash !== hash)
          throw new HttpError(
            409,
            "IDEMPOTENCY_CONFLICT",
            "Mã yêu cầu đã dùng cho nội dung khác.",
          );
        await db.query("COMMIT");
        res.json({
          id: previous.id,
          revision: previous.asset_revision,
          replayed: true,
        });
        return;
      }
      if (asset.revision !== v.revision)
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Tài sản đã được cập nhật. Tải lại trước khi lưu.",
        );
      const date = (value: unknown) =>
        value instanceof Date
          ? value.toISOString().slice(0, 10)
          : String(value).slice(0, 10);
      if (
        v.performedOn < date(asset.acquired_on) ||
        v.performedOn > asset.today ||
        (asset.last_service_on && v.performedOn < date(asset.last_service_on))
      )
        throw new HttpError(
          400,
          "INVALID_SERVICE_DATE",
          "Ngày bảo trì phải từ ngày mua, không ở tương lai và không trước lần bảo trì gần nhất.",
        );
      const revision = asset.revision + 1,
        id = randomUUID();
      await db.query(
        "INSERT INTO asset_maintenance_records(id,asset_id,performed_on,next_service_on,summary,cost,actor_id,request_id,request_hash,asset_revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
        [
          id,
          req.params.id,
          v.performedOn,
          v.nextServiceOn,
          v.summary,
          v.cost,
          user.id,
          key.data,
          hash,
          revision,
        ],
      );
      await db.query(
        "UPDATE asset_details SET last_service_on=$2,next_service_on=$3,revision=$4,updated_at=now() WHERE asset_id=$1",
        [req.params.id, v.performedOn, v.nextServiceOn, revision],
      );
      await db.query(
        "INSERT INTO campus_events(actor_id,entity_type,entity_id,previous_value,next_value,reason) VALUES($1,'asset_maintenance',$2,$3,$4,$5)",
        [
          user.id,
          req.params.id,
          JSON.stringify({
            revision: asset.revision,
            lastServiceOn: asset.last_service_on
              ? date(asset.last_service_on)
              : null,
            nextServiceOn: asset.next_service_on
              ? date(asset.next_service_on)
              : null,
          }),
          JSON.stringify({ id, ...v, revision }),
          v.summary,
        ],
      );
      await db.query("COMMIT");
      res.status(201).json({ id, revision });
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
  });
  return router;
}
