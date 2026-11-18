// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
const name = "schoolops-room-test-" + randomBytes(5).toString("hex");
const password = randomBytes(20).toString("hex");
const image =
  "postgres:17.11-alpine3.23@sha256:01ea903aa65deb58eb49d6e09d859ecff63a6bb7d61feca55f2abad71d08f72a";
async function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      windowsHide: true,
      ...options,
    });
    let stdout = "",
      stderr = "";
    child.stdout.on("data", (b) => (stdout += b));
    child.stderr.on("data", (b) => (stderr += b));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}
let started = false;
try {
  const start = await run("docker", [
    "run",
    "--rm",
    "-d",
    "--name",
    name,
    "-p",
    "127.0.0.1::5432",
    "-e",
    "POSTGRES_PASSWORD=" + password,
    "-e",
    "POSTGRES_DB=schoolops_business_tests_rooms",
    image,
  ]);
  assert.equal(start.code, 0, start.stderr);
  started = true;
  let ready = false;
  for (let i = 0; i < 60; i++) {
    if (
      (await run("docker", ["exec", name, "pg_isready", "-U", "postgres"]))
        .code === 0
    ) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(ready, "Isolated test PostgreSQL did not become ready");
  const port = await run("docker", ["port", name, "5432/tcp"]);
  const match = port.stdout.trim().match(/^127\.0\.0\.1:(\d+)$/);
  assert.ok(match, "Expected loopback-only test database port");
  const url = `postgresql://postgres:${password}@127.0.0.1:${match[1]}/schoolops_business_tests_rooms`;
  const result = await run(
    process.execPath,
    ["--import", "tsx", "--test", "test/room-source.integration.test.ts"],
    {
      cwd: fileURLToPath(new URL("../apps/api/", import.meta.url)),
      env: { ...process.env, DATABASE_URL: url, ROOM_TEST_DATABASE_URL: url },
    },
  );
  await mkdir(new URL("../test-results/rooms/", import.meta.url), {
    recursive: true,
  });
  await writeFile(
    new URL("../test-results/rooms/concurrency.log", import.meta.url),
    result.stdout + result.stderr,
  );
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.code || 0;
} finally {
  if (started) await run("docker", ["stop", name]);
}
