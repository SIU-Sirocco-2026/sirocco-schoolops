// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { canReadCase, type CaseAccess } from "./g01-policy.js";
import type { Principal } from "./auth.js";

export type NotificationConfig = {
  enabled: boolean;
  channelEnabled: boolean;
  batchSize: number;
  leaseMs: number;
  pollMs: number;
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterMs: number;
};
export function notificationConfig(
  env: NodeJS.ProcessEnv = process.env,
): NotificationConfig {
  const number = (key: string, fallback: number, min: number, max: number) => {
    const value = env[key] === undefined ? fallback : Number(env[key]);
    if (!Number.isInteger(value) || value < min || value > max)
      throw Error(`Invalid ${key}`);
    return value;
  };
  const flag = (key: string) => {
    if (env[key] !== undefined && !["true", "false"].includes(env[key]!))
      throw Error(`Invalid ${key}`);
    return env[key] !== "false";
  };
  const config = {
    enabled: flag("NOTIFICATION_WORKER_ENABLED"),
    channelEnabled: flag("NOTIFICATION_IN_APP_ENABLED"),
    batchSize: number("NOTIFICATION_BATCH_SIZE", 10, 1, 100),
    leaseMs: number("NOTIFICATION_LEASE_MS", 30000, 1000, 300000),
    pollMs: number("NOTIFICATION_POLL_MS", 1000, 100, 60000),
    maxAttempts: number("NOTIFICATION_MAX_ATTEMPTS", 5, 1, 20),
    baseDelayMs: number("NOTIFICATION_BASE_DELAY_MS", 1000, 100, 60000),
    maxDelayMs: number("NOTIFICATION_MAX_DELAY_MS", 60000, 100, 3600000),
    jitterMs: number("NOTIFICATION_JITTER_MS", 500, 0, 10000),
  };
  if (config.baseDelayMs > config.maxDelayMs)
    throw Error("Notification base delay exceeds maximum");
  return config;
}
export function notificationRetryDelay(
  attempt: number,
  config: NotificationConfig,
  random = Math.random,
) {
  return Math.min(
    config.maxDelayMs,
    config.baseDelayMs * 2 ** Math.min(Math.max(0, attempt - 1), 30) +
      Math.floor(Math.max(0, Math.min(1, random())) * config.jitterMs),
  );
}

/** Same server policy as case reading; no client recipient list or notification payload. */
export async function enqueueAssignmentNotifications(
  db: pg.PoolClient,
  row: Record<string, any>,
  eventId: string,
) {
  if (row.pack_id !== "g01") return;
  const members = await db.query(
    `SELECT m.subject_id AS id,m.username,m.display_name AS name,m.roles,
      ARRAY(SELECT team_id FROM team_members WHERE subject_id=m.subject_id) AS teams
     FROM memberships m WHERE m.enabled AND 'technician'=ANY(m.roles)
     AND (m.subject_id=$1 OR ($1::uuid IS NULL AND EXISTS
       (SELECT 1 FROM team_members WHERE subject_id=m.subject_id AND team_id=$2)))`,
    [row.technician_id, row.team_id],
  );
  for (const member of members.rows) {
    if (!canReadCase(member, row as CaseAccess, member.teams)) continue;
    await db.query(
      `INSERT INTO notification_deliveries(id,event_id,recipient_id,channel,event_type,aggregate_type,aggregate_id)
       VALUES($1,$2,$3,'in_app','g01.assignment.created','g01_case',$4)
       ON CONFLICT(event_id,recipient_id,channel) DO NOTHING`,
      [randomUUID(), eventId, member.id, row.id],
    );
    await db.query(
      `INSERT INTO notification_deliveries(id,event_id,recipient_id,channel,event_type,aggregate_type,aggregate_id)
      SELECT $1,$2,$3,'email','g01.assignment.created','g01_case',$4
      FROM notification_email_contacts WHERE subject_id=$3 AND opted_in
      ON CONFLICT(event_id,recipient_id,channel) DO NOTHING`,
      [randomUUID(), eventId, member.id, row.id],
    );
  }
}

const reporterLifecycleEvents = {
  workflow_started: "g01.case.created",
  return_info: "g01.supplement.requested",
} as const;

/**
 * Enqueue only server-derived G01 lifecycle mail for the owning reporter.
 * Closing actions are selected by the resulting state so every supported pack
 * version uses the same event without trusting a client-provided recipient.
 */
export async function enqueueReporterLifecycleEmail(
  db: pg.PoolClient,
  row: Record<string, any>,
  eventId: string,
  action: string,
) {
  if (row.pack_id !== "g01" || !row.reporter_id) return;
  const eventType =
    reporterLifecycleEvents[action as keyof typeof reporterLifecycleEvents] ??
    (row.status === "closed" ? "g01.case.closed" : undefined);
  if (!eventType) return;
  await db.query(
    `INSERT INTO notification_deliveries(id,event_id,recipient_id,channel,event_type,aggregate_type,aggregate_id)
     SELECT $1,$2,m.subject_id,'email',$3,'g01_case',$4
     FROM memberships m JOIN notification_email_contacts c ON c.subject_id=m.subject_id
     WHERE m.subject_id=$5 AND m.enabled AND 'reporter'=ANY(m.roles) AND c.opted_in
     ON CONFLICT(event_id,recipient_id,channel) DO NOTHING`,
    [randomUUID(), eventId, eventType, row.id, row.reporter_id],
  );
}

