// SPDX-License-Identifier: Apache-2.0
import type pg from "pg";
export async function operationsMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=28"))
      .rowCount
  )
    return addLifecycleEventTypes(db);
  await db.query(`
    ALTER TABLE notification_deliveries DROP CONSTRAINT notification_deliveries_channel_check;
    ALTER TABLE notification_deliveries ADD CONSTRAINT notification_deliveries_channel_check CHECK(channel IN ('in_app','email'));
    ALTER TABLE notification_deliveries ADD COLUMN dispatch_started_at timestamptz;
    ALTER TABLE notification_redrive_events ADD COLUMN accept_duplicate_risk boolean NOT NULL DEFAULT false;
    CREATE TABLE notification_email_contacts (
      subject_id uuid PRIMARY KEY REFERENCES memberships(subject_id), email text NOT NULL,
      opted_in boolean NOT NULL DEFAULT false, revision integer NOT NULL CHECK(revision>0),
      updated_by uuid NOT NULL REFERENCES memberships(subject_id), updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK(length(email)<=254 AND email !~ E'[\\r\\n]')
    );
    CREATE TABLE asset_maintenance_records (
      id uuid PRIMARY KEY, asset_id text NOT NULL REFERENCES assets(id),
      performed_on date NOT NULL, next_service_on date, summary text NOT NULL,
      cost bigint CHECK(cost>=0), actor_id uuid NOT NULL REFERENCES memberships(subject_id),
      request_id uuid NOT NULL, request_hash text NOT NULL, asset_revision integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(asset_id,request_id),
      CHECK(next_service_on IS NULL OR next_service_on>performed_on)
    );
    CREATE INDEX asset_maintenance_history ON asset_maintenance_records(asset_id,performed_on DESC,created_at DESC);
    INSERT INTO schema_migrations(version) VALUES(28);
  `);
  await addLifecycleEventTypes(db);
}

async function addLifecycleEventTypes(db: pg.PoolClient) {
  if ((await db.query("SELECT 1 FROM schema_migrations WHERE version=29")).rowCount)
    return;
  await db.query(\`
    ALTER TABLE notification_deliveries DROP CONSTRAINT notification_deliveries_event_type_check;
    ALTER TABLE notification_deliveries ADD CONSTRAINT notification_deliveries_event_type_check CHECK(
      event_type='g01.assignment.created' OR (
        channel='email' AND event_type IN ('g01.case.created','g01.supplement.requested','g01.case.closed')
      )
    );
    INSERT INTO schema_migrations(version) VALUES(29);
  \`);
}
