// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import type pg from "pg";

/** Runs inside the application's migration transaction, after a verified backup/export. */
export async function retireMonitoringMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=25"))
      .rowCount
  )
    return;
  const outstanding = await db.query(
    "SELECT 1 FROM workflow_commands w JOIN cases c ON c.id=w.case_id WHERE c.pack_id='g02' AND w.state IN ('pending','blocked') LIMIT 1",
  );
  if (outstanding.rowCount)
    throw Error(
      "G02 outstanding commands require scoped readback before retirement migration. Run the operator retirement inventory after a verified pair backup.",
    );
  await db.query(`
    CREATE TABLE retired_modules (pack_id text PRIMARY KEY,retired_at timestamptz NOT NULL DEFAULT now(),snapshot jsonb NOT NULL);
    INSERT INTO retired_modules(pack_id,snapshot) SELECT 'g02',jsonb_build_object(
      'activeRevision',(SELECT to_jsonb(a) FROM active_packs a WHERE pack_id='g02'),
      'sourceStates',coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'enabled',enabled)) FROM environment_sources),'[]'::jsonb),
      'membershipRoles',coalesce((SELECT jsonb_agg(jsonb_build_object('subjectId',subject_id,'roles',roles)) FROM memberships WHERE roles && ARRAY['environment_officer','environment_ingestor']),'[]'::jsonb),
      'caseCount',(SELECT count(*) FROM cases WHERE pack_id='g02')
    );
    UPDATE environment_sources SET enabled=false,updated_at=now() WHERE enabled;
    DELETE FROM active_packs WHERE pack_id='g02';
    UPDATE memberships SET roles=array_remove(array_remove(roles,'environment_officer'),'environment_ingestor') WHERE roles && ARRAY['environment_officer','environment_ingestor'];
    INSERT INTO pack_events(pack_id,action) VALUES('g02','retired');
    INSERT INTO schema_migrations(version) VALUES(25);
  `);
}
