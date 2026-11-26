// SPDX-License-Identifier: Apache-2.0
import { runPostgresTest } from "./test-postgres.mjs";
await runPostgresTest({
  database: "schoolops_business_tests_rooms",
  envName: "ROOM_TEST_DATABASE_URL",
  testFile: "test/room-source.integration.test.ts",
  reportName: "concurrency",
});
