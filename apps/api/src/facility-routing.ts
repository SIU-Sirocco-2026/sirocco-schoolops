// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { Router } from "express";
import { z } from "zod";
import type pg from "pg";
import type { Principal } from "./auth.js";
import { HttpError } from "./errors.js";
import { canonical } from "./packs.js";
import { slaPolicySchema } from "./facility-sla.js";
import { responsePolicy } from "./facility-response.js";
import { createHash } from "node:crypto";

type RouteCandidate = { teamId: string; scope: "asset" | "room" | "default" };
export type IntakeRouting = RouteCandidate & { skipped: RouteCandidate[] };

export async function selectIntakeRoute(
  db: pg.PoolClient,
  roomId: string,
  assetId: string | null,
): Promise<IntakeRouting> {
  await db.query("SELECT pg_advisory_xact_lock_shared(731043)");
  const result = await db.query<RouteCandidate & { staffed: boolean }>(
    `
    SELECT r.team_id AS "teamId",
      CASE WHEN r.asset_id IS NOT NULL THEN 'asset'
           WHEN r.room_id IS NOT NULL THEN 'room' ELSE 'default' END AS scope,
      EXISTS (
        SELECT 1 FROM team_members tm JOIN memberships m ON m.subject_id=tm.subject_id
        WHERE tm.team_id=r.team_id AND m.enabled AND 'coordinator'=ANY(m.roles)
        FOR SHARE OF tm,m
      ) AS staffed
    FROM facility_routes r
    WHERE r.room_id IS NULL OR (r.room_id=$1 AND (r.asset_id IS NULL OR r.asset_id=$2))
    ORDER BY (r.asset_id IS NOT NULL) DESC, (r.room_id IS NOT NULL) DESC`,
    [roomId, assetId],
  );
  const skipped: RouteCandidate[] = [];
  for (const { staffed, ...candidate } of result.rows) {
    if (staffed) return { ...candidate, skipped };
    skipped.push(candidate);
  }
  throw new HttpError(
    503,
    "NO_INTAKE_ROUTE",
    "Chưa có tổ tiếp nhận với điều phối viên đang hoạt động. Giữ bản nháp và liên hệ quản trị để bổ sung nhân sự hoặc tuyến mặc định.",
  );
}

const route = z
  .object({
    roomId: z.string().trim().min(1).max(40).nullable(),
    assetId: z.string().trim().min(1).max(60).nullable(),
    teamId: z.string().trim().min(1).max(60),
  })
  .strict();

const routeSet = z
  .array(route)
  .min(1)
  .max(500)
  .superRefine((rows, ctx) => {
    const keys = new Set<string>();
    for (const row of rows) {
      const key = row.assetId
        ? "asset:" + row.assetId
        : row.roomId
          ? "room:" + row.roomId
          : "default";
      if (keys.has(key) || (row.assetId && !row.roomId))
        ctx.addIssue({
          code: "custom",
          message: "Tuyến trùng hoặc thiếu phòng của thiết bị.",
        });
      keys.add(key);
    }
    if (!keys.has("default"))
      ctx.addIssue({ code: "custom", message: "Cần có một tuyến mặc định." });
  });

const revisionOf = (routes: unknown) =>
  createHash("sha256").update(canonical(routes)).digest("hex");
const readRoutes = async (db: pg.Pool | pg.PoolClient) =>
  (
    await db.query<z.infer<typeof route>>(
      'SELECT room_id AS "roomId", asset_id AS "assetId", team_id AS "teamId" FROM facility_routes ORDER BY room_id NULLS FIRST,asset_id NULLS FIRST',
    )
  ).rows;

async function readTeams(db: pg.Pool | pg.PoolClient) {
  return (
    await db.query<{ id: string; name: string; members: string[] }>(`
    SELECT t.id,t.name,coalesce(array_agg(tm.subject_id ORDER BY tm.subject_id) FILTER (WHERE tm.subject_id IS NOT NULL),'{}') AS members
    FROM teams t LEFT JOIN team_members tm ON tm.team_id=t.id GROUP BY t.id,t.name ORDER BY t.name,t.id`)
  ).rows;
}

