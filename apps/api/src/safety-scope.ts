// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { z } from "zod";
import type pg from "pg";

export function usesSafetyTriage(adapter: string | undefined) {
  return adapter === "safety-v2" || adapter === "safety-v3";
}

export const physicalHazard = z.enum([
  "electrical",
  "fire_exit",
  "slip_fall",
  "structure",
  "other_physical",
]);
export const safetyIntake = z
  .object({ category: physicalHazard, immediate: z.boolean() })
  .strict();
export const safetyTriage = z
  .object({
    severity: z.enum(["routine", "priority", "urgent"]),
    containment: z.string().trim().min(5).max(2000),
    referred: z.boolean(),
  })
  .strict();
export type SafetyDetails = {
  intake: z.infer<typeof safetyIntake>;
  triage?: z.infer<typeof safetyTriage> & {
    actorId: string;
    recordedAt: string;
  };
};

export async function safetyScopeMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=15"))
      .rowCount
  )
    return;
  await db.query(`
    ALTER TABLE cases ADD COLUMN safety_details jsonb;
    CREATE TABLE restricted_case_notes(
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      case_id uuid NOT NULL REFERENCES cases(id),
      actor_id uuid NOT NULL REFERENCES memberships(subject_id),
      body text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX restricted_case_notes_case ON restricted_case_notes(case_id,id DESC);
    INSERT INTO schema_migrations(version) VALUES(15);
  `);
}
