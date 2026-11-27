// SPDX-License-Identifier: Apache-2.0
import assert from "node:assert/strict";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  compose,
  docker,
  ensureDocker,
  privateDirectory,
  root,
  run,
} from "./ops-lib.mjs";
import { localUrls, parseLocalEnv } from "./local-config.mjs";
import { prepareCoreDependency } from "./prepare-core-dependency.mjs";

const core = resolve(root, "../sirocco-core");
const directory = join(root, ".local");
const statePath = join(directory, "siu.json");
const appFiles = ["-f", "compose.yaml", "-f", "compose.connected.yaml"];
const [action, assetOption, assetPath, ...extra] = process.argv.slice(2);
const defaults = {
  coreProject: "sirocco-siu",
  appProject: "schoolops-siu",
  corePort: 18927,
  authPort: 18917,
  appPort: 3001,
  ready: false,
};
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) =>
      !/^(COMPOSE_|SIROCCO_|CORE_CONNECTOR_|DEMO_PASSWORD$)/i.test(name),
  ),
);

function node(cwd, args, overrides = {}) {
  console.log(
    run(process.execPath, args, {
      cwd,
      env: { ...env, ...overrides },
      timeout: 1200000,
    }).trim(),
  );
}

async function localFile(path) {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

async function loadState() {
  const raw = await localFile(statePath);
  if (!raw) return;
  const state = JSON.parse(raw);
  const ports = [state.corePort, state.authPort, state.appPort];
  assert(
    ports.every((port) => Number.isInteger(port) && port > 0 && port <= 65535),
  );
  assert.equal(new Set(ports).size, 3, "Cổng SIU bị trùng.");
  assert.match(state.coreProject, /^sirocco-[a-z0-9-]{1,45}$/);
  assert.match(state.appProject, /^schoolops-[a-z0-9-]{1,43}$/);
  return state;
}

async function environment(cwd, project, webPort, authPort) {
  const config = parseLocalEnv(await readFile(join(cwd, ".env"), "utf8"));
  const urls = localUrls(config);
  assert.equal(
    config.COMPOSE_PROJECT_NAME,
    project,
    "Sai project Docker trong .env.",
  );
  assert.equal(urls.webPort, webPort, "Sai cổng ứng dụng trong .env.");
  assert.equal(urls.authPort, authPort, "Sai cổng đăng nhập trong .env.");
  const connector = parseLocalEnv(
    await readFile(join(cwd, ".local/core-connector.env"), "utf8"),
  );
  return { ...env, ...connector, COMPOSE_PROJECT_NAME: project };
}

async function pair(state) {
  const coreEnv = await environment(
    core,
    state.coreProject,
    state.corePort,
    state.authPort,
  );
  const appEnv = await environment(
    root,
    state.appProject,
    state.appPort,
    state.authPort,
  );
  for (const key of [
    "CORE_CONNECTOR_TOKEN",
    "SIROCCO_CORE_NETWORK",
    "CORE_CONTRACT_VERSION",
  ]) {
    assert(
      coreEnv[key] && coreEnv[key] === appEnv[key],
      "Cấu hình kết nối Core và SchoolOps không khớp.",
    );
  }
  return { coreEnv, appEnv };
}

function pnpm(cwd, args) {
  const cli = process.env.npm_execpath;
  if (!cli) throw new Error("Chạy lệnh này bằng pnpm siu:setup.");
  node(cwd, [cli, ...args]);
}

function recordsEnvironment(state, appEnv) {
  return state.approvalRecords ? { ...appEnv, SIROCCO_G01_RECORDS: "true" } : appEnv;
}

function start(cwd, args, runtime) {
  console.log(
    cwd === core ? "Đang khởi động Core…" : "Đang khởi động SchoolOps…",
  );
  node(cwd, args, runtime);
}

async function saveState(state) {
  const pending = statePath + ".tmp";
  await writeFile(pending, JSON.stringify(state, null, 2) + "\n", {
    mode: 0o600,
  });
  await rename(pending, statePath);
}

async function setup(state) {
  if (!state) {
    for (const [cwd, project] of [
      [root, defaults.appProject],
      [core, defaults.coreProject],
    ]) {
      const containers = docker([
        "ps",
        "-aq",
        "--filter",
        "label=com.docker.compose.project=" + project,
      ]);
      const volumes = docker([
        "volume",
        "ls",
        "-q",
        "--filter",
        "label=com.docker.compose.project=" + project,
      ]);
      assert(
        !containers.trim() &&
          !volumes.trim() &&
          !(await localFile(join(cwd, ".env"))),
        "Đã có cấu hình hoặc dữ liệu. Chọn một thư mục cài sạch hoặc dùng bản SIU đã chuyển.",
      );
    }
  }

  console.log("Đang chuẩn bị mã và SDK Core theo bản phát hành…");
  const prepared = await prepareCoreDependency({
    targetDirectory: core,
    assetsDirectory: assetPath,
  });
  if (!prepared.reused && prepared.sourceType === "bundle") {
    const manifest = JSON.parse(
      await readFile(join(root, "infra/core-dependency.json"), "utf8"),
    );
    assert.match(manifest.repository, /^[\w.-]+\/[\w.-]+$/);
    run(
      "git",
      [
        "remote",
        "set-url",
        "origin",
        "https://github.com/" + manifest.repository + ".git",
      ],
      { cwd: core },
    );
  }
  pnpm(core, ["install", "--frozen-lockfile"]);
  pnpm(root, ["install", "--frozen-lockfile"]);
  if (state?.ready) {
    await pair(state);
    return state;
  }

  if (!state) {
    state = defaults;
    await writeFile(statePath, JSON.stringify(state, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  }
  const coreConfig = {
    COMPOSE_PROJECT_NAME: state.coreProject,
    SIROCCO_WEB_PORT: String(state.corePort),
    SIROCCO_AUTH_PORT: String(state.authPort),
    SIROCCO_APP_WEB_PORT: String(state.appPort),
  };
  const existing = await localFile(join(core, ".env"));
  if (existing) {
    const parsed = parseLocalEnv(existing);
    assert(
      Object.entries(coreConfig).every(([key, value]) => parsed[key] === value),
      "Cấu hình Core khác với cấu hình SIU đã ghi.",
    );
  }
  node(core, ["scripts/init.mjs"], coreConfig);
  node(core, ["scripts/init-core-link.mjs"], coreConfig);
  node(root, ["scripts/connect-external-core.mjs", core, "--resume"], {
    COMPOSE_PROJECT_NAME: state.appProject,
  });
  const { coreEnv, appEnv } = await pair(state);
  start(core, ["scripts/up.mjs"], coreEnv);
  const coreUrl = "http://localhost:" + state.corePort + "/api/core/connector";
  if (!state.registered) {
    const contract = await fetch(coreUrl + "/contract", {
      headers: {
        Authorization: "Bearer " + coreEnv.CORE_CONNECTOR_TOKEN,
        "X-Core-Contract-Version": "2.0",
      },
      signal: AbortSignal.timeout(5000),
    });
    if (contract.status === 401) {
      node(core, ["scripts/register-core-link.mjs", "--create"], coreEnv);
    } else {
      assert.ok(contract.ok, "Không xác nhận được connector của Core.");
      assert.equal((await contract.json()).clientId, coreEnv.CORE_CONNECTOR_CLIENT_ID);
    }
    state = { ...state, registered: true };
    await saveState(state);
  }
  if (!state.identityAdmin) {
    node(core, ["scripts/configure-identity-admin.mjs"], coreEnv);
    node(core, ["scripts/register-core-link.mjs", "--grant", "identity.manage"], coreEnv);
    start(core, ["scripts/up.mjs"], coreEnv);
    state = { ...state, identityAdmin: true };
    await saveState(state);
  }
  if (!state.approvalRecords) {
    pnpm(root, ["--filter", "@sirocco/api", "build"]);
    node(core, ["scripts/register-core-link.mjs", "--grant", "records.read,records.write,records.schema"], coreEnv);
    try {
      node(root, ["scripts/install-approval-record-schema.mjs"], {
        ...appEnv,
        CORE_API_URL: coreUrl,
      });
    } finally {
      node(core, ["scripts/register-core-link.mjs", "--revoke", "records.schema"], coreEnv);
    }
    state = { ...state, approvalRecords: true };
    await saveState(state);
  }
  start(root, ["scripts/up.mjs", "--connected"], recordsEnvironment(state, appEnv));
  node(root, [
    "scripts/configure-siu.mjs",
    root,
    join(directory, "siu-setup"),
    "--isolated-demo",
  ]);
  state = { ...state, ready: true };
  await saveState(state);
  return state;
}

async function status(state) {
  for (const [name, port] of [
    ["Core", state.corePort],
    ["SchoolOps", state.appPort],
  ]) {
    const url = "http://localhost:" + port;
    const response = await fetch(url + "/api/config", {
      signal: AbortSignal.timeout(4000),
    }).catch(() => null);
    const config = response?.ok ? await response.json() : null;
    console.log(
      name +
        " " +
        url +
        " · " +
        (config
          ? config.version + " · " + config.sourceRevision
          : "chưa phản hồi"),
    );
  }
}

async function main() {
  assert(
    ["setup", "up", "stop", "status"].includes(action) &&
      (!assetOption ||
        (action === "setup" &&
          assetOption === "--assets-dir" &&
          assetPath &&
          !extra.length)),
    "Dùng pnpm siu:setup, pnpm siu:up, pnpm siu:stop hoặc pnpm siu:status.",
  );
  if (action === "status") {
    const state = await loadState();
    if (!state) return console.log("Chạy pnpm siu:setup để cài SIU SchoolOps.");
    return status(state);
  }

  ensureDocker();
  await mkdir(directory, { recursive: true });
  privateDirectory(directory);
  const lock = join(directory, "siu.lock");
  await writeFile(lock, String(process.pid), { flag: "wx", mode: 0o600 }).catch(
    (error) => {
      if (error.code !== "EEXIST") throw error;
      throw new Error(
        "Một lệnh SIU đang chạy. Nếu đã đóng đột ngột, kiểm tra PID trong .local/siu.lock trước khi xóa khóa.",
      );
    },
  );
  try {
    const state = await loadState();
    if (action === "setup") {
      const configured = await setup(state);
      await status(configured);
      console.log(
        "Mật khẩu demo nằm trong .env của SchoolOps (DEMO_PASSWORD).",
      );
      return;
    }
    if (!state || (action === "up" && !state.ready))
      throw new Error("Chạy pnpm siu:setup trước.");
    const { coreEnv, appEnv } = await pair(state);
    if (action === "up") {
      start(core, ["scripts/up.mjs"], coreEnv);
      start(root, ["scripts/up.mjs", "--connected"], recordsEnvironment(state, appEnv));
      await status(state);
    } else {
      compose([...appFiles, "stop"], { cwd: root, env: appEnv });
      compose(["stop"], { cwd: core, env: coreEnv });
      console.log(
        "Đã dừng SIU SchoolOps và Core. Dữ liệu nằm trong volume Docker.",
      );
    }
  } finally {
    await unlink(lock);
  }
}

main().catch((error) => {
  console.error("SIU SchoolOps: " + error.message);
  process.exitCode = 1;
});
