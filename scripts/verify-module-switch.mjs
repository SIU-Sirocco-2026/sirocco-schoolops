// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { client, recorder } from "./test-client.mjs";
import { replay } from "./replay-g02.mjs";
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
  compose([...files, "up", "-d", "--no-deps", "--wait", "api"], {
    env: { ...env, SIROCCO_ENABLED_PACKS: packs },
  });
  await waitReady(local.webOrigin);
}
const data = await replay(c);
const episode = data.episodes[0];
const originalTrace = await c.call(
  "environment",
  `/g02/episodes/${episode.id}/lineage`,
);
try {
  await check(
    "disabling G02 blocks its API and hides its workspace while G01 remains operational",
    async () => {
      await configure("g01,g03");
      const config = await c.call("environment", "/schoolops/config");
      assert.deepEqual(config.enabledPacks, ["g01", "g03"]);
      const denied = await c.call(
        "environment",
        `/g02/episodes/${episode.id}/lineage`,
        undefined,
        404,
      );
      assert.equal(denied.error.code, "PACK_DISABLED");
      const incident = await c.create();
      assert.equal(incident.status, "verification");
      run(
        process.execPath,
        [
          process.env.npm_execpath,
          "exec",
          "playwright",
          "test",
          "tests/e2e/modules.spec.ts",
          "--reporter=list",
        ],
        {
          env: { ...env, SIROCCO_EXPECTED_PACKS: "g01,g03" },
        },
      );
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
      for (const pack of ["g01", "g02", "g03"]) {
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
  await configure(original.SIROCCO_ENABLED_PACKS ?? "g01,g02,g03");
}
await check(
  "reenabling the modules restores the exact original G02 case and lineage",
  async () => {
    const trace = await c.call(
      "environment",
      `/g02/episodes/${episode.id}/lineage`,
    );
    assert.deepEqual(trace.episode, originalTrace.episode);
    assert.deepEqual(trace.observations, originalTrace.observations);
    const row = await c.ready(episode.caseId, "environment", "g02");
    assert.equal(row.id, episode.caseId);
  },
);
