// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { pool } from "./db.js";
const result = await pool.query(
  "SELECT 1 FROM worker_heartbeat WHERE id=$1 AND last_seen>now()-interval '20 seconds'",
  [process.env.SIROCCO_RUNTIME_MODE === "core" ? "core-files" : "phase3"],
);
await pool.end();
process.exit(result.rowCount ? 0 : 1);
