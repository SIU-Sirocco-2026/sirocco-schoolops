// SPDX-License-Identifier: Apache-2.0
import { runPostgresTest } from "./test-postgres.mjs";

await runPostgresTest({
  database: "schoolops_business_tests_notifications",
  envName: "NOTIFICATION_TEST_DATABASE_URL",
  testFiles: [
    "test/notifications.integration.test.ts",
    "test/notifications-workflow.integration.test.ts",
  ],
  reportName: "notifications",
});