export type NotificationClaim = {
  id: string;
  lease_owner: string;
  attempts: number;
};
export async function claimNotifications(
  pool: pg.Pool,
  config: NotificationConfig,
): Promise<NotificationClaim[]> {
  if (!config.enabled || !config.channelEnabled) return [];
  // One statement is the entire claim transaction. Dispatch starts after it commits.
  const result = await pool.query<NotificationClaim>(
    `WITH candidates AS (
       SELECT id FROM notification_deliveries WHERE channel='in_app' AND (
         (status IN ('pending','retry_wait') AND next_attempt_at<=clock_timestamp()) OR
         (status='processing' AND lease_until<=clock_timestamp()))
       ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT $1
     ) UPDATE notification_deliveries d SET
       status=CASE WHEN attempts >= $4 THEN 'dead_letter' ELSE 'processing' END,
       attempts=CASE WHEN attempts >= $4 THEN attempts ELSE attempts+1 END,
       lease_owner=CASE WHEN attempts >= $4 THEN NULL ELSE $2 END,
       lease_until=CASE WHEN attempts >= $4 THEN NULL ELSE clock_timestamp()+$3*interval '1 millisecond' END,
       last_error_code=CASE WHEN attempts >= $4 THEN 'ATTEMPTS_EXHAUSTED' ELSE last_error_code END,
       last_error_at=CASE WHEN attempts >= $4 THEN clock_timestamp() ELSE last_error_at END,
       updated_at=clock_timestamp()
     FROM candidates WHERE d.id=candidates.id RETURNING d.id,d.lease_owner,d.attempts`,
    [config.batchSize, randomUUID(), config.leaseMs, config.maxAttempts],
  );
  return result.rows.filter((row) => row.lease_owner !== null);
}

class PermanentNotificationError extends Error {}
export async function liveRecipient(db: pg.PoolClient, recipientId: string) {
  const member = (
    await db.query(
      "SELECT subject_id AS id,username,display_name AS name,roles,enabled FROM memberships WHERE subject_id=$1 FOR SHARE",
      [recipientId],
    )
  ).rows[0];
  const teams = (
    await db.query(
      "SELECT team_id FROM team_members WHERE subject_id=$1 ORDER BY team_id FOR SHARE",
      [recipientId],
    )
  ).rows.map((row) => row.team_id);
  return {
    member: member as (Principal & { enabled: boolean }) | undefined,
    teams,
  };
}

/** In-app persistence only: no network transport or external work in this transaction. */
export async function dispatchNotification(
  pool: pg.Pool,
  claim: NotificationClaim,
  config: NotificationConfig,
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const delivery = (
      await db.query(
        `SELECT * FROM notification_deliveries WHERE id=$1 AND status='processing'
       AND lease_owner=$2 AND lease_until>clock_timestamp() FOR UPDATE`,
        [claim.id, claim.lease_owner],
      )
    ).rows[0];
    if (!delivery) {
      await db.query("COMMIT");
      return false;
    }
    if (
      delivery.schema_version !== 1 ||
      delivery.event_type !== "g01.assignment.created"
    )
      throw new PermanentNotificationError("UNSUPPORTED_EVENT");
    const { member, teams } = await liveRecipient(db, delivery.recipient_id);
    const row = (
      await db.query(
        "SELECT * FROM cases WHERE id=$1 AND pack_id='g01' FOR SHARE",
        [delivery.aggregate_id],
      )
    ).rows[0];
    if (!member?.enabled || !row || !canReadCase(member, row, teams))
      throw new PermanentNotificationError("RECIPIENT_ACCESS_REVOKED");
    // Use the original delivery identity on recovery, even after uncertain completion.
    await db.query(
      `INSERT INTO case_notifications(case_id,event_id,recipient_id,delivery_id) VALUES($1,$2,$3,$4)
       ON CONFLICT(event_id,recipient_id) DO NOTHING`,
      [row.id, delivery.event_id, delivery.recipient_id, delivery.id],
    );
    const settled = await db.query(
      `UPDATE notification_deliveries SET status='delivered',delivered_at=clock_timestamp(),
       lease_owner=NULL,lease_until=NULL,last_error_code=NULL,last_error_at=NULL,updated_at=clock_timestamp()
       WHERE id=$1 AND lease_owner=$2 AND lease_until>clock_timestamp()`,
      [claim.id, claim.lease_owner],
    );
    if (!settled.rowCount) {
      await db.query("ROLLBACK");
      return false;
    }
    await db.query("COMMIT");
    return true;
  } catch (error) {
    await db.query("ROLLBACK");
    const permanent = error instanceof PermanentNotificationError;
    // Never persist raw exception messages, SQL, stack traces or case content.
    const code = permanent ? error.message : "TEMPORARY_DELIVERY_FAILURE";
    await db.query(
      `UPDATE notification_deliveries SET status=CASE WHEN $3 OR attempts >= $4 THEN 'dead_letter' ELSE 'retry_wait' END,
       next_attempt_at=clock_timestamp()+$5*interval '1 millisecond',lease_owner=NULL,lease_until=NULL,
       last_error_code=$6,last_error_at=clock_timestamp(),updated_at=clock_timestamp()
       WHERE id=$1 AND status='processing' AND lease_owner=$2 AND lease_until>clock_timestamp()`,
      [
        claim.id,
        claim.lease_owner,
        permanent,
        config.maxAttempts,
        notificationRetryDelay(claim.attempts, config),
        code,
      ],
    );
    return false;
  } finally {
    db.release();
  }
}

export async function runNotificationBatch(
  pool: pg.Pool,
  config: NotificationConfig,
) {
  const claims = await claimNotifications(pool, config);
  // A small batch dispatches concurrently so later rows do not wait out their lease.
  await Promise.all(
    claims.map((claim) => dispatchNotification(pool, claim, config)),
  );
  return claims.length;
}
