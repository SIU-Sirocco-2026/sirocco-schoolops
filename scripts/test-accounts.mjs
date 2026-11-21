// SPDX-License-Identifier: Apache-2.0
import { runPostgresTest } from "./test-postgres.mjs";
await runPostgresTest({ database: "schoolops_business_tests_accounts", envName: "ACCOUNT_TEST_DATABASE_URL", testFile: "test/account-admin.integration.test.ts", reportName: "account-admin" });
