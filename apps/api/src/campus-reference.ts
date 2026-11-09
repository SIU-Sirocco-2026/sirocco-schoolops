// SPDX-License-Identifier: Apache-2.0
import type pg from "pg";

export const referenceBatch = "an-phu-university-2026-v1";
// Explicit opt-in reference fixture. Never called by server startup/migration.
export async function seedCampusReference(pool: pg.Pool) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT pg_advisory_xact_lock(176202617)");
    if (
      (
        await db.query("SELECT 1 FROM reference_batches WHERE id=$1", [
          referenceBatch,
        ])
      ).rowCount
    ) {
      await db.query("COMMIT");
      return { alreadyApplied: true, batch: referenceBatch };
    }
    const mode = (
      await db.query(
        "SELECT data_mode FROM institution_profile WHERE id FOR UPDATE",
      )
    ).rows[0].data_mode;
    if (mode === "live") throw Error("Refusing to seed a live institution.");
    await db.query(
      "INSERT INTO reference_batches(id,description,provenance) VALUES($1,$2,$3)",
      [
        referenceBatch,
        "Đại học An Phú: trường giả định, dữ liệu vận hành tham chiếu",
        JSON.stringify({
          fictional: true,
          purpose:
            "University facilities reference scenarios; not evidence from a real university",
          version: 1,
          academicYear: "2026–2027",
          generatedAt: new Date().toISOString(),
          auditDates: "Actual import and action times; never backdated",
        }),
      ],
    );
    await db.query(
      "UPDATE institution_profile SET name='Đại học An Phú',short_name='Đại học An Phú',academic_year='2026–2027',term='Học kỳ I',data_mode='reference',revision=revision+1,updated_at=now() WHERE id",
    );
    const sites = [
      [
        "CENTRAL",
        "Cơ sở Trung tâm",
        "Khu đô thị An Phú, Thành phố Hồ Chí Minh (địa chỉ giả định)",
      ],
      [
        "SCIENCE",
        "Cơ sở Khoa học & Công nghệ",
        "Khu học thuật Bình An, Thành phố Hồ Chí Minh (địa chỉ giả định)",
      ],
    ];
    for (const x of sites)
      await db.query(
        "INSERT INTO campus_sites VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        x,
      );
    const units = [
      ["CNTT", "Khoa Công nghệ thông tin", "faculty"],
      ["KT", "Khoa Kỹ thuật", "faculty"],
      ["KTE", "Khoa Kinh tế", "faculty"],
      ["NN", "Khoa Ngoại ngữ", "faculty"],
      ["CSVC", "Phòng Quản trị cơ sở vật chất", "service"],
      ["TV", "Trung tâm Thư viện", "center"],
      ["AT", "Bộ phận An toàn trường học", "service"],
      ["MT", "Tổ Môi trường & Cảnh quan", "service"],
    ];
    for (const x of units)
      await db.query(
        "INSERT INTO campus_units(id,name,kind) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        x,
      );
    const categories = [
      ["PROJECTOR", "Thiết bị trình chiếu", 6, "Máy chiếu", 18500000],
      ["AC", "Điều hòa không khí", 3, "Điều hòa", 22000000],
      ["PC", "Máy tính & trạm thực hành", 6, "Máy tính", 16500000],
      ["LIGHT", "Chiếu sáng", 12, "Hệ đèn LED", 4200000],
      ["AUDIO", "Âm thanh giảng đường", 6, "Bộ âm thanh", 7800000],
      ["NETWORK", "Thiết bị mạng", 6, "Điểm truy cập Wi-Fi", 5600000],
      ["SAFETY", "Thiết bị an toàn", 3, "Bộ thiết bị báo cháy", 9600000],
      ["BENCH", "Thiết bị thực hành", 6, "Bàn thực hành điện", 38000000],
    ] as const;
    for (const c of categories)
      await db.query(
        "INSERT INTO asset_categories VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
        [c[0], c[1], c[2]],
      );
    const buildings = [
      ["A", "CENTRAL", "A · Giảng đường", "KTE"],
      ["B", "CENTRAL", "B · Khoa Công nghệ thông tin", "CNTT"],
      ["C", "CENTRAL", "C · Khoa Ngoại ngữ", "NN"],
      ["D", "CENTRAL", "D · Thư viện & Học liệu", "TV"],
      ["E", "SCIENCE", "E · Phòng thí nghiệm", "KT"],
      ["F", "SCIENCE", "F · Xưởng thực hành", "KT"],
      ["G", "SCIENCE", "G · Giảng đường liên khoa", "KT"],
      ["H", "SCIENCE", "H · Điều hành & Dịch vụ", "CSVC"],
    ];
    let roomCount = 0,
      assetCount = 0;
    for (let bi = 0; bi < buildings.length; bi++) {
      const [code, site, name, unit] = buildings[bi]!;
      await db.query(
        "INSERT INTO campus_buildings VALUES($1,$2,$3,4) ON CONFLICT DO NOTHING",
        [code, site, name],
      );
      for (let floor = 1; floor <= 4; floor++)
        for (let n = 1; n <= 3; n++) {
          const room = `${code}${floor}0${n}`;
          const kind =
            code === "D"
              ? "library"
              : code === "E" || (code === "B" && floor > 2)
                ? "lab"
                : code === "F"
                  ? "workshop"
                  : code === "H"
                    ? "office"
                    : "classroom";
          const label = {
            classroom: "Giảng đường",
            lab: "Phòng thí nghiệm",
            workshop: "Xưởng thực hành",
            library: "Phòng học liệu",
            office: "Phòng làm việc",
          }[kind];
          const capacity =
            kind === "classroom"
              ? [60, 80, 120][n - 1]
              : kind === "library"
                ? 64
                : kind === "office"
                  ? 12
                  : 32;
          await db.query(
            "INSERT INTO rooms(id,name,building) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET name=excluded.name,building=excluded.building",
            [room, `${label} ${room}`, name],
          );
          await db.query(
            "INSERT INTO room_details VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",
            [
              room,
              code,
              unit,
              floor - 1,
              kind,
              capacity,
              floor === 1 || code === "D",
            ],
          );
          roomCount++;
          const selection =
            kind === "classroom"
              ? ["PROJECTOR", "AC", "LIGHT", "AUDIO", "NETWORK"]
              : kind === "lab"
                ? ["PC", "AC", "LIGHT", "SAFETY", "NETWORK"]
                : kind === "workshop"
                  ? ["BENCH", "PC", "LIGHT", "SAFETY", "NETWORK"]
                  : ["PC", "AC", "LIGHT", "SAFETY", "NETWORK"];
          for (let i = 0; i < selection.length; i++) {
            const c = categories.find((c) => c[0] === selection[i])!,
              id = `${room}-${c[0]}`,
              index = assetCount++;
            await db.query(
              "INSERT INTO assets(id,room_id,name) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING",
              [id, room, `${c[3]} ${room}`],
            );
            const acquired = `${2021 + (index % 5)}-${String(1 + (index % 10)).padStart(2, "0")}-15`;
            const last = new Date();
            last.setUTCDate(last.getUTCDate() - 30 - (index % 170));
            const next = new Date(last);
            next.setUTCMonth(next.getUTCMonth() + c[2]);
            const state =
              index % 61 === 0
                ? "retired"
                : index % 37 === 0
                  ? "maintenance"
                  : index % 29 === 0
                    ? "limited"
                    : "operational";
            await db.query(
              "INSERT INTO asset_details(asset_id,inventory_code,category_id,unit_id,manufacturer,model,serial_number,acquired_on,warranty_until,commissioned_on,state,criticality,last_service_on,next_service_on,purchase_cost) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$8::date+interval '36 months',$8::date+7,$9,$10,$11,$12,$13) ON CONFLICT DO NOTHING",
              [
                id,
                `APU-${String(10000 + index)}`,
                c[0],
                unit,
                "Nhà cung cấp tham chiếu",
                `AP-${c[0]}-${1 + (index % 3)}`,
                `REF-APU-${String(10000 + index)}`,
                acquired,
                state,
                c[0] === "SAFETY" || kind === "lab" ? "high" : "normal",
                last.toISOString().slice(0, 10),
                next.toISOString().slice(0, 10),
                c[4],
              ],
            );
          }
        }
    }
    const staff = [
      ["reporter", "Đỗ Ngọc Linh", "CNTT", "Chuyên viên giáo vụ"],
      ["coordinator", "Trần Minh Phúc", "CSVC", "Điều phối cơ sở Trung tâm"],
      ["technician", "Nguyễn Hữu Nam", "CSVC", "Kỹ thuật điện & thiết bị"],
      ["approver", "Phạm Thu Hà", "CSVC", "Cán bộ nghiệm thu"],
      ["admin", "Lê Hoàng Anh", "CSVC", "Quản trị hệ thống"],
      [
        "safety_reporter",
        "Đặng Quỳnh Trang",
        "CNTT",
        "Chuyên viên phụ trách cơ sở",
      ],
      ["safety", "Bùi Đức Khánh", "AT", "Cán bộ an toàn"],
      [
        "safety_reviewer",
        "Trịnh Thanh Tùng",
        "AT",
        "Phụ trách nghiệm thu an toàn",
      ],
      [
        "technician_backup",
        "Hoàng Quốc Bảo",
        "CSVC",
        "Kỹ thuật mạng & phòng máy",
      ],
      [
        "coordinator_backup",
        "Phan Thảo Vy",
        "CSVC",
        "Điều phối cơ sở Khoa học",
      ],
      [
        "approver_backup",
        "Nguyễn Thị Hồng",
        "CSVC",
        "Cán bộ nghiệm thu cơ sở Khoa học",
      ],
    ];
    for (let i = 0; i < staff.length; i++) {
      const [username, name, unit, title] = staff[i]!;
      const row = (
        await db.query(
          "UPDATE memberships SET display_name=$2 WHERE username=$1 RETURNING subject_id",
          [username, name],
        )
      ).rows[0];
      if (row)
        await db.query(
          "INSERT INTO campus_staff VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
          [row.subject_id, `VC-${String(i + 1).padStart(3, "0")}`, unit, title],
        );
    }
    await db.query("COMMIT");
    return { batch: referenceBatch, rooms: roomCount, newAssets: assetCount };
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}
