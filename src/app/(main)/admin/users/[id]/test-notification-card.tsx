"use client";

import { useState, useTransition } from "react";
import type { LineActionState } from "@/actions/line";

// การ์ด "ทดสอบการแจ้งเตือน" ในหน้าแก้ไขผู้ใช้ (ส่วนกลาง)
// ส่งแจ้งเตือนทดสอบเข้ากระดิ่ง + LINE ของผู้ใช้คนนี้ แล้วบอกผลแยกช่องทาง

export function TestNotificationCard({
  action,
  userName,
  lineStatus,
  disabled,
}: {
  action: () => Promise<LineActionState>;
  userName: string;
  /** ข้อความสถานะ LINE ของผู้ใช้ เช่น "เชื่อมต่อแล้ว ตั้งแต่ ..." */
  lineStatus: string;
  disabled?: boolean;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<LineActionState | null>(null);

  return (
    <section className="rounded-xl border border-slate-200 bg-surface p-5">
      <h2 className="font-semibold">ทดสอบการแจ้งเตือน</h2>
      <p className="mt-1 text-sm text-slate-600">
        ส่งแจ้งเตือนทดสอบถึง {userName} เข้ากระดิ่งในระบบ และเข้า LINE ถ้าเชื่อมต่อไว้
      </p>
      <p className="mt-2 text-sm">
        LINE: <span className="font-medium">{lineStatus}</span>
      </p>
      <button
        type="button"
        disabled={pending || disabled}
        onClick={() => start(async () => setResult(await action()))}
        className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-slate-400 px-5 text-sm font-medium transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? "กำลังส่ง..." : "ทดสอบแจ้งเตือน"}
      </button>
      {disabled && <p className="mt-2 text-xs text-slate-500">บัญชีนี้ปิดใช้งานอยู่ ส่งแจ้งเตือนไม่ได้</p>}
      {result?.error && (
        <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{result.error}</p>
      )}
      {result?.message && (
        <p role="status" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{result.message}</p>
      )}
    </section>
  );
}
