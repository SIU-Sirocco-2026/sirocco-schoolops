// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { CoreConnection, CoreConnectorError } from "./remote-core.js";
export function configuredCoreConnection(
  environment: Record<string, string | undefined> = process.env,
) {
  if (!environment.CORE_API_URL) return undefined;
  const contractVersion = environment.CORE_CONTRACT_VERSION ?? "1.0";
  if (contractVersion !== "1.0" && contractVersion !== "2.0")
    throw new CoreConnectorError(
      "CONNECTOR_CONFIGURATION",
      "Unsupported CORE_CONTRACT_VERSION",
    );
  return new CoreConnection(
    environment.CORE_API_URL,
    environment.CORE_CONNECTOR_TOKEN ?? "",
    { contractVersion },
  );
}
