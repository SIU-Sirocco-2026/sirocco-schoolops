// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { migrate as migrateCore } from "@sirocco/core/db";
import { migrateSchoolOps } from "./schoolops-db.js";
import { pool } from "@sirocco/core/db";
export { pool, demoUsers, technicianId } from "@sirocco/core/db";

// Bound queueing without failing bursts of reporters at Core's 5-second default.
// Configure before the first connection; migrations and workers share this pool.
const poolWait = Number(process.env.SCHOOLOPS_DB_POOL_WAIT_MS ?? 15000);
if (!Number.isInteger(poolWait) || poolWait < 1000 || poolWait > 60000)
  throw new Error("SCHOOLOPS_DB_POOL_WAIT_MS must be an integer from 1000 to 60000");
pool.options.connectionTimeoutMillis = poolWait;

export async function migrate() {
  await migrateCore({ configure: migrateSchoolOps });
}
