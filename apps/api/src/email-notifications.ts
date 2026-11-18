// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import type pg from "pg";
import {
  notificationRetryDelay,
  liveRecipient,
  type NotificationConfig,
  type NotificationClaim,
} from "./notifications.js";
import { canReadCase } from "./g01-policy.js";
import { smtpFailure, type SmtpConfig, type SmtpSender } from "./smtp.js";

export async function claimEmailNotifications(
  pool: pg.Pool,
  config: NotificationConfig,
  smtp: SmtpConfig,
): Promise<NotificationClaim[]> {
  if (!config.enabled || !smtp.enabled) return [];
  // A durable send marker makes recovery conservative: after a crash an uncertain
  // SMTP attempt is dead-lettered, rather than automatically sending it twice.
  const terminal = "d.dispatch_started_at IS NOT NULL OR d.attempts >= $4";
  const rows = await pool.query<NotificationClaim>(
    `WITH candidates AS (
    SELECT id FROM notification_deliveries WHERE channel='email' AND
      ((status IN ('pending','retry_wait') AND next_attempt_at<=clock_timestamp()) OR (status='processing' AND lease_until<=clock_timestamp()))
    ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT $1)
    UPDATE notification_deliveries d SET
      status=CASE WHEN ${terminal} THEN 'dead_letter' ELSE 'processing' END,
      attempts=CASE WHEN ${terminal} THEN d.attempts ELSE d.attempts+1 END,
      lease_owner=CASE WHEN ${terminal} THEN NULL ELSE $2 END,
      lease_until=CASE WHEN ${terminal} THEN NULL ELSE clock_timestamp()+$3*interval '1 millisecond' END,
      last_error_code=CASE WHEN d.dispatch_started_at IS NOT NULL THEN 'SMTP_DELIVERY_UNCERTAIN' WHEN d.attempts >= $4 THEN 'ATTEMPTS_EXHAUSTED' ELSE d.last_error_code END,
      last_error_at=CASE WHEN ${terminal} THEN clock_timestamp() ELSE d.last_error_at END,
      dispatch_started_at=CASE WHEN ${terminal} THEN d.dispatch_started_at ELSE clock_timestamp() END,updated_at=clock_timestamp()
    FROM candidates WHERE d.id=candidates.id RETURNING d.id,d.lease_owner,d.attempts`,
    [
      Math.min(config.batchSize, 2), // Leave pool capacity for workflow/scanning lanes.
      randomUUID(),
      Math.max(config.leaseMs, 30000),
      config.maxAttempts,
    ],
  );
  return rows.rows.filter((r) => r.lease_owner !== null);
}
class PermanentEmailError extends Error {}
export async function dispatchEmailNotification(
  pool: pg.Pool,
  claim: NotificationClaim,
  config: NotificationConfig,
  smtp: SmtpConfig,
  send: SmtpSender,
) {
  const db = await pool.connect();
  let sending = false;
  try {
    await db.query("BEGIN");
    const delivery = (
      await db.query(
        `SELECT * FROM notification_deliveries WHERE id=$1 AND channel='email' AND status='processing' AND lease_owner=$2 AND lease_until>clock_timestamp() FOR UPDATE`,
        [claim.id, claim.lease_owner],
      )
    ).rows[0];
    if (!delivery) {
      await db.query("COMMIT");
      return false;
    }
    if (
      delivery.event_type !== "g01.assignment.created" ||
      delivery.schema_version !== 1
    )
      throw new PermanentEmailError("UNSUPPORTED_EVENT");
    const { member, teams } = await liveRecipient(db, delivery.recipient_id);
    const row = (
      await db.query(
        "SELECT * FROM cases WHERE id=$1 AND pack_id='g01' FOR SHARE",
        [delivery.aggregate_id],
      )
    ).rows[0];
    const contact = (
      await db.query(
        "SELECT email,opted_in FROM notification_email_contacts WHERE subject_id=$1 FOR SHARE",
        [delivery.recipient_id],
      )
    ).rows[0];
    if (!member?.enabled || !row || !canReadCase(member, row, teams))
      throw new PermanentEmailError("RECIPIENT_ACCESS_REVOKED");
    if (!contact?.opted_in)
      throw new PermanentEmailError("RECIPIENT_OPTED_OUT");
    if (!smtp.enabled) throw new PermanentEmailError("SMTP_DISABLED");
    const url = new URL("/", smtp.origin);
    url.search = new URLSearchParams({ view: "g01", case: row.id }).toString();
    sending = true;
    // Keep the current recipient and case authorization locked through the bounded
    // SMTP attempt. Addresses and case content are never stored in delivery logs.
    await send({
      to: contact.email,
      messageId: `<${delivery.id}@${new URL(smtp.origin).hostname}>`,
      url: url.href,
    });
    const settled = await db.query(
      `UPDATE notification_deliveries SET status='delivered',delivered_at=clock_timestamp(),lease_owner=NULL,lease_until=NULL,last_error_code=NULL,last_error_at=NULL,updated_at=clock_timestamp()
      WHERE id=$1 AND lease_owner=$2 AND lease_until>clock_timestamp()`,
      [claim.id, claim.lease_owner],
    );
    if (!settled.rowCount) throw Error("Uncertain delivery lease");
    await db.query("COMMIT");
    return true;
  } catch (error) {
    await db.query("ROLLBACK");
    const failure =
      error instanceof PermanentEmailError
        ? { permanent: true, code: error.message }
        : sending
          ? smtpFailure(error)
          : { permanent: false, code: "TEMPORARY_DELIVERY_FAILURE" };
    await db.query(
      `UPDATE notification_deliveries SET status=CASE WHEN $3 OR attempts >= $4 THEN 'dead_letter' ELSE 'retry_wait' END,
      next_attempt_at=clock_timestamp()+$5*interval '1 millisecond',lease_owner=NULL,lease_until=NULL,
      dispatch_started_at=CASE WHEN $6='SMTP_DELIVERY_UNCERTAIN' THEN dispatch_started_at ELSE NULL END,last_error_code=$6,last_error_at=clock_timestamp(),updated_at=clock_timestamp()
      WHERE id=$1 AND status='processing' AND lease_owner=$2`,
      [
        claim.id,
        claim.lease_owner,
        failure.permanent,
        config.maxAttempts,
        notificationRetryDelay(claim.attempts, config),
        failure.code,
      ],
    );
    return false;
  } finally {
    db.release();
  }
}
export async function runEmailBatch(
  pool: pg.Pool,
  config: NotificationConfig,
  smtp: SmtpConfig,
  send: SmtpSender,
) {
  const claims = await claimEmailNotifications(pool, config, smtp);
  await Promise.all(
    claims.map((c) => dispatchEmailNotification(pool, c, config, smtp, send)),
  );
  return claims.length;
}
