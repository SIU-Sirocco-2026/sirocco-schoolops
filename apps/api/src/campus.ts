// SPDX-License-Identifier: Apache-2.0
import { Router, type Response } from "express";
import { assetMaintenanceRouter } from "./asset-maintenance.js";
import type pg from "pg";
import { z } from "zod";
import type { Principal } from "./auth.js";
import { usageProjection } from "./facility-impact.js";
import { HttpError } from "./errors.js";

const operatingRoles = [
  "admin",
  "reporter",
  "coordinator",
  "technician",
  "approver",
];
function member(res: Response) {
  const user = res.locals.principal as Principal;
  if (!user.roles.some((r) => operatingRoles.includes(r)))
    throw new HttpError(
      403,
      "CAMPUS_FORBIDDEN",
      "Bạn không có quyền xem danh mục cơ sở vật chất.",
    );
  return user;
}
export async function institutionProfile(pool: pg.Pool) {
  const [profile, counts, halls] = await Promise.all([
    pool.query(
      'SELECT name,short_name AS "shortName",academic_year AS "academicYear",term,timezone,data_mode AS "dataMode",branding,revision FROM institution_profile WHERE id',
    ),
    pool.query(
      `SELECT (SELECT count(*)::int FROM campus_sites WHERE active) AS campuses,(SELECT count(*)::int FROM campus_buildings WHERE active) AS buildings,(SELECT count(*)::int FROM rooms) AS rooms,(SELECT count(*)::int FROM assets) AS assets`,
    ),
    pool.query(
      `SELECT b.id,b.name,b.address,b.floors,b.provenance,count(d.room_id)::int AS "roomCount" FROM campus_buildings b LEFT JOIN room_details d ON d.building_id=b.id WHERE b.active GROUP BY b.id ORDER BY b.id`,
    ),
  ]);
  return { ...profile.rows[0], counts: counts.rows[0], halls: halls.rows };
}
const filter = z
  .object({
    q: z.string().trim().max(160).default(""),
    campus: z.string().max(40).default(""),
    building: z.string().max(40).default(""),
    room: z.string().max(160).default(""),
    category: z.string().max(40).default(""),
    state: z
      .enum(["", "operational", "limited", "maintenance", "retired"])
      .default(""),
    service: z.enum(["", "due"]).default(""),
    page: z.coerce.number().int().min(1).max(100000).default(1),
  })
  .strict();
const update = z
  .object({
    revision: z.number().int().positive(),
    state: z.enum(["operational", "limited", "maintenance", "retired"]),
    criticality: z.enum(["normal", "high", "critical"]),
    lastServiceOn: z.iso.date().nullable(),
    nextServiceOn: z.iso.date().nullable(),
    reason: z.string().trim().min(10).max(1000),
  })
  .strict()
  .refine(
    (v) =>
      !v.lastServiceOn || !v.nextServiceOn || v.nextServiceOn > v.lastServiceOn,
    { message: "Lần bảo trì tiếp theo phải sau lần gần nhất." },
  );
