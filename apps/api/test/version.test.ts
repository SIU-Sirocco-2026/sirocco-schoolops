// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type pg from "pg";
import type { Flowable } from "../src/workflow.js";
import { createSchoolOpsApp } from "../src/schoolops.js";

test("public configuration reports the SchoolOps release rather than its Core dependency", async () => {
  const app = createSchoolOpsApp({
    pool: {
      query: () => {
        throw new Error("Public config must not query the database");
      },
    } as unknown as pg.Pool,
    workflow: {} as Flowable,
    issuer: "https://test.invalid/realm",
    audience: "schoolops-api",
    key: async () => {
      throw new Error("Public config must not require a token");
    },
    technicianId: "33333333-3333-4333-8333-333333333333",
    definitionId: () => undefined,
    readiness: async () => ({}),
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const port = (server.address() as AddressInfo).port;
    const response = await fetch(`http://127.0.0.1:${port}/api/config`);
    assert.equal(response.status, 200);
    const config = await response.json();
    const application = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    );
    assert.equal(config.version, application.version);
    assert.equal(config.auth.clientId, "schoolops-web");
  } finally {
    server.close();
    await once(server, "close");
  }
});
