// SPDX-License-Identifier: Apache-2.0
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function finishReference(
  database,
  output,
  batch,
  seeded,
  manifest,
) {
  const classified = database(`
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query("INSERT INTO reference_batches(id,description,provenance) VALUES('technical-before-campus-v1','Hồ sơ kiểm thử kỹ thuật trước dữ liệu đại học',$1) ON CONFLICT DO NOTHING", [JSON.stringify({kind:'technical',source:'Known automated fixture titles; workflow and audit times preserved'})]);
      const rows=(await db.query("UPDATE cases SET reference_batch_id='technical-before-campus-v1' WHERE reference_batch_id IS NULL AND (title LIKE 'Kiểm chứng %' OR title LIKE 'Kiểm trình duyệt v%' OR title ~ '^Máy chiếu A101 hỏng [0-9]{13}$' OR title LIKE 'Bản nháp điều hướng giả lập %' OR title LIKE 'Kiểm tra giao diện máy chiếu %' OR title LIKE 'Diễn tập Core tạm ngừng %' OR title='Kiểm tra schema được pin' OR title IN ('Demo A · Đèn phòng học chập chờn','Demo B · Máy chiếu cần dự toán','Demo C · Máy tính cần đổi người xử lý')) RETURNING id,code")).rows;
      for(const row of rows) await db.query("INSERT INTO campus_events(actor_id,entity_type,entity_id,previous_value,next_value,reason) SELECT subject_id,'case_dataset',$1,'{}',$2,'Phân loại hồ sơ kiểm thử đã xác định; giữ nguyên workflow' FROM memberships WHERE username='admin'",[row.id,JSON.stringify({batch:'technical-before-campus-v1'})]);
      await db.query('COMMIT'); console.log(JSON.stringify(rows));
    } catch(e) {await db.query('ROLLBACK');throw e;} finally {db.release();}
  `);
  const archived = database(`
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      const rows=(await db.query("UPDATE cases SET archived_at=now(),archive_reason='Hồ sơ kiểm thử tự động đã đóng; giữ để đối chiếu kỹ thuật',revision=revision+1 WHERE archived_at IS NULL AND reference_batch_id='technical-before-campus-v1' AND status='closed' RETURNING id,code")).rows;
      for(const row of rows) await db.query("INSERT INTO campus_events(actor_id,entity_type,entity_id,previous_value,next_value,reason) SELECT subject_id,'case_archive',$1,'{}',$2,'Tách hồ sơ kiểm thử tự động đã đóng khỏi số liệu vận hành' FROM memberships WHERE username='admin'",[row.id,JSON.stringify({archived:true})]);
      await db.query('COMMIT');console.log(JSON.stringify(rows));
    } catch(e) {await db.query('ROLLBACK');throw e;} finally {db.release();}
  `);
  const actual = database(
    `console.log(JSON.stringify((await pool.query("SELECT id,code,status,revision FROM cases WHERE reference_batch_id=$1 ORDER BY code",[${JSON.stringify(batch)}])).rows));`,
  );
  await writeFile(
    join(output, "reference-result.json"),
    JSON.stringify(
      {
        batch,
        fictional: true,
        seeded,
        cases: actual,
        classifiedTechnicalFixtures: classified,
        archivedClosedFixtures: archived,
        completedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );
  console.log(
    `Reference setup complete: ${actual.length} cases; ${classified.length} technical fixtures classified; ${archived.length} closed fixtures archived.`,
  );
}
