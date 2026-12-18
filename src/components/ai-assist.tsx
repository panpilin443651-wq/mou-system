"use client";

import { useState } from "react";

// ============================================================================
// กล่อง "AI ผู้ช่วย" (Google Gemini) - ส่วนกลางเท่านั้น AI แค่ร่างข้อสังเกต ผู้ใช้ต้องตรวจ แก้ และตีกลับเอง
// ============================================================================
//   AiReviewPanel  ส่วนกลาง (หน้าแผน/หน้ารายงานผล): ตรวจแล้วร่างข้อสังเกต กปม. รายขั้นตอน
//                  กด "ใช้เป็นข้อสังเกต" = เปิดกล่องข้อสังเกตใต้ขั้นตอนนั้นแล้วเติมข้อความ (ยังไม่ตีกลับ)
// ============================================================================

/** event ที่กล่อง AI ช่วยตรวจส่งให้กล่องข้อสังเกตรายขั้นตอนในตารางแผน (plan-table.tsx) */
export const AI_COMMENT_EVENT = "ai-review-comment";
export type AiCommentDetail = { section: string; text: string };

/**
 * เติมค่าลงช่องที่ React ไม่ได้คุมค่า (defaultValue) แล้วยิง input event
 * ให้ onChange ของช่องนั้นทำงาน (เช่น ตัวนับคำของรายงานผลรายระดับ)
 */
export function setFieldValue(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? "AI ตอบกลับไม่สำเร็จ กรุณาลองใหม่อีกครั้ง");
  return data as T;
}

function Sparkle() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4" aria-hidden="true">
      <path d="M10 1l1.8 5.2L17 8l-5.2 1.8L10 15l-1.8-5.2L3 8l5.2-1.8L10 1zm6 11l.9 2.1L19 15l-2.1.9L16 18l-.9-2.1L13 15l2.1-.9L16 12z" />
    </svg>
  );
}

