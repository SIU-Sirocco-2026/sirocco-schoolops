// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { Router } from "express";
import { z } from "zod";
import { createHash } from "node:crypto";
import type pg from "pg";
import { HttpError } from "./errors.js";
import type { Principal } from "./auth.js";
import { canonical } from "./packs.js";

const code = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const entry = z
  .object({
    building: z.string().trim().min(1).max(120),
    roomId: code.max(40),
    roomName: z.string().trim().max(120).nullable().optional(),
    assetId: code.max(60).nullable(),
    assetName: z.string().trim().min(1).max(160).nullable(),
  })
  .strict()
  .refine(
    (row) => Boolean(row.assetId) === Boolean(row.assetName),
    "Mã và tên thiết bị phải đi cùng nhau.",
  );

export function facilityCatalogRouter(pool: pg.Pool) {
  const router = Router();
  router.post("/", async (req, res) => {
    const user = res.locals.principal as Principal;
    if (!user.roles.includes("admin"))
      throw new HttpError(403, "FORBIDDEN", "Cần quyền quản trị danh mục.");
    const parsed = z
      .object({
        rows: z.array(entry).min(1).max(150),
        previewToken: z
          .string()
          .regex(/^[0-9a-f]{64}$/)
          .optional(),
      })
      .strict()
      .safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(
        400,
        "INVALID_CATALOG",
        "Danh mục cần 1–150 dòng hợp lệ, mã phòng/thiết bị đúng định dạng và mã thiết bị đi cùng tên.",
      );
    const input = parsed.data;
    const rooms = new Map<
      string,
      { id: string; name: string; building: string }
    >();
    const assets = new Map<
      string,
      { id: string; name: string; room_id: string }
    >();
    for (const row of input.rows) {
      const room = rooms.get(row.roomId);
      if (
        room &&
        (room.name !== (row.roomName || row.roomId) || room.building !== row.building)
      )
        throw new HttpError(
          400,
          "CONFLICTING_ROOM",
          "Phòng có tên hoặc tòa nhà không nhất quán: " + row.roomId,
        );
      rooms.set(row.roomId, {
        id: row.roomId,
        name: row.roomName || row.roomId,
        building: row.building,
      });
      if (row.assetId && row.assetName) {
        if (assets.has(row.assetId))
          throw new HttpError(
            400,
            "DUPLICATE_ASSET",
            "Mã thiết bị bị trùng: " + row.assetId,
          );
        assets.set(row.assetId, {
          id: row.assetId,
          name: row.assetName,
          room_id: row.roomId,
        });
      }
    }
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock(731043)");
      // SIU demo upgrades can keep an internal room ID (and case history) while
      // exposing an actual display code. Resolve that declared mapping on import.
      const aliases = (
        await db.query<{
          display_code: string;
          room_id: string;
          conflicting_id: boolean;
        }>(
          `SELECT a.display_code,a.room_id,EXISTS(SELECT 1 FROM rooms r WHERE r.id=a.display_code) AS conflicting_id
         FROM campus_room_aliases a WHERE a.display_code=ANY($1::text[]) AND a.room_id<>a.display_code`,
          [[...rooms.keys()]],
        )
      ).rows;
      if (aliases.some((alias) => alias.conflicting_id))
        throw new HttpError(
          409,
          "ROOM_ALIAS_CONFLICT",
          "Mã phòng trùng mã hiển thị của một ID nội bộ khác. Cần đối chiếu ánh xạ phòng trước khi nhập.",
        );
      const aliasIds = new Map(
        aliases.map((alias) => [alias.display_code, alias.room_id]),
      );
      const roomMappings = [...rooms.keys()].map((importId) => ({
        importId,
        roomId: aliasIds.get(importId) || importId,
      }));
      const resolvedRooms = new Map<
        string,
        { id: string; name: string; building: string }
      >();
      for (const room of rooms.values()) {
        const id = aliasIds.get(room.id) || room.id;
        const previous = resolvedRooms.get(id);
        if (
          previous &&
          (previous.name !== room.name || previous.building !== room.building)
        )
          throw new HttpError(
            409,
            "ROOM_ALIAS_CONFLICT",
            "Một phòng nội bộ có nhiều dòng nhập không nhất quán.",
          );
        resolvedRooms.set(id, { ...room, id });
      }
      rooms.clear();
      for (const [id, room] of resolvedRooms) rooms.set(id, room);
      for (const asset of assets.values())
        asset.room_id = aliasIds.get(asset.room_id) || asset.room_id;
      const oldRooms = (
        await db.query(
          "SELECT id,name,building FROM rooms WHERE id=ANY($1) ORDER BY id",
          [[...rooms.keys()]],
        )
      ).rows;
      const oldAssets = (
        await db.query(
          "SELECT id,name,room_id FROM assets WHERE id=ANY($1) ORDER BY id",
          [[...assets.keys()]],
        )
      ).rows;
      for (const old of oldAssets)
        if (assets.get(old.id)!.room_id !== old.room_id)
          throw new HttpError(
            409,
            "ASSET_LOCATION_CONFLICT",
            "Thiết bị đã thuộc phòng khác: " + old.id,
          );
      for (const old of oldRooms) {
        const room = rooms.get(old.id)!;
        const imported = roomMappings.find(m => m.roomId === old.id)?.importId;
        if (room.name === imported) room.name = old.name;
      }
      const next = { rooms: [...rooms.values()], assets: [...assets.values()] };
      const token = createHash("sha256")
        .update(canonical({ next, oldRooms, oldAssets }))
        .digest("hex");
      if (input.previewToken) {
        if (token !== input.previewToken)
          throw new HttpError(
            409,
            "STALE_CATALOG",
            "Dữ liệu đã đổi. Hãy xem trước lại.",
          );
        await db.query(
          `INSERT INTO rooms(id,name,building) SELECT id,name,building FROM jsonb_to_recordset($1::jsonb)
          AS r(id text,name text,building text) ON CONFLICT(id) DO UPDATE SET name=excluded.name,building=excluded.building`,
          [JSON.stringify(next.rooms)],
        );
        await db.query(
          `INSERT INTO assets(id,name,room_id) SELECT id,name,room_id FROM jsonb_to_recordset($1::jsonb)
          AS a(id text,name text,room_id text) ON CONFLICT(id) DO UPDATE SET name=excluded.name`,
          [JSON.stringify(next.assets)],
        );
        await db.query(
          "INSERT INTO facility_catalog_events(actor_id,previous_catalog,catalog) VALUES($1,$2,$3)",
          [
            user.id,
            JSON.stringify({ rooms: oldRooms, assets: oldAssets }),
            JSON.stringify(next),
          ],
        );
      }
      await db.query("COMMIT");
      res.json({
        preview: !input.previewToken,
        previewToken: token,
        ...next,
        roomMappings,
        existingRooms: oldRooms.length,
        existingAssets: oldAssets.length,
      });
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  });
  return router;
}
