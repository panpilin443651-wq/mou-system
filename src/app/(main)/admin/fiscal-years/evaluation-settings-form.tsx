"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { saveEvaluationSettingsAction, type FollowUpState } from "@/actions/follow-up";

// ฟอร์มตั้งเกณฑ์ผ่านการประเมินและวันเตือนใกล้ครบกำหนด ของปีบัญชีหนึ่ง
// แยกรายปี เพราะเกณฑ์การประเมินเปลี่ยนได้ตามปีงบประมาณ

const initial: FollowUpState = { error: null };
const input =
  "w-24 rounded-lg border border-slate-300 bg-surface px-2.5 py-2 text-sm tabular-nums outline-none focus:border-brand-600 focus:ring-1 focus:ring-brand-600";

function Save() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="inline-flex min-h-10 items-center rounded-lg border border-brand-700 px-3 text-sm font-medium text-brand-ink transition hover:bg-brand-50 disabled:opacity-60">
      {pending ? "กำลังบันทึก..." : "บันทึก"}
    </button>
  );
}

export function EvaluationSettingsForm({
  fiscalYearId,
  passScore,
  dueSoonDays,
}: {
  fiscalYearId: number;
  passScore: number;
  dueSoonDays: number;
}) {
  const [state, action] = useActionState(saveEvaluationSettingsAction, initial);
  return (
    <form action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="fiscalYearId" value={fiscalYearId} />
      <label className="flex items-center gap-2 text-sm">
        เกณฑ์ผ่าน ≥
        <input name="passScore" type="number" step="0.001" min="0" max="5" required defaultValue={passScore} className={input} />
      </label>
      <label className="flex items-center gap-2 text-sm">
        เตือนก่อนปิดรับผล
        <input name="dueSoonDays" type="number" step="1" min="0" max="90" required defaultValue={dueSoonDays} className={input} />
        วัน
      </label>
      <Save />
      {state.error && <span role="alert" className="text-sm text-red-700">{state.error}</span>}
      {state.message && <span role="status" className="text-sm text-emerald-700">{state.message}</span>}
    </form>
  );
}