function Shell({
  title,
  intro,
  children,
}: {
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-xl border border-violet-200 bg-violet-50/60 p-4 sm:p-5">
      <h2 className="flex items-center gap-2 font-semibold text-violet-900">
        <Sparkle />
        {title}
      </h2>
      <p className="mt-1 text-sm text-violet-900/80">{intro}</p>
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}

function RunButton({ busy, onClick, label }: { busy: boolean; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-violet-700 px-4 text-sm font-medium text-white transition hover:bg-violet-800 disabled:cursor-wait disabled:opacity-60"
    >
      <Sparkle />
      {busy ? "AI กำลังทำงาน... (อาจใช้เวลา 1-2 นาที)" : label}
    </button>
  );
}

const smallBtn =
  "min-h-9 rounded-lg border border-violet-300 bg-surface px-3 text-xs font-medium text-violet-800 transition hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-50";

// ----------------------------------------------------------------------------
// ผู้ตรวจ: ตรวจแผน/ผล และร่างข้อสังเกตสำหรับตีกลับ
// ----------------------------------------------------------------------------

type ReviewResult = {
  overall: string;
  verdict: "ok" | "needs_revision";
  issues: {
    rowId: string | null;
    severity: "high" | "medium" | "low";
    finding: string;
    comment: string;
  }[];
};

const SEVERITY: Record<ReviewResult["issues"][number]["severity"], { label: string; cls: string }> = {
  high: { label: "สำคัญมาก", cls: "bg-red-100 text-red-800" },
  medium: { label: "ควรแก้", cls: "bg-amber-100 text-amber-900" },
  low: { label: "เล็กน้อย", cls: "bg-slate-100 text-slate-700" },
};

export function AiReviewPanel({
  kind,
  indicatorId,
  quarter,
  rowLabels,
}: {
  kind: "plan" | "report";
  indicatorId: string;
  quarter?: number;
  rowLabels: Record<string, string>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReviewResult | null>(null);
  const [texts, setTexts] = useState<string[]>([]);
  const [used, setUsed] = useState<Set<number>>(new Set());

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const r = await postJson<ReviewResult>("/api/ai/review", { kind, indicatorId, quarter });
      setResult(r);
      setTexts(r.issues.map((i) => i.comment));
      setUsed(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setBusy(false);
    }
  }

  function applyComment(index: number) {
    const issue = result?.issues[index];
    if (!issue?.rowId) return;
    window.dispatchEvent(
      new CustomEvent<AiCommentDetail>(AI_COMMENT_EVENT, {
        detail: { section: `ROW_${issue.rowId}`, text: texts[index].trim() },
      }),
    );
    setUsed((prev) => new Set(prev).add(index));
  }

  const rowIssues = result?.issues.map((i, idx) => (i.rowId ? idx : -1)).filter((i) => i >= 0) ?? [];
  const what = kind === "plan" ? "แผน" : `ผลไตรมาส ${quarter}`;

  return (
    <Shell
      title={`AI ช่วยตรวจ${what}`}
      intro={`AI ตรวจ${what}${kind === "plan" ? "" : " "}ของตัวชี้วัดนี้ แล้วร่างข้อสังเกต กปม. รายขั้นตอน · แก้ข้อความได้ก่อนกด “ใช้เป็นข้อสังเกต” · ระบบยังไม่ตีกลับจนกว่าจะกดปุ่มตีกลับเอง`}
    >
      <RunButton busy={busy} onClick={run} label={result ? "ตรวจใหม่อีกครั้ง" : "ให้ AI ช่วยตรวจ"} />
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {result && (
        <div className="space-y-3">
          <div className="rounded-lg bg-surface px-3 py-2 text-sm">
            <span
              className={`mr-2 inline-block rounded px-2 py-0.5 text-xs font-medium ${
                result.verdict === "ok" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"
              }`}
            >
              {result.verdict === "ok" ? "ไม่พบประเด็นที่ต้องตีกลับ" : `พบ ${result.issues.length} ประเด็น`}
            </span>
            {result.overall}
          </div>
          {rowIssues.length > 1 && (
            <button type="button" onClick={() => rowIssues.forEach(applyComment)} className={smallBtn}>
              ใช้ทุกข้อเป็นข้อสังเกตใต้ขั้นตอน ({rowIssues.length} ข้อ)
            </button>
          )}
          {result.issues.map((issue, idx) => (
            <div key={idx} className="rounded-lg border border-violet-200 bg-surface p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-2 py-0.5 text-xs font-medium ${SEVERITY[issue.severity].cls}`}>
                  {SEVERITY[issue.severity].label}
                </span>
                <p className="font-medium text-violet-900">
                  {issue.rowId ? (rowLabels[issue.rowId] ?? "ขั้นตอนการดำเนินงาน") : "ภาพรวมตัวชี้วัด"}
                </p>
              </div>
              <p className="mt-1.5 text-slate-700">{issue.finding}</p>
              <label className="mt-2 block text-xs font-medium text-slate-600" htmlFor={`ai-comment-${idx}`}>
                ร่างข้อสังเกต กปม. (แก้ได้)
              </label>
              <textarea
                id={`ai-comment-${idx}`}
                value={texts[idx] ?? ""}
                onChange={(e) => setTexts((prev) => prev.map((t, i) => (i === idx ? e.target.value : t)))}
                rows={2}
                className="mt-1 w-full resize-y rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-violet-600 focus:ring-1 focus:ring-violet-600"
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                {issue.rowId ? (
                  <button
                    type="button"
                    onClick={() => applyComment(idx)}
                    disabled={!texts[idx]?.trim()}
                    className={smallBtn}
                  >
                    {used.has(idx) ? "เพิ่มซ้ำอีกครั้ง" : "ใช้เป็นข้อสังเกตใต้ขั้นตอนนี้"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(texts[idx] ?? "")}
                    className={smallBtn}
                  >
                    คัดลอกข้อความ
                  </button>
                )}
                {used.has(idx) && <span className="text-xs text-emerald-700">เติมลงกล่องข้อสังเกตแล้ว</span>}
              </div>
            </div>
          ))}
          {rowIssues.length > 0 && (
            <p className="text-xs text-slate-600">
              ใช้ข้อสังเกตแล้ว เลือกวันที่ต้องแก้ให้เสร็จ แล้วกดปุ่มตีกลับในกล่องสีแดงตามปกติ
            </p>
          )}
        </div>
      )}
    </Shell>
  );
}
