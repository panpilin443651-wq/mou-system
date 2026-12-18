"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PlanDraft } from "@/lib/ai";
import { applyAiPlanAction } from "@/actions/ai-plan";
import { FISCAL_MONTHS, formatPlanNumber } from "@/lib/plan";

// ============================================================================
// กล่อง "AI ผู้ช่วย" (Google Gemini) - AI แค่ร่างข้อความ ผู้ใช้ต้องตรวจ แก้ และกดบันทึก/ตีกลับเอง
// ============================================================================
//   AiDraftPanel   ผู้รายงาน (หน้ารายงานผล): ร่างรายงานผลรายระดับ + สาเหตุ/แนวทางแก้ไข
//                  กด "ใส่ลงช่อง" = เติมข้อความลงช่องในตาราง (ยังไม่บันทึก)
//   AiPlanPanel    ผู้รายงาน (หน้าแผน): ร่างเป้าหมายและขั้นตอนรายระดับให้สอดคล้องกับค่าเกณฑ์
//                  เลือกรายการแล้วกด "เพิ่มลงแผน" = เพิ่มเป็นบรรทัดร่างต่อท้ายตาราง (ยังไม่ส่งแผน)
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

function flash(el: HTMLElement) {
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.add("ring-2", "ring-violet-500");
  window.setTimeout(() => el.classList.remove("ring-2", "ring-violet-500"), 2000);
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
// ผู้รายงาน: ร่างรายงานผล
// ----------------------------------------------------------------------------

type ReportDraft = {
  summary: string;
  warnings: string[];
  levelReports: { level: number; text: string }[];
  rows: { rowId: string; causeNote: string; correctiveAction: string }[];
};

/** ค่าที่พิมพ์ค้างไว้ในตารางแต่ยังไม่บันทึก - ส่งไปให้ AI ร่างจากตัวเลขล่าสุดบนจอ */
function collectCurrentValues() {
  const actual: Record<string, (number | null)[]> = {};
  const cause: Record<string, string> = {};
  const fix: Record<string, string> = {};
  const levelReports: Record<string, string> = {};
  document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input[name], textarea[name]").forEach((el) => {
    const m = /^a(\d{1,2})_(.+)$/.exec(el.name);
    if (m) {
      const n = Number(el.value.replace(/,/g, "").trim());
      (actual[m[2]] ??= Array(12).fill(null))[Number(m[1])] =
        el.value.trim() === "" || !Number.isFinite(n) ? null : n;
      return;
    }
    if (el.name.startsWith("cause_")) cause[el.name.slice(6)] = el.value.slice(0, 1000);
    else if (el.name.startsWith("fix_")) fix[el.name.slice(4)] = el.value.slice(0, 1000);
    else if (el.name.startsWith("levelReport_")) levelReports[el.name.slice(12)] = el.value.slice(0, 60_000);
  });
  return { actual, cause, fix, levelReports };
}

/** เติมข้อความลงช่องชื่อ name - คืน false ถ้าไม่มีช่องหรือช่องล็อกอยู่ */
function fillField(name: string, value: string): boolean {
  const el = document.querySelector<HTMLTextAreaElement>(`textarea[name="${CSS.escape(name)}"]`);
  if (!el || el.readOnly || el.disabled) return false;
  setFieldValue(el, value);
  return true;
}

