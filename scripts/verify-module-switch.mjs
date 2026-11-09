// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { client, recorder } from "./test-client.mjs";
import { local, readLocalEnv, parseLocalEnv } from "./local-config.mjs";
import {
  compose,
  root,
  run,
  ensureDocker,
  sourceRevision,
} from "./ops-lib.mjs";
import { waitReady } from "./backup-pair.mjs";

assert.ok(
  process.argv.includes("--isolated-demo"),
  "Use an isolated demo with no concurrent tests",
);
ensureDocker();
const original = readLocalEnv();
const connector = parseLocalEnv(
  await readFile(join(root, ".local/core-connector.env"), "utf8").catch(
    (error) => {
      if (error.code === "ENOENT") return "";
      throw error;
    },
  ),
);
const remote = JSON.parse(
  compose([
    "exec",
    "-T",
    "api",
    "node",
    "-e",
    "console.log(JSON.stringify(Boolean(process.env.CORE_API_URL)))",
  ]),
);
const files = remote
  ? ["-f", "compose.yaml", "-f", "compose.connected.yaml"]
  : [];
const version = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
).version;
const env = {
  ...connector,
  ...original,
  SIROCCO_SOURCE_REVISION: sourceRevision(),
  SIROCCO_APP_VERSION: version,
};
const c = await client();
const { check } = await recorder("module-switch-integration");
async function configure(packs) {
  compose([...files, "up", "-d", "--no-deps", "--wait", "api", "worker"], {
    env: { ...env, SIROCCO_ENABLED_PACKS: packs },
  });
  await waitReady(local.webOrigin);
}
try {
  await check(
    "G01/G03 configuration keeps G02 permanently retired while G01 remains operational",
    async () => {
      await configure("g01,g03");
      const config = await c.call("reporter", "/schoolops/config");
      assert.deepEqual(config.enabledPacks, ["g01", "g03"]);
      const denied = await c.call("reporter", "/g02/sources", undefined, 410);
      assert.equal(denied.error.code, "PACK_RETIRED");
      const incident = await c.create();
      assert.equal(incident.status, "verification");
    },
  );
  await check(
    "disabling all business modules leaves Foundation reachable",
    async () => {
      await configure("");
      assert.deepEqual(
        (await c.call("reporter", "/schoolops/config")).enabledPacks,
        [],
      );
      assert.ok(
        Array.isArray((await c.call("reporter", "/foundation/tasks")).items),
      );
      for (const pack of ["g01", "g03"]) {
        const denied = await c.call(
          "reporter",
          `/${pack}/cases`,
          undefined,
          404,
        );
        assert.equal(denied.error.code, "PACK_DISABLED");
      }
    },
  );
} finally {
  await configure(original.SIROCCO_ENABLED_PACKS ?? "g01,g03");
}
try {
  await configure("g01,g02,g03");
  await check(
    "legacy enabled configuration cannot reactivate G02 or its pack",
    async () => {
      assert.deepEqual(
        (await c.call("reporter", "/schoolops/config")).enabledPacks,
        ["g01", "g03"],
      );
      assert.equal(
        (await c.call("reporter", "/g02/cases", undefined, 410)).error.code,
        "PACK_RETIRED",
      );
      assert.ok(
        (await c.call("admin", "/packs")).items.every(
          (p) => p.packId !== "g02",
        ),
      );
    },
  );
} finally {
  await configure(original.SIROCCO_ENABLED_PACKS ?? "g01,g03");
}
