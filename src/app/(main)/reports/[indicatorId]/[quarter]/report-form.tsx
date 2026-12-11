"use client";

import { useActionState, useState } from "react";
import type { ScoreDirection } from "@prisma/client";
import type { FormState } from "@/actions/reports";
import { SuccessDialog } from "@/components/success-dialog";
import {
  calcProgressPct,
  calcScoreLevel,
  scoreClass,
  scoreLabel,
} from "@/lib/scoring";

// ฟอร์มกรอกผลการดำเนินงานของไตรมาสหนึ่ง
//
// ผลที่กรอกคือ "ผลการดำเนินงานที่ส่วนงานคาดการณ์" ไม่ใช่คะแนนจริง
// คะแนนจริงรายตัวชี้วัด กองประเมินผลบันทึกภายหลัง (ตาราง MouScore) - ช่องปรับคะแนนด้วยมือเอาออกแล้ว (11 ธ.ค. 2569)
//
// คำนวณ % และคะแนนคาดการณ์ให้ดูสดๆ ระหว่างพิมพ์ ด้วยสูตรชุดเดียวกับฝั่งเซิร์ฟเวอร์
// เพื่อให้ผู้กรอกเห็นทันทีว่าตัวเลขที่ใส่ได้คะแนนเท่าไร
// แต่ค่าที่บันทึกจริงคือค่าที่เซิร์ฟเวอร์คำนวณเอง ไม่ใช่ค่าที่ส่งมาจากหน้าจอ
//
// ทำไม <form> ครอบแค่กล่องแรก แล้วช่องที่เหลือผูกด้วย form="report-form"?
//   แผนดำเนินงานวางต่อจากกล่องผลการดำเนินงาน แต่แผนเป็นฟอร์มของตัวเอง (บันทึกแยก)
//   และ HTML ซ้อนฟอร์มในฟอร์มไม่ได้ ปุ่มส่งจึงอยู่นอก <form> แล้วผูกด้วย form={REPORT_FORM_ID}
//   จึงให้ช่องที่อยู่นอก <form> อ้างถึงฟอร์มด้วย id แทน เบราว์เซอร์ส่งค่าครบเหมือนอยู่ข้างใน
//   ช่องใหม่ที่เพิ่มนอกกล่องแรก ต้องใส่ form={REPORT_FORM_ID} เสมอ ไม่งั้นค่าจะไม่ถูกส่ง
const REPORT_FORM_ID = "report-form";

const inputClass =
  "w-full rounded-lg border border-slate-300 px-3 py-2.5 text-base outline-none focus:border-brand-600 focus:ring-1 focus:ring-brand-600";

type Criteria = { level: number; targetValue: number | null };

// ปุ่มอยู่นอก <form> จึงใช้ useFormStatus ไม่ได้ รับสถานะ pending จาก useActionState แทน
function Buttons({
  isSubmitted,
  pending,
  canSend,
}: {
  isSubmitted: boolean;
  pending: boolean;
  /** กดส่งผลได้ (หัวหน้าส่วนงาน/หน่วยงาน หรือส่วนกลาง) - ผู้รายงานเห็นแค่ปุ่มบันทึกร่าง */
  canSend: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {canSend && (
      <button
        type="submit"
        form={REPORT_FORM_ID}
        name="intent"
        value="submit"
        disabled={pending}
        className="rounded-lg bg-brand-700 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending
          ? "กำลังบันทึก..."
          : isSubmitted
            ? "บันทึกและส่งใหม่"
            : "ส่งผลการดำเนินงาน"}
      </button>
      )}
      <button
        type="submit"
        form={REPORT_FORM_ID}
        name="intent"
        value="draft"
        disabled={pending}
        className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        บันทึกร่างไว้ก่อน
      </button>
      {!canSend && (
        <span className="text-sm text-slate-600">
          บันทึกร่างแล้วแจ้งหัวหน้าส่วนงาน/หัวหน้าหน่วยงานให้เข้ามาตรวจและกดส่งผลการดำเนินงาน
        </span>
      )}
    </div>
  );
}

