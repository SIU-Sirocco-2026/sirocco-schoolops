// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { createHash } from "node:crypto";
import type pg from "pg";
import { createCaseRecord } from "./case-create.js";
import { canonical, type PackRevision } from "./packs.js";

// Queue ownership belongs to SchoolOps. No workflow/network calls while ingesting raw data.
// Lock sources before episodes, matching the ingest transaction's lock order.
export async function routeEnvironmentEpisode(
  pool: pg.Pool,
  episodeId?: string,
) {
  const db = await pool.connect();
  let pendingId: string | undefined;
  try {
    await db.query("BEGIN");
    const source = (
      await db.query(
        `SELECT s.* FROM environment_sources s WHERE s.enabled AND EXISTS (
        SELECT 1 FROM environment_episodes e WHERE e.source_id=s.id AND e.routing_status='pending'
          AND ($1::uuid IS NULL OR e.id=$1)
          AND ($1::uuid IS NOT NULL OR e.next_routing_attempt_at<=now())
      ) ORDER BY s.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED`,
        [episodeId || null],
      )
    ).rows[0];
    if (!source) {
      await db.query("COMMIT");
      return null;
    }
    const episode = (
      await db.query(
        `SELECT * FROM environment_episodes WHERE source_id=$1 AND routing_status='pending'
        AND ($2::uuid IS NULL OR id=$2) AND ($2::uuid IS NOT NULL OR next_routing_attempt_at<=now())
        ORDER BY created_at,id LIMIT 1 FOR UPDATE`,
        [source.id, episodeId || null],
      )
    ).rows[0];
    if (!episode) {
      await db.query("COMMIT");
      return null;
    }
    pendingId = episode.id;
    const officer = await db.query(
      "SELECT subject_id FROM memberships WHERE subject_id=$1 AND enabled AND 'environment_officer'=ANY(roles) FOR SHARE",
      [source.officer_id],
    );
    if (!officer.rowCount) {
      await db.query(
        "UPDATE environment_episodes SET routing_attempts=routing_attempts+1,routing_error='NO_ENVIRONMENT_OFFICER',next_routing_attempt_at=now()+interval '10 seconds' WHERE id=$1",
        [episode.id],
      );
      await db.query("COMMIT");
      return null;
    }
    // Use the detection revision, even if a different pack was activated while waiting.
    const pack = (
      await db.query<PackRevision>("SELECT * FROM pack_revisions WHERE id=$1", [
        episode.rule_revision_id,
      ])
    ).rows[0];
    if (!pack || pack.pack_id !== "g02")
      throw new Error("Pinned G02 revision unavailable");
    const rule = episode.rule_snapshot;
    const payload = {
      title: "Cảnh báo PM2.5 " + source.station_id,
      roomId: source.room_id,
      assetId: null,
      description:
        "Nguồn " +
        source.name +
        "; dữ liệu phát lại. Quy tắc " +
        rule.version +
        ": " +
        rule.openConsecutive +
        " số đo liên tiếp > " +
        rule.threshold +
        " ug/m3. Ngưỡng minh họa, không phải khuyến cáo sức khỏe.",
    };
    const created = await createCaseRecord(db, {
      payload,
      pack,
      reporterId: episode.reporter_id,
      actorId: episode.reporter_id,
      coordinatorId: source.officer_id,
      technicianId: source.officer_id,
      key: episode.id,
      hash: createHash("sha256").update(canonical(payload)).digest("hex"),
    });
    if (!created)
      throw new Error("Episode case collision requires operator review");
    await db.query(
      "UPDATE environment_episodes SET case_id=$2,routing_status='ready',routing_attempts=routing_attempts+1,routing_error=NULL WHERE id=$1",
      [episode.id, created.row.id],
    );
    await db.query("COMMIT");
    return {
      episodeId: episode.id as string,
      caseId: created.row.id as string,
      commandId: created.commandId,
    };
  } catch (error) {
    await db.query("ROLLBACK");
    if (!pendingId) throw error;
    // A failed routing attempt cannot roll back the already committed input/episode.
    // Do not persist low-level exception text that might contain configuration details.
    await db.query(
      "UPDATE environment_episodes SET routing_attempts=routing_attempts+1,routing_error='ROUTING_RETRY',next_routing_attempt_at=now()+interval '10 seconds' WHERE id=$1 AND routing_status='pending'",
      [pendingId],
    );
    return null;
  } finally {
    db.release();
  }
}

export function sourceFreshness(
  lastReceivedAt: string | Date | null,
  staleAfterSeconds: number,
  now = Date.now(),
): "unknown" | "fresh" | "stale" {
  if (!lastReceivedAt) return "unknown";
  const received = new Date(lastReceivedAt).getTime();
  if (
    !Number.isFinite(received) ||
    received > now ||
    !Number.isFinite(staleAfterSeconds) ||
    staleAfterSeconds < 1
  )
    return "unknown";
  return now - received >= staleAfterSeconds * 1000 ? "stale" : "fresh";
}