export function campusRouter(pool: pg.Pool) {
  const router = Router();
  router.use("/assets", assetMaintenanceRouter(pool));
  router.get("/usage", async (req, res) => {
    member(res);
    const input = z
      .object({
        roomId: z.string().min(1).max(160),
        assetId: z.string().min(1).max(160).optional(),
      })
      .strict()
      .parse(req.query);
    const usage = await usageProjection(pool, input.roomId, input.assetId);
    // Campus readers see operating restrictions, without incident identities or details.
    res.json({
      room: { status: usage.room.status },
      asset: usage.asset ? { status: usage.asset.status } : null,
      effectiveStatus: usage.effectiveStatus,
    });
  });
  router.get("/catalog", async (_req, res) => {
    const user = member(res);
    const [sites, buildings, units, categories, rooms] = await Promise.all([
      pool.query(
        "SELECT id,name,address FROM campus_sites WHERE active ORDER BY id",
      ),
      pool.query(
        'SELECT id,campus_id AS "campusId",name,floors,address,provenance FROM campus_buildings WHERE active ORDER BY id',
      ),
      pool.query("SELECT id,name,kind FROM campus_units ORDER BY name"),
      pool.query(
        'SELECT id,name,service_interval_months AS "serviceIntervalMonths" FROM asset_categories ORDER BY name',
      ),
      pool.query(
        `SELECT r.id,r.name,d.building_id AS "buildingId",d.unit_id AS "unitId",d.floor,d.floor_label AS "floorLabel",d.kind,d.capacity,d.accessible,d.code,d.provenance,count(a.id)::int AS "assetCount" FROM rooms r LEFT JOIN room_details d ON d.room_id=r.id LEFT JOIN assets a ON a.room_id=r.id GROUP BY r.id,d.room_id ORDER BY r.id`,
      ),
    ]);
    res.json({
      sites: sites.rows,
      buildings: buildings.rows,
      units: units.rows,
      categories: categories.rows,
      rooms: rooms.rows,
      canEdit: user.roles.includes("admin"),
    });
  });
  router.get("/assets", async (req, res) => {
    const user = member(res),
      parsed = filter.safeParse(req.query);
    if (!parsed.success)
      throw new HttpError(
        400,
        "INVALID_FILTER",
        "Bộ lọc tài sản không hợp lệ.",
      );
    const v = parsed.data;
    const where = `($1='' OR strpos(lower(a.id||' '||a.name||' '||coalesce(d.inventory_code,'')||' '||coalesce(d.serial_number,'')),lower($1))>0)
      AND ($2='' OR b.campus_id=$2) AND ($3='' OR b.id=$3) AND ($4='' OR d.category_id=$4)
      AND ($5='' OR d.state=$5) AND ($6='' OR (d.state<>'retired' AND d.next_service_on<=CURRENT_DATE))
      AND ($7='' OR a.room_id=$7)`;
    const args = [
      v.q,
      v.campus,
      v.building,
      v.category,
      v.state,
      v.service,
      v.room,
    ];
    const client = await pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const total = await client.query(
        `SELECT count(*)::int AS total FROM assets a LEFT JOIN asset_details d ON d.asset_id=a.id LEFT JOIN room_details rd ON rd.room_id=a.room_id LEFT JOIN campus_buildings b ON b.id=rd.building_id WHERE ${where}`,
        args,
      );
      const items = await client.query(
        `SELECT a.id,a.name,a.room_id AS "roomId",r.name AS "roomName",b.id AS "buildingId",b.name AS "buildingName",b.campus_id AS "campusId",s.name AS "campusName",d.inventory_code AS "inventoryCode",d.category_id AS "categoryId",d.unit_id AS "unitId",u.name AS "unitName",d.manufacturer,d.model,d.serial_number AS "serialNumber",to_char(d.acquired_on,'YYYY-MM-DD') AS "acquiredOn",to_char(d.warranty_until,'YYYY-MM-DD') AS "warrantyUntil",d.state,d.criticality,to_char(d.last_service_on,'YYYY-MM-DD') AS "lastServiceOn",to_char(d.next_service_on,'YYYY-MM-DD') AS "nextServiceOn",d.revision,${user.roles.includes("admin") ? "d.purchase_cost::text" : "NULL::text"} AS "purchaseCost" FROM assets a LEFT JOIN rooms r ON r.id=a.room_id LEFT JOIN asset_details d ON d.asset_id=a.id LEFT JOIN room_details rd ON rd.room_id=a.room_id LEFT JOIN campus_buildings b ON b.id=rd.building_id LEFT JOIN campus_sites s ON s.id=b.campus_id LEFT JOIN campus_units u ON u.id=d.unit_id WHERE ${where} ORDER BY a.id LIMIT 25 OFFSET $8`,
        [...args, (v.page - 1) * 25],
      );
      const summary = await client.query(
        `SELECT count(*)::int AS total,count(*) FILTER(WHERE state='operational')::int AS operational,count(*) FILTER(WHERE state='maintenance')::int AS maintenance,count(*) FILTER(WHERE state<>'retired' AND next_service_on<=CURRENT_DATE)::int AS due FROM asset_details`,
      );
      await client.query("COMMIT");
      res.json({
        items: items.rows,
        total: total.rows[0].total,
        page: v.page,
        pageSize: 25,
        summary: summary.rows[0],
      });
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  });
  router.patch("/assets/:id", async (req, res) => {
    const user = member(res);
    if (!user.roles.includes("admin"))
      throw new HttpError(
        403,
        "CAMPUS_ADMIN_REQUIRED",
        "Chỉ quản trị danh mục được cập nhật tài sản.",
      );
    const parsed = update.safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(
        400,
        "INVALID_ASSET",
        "Kiểm tra trạng thái, ngày bảo trì và lý do cập nhật.",
      );
    const v = parsed.data,
      client = await pool.connect();
    try {
      await client.query("BEGIN");
      const old = (
        await client.query(
          "SELECT * FROM asset_details WHERE asset_id=$1 FOR UPDATE",
          [req.params.id],
        )
      ).rows[0];
      if (!old)
        throw new HttpError(
          404,
          "ASSET_NOT_FOUND",
          "Tài sản chưa có hồ sơ vòng đời trong danh mục.",
        );
      if (old.revision !== v.revision)
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Tài sản đã được cập nhật. Tải lại trước khi lưu.",
        );
      if (
        v.lastServiceOn &&
        v.lastServiceOn <
          (old.acquired_on instanceof Date
            ? old.acquired_on.toISOString().slice(0, 10)
            : String(old.acquired_on).slice(0, 10))
      )
        throw new HttpError(
          400,
          "INVALID_SERVICE_DATE",
          "Ngày bảo trì phải sau ngày mua.",
        );
      const next = (
        await client.query(
          "UPDATE asset_details SET state=$2,criticality=$3,last_service_on=$4,next_service_on=$5,revision=revision+1,updated_at=now() WHERE asset_id=$1 RETURNING *",
          [
            req.params.id,
            v.state,
            v.criticality,
            v.lastServiceOn,
            v.nextServiceOn,
          ],
        )
      ).rows[0];
      await client.query(
        "INSERT INTO campus_events(actor_id,entity_type,entity_id,previous_value,next_value,reason) VALUES($1,'asset',$2,$3,$4,$5)",
        [
          user.id,
          req.params.id,
          JSON.stringify(old),
          JSON.stringify(next),
          v.reason,
        ],
      );
      await client.query("COMMIT");
      res.json({
        revision: next.revision,
        message: "Đã lưu tình trạng và lịch bảo trì tài sản.",
      });
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  });
  router.put("/assets/:id/details", async (req, res) => {
    const user = member(res);
    if (!user.roles.includes("admin"))
      throw new HttpError(
        403,
        "CAMPUS_ADMIN_REQUIRED",
        "Chỉ quản trị danh mục được lập hồ sơ tài sản.",
      );
    const parsed = z
      .object({
        inventoryCode: z.string().trim().min(2).max(80),
        categoryId: z.string().min(1).max(40),
        unitId: z.string().min(1).max(40),
        manufacturer: z.string().trim().min(2).max(160),
        model: z.string().trim().min(1).max(160),
        serialNumber: z.string().trim().max(160).nullable(),
        acquiredOn: z.iso.date(),
        warrantyUntil: z.iso.date().nullable(),
        purchaseCost: z.number().int().min(0).max(100_000_000_000),
        reason: z.string().trim().min(10).max(1000),
      })
      .strict()
      .refine((v) => !v.warrantyUntil || v.warrantyUntil >= v.acquiredOn)
      .safeParse(req.body);
    if (!parsed.success)
      throw new HttpError(
        400,
        "INVALID_ASSET_DETAILS",
        "Kiểm tra mã kiểm kê, đơn vị, ngày mua, bảo hành và nguyên giá.",
      );
    const v = parsed.data,
      db = await pool.connect();
    try {
      await db.query("BEGIN");
      if (
        !(
          await db.query("SELECT 1 FROM assets WHERE id=$1 FOR UPDATE", [
            req.params.id,
          ])
        ).rowCount
      )
        throw new HttpError(
          404,
          "ASSET_NOT_FOUND",
          "Thiết bị không thuộc danh mục.",
        );
      if (
        (
          await db.query("SELECT 1 FROM asset_details WHERE asset_id=$1", [
            req.params.id,
          ])
        ).rowCount
      )
        throw new HttpError(
          409,
          "ASSET_DETAILS_EXIST",
          "Thiết bị đã có hồ sơ kiểm kê. Tải lại để xem bản hiện hành.",
        );
      const refs = await db.query(
        "SELECT EXISTS(SELECT 1 FROM asset_categories WHERE id=$1) AND EXISTS(SELECT 1 FROM campus_units WHERE id=$2) AS valid",
        [v.categoryId, v.unitId],
      );
      if (!refs.rows[0].valid)
        throw new HttpError(
          400,
          "INVALID_ASSET_REFERENCE",
          "Đơn vị hoặc nhóm thiết bị không thuộc danh mục.",
        );
      const row = (
        await db.query(
          "INSERT INTO asset_details(asset_id,inventory_code,category_id,unit_id,manufacturer,model,serial_number,acquired_on,warranty_until,purchase_cost,state,criticality) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'operational','normal') RETURNING *",
          [
            req.params.id,
            v.inventoryCode,
            v.categoryId,
            v.unitId,
            v.manufacturer,
            v.model,
            v.serialNumber || null,
            v.acquiredOn,
            v.warrantyUntil,
            v.purchaseCost,
          ],
        )
      ).rows[0];
      await db.query(
        "INSERT INTO campus_events(actor_id,entity_type,entity_id,previous_value,next_value,reason) VALUES($1,'asset_register',$2,'{}',$3,$4)",
        [user.id, req.params.id, JSON.stringify(row), v.reason],
      );
      await db.query("COMMIT");
      res.status(201).json({
        revision: row.revision,
        message: "Đã lập hồ sơ kiểm kê tài sản.",
      });
    } catch (e) {
      await db.query("ROLLBACK");
      if ((e as { code?: string }).code === "23505")
        throw new HttpError(
          409,
          "ASSET_CODE_CONFLICT",
          "Mã kiểm kê hoặc số sê-ri đã được sử dụng.",
        );
      throw e;
    } finally {
      db.release();
    }
  });
  return router;
}
