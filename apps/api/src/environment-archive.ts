// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import type pg from "pg";
import { HttpError } from "./errors.js";
import { canonical } from "./packs.js";
import { checksum, type EvidenceStore } from "./storage.js";
import { scanQuarantinedObject } from "./scan-object.js";
import type { VirusScanner } from "./scanner.js";

type ObservationPayload = {
  id: string;
  raw: unknown;
  request_hash: string;
  raw_archive_key: string | null;
};

export function environmentArchiveAge(
  value = process.env.SIROCCO_G02_ARCHIVE_AFTER_HOURS,
) {
  if (value === undefined) return 30 * 24;
  const hours = Number(value);
  if (!/^\d+$/.test(value) || hours < 1 || hours > 87600) {
    throw new Error(
      "SIROCCO_G02_ARCHIVE_AFTER_HOURS must be a whole number from 1 to 87600",
    );
  }
  return hours;
}

export async function archiveNextObservation(
  pool: pg.Pool,
  store: EvidenceStore,
  scanner: VirusScanner,
  ageHours: number,
) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const {
      rows: [row],
    } = await db.query<ObservationPayload>(
      `
      SELECT id, raw, request_hash, raw_archive_key
      FROM environment_observations
      WHERE raw_archive_key IS NULL AND quality IN ('valid', 'late')
        AND received_at < now() - make_interval(hours => $1::int)
        AND coalesce(archive_retry_at, '-infinity'::timestamptz) <= now()
      ORDER BY received_at, id
      LIMIT 1 FOR UPDATE SKIP LOCKED
    `,
      [ageHours],
    );
    if (row) {
      const payload = Buffer.from(canonical(row.raw));
      const key = `history/g02/${row.id}/${row.request_hash}.json`;
      try {
        if (checksum(payload) !== row.request_hash)
          throw new Error("Historical payload differs from ingest hash");
        await store.put(key, payload);
        const result = await scanQuarantinedObject(
          { object_key: key, checksum: row.request_hash, size: payload.length },
          store,
          scanner,
        );
        if (result.status !== "clean")
          throw new Error("Historical payload was not verified clean");
        const persisted = await store.get(key, true);
        if (!persisted.equals(payload))
          throw new Error("Historical copy differs from original payload");
      } catch {
        // Leave the authoritative bytes in PostgreSQL and move on to other rows.
        await db.query(
          "UPDATE environment_observations SET archive_retry_at=now()+interval '1 hour' WHERE id=$1",
          [row.id],
        );
        await db.query("COMMIT");
        console.warn(`G02 archive deferred for observation ${row.id}`);
        return;
      }
      await db.query(
        `
        UPDATE environment_observations
        SET raw=NULL, raw_archive_key=$2, raw_archived_at=now(), archive_retry_at=NULL
        WHERE id=$1
      `,
        [row.id, key],
      );
    }
    await db.query("COMMIT");
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}

export async function hydrateObservationPayloads<T extends ObservationPayload>(
  rows: T[],
  store?: EvidenceStore,
) {
  const hydrated: T[] = [];
  for (let offset = 0; offset < rows.length; offset += 4) {
    hydrated.push(
      ...(await Promise.all(
        rows.slice(offset, offset + 4).map(async (row) => {
          if (!row.raw_archive_key) return row;
          try {
            if (!store) throw new Error("Historical store unavailable");
            const payload = await store.get(row.raw_archive_key, true);
            if (checksum(payload) !== row.request_hash)
              throw new Error("Historical checksum mismatch");
            return { ...row, raw: JSON.parse(payload.toString("utf8")) };
          } catch {
            throw new HttpError(
              503,
              "HISTORY_UNAVAILABLE",
              "Chưa đọc được dữ liệu lịch sử. Vui lòng thử lại.",
            );
          }
        }),
      )),
    );
  }
  return hydrated;
}
