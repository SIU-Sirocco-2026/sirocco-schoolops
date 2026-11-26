// SPDX-License-Identifier: Apache-2.0
import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { HttpError } from "./errors.js";
import type { Principal } from "./auth.js";
import { runtimeVersion } from "./runtime-version.js";

export async function operationsStatus(pool: pg.Pool) {
  const start = performance.now();
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await db.query("SET LOCAL statement_timeout='5s'");
    const health = (
      await db.query(`SELECT now() AS "asOf",pg_database_size(current_database())::text AS "databaseBytes",
      (SELECT extract(epoch FROM now()-last_seen)::float FROM worker_heartbeat WHERE id='phase3') AS "workerAgeSeconds"`)
    ).rows[0];
    const commands = (
      await db.query(`SELECT w.state,count(*)::int AS count,
      coalesce(max(extract(epoch FROM now()-w.created_at)) FILTER (WHERE w.state IN ('pending','blocked')),0)::float AS "oldestSeconds"
      FROM workflow_commands w JOIN cases c ON c.id=w.case_id WHERE c.pack_id='g01' GROUP BY w.state ORDER BY w.state`)
    ).rows;
    const scans = (
      await db.query(`SELECT e.scan_status AS state,count(*)::int AS count,
      coalesce(max(extract(epoch FROM now()-e.created_at)) FILTER (WHERE e.scan_status IN ('pending','error')),0)::float AS "oldestSeconds"
      FROM evidence e JOIN cases c ON c.id=e.case_id WHERE c.pack_id='g01' GROUP BY e.scan_status ORDER BY e.scan_status`)
    ).rows;
    const notifications = (
      await db.query(`SELECT channel,status AS state,count(*)::int AS count,
      coalesce(max(extract(epoch FROM now()-created_at)) FILTER(WHERE status IN ('pending','retry_wait','processing')),0)::float AS "oldestSeconds"
      FROM notification_deliveries GROUP BY channel,status ORDER BY channel,status`)
    ).rows;
    await db.query("COMMIT");
    const alerts: string[] = [];
    if (health.workerAgeSeconds === null || health.workerAgeSeconds > 20)
      alerts.push("WORKER_STALE");
    if (commands.some((r) => r.state === "blocked" || r.oldestSeconds > 120))
      alerts.push("WORKFLOW_BACKLOG");
    if (scans.some((r) => r.state === "error" || r.oldestSeconds > 120))
      alerts.push("SCAN_BACKLOG");
    if (
      notifications.some(
        (r) => r.state === "dead_letter" || r.oldestSeconds > 120,
      )
    )
      alerts.push("NOTIFICATION_BACKLOG");
    if (pool.waitingCount > 0) alerts.push("DATABASE_POOL_WAIT");
    return {
      ...health,
      queryMs: Math.round(performance.now() - start),
      pool: {
        total: pool.totalCount,
        idle: pool.idleCount,
        waiting: pool.waitingCount,
      },
      commands,
      scans,
      notifications,
      alerts,
      smtpEnabled: process.env.SMTP_ENABLED === "true",
    };
  } catch (e) {
    await db.query("ROLLBACK");
    if ((e as { code?: string }).code === "57014")
      throw new HttpError(
        503,
        "OPERATIONS_TIMEOUT",
        "Chưa đọc được số liệu trong giới hạn thời gian. Hãy thử lại.",
      );
    throw e;
  } finally {
    db.release();
  }
}
export function operationsMetrics(
  status: Awaited<ReturnType<typeof operationsStatus>>,
) {
  const metric = (name: string, value: number, labels = "") =>
    `schoolops_${name}${labels} ${value}`;
  const lines = [
    metric("worker_age_seconds", status.workerAgeSeconds ?? -1),
    metric("database_bytes", Number(status.databaseBytes)),
    metric("database_query_ms", status.queryMs),
    metric("pool_waiting", status.pool.waiting),
    metric("pool_connections", status.pool.total),
    metric("alerts", status.alerts.length),
  ];
  for (const [name, rows] of [
    ["workflow", status.commands],
    ["scan", status.scans],
    ["notification", status.notifications],
  ] as const)
    for (const row of rows) {
      const labels = `{state="${row.state}"${"channel" in row ? `,channel="${row.channel}"` : ""}}`;
      lines.push(
        metric(name + "_count", row.count, labels),
        metric(name + "_oldest_seconds", row.oldestSeconds, labels),
      );
    }
  return lines.join("\n") + "\n";
}
export function operationsRouter(pool: pg.Pool) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!(res.locals.principal as Principal).roles.includes("admin"))
      return next(
        new HttpError(
          403,
          "OPERATIONS_FORBIDDEN",
          "Cần quyền quản trị vận hành.",
        ),
      );
    next();
  });
  router.get("/runtime", async (_req, res) => res.json(await runtimeVersion()));
  router.get("/status", async (_req, res) =>
    res.json(await operationsStatus(pool)),
  );
  router.get("/metrics", async (_req, res) =>
    res
      .type("text/plain; version=0.0.4")
      .send(operationsMetrics(await operationsStatus(pool))),
  );
  router.get("/email-contacts", async (_req, res) =>
    res.json({
      items: (
        await pool.query(`SELECT m.subject_id AS id,m.display_name AS name,m.roles,coalesce(c.email,'') AS email,coalesce(c.opted_in,false) AS "optedIn",coalesce(c.revision,0) AS revision
    FROM memberships m LEFT JOIN notification_email_contacts c ON c.subject_id=m.subject_id
    WHERE m.enabled AND m.roles && ARRAY['reporter','technician']::text[] ORDER BY m.display_name,m.subject_id`)
      ).rows,
    }),
  );
  router.put("/email-contacts/:id", async (req, res) => {
    const identity = z.uuid().safeParse(req.params.id);
    const parsed = z
      .object({
        email: z
          .email()
          .max(254)
          .refine((v) => !/[\r\n]/.test(v)),
        optedIn: z.boolean(),
        revision: z.number().int().nonnegative(),
      })
      .strict()
      .safeParse(req.body);
    if (!identity.success || !parsed.success)
      throw new HttpError(
        400,
        "INVALID_EMAIL_CONTACT",
        "Kiểm tra địa chỉ email, lựa chọn nhận thư và phiên bản.",
      );
    const id = identity.data,
      input = parsed.data;
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const member = await db.query(
        "SELECT 1 FROM memberships WHERE subject_id=$1 AND enabled AND roles && ARRAY['reporter','technician']::text[] FOR UPDATE",
        [id],
      );
      if (!member.rowCount)
        throw new HttpError(
          404,
          "RECIPIENT_NOT_FOUND",
          "Người nhận không còn là người báo hoặc kỹ thuật viên đang hoạt động.",
        );
      const old = (
        await db.query(
          "SELECT * FROM notification_email_contacts WHERE subject_id=$1 FOR UPDATE",
          [id],
        )
      ).rows[0];
      if ((old?.revision ?? 0) !== input.revision)
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Địa chỉ đã thay đổi. Tải lại trước khi lưu.",
        );
      const actor = (res.locals.principal as Principal).id;
      const row = (
        await db.query(
          `INSERT INTO notification_email_contacts(subject_id,email,opted_in,revision,updated_by) VALUES($1,$2,$3,1,$4)
        ON CONFLICT(subject_id) DO UPDATE SET email=excluded.email,opted_in=excluded.opted_in,revision=notification_email_contacts.revision+1,updated_by=excluded.updated_by,updated_at=now() RETURNING revision`,
          [id, input.email, input.optedIn, actor],
        )
      ).rows[0];
      await db.query(
        "INSERT INTO campus_events(actor_id,entity_type,entity_id,previous_value,next_value,reason) VALUES($1,'notification_contact',$2,$3,$4,$5)",
        [
          actor,
          id,
          JSON.stringify(old ?? {}),
          JSON.stringify(input),
          "Cập nhật địa chỉ đã xác nhận và lựa chọn nhận email",
        ],
      );
      await db.query("COMMIT");
      res.json(row);
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
  });
  return router;
}
