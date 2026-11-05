// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import type pg from "pg";
import { phase3Migration } from "./phase3-db.js";
import { packsMigration } from "./packs.js";
import { environmentMigration } from "./environment-db.js";
import { facilityLifecycleMigration } from "./facility-lifecycle-db.js";
import {
  facilityResponseMigration,
  facilityTeamMigration,
} from "./facility-response-db.js";
import { facilityMigration } from "./facility-db.js";
import { safetyScopeMigration } from "./safety-scope.js";
import { safetyMigration } from "./safety.js";

export async function migrateSchoolOps(client: pg.PoolClient) {
  const g01 = await client.query(
    "SELECT 1 FROM schema_migrations WHERE version=2",
  );
  if (!g01.rowCount) {
    await client.query(`
        CREATE TABLE rooms (id text PRIMARY KEY, name text NOT NULL);
        CREATE TABLE assets (id text PRIMARY KEY, room_id text NOT NULL REFERENCES rooms(id), name text NOT NULL);
        INSERT INTO rooms VALUES ('A101','Phòng A101'),('A102','Phòng A102'),('B201','Phòng B201');
        INSERT INTO assets VALUES ('A101-PROJECTOR','A101','Máy chiếu A101'),('A101-AC','A101','Điều hòa A101'),('A102-LIGHT','A102','Đèn chiếu sáng A102'),('B201-PC','B201','Máy tính B201');
        CREATE TABLE teams (id text PRIMARY KEY, name text NOT NULL);
        CREATE TABLE team_members (team_id text NOT NULL REFERENCES teams(id), subject_id uuid NOT NULL REFERENCES memberships(subject_id), PRIMARY KEY(team_id,subject_id));
        INSERT INTO teams VALUES ('facilities','Tổ cơ sở vật chất');
        INSERT INTO team_members VALUES ('facilities','33333333-3333-4333-8333-333333333333');
        CREATE SEQUENCE g01_case_number;
        CREATE TABLE cases (
          id uuid PRIMARY KEY, code text NOT NULL UNIQUE DEFAULT ('G01-' || lpad(nextval('g01_case_number')::text,6,'0')),
          title text NOT NULL, room_id text NOT NULL REFERENCES rooms(id), asset_id text REFERENCES assets(id), description text NOT NULL,
          reporter_id uuid NOT NULL REFERENCES memberships(subject_id), coordinator_id uuid NOT NULL REFERENCES memberships(subject_id),
          technician_id uuid REFERENCES memberships(subject_id), team_id text REFERENCES teams(id), approver_id uuid REFERENCES memberships(subject_id), due_at timestamptz,
          status text NOT NULL CHECK (status IN ('verification','supplement','assignment','assigned','in_progress','acceptance','closed')),
          sync_status text NOT NULL CHECK (sync_status IN ('pending','ready','needs_reconciliation')),
          revision integer NOT NULL DEFAULT 1, process_id text, task_id text, task_key text,
          definition_id text NOT NULL, package_version text NOT NULL, schema_version text NOT NULL, workflow_version text NOT NULL,
          schema_snapshot jsonb NOT NULL, idempotency_key uuid NOT NULL, request_hash text NOT NULL,
          measures text, result text, decision_by uuid REFERENCES memberships(subject_id), closed_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE(reporter_id,idempotency_key)
        );
        CREATE TABLE case_events (
          id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, case_id uuid NOT NULL REFERENCES cases(id),
          actor_id uuid NOT NULL REFERENCES memberships(subject_id), action text NOT NULL,
          from_status text, to_status text NOT NULL, details jsonb NOT NULL DEFAULT '{}',
          revision integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX cases_reporter ON cases(reporter_id,created_at DESC);
        CREATE INDEX cases_coordinator ON cases(coordinator_id,created_at DESC);
        CREATE INDEX cases_technician ON cases(technician_id,created_at DESC);
        CREATE INDEX case_events_case ON case_events(case_id,id);
        INSERT INTO schema_migrations(version) VALUES (2);
      `);
  }
  await phase3Migration(client);
  await packsMigration(client);
  await environmentMigration(client);
  await safetyMigration(client);
  await facilityMigration(client);
  await facilityLifecycleMigration(client);
  await facilityResponseMigration(client);
  await safetyScopeMigration(client);
  await facilityTeamMigration(client);
}
