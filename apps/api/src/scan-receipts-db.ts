// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import type pg from "pg";
export async function scanReceiptsMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=20"))
      .rowCount
  )
    return;
  await db.query(`ALTER TABLE evidence ADD COLUMN scan_receipt jsonb, ADD COLUMN receipt_required boolean NOT NULL DEFAULT false;
    ALTER TABLE evidence ADD CONSTRAINT evidence_scan_receipt_object CHECK(scan_receipt IS NULL OR jsonb_typeof(scan_receipt)='object');
    ALTER TABLE evidence ADD CONSTRAINT evidence_clean_receipt CHECK(NOT receipt_required OR scan_status<>'clean' OR COALESCE(scan_receipt->>'checksum'=checksum AND scan_receipt->>'objectVersion'=checksum AND scan_receipt->>'objectKey'=object_key AND (scan_receipt->>'size')::integer=size,false));
    ALTER TABLE environment_observations ADD COLUMN raw_archive_receipt jsonb;
    ALTER TABLE environment_observations ADD CONSTRAINT archive_scan_receipt_object CHECK(raw_archive_receipt IS NULL OR jsonb_typeof(raw_archive_receipt)='object');
    INSERT INTO schema_migrations(version) VALUES(20);`);
}
