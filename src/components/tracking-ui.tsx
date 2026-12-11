import Link from "next/link";
import { REPORT_STATE_META, formatDelta, type ReportState } from "@/lib/tracking";

// ============================================================================
// ชิ้นส่วนหน้าจอที่หน้าติดตามผลทุกหน้าใช้ร่วมกัน (ภาพรวม / รายส่วนงาน / คะแนน / แจ้งเตือน)
// รวมไว้ที่เดียวเพื่อให้สีและถ้อยคำของสถานะเหมือนกันทุกหน้า
// ============================================================================

export const CARD = "rounded-xl border border-slate-200 bg-surface shadow-sm";
export const CARD_HEAD = "border-b border-slate-200 px-5 py-4 sm:px-6";
export const CARD_BODY = "px-5 py-5 sm:px-6";
export const CARD_FOOT = "border-t border-slate-200 px-5 py-3 text-xs text-slate-500 sm:px-6";

export function StatusBadge({ state }: { state: ReportState }) {
  const meta = REPORT_STATE_META[state];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${meta.badge}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} aria-hidden />
      {meta.label}
    </span>
  );
}

export function PassBadge({ pass }: { pass: boolean | null }) {
  if (pass === null)
    return (
      <span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200">
        ยังไม่ประเมิน
      </span>
    );
  return pass ? (
    <span className="whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-300">
      ✓ ผ่านเกณฑ์
    </span>
  ) : (
    <span className="whitespace-nowrap rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-800 ring-1 ring-red-300">
      ✗ ไม่ผ่านเกณฑ์
    </span>
  );
}

export function DeltaText({ delta }: { delta: number | null }) {
  if (delta === null) return <span className="text-slate-400">–</span>;
  const tone = delta > 0 ? "text-emerald-700" : delta < 0 ? "text-red-700" : "text-slate-600";
  const arrow = delta > 0 ? "▲" : delta < 0 ? "▼" : "■";
  return (
    <span className={`whitespace-nowrap tabular-nums ${tone}`}>
      <span aria-hidden className="mr-0.5 text-[0.7em]">{arrow}</span>
      {formatDelta(delta)}
    </span>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  tone = "default",
  href,
  accentClass,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "good" | "warn" | "bad" | "brand";
  href?: string;
  /** สีขอบซ้ายแทน tone เช่น สีตามช่วงคะแนน (scoreBand(...).border) */
  accentClass?: string;
}) {
  const bar =
    accentClass ??
    {
      default: "border-l-slate-300",
      brand: "border-l-brand-600",
      good: "border-l-emerald-600",
      warn: "border-l-amber-500",
      bad: "border-l-red-600",
    }[tone];
  const body = (
    <>
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="mt-1 text-2xl font-bold tabular-nums sm:text-3xl">{value}</dd>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </>
  );
  const cls = `block rounded-xl border border-l-4 border-slate-200 ${bar} bg-surface p-4 shadow-sm`;
  return href ? (
    <Link href={href} className={`${cls} transition hover:border-brand-300 hover:shadow`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** แถบเลือกไตรมาสแบบลิงก์ เก็บค่าไว้ใน URL (?q=) เปิดแท็บใหม่/ส่งลิงก์ต่อได้ */
export function QuarterTabs({
  current,
  hrefFor,
  label = "ไตรมาส",
}: {
  current: number;
  hrefFor: (q: number) => string;
  label?: string;
}) {
  return (
    <nav aria-label={`เลือก${label}`} className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-surface p-1 text-sm">
      {[1, 2, 3, 4].map((q) => (
        <Link
          key={q}
          href={hrefFor(q)}
          aria-current={q === current ? "page" : undefined}
          className={`inline-flex min-h-9 items-center rounded-md px-3 transition ${
            q === current ? "bg-brand-700 font-semibold text-white" : "text-slate-700 hover:bg-brand-50"
          }`}
        >
          {label} {q}
        </Link>
      ))}
    </nav>
  );
}

/** กล่องว่าง ใช้เมื่อยังไม่มีข้อมูล บอกเหตุผลชัดๆ แทนตัวเลขศูนย์ */
export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-surface px-5 py-8 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-600">{children}</div>}
    </div>
  );
}
