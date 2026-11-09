// SPDX-License-Identifier: Apache-2.0
import type pg from "pg";

// School-owned master data. Core owns neither these records nor their lifecycle.
export async function campusMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=17"))
      .rowCount
  )
    return;
  await db.query(`
    CREATE TABLE institution_profile (
      id boolean PRIMARY KEY CHECK(id), name text NOT NULL, short_name text NOT NULL,
      academic_year text NOT NULL, term text NOT NULL, timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',
      data_mode text NOT NULL CHECK(data_mode IN ('unconfigured','reference','live')),
      revision integer NOT NULL DEFAULT 1 CHECK(revision>0), updated_at timestamptz NOT NULL DEFAULT now()
    );
    INSERT INTO institution_profile VALUES(true,'Cơ sở giáo dục','SchoolOps','2026–2027','Học kỳ I','Asia/Ho_Chi_Minh','unconfigured',1,now());
    CREATE TABLE campus_sites(id text PRIMARY KEY, name text NOT NULL, address text NOT NULL);
    CREATE TABLE campus_units(id text PRIMARY KEY, name text NOT NULL, kind text NOT NULL CHECK(kind IN ('faculty','service','center')), parent_id text REFERENCES campus_units(id), CHECK(parent_id IS DISTINCT FROM id));
    CREATE TABLE campus_buildings(id text PRIMARY KEY, campus_id text NOT NULL REFERENCES campus_sites(id), name text NOT NULL, floors integer NOT NULL CHECK(floors BETWEEN 1 AND 50));
    CREATE INDEX campus_buildings_site ON campus_buildings(campus_id);
    CREATE TABLE room_details (
      room_id text PRIMARY KEY REFERENCES rooms(id), building_id text NOT NULL REFERENCES campus_buildings(id),
      unit_id text NOT NULL REFERENCES campus_units(id), floor integer NOT NULL CHECK(floor BETWEEN 0 AND 49),
      kind text NOT NULL CHECK(kind IN ('classroom','lab','office','library','workshop','shared')),
      capacity integer NOT NULL CHECK(capacity BETWEEN 0 AND 2000), accessible boolean NOT NULL DEFAULT false
    );
    CREATE INDEX room_details_building ON room_details(building_id,room_id);
    CREATE TABLE asset_categories(id text PRIMARY KEY, name text NOT NULL, service_interval_months integer NOT NULL CHECK(service_interval_months BETWEEN 1 AND 120));
    CREATE TABLE asset_details (
      asset_id text PRIMARY KEY REFERENCES assets(id), inventory_code text NOT NULL UNIQUE,
      category_id text NOT NULL REFERENCES asset_categories(id), unit_id text NOT NULL REFERENCES campus_units(id),
      manufacturer text NOT NULL, model text NOT NULL, serial_number text UNIQUE,
      acquired_on date NOT NULL, warranty_until date, commissioned_on date,
      state text NOT NULL CHECK(state IN ('operational','limited','maintenance','retired')),
      criticality text NOT NULL CHECK(criticality IN ('normal','high','critical')),
      last_service_on date, next_service_on date,
      purchase_cost bigint NOT NULL CHECK(purchase_cost>=0), revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK(warranty_until IS NULL OR warranty_until>=acquired_on),
      CHECK(commissioned_on IS NULL OR commissioned_on>=acquired_on),
      CHECK(last_service_on IS NULL OR last_service_on>=acquired_on),
      CHECK(next_service_on IS NULL OR last_service_on IS NULL OR next_service_on>last_service_on)
    );
    CREATE INDEX asset_details_category ON asset_details(category_id,state);
    CREATE INDEX asset_details_maintenance ON asset_details(next_service_on) WHERE state<>'retired';
    CREATE TABLE campus_staff(subject_id uuid PRIMARY KEY REFERENCES memberships(subject_id), staff_code text NOT NULL UNIQUE, unit_id text NOT NULL REFERENCES campus_units(id), job_title text NOT NULL);
    CREATE TABLE campus_events (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid NOT NULL REFERENCES memberships(subject_id),
      entity_type text NOT NULL, entity_id text NOT NULL, previous_value jsonb NOT NULL, next_value jsonb NOT NULL,
      reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE reference_batches(id text PRIMARY KEY, description text NOT NULL, provenance jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
    ALTER TABLE cases ADD COLUMN reference_batch_id text REFERENCES reference_batches(id);
    ALTER TABLE cases ADD COLUMN archived_at timestamptz;
    ALTER TABLE cases ADD COLUMN archive_reason text;
    ALTER TABLE cases ADD CONSTRAINT cases_archive_reason CHECK((archived_at IS NULL AND archive_reason IS NULL) OR (archived_at IS NOT NULL AND length(archive_reason)>=5));
    CREATE INDEX cases_active_pack ON cases(pack_id,created_at DESC) WHERE archived_at IS NULL;
    INSERT INTO schema_migrations(version) VALUES(17);
  `);
}
