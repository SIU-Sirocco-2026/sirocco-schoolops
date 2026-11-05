// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import type pg from "pg";

export async function facilityMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=12"))
      .rowCount
  )
    return;
  await db.query(`
    ALTER TABLE cases ALTER COLUMN coordinator_id DROP NOT NULL;
    ALTER TABLE cases ADD COLUMN adapter text NOT NULL DEFAULT 'facility-v1';
    UPDATE cases SET adapter = CASE pack_id WHEN 'g02' THEN 'environment-v1' WHEN 'g03' THEN 'safety-v1' ELSE 'facility-v1' END;
    ALTER TABLE cases ADD COLUMN intake_team_id text REFERENCES teams(id);
    ALTER TABLE cases ADD CONSTRAINT case_coordinator_required
      CHECK (coordinator_id IS NOT NULL OR (pack_id='g01' AND adapter='facility-v2'
        AND status IN ('verification','closed') AND intake_team_id IS NOT NULL));
    CREATE TABLE facility_routes (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      room_id text REFERENCES rooms(id),
      asset_id text REFERENCES assets(id),
      team_id text NOT NULL REFERENCES teams(id),
      CHECK (asset_id IS NULL OR room_id IS NOT NULL)
    );
    CREATE UNIQUE INDEX facility_route_asset ON facility_routes(asset_id) WHERE asset_id IS NOT NULL;
    CREATE UNIQUE INDEX facility_route_room ON facility_routes(room_id) WHERE room_id IS NOT NULL AND asset_id IS NULL;
    CREATE UNIQUE INDEX facility_route_default ON facility_routes((1)) WHERE room_id IS NULL;
    INSERT INTO facility_routes(team_id) VALUES ('facilities');
    INSERT INTO team_members(team_id,subject_id)
      SELECT 'facilities',subject_id FROM memberships WHERE username='coordinator'
      ON CONFLICT DO NOTHING;
    CREATE TABLE facility_route_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      actor_id uuid NOT NULL REFERENCES memberships(subject_id),
      previous_routes jsonb NOT NULL, routes jsonb NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX cases_intake_queue ON cases(intake_team_id,created_at)
      WHERE coordinator_id IS NULL AND pack_id='g01';
    INSERT INTO schema_migrations(version) VALUES(12);
  `);
}
