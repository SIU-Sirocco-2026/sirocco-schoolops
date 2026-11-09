// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import express from "express";
import pg from "pg";
import { packsRouter } from "../src/packs.js";

const databaseUrl = process.env.SIROCCO_TEST_DATABASE_URL;
test("pack history returns the latest numeric IDs across digit boundaries", { skip: !databaseUrl }, async () => {
  assert.equal(new URL(databaseUrl!).hostname, "127.0.0.1");
  assert.match(new URL(databaseUrl!).pathname, /^\/schoolops_business_tests(?:_[a-z0-9]+)?$/);
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  const app = express();
  app.use((_req, res, next) => { res.locals.principal = { roles: ["admin"] }; next(); });
  app.use("/packs", packsRouter(pool, {} as any));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    // A session-local copy exercises real PostgreSQL alias/order semantics without
    // modifying the integration database's pack history or identity sequence.
    await pool.query("CREATE TEMP TABLE pack_events (LIKE public.pack_events INCLUDING DEFAULTS)");
    await pool.query("INSERT INTO pack_events(id,pack_id,version,action,errors) VALUES(9,'g01','1.0.0','validated','[]'),(10,'g01','broken','validation_failed','[\"latest validation\"]'),(100,'g01','4.0.0','activated','[]')");
    const response = await fetch("http://127.0.0.1:" + (server.address() as AddressInfo).port + "/packs");
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.events.map((item: any) => item.id), ["100", "10", "9"]);
    assert.deepEqual(result.events[1].errors, ["latest validation"]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await pool.end();
  }
});
