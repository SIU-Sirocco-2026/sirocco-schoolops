// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import { migrate, pool } from "../src/db.js";
import { casesRouter } from "../src/cases.js";
import { notificationInboxRouter } from "../src/notification-http.js";
import {
  notificationConfig,
  runNotificationBatch,
} from "../src/notifications.js";

const url = process.env.NOTIFICATION_TEST_DATABASE_URL;
test(
  "G01 HTTP assignment to inbox on the complete migrated SchoolOps schema",
  { skip: !url },
  async (t) => {
    assert.equal(process.env.DATABASE_URL, url);
    assert.equal(new URL(url!).hostname, "127.0.0.1");
    assert.match(
      new URL(url!).pathname,
      /^\/schoolops_business_tests_notifications(?:_[a-z0-9]+)?$/,
    );
    const ids = {
      reporter: "11111111-1111-4111-8111-111111111111",
      coordinator: "22222222-2222-4222-8222-222222222222",
      tech: "33333333-3333-4333-8333-333333333333",
      approver: "44444444-4444-4444-8444-444444444444",
    };
    await migrate();
    await migrate();
    let actor = ids.coordinator;
    const engine = new Map<string, any>();
    const workflow = {
      processesByBusinessKey: async (id: string) => [
        { id, processDefinitionId: "synthetic-notification-definition" },
      ],
      tasks: async (id: string) => [engine.get(id)].filter(Boolean),
      complete: async (taskId: string, variables: any) => {
        const id = taskId.slice("assign-".length);
        engine.set(id, {
          id: "receive-" + id,
          taskDefinitionKey: "receive",
          assignee: variables.technician || null,
          dueDate: variables.dueAt,
          team: variables.team,
        });
      },
      request: async (path: string) => {
        const task = decodeURIComponent(path.split("/")[2] || "");
        return path.endsWith("/identitylinks")
          ? [
              {
                type: "candidate",
                group:
                  engine.get(task.replace(/^receive-/, ""))?.team ||
                  "facilities",
              },
            ]
          : [];
      },
    };
    const app = express().use(express.json());
    app.use(async (_req, res, next) => {
      const member = (
        await pool.query("SELECT * FROM memberships WHERE subject_id=$1", [
          actor,
        ])
      ).rows[0];
      res.locals.principal = {
        id: actor,
        roles: member.roles,
        username: member.username,
        name: member.display_name,
      };
      next();
    });
    app.use("/notifications", notificationInboxRouter(pool));
    app.use(
      casesRouter({
        pool,
        workflow: workflow as any,
        definitionId: () => "synthetic-notification-definition",
      }),
    );
    app.use((error: any, _req: any, res: any, _next: any) =>
      res.status(error.status || 500).json({ code: error.code || "ERROR" }),
    );
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    try {
      for (const team of [false, true])
        await t.test(
          team ? "team assignment" : "individual assignment",
          async () => {
            actor = ids.coordinator;
            const id = randomUUID();
            await pool.query(
              `INSERT INTO cases(id,title,room_id,description,reporter_id,coordinator_id,status,sync_status,
        definition_id,package_version,schema_version,workflow_version,schema_snapshot,idempotency_key,request_hash,process_id,task_id,task_key)
        VALUES($1,'Synthetic notification test','A101','Synthetic fixture only',$2,$3,'assignment','ready',
        'synthetic-notification-definition','g01@1.0.0','g01-schema@1.0.0','g01-workflow@1.0.0','{}',$4,'synthetic',$1::uuid::text,$5,'assign')`,
              [id, ids.reporter, ids.coordinator, randomUUID(), "assign-" + id],
            );
            engine.set(id, {
              id: "assign-" + id,
              taskDefinitionKey: "assign",
              assignee: ids.coordinator,
            });
            const input = {
              action: "assign",
              revision: 1,
              approverId: ids.approver,
              dueAt: new Date(Date.now() + 86400000).toISOString(),
              ...(team ? { teamId: "facilities" } : { technicianId: ids.tech }),
            };
            actor = ids.reporter;
            let response = await fetch(`${base}/cases/${id}/actions`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(input),
            });
            assert.equal(response.status, 403);
            assert.equal(
              (
                await pool.query(
                  "SELECT * FROM notification_deliveries WHERE aggregate_id=$1",
                  [id],
                )
              ).rowCount,
              0,
            );
            actor = ids.coordinator;
            response = await fetch(`${base}/cases/${id}/actions`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(input),
            });
            const body = await response.json();
            assert.equal(response.status, 200, JSON.stringify(body));
            assert.equal(body.item.status, "assigned");
            assert.equal(
              (
                await pool.query(
                  "SELECT * FROM notification_deliveries WHERE aggregate_id=$1 AND status='pending'",
                  [id],
                )
              ).rowCount,
              1,
            );
            assert.equal(
              (
                await pool.query(
                  "SELECT * FROM case_notifications WHERE case_id=$1",
                  [id],
                )
              ).rowCount,
              0,
            );
            await runNotificationBatch(pool, notificationConfig({}));
            actor = ids.tech;
            const inbox = await (await fetch(base + "/notifications")).json();
            assert.ok(inbox.items.some((item: any) => item.caseId === id));
            response = await fetch(`${base}/cases/${id}/actions`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(input),
            });
            assert.equal(response.status, 409);
            assert.equal(
              (
                await pool.query(
                  "SELECT * FROM notification_deliveries WHERE aggregate_id=$1",
                  [id],
                )
              ).rowCount,
              1,
            );
          },
        );
      await t.test(
        "new personnel UUIDs and an arbitrary team work with a supplied room and revoked member",
        async () => {
          const custom = {
            reporter: randomUUID(),
            coordinator: randomUUID(),
            tech: randomUUID(),
            second: randomUUID(),
            approver: randomUUID(),
          };
          const teamId = "seed-team-" + randomUUID().slice(0, 8);
          for (const [role, id] of Object.entries(custom))
            await pool.query(
              "INSERT INTO memberships(subject_id,username,display_name,roles) VALUES($1,$2,$3,$4)",
              [
                id,
                "synthetic-" + id,
                "Nhân sự kiểm thử " + role,
                [role === "tech" || role === "second" ? "technician" : role],
              ],
            );
          await pool.query(
            "INSERT INTO teams(id,name) VALUES($1,'Tổ kiểm thử dữ liệu mới')",
            [teamId],
          );
          await pool.query(
            "INSERT INTO team_members(team_id,subject_id) VALUES($1,$2),($1,$3)",
            [teamId, custom.tech, custom.second],
          );
          await pool.query(
            "INSERT INTO rooms(id,name,building) VALUES('LEW101','LEW101','Lewis Campus') ON CONFLICT DO NOTHING",
          );
          const id = randomUUID();
          await pool.query(
            `INSERT INTO cases(id,title,room_id,description,reporter_id,coordinator_id,status,sync_status,
          definition_id,package_version,schema_version,workflow_version,schema_snapshot,idempotency_key,request_hash,process_id,task_id,task_key)
          VALUES($1,'Synthetic custom personnel','LEW101','Synthetic test fixture only',$2,$3,'assignment','ready',
          'synthetic-notification-definition','g01@1.0.0','g01-schema@1.0.0','g01-workflow@1.0.0','{}',$4,'synthetic',$1::uuid::text,$5,'assign')`,
            [
              id,
              custom.reporter,
              custom.coordinator,
              randomUUID(),
              "assign-" + id,
            ],
          );
          engine.set(id, {
            id: "assign-" + id,
            taskDefinitionKey: "assign",
            assignee: custom.coordinator,
          });
          actor = custom.coordinator;
          const response = await fetch(`${base}/cases/${id}/actions`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "assign",
              revision: 1,
              teamId,
              approverId: custom.approver,
              dueAt: new Date(Date.now() + 86400000).toISOString(),
            }),
          });
          assert.equal(
            response.status,
            200,
            JSON.stringify(await response.json()),
          );
          assert.equal(
            (
              await pool.query(
                "SELECT * FROM notification_deliveries WHERE aggregate_id=$1",
                [id],
              )
            ).rowCount,
            2,
          );
          await pool.query(
            "UPDATE memberships SET enabled=false WHERE subject_id=$1",
            [custom.second],
          );
          await runNotificationBatch(pool, notificationConfig({}));
          const delivered = (
            await pool.query(
              "SELECT recipient_id,status FROM notification_deliveries WHERE aggregate_id=$1 ORDER BY status",
              [id],
            )
          ).rows;
          assert.ok(
            delivered.some(
              (row) =>
                row.recipient_id === custom.tech && row.status === "delivered",
            ),
          );
          assert.ok(
            delivered.some(
              (row) =>
                row.recipient_id === custom.second &&
                row.status === "dead_letter",
            ),
          );
          actor = custom.tech;
          const inbox = await (await fetch(base + "/notifications")).json();
          assert.ok(inbox.items.some((row: any) => row.caseId === id));
        },
      );
      await t.test(
        "catalog imports resolve declared room aliases without changing case IDs and reject ambiguity/stale previews",
        async () => {
          actor = "55555555-5555-4555-8555-555555555555";
          const suffix = randomUUID().slice(0, 8);
          const internalId = "legacy-" + suffix,
            displayCode = "REAL-" + suffix,
            batch = "alias-test-" + suffix;
          await pool.query(
            "INSERT INTO rooms(id,name,building) VALUES($1,'Synthetic legacy room','Lewis Campus')",
            [internalId],
          );
          await pool.query(
            "INSERT INTO reference_batches(id,description,provenance) VALUES($1,'Synthetic alias fixture','{}')",
            [batch],
          );
          await pool.query(
            "INSERT INTO campus_room_aliases(room_id,display_code,batch_id) VALUES($1,$2,$3)",
            [internalId, displayCode, batch],
          );
          const existingCase = (
            await pool.query(
              "SELECT id FROM cases WHERE room_id='A101' LIMIT 1",
            )
          ).rows[0].id;
          await pool.query("UPDATE cases SET room_id=$1 WHERE id=$2", [
            internalId,
            existingCase,
          ]);
          const before = (
            await pool.query(
              "SELECT row_to_json(c) AS value FROM cases c WHERE id=$1",
              [existingCase],
            )
          ).rows[0].value;
          const input = {
            rows: [
              {
                building: "Lewis Campus",
                roomId: displayCode,
                roomName: "Tên phòng theo danh sách mới",
                assetId: null,
                assetName: null,
              },
            ],
          };
          async function post(body: unknown, expected = 200) {
            const response = await fetch(base + "/catalog/import", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            });
            const data = await response.json();
            assert.equal(response.status, expected, JSON.stringify(data));
            return data;
          }
          const preview = await post(input);
          assert.deepEqual(preview.roomMappings, [
            { importId: displayCode, roomId: internalId },
          ]);
          await post({ ...input, previewToken: preview.previewToken });
          assert.equal(
            (await pool.query("SELECT * FROM rooms WHERE id=$1", [displayCode]))
              .rowCount,
            0,
          );
          assert.deepEqual(
            (
              await pool.query(
                "SELECT row_to_json(c) AS value FROM cases c WHERE id=$1",
                [existingCase],
              )
            ).rows[0].value,
            before,
          );
          await post({ ...input, previewToken: preview.previewToken }, 409);
          await pool.query(
            "INSERT INTO rooms(id,name) VALUES($1,'Synthetic ambiguous ID')",
            [displayCode],
          );
          assert.equal((await post(input, 409)).code, "ROOM_ALIAS_CONFLICT");
          assert.equal(
            (
              await pool.query("SELECT name FROM rooms WHERE id=$1", [
                internalId,
              ])
            ).rows[0].name,
            input.rows[0].roomName,
          );
        },
      );
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end();
    }
  },
);
