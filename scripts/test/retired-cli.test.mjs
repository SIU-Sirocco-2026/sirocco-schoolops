// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../", import.meta.url));
for (const args of [
  ["scripts/packs.mjs", "activate", "g02", "1.0.0"],
  ["scripts/packs.mjs", "install", "apps/api/test/fixtures/retired-g02"],
  ["scripts/replay-g02.mjs"],
  ["scripts/verify-phase5.mjs"],
  ["scripts/verify-g02-history.mjs"],
])
  test(
    "retired CLI fails locally before contacting a running old deployment: " +
      args.join(" "),
    () => {
      const r = spawnSync(process.execPath, args, {
        cwd: root,
        env: { ...process.env, SIROCCO_API: "http://127.0.0.1:1/api" },
        encoding: "utf8",
        timeout: 10000,
        windowsHide: true,
      });
      assert.notEqual(r.status, 0);
      assert.match(r.stderr, /PACK_RETIRED/);
      assert.doesNotMatch(r.stderr, /fetch failed/);
    },
  );
