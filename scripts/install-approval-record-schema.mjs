// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { CoreConnection } from "../apps/api/dist/remote-core.js";
import { approvalRecordCollection, approvalRecordSchema } from "../apps/api/dist/approval-record-schema.js";

const { CORE_API_URL, CORE_CONNECTOR_TOKEN, CORE_CONNECTOR_CLIENT_ID = "schoolops" } = process.env;
if (!CORE_API_URL || !CORE_CONNECTOR_TOKEN) {
  throw new Error("Cần CORE_API_URL và credential cài schema của client SchoolOps.");
}
const core = new CoreConnection(CORE_API_URL, CORE_CONNECTOR_TOKEN, {
  contractVersion: "2.0",
  requiredCapabilities: ["records.schema.publish"],
});
await core.negotiate();
if (core.clientId !== CORE_CONNECTOR_CLIENT_ID) {
  throw new Error("Credential cài schema không thuộc client SchoolOps đã cấu hình.");
}
await core.request(`/records/schemas/${approvalRecordCollection}`, approvalRecordSchema);
console.log(`Đã xác nhận schema ${approvalRecordCollection} v${approvalRecordSchema.version} tại Core.`);
