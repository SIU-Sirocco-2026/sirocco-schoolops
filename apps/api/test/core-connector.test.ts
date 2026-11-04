// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import type { AddressInfo } from "node:net";
import { coreConnectorRouter } from "../src/core-connector.js";
import { Flowable } from "../src/workflow.js";
import { ObjectStore } from "../src/storage.js";

test("connector requires its server credential and constrains workflow targets", async () => {
  const secret = "a".repeat(64);
  let calls = 0;
  const workflow = new Flowable("http://unreachable.invalid", "", "");
  workflow.request = async <T>() => {
    calls++;
    return { verified: true } as T;
  };
  const app = express();
  app.use(express.json());
  app.use(
    "/connector",
    coreConnectorRouter(
      workflow,
      new ObjectStore(),
      {
        version: async () => "ClamAV test",
        scan: async () => ({
          clean: false,
          version: "test",
          message: "rejected",
        }),
      },
      secret,
    ),
  );
  app.use(
    (
      error: any,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      res
        .status(error.status || 400)
        .json({ code: error.code || "INVALID_INPUT" });
    },
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/connector`;
  try {
    const call = (path: string, token = secret) =>
      fetch(base + "/workflow", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ path }),
      });
    assert.equal((await call("management/engine", "user-token")).status, 401);
    for (const path of [
      "https://other.example/management/engine",
      "//other.example/management/engine",
      "management/../management/engine",
      "management/properties",
      "runtime/tasks/1/attachments",
    ])
      assert.equal((await call(path)).status, 400, path);
    assert.equal(calls, 0);
    assert.equal((await call("management/engine")).status, 200);
    assert.equal(calls, 1);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
