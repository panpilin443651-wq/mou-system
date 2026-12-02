"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { saveFollowUpAction, type FollowUpState } from "@/actions/follow-up";

// ฟอร์มบันทึกการติดตามของส่วนงานหนึ่ง (เฉพาะส่วนกลาง) - วางในแถวของตารางติดตามงาน

const initial: FollowUpState = { error: null };

function Save() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex min-h-10 items-center rounded-lg bg-brand-700 px-3 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-60"
    >
      {pending ? "กำลังบันทึก..." : "บันทึก"}
    </button>
  );
}

export function FollowUpForm({
  fiscalYearId,
  departmentId,
  departmentCode,
  quarter,
  status,
  dueDate,
  note,
  statuses,
}: {
  fiscalYearId: number;
  departmentId: string;
  departmentCode: string;
  quarter: number;
  status: string;
  /** YYYY-MM-DD ตามเวลาไทย หรือค่าว่าง */
  dueDate: string;
  note: string;
  statuses: { value: string; label: string }[];
}) {
  const [state, action] = useActionState(saveFollowUpAction, initial);
  const control =
    "w-full rounded-lg border border-slate-300 bg-surface px-2.5 py-2 text-sm outline-none focus:border-brand-600 focus:ring-1 focus:ring-brand-600";

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="fiscalYearId" value={fiscalYearId} />
      <input type="hidden" name="departmentId" value={departmentId} />
      <input type="hidden" name="quarter" value={quarter} />
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-slate-600">
          สถานะการติดตาม
          <select name="status" defaultValue={status} className={control}>
            {statuses.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-600">
          นัดส่งภายในวันที่ (ไม่ระบุ = ตามวันปิดรับผล)
          <input type="date" name="dueDate" defaultValue={dueDate} className={control} />
        </label>
      </div>
      <label className="block text-xs text-slate-600">
        หมายเหตุ
        <textarea name="note" defaultValue={note} rows={2} maxLength={1000} className={control} placeholder="เช่น โทรติดตามแล้ว ส่วนงานแจ้งจะส่งภายในสัปดาห์นี้" />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <Save />
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" name="notify" className="h-4 w-4 accent-brand-700" />
          ส่งแจ้งเตือนถึงผู้ใช้ของ {departmentCode}
        </label>
      </div>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
      {state.message && <p role="status" className="text-sm text-emerald-700">{state.message}</p>}
    </form>
  );
}
