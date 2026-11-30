// SPDX-License-Identifier: Apache-2.0
import type pg from "pg";
import { sourceRooms, sourceVenues } from "./siu-rooms.generated.js";

export async function roomSourceMigration(db: pg.PoolClient) {
  if (
    (await db.query("SELECT 1 FROM schema_migrations WHERE version=27"))
      .rowCount
  )
    return;
  await db.query(`
    ALTER TABLE room_details ALTER COLUMN unit_id DROP NOT NULL,
      ALTER COLUMN floor DROP NOT NULL, ALTER COLUMN kind DROP NOT NULL,
      ALTER COLUMN capacity DROP NOT NULL, ALTER COLUMN accessible DROP NOT NULL,
      ALTER COLUMN accessible DROP DEFAULT;
    ALTER TABLE room_details DROP CONSTRAINT room_details_floor_check;
    ALTER TABLE room_details ADD CONSTRAINT room_details_floor_check CHECK(floor BETWEEN -1 AND 49);
    ALTER TABLE room_details ADD COLUMN floor_label text;
    ALTER TABLE cases ADD COLUMN equipment_type text CHECK(equipment_type IN ('AC','PROJECTOR','PC_AUDIO'));
    CREATE TABLE room_source_versions(source text PRIMARY KEY, checksum text NOT NULL);
    INSERT INTO schema_migrations(version) VALUES(27);
  `);
}

// Called at startup only for SIU, and after SIU demo configuration. Never deletes
// existing rooms/assets or changes operational history. Same lock as CSV imports.
export async function syncSiuRooms(pool: pg.Pool) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(731043)");
    const profile = (
      await db.query("SELECT branding FROM institution_profile WHERE id")
    ).rows[0];
    if (profile?.branding?.code !== "siu") {
      await db.query("COMMIT");
      return;
    }
    const { createHash } = await import("node:crypto");
    const checksum = createHash("sha256")
      .update(JSON.stringify({ sourceRooms, sourceVenues }))
      .digest("hex");
    if (
      (
        await db.query(
          "SELECT 1 FROM room_source_versions WHERE source='room.txt' AND checksum=$1",
          [checksum],
        )
      ).rowCount
    ) {
      await db.query("COMMIT");
      return;
    }
    // Retain removed rooms for history, but keep them out of the source-only UI.
    await db.query(
      `UPDATE room_details SET provenance=provenance || '{"source":"room.txt:archived"}'::jsonb
       WHERE provenance->>'source'='room.txt' AND NOT (code=ANY($1::text[]))`,
      [sourceRooms.map((row) => row.roomId)],
    );
    for (const building of new Set(sourceRooms.map((r) => r.building))) {
      const rows = sourceRooms.filter((r) => r.building === building);
      const id = "SIU-" + rows[0]!.roomId.slice(0, 3);
      const floors = [
        ...new Set(
          [...rows, ...sourceVenues.filter((v) => v.building === building)].map(
            (r) => r.floor,
          ),
        ),
      ];
      await db.query(
        "INSERT INTO campus_sites(id,name,address) VALUES('SIU-THAODIEN','SIU Thảo Điền','') ON CONFLICT DO NOTHING",
      );
      await db.query(
        `INSERT INTO campus_buildings(id,campus_id,name,floors,provenance) VALUES($1,'SIU-THAODIEN',$2,$3,$4)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,floors=excluded.floors,active=true,provenance=campus_buildings.provenance || excluded.provenance`,
        [
          id,
          building,
          floors.length,
          JSON.stringify({
            roomSource: "room.txt",
            floorLabel: floors.length + " tầng",
            floors,
            venues: sourceVenues.filter((v) => v.building === building),
          }),
        ],
      );
    }
    for (const row of sourceRooms) {
      const alias = (
        await db.query(
          "SELECT room_id FROM campus_room_aliases WHERE display_code=$1",
          [row.roomId],
        )
      ).rows[0];
      const id = alias?.room_id || row.roomId;
      if (
        id !== row.roomId &&
        (await db.query("SELECT 1 FROM rooms WHERE id=$1", [row.roomId]))
          .rowCount
      )
        throw Error("ROOM_ALIAS_CONFLICT: " + row.roomId);
      // A code-only source must never overwrite a name later supplied by admin.
      await db.query(
        `INSERT INTO rooms(id,name,building) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE
        SET name=CASE WHEN $4 THEN rooms.name ELSE excluded.name END,building=excluded.building`,
        [id, row.roomName, row.building, row.roomName === row.roomId],
      );
      const floor = /^\d+$/.test(row.floor)
        ? Number(row.floor)
        : /^trệt$/iu.test(row.floor)
          ? 0
          : /^hầm$/iu.test(row.floor)
            ? -1
            : null;
      await db.query(
        `INSERT INTO room_details(room_id,building_id,floor,floor_label,code,provenance)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(room_id) DO UPDATE SET building_id=excluded.building_id,
        floor=excluded.floor,floor_label=excluded.floor_label,code=excluded.code,provenance=room_details.provenance || excluded.provenance`,
        [
          id,
          "SIU-" + row.roomId.slice(0, 3),
          floor,
          row.floor,
          row.roomId,
          JSON.stringify({
            source: "room.txt",
            sourceLine: row.sourceLine,
            basis: "user-supplied",
            sourceFields: ["code", "name", "building", "floor"],
          }),
        ],
      );
    }
    await db.query(
      "INSERT INTO room_source_versions VALUES('room.txt',$1) ON CONFLICT(source) DO UPDATE SET checksum=excluded.checksum",
      [checksum],
    );
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
