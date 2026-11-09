// SPDX-License-Identifier: Apache-2.0
import type pg from "pg";
export async function campusBrandingMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=18"))
      .rowCount
  )
    return;
  await db.query(`
    ALTER TABLE institution_profile ADD COLUMN branding jsonb NOT NULL DEFAULT '{}';
    ALTER TABLE campus_sites ADD COLUMN active boolean NOT NULL DEFAULT true;
    ALTER TABLE campus_buildings ADD COLUMN active boolean NOT NULL DEFAULT true;
    ALTER TABLE campus_buildings ADD COLUMN address text NOT NULL DEFAULT '';
    ALTER TABLE campus_buildings ADD COLUMN provenance jsonb NOT NULL DEFAULT '{}';
    ALTER TABLE room_details ADD COLUMN code text UNIQUE;
    ALTER TABLE room_details ADD COLUMN provenance jsonb NOT NULL DEFAULT '{}';
    CREATE TABLE campus_room_aliases (
      room_id text PRIMARY KEY REFERENCES rooms(id), display_code text NOT NULL UNIQUE,
      batch_id text NOT NULL REFERENCES reference_batches(id), created_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO schema_migrations(version) VALUES(18);
  `);
}
