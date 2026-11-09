// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import pg from "pg";
import { retireMonitoringMigration } from "../src/pack-retirement-db.js";
const url = process.env.SIROCCO_TEST_DATABASE_URL;
test(
  "retirement migration refuses unresolved commands, preserves cases, and stays retired after repeat",
  { skip: !url, timeout: 30000 },
  async () => {
    assert.equal(new URL(url!).hostname, "127.0.0.1");
    assert.equal(new URL(url!).pathname, "/schoolops_business_tests");
    const control = new pg.Pool({ connectionString: url });
    const database = "retirement_migration_" + randomBytes(6).toString("hex");
    await control.query("CREATE DATABASE " + database);
    await control.end();
    const target = new URL(url!);
    target.pathname = "/" + database;
    process.env.DATABASE_URL = target.href;
    const { migrate, pool } = await import("../src/db.js");
    try {
      await migrate();
      assert.equal(
        (await pool.query("SELECT count(*)::int n FROM environment_sources"))
          .rows[0].n,
        0,
      );
      assert.equal(
        (
          await pool.query(
            "SELECT count(*)::int n FROM memberships WHERE roles&&ARRAY['environment_officer','environment_ingestor']",
          )
        ).rows[0].n,
        0,
      );
      const db = await pool.connect();
      try {
        await db.query("BEGIN");
        await db.query("DELETE FROM schema_migrations WHERE version=25");
        await db.query("DROP TABLE retired_modules");
        await db.query(
          "DELETE FROM pack_events WHERE action='retired' AND pack_id='g02'",
        );
        const actor = randomUUID(),
          revision = randomUUID(),
          caseId = randomUUID(),
          command = randomUUID();
        await db.query(
          "INSERT INTO memberships(subject_id,username,display_name,roles) VALUES($1::uuid,$1::text,'Synthetic legacy officer',ARRAY['environment_officer','coordinator'])",
          [actor],
        );
        await db.query(
          "INSERT INTO pack_revisions(id,pack_id,version,checksum,bundle,definition_id) VALUES($1,'g02','1.0.0','synthetic','{}','legacy')",
          [revision],
        );
        await db.query(
          "INSERT INTO active_packs(pack_id,revision_id) VALUES('g02',$1)",
          [revision],
        );
        await db.query(
          "INSERT INTO environment_sources(id,name,station_id,room_id,officer_id) VALUES('legacy','Synthetic legacy source','legacy','A101',$1)",
          [actor],
        );
        await db.query(
          "INSERT INTO cases(id,code,title,room_id,description,reporter_id,coordinator_id,status,sync_status,definition_id,package_version,schema_version,workflow_version,schema_snapshot,idempotency_key,request_hash,evidence_policy,evidence_policy_version,pack_revision_id,pack_id,adapter) VALUES($1,'G02-LEGACY','Synthetic legacy case','A101','Legacy migration fixture',$2,$2,'verification','ready','legacy','g02@1.0.0','legacy@1.0.0','legacy@1.0.0','{}',$3,'synthetic','{}','legacy@1.0.0',$4,'g02','environment-v1')",
          [caseId, actor, randomUUID(), revision],
        );
        await db.query(
          "INSERT INTO workflow_commands(id,case_id,actor_id,action,from_status,target,variables,details,expected_revision,state) VALUES($1,$2,$3,'created','verification','{}','{}','{}',1,'pending')",
          [command, caseId, actor],
        );
        const before = (
          await db.query("SELECT to_jsonb(c) row FROM cases c WHERE id=$1", [
            caseId,
          ])
        ).rows[0].row;
        for (const state of ["pending", "blocked"]) {
          await db.query("UPDATE workflow_commands SET state=$2 WHERE id=$1", [
            command,
            state,
          ]);
          await assert.rejects(
            retireMonitoringMigration(db),
            /outstanding commands/,
          );
        }
        await db.query(
          "UPDATE workflow_commands SET state='cancelled' WHERE id=$1",
          [command],
        );
        await retireMonitoringMigration(db);
        await retireMonitoringMigration(db);
        assert.deepEqual(
          (
            await db.query("SELECT to_jsonb(c) row FROM cases c WHERE id=$1", [
              caseId,
            ])
          ).rows[0].row,
          before,
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int n FROM active_packs WHERE pack_id='g02'",
            )
          ).rows[0].n,
          0,
        );
        assert.equal(
          (
            await db.query(
              "SELECT enabled FROM environment_sources WHERE id='legacy'",
            )
          ).rows[0].enabled,
          false,
        );
        assert.deepEqual(
          (
            await db.query(
              "SELECT roles FROM memberships WHERE subject_id=$1",
              [actor],
            )
          ).rows[0].roles,
          ["coordinator"],
        );
        const snapshot = (
          await db.query(
            "SELECT snapshot FROM retired_modules WHERE pack_id='g02'",
          )
        ).rows[0].snapshot;
        assert.equal(snapshot.caseCount, 1);
        assert.deepEqual(snapshot.membershipRoles[0].roles, [
          "environment_officer",
          "coordinator",
        ]);
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::int n FROM pack_events WHERE action='retired' AND pack_id='g02'",
            )
          ).rows[0].n,
          1,
        );
        await db.query("COMMIT");
      } catch (e) {
        await db.query("ROLLBACK");
        throw e;
      } finally {
        db.release();
      }
    } finally {
      await pool.end();
    }
  },
);
