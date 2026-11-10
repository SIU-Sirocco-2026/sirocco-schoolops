// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { readFile, writeFile, access } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { root, privateDirectory, run } from "./ops-lib.mjs";
import { parseLocalEnv, localUrls } from "./local-config.mjs";

const source = process.argv[2] && resolve(process.argv[2]);
const resume = process.argv[3] === "--resume";
if (!source || source === root)
  throw new Error("Use pnpm demo:connect:init PATH_TO_CORE_CHECKOUT");
const core = parseLocalEnv(await readFile(join(source, ".env"), "utf8"));
const connector = parseLocalEnv(
  await readFile(join(source, ".local/core-connector.env"), "utf8"),
);
if (
  !/^[a-f0-9]{48}$/.test(core.DEMO_PASSWORD || "") ||
  !/^[a-f0-9]{64}$/.test(connector.CORE_CONNECTOR_TOKEN || "") ||
  !/^sirocco-core-link-[a-f0-9]{10}$/.test(connector.SIROCCO_CORE_NETWORK || "")
) {
  throw new Error("Initialize the Core demo and connector first.");
}
const project = process.env.COMPOSE_PROJECT_NAME || "schoolops-connected";
const urls = localUrls({
  COMPOSE_PROJECT_NAME: project,
  SIROCCO_WEB_PORT: core.SIROCCO_APP_WEB_PORT,
  SIROCCO_AUTH_PORT: core.SIROCCO_AUTH_PORT,
});
if (
  !core.SIROCCO_APP_WEB_PORT ||
  urls.webPort === localUrls(core).webPort ||
  project === core.COMPOSE_PROJECT_NAME
) {
  throw new Error(
    "Choose distinct Core/SchoolOps projects and initialize Core with SIROCCO_APP_WEB_PORT.",
  );
}
const envPath = join(root, ".env");
const linkPath = join(root, ".local/core-connector.env");
if (!resume)
  for (const path of [
    envPath,
    linkPath,
    join(root, "infra/generated/realm.json"),
    join(root, "infra/generated/s3.json"),
  ]) {
    try {
      await access(path);
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    throw new Error(
      "Connect using a fresh SchoolOps checkout. Existing local configuration was found.",
    );
  }
privateDirectory(dirname(linkPath));
const prior = resume
  ? await readFile(envPath, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
    })
  : undefined;
if (prior) {
  const local = parseLocalEnv(prior);
  if (
    local.COMPOSE_PROJECT_NAME !== project ||
    local.SIROCCO_WEB_PORT !== String(urls.webPort) ||
    local.SIROCCO_AUTH_PORT !== String(urls.authPort) ||
    local.DEMO_PASSWORD !== core.DEMO_PASSWORD
  )
    throw new Error("Cấu hình SchoolOps đang thuộc môi trường khác.");
} else
  await writeFile(
    envPath,
    [
      `COMPOSE_PROJECT_NAME=${project}`,
      `SIROCCO_WEB_PORT=${urls.webPort}`,
      `SIROCCO_AUTH_PORT=${urls.authPort}`,
      `DEMO_PASSWORD=${core.DEMO_PASSWORD}`,
      "",
    ].join("\n"),
    { flag: "wx", mode: 0o600 },
  );
run(process.execPath, ["scripts/init.mjs"], {
  env: {
    ...process.env,
    COMPOSE_PROJECT_NAME: project,
    SIROCCO_WEB_PORT: String(urls.webPort),
    SIROCCO_AUTH_PORT: String(urls.authPort),
  },
});
const priorLink = resume
  ? await readFile(linkPath, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
    })
  : undefined;
if (priorLink) {
  const local = parseLocalEnv(priorLink);
  if (Object.keys(connector).some((key) => local[key] !== connector[key]))
    throw new Error("Cấu hình kết nối hiện có khác Core.");
} else
  await writeFile(
    linkPath,
    [
      `CORE_CONNECTOR_TOKEN=${connector.CORE_CONNECTOR_TOKEN}`,
      `SIROCCO_CORE_NETWORK=${connector.SIROCCO_CORE_NETWORK}`,
      `CORE_CONTRACT_VERSION=${connector.CORE_CONTRACT_VERSION ?? "1.0"}`,
      `CORE_CONNECTOR_MODE=${connector.CORE_CONNECTOR_MODE ?? "legacy"}`,
      `CORE_CONNECTOR_CLIENT_ID=${connector.CORE_CONNECTOR_CLIENT_ID ?? "schoolops"}`,
      "",
    ].join("\n"),
    { flag: "wx", mode: 0o600 },
  );
console.log(`SchoolOps: ${urls.webOrigin}; Core Identity: ${urls.authOrigin}.`);
