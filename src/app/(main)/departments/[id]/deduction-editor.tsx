"use client";

import { useActionState, useTransition, useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteDeductionAction, saveDeductionAction, type DeductionState } from "@/actions/deductions";

// แก้ไขการหักคะแนนของส่วนงาน ณ งวดหนึ่ง (เฉพาะส่วนกลาง)
// บันทึกประเภทเดิมซ้ำ = แก้ยอดของประเภทนั้น · ลบได้ทีละรายการ

const initial: DeductionState = { error: null };
const control =
  "rounded-lg border border-slate-300 bg-surface px-2.5 py-2 text-sm outline-none focus:border-brand-600 focus:ring-1 focus:ring-brand-600";

function Save() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="inline-flex min-h-10 items-center rounded-lg bg-brand-700 px-3 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-60">
      {pending ? "กำลังบันทึก..." : "บันทึกการหัก"}
    </button>
  );
}

export function DeductionEditor({
  fiscalYearId,
  departmentId,
  quarter,
  items,
  categories,
}: {
  fiscalYearId: number;
  departmentId: string;
  quarter: number;
  items: { id: string; label: string; points: number; note: string | null }[];
  categories: { value: string; label: string }[];
}) {
  const [state, action] = useActionState(saveDeductionAction, initial);
  const [pending, startTransition] = useTransition();
  const [deleteMsg, setDeleteMsg] = useState<DeductionState | null>(null);

  return (
    <div className="space-y-3">
      {items.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span>
                <span className="font-medium">{i.label}</span>{" "}
                <span className="tabular-nums text-red-700">−{i.points.toFixed(4)}</span>
                {i.note && <span className="block text-xs text-slate-500">{i.note}</span>}
              </span>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (!confirm(`ลบ${i.label} ${i.points} คะแนน?`)) return;
                  startTransition(async () => setDeleteMsg(await deleteDeductionAction(i.id)));
                }}
                className="min-h-9 rounded-lg border border-red-300 px-3 text-sm text-red-700 transition hover:bg-red-50 disabled:opacity-60"
              >
                ลบ
              </button>
            </li>
          ))}
        </ul>
      )}
      <form action={action} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="fiscalYearId" value={fiscalYearId} />
        <input type="hidden" name="departmentId" value={departmentId} />
        <input type="hidden" name="quarter" value={quarter} />
        <label className="text-xs text-slate-600">
          ประเภท
          <select name="category" className={`${control} block`}>
            {categories.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-600">
          คะแนนที่หัก
          <input name="points" type="number" step="0.0001" min="0.0001" max="5" required className={`${control} block w-28`} />
        </label>
        <label className="min-w-48 flex-1 text-xs text-slate-600">
          หมายเหตุ
          <input name="note" maxLength={500} className={`${control} block w-full`} placeholder="เช่น ส่งเอกสารช้ากว่ากำหนด" />
        </label>
        <Save />
      </form>
      {(state.error || deleteMsg?.error) && <p role="alert" className="text-sm text-red-700">{state.error || deleteMsg?.error}</p>}
      {(state.message || deleteMsg?.message) && <p role="status" className="text-sm text-emerald-700">{deleteMsg?.message || state.message}</p>}
    </div>
  );
}
