// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import {
  readFile,
  writeFile,
  mkdir,
  mkdtemp,
  stat,
  copyFile,
  chmod,
} from "node:fs/promises";
import { dirname, join, resolve, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import {
  root,
  run,
  docker,
  compose,
  ensureDocker,
  privateDirectory,
  sourceRevision,
  runningServices,
  inspectVolume,
  utilityImage,
  removeOwnedDirectory,
} from "./ops-lib.mjs";
import { databaseInventory, fileInventory, checkArchive } from "./backup.mjs";
import { encrypt, decrypt, sha256 } from "./backup-crypto.mjs";
import { parseLocalEnv, readLocalEnv, localUrls } from "./local-config.mjs";

const databases = ["schoolops", "keycloak", "flowable"];
const members = [
  "manifest.json",
  "source.bundle",
  "core.env",
  "app.env",
  "connector.env",
  "realm.json",
  "s3.json",
  "seaweed.tar",
  ...["core", "app"].flatMap((role) =>
    databases.map((db) => `${role}-${db}.dump`),
  ),
];
const projectPattern = /^[a-z][a-z0-9-]{2,50}$/;
function projects(core, app) {
  assert.match(
    core || "",
    projectPattern,
    "Choose a Core project name (3–51 lowercase letters/digits/hyphens)",
  );
  assert.match(
    app || "",
    projectPattern,
    "Choose an application project name (3–51 lowercase letters/digits/hyphens)",
  );
  assert.notEqual(core, app, "Core and application projects must differ");
}
async function absent(path, message) {
  try {
    await stat(path);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  throw new Error(message);
}
async function availablePort(port) {
  await new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", () =>
      reject(
        new Error(
          `Restore port ${port} is occupied. Stop the source pair before restoring; its identity issuer and ports are preserved.`,
        ),
      ),
    );
    server.listen(
      { host: "127.0.0.1", port: Number(port), exclusive: true },
      () => server.close(resolve),
    );
  });
}
async function scratch() {
  const parent = join(root, ".local");
  privateDirectory(parent);
  const path = await mkdtemp(join(parent, "pair-backup-"));
  privateDirectory(path);
  return path;
}
const option = (name) => {
  const i = process.argv.indexOf(name);
  return i < 0 ? undefined : process.argv[i + 1];
};
const serialize = (env) =>
  Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n") + "\n";
function container(project, service, cwd = root) {
  const id = compose(["ps", "-a", "-q", service], { project, cwd }).trim();
  if (!id || /\s/.test(id))
    throw new Error(`Expected one ${service} container in ${project}`);
  return JSON.parse(docker(["inspect", id]))[0];
}
function hostPort(project, service, port) {
  const bindings = container(project, service).HostConfig.PortBindings[port];
  assert.equal(
    bindings?.length,
    1,
    `Expected one local published port for ${service}`,
  );
  assert.equal(
    bindings[0].HostIp,
    "127.0.0.1",
    "This backup command supports local deployments only",
  );
  return bindings[0].HostPort;
}
const runtimeEnv = (info) =>
  Object.fromEntries(
    info.Config.Env.map((line) => {
      const i = line.indexOf("=");
      return [line.slice(0, i), line.slice(i + 1)];
    }),
  );
