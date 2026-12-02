// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import express from "express";
import { emailPreferencesRouter } from "./email-preferences.js";
import { operationsRouter } from "./operations.js";
import { accountAdminRouter } from "./account-admin.js";
import { campusRouter, institutionProfile } from "./campus.js";
import { readFileSync } from "node:fs";
import { createApp, type AppOptions } from "./app.js";
import { casesRouter } from "./cases.js";
import { safetyRouter } from "./safety.js";
import { assertPackOperational } from "./retired-packs.js";
import {
  packsRouter,
  bootstrapPacks,
  bootstrapSafetyPack,
} from "./packs.js";
import type { Flowable } from "./workflow.js";
import type pg from "pg";
import { enabledPacks, type PackId } from "./enabled-packs.js";
import { HttpError } from "./errors.js";
import { approvalRecordRouter, type ApprovalRecordService } from "./approval-record.js";
import { notificationInboxRouter, notificationOperatorRouter } from "./notification-http.js";

type SchoolOpsOptions = AppOptions & {
  g01DefinitionId?: () => string | undefined;
  approvalRecords?: ApprovalRecordService;
  enabledPacks?: readonly PackId[];
};
const schoolOpsVersion = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version as string;

export function createSchoolOpsApp(options: SchoolOpsOptions) {
  const { pool, workflow, store } = options;
  const business = express.Router();
  business.use("/me/email-preferences", emailPreferencesRouter(pool));
  business.use("/campus", campusRouter(pool));
  business.use("/operations", operationsRouter(pool));
  business.use("/admin/accounts", accountAdminRouter(pool, undefined, options.issuer));
  const enabled = (options.enabledPacks || enabledPacks()).filter((id) => id !== "g02");
  business.get("/schoolops/config", (_req, res) =>
    res.json({ enabledPacks: enabled, approvalRecordsEnabled: enabled.includes("g01") && Boolean(options.approvalRecords) }),
  );
  business.use("/g02", (_req, _res, next) => {
    try { assertPackOperational("g02"); } catch (error) { next(error); }
  });
  for (const id of ["g01", "g03"] as const) {
    if (!enabled.includes(id))
      business.use(`/${id}`, (_req, _res, next) =>
        next(
          new HttpError(
            404,
            "PACK_DISABLED",
            "Không gian này đang tạm tắt. Liên hệ người vận hành để mở lại.",
          ),
        ),
      );
  }
  business.use("/packs", packsRouter(pool, workflow));
  business.use("/g01", approvalRecordRouter(pool, options.approvalRecords));
  business.use("/g01/notifications", notificationInboxRouter(pool));
  business.use("/notification-operations", notificationOperatorRouter(pool));
  business.use("/g03", safetyRouter(pool));

  for (const packId of ["g03"] as const) {
    business.use(
      `/${packId}`,
      casesRouter({
        pool,
        workflow,
        definitionId: () => undefined,
        store,
        packId,
      }),
    );
  }
  business.use(
    "/g01",
    casesRouter({
      pool,
      workflow,
      definitionId: options.g01DefinitionId || (() => undefined),
      store,
    }),
  );
  const shell = express();
  shell.disable("x-powered-by");
  shell.get("/api/institution", async (_req, res) => {
    res.set({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    try {
      res.json(await institutionProfile(pool));
    } catch {
      res
        .status(503)
        .json({ message: "Chưa tải được thông tin cơ sở giáo dục." });
    }
  });
  shell.use(
    createApp({
      ...options,
      applicationVersion: options.applicationVersion || schoolOpsVersion,
      business,
      webClientId: "schoolops-web",
      largeJsonPrefixes: ["/api/packs"],
    }),
  );
  return shell;
}

export async function initializeSchoolOps(pool: pg.Pool, workflow: Flowable) {
  const g01 = await workflow.deploy(
    "/app/packs/g01/v1/workflow.bpmn20.xml",
    "sirocco-g01-v1-0-0",
  );
  await bootstrapPacks(pool, workflow, g01);
  await bootstrapSafetyPack(pool, workflow);
  return g01;
}
