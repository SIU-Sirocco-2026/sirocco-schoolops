// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from "node:fs";

const schoolOpsVersion = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version as string;

export async function runtimeVersion(
  coreUrl = process.env.CORE_API_URL,
  fetchConfig: typeof fetch = fetch,
) {
  const schoolops = {
    version: schoolOpsVersion,
    sourceRevision: process.env.APP_SOURCE_REVISION || "unknown",
  };
  if (!coreUrl) return { schoolops, core: { status: "unconfigured" as const } };
  try {
    const response = await fetchConfig(new URL("/api/config", coreUrl), {
      signal: AbortSignal.timeout(4000),
      redirect: "error",
    });
    if (!response.ok) throw new Error("Core unavailable");
    const config = await response.json();
    if (
      config.runtime !== "core" ||
      typeof config.version !== "string" ||
      !config.version.trim()
    )
      throw new Error("Invalid Core metadata");
    return {
      schoolops,
      core: {
        status: "connected" as const,
        version: config.version,
        sourceRevision:
          typeof config.sourceRevision === "string"
            ? config.sourceRevision
            : "unknown",
      },
    };
  } catch {
    return { schoolops, core: { status: "unavailable" as const } };
  }
}
