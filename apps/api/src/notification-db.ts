// SPDX-License-Identifier: Apache-2.0
import type pg from "pg";

/** Called by migrateSchoolOps inside the existing migration transaction. */
export async function notificationMigration(db: pg.PoolClient) {
  if (
    !(await db.query("SELECT 1 FROM schema_migrations WHERE version=26"))
      .rowCount
  )
    await db.query(`
    CREATE TABLE notification_deliveries (
      id uuid PRIMARY KEY, event_id bigint NOT NULL REFERENCES case_events(id),
      recipient_id uuid NOT NULL REFERENCES memberships(subject_id),
      channel text NOT NULL CHECK(channel='in_app'),
      event_type text NOT NULL CHECK(event_type='g01.assignment.created'),
      aggregate_type text NOT NULL CHECK(aggregate_type='g01_case'),
      aggregate_id uuid NOT NULL REFERENCES cases(id), schema_version integer NOT NULL DEFAULT 1,
      status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','processing','retry_wait','delivered','dead_letter')),
      attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0), next_attempt_at timestamptz NOT NULL DEFAULT now(),
      lease_owner text, lease_until timestamptz, last_error_code text, last_error_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz,
      UNIQUE(event_id,recipient_id,channel),
      CHECK ((status='processing')=(lease_owner IS NOT NULL AND lease_until IS NOT NULL)),
      CHECK ((status='delivered')=(delivered_at IS NOT NULL))
    );
    CREATE INDEX notification_delivery_due ON notification_deliveries(next_attempt_at,created_at,id) WHERE status IN ('pending','retry_wait');
    CREATE INDEX notification_delivery_expired ON notification_deliveries(lease_until) WHERE status='processing';
    CREATE INDEX notification_delivery_dead ON notification_deliveries(created_at,id) WHERE status='dead_letter';
    ALTER TABLE case_notifications ADD COLUMN delivery_id uuid UNIQUE REFERENCES notification_deliveries(id);
    ALTER TABLE case_notifications ADD COLUMN read_at timestamptz;
    CREATE INDEX case_notification_inbox ON case_notifications(recipient_id,id DESC);
    CREATE TABLE notification_operator_grants (
      subject_id uuid PRIMARY KEY REFERENCES memberships(subject_id),
      can_view boolean NOT NULL DEFAULT false, can_redrive boolean NOT NULL DEFAULT false
    );
    CREATE TABLE notification_redrive_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      delivery_id uuid NOT NULL REFERENCES notification_deliveries(id),
      actor_id uuid NOT NULL REFERENCES memberships(subject_id), request_id uuid NOT NULL,
      reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 500),
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(delivery_id,request_id)
    );
    INSERT INTO schema_migrations(version) VALUES(26);
  `);
  if (
    !(await db.query("SELECT 1 FROM schema_migrations WHERE version=29"))
      .rowCount
  )
    await db.query(`
      ALTER TABLE notification_deliveries
        DROP CONSTRAINT notification_deliveries_event_type_check;
      ALTER TABLE notification_deliveries
        ADD CONSTRAINT notification_deliveries_event_type_check CHECK(event_type IN (
          'g01.assignment.created',
          'g01.case.created',
          'g01.supplement.requested',
          'g01.case.closed'
        ));
      INSERT INTO schema_migrations(version) VALUES(29);
    `);
}
