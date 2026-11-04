// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import express from "express";
import { createApp, type AppOptions } from "./app.js";
import { g01Router } from "./g01.js";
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

type SchoolOpsOptions = AppOptions & {
  g01DefinitionId?: () => string | undefined;
};

export function createSchoolOpsApp(options: SchoolOpsOptions) {
  const { pool, workflow, store } = options;
  const business = express.Router();
  business.use("/packs", packsRouter(pool, workflow));
  business.use("/g03", safetyRouter(pool));
  business.use("/g02", environmentRouter(pool, workflow, store));
  for (const packId of ["g02", "g03"] as const) {
    business.use(
      `/${packId}`,
      g01Router({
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
    g01Router({
      pool,
      workflow,
      definitionId: options.g01DefinitionId || (() => undefined),
      store,
    }),
  );
  return createApp({ ...options, business, webClientId: "schoolops-web", largeJsonPrefixes: ["/api/packs"] });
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
