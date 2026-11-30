// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import type pg from "pg";
import { accountAdminMigration } from "./account-admin.js";
import { operationsMigration, emailLifecycleMigration } from "./operations-db.js";
import { roomSourceMigration } from "./room-source.js";
import { notificationMigration } from "./notification-db.js";
import { retireMonitoringMigration } from "./pack-retirement-db.js";
import { scanReceiptsMigration } from "./scan-receipts-db.js";
import { campusBrandingMigration } from "./campus-branding-db.js";
import { campusMigration } from "./campus-db.js";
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
  await campusMigration(client);
  await campusBrandingMigration(client);
  await scanReceiptsMigration(client);
  if (
    !(await client.query("SELECT 1 FROM schema_migrations WHERE version=21"))
      .rowCount
  )
    await client.query(`
    ALTER TABLE workflow_commands DROP CONSTRAINT workflow_commands_state_check;
    ALTER TABLE workflow_commands ADD CONSTRAINT workflow_commands_state_check CHECK(state IN ('pending','done','blocked','cancelled'));
    INSERT INTO schema_migrations(version) VALUES(21);
  `);
  if (
    !(await client.query("SELECT 1 FROM schema_migrations WHERE version=22"))
      .rowCount
  )
    await client.query(`
    ALTER TABLE cases DROP CONSTRAINT case_coordinator_required;
    ALTER TABLE cases ADD CONSTRAINT case_coordinator_required CHECK(coordinator_id IS NOT NULL OR (pack_id='g01' AND adapter IN ('facility-v2','facility-v3') AND status IN ('verification','closed') AND intake_team_id IS NOT NULL));
    ALTER TABLE cases DROP CONSTRAINT cases_outcome_check;
    ALTER TABLE cases ADD CONSTRAINT cases_outcome_check CHECK(outcome IN ('resolved','rejected','duplicate','withdrawn','dismissed','unresolved'));
    INSERT INTO schema_migrations(version) VALUES(22);
  `);
  if (
    !(await client.query("SELECT 1 FROM schema_migrations WHERE version=23"))
      .rowCount
  )
    await client.query(`
    ALTER TABLE cases ADD COLUMN facility_sla jsonb;
    CREATE TABLE facility_sla_policy (revision integer PRIMARY KEY, config jsonb NOT NULL, actor_id uuid REFERENCES memberships(subject_id), created_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO facility_sla_policy(revision,config) VALUES(1,'{"shifts":[{"weekday":1,"opensAt":"08:00","closesAt":"12:00"},{"weekday":1,"opensAt":"13:00","closesAt":"17:00"},{"weekday":2,"opensAt":"08:00","closesAt":"12:00"},{"weekday":2,"opensAt":"13:00","closesAt":"17:00"},{"weekday":3,"opensAt":"08:00","closesAt":"12:00"},{"weekday":3,"opensAt":"13:00","closesAt":"17:00"},{"weekday":4,"opensAt":"08:00","closesAt":"12:00"},{"weekday":4,"opensAt":"13:00","closesAt":"17:00"},{"weekday":5,"opensAt":"08:00","closesAt":"12:00"},{"weekday":5,"opensAt":"13:00","closesAt":"17:00"}],"holidays":[],"pauseReasons":[],"responseMinutes":{"normal":480,"high":120,"urgent":30},"resolutionMinutes":{"normal":2400,"high":960,"urgent":240}}');
    CREATE TABLE facility_sla_reminders (case_id uuid NOT NULL REFERENCES cases(id),kind text NOT NULL CHECK(kind IN ('response','resolution','review')),due_at timestamptz NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(case_id,kind,due_at));
    INSERT INTO schema_migrations(version) VALUES(23);
  `);
  if (
    !(await client.query("SELECT 1 FROM schema_migrations WHERE version=24"))
      .rowCount
  )
    await client.query(`
    CREATE TABLE facility_usage_impacts (
      id uuid PRIMARY KEY,case_id uuid NOT NULL REFERENCES cases(id),room_id text NOT NULL REFERENCES rooms(id),asset_id text REFERENCES assets(id),
      scope text NOT NULL CHECK(scope IN ('room','asset')), state text NOT NULL CHECK(state IN ('restricted','suspended','restored')),
      revision integer NOT NULL DEFAULT 1,description text NOT NULL,reason text NOT NULL,temporary_measure text NOT NULL,
      owner_id uuid NOT NULL REFERENCES memberships(subject_id),review_at timestamptz NOT NULL,
      confirmed_start_at timestamptz,confirmed_end_at timestamptz,confirmed_by uuid NOT NULL REFERENCES memberships(subject_id),confirmed_at timestamptz NOT NULL DEFAULT now(),
      restored_by uuid REFERENCES memberships(subject_id),restored_at timestamptz,restoration_note text,
      CHECK((scope='asset')=(asset_id IS NOT NULL)),
      CHECK((state='restored')=(restored_at IS NOT NULL AND restored_by IS NOT NULL AND restoration_note IS NOT NULL)),
      CHECK(confirmed_end_at IS NULL OR state='restored'),
      CHECK(confirmed_start_at IS NULL OR confirmed_end_at IS NULL OR confirmed_end_at>=confirmed_start_at)
    );
    CREATE UNIQUE INDEX facility_impact_active ON facility_usage_impacts(case_id,scope) WHERE state<>'restored';
    CREATE INDEX facility_impact_room ON facility_usage_impacts(room_id,asset_id) WHERE state<>'restored';
    CREATE INDEX facility_impact_case ON facility_usage_impacts(case_id,confirmed_at DESC);
    INSERT INTO schema_migrations(version) VALUES(24);
  `);
  await retireMonitoringMigration(client);
  await notificationMigration(client);
  await roomSourceMigration(client);
  await operationsMigration(client);
  await accountAdminMigration(client);
  await emailLifecycleMigration(client);
}
