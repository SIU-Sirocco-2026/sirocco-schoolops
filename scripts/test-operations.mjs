// SPDX-License-Identifier: Apache-2.0
import { runPostgresTest } from "./test-postgres.mjs";
await runPostgresTest({
  database: "schoolops_business_tests_operations",
  envName: "OPS_TEST_DATABASE_URL",
  testFile: "test/operations.integration.test.ts",
  reportName: "operations",
  mailpit: true,
});
