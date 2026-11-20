// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { evidenceContext } from "./evidence.mjs";
import { local } from "./local-config.mjs";
export const root = resolve(import.meta.dirname, "..");
export const base = `${local.webOrigin}/api`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function gatewayFetch(url, options) {
  const response = await fetch(url, options);
  const reset = Number(response.headers.get("X-RateLimit-Reset"));
  // APISIX rejects these requests before forwarding them to the API. Only
  // replay this explicit rejection, preserving the body and idempotency key.
  if (
    response.status !== 429 ||
    response.headers.get("X-Sirocco-Gateway") !== "APISIX" ||
    !response.headers.has("X-RateLimit-Reset") ||
    !Number.isFinite(reset) ||
    reset < 0 ||
    reset > 60
  )
    return response;
  await response.arrayBuffer();
  console.log(`Gateway quota reached; waiting ${reset}s before one retry.`);
  await sleep(Math.ceil(reset * 1000) + 100);
  return fetch(url, options);
}
export async function client() {
  const env = Object.fromEntries(
    (await readFile(resolve(root, ".env"), "utf8"))
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
  );
  const tokens = {};
  async function login(user) {
    const r = await fetch(
      `${local.authOrigin}/realms/sirocco/protocol/openid-connect/token`,
      {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "password",
          client_id: "schoolops-smoke",
          username: user,
          password: env.DEMO_PASSWORD,
        }),
      },
    );
    assert.equal(r.status, 200, `login ${user}`);
    tokens[user] = (await r.json()).access_token;
    return tokens[user];
  }
  async function call(user, path, body, expected = 200, headers = {}, observe) {
    if (!tokens[user]) await login(user);
    const r = await gatewayFetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${tokens[user]}`,
        "Content-Type": "application/json",
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`${user} ${path}: HTTP ${r.status}, expected JSON`);
    }
    assert.ok(
      (Array.isArray(expected) ? expected : [expected]).includes(r.status),
      `${user} ${path}: ${r.status} ${JSON.stringify(data)}`,
    );
    observe?.(r.headers);
    return data;
  }
  async function ready(id, user = "reporter", prefix = "g01") {
    for (let i = 0; i < 90; i++) {
      const r = await call(user, `/${prefix}/cases/${id}`);
      if (r.item.syncStatus === "ready") return r.item;
      await sleep(1000);
    }
    throw Error(`Pending ${id}`);
  }
  async function act(row, user, action, fields = {}, prefix = "g01") {
    const r = await call(
      user,
      `/${prefix}/cases/${row.id}/actions`,
      { action, revision: row.revision, ...fields },
      [200, 202],
    );
    return r.item.syncStatus === "ready" ? r.item : ready(row.id, user, prefix);
  }
  async function create(observe) {
    const r = await call(
      "reporter",
      "/g01/cases",
      {
        title: `Kiểm chứng ${Date.now()}`,
        roomId: "A101",
        assetId: null,
        description: "Hồ sơ giả lập kiểm chứng gói nghiệp vụ và phiên bản.",
      },
      [201, 202],
      { "Idempotency-Key": crypto.randomUUID() },
      observe,
    );
    return ready(r.item.id);
  }
  async function safetyIntake() {
    const catalog = await call("safety_reporter", "/g03/catalog");
    return ["safety-v2", "safety-v3"].includes(catalog.versions?.adapter)
      ? { safety: { category: "fire_exit", immediate: false } }
      : {};
  }
  async function repair(row) {
    row = await ready(row.id, "coordinator");
    if (row.actions.includes("claim_intake"))
      row = await act(row, "coordinator", "claim_intake");
    row = await act(row, "coordinator", "accept");
    row = await act(row, "coordinator", "assign", {
      technicianId: "33333333-3333-4333-8333-333333333333",
      approverId: "44444444-4444-4444-8444-444444444444",
      dueAt: new Date(Date.now() + 86400000).toISOString(),
      ...(["facility-v2", "facility-v3"].includes(row.adapter)
        ? { repairMode: "internal" }
        : {}),
    });
    row = await act(row, "technician", "receive");
    if (row.actions.includes("save_diagnosis"))
      row = await act(row, "technician", "save_diagnosis", {
        diagnosis: "Xác nhận kết nối thiết bị lỗi trong tình huống kiểm thử.",
      });
    return row;
  }
  function acceptRepair(row) {
    const needsHandover = ["facility-v2", "facility-v3"].includes(row.adapter);
    return act(
      row,
      "approver",
      "approve",
      needsHandover
        ? {
            acceptance: {
              functionPassed: true,
              handoverConfirmed: true,
              functionTest:
                "Kiểm tra chức năng thiết bị trong tình huống giả lập.",
              handoverTo: "Đơn vị vận hành thử",
            },
          }
        : {},
    );
  }
  async function upload(row, user, data, filename, prefix = "g01", observe) {
    if (!tokens[user]) await login(user);
    const r = await gatewayFetch(`${base}/${prefix}/cases/${row.id}/evidence`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${tokens[user]}`,
        "Content-Type": "application/octet-stream",
        "X-File-Name": encodeURIComponent(filename),
        "X-Task-Id": row.taskId,
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: data,
    });
    const d = await r.json();
    assert.equal(r.status, 201, JSON.stringify(d));
    observe?.(r.headers);
    for (let i = 0; i < 90; i++) {
      const e = (
        await call(user, `/${prefix}/cases/${row.id}/evidence`)
      ).items.find((f) => f.id === d.item.id);
      if (e.scanStatus === "clean") return e;
      if (e.scanStatus === "rejected") throw Error(e.scanMessage);
      await sleep(1000);
    }
    throw Error("Scanner timeout");
  }
  return {
    call,
    login,
    tokens,
    ready,
    act,
    create,
    safetyIntake,
    repair,
    acceptRepair,
    upload,
  };
}
export const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvWQAAAAASUVORK5CYII=",
  "base64",
);
export async function recorder(name) {
  const provenance = await evidenceContext();
  const results = [];
  async function check(title, fn) {
    try {
      await fn();
      results.push({ name: title, status: "pass" });
      console.log(`PASS ${title}`);
    } catch (e) {
      results.push({ name: title, status: "fail", message: e.message });
      throw e;
    } finally {
      await mkdir(resolve(root, "test-results"), { recursive: true });
      await writeFile(
        resolve(root, `test-results/${name}.json`),
        JSON.stringify(
          { ...provenance, testedAt: new Date().toISOString(), results },
          null,
          2,
        ),
      );
    }
  }
  return { check, results };
}
