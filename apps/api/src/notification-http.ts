// SPDX-License-Identifier: Apache-2.0
import { Router, type ErrorRequestHandler } from "express";
import type pg from "pg";
import { z } from "zod";
import type { Principal } from "./auth.js";
import { caseScopeSql } from "./g01-policy.js";
import { HttpError } from "./errors.js";

const numericId = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n);
const page = z
  .object({
    before: numericId.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
const absent = () =>
  new HttpError(
    404,
    "NOT_FOUND",
    "Không tìm thấy thông báo hoặc bạn không còn quyền xem.",
  );
const message = "Bạn được giao xử lý một hồ sơ cơ sở vật chất.";
const notificationError: ErrorRequestHandler = (error, _req, _res, next) => {
  if (error instanceof HttpError) return next(error);
  if (error instanceof z.ZodError)
    return next(
      new HttpError(
        400,
        "INVALID_NOTIFICATION_REQUEST",
        "Dữ liệu yêu cầu thông báo không hợp lệ.",
      ),
    );
  // Do not send database exception text or request bodies to the shared logger.
  console.warn("Notification API unavailable");
  next(
    new HttpError(
      503,
      "NOTIFICATION_UNAVAILABLE",
      "Thông báo tạm thời chưa sẵn sàng. Vui lòng thử lại.",
    ),
  );
};
// Read membership roles and team bindings in the same SQL snapshot as the inbox.
const liveScope = caseScopeSql
  .replaceAll(
    "$2::text[]",
    "(SELECT roles FROM memberships WHERE subject_id=$1 AND enabled)::text[]",
  )
  .replaceAll(
    "$3::text[]",
    "ARRAY(SELECT team_id FROM team_members WHERE subject_id=$1)",
  );
const visible = `n.recipient_id=$1 AND c.pack_id='g01' AND n.delivery_id IS NOT NULL
  AND EXISTS(SELECT 1 FROM memberships WHERE subject_id=$1 AND enabled) AND ${liveScope}`;
const fields = `n.id::text,n.case_id AS "caseId",c.code,n.created_at AS "createdAt",n.read_at AS "readAt"`;

export function notificationInboxRouter(pool: pg.Pool) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get("/", async (req, res) => {
    const input = page.parse(req.query);
    const user = res.locals.principal as Principal;
    const result = await pool.query(
      `SELECT ${fields} FROM case_notifications n JOIN cases c ON c.id=n.case_id
       WHERE ${visible} AND ($2::bigint IS NULL OR n.id<$2) ORDER BY n.id DESC LIMIT $3`,
      [user.id, input.before ?? null, input.limit + 1],
    );
    const items = result.rows
      .slice(0, input.limit)
      .map((row) => ({ ...row, message }));
    res.json({
      items,
      nextCursor: result.rows.length > input.limit ? items.at(-1)!.id : null,
    });
  });
  router.get("/:id", async (req, res) => {
    const id = numericId.parse(req.params.id);
    const result = await pool.query(
      `SELECT ${fields} FROM case_notifications n JOIN cases c ON c.id=n.case_id WHERE ${visible} AND n.id=$2`,
      [(res.locals.principal as Principal).id, id],
    );
    if (!result.rowCount) throw absent();
    res.json({ ...result.rows[0], message });
  });
  router.post("/:id/read", async (req, res) => {
    const id = numericId.parse(req.params.id);
    z.object({})
      .strict()
      .parse(req.body ?? {});
    const result = await pool.query(
      `UPDATE case_notifications n SET read_at=coalesce(n.read_at,clock_timestamp()) FROM cases c
       WHERE c.id=n.case_id AND ${visible} AND n.id=$2 RETURNING n.id::text,n.read_at AS "readAt"`,
      [(res.locals.principal as Principal).id, id],
    );
    if (!result.rowCount) throw absent();
    res.json(result.rows[0]);
  });
  router.use(notificationError);
  return router;
}

/** Local, explicitly provisioned capabilities; Core admin does not imply access. */
export function notificationOperatorRouter(pool: pg.Pool) {
  const router = Router();
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  async function authorized(
    db: pg.PoolClient,
    id: string,
    capability: "can_view" | "can_redrive",
  ) {
    const result = await db.query(
      `SELECT 1 FROM notification_operator_grants g JOIN memberships m ON m.subject_id=g.subject_id
       WHERE g.subject_id=$1 AND m.enabled AND g.${capability} FOR SHARE OF g,m`,
      [id],
    );
    if (!result.rowCount)
      throw new HttpError(
        403,
        "NOTIFICATION_OPERATOR_FORBIDDEN",
        "Chưa được cấp quyền vận hành thông báo.",
      );
  }
  router.get("/dead-letter", async (req, res) => {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await authorized(db, (res.locals.principal as Principal).id, "can_view");
      const input = z
        .object({
          before: z.uuid().optional(),
          limit: z.coerce.number().int().min(1).max(100).default(25),
        })
        .strict()
        .parse(req.query);
      const result = await db.query(
        `SELECT id,event_id::text AS "eventId",attempts,last_error_code AS "errorCode",last_error_at AS "errorAt",created_at AS "createdAt"
         FROM notification_deliveries WHERE status='dead_letter' AND ($1::uuid IS NULL OR id<$1) ORDER BY id DESC LIMIT $2`,
        [input.before ?? null, input.limit + 1],
      );
      await db.query("COMMIT");
      const items = result.rows.slice(0, input.limit);
      res.json({
        items,
        nextCursor: result.rows.length > input.limit ? items.at(-1)!.id : null,
      });
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  });
  router.get("/stats", async (_req, res) => {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await authorized(db, (res.locals.principal as Principal).id, "can_view");
      const result = await db.query(`SELECT status,count(*)::integer AS count,
        coalesce(max(extract(epoch FROM clock_timestamp()-created_at)) FILTER (WHERE status IN ('pending','retry_wait')),0)::double precision AS "oldestPendingSeconds",
        coalesce(sum(greatest(attempts-1,0)),0)::integer AS retries FROM notification_deliveries GROUP BY status ORDER BY status`);
      await db.query("COMMIT");
      res.json({ states: result.rows });
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  });
  router.post("/:id/redrive", async (req, res) => {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const actor = (res.locals.principal as Principal).id;
      await authorized(db, actor, "can_redrive");
      const id = z.uuid().parse(req.params.id);
      const requestId = z.uuid().parse(req.get("Idempotency-Key"));
      const input = z
        .object({
          reason: z.string().trim().min(1).max(500),
          acceptDuplicateRisk: z.boolean().optional(),
        })
        .strict()
        .parse(req.body);
      const row = (
        await db.query(
          "SELECT status,last_error_code FROM notification_deliveries WHERE id=$1 FOR UPDATE",
          [id],
        )
      ).rows[0];
      if (!row) throw absent();
      const previous = (
        await db.query(
          "SELECT reason,accept_duplicate_risk FROM notification_redrive_events WHERE delivery_id=$1 AND request_id=$2",
          [id, requestId],
        )
      ).rows[0];
      if (
        previous &&
        (previous.reason !== input.reason ||
          previous.accept_duplicate_risk !== Boolean(input.acceptDuplicateRisk))
      )
        throw new HttpError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "Mã yêu cầu đã được dùng với lý do khác.",
        );
      if (
        row.last_error_code === "SMTP_DELIVERY_UNCERTAIN" &&
        !input.acceptDuplicateRisk &&
        !previous
      )
        throw new HttpError(
          409,
          "SMTP_DUPLICATE_RISK",
          "Lần gửi trước chưa rõ kết quả. Kiểm tra hộp thư và xác nhận acceptDuplicateRisk trước khi gửi lại.",
        );
      const redriven = row.status === "dead_letter" && !previous;
      if (redriven) {
        await db.query(
          `UPDATE notification_deliveries SET status='pending',attempts=0,next_attempt_at=clock_timestamp(),
           lease_owner=NULL,lease_until=NULL,dispatch_started_at=NULL,updated_at=clock_timestamp() WHERE id=$1`,
          [id],
        );
        await db.query(
          "INSERT INTO notification_redrive_events(delivery_id,actor_id,reason,request_id,accept_duplicate_risk) VALUES($1,$2,$3,$4,$5)",
          [
            id,
            actor,
            input.reason,
            requestId,
            Boolean(input.acceptDuplicateRisk),
          ],
        );
      }
      await db.query("COMMIT");
      res.json({ id, redriven });
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    } finally {
      db.release();
    }
  });
  router.use(notificationError);
  return router;
}
