// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { mkdir, writeFile } from "node:fs/promises";

const root = fileURLToPath(new URL("../", import.meta.url));
export async function runPostgresTest({
  database,
  envName,
  testFile,
  testFiles,
  reportName,
  mailpit = false,
}) {
  const selectedTests = testFiles ?? [testFile];
  assert.ok(
    selectedTests.length > 0 && selectedTests.every(Boolean),
    "At least one PostgreSQL integration test file is required",
  );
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
  let mailpitStarted = false;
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
      "POSTGRES_DB=" + database,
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
    const url = `postgresql://postgres:${password}@127.0.0.1:${match[1]}/${database}`;
    const mailEnv = {};
    if (mailpit) {
      const image =
        "axllent/mailpit:v1.34.0@sha256:23a2ef85bc50853ab3093645d1d64679afd8887e89da5e48a88940c172591a4e";
      const started = await run("docker", [
        "run",
        "--rm",
        "-d",
        "--name",
        name + "-mailpit",
        "-p",
        "127.0.0.1::1025",
        "-p",
        "127.0.0.1::8025",
        image,
      ]);
      assert.equal(started.code, 0, started.stderr);
      mailpitStarted = true;
      for (const [key, port] of [
        ["OPS_SMTP_PORT", "1025/tcp"],
        ["OPS_MAILPIT_URL", "8025/tcp"],
      ]) {
        const binding = await run("docker", ["port", name + "-mailpit", port]);
        const match = binding.stdout.trim().match(/^127\.0\.0\.1:(\d+)$/);
        assert.ok(match);
        mailEnv[key] =
          key === "OPS_SMTP_PORT" ? match[1] : "http://127.0.0.1:" + match[1];
      }
      let ready = false;
      for (let i = 0; i < 30; i++) {
        try {
          if ((await fetch(mailEnv.OPS_MAILPIT_URL + "/api/v1/messages")).ok) {
            ready = true;
            break;
          }
        } catch {}
        await new Promise((r) => setTimeout(r, 500));
      }
      assert.ok(ready, "Local Mailpit did not become ready");
    }
    const result = await run(
      process.execPath,
      ["--import", "tsx", "--test", ...selectedTests],
      {
        cwd: fileURLToPath(new URL("../apps/api/", import.meta.url)),
        env: { ...process.env, DATABASE_URL: url, [envName]: url, ...mailEnv },
      },
    );
    await mkdir(new URL("../test-results/rooms/", import.meta.url), {
      recursive: true,
    });
    await writeFile(
      new URL("../test-results/rooms/" + reportName + ".log", import.meta.url),
      result.stdout + result.stderr,
    );
    process.stdout.write(result.stdout);
    process.stderr.write(result.stderr);
    process.exitCode = result.code || 0;
  } finally {
    if (mailpitStarted) await run("docker", ["stop", name + "-mailpit"]);
    if (started) await run("docker", ["stop", name]);
  }
}
