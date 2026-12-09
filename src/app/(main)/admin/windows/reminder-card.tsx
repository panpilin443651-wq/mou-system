"use client";

import { useActionState, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import type { ReminderFormState } from "@/actions/reminders";

// การ์ด "แจ้งเตือนอัตโนมัติ" ของแต่ละไตรมาส + ประวัติการส่ง

export type ReminderLogRow = { id: string; label: string; target: string; recipients: number; sentAtLabel: string };

function SaveButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-5 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-60">
      {pending ? "กำลังบันทึก..." : "บันทึกการแจ้งเตือน"}
    </button>
  );
}

function Check({ name, label, hint, defaultChecked }: { name: string; label: string; hint: string; defaultChecked: boolean }) {
  return (
    <label className="flex cursor-pointer gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} className="mt-0.5 h-5 w-5 shrink-0 accent-brand-700" />
      <span>
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-slate-500">{hint}</span>
      </span>
    </label>
  );
}

export function ReminderCard({
  quarter,
  settings,
  logs,
  action,
}: {
  quarter: number;
  settings: { remindOpen: boolean; remindBeforeDays: number[]; remindOverdue: boolean; remindPlan: boolean };
  logs: ReminderLogRow[];
  action: (prev: ReminderFormState, formData: FormData) => Promise<ReminderFormState>;
}) {
  const [state, formAction] = useActionState(action, { error: null } as ReminderFormState);
  const [showLogs, setShowLogs] = useState(false);

  return (
    <section className="rounded-xl border border-slate-200 bg-surface">
      <div className="border-b border-slate-200 px-4 py-3 sm:px-5">
        <h3 className="font-semibold">แจ้งเตือนอัตโนมัติ ไตรมาส {quarter}</h3>
        <p className="text-xs text-slate-500">ส่งเข้ากระดิ่งและ LINE ทุกวันเวลา 08:30 น. แต่ละแบบส่งครั้งเดียวต่อส่วนงาน</p>
      </div>
      {/* key: รีเซ็ตฟอร์มให้ตรงค่าล่าสุดหลังบันทึก */}
      <form key={JSON.stringify(settings)} action={formAction} className="space-y-3 p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Check name="remindOpen" defaultChecked={settings.remindOpen} label="แจ้งเปิดรอบรายงาน" hint="วันเปิดรับผล แจ้งทุกส่วนงาน พร้อมวันปิดรับผล" />
          <Check name="remindOverdue" defaultChecked={settings.remindOverdue} label="แจ้งเกินกำหนด" hint="วันถัดจากปิดรับผล แจ้งส่วนงานที่ยังส่งไม่ครบ และสรุปรายชื่อให้ส่วนกลาง" />
          <div className="rounded-lg border border-slate-200 p-3">
            <label className="flex cursor-pointer gap-3">
              <input type="checkbox" name="remindBefore" defaultChecked={settings.remindBeforeDays.length > 0} className="mt-0.5 h-5 w-5 shrink-0 accent-brand-700" />
              <span>
                <span className="block text-sm font-medium">เตือนก่อนปิดรับผล</span>
                <span className="block text-xs text-slate-500">เฉพาะส่วนงานที่ยังส่งผลไม่ครบ</span>
              </span>
            </label>
            <label className="mt-2 flex items-center gap-2 pl-8 text-sm">
              ล่วงหน้า
              <input
                name="remindBeforeDays"
                defaultValue={(settings.remindBeforeDays.length ? settings.remindBeforeDays : [7, 1]).join(", ")}
                inputMode="numeric"
                className="w-24 rounded-lg border border-slate-300 px-2 py-1.5 text-center tabular-nums outline-none focus:border-brand-600 focus:ring-1 focus:ring-brand-600"
                aria-label="จำนวนวันเตือนล่วงหน้า"
              />
              วัน
            </label>
          </div>
          {quarter === 1 && (
            <Check name="remindPlan" defaultChecked={settings.remindPlan} label="เตือนส่งแผนต้นปี" hint="แจ้งส่วนงานที่ยังไม่ส่งแผน พร้อมกับแจ้งเปิดรอบและเตือนก่อนปิด" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SaveButton />
          {logs.length > 0 && (
            <button type="button" onClick={() => setShowLogs((v) => !v)} className="text-sm text-brand-ink underline-offset-2 hover:underline" aria-expanded={showLogs}>
              {showLogs ? "ซ่อนประวัติการส่ง" : `ดูประวัติการส่ง (${logs.length})`}
            </button>
          )}
        </div>
        {state.error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
        {state.message && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{state.message}</p>}
      </form>
      {showLogs && (
        <div className="overflow-x-auto border-t border-slate-200">
          <table className="w-full min-w-[30rem] text-sm">
            <thead>
              <tr className="text-left text-slate-600">
                <th className="px-4 py-2 font-medium">ส่งเมื่อ</th>
                <th className="px-3 py-2 font-medium">แจ้งเตือน</th>
                <th className="px-3 py-2 font-medium">ส่งถึง</th>
                <th className="px-4 py-2 text-right font-medium">ผู้รับ (คน)</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-t border-slate-100">
                  <td className="whitespace-nowrap px-4 py-2 text-slate-600">{l.sentAtLabel}</td>
                  <td className="px-3 py-2">{l.label}</td>
                  <td className="px-3 py-2">{l.target}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{l.recipients}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** ปุ่ม "ตรวจและส่งแจ้งเตือนตอนนี้" ด้านบนหน้า */
export function RunRemindersButton({ action }: { action: () => Promise<ReminderFormState> }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ReminderFormState | null>(null);
  return (
    <div className="rounded-xl border border-slate-200 bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">แจ้งเตือนอัตโนมัติรายไตรมาส</p>
          <p className="text-sm text-slate-600">ระบบตรวจและส่งให้เองทุกวัน 08:30 น. กดปุ่มนี้เพื่อตรวจและส่งรายการที่ถึงกำหนดทันที (ไม่ส่งซ้ำ)</p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => start(async () => setResult(await action()))}
          className="inline-flex min-h-11 items-center rounded-lg border border-slate-400 px-5 text-sm font-medium transition hover:bg-slate-50 disabled:opacity-60"
        >
          {pending ? "กำลังตรวจ..." : "ตรวจและส่งแจ้งเตือนตอนนี้"}
        </button>
      </div>
      {result?.error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{result.error}</p>}
      {result?.message && <p role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result.message}</p>}
    </div>
  );
}
