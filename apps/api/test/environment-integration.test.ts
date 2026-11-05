// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import express from "express";
import { pool, migrate } from "../src/db.js";
import { environmentMigration } from "../src/environment-db.js";
import { environmentRouter } from "../src/environment.js";
import {
  routeEnvironmentEpisode,
  sourceFreshness,
} from "../src/environment-routing.js";
import { readPack, installPack } from "../src/packs.js";
import type { Flowable } from "../src/workflow.js";

const dbUrl = process.env.SIROCCO_TEST_DATABASE_URL;

test("freshness expires without another packet; unknown/invalid input never means normal air", () => {
  assert.equal(sourceFreshness(null, 60, 100000), "unknown");
  assert.equal(sourceFreshness(new Date(1000), 60, 60999), "fresh");
  assert.equal(sourceFreshness(new Date(1000), 60, 61000), "stale");
  assert.equal(sourceFreshness("invalid", 60), "unknown");
  assert.equal(sourceFreshness(new Date(100001), 60, 100000), "unknown");
});

test(
  "G02 PostgreSQL integration: disabled officer, durable input, concurrent routing, revision pinning and routing ACL",
  { skip: !dbUrl },
  async (t) => {
    assert.equal(
      process.env.DATABASE_URL,
      dbUrl,
      "Integration connection must be explicitly selected",
    );
    const target = new URL(dbUrl!);
    assert.equal(target.hostname, "127.0.0.1");
    assert.equal(
      target.pathname,
      "/schoolops_business_tests",
      "Never run on a demo/production database",
    );
    t.after(() => pool.end());
    await migrate();
    await migrate(); // Also checks migration replay over populated metadata.
    await t.test(
      "migration backfills a legacy episode reporter and preserves the linked case",
      async () => {
        const db = await pool.connect();
        const schema = "upgrade_" + randomUUID().replaceAll("-", "");
        try {
          await db.query("BEGIN");
          await db.query('CREATE SCHEMA "' + schema + '"');
          await db.query('SET LOCAL search_path TO "' + schema + '"');
          await db.query(`CREATE TABLE schema_migrations(version int PRIMARY KEY);
        INSERT INTO schema_migrations VALUES(6),(10);
        CREATE TABLE memberships(subject_id uuid PRIMARY KEY);
        CREATE TABLE cases(id uuid PRIMARY KEY,reporter_id uuid NOT NULL REFERENCES memberships(subject_id));
        CREATE TABLE environment_sources(id text PRIMARY KEY);
        CREATE TABLE environment_episodes(id uuid PRIMARY KEY,source_id text NOT NULL REFERENCES environment_sources(id),case_id uuid NOT NULL UNIQUE REFERENCES cases(id));
        CREATE TABLE environment_observations(source_id text,quality text,received_at timestamptz);`);
          const reporter = randomUUID(),
            caseId = randomUUID(),
            episode = randomUUID();
          await db.query("INSERT INTO memberships VALUES($1)", [reporter]);
          await db.query("INSERT INTO cases VALUES($1,$2)", [caseId, reporter]);
          await db.query("INSERT INTO environment_sources VALUES('legacy')");
          await db.query(
            "INSERT INTO environment_episodes VALUES($1,'legacy',$2)",
            [episode, caseId],
          );
          await environmentMigration(db);
          const migrated = (
            await db.query("SELECT * FROM environment_episodes WHERE id=$1", [
              episode,
            ])
          ).rows[0];
          assert.equal(migrated.reporter_id, reporter);
          assert.equal(migrated.case_id, caseId);
          assert.equal(migrated.routing_status, "ready");
          await environmentMigration(db);
          assert.equal(
            Number(
              (
                await db.query(
                  "SELECT count(*) FROM schema_migrations WHERE version=11",
                )
              ).rows[0].count,
            ),
            1,
          );
        } finally {
          await db.query("ROLLBACK");
          db.release();
        }
      },
    );
    const bundle = await readPack(
      fileURLToPath(new URL("../../../packs/g02/v1", import.meta.url)),
    );
    const pack = await installPack(
      pool,
      {} as Flowable,
      bundle,
      null,
      "g02-integration-definition",
    );
    await pool.query(
      "INSERT INTO active_packs(pack_id,revision_id) VALUES('g02',$1) ON CONFLICT(pack_id) DO UPDATE SET revision_id=$1",
      [pack.id],
    );
    const officer = randomUUID(),
      replacement = randomUUID(),
      sourceId = "integration-" + randomUUID();
    const ingestor = "77777777-7777-4777-8777-777777777777",
      admin = "55555555-5555-4555-8555-555555555555";
    for (const id of [officer, replacement])
      await pool.query(
        "INSERT INTO memberships(subject_id,username,display_name,roles) VALUES($1,$2,'Integration officer',ARRAY['environment_officer'])",
        [id, "integration-" + id],
      );
    await pool.query(
      "UPDATE memberships SET enabled=false WHERE subject_id=$1",
      [officer],
    );
    await pool.query(
      "INSERT INTO environment_sources(id,name,station_id,room_id,officer_id) VALUES($1,'Integration replay','TEST-STATION','A101',$2)",
      [sourceId, officer],
    );
    // This router fixture injects a trusted principal. JWT verification is covered by auth/HTTP tests.
    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      const role = req.header("X-Test-Role") || "environment_ingestor";
      res.locals.principal = {
        id:
          role === "admin"
            ? admin
            : role === "environment_officer"
              ? replacement
              : ingestor,
        roles: [role],
      };
      next();
    });
    app.use("/api/g02", environmentRouter(pool, {} as Flowable));
    app.use((error: any, _req: any, res: any, _next: any) =>
      res.status(error.status || 400).json({
        error: { code: error.code || "VALIDATION", message: error.message },
      }),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base =
      "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/g02";
    const call = (
      path: string,
      body?: unknown,
      role = "environment_ingestor",
    ) =>
      fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", "X-Test-Role": role },
        body: body ? JSON.stringify(body) : undefined,
      });
    let episodeId: string;
    const makeReading = (i: number, value = 100) => ({
      eventId: "event-" + i,
      stationId: "TEST-STATION",
      observedAt: new Date(Date.now() - 120000 + i * 1000).toISOString(),
      quantity: "pm25",
      value,
      unit: "ug/m3",
      label: "replayed",
    });
    try {
      await t.test(
        "threshold input commits while officer is disabled, and retries do not duplicate observations",
        async () => {
          let response: any;
          for (let i = 0; i < bundle.manifest.rule!.openConsecutive; i++) {
            const payload = makeReading(i);
            const result = await call(
              "/sources/" + sourceId + "/observations",
              payload,
            );
            assert.ok(
              [201, 202].includes(result.status),
              await result.clone().text(),
            );
            response = await result.json();
            const duplicate = await call(
              "/sources/" + sourceId + "/observations",
              payload,
            );
            assert.equal(duplicate.status, 200);
            assert.equal((await duplicate.json()).duplicate, true);
          }
          assert.equal(response.caseId, null);
          assert.equal(response.routingStatus, "pending");
          episodeId = response.episodeId;
          assert.ok(episodeId);
          const stored = (
            await pool.query("SELECT * FROM environment_episodes WHERE id=$1", [
              episodeId,
            ])
          ).rows[0];
          assert.equal(stored.routing_status, "pending");
          assert.equal(stored.reporter_id, ingestor);
          assert.equal(
            Number(
              (
                await pool.query(
                  "SELECT count(*) FROM environment_observations WHERE source_id=$1",
                  [sourceId],
                )
              ).rows[0].count,
            ),
            bundle.manifest.rule!.openConsecutive,
          );
          assert.equal(await routeEnvironmentEpisode(pool, episodeId), null);
        },
      );
      await t.test(
        "only technical admin may change routing, valid membership is required, and change is audited",
        async () => {
          const path = "/sources/" + sourceId + "/routing";
          assert.equal(
            (
              await call(
                path,
                { officerId: replacement, reason: "Officer replaced for test" },
                "environment_officer",
              )
            ).status,
            403,
          );
          assert.equal(
            (
              await call(
                path,
                { officerId: ingestor, reason: "Invalid recipient role" },
                "admin",
              )
            ).status,
            400,
          );
          assert.equal(
            (
              await call(
                path,
                { officerId: replacement, reason: "Officer replaced for test" },
                "admin",
              )
            ).status,
            200,
          );
          const audit = (
            await pool.query(
              "SELECT * FROM environment_routing_events WHERE source_id=$1",
              [sourceId],
            )
          ).rows;
          assert.equal(audit.length, 1);
          assert.equal(audit[0].actor_id, admin);
          assert.equal(audit[0].previous_officer_id, officer);
          assert.equal(
            (
              await call(
                "/sources/" + sourceId + "/observations",
                undefined,
                "admin",
              )
            ).status,
            403,
          );
          const queue = await call(
            "/episodes",
            undefined,
            "environment_officer",
          );
          assert.equal(queue.status, 200);
          assert.ok(
            (await queue.json()).items.some(
              (x: any) => x.id === episodeId && x.routingStatus === "pending",
            ),
          );
        },
      );
      await t.test(
        "routing transaction failure leaves committed observations and pending episode, without an orphan case",
        async () => {
          let inject = true;
          const faultyPool = {
            connect: async () => {
              const client = await pool.connect();
              return {
                release: () => client.release(),
                query: async (sql: any, values?: any[]) => {
                  if (
                    inject &&
                    typeof sql === "string" &&
                    sql.startsWith("UPDATE environment_episodes SET case_id=")
                  ) {
                    inject = false;
                    throw new Error("Injected failure after case creation");
                  }
                  return client.query(sql, values);
                },
              };
            },
          } as unknown as typeof pool;
          assert.equal(
            await routeEnvironmentEpisode(faultyPool, episodeId),
            null,
          );
          assert.equal(inject, false);
          const e = (
            await pool.query("SELECT * FROM environment_episodes WHERE id=$1", [
              episodeId,
            ])
          ).rows[0];
          assert.equal(e.routing_status, "pending");
          assert.equal(e.routing_error, "ROUTING_RETRY");
          assert.equal(e.case_id, null);
          assert.equal(
            Number(
              (
                await pool.query(
                  "SELECT count(*) FROM cases WHERE idempotency_key=$1",
                  [episodeId],
                )
              ).rows[0].count,
            ),
            0,
          );
          assert.equal(
            Number(
              (
                await pool.query(
                  "SELECT count(*) FROM environment_observations WHERE source_id=$1 AND raw IS NOT NULL",
                  [sourceId],
                )
              ).rows[0].count,
            ),
            bundle.manifest.rule!.openConsecutive,
          );
        },
      );
      await t.test(
        "concurrent workers create one case from pinned revision even without an active selection",
        async () => {
          await pool.query("DELETE FROM active_packs WHERE pack_id='g02'");
          const results = await Promise.all([
            routeEnvironmentEpisode(pool, episodeId),
            routeEnvironmentEpisode(pool, episodeId),
            routeEnvironmentEpisode(pool, episodeId),
          ]);
          assert.equal(results.filter(Boolean).length, 1);
          const e = (
            await pool.query("SELECT * FROM environment_episodes WHERE id=$1", [
              episodeId,
            ])
          ).rows[0];
          assert.equal(e.routing_status, "ready");
          assert.ok(e.case_id);
          const rows = (
            await pool.query(
              "SELECT * FROM cases WHERE idempotency_key=$1 AND pack_id='g02'",
              [episodeId],
            )
          ).rows;
          assert.equal(rows.length, 1);
          assert.equal(rows[0].pack_revision_id, pack.id);
          assert.equal(rows[0].coordinator_id, replacement);
          assert.equal(rows[0].reporter_id, ingestor);
          assert.equal(
            Number(
              (
                await pool.query(
                  "SELECT count(*) FROM workflow_commands WHERE case_id=$1",
                  [e.case_id],
                )
              ).rows[0].count,
            ),
            1,
          );
          assert.equal(await routeEnvironmentEpisode(pool, episodeId), null);
          await pool.query(
            "INSERT INTO active_packs(pack_id,revision_id) VALUES('g02',$1)",
            [pack.id],
          );
        },
      );
      await t.test(
        "invalid readings do not refresh source health; quiet replay becomes stale independently of sample timestamps",
        async () => {
          await pool.query(
            "UPDATE environment_sources SET last_valid_received_at=now()-interval '1 hour' WHERE id=$1",
            [sourceId],
          );
          const invalid = await call("/sources/" + sourceId + "/observations", {
            ...makeReading(50),
            value: -1,
          });
          assert.equal(invalid.status, 202);
          const response = await call(
            "/sources",
            undefined,
            "environment_officer",
          );
          assert.equal(response.status, 200);
          const source = (await response.json()).items.find(
            (x: any) => x.id === sourceId,
          );
          assert.equal(source.freshness, "stale");
          assert.equal(source.dataMode, "replayed");
        },
      );
      await migrate(); // Pending/routed episodes survive an upgrade rerun.
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