export function facilityRoutingRouter(pool: pg.Pool) {
  const router = Router();
  router.use((_req, res, next) => {
    const user = res.locals.principal as Principal;
    if (!user.roles.includes("admin"))
      return next(
        new HttpError(
          403,
          "FORBIDDEN",
          "Cần quyền quản trị để cấu hình tuyến tiếp nhận.",
        ),
      );
    next();
  });
  router.get("/", async (_req, res) => {
    const routes = await readRoutes(pool);
    const eligible = (
      await pool.query(
        "SELECT subject_id AS id,display_name AS name,roles FROM memberships WHERE enabled AND roles && ARRAY['coordinator','technician'] ORDER BY display_name,subject_id",
      )
    ).rows;
    const coordinatorIds = new Set<string>(
      eligible
        .filter((person) => person.roles.includes("coordinator"))
        .map((person) => person.id),
    );
    const open = await pool.query<{ teamId: string; count: number }>(
      `SELECT intake_team_id AS "teamId", count(*)::int AS count FROM cases
       WHERE pack_id='g01' AND intake_team_id IS NOT NULL AND archived_at IS NULL AND status<>'closed'
       GROUP BY intake_team_id`,
    );
    const openByTeam = new Map(open.rows.map((row) => [row.teamId, row.count]));
    const teams = (await readTeams(pool)).map((team) => ({
      ...team,
      revision: revisionOf(team),
      activeCoordinatorCount: team.members.filter((id) =>
        coordinatorIds.has(id),
      ).length,
      openIntakeCount: openByTeam.get(team.id) ?? 0,
    }));
    const policy = (
      await pool.query(
        "SELECT config,revision FROM facility_response_policy WHERE id",
      )
    ).rows[0];
    res.json({
      routes,
      teams,
      eligible,
      revision: revisionOf(routes),
      responsePolicy: policy,
      slaPolicy: (
        await pool.query(
          "SELECT config,revision FROM facility_sla_policy ORDER BY revision DESC LIMIT 1",
        )
      ).rows[0],
    });
  });
  router.post("/teams", async (req, res) => {
    const actor = res.locals.principal as Principal;
    const input = z
      .object({
        id: z
          .string()
          .trim()
          .regex(/^[a-z][a-z0-9_-]{1,59}$/),
        name: z.string().trim().min(2).max(120),
        members: z.array(z.uuid()).max(100),
        revision: z
          .string()
          .regex(/^[0-9a-f]{64}$/)
          .nullable(),
      })
      .strict()
      .parse(req.body);
    const members = [...new Set(input.members)].sort();
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock(731043)");
      const old = (await readTeams(db)).find((team) => team.id === input.id);
      if ((old ? revisionOf(old) : null) !== input.revision)
        throw new HttpError(
          409,
          "STALE_TEAM",
          "Thành viên của tổ đã đổi hoặc mã tổ đã được dùng.",
        );
      const eligible = await db.query(
        "SELECT subject_id,roles FROM memberships WHERE enabled AND subject_id=ANY($1::uuid[]) AND roles && ARRAY['coordinator','technician'] FOR SHARE",
        [members],
      );
      if (eligible.rowCount !== members.length)
        throw new HttpError(
          409,
          "INVALID_TEAM_MEMBERS",
          "Chỉ chọn điều phối viên và kỹ thuật viên đang hoạt động.",
        );
      if (
        !eligible.rows.some((person) => person.roles.includes("coordinator"))
      ) {
        const inUse = await db.query(
          `SELECT 1 FROM facility_routes WHERE team_id=$1
           UNION ALL
           SELECT 1 FROM cases WHERE pack_id='g01' AND intake_team_id=$1
             AND archived_at IS NULL AND status<>'closed'
           LIMIT 1`,
          [input.id],
        );
        if (inUse.rowCount)
          throw new HttpError(
            409,
            "INTAKE_TEAM_NEEDS_COORDINATOR",
            "Tổ có tuyến tiếp nhận hoặc hồ sơ đang mở. Hãy bổ sung điều phối viên đang hoạt động trong cùng lần lưu.",
          );
      }
      await db.query(
        "INSERT INTO teams(id,name) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET name=excluded.name",
        [input.id, input.name],
      );
      await db.query("DELETE FROM team_members WHERE team_id=$1", [input.id]);
      await db.query(
        "INSERT INTO team_members(team_id,subject_id) SELECT $1,unnest($2::uuid[])",
        [input.id, members],
      );
      const team = { id: input.id, name: input.name, members };
      await db.query(
        "INSERT INTO facility_team_events(actor_id,team_id,previous_team,team) VALUES($1,$2,$3,$4)",
        [
          actor.id,
          input.id,
          old ? JSON.stringify(old) : null,
          JSON.stringify(team),
        ],
      );
      await db.query("COMMIT");
      res.json({ ...team, revision: revisionOf(team) });
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  });
  router.post("/sla-policy", async (req, res) => {
    const input = z
      .object({
        revision: z.number().int().positive(),
        config: slaPolicySchema,
      })
      .strict()
      .parse(req.body);
    const actor = res.locals.principal as Principal;
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock(731053)");
      const current = (
        await db.query<{ revision: number }>(
          "SELECT revision FROM facility_sla_policy ORDER BY revision DESC LIMIT 1",
        )
      ).rows[0]!;
      if (current.revision !== input.revision)
        throw new HttpError(
          409,
          "STALE_SLA_POLICY",
          "Lịch SLA đã đổi. Hãy tải lại.",
        );
      const next = (
        await db.query(
          "INSERT INTO facility_sla_policy(revision,config,actor_id) VALUES($1,$2,$3) RETURNING revision,config",
          [input.revision + 1, input.config, actor.id],
        )
      ).rows[0];
      await db.query("COMMIT");
      res.json(next);
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  });
  router.post("/response-policy", async (req, res) => {
    const user = res.locals.principal as Principal;
    const input = z
      .object({ revision: z.number().int().positive(), config: responsePolicy })
      .strict()
      .parse(req.body);
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const previous = (
        await db.query(
          "SELECT config,revision FROM facility_response_policy WHERE id FOR UPDATE",
        )
      ).rows[0];
      if (previous.revision !== input.revision)
        throw new HttpError(
          409,
          "STALE_RESPONSE_POLICY",
          "Lịch phản hồi đã đổi. Hãy tải lại.",
        );
      const next = (
        await db.query(
          "UPDATE facility_response_policy SET config=$1,revision=revision+1 WHERE id RETURNING config,revision",
          [JSON.stringify(input.config)],
        )
      ).rows[0];
      await db.query(
        "INSERT INTO facility_response_policy_events(actor_id,previous_config,config) VALUES($1,$2,$3)",
        [user.id, JSON.stringify(previous.config), JSON.stringify(next.config)],
      );
      await db.query("COMMIT");
      res.json(next);
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  });
  router.post("/", async (req, res) => {
    const input = z
      .object({
        revision: z.string().regex(/^[0-9a-f]{64}$/),
        routes: routeSet,
        preview: z.boolean(),
      })
      .strict()
      .parse(req.body);
    const user = res.locals.principal as Principal;
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SELECT pg_advisory_xact_lock(731043)");
      const previous = await readRoutes(db);
      if (revisionOf(previous) !== input.revision)
        throw new HttpError(
          409,
          "STALE_ROUTING",
          "Tuyến đã thay đổi. Tải lại trước khi nhập.",
        );
      const issues = await db.query<{ row: number }>(
        `
        SELECT r.ord::int AS row FROM jsonb_to_recordset($1::jsonb)
        AS r("roomId" text,"assetId" text,"teamId" text,ord int)
        LEFT JOIN rooms ON rooms.id=r."roomId"
        LEFT JOIN assets ON assets.id=r."assetId" AND assets.room_id=r."roomId"
        LEFT JOIN teams ON teams.id=r."teamId"
        WHERE teams.id IS NULL OR (r."roomId" IS NOT NULL AND rooms.id IS NULL)
          OR (r."assetId" IS NOT NULL AND assets.id IS NULL)
        ORDER BY r.ord`,
        [
          JSON.stringify(
            input.routes.map((row, i) => ({ ...row, ord: i + 1 })),
          ),
        ],
      );
      if (issues.rowCount)
        throw new HttpError(
          400,
          "INVALID_ROUTE_REFERENCE",
          "Kiểm tra phòng, thiết bị và tổ ở dòng " +
            issues.rows.map((x) => x.row).join(", ") +
            ".",
        );
      if (!input.preview) {
        await db.query("DELETE FROM facility_routes");
        await db.query(
          `INSERT INTO facility_routes(room_id,asset_id,team_id)
          SELECT "roomId","assetId","teamId" FROM jsonb_to_recordset($1::jsonb)
          AS r("roomId" text,"assetId" text,"teamId" text)`,
          [JSON.stringify(input.routes)],
        );
        await db.query(
          "INSERT INTO facility_route_events(actor_id,previous_routes,routes) VALUES($1,$2,$3)",
          [user.id, JSON.stringify(previous), JSON.stringify(input.routes)],
        );
      }
      const routes = input.preview ? input.routes : await readRoutes(db);
      await db.query("COMMIT");
      res.json({
        routes,
        revision: input.preview ? input.revision : revisionOf(routes),
        preview: input.preview,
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
