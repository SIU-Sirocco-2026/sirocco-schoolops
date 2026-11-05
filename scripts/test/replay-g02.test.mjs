// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { waitForEpisodeRouting } from "../replay-g02.mjs";
test("replay waits for queued routing through read requests without reposting observations", async () => {
  const calls = [];
  const c = {
    call: async (user, path) => {
      calls.push([user, path]);
      return {
        items: [
          { id: "other", caseId: "unrelated" },
          { id: "episode", caseId: calls.length > 1 ? "case" : null },
        ],
      };
    },
  };
  assert.equal(
    await waitForEpisodeRouting(c, "episode", { attempts: 3, intervalMs: 0 }),
    "case",
  );
  assert.deepEqual(calls, [
    ["environment", "/g02/episodes"],
    ["environment", "/g02/episodes"],
  ]);
});
test("exhausted routing wait explains pending work instead of claiming raw data was lost", async () => {
  await assert.rejects(
    waitForEpisodeRouting({ call: async () => ({ items: [] }) }, "episode", {
      attempts: 2,
      intervalMs: 0,
    }),
    /stored but still waiting for routing/,
  );
});
