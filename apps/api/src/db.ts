// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { migrate as migrateCore } from "@sirocco/core/db";
import { migrateSchoolOps } from "./schoolops-db.js";
export { pool, demoUsers, technicianId } from "@sirocco/core/db";

export async function migrate() {
  await migrateCore({ configure: migrateSchoolOps });
}
