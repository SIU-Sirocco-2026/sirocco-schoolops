// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { enabledPacks } from "../src/enabled-packs.js";
import { installPack, activatePack, readPack } from "../src/packs.js";
import { fileURLToPath } from "node:url";

test("legacy enabled configuration never reactivates retired G02", () => {
  assert.deepEqual(enabledPacks("g01,g02,g03"), ["g01", "g03"]);
  assert.deepEqual(enabledPacks("g02"), []);
  assert.deepEqual(enabledPacks(""), []);
  assert.deepEqual(enabledPacks("g03,g01"), ["g01", "g03"]);
  assert.throws(() => enabledPacks("unknown"));
});

test("G02 install and activate reject before DB or engine effects, including bootstrap bypass", async () => {
  const forbidden = () => {
    throw Error("Unexpected side effect");
  };
  const pool = { connect: forbidden, query: forbidden } as any;
  const workflow = { deployXml: forbidden, request: forbidden } as any;
  const pack = await readPack(
    fileURLToPath(new URL("./fixtures/retired-g02", import.meta.url)),
  );
  for (const execute of [
    () => installPack(pool, workflow, pack, null),
    () => installPack(pool, workflow, pack, null, "existing-definition"),
    () => activatePack(pool, workflow, "g02", "1.0.0", null),
    () => activatePack(pool, workflow, "g02", "1.0.0", null, true),
  ])
    await assert.rejects(
      execute,
      (error: any) => error.code === "PACK_RETIRED",
    );
});

test("internal case creation cannot bypass retirement with a forged manifest", async () => {
  const { createCaseRecord } = await import("../src/case-create.js");
  const db = {
    query: () => {
      throw Error("Unexpected database write");
    },
  } as any;
  for (const [packId, manifestId] of [
    ["g02", "g01"],
    ["g01", "g02"],
  ])
    await assert.rejects(
      createCaseRecord(db, {
        pack: { pack_id: packId, bundle: { manifest: { id: manifestId } } },
      } as any),
      (error: any) => error.code === "PACK_RETIRED",
    );
});