export function AiDraftPanel({
  indicatorId,
  quarter,
  rowLabels,
}: {
  indicatorId: string;
  quarter: number;
  /** ชื่อบรรทัดของแผน key = rowId เช่น "ขั้นตอนการดำเนินงาน 3.1 อบรมเกษตรกร" */
  rowLabels: Record<string, string>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ReportDraft | null>(null);
  const [used, setUsed] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await postJson<ReportDraft>("/api/ai/draft-report", {
        indicatorId,
        quarter,
        current: collectCurrentValues(),
      });
      setDraft(result);
      setUsed(new Set());
    } catch (e) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setBusy(false);
    }
  }

  function apply(keys: string[]) {
    if (!draft) return;
    let ok = 0;
    let locked = 0;
    let first: HTMLElement | null = null;
    for (const key of keys) {
      const [kind, id] = key.split(":");
      const names: [string, string][] = [];
      if (kind === "L") {
        const r = draft.levelReports.find((x) => String(x.level) === id);
        if (r) names.push([`levelReport_${id}`, r.text]);
      } else {
        const r = draft.rows.find((x) => x.rowId === id);
        if (r) names.push([`cause_${id}`, r.causeNote], [`fix_${id}`, r.correctiveAction]);
      }
      const filled = names.map(([n, v]) => fillField(n, v));
      if (filled.some(Boolean)) {
        ok += 1;
        first ??= document.querySelector<HTMLElement>(`textarea[name="${CSS.escape(names[0][0])}"]`);
      } else locked += 1;
    }
    setUsed((prev) => new Set([...prev, ...keys]));
    if (first) flash(first);
    setNotice(
      `ใส่ข้อความแล้ว ${ok} ช่อง${locked ? ` · ${locked} ช่องแก้ไม่ได้ (ล็อกอยู่)` : ""} · ` +
        "ตรวจและแก้ข้อความ แล้วกด “บันทึกผลการดำเนินงาน” ใต้ตาราง เพื่อเก็บ",
    );
  }

  const allKeys = draft
    ? [...draft.levelReports.map((r) => `L:${r.level}`), ...draft.rows.map((r) => `R:${r.rowId}`)]
    : [];

  return (
    <Shell
      title="AI ช่วยร่างรายงานผล"
      intro="AI อ่านแผน ผลรายเดือน และค่าเกณฑ์ของตัวชี้วัดนี้ แล้วร่างรายงานผลรายระดับ และสาเหตุ/แนวทางแก้ไขของขั้นตอนที่ผลยังไม่ถึงแผน · กรอกผลรายเดือนให้ครบก่อนจะได้ร่างที่ตรงที่สุด · AI ไม่บันทึกอะไรเอง ข้อความในวงเล็บ [ ] ต้องเติมเอง"
    >
      <RunButton busy={busy} onClick={run} label={draft ? "ร่างใหม่อีกครั้ง" : "ให้ AI ช่วยร่าง"} />
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {draft && (
        <div className="space-y-3">
          <p className="rounded-lg bg-surface px-3 py-2 text-sm">{draft.summary}</p>
          {draft.warnings.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <p className="font-medium">ควรตรวจก่อนส่ง</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {draft.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
          {allKeys.length > 0 && (
            <button type="button" onClick={() => apply(allKeys)} className={smallBtn}>
              ใส่ทุกข้อลงช่องในตาราง
            </button>
          )}
          {draft.levelReports.map((r) => {
            const key = `L:${r.level}`;
            return (
              <DraftItem
                key={key}
                title={`รายงานผลการดำเนินงานของระดับ ${r.level}`}
                used={used.has(key)}
                onUse={() => apply([key])}
              >
                <p className="whitespace-pre-line">{r.text}</p>
              </DraftItem>
            );
          })}
          {draft.rows.map((r) => {
            const key = `R:${r.rowId}`;
            return (
              <DraftItem
                key={key}
                title={rowLabels[r.rowId] ?? "ขั้นตอนการดำเนินงาน"}
                used={used.has(key)}
                onUse={() => apply([key])}
              >
                <p className="whitespace-pre-line">
                  <span className="font-medium">สาเหตุ: </span>
                  {r.causeNote}
                </p>
                <p className="mt-1 whitespace-pre-line">
                  <span className="font-medium">แนวทางแก้ไข: </span>
                  {r.correctiveAction}
                </p>
              </DraftItem>
            );
          })}
          {notice && (
            <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {notice}
            </p>
          )}
        </div>
      )}
    </Shell>
  );
}

function DraftItem({
  title,
  used,
  onUse,
  children,
}: {
  title: string;
  used: boolean;
  onUse: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-violet-200 bg-surface p-3 text-sm">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium text-violet-900">{title}</p>
        <button type="button" onClick={onUse} className={smallBtn}>
          {used ? "ใส่ซ้ำอีกครั้ง" : "ใส่ลงช่อง"}
        </button>
      </div>
      {children}
    </div>
  );
}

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

// ----------------------------------------------------------------------------
// ผู้รายงาน: ร่างแผนการดำเนินงานให้สอดคล้องกับค่าเกณฑ์
// ----------------------------------------------------------------------------

export function AiPlanPanel({
  indicatorId,
  groupTitles,
}: {
  indicatorId: string;
  /** ชื่อกลุ่มของตารางขั้นตอน key = ระดับ เช่น { 3: "ค่าเกณฑ์ระดับ 3", 6: "เงื่อนไขอื่นๆ" } */
  groupTitles: Record<number, string>;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [saving, startSaving] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  async function run() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await postJson<PlanDraft>("/api/ai/draft-plan", { indicatorId });
      setDraft(result);
      setPicked(new Set(result.items.map((_, i) => i)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!draft) return;
    const items = draft.items.filter((_, i) => picked.has(i));
    if (
      !window.confirm(
        `เพิ่ม ${items.length} รายการต่อท้ายแผน (ยังเป็นร่าง ยังไม่ส่งแผน)?\n` +
          "ข้อความที่พิมพ์ในตารางแผนแต่ยังไม่กดบันทึกจะหายไป ถ้ามี ให้กดยกเลิกแล้วบันทึกร่างแผนก่อน",
      )
    )
      return;
    setError(null);
    startSaving(async () => {
      const res = await applyAiPlanAction(
        indicatorId,
        items.map(({ section, level, title, unit, months }) => ({ section, level, title, unit, months })),
      );
      if (res.error) {
        setError(res.error);
        return;
      }
      setNotice(res.message ?? null);
      setDraft(null);
      router.refresh();
    });
  }

  const toggle = (i: number) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  // จัดกลุ่มตามตาราง: เป้าหมายตัวชี้วัด แล้วตามระดับ
  const groups = draft
    ? [
        { key: "TARGET", title: "เป้าหมายตัวชี้วัด", idx: draft.items.flatMap((it, i) => (it.section === "TARGET" ? [i] : [])) },
        ...Object.keys(groupTitles)
          .map(Number)
          .map((level) => ({
            key: `L${level}`,
            title: `ขั้นตอนการดำเนินงาน · ${groupTitles[level]}`,
            idx: draft.items.flatMap((it, i) => (it.section === "STEP" && it.level === level ? [i] : [])),
          })),
      ].filter((g) => g.idx.length > 0)
    : [];

  return (
    <Shell
      title="AI ช่วยร่างแผนการดำเนินงาน"
      intro="AI อ่านนิยาม ค่าเป้าหมาย และค่าเกณฑ์ระดับ 1-5 ของตัวชี้วัดนี้ แล้วเสนอเป้าหมายตัวชี้วัดและขั้นตอนการดำเนินงานของแต่ละระดับ พร้อมแผนรายเดือน · ค่าเป้าหมายคิดจากผลรวมแผนรายเดือนให้ · เลือกรายการที่ต้องการแล้วกดเพิ่มลงแผน รายการจะต่อท้ายตาราง ไม่ลบของเดิม · ข้อความในวงเล็บ [ ] ต้องเติมเอง"
    >
      <RunButton busy={busy} onClick={run} label={draft ? "ร่างใหม่อีกครั้ง" : "ให้ AI ช่วยร่างแผน"} />
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {draft && (
        <div className="space-y-3">
          <p className="rounded-lg bg-surface px-3 py-2 text-sm">{draft.summary}</p>
          {draft.notes.length > 0 && (
            <ul className="list-disc space-y-0.5 rounded-lg border border-amber-200 bg-amber-50 py-2 pl-8 pr-3 text-sm text-amber-900">
              {draft.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          {draft.items.length === 0 ? (
            <p className="text-sm text-slate-600">AI ไม่ได้เสนอรายการใหม่</p>
          ) : (
            <>
              {groups.map((g) => (
                <div key={g.key} className="rounded-lg border border-violet-200 bg-surface p-3 text-sm">
                  <p className="mb-2 font-medium text-violet-900">{g.title}</p>
                  <ul className="space-y-2">
                    {g.idx.map((i) => {
                      const it = draft.items[i];
                      const months = it.months
                        .map((v, m) => (v === null ? null : `${FISCAL_MONTHS[m]} ${formatPlanNumber(v)}`))
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <li key={i}>
                          <label className="flex cursor-pointer gap-2">
                            <input
                              type="checkbox"
                              checked={picked.has(i)}
                              onChange={() => toggle(i)}
                              className="mt-1 h-4 w-4 shrink-0 accent-violet-700"
                            />
                            <span className="min-w-0">
                              <span className="block">{it.title}</span>
                              <span className="block text-xs text-slate-600">
                                ค่าเป้าหมาย {it.targetValue === null ? "-" : formatPlanNumber(it.targetValue)} {it.unit}
                                {months && ` · แผน: ${months}`}
                              </span>
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
              <button
                type="button"
                onClick={apply}
                disabled={saving || picked.size === 0}
                className="inline-flex min-h-11 items-center rounded-lg bg-violet-700 px-4 text-sm font-medium text-white transition hover:bg-violet-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "กำลังเพิ่มลงแผน..." : `เพิ่ม ${picked.size} รายการที่เลือกลงแผน`}
              </button>
            </>
          )}
        </div>
      )}
    </Shell>
  );
}
