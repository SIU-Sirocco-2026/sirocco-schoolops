// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import test from "node:test";
import { runtimeVersion } from "../src/runtime-version.js";

test("runtime reads connected Core metadata independently of SchoolOps", async () => {
  const result = await runtimeVersion(
    "http://core.test:9080/api/core/connector",
    async (url, init) => {
      assert.equal(String(url), "http://core.test:9080/api/config");
      assert.equal(init?.headers, undefined);
      return Response.json({
        runtime: "core",
        version: "0.1.0-rc.99",
        sourceRevision: "core-sha",
      });
    },
  );
  assert.equal(result.core.version, "0.1.0-rc.99");
  assert.equal(result.core.sourceRevision, "core-sha");
  assert.notEqual(result.schoolops.version, result.core.version);
});

test("unavailable or wrong service never substitutes the SDK version", async () => {
  for (const response of [
    Response.json({}, { status: 503 }),
    Response.json({ version: "schoolops-version" }),
    Response.json({ runtime: "core", version: "" }),
  ]) {
    const result = await runtimeVersion(
      "http://core.test",
      async () => response,
    );
    assert.deepEqual(result.core, { status: "unavailable" });
  }
  const disconnected = await runtimeVersion("http://core.test", async () => {
    throw new Error("offline");
  });
  assert.deepEqual(disconnected.core, { status: "unavailable" });
  const unconfigured = await runtimeVersion("");
  assert.deepEqual(unconfigured.core, { status: "unconfigured" });
});
