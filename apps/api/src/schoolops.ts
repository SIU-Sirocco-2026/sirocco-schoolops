// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import express from "express";
import { readFileSync } from "node:fs";
import { createApp, type AppOptions } from "./app.js";
import { casesRouter } from "./cases.js";
import { safetyRouter } from "./safety.js";
import { environmentRouter } from "./environment.js";
import {
  packsRouter,
  bootstrapPacks,
  bootstrapEnvironmentPack,
  bootstrapSafetyPack,
} from "./packs.js";
import type { Flowable } from "./workflow.js";
import type pg from "pg";
import { enabledPacks, type PackId } from "./enabled-packs.js";
import { HttpError } from "./errors.js";

type SchoolOpsOptions = AppOptions & {
  g01DefinitionId?: () => string | undefined;
  enabledPacks?: readonly PackId[];
};
const schoolOpsVersion = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version as string;

export function createSchoolOpsApp(options: SchoolOpsOptions) {
  const { pool, workflow, store } = options;
  const business = express.Router();
  const enabled = options.enabledPacks || enabledPacks();
  business.get("/schoolops/config", (_req, res) =>
    res.json({ enabledPacks: enabled }),
  );
  for (const id of ["g01", "g02", "g03"] as const) {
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
  business.use("/g03", safetyRouter(pool));
  business.use("/g02", environmentRouter(pool, workflow, store));
  for (const packId of ["g02", "g03"] as const) {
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
  return createApp({
    ...options,
    applicationVersion: options.applicationVersion || schoolOpsVersion,
    business,
    webClientId: "schoolops-web",
    largeJsonPrefixes: ["/api/packs"],
  });
}

export async function initializeSchoolOps(pool: pg.Pool, workflow: Flowable) {
  const g01 = await workflow.deploy(
    "/app/packs/g01/v1/workflow.bpmn20.xml",
    "sirocco-g01-v1-0-0",
  );
  await bootstrapPacks(pool, workflow, g01);
  await bootstrapEnvironmentPack(pool, workflow);
  await bootstrapSafetyPack(pool, workflow);
  return g01;
}
