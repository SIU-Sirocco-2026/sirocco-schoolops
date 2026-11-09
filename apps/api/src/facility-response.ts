// SPDX-License-Identifier: Apache-2.0
// See LICENSE and NOTICE in the repository root.
import { z } from "zod";
import type pg from "pg";

const clock = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const prioritySchema = z.enum(["normal", "high", "urgent"]);
export const responsePolicy = z
  .object({
    opensAt: clock,
    closesAt: clock,
    workdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    minutes: z
      .object({
        normal: z.number().int().min(5).max(2400),
        high: z.number().int().min(5).max(2400),
        urgent: z.number().int().min(5).max(2400),
      })
      .strict(),
  })
  .strict()
  .refine(
    (p) =>
      p.opensAt < p.closesAt &&
      new Set(p.workdays).size === p.workdays.length &&
      p.minutes.urgent <= p.minutes.high &&
      p.minutes.high <= p.minutes.normal,
    "Giờ mở phải trước giờ đóng, ngày làm không trùng và mức khẩn hơn có hạn ngắn hơn.",
  );
export type ResponsePolicy = z.infer<typeof responsePolicy>;

const minuteOfDay = (clock: string) =>
  Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
export function responseDeadline(
  createdAt: Date,
  policy: ResponsePolicy,
  priority: z.infer<typeof prioritySchema>,
) {
  // The university's calendar uses ICT (UTC+07:00). Workdays use ISO weekday numbering.
  const offset = 7 * 60 * 60 * 1000;
  const minute = 60_000,
    day = 24 * 60 * minute;
  const local = createdAt.getTime() + offset;
  let midnight = Math.floor(local / day) * day;
  let availableFrom = local;
  let remaining = policy.minutes[priority] * minute;
  const open = minuteOfDay(policy.opensAt) * minute,
    close = minuteOfDay(policy.closesAt) * minute;
  for (;;) {
    if (policy.workdays.includes(new Date(midnight).getUTCDay() || 7)) {
      const start = Math.max(availableFrom, midnight + open);
      const available = midnight + close - start;
      if (available > 0) {
        if (remaining <= available)
          return new Date(start + remaining - offset).toISOString();
        remaining -= available;
      }
    }
    midnight += day;
    availableFrom = midnight;
  }
}

export async function remindOverdueIntake(pool: pg.Pool) {
  await pool.query(`
    INSERT INTO facility_response_reminders(case_id,due_at)
    SELECT c.id,c.response_due_at FROM cases c
    WHERE c.pack_id='g01' AND c.facility_sla IS NULL AND c.status IN ('verification','supplement')
      AND c.first_response_at IS NULL AND c.response_due_at < now()
      AND NOT EXISTS (SELECT 1 FROM facility_response_reminders n WHERE n.case_id=c.id AND n.due_at=c.response_due_at)
    ORDER BY c.response_due_at,c.id LIMIT 100
    ON CONFLICT DO NOTHING
  `);
}
