// SPDX-License-Identifier: Apache-2.0
import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { HttpError } from "./errors.js";
import type { Principal } from "./auth.js";

export async function saveEmailContact(pool: pg.Pool, id: string, actor: string, body: unknown, selfService = false) {
    if (selfService && id !== actor)
      throw new HttpError(403, "EMAIL_PREFERENCES_FORBIDDEN", "Chỉ được chỉnh email của chính mình.");
    const identity = z.uuid().safeParse(id);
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
      .safeParse(body);
    if (!identity.success || !parsed.success)
      throw new HttpError(
        400,
        "INVALID_EMAIL_CONTACT",
        "Kiểm tra địa chỉ email, lựa chọn nhận thư và phiên bản.",
      );
    const input = parsed.data;
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const member = await db.query(
        selfService
          ? "SELECT 1 FROM memberships WHERE subject_id=$1 AND enabled FOR UPDATE"
          : "SELECT 1 FROM memberships WHERE subject_id=$1 AND enabled AND roles && ARRAY['reporter','technician']::text[] FOR UPDATE",
        [id],
      );
      if (!member.rowCount)
        throw new HttpError(
          404,
          "RECIPIENT_NOT_FOUND",
          selfService ? "Tài khoản không còn hoạt động." : "Người nhận không còn là người báo hoặc kỹ thuật viên đang hoạt động.",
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
          selfService ? "Người dùng tự cập nhật email nhận thông báo" : "Cập nhật địa chỉ đã xác nhận và lựa chọn nhận email",
        ],
      );
      await db.query("COMMIT");
      return row;
    } catch (e) {
      await db.query("ROLLBACK");
      throw e;
    } finally {
      db.release();
    }
}

export function emailPreferencesRouter(pool: pg.Pool) {
  const router = Router();
  router.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  router.get("/", async (_req, res) => {
    const id = (res.locals.principal as Principal).id;
    const row = (await pool.query(`SELECT coalesce(c.email,'') AS email,coalesce(c.opted_in,false) AS "optedIn",coalesce(c.revision,0) AS revision,
      m.roles && ARRAY['reporter','technician']::text[] AS "emailSupported"
      FROM memberships m LEFT JOIN notification_email_contacts c ON c.subject_id=m.subject_id
      WHERE m.subject_id=$1 AND m.enabled`, [id])).rows[0];
    if (!row) throw new HttpError(403, "MEMBERSHIP_DISABLED", "Tài khoản không còn hoạt động.");
    res.json(row);
  });
  router.put("/", async (req, res) => {
    const id = (res.locals.principal as Principal).id;
    res.json(await saveEmailContact(pool, id, id, req.body, true));
  });
  return router;
}
