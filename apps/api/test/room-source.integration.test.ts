// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import express from "express";
import pg from "pg";
import { pool, migrate } from "../src/db.js";
import { syncSiuRooms } from "../src/room-source.js";
import { sourceRooms } from "../src/siu-rooms.generated.js";
import { casesRouter } from "../src/cases.js";
import { campusRouter } from "../src/campus.js";
import { installPack, activatePack, readPack } from "../src/packs.js";

const url = process.env.ROOM_TEST_DATABASE_URL;
test(
  "room.txt: PostgreSQL import, archived rooms, history and concurrent HTTP reporters",
  { skip: !url },
  async (t) => {
    assert.equal(process.env.DATABASE_URL, url);
    assert.equal(new URL(url!).hostname, "127.0.0.1");
    assert.match(new URL(url!).pathname, /^\/schoolops_business_tests_rooms$/);
    const schema = "room_test_" + randomUUID().replaceAll("-", "");
    const adminPool = new pg.Pool({ connectionString: url });
    await adminPool.query(`CREATE SCHEMA ${schema}`);
    pool.options.options = `-c search_path=${schema}`;
    t.after(async () => {
      await pool.end();
      await adminPool.query(`DROP SCHEMA ${schema} CASCADE`);
      await adminPool.end();
    });
    await migrate();
    await pool.query(
      `UPDATE institution_profile SET branding='{"code":"siu"}'`,
    );
    // Existing room history may refer to an internal ID different from display code.
    await pool.query(
      "INSERT INTO reference_batches(id,description,provenance) VALUES('room-test','test','{}')",
    );
    await pool.query(
      "INSERT INTO campus_room_aliases(room_id,display_code,batch_id) VALUES('A101','LEW101','room-test')",
    );
    const historyBefore = (await pool.query("SELECT * FROM assets ORDER BY id"))
      .rows;
    await syncSiuRooms(pool);
    await pool.query("INSERT INTO rooms(id,name,building) VALUES('LEW999','Historical room','Lewis Campus')");
    await pool.query(`INSERT INTO room_details(room_id,building_id,code,provenance) SELECT 'LEW999',id,'LEW999','{"source":"room.txt"}'::jsonb FROM campus_buildings ORDER BY id LIMIT 1`);
    await pool.query("DELETE FROM room_source_versions WHERE source='room.txt'");
    await Promise.all(Array.from({ length: 8 }, () => syncSiuRooms(pool)));
    assert.equal((await pool.query("SELECT provenance->>'source' AS source FROM room_details WHERE room_id='LEW999'")).rows[0].source, "room.txt:archived");
    assert.equal((await pool.query("SELECT name FROM rooms WHERE id='LEW999'")).rows[0].name, "Historical room");
    const actual = (
      await pool.query(
        "SELECT r.*,d.floor_label,d.floor,d.code,d.capacity,d.accessible FROM rooms r JOIN room_details d ON d.room_id=r.id WHERE d.provenance->>'source'='room.txt'",
      )
    ).rows;
    assert.equal(actual.length, sourceRooms.length);
    assert.equal(actual.find((r) => r.code === "MCC101").name, "Moot Courtroom");
  assert.equal(actual.find((r) => r.code === "MCC101").capacity, null);
  assert.equal(actual.find((r) => r.code === "MCC101").accessible, null);
    assert.equal(actual.find((r) => r.code === "LEW101").id, "A101");
    assert.equal(actual.find((r) => r.code === "FLE101").floor, 1);
    assert.equal(actual.find((r) => r.code === "ELIM01").floor_label, "M");
    assert.equal(actual.find((r) => r.code === "DOA501").floor_label, "thượng");
    assert.deepEqual(
      (await pool.query("SELECT * FROM assets ORDER BY id")).rows,
      historyBefore,
    );
    await migrate();

    const processes = new Map<
      string,
      {
        id: string;
        definition: string;
        assignee: string | null;
        taskKey: string;
        reporter: string;
        coordinator: string | null;
      }
    >();
    // Engine contract double; PostgreSQL, transactions, HTTP and ACL are real.
    const workflow: any = {
      deployXml: async () => "room-test-definition",
      request: async () => ({}),
      processesByBusinessKey: async (key: string) => {
        const p = processes.get(key);
        return p ? [{ id: p.id, processDefinitionId: p.definition }] : [];
      },
      startWithVariables: async (definition: string, key: string, v: any) => {
        const p = {
          id: randomUUID(),
          definition,
          assignee: v.coordinator || null,
          taskKey: "verify",
          reporter: v.reporter,
          coordinator: v.coordinator || null,
        };
        processes.set(key, p);
        return { id: p.id };
      },
      tasks: async (id: string) => {
        const p = [...processes.values()].find((p) => p.id === id)!;
        return [
          {
            id: "task-" + id + "-" + p.taskKey,
            taskDefinitionKey: p.taskKey,
            assignee: p.assignee,
          },
        ];
      },
      changeTaskAssignment: async (v: any) => {
        const p = [...processes.values()].find((p) => p.id === v.processId)!;
        p.assignee = v.assignee;
        p.coordinator = v.assignee;
      },
      complete: async (task: string) => {
        const p = [...processes.values()].find(
          (p) => task === "task-" + p.id + "-" + p.taskKey,
        )!;
        p.taskKey = p.taskKey === "verify" ? "supplement" : "verify";
        p.assignee = p.taskKey === "supplement" ? p.reporter : p.coordinator;
      },
    };
    const pack = await readPack(
      fileURLToPath(new URL("../../../packs/g01/v4", import.meta.url)),
    );
    await installPack(pool, workflow, pack, null);
    await activatePack(pool, workflow, "g01", pack.manifest.version, null);
    await pool.query(
      "INSERT INTO team_members(team_id,subject_id) VALUES('facilities','22222222-2222-4222-8222-222222222222') ON CONFLICT DO NOTHING",
    );
    await pool.query(
      "INSERT INTO facility_routes(room_id,asset_id,team_id) SELECT NULL,NULL,'facilities' WHERE NOT EXISTS(SELECT 1 FROM facility_routes WHERE room_id IS NULL)",
    );
    const users = Array.from({ length: 40 }, () => randomUUID());
    for (const id of users)
      await pool.query(
        "INSERT INTO memberships(subject_id,username,display_name,roles) VALUES($1::uuid,$1::text,$1::text,ARRAY['reporter'])",
        [id],
      );
    const admin = "55555555-5555-4555-8555-555555555555";
    const app = express().use(express.json());
    app.use(async (req, res, next) => {
      const id = req.header("X-Test-Member");
      const user = (
        await pool.query(
          "SELECT * FROM memberships WHERE subject_id=$1 AND enabled",
          [id],
        )
      ).rows[0];
      if (!user) return res.sendStatus(403);
      res.locals.principal = {
        id: user.subject_id,
        username: user.username,
        roles: user.roles,
      };
      next();
    });
    app.use(
      "/g01",
      casesRouter({ pool, workflow, definitionId: () => undefined }),
    );
    app.use("/campus", campusRouter(pool));
    app.use((error: any, _req: any, res: any, _next: any) =>
      res
        .status(error.status || 500)
        .json({ error: { code: error.code, message: error.message } }),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(async () => {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    });
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    async function call(
      id: string,
      path: string,
      body?: unknown,
      key = randomUUID(),
    ) {
      const res = await fetch(base + path, {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          "X-Test-Member": id,
          "Idempotency-Key": key,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: await res.json() };
    }
    const catalog = await call(users[0]!, "/campus/catalog");
    assert.equal(catalog.status, 200);
    assert.equal(
      catalog.body.rooms.find((r: any) => r.code === "ELIM01").floorLabel,
      "M",
    );
    const report = {
      title: "Room equipment failure",
      roomId: "MCC101",
      description: "Equipment stopped working in this room",
      equipmentType: "AC",
      assetId: null,
    };
    const durations: number[] = [];
    const started = performance.now();
    const created = await Promise.all(
      users.map(async (id, i) => {
        const start = performance.now();
        const result = await call(id, "/g01/cases", {
          ...report,
          equipmentType: ["AC", "PROJECTOR", "PC_AUDIO"][i % 3],
        });
        durations.push(performance.now() - start);
        assert.equal(result.status, 201, JSON.stringify(result.body));
        return result.body.item;
      }),
    );
    const elapsed = performance.now() - started;
    assert.equal(new Set(created.map((c) => c.id)).size, 40);
    assert.equal(new Set(created.map((c) => c.code)).size, 40);
    assert.equal(processes.size, 40);
    assert.equal(created[2].equipmentType, "PC_AUDIO");
    assert.equal(
      (await call(users[1]!, "/g01/cases/" + created[0].id)).status,
      404,
    );
    const key = randomUUID();
    const duplicates = await Promise.all(
      Array.from({ length: 12 }, () =>
        call(users[0]!, "/g01/cases", report, key),
      ),
    );
    assert.ok(
      duplicates.every((r) => [200, 201, 202].includes(r.status)),
      JSON.stringify(duplicates),
    );
    assert.equal(new Set(duplicates.map((r) => r.body.item.id)).size, 1);
    assert.equal(
      (
        await call(
          users[0]!,
          "/g01/cases",
          { ...report, equipmentType: "PROJECTOR" },
          key,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await call(users[0]!, "/g01/cases", {
          ...report,
          equipmentType: "NETWORK",
        })
      ).status,
      400,
    );
    assert.equal(
      (await call(users[0]!, "/g01/cases", { ...report, assetId: "A101-AC" }))
        .status,
      400,
    );
    // Actual HTTP actions and durable projection retain the new field through
    // intake, return for information, location change, resubmission and a race.
    const coordinator = "22222222-2222-4222-8222-222222222222";
    const path = "/g01/cases/" + created[0].id + "/actions";
    const claimed = await call(coordinator, path, {
      action: "claim_intake",
      revision: created[0].revision,
    });
    assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
    const returned = await call(coordinator, path, {
      action: "return_info",
      revision: claimed.body.item.revision,
      reason: "Please clarify the room",
    });
    assert.equal(returned.status, 200, JSON.stringify(returned.body));
    const resubmissions = await Promise.all(
      Array.from({ length: 2 }, () =>
        call(users[0]!, path, {
          ...report,
          roomId: "ELIM01",
          equipmentType: "PROJECTOR",
          action: "resubmit",
          revision: returned.body.item.revision,
        }),
      ),
    );
    assert.equal(
      resubmissions.filter((r) => r.status === 200).length,
      1,
      JSON.stringify(resubmissions),
    );
    assert.equal(resubmissions.filter((r) => r.status === 409).length, 1);
    const revised = (await call(users[0]!, "/g01/cases/" + created[0].id)).body
      .item;
    assert.equal(revised.roomId, "ELIM01");
    assert.equal(revised.equipmentType, "PROJECTOR");
    assert.equal(revised.status, "verification");

    const rows = [
      {
        building: "McCarthy Campus",
        roomId: "MCC101",
        roomName: "New room name",
        assetId: null,
        assetName: null,
      },
    ];
    const preview = await call(admin, "/g01/catalog/import", { rows });
    assert.equal(preview.status, 200);
    const commits = await Promise.all(
      Array.from({ length: 10 }, () =>
        call(admin, "/g01/catalog/import", {
          rows,
          previewToken: preview.body.previewToken,
        }),
      ),
    );
    assert.equal(commits.filter((r) => r.status === 200).length, 1);
    assert.equal(commits.filter((r) => r.status === 409).length, 9);
    const emptyRows = [{ ...rows[0], roomName: "" }];
    const blank = await call(admin, "/g01/catalog/import", { rows: emptyRows });
    assert.equal(
      (
        await call(admin, "/g01/catalog/import", {
          rows: emptyRows,
          previewToken: blank.body.previewToken,
        })
      ).status,
      200,
    );
    // Explicit official names are restored on source refresh.
    await pool.query(
      "DELETE FROM room_source_versions WHERE source='room.txt'",
    );
    await syncSiuRooms(pool);
    assert.equal(
      (await pool.query("SELECT name FROM rooms WHERE id='MCC101'")).rows[0]
        .name,
      "Moot Courtroom",
    );
    assert.equal(
      (await pool.query("SELECT count(*)::int AS n FROM cases")).rows[0].n,
      41,
    );
    assert.deepEqual(
      (await pool.query("SELECT * FROM assets ORDER BY id")).rows,
      historyBefore,
    );
    assert.equal(sourceRooms.length, 67);
    durations.sort((a, b) => a - b);
    t.diagnostic(
      JSON.stringify({
        concurrentUsers: 40,
        requests: 40,
        elapsedMs: Math.round(elapsed),
        p50Ms: Math.round(durations[19]!),
        p95Ms: Math.round(durations[37]!),
        errors: 0,
        duplicateSubmissions: 12,
        concurrentCatalogCommits: 10,
        engine: "contract double; real PostgreSQL and HTTP",
      }),
    );
  },
);
