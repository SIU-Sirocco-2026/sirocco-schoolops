// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
export {
  CoreConnectorClient as CoreConnection,
  CoreConnectorError,
} from "@sirocco/core/connector-client";
export { RemoteFlowable as RemoteWorkflow } from "@sirocco/core/connector-workflow-client";
export {
  RemoteEvidenceStore as RemoteObjectStore,
  RemoteVirusScanner as RemoteScanner,
} from "@sirocco/core/connector-evidence-client";
