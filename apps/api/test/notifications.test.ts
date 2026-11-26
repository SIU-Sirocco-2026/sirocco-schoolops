// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  notificationConfig,
  notificationRetryDelay,
  claimNotifications,
} from "../src/notifications.js";

test("notification configuration rejects invalid flags, unbounded retries and invalid timing", () => {
  for (const env of [
    { NOTIFICATION_WORKER_ENABLED: "0" },
    { NOTIFICATION_MAX_ATTEMPTS: "0" },
    { NOTIFICATION_MAX_ATTEMPTS: "21" },
    { NOTIFICATION_BATCH_SIZE: "101" },
    { NOTIFICATION_LEASE_MS: "0" },
    { NOTIFICATION_POLL_MS: "NaN" },
    { NOTIFICATION_JITTER_MS: "-1" },
    { NOTIFICATION_BASE_DELAY_MS: "2000", NOTIFICATION_MAX_DELAY_MS: "1000" },
  ])
    assert.throws(() => notificationConfig(env));
});
test("notification retry is exponential with bounded jitter including at the cap", () => {
  const config = notificationConfig({});
  assert.equal(
    notificationRetryDelay(1, config, () => 0),
    1000,
  );
  assert.equal(
    notificationRetryDelay(2, config, () => 0),
    2000,
  );
  assert.equal(
    notificationRetryDelay(2, config, () => 0.5),
    2250,
  );
  assert.equal(
    notificationRetryDelay(30, config, () => 1),
    60000,
  );
});
test("disabling notification worker or channel never claims or deletes an intent", async () => {
  const pool = {
    query() {
      throw Error("must not access persistence");
    },
  } as any;
  for (const env of [
    { NOTIFICATION_WORKER_ENABLED: "false" },
    { NOTIFICATION_IN_APP_ENABLED: "false" },
  ])
    assert.deepEqual(
      await claimNotifications(pool, notificationConfig(env)),
      [],
    );
});
