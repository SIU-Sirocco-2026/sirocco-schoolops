// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import type pg from "pg";

export async function facilityResponseMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=14"))
      .rowCount
  )
    return;
  await db.query(`
    ALTER TABLE rooms ADD COLUMN building text;
    UPDATE rooms SET building=CASE WHEN id LIKE 'A%' THEN 'Tòa A' WHEN id LIKE 'B%' THEN 'Tòa B' END;
    CREATE TABLE facility_catalog_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      actor_id uuid NOT NULL REFERENCES memberships(subject_id),
      previous_catalog jsonb NOT NULL, catalog jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE facility_response_policy (
      id boolean PRIMARY KEY CHECK(id), config jsonb NOT NULL, revision integer NOT NULL DEFAULT 1
    );
    INSERT INTO facility_response_policy(id,config) VALUES(true,
      '{"opensAt":"08:00","closesAt":"17:00","workdays":[1,2,3,4,5],"minutes":{"normal":480,"high":120,"urgent":30}}');
    CREATE TABLE facility_response_policy_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      actor_id uuid NOT NULL REFERENCES memberships(subject_id),
      previous_config jsonb NOT NULL, config jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE cases ADD COLUMN priority text CHECK (priority IN ('normal','high','urgent'));
    ALTER TABLE cases ADD COLUMN response_policy jsonb;
    ALTER TABLE cases ADD COLUMN response_due_at timestamptz;
    ALTER TABLE cases ADD COLUMN first_response_at timestamptz;
    CREATE INDEX cases_response_due ON cases(response_due_at)
      WHERE pack_id='g01' AND first_response_at IS NULL AND status='verification';
    CREATE TABLE facility_response_reminders (
      case_id uuid NOT NULL REFERENCES cases(id), due_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(case_id,due_at)
    );
    INSERT INTO schema_migrations(version) VALUES(14);
  `);
}

export async function facilityTeamMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=16"))
      .rowCount
  )
    return;
  await db.query(`
    CREATE TABLE facility_team_events(
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      actor_id uuid NOT NULL REFERENCES memberships(subject_id),
      team_id text NOT NULL REFERENCES teams(id),previous_team jsonb,team jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO schema_migrations(version) VALUES(16);
  `);
}