export function ReportForm({
  action,
  unit,
  targetValue,
  direction,
  criteria,
  isSubmitted,
  canSend,
  initial,
  planSection,
  lockOverall = false,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  unit: string;
  /** null = ค่าเป้าหมายเป็นข้อความ คิด % ความก้าวหน้าไม่ได้ */
  targetValue: number | null;
  direction: ScoreDirection;
  criteria: Criteria[];
  isSubmitted: boolean;
  canSend: boolean;
  /** แผนดำเนินงานของตัวชี้วัดนี้ วางต่อจากกล่องผลการดำเนินงาน */
  planSection: React.ReactNode;
  initial: {
    actualValue: string;
  };
  /**
   * ผลถูกตีกลับโดยไม่มีข้อสังเกตที่เป้าหมายตัวชี้วัด: ผลการดำเนินงานที่คาดการณ์แก้ไม่ได้
   * (เซิร์ฟเวอร์คงค่าเดิมเสมอ) ยังบันทึกร่าง/ส่งผลใหม่ได้ตามปกติ
   */
  lockOverall?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {
    error: null,
  } as FormState);
  const [actual, setActual] = useState(initial.actualValue);
  const actualNum =
    actual.trim() === "" || Number.isNaN(Number(actual))
      ? null
      : Number(actual);
  const autoScore = calcScoreLevel(actualNum, criteria, direction);
  const pct = calcProgressPct(actualNum, targetValue, direction);

  return (
    <div className="space-y-5">
      <form id={REPORT_FORM_ID} action={formAction}>
        <section className="space-y-4 rounded-xl border border-slate-200 bg-surface p-5">
          <div>
            <label
              htmlFor="actualValue"
              className="mb-1.5 block text-sm font-medium"
            >
              ผลการดำเนินงานที่ส่วนงานคาดการณ์ <span className="text-red-600">*</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                id="actualValue"
                name="actualValue"
                type="text"
                inputMode="decimal"
                value={actual}
                onChange={(e) => setActual(e.target.value)}
                readOnly={lockOverall}
                placeholder={targetValue === null ? "" : `เป้าหมาย ${targetValue}`}
                className={`${inputClass} max-w-xs read-only:bg-slate-100 read-only:text-slate-500`}
              />
              <span className="text-sm text-slate-600">{unit}</span>
            </div>
            {lockOverall && (
              <p className="mt-1 text-xs font-medium text-red-800">
                ผลถูกตีกลับ แก้ได้เฉพาะส่วนที่มีข้อสังเกต · ช่องนี้แก้ไม่ได้
                เพราะไม่มีข้อสังเกตที่เป้าหมายตัวชี้วัด
              </p>
            )}
            <p className="mt-1 text-xs text-slate-500">
              ผลที่ส่วนงานคาดการณ์ไว้ ใช้คิดคะแนนคาดการณ์ (ประเมินตนเอง) เท่านั้น ·
              คะแนนจริงของตัวชี้วัด กองประเมินผลจะบันทึกให้ภายหลังตรวจประเมินเสร็จ
            </p>
          </div>

          {/* ผลคำนวณสดๆ ให้เห็นทันทีว่าตัวเลขที่กรอกได้คะแนนเท่าไร */}
          <div className="grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
            <div>
              <p className="text-xs text-slate-500">ความก้าวหน้า</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-brand-ink">
                {pct === null ? "–" : `${pct}%`}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">คะแนนคาดการณ์ (ประเมินตนเอง)</p>
              <p className="mt-0.5">
                <span
                  className={`inline-block rounded px-2 py-0.5 text-sm font-medium ${scoreClass(autoScore)}`}
                >
                  {autoScore === null ? "ยังไม่ได้กรอกผล" : scoreLabel(autoScore)}
                </span>
              </p>
            </div>
          </div>
        </section>
      </form>

      {planSection}

      {state.error && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {state.error}
        </p>
      )}
      <SuccessDialog state={state} />

      <Buttons isSubmitted={isSubmitted} pending={pending} canSend={canSend} />
    </div>
  );
}