function assertRuntime(project, services, revision, mode) {
  for (const service of services) {
    const info = container(project, service);
    assert.equal(
      info.State.Running,
      true,
      `${project}/${service} must be running`,
    );
    assert.equal(
      info.Config.Labels?.["org.opencontainers.image.revision"],
      revision,
      "Rebuild both deployments from the clean source commit before backup",
    );
    if (service === "api") {
      const env = runtimeEnv(info);
      assert.equal(
        env.SIROCCO_RUNTIME_MODE === "core",
        mode === "core",
        "Unexpected runtime mode",
      );
      assert.equal(
        Boolean(env.CORE_API_URL),
        mode === "app",
        "Unexpected Core connection mode",
      );
    }
  }
}
export async function waitReady(origin) {
  for (let i = 0; i < 120; i++) {
    try {
      if (
        (
          await fetch(`${origin}/api/health/ready`, {
            signal: AbortSignal.timeout(3000),
            redirect: "manual",
          })
        ).ok
      )
        return;
    } catch {
      /* bounded startup */
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Deployment did not become ready: ${origin}`);
}
function stopWriters(project, services, options = {}) {
  const writers = services.filter(
    (service) => !["postgres", "clamav"].includes(service),
  );
  for (const group of [
    ["gateway"],
    ["api", "worker"],
    writers.filter((s) => !["gateway", "api", "worker"].includes(s)),
  ]) {
    const selected = group.filter((service) => writers.includes(service));
    if (selected.length)
      compose(["stop", "-t", "30", ...selected], { ...options, project });
  }
}
export async function startPair(core, app, services, urls, options = {}) {
  if (services.core.length)
    compose(["start", ...services.core], { ...options, project: core });
  await waitReady(urls.core);
  if (services.app.length)
    compose(["start", ...services.app], { ...options, project: app });
  await waitReady(urls.app);
}

export async function backupPair(
  output,
  coreProject,
  appProject,
  password = process.env.SIROCCO_BACKUP_PASSPHRASE,
) {
  projects(coreProject, appProject);
  assert.ok(
    password?.length >= 16,
    "Set SIROCCO_BACKUP_PASSPHRASE (at least 16 characters)",
  );
  ensureDocker();
  await absent(output, "Backup output already exists");
  assert.equal(
    run("git", ["status", "--porcelain"]).trim(),
    "",
    "Commit source changes before taking a versioned backup",
  );
  const source = sourceRevision();
  assertRuntime(coreProject, ["api", "worker"], source, "core");
  assertRuntime(appProject, ["api", "worker", "web"], source, "app");
  const coreRuntime = runtimeEnv(container(coreProject, "api"));
  const appRuntime = runtimeEnv(container(appProject, "api"));
  const connector = parseLocalEnv(
    await readFile(join(root, ".local/core-connector.env"), "utf8"),
  );
  assert.match(connector.CORE_CONNECTOR_TOKEN || "", /^[a-f0-9]{64}$/);
  assert.ok(
    connector.CORE_CONNECTOR_TOKEN === coreRuntime.CORE_CONNECTOR_TOKEN &&
      connector.CORE_CONNECTOR_TOKEN === appRuntime.CORE_CONNECTOR_TOKEN,
    "Connector credentials must match the running pair",
  );
  const authPort = hostPort(coreProject, "keycloak", "8080/tcp");
  assert.equal(appRuntime.OIDC_ISSUER, coreRuntime.OIDC_ISSUER);
  assert.equal(
    coreRuntime.OIDC_ISSUER,
    `http://localhost:${authPort}/realms/sirocco`,
  );
  const baseEnv = readLocalEnv(root, {});
  const coreEnv = {
    ...baseEnv,
    COMPOSE_PROJECT_NAME: coreProject,
    SIROCCO_WEB_PORT: hostPort(coreProject, "gateway", "9080/tcp"),
    SIROCCO_AUTH_PORT: authPort,
  };
  const appEnv = {
    ...baseEnv,
    COMPOSE_PROJECT_NAME: appProject,
    SIROCCO_WEB_PORT: hostPort(appProject, "gateway", "9080/tcp"),
    SIROCCO_AUTH_PORT: authPort,
  };
  const urls = {
    core: localUrls(coreEnv).webOrigin,
    app: localUrls(appEnv).webOrigin,
  };
  assert.notEqual(urls.core, urls.app);
  const services = {
    core: runningServices({ project: coreProject }),
    app: runningServices({ project: appProject }),
  };
  assert.ok(
    services.core.includes("postgres") &&
      services.core.includes("seaweedfs") &&
      services.app.includes("postgres"),
  );
  const work = await scratch(),
    data = join(work, "data");
  await mkdir(data);
  let paused = false;
  try {
    console.log(
      "Pausing SchoolOps, then Core writers for one consistent pair snapshot.",
    );
    paused = true;
    stopWriters(appProject, services.app);
    stopWriters(coreProject, services.core);
    const volume = inspectVolume("seaweedfs", "/data", {
      project: coreProject,
    });
    const manifest = {
      format: "sirocco-connected-pair-1",
      source,
      sourceDirty: false,
      version: JSON.parse(await readFile(join(root, "package.json"), "utf8"))
        .version,
      createdAt: new Date().toISOString(),
      projects: { core: coreProject, app: appProject },
      urls,
      databases: {
        core: databaseInventory({ project: coreProject }),
        app: databaseInventory({ project: appProject }),
      },
      files: fileInventory(volume),
      hashes: {},
    };
    for (const [role, project] of [
      ["core", coreProject],
      ["app", appProject],
    ])
      for (const db of databases)
        compose(
          [
            "exec",
            "-T",
            "postgres",
            "pg_dump",
            "-U",
            "postgres",
            "-d",
            db,
            "-Fc",
          ],
          { project, output: join(data, `${role}-${db}.dump`) },
        );
    docker(
      [
        "run",
        "--rm",
        "--network",
        "none",
        "--mount",
        `type=volume,src=${volume},dst=/data,readonly`,
        utilityImage,
        "tar",
        "-cf",
        "-",
        "-C",
        "/data",
        ".",
      ],
      { output: join(data, "seaweed.tar") },
    );
    await writeFile(join(data, "core.env"), serialize(coreEnv), {
      mode: 0o600,
    });
    await writeFile(join(data, "app.env"), serialize(appEnv), { mode: 0o600 });
    for (const [from, to] of [
      [".local/core-connector.env", "connector.env"],
      ["infra/generated/realm.json", "realm.json"],
      ["infra/generated/s3.json", "s3.json"],
    ])
      await copyFile(join(root, from), join(data, to));
    run("git", ["bundle", "create", join(data, "source.bundle"), "HEAD"]);
    for (const member of members.filter((name) => name !== "manifest.json"))
      manifest.hashes[member] = await sha256(join(data, member));
    await writeFile(
      join(data, "manifest.json"),
      JSON.stringify(manifest, null, 2),
      { mode: 0o600 },
    );
    await startPair(coreProject, appProject, services, urls);
    paused = false;
    const tar = join(work, "snapshot.tar");
    run("tar", ["-cf", tar, "-C", data, ...members]);
    await mkdir(dirname(output), { recursive: true });
    await encrypt(tar, output, password);
    await writeFile(
      output + ".sha256",
      `${await sha256(output)}  ${basename(output)}\n`,
      { mode: 0o600 },
    );
    console.log(
      "Encrypted Core + SchoolOps snapshot created; both source deployments resumed.",
    );
    return manifest;
  } finally {
    try {
      if (paused) await startPair(coreProject, appProject, services, urls);
    } finally {
      await removeOwnedDirectory(work, join(root, ".local"), "pair-backup-");
    }
  }
}

function freshProject(project) {
  for (const kind of ["containers", "volumes", "networks"]) {
    const args =
      kind === "containers"
        ? ["ps", "-aq"]
        : [kind === "volumes" ? "volume" : "network", "ls", "-q"];
    assert.equal(
      docker([
        ...args,
        "--filter",
        `label=com.docker.compose.project=${project}`,
      ]).trim(),
      "",
      `Restore project ${project} already has ${kind}`,
    );
  }
}
const deployment = (mode, args, options) =>
  compose(
    [
      "-f",
      "compose.yaml",
      "-f",
      mode === "core" ? "compose.core.yaml" : "compose.connected.yaml",
      ...args,
    ],
    options,
  );

export async function restorePair(
  input,
  target,
  coreProject,
  appProject,
  password = process.env.SIROCCO_BACKUP_PASSPHRASE,
) {
  projects(coreProject, appProject);
  ensureDocker();
  freshProject(coreProject);
  freshProject(appProject);
  await absent(target, "Restore workspace must not exist");
  const work = await scratch();
  let initialized = false;
  try {
    const tar = join(work, "snapshot.tar"),
      data = join(work, "data");
    await decrypt(input, tar, password);
    checkArchive(tar);
    assert.deepEqual(
      run("tar", ["-tf", tar]).trim().split(/\r?\n/).sort(),
      [...members].sort(),
      "Unexpected pair backup members",
    );
    await mkdir(data);
    for (const member of members)
      run("tar", ["-xOf", tar, member], { output: join(data, member) });
    const manifest = JSON.parse(
      await readFile(join(data, "manifest.json"), "utf8"),
    );
    assert.equal(manifest.format, "sirocco-connected-pair-1");
    assert.equal(manifest.sourceDirty, false);
    assert.match(manifest.source, /^[a-f0-9]{40}$/);
    for (const member of members.filter((name) => name !== "manifest.json"))
      assert.equal(
        await sha256(join(data, member)),
        manifest.hashes[member],
        `Checksum mismatch: ${member}`,
      );
    checkArchive(join(data, "seaweed.tar"));
    const coreEnv = {
      ...parseLocalEnv(await readFile(join(data, "core.env"), "utf8")),
      COMPOSE_PROJECT_NAME: coreProject,
    };
    const appEnv = {
      ...parseLocalEnv(await readFile(join(data, "app.env"), "utf8")),
      COMPOSE_PROJECT_NAME: appProject,
    };
    const urls = {
      core: localUrls(coreEnv).webOrigin,
      app: localUrls(appEnv).webOrigin,
    };
    assert.deepEqual(
      urls,
      manifest.urls,
      "Restore preserves identity issuer and published ports; stop the source pair first",
    );
    for (const port of [
      coreEnv.SIROCCO_WEB_PORT,
      appEnv.SIROCCO_WEB_PORT,
      coreEnv.SIROCCO_AUTH_PORT,
    ])
      await availablePort(port);
    privateDirectory(target);
    run("git", ["init", target]);
    run("git", [
      "-C",
      target,
      "fetch",
      "--no-tags",
      join(data, "source.bundle"),
      "HEAD",
    ]);
    run("git", ["-C", target, "reset", "--hard", manifest.source]);
    const connector = {
      ...parseLocalEnv(await readFile(join(data, "connector.env"), "utf8")),
      SIROCCO_CORE_NETWORK: `sirocco-restored-${randomUUID().replaceAll("-", "")}`,
    };
    privateDirectory(join(target, ".local"));
    privateDirectory(join(target, "infra/generated"));
    await writeFile(join(target, ".env"), serialize(appEnv), { mode: 0o600 });
    await writeFile(
      join(target, ".local/core-connector.env"),
      serialize(connector),
      { mode: 0o600 },
    );
    for (const name of ["realm.json", "s3.json"]) {
      await copyFile(join(data, name), join(target, "infra/generated", name));
      await chmod(join(target, "infra/generated", name), 0o644);
    }
    const options = (role) => ({
      cwd: target,
      project: role === "core" ? coreProject : appProject,
      env: {
        ...process.env,
        ...(role === "core" ? coreEnv : appEnv),
        ...connector,
        SIROCCO_SOURCE_REVISION: manifest.source,
        SIROCCO_APP_VERSION: manifest.version,
      },
      timeout: 1200000,
    });
    for (const role of ["core", "app"]) {
      deployment(role, ["up", "-d", "--wait", "postgres"], options(role));
      initialized = true;
      for (const db of databases)
        compose(
          [
            "exec",
            "-T",
            "postgres",
            "pg_restore",
            "-U",
            "postgres",
            "-d",
            db,
            "--clean",
            "--if-exists",
            "--exit-on-error",
          ],
          {
            ...options(role),
            input: await readFile(join(data, `${role}-${db}.dump`)),
            binary: true,
          },
        );
      assert.deepEqual(
        databaseInventory(options(role)),
        manifest.databases[role],
        `Restored ${role} database fingerprints differ`,
      );
    }
    deployment(
      "core",
      ["up", "--no-start", "--no-deps", "seaweedfs"],
      options("core"),
    );
    const volume = inspectVolume("seaweedfs", "/data", options("core"));
    docker(
      [
        "run",
        "--rm",
        "--network",
        "none",
        "-i",
        "--mount",
        `type=volume,src=${volume},dst=/data`,
        utilityImage,
        "tar",
        "-xf",
        "-",
        "-C",
        "/data",
      ],
      { input: await readFile(join(data, "seaweed.tar")), binary: true },
    );
    assert.deepEqual(
      fileInventory(volume),
      manifest.files,
      "Restored object volume checksums differ",
    );
    const report = {
      restoredAt: new Date().toISOString(),
      source: manifest.source,
      version: manifest.version,
      projects: { core: coreProject, app: appProject },
      databaseFingerprintsMatch: true,
      fileChecksumsMatch: true,
      files: manifest.files.length,
      applicationReady: false,
    };
    const reportPath = join(target, ".local/pair-restore-report.json");
    await writeFile(reportPath, JSON.stringify(report, null, 2), {
      mode: 0o600,
    });
    deployment(
      "core",
      [
        "up",
        "-d",
        "--build",
        "--wait",
        "--wait-timeout",
        "480",
        "gateway",
        "worker",
      ],
      options("core"),
    );
    await waitReady(urls.core);
    deployment(
      "app",
      ["up", "-d", "--build", "--wait", "--wait-timeout", "480"],
      options("app"),
    );
    await waitReady(urls.app);
    report.applicationReady = true;
    await writeFile(reportPath, JSON.stringify(report, null, 2), {
      mode: 0o600,
    });
    console.log(
      "Restored pair ready. Both database sets and object volume matched before starting writers.",
    );
    return { manifest, report, target, coreProject, appProject };
  } catch (error) {
    if (initialized)
      console.error(
        "Restore targets are preserved for diagnosis. Source containers and volumes were not modified.",
      );
    throw error;
  } finally {
    await removeOwnedDirectory(work, join(root, ".local"), "pair-backup-");
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(import.meta.filename)
) {
  const action = process.argv[2],
    core = option("--core-project"),
    app = option("--app-project");
  if (action === "create")
    await backupPair(
      resolve(
        option("--output") ||
          join(root, ".local/backups", `${Date.now()}-pair.sirocco`),
      ),
      core,
      app,
    );
  else if (action === "restore" && option("--input") && option("--target"))
    await restorePair(
      resolve(option("--input")),
      resolve(option("--target")),
      core,
      app,
    );
  else
    throw new Error(
      "Use create --core-project CORE --app-project APP [--output PATH], or restore --input BACKUP --target NEW_DIRECTORY --core-project NEW_CORE --app-project NEW_APP",
    );
}
