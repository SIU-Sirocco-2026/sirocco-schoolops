// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import type pg from "pg";

export async function facilityLifecycleMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=13"))
      .rowCount
  )
    return;
  await db.query(`
    ALTER TABLE cases DROP CONSTRAINT cases_status_check;
    ALTER TABLE cases ADD CONSTRAINT cases_status_check
      CHECK (status IN ('verification','supplement','assignment','assigned','in_progress','budget_review','acceptance','closed'));
    ALTER TABLE cases ADD COLUMN outcome text CHECK (outcome IN ('resolved','rejected','duplicate','withdrawn','dismissed'));
    ALTER TABLE cases ADD COLUMN related_case_id uuid REFERENCES cases(id);
    ALTER TABLE cases ADD COLUMN facility_work jsonb NOT NULL DEFAULT '{}';
    UPDATE cases SET outcome = CASE WHEN pack_id='g02' AND EXISTS
      (SELECT 1 FROM case_events WHERE case_id=cases.id AND action='dismiss')
      THEN 'dismissed' ELSE 'resolved' END WHERE status='closed';
    ALTER TABLE cases ADD CONSTRAINT case_outcome_status CHECK ((status='closed') = (outcome IS NOT NULL));
    ALTER TABLE cases ADD CONSTRAINT case_related_valid CHECK (related_case_id IS DISTINCT FROM id);
    INSERT INTO schema_migrations(version) VALUES(13);
  `);
}
