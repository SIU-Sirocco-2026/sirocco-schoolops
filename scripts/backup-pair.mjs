// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import assert from "node:assert/strict";
import {
  readFile,
  writeFile,
  mkdir,
  mkdtemp,
  stat,
  realpath,
  copyFile,
  chmod,
} from "node:fs/promises";
import { dirname, join, resolve, basename } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import YAML from "yaml";
import { createServer, isIPv4 } from "node:net";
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
const legacyMembers = [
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
const splitMembers = [
  ...legacyMembers,
  "core-source.bundle",
  "core-package.tgz",
  "app-realm.json",
  "app-s3.json",
];
const packagePath = (version) => `vendor/sirocco-core-${version}.tgz`;
const splitFormat = "sirocco-connected-pair-2";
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
function hostPort(project, service, port, cwd) {
  const bindings = container(project, service, cwd).HostConfig.PortBindings[
    port
  ];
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
function assertRuntime(project, services, revision, mode, cwd) {
  for (const service of services) {
    const info = container(project, service, cwd);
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
export async function startPair(
  core,
  app,
  services,
  urls,
  { coreDirectory = root } = {},
) {
  if (services.core.length)
    compose(["start", ...services.core], { cwd: coreDirectory, project: core });
  await waitReady(urls.core);
  if (services.app.length) {
    const connector = parseLocalEnv(
      await readFile(join(root, ".local/core-connector.env"), "utf8"),
    );
    deployment(
      "app",
      ["start", ...services.app],
      {
        project: app,
        env: { ...connector, ...process.env },
      },
      true,
    );
  }
  await waitReady(urls.app);
}

export async function resolveCoreCheckout(coreDirectory, appRoot = root) {
  assert.ok(coreDirectory, "Set SIROCCO_CORE_DIRECTORY to the Core checkout");
  const resolvedCore = await realpath(resolve(coreDirectory));
  const resolvedApp = await realpath(resolve(appRoot));
  assert.notEqual(
    resolvedCore,
    resolvedApp,
    "Backup uses separate Core and SchoolOps checkouts",
  );
  // Ngăn Git tự leo ngược sang thư mục cha khi Core được giải nén từ gói nguồn bên trong checkout SchoolOps.
  const gitEnv = {
    ...process.env,
    GIT_CEILING_DIRECTORIES: dirname(resolvedCore),
  };
  let topLevel;
  try {
    topLevel = await realpath(
      run("git", ["rev-parse", "--show-toplevel"], {
        cwd: resolvedCore,
        env: gitEnv,
      }).trim(),
    );
  } catch (error) {
    throw new Error(
      "SIROCCO_CORE_DIRECTORY must be a standalone Git checkout of Sirocco Core (not an extracted source archive).",
      { cause: error },
    );
  }
  assert.equal(
    topLevel,
    resolvedCore,
    "SIROCCO_CORE_DIRECTORY must be the root of a standalone Sirocco Core Git checkout",
  );
  const coreCommon = await realpath(
    resolve(
      resolvedCore,
      run("git", ["rev-parse", "--git-common-dir"], {
        cwd: resolvedCore,
        env: gitEnv,
      }).trim(),
    ),
  );
  const appCommon = await realpath(
    resolve(
      resolvedApp,
      run("git", ["rev-parse", "--git-common-dir"], {
        cwd: resolvedApp,
      }).trim(),
    ),
  );
  assert.notEqual(
    coreCommon,
    appCommon,
    "SIROCCO_CORE_DIRECTORY cannot point to the SchoolOps Git repository",
  );
  const coreSource = run("git", ["rev-parse", "HEAD"], {
    cwd: resolvedCore,
    env: gitEnv,
  }).trim();
  return { coreDirectory: resolvedCore, coreSource, gitEnv };
}

export async function backupPair(
  output,
  coreProject,
  appProject,
  password = process.env.SIROCCO_BACKUP_PASSPHRASE,
  { coreDirectory } = {},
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
  const resolvedCore = await resolveCoreCheckout(coreDirectory, root);
  coreDirectory = resolvedCore.coreDirectory;
  const coreOptions = {
    project: coreProject,
    cwd: coreDirectory,
    env: resolvedCore.gitEnv,
  };
  const coreSource = resolvedCore.coreSource;
  assert.equal(
    run("git", ["status", "--porcelain"], coreOptions).trim(),
    "",
    "Commit Core changes before backup",
  );
  const coreVersion = JSON.parse(
    await readFile(join(coreDirectory, "package.json"), "utf8"),
  ).version;
  assert.match(coreVersion, /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i);
  const packageFile = join(root, packagePath(coreVersion));
  const lock = YAML.parse(await readFile(join(root, "pnpm-lock.yaml"), "utf8"));
  const lockedPackage =
    lock.packages?.[`@sirocco/core@file:${packagePath(coreVersion)}`];
  const integrity =
    "sha512-" +
    createHash("sha512")
      .update(await readFile(packageFile))
      .digest("base64");
  assert.ok(
    lockedPackage?.resolution?.integrity === integrity,
    "Core package does not match SchoolOps lockfile",
  );
  assertRuntime(
    coreProject,
    ["api", "worker"],
    coreSource,
    "core",
    coreDirectory,
  );
  assertRuntime(appProject, ["api", "worker", "web"], source, "app");
  const coreRuntime = runtimeEnv(container(coreProject, "api", coreDirectory));
  const appRuntime = runtimeEnv(container(appProject, "api"));
  const link = parseLocalEnv(
    await readFile(join(root, ".local/core-connector.env"), "utf8"),
  );
  const contractVersion = appRuntime.CORE_CONTRACT_VERSION || "1.0";
  const connectorMode = coreRuntime.CORE_CONNECTOR_MODE || "legacy";
  assert.ok(
    (contractVersion === "1.0" && connectorMode === "legacy") ||
      (contractVersion === "2.0" && connectorMode === "scoped"),
    "Connector contract and Core mode must describe the same running pair",
  );
  if (link.CORE_CONTRACT_VERSION)
    assert.equal(link.CORE_CONTRACT_VERSION, contractVersion);
  if (link.CORE_CONNECTOR_MODE)
    assert.equal(link.CORE_CONNECTOR_MODE, connectorMode);
  const connector = {
    ...link,
    CORE_CONTRACT_VERSION: contractVersion,
    CORE_CONNECTOR_MODE: connectorMode,
  };
  assert.match(connector.CORE_CONNECTOR_TOKEN || "", /^[a-f0-9]{64}$/);
  assert.ok(
    connector.CORE_CONNECTOR_TOKEN === coreRuntime.CORE_CONNECTOR_TOKEN &&
      connector.CORE_CONNECTOR_TOKEN === appRuntime.CORE_CONNECTOR_TOKEN,
    "Connector credentials must match the running pair",
  );
  const authPort = hostPort(coreProject, "keycloak", "8080/tcp", coreDirectory);
  assert.equal(appRuntime.OIDC_ISSUER, coreRuntime.OIDC_ISSUER);
  assert.equal(
    coreRuntime.OIDC_ISSUER,
    `http://localhost:${authPort}/realms/sirocco`,
  );
  const baseEnv = readLocalEnv(root, {});
  const coreEnv = {
    ...readLocalEnv(coreDirectory, {}),
    COMPOSE_PROJECT_NAME: coreProject,
    SIROCCO_WEB_PORT: hostPort(
      coreProject,
      "gateway",
      "9080/tcp",
      coreDirectory,
    ),
    SIROCCO_AUTH_PORT: authPort,
  };
  const appEnv = {
    ...baseEnv,
    SIROCCO_G01_APPROVAL_LIMITS_JSON:
      appRuntime.SIROCCO_G01_APPROVAL_LIMITS_JSON || "",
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
    core: runningServices(coreOptions),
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
    stopWriters(coreProject, services.core, coreOptions);
    const volume = inspectVolume("seaweedfs", "/data", {
      ...coreOptions,
    });
    const manifest = {
      format: splitFormat,
      connector: {
        contractVersion,
        mode: connectorMode,
        clientId: connector.CORE_CONNECTOR_CLIENT_ID || null,
      },
      source,
      coreSource,
      coreVersion,
      sourceDirty: false,
      version: JSON.parse(await readFile(join(root, "package.json"), "utf8"))
        .version,
      createdAt: new Date().toISOString(),
      projects: { core: coreProject, app: appProject },
      urls,
      databases: {
        core: databaseInventory(coreOptions),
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
          {
            project,
            cwd: role === "core" ? coreDirectory : root,
            output: join(data, `${role}-${db}.dump`),
          },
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
    await writeFile(join(data, "connector.env"), serialize(connector), {
      mode: 0o600,
    });
    for (const name of ["realm.json", "s3.json"]) {
      await copyFile(
        join(coreDirectory, "infra/generated", name),
        join(data, name),
      );
      await copyFile(
        join(root, "infra/generated", name),
        join(data, `app-${name}`),
      );
    }
    await copyFile(packageFile, join(data, "core-package.tgz"));
    run("git", ["bundle", "create", join(data, "source.bundle"), "HEAD"]);
    run(
      "git",
      ["bundle", "create", join(data, "core-source.bundle"), "HEAD"],
      coreOptions,
    );
    for (const member of splitMembers.filter(
      (name) => name !== "manifest.json",
    ))
      manifest.hashes[member] = await sha256(join(data, member));
    await writeFile(
      join(data, "manifest.json"),
      JSON.stringify(manifest, null, 2),
      { mode: 0o600 },
    );
    await startPair(coreProject, appProject, services, urls, { coreDirectory });
    paused = false;
    const tar = join(work, "snapshot.tar");
    run("tar", ["-cf", tar, "-C", data, ...splitMembers]);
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
      if (paused)
        await startPair(coreProject, appProject, services, urls, {
          coreDirectory,
        });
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
const deployment = (mode, args, options, split) =>
  compose(
    [
      "-f",
      "compose.yaml",
      ...(mode === "core" && split
        ? []
        : [
            "-f",
            mode === "core" ? "compose.core.yaml" : "compose.connected.yaml",
          ]),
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
  { networkConfig } = {},
) {
  projects(coreProject, appProject);
  const subnets = networkConfig
    ? JSON.parse(await readFile(networkConfig, "utf8"))
    : null;
  if (subnets) {
    assert.deepEqual(Object.keys(subnets).sort(), ["app", "core", "link"]);
    for (const subnet of Object.values(subnets)) {
      const address = typeof subnet === "string" ? subnet.split("/")[0] : "";
      assert.ok(
        isIPv4(address) && address.endsWith(".0") && subnet === address + "/24",
        "Each restore network must be a distinct IPv4 /24 subnet",
      );
    }
    assert.equal(new Set(Object.values(subnets)).size, 3);
  }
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
    const manifest = JSON.parse(run("tar", ["-xOf", tar, "manifest.json"]));
    const split = manifest.format === splitFormat;
    assert.ok(
      split || manifest.format === "sirocco-connected-pair-1",
      "Unknown pair backup format",
    );
    const members = split ? splitMembers : legacyMembers;
    assert.deepEqual(
      run("tar", ["-tf", tar]).trim().split(/\r?\n/).sort(),
      [...members].sort(),
      "Unexpected pair backup members",
    );
    await mkdir(data);
    for (const member of members)
      run("tar", ["-xOf", tar, member], { output: join(data, member) });
    assert.equal(manifest.sourceDirty, false);
    assert.match(manifest.source, /^[a-f0-9]{40}$/);
    if (split) {
      assert.match(manifest.coreSource, /^[a-f0-9]{40}$/);
      assert.match(manifest.coreVersion, /^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/i);
    }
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
    const coreDirectory = split ? join(target, ".local/core-source") : target;
    if (split) {
      privateDirectory(coreDirectory);
      run("git", ["init", coreDirectory]);
      run("git", [
        "-C",
        coreDirectory,
        "fetch",
        "--no-tags",
        join(data, "core-source.bundle"),
        "HEAD",
      ]);
      run("git", ["-C", coreDirectory, "reset", "--hard", manifest.coreSource]);
      privateDirectory(join(target, "vendor"));
      await copyFile(
        join(data, "core-package.tgz"),
        join(target, packagePath(manifest.coreVersion)),
      );
      privateDirectory(join(coreDirectory, "infra/generated"));
      privateDirectory(join(coreDirectory, ".local"));
    }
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
    if (subnets) {
      const network = (subnet) => ({ ipam: { config: [{ subnet }] } });
      const writeOverride = (directory, networks) =>
        writeFile(
          join(directory, ".local/compose.override.json"),
          JSON.stringify({ networks }, null, 2),
          { mode: 0o600, flag: "wx" },
        );
      if (split) {
        await writeOverride(coreDirectory, {
          core: network(subnets.core),
          "core-link": network(subnets.link),
        });
        await writeOverride(target, { core: network(subnets.app) });
      } else {
        throw new Error("Separate restore subnets require a two-repo backup");
      }
    }
    if (split) {
      await writeFile(join(coreDirectory, ".env"), serialize(coreEnv), {
        mode: 0o600,
      });
      await writeFile(
        join(coreDirectory, ".local/core-connector.env"),
        serialize(connector),
        { mode: 0o600 },
      );
    }
    for (const name of ["realm.json", "s3.json"]) {
      const coreConfig = join(coreDirectory, "infra/generated", name);
      await copyFile(join(data, name), coreConfig);
      await chmod(coreConfig, 0o644);
      if (split) {
        const appConfig = join(target, "infra/generated", name);
        await copyFile(join(data, `app-${name}`), appConfig);
        await chmod(appConfig, 0o644);
      }
    }
    const options = (role) => ({
      cwd: role === "core" ? coreDirectory : target,
      project: role === "core" ? coreProject : appProject,
      env: {
        ...process.env,
        ...(role === "core" ? coreEnv : appEnv),
        ...connector,
        SIROCCO_SOURCE_REVISION:
          role === "core" && split ? manifest.coreSource : manifest.source,
        SIROCCO_APP_VERSION:
          role === "core" && split ? manifest.coreVersion : manifest.version,
      },
      timeout: 1200000,
    });
    for (const role of ["core", "app"]) {
      deployment(
        role,
        ["up", "-d", "--wait", "postgres"],
        options(role),
        split,
      );
      initialized = true;
      // Image khởi động máy chủ chỉ dùng socket khi khởi tạo volume mới.
      // Chờ máy chủ chính sẵn sàng trước khi khôi phục database.
      deployment(
        role,
        [
          "exec",
          "-T",
          "postgres",
          "sh",
          "-eu",
          "-c",
          `for attempt in $(seq 1 60); do
  if pg_isready -q -h 127.0.0.1 -U postgres; then
    exit 0
  fi
  sleep 1
done
echo "PostgreSQL did not accept TCP connections before restore" >&2
exit 1`,
        ],
        options(role),
        split,
      );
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
      split,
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
      ...(split ? { coreSource: manifest.coreSource } : {}),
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
      split,
    );
    await waitReady(urls.core);
    deployment(
      "app",
      ["up", "-d", "--build", "--wait", "--wait-timeout", "480"],
      options("app"),
      split,
    );
    await waitReady(urls.app);
    report.applicationReady = true;
    await writeFile(reportPath, JSON.stringify(report, null, 2), {
      mode: 0o600,
    });
    console.log(
      "Restored pair ready. Both database sets and object volume matched before starting writers.",
    );
    return { manifest, report, target, coreDirectory, coreProject, appProject };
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
      undefined,
      {
        coreDirectory:
          option("--core-directory") || process.env.SIROCCO_CORE_DIRECTORY,
      },
    );
  else if (action === "restore" && option("--input") && option("--target"))
    await restorePair(
      resolve(option("--input")),
      resolve(option("--target")),
      core,
      app,
      undefined,
      { networkConfig: option("--network-config") },
    );
  else
    throw new Error(
      "Use create --core-directory CORE_CHECKOUT --core-project CORE --app-project APP [--output PATH], or restore --input BACKUP --target NEW_DIRECTORY --core-project NEW_CORE --app-project NEW_APP [--network-config FILE]",
    );
}
