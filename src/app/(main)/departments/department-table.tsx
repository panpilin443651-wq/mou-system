"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { scoreChipClass } from "@/lib/score-bands";

// ตารางติดตามรายส่วนงาน - ค้นหา กรองสถานะ และกดหัวคอลัมน์เพื่อเรียงลำดับได้ทันที
// ข้อมูลทั้งหมดคำนวณมาจากเซิร์ฟเวอร์แล้ว (lib/tracking.ts) หน้านี้แค่กรองและเรียงสิ่งที่ได้รับ
// เงื่อนไขค้นหา/กรอง/เรียงเก็บไว้ใน URL ส่งลิงก์ให้คนอื่นแล้วเห็นเหมือนกัน

export type TableRow = {
  id: string;
  code: string;
  name: string;
  typeLabel: string;
  commandLine: string;
  state: string;
  stateLabel: string;
  stateBadge: string;
  stateDot: string;
  submitted: number;
  total: number;
  submittedPct: number;
  returned: number;
  dueText: string;
  score: number | null;
  rank: number | null;
  delta: number | null;
  pass: boolean | null;
  followUp: string | null;
};

type SortKey = "code" | "state" | "submittedPct" | "score" | "delta" | "rank";

const STATE_ORDER: Record<string, number> = {
  OVERDUE: 0,
  NOT_REPORTED: 1,
  IN_PROGRESS: 2,
  NOT_DUE: 3,
  NOT_REQUIRED: 3,
  REPORTED: 4,
  NO_INDICATORS: 5,
};

export function DepartmentTable({
  rows,
  statuses,
  quarter,
}: {
  rows: TableRow[];
  statuses: { value: string; label: string; count: number }[];
  quarter: number;
}) {
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") ?? "");
  const status = params.get("status") ?? "";
  const sort = (params.get("sort") as SortKey) ?? "code";
  const dir = params.get("dir") === "desc" ? "desc" : "asc";

  function setParam(updates: Record<string, string | null>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(updates)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    // กรอง/เรียงทำในเบราว์เซอร์ล้วน ไม่ต้องให้เซิร์ฟเวอร์คำนวณหน้าใหม่ จึงแก้แค่ URL
    // (Next.js ซิงก์ history.replaceState เข้ากับ useSearchParams ให้เอง)
    window.history.replaceState(null, "", `/departments?${next.toString()}`);
  }

  function toggleSort(key: SortKey) {
    if (sort === key) setParam({ sort: key, dir: dir === "asc" ? "desc" : "asc" });
    // คะแนน/ร้อยละ เริ่มจากมากไปน้อย เพราะคำถามแรกมักเป็น "ใครดีที่สุด"
    else setParam({ sort: key, dir: key === "score" || key === "submittedPct" || key === "delta" ? "desc" : "asc" });
  }

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const filtered = rows.filter(
      (r) =>
        (!status || r.state === status) &&
        (!term || r.code.toLowerCase().includes(term) || r.name.toLowerCase().includes(term))
    );
    const val = (r: TableRow): number | string => {
      switch (sort) {
        case "state":
          return STATE_ORDER[r.state] ?? 9;
        case "submittedPct":
          return r.submittedPct;
        case "score":
          return r.score ?? -1;
        case "delta":
          return r.delta ?? -99;
        case "rank":
          return r.rank ?? 999;
        default:
          return r.code;
      }
    };
    return [...filtered].sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === "string" ? x.localeCompare(y as string, "th") : x - (y as number);
      return dir === "asc" ? c : -c;
    });
  }, [rows, search, status, sort, dir]);

  const control =
    "w-full rounded-lg border border-slate-300 bg-surface px-3 py-2.5 text-sm outline-none focus:border-brand-600 focus:ring-1 focus:ring-brand-600";

  const Th = ({ k, children, className = "" }: { k: SortKey; children: React.ReactNode; className?: string }) => (
    <th className={`px-3 py-2.5 font-semibold ${className}`} aria-sort={sort === k ? (dir === "asc" ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => toggleSort(k)} className="inline-flex items-center gap-1 hover:underline">
        {children}
        <span aria-hidden className="text-[0.7em] opacity-80">{sort === k ? (dir === "asc" ? "▲" : "▼") : "↕"}</span>
      </button>
    </th>
  );

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-2">
          <label htmlFor="dept-search" className="sr-only">ค้นหาส่วนงาน</label>
          <input
            id="dept-search"
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setParam({ search: e.target.value || null });
            }}
            placeholder="ค้นหาจากรหัสย่อหรือชื่อส่วนงาน..."
            className={control}
          />
        </div>
        <select aria-label="กรองตามสถานะการรายงาน" value={status} onChange={(e) => setParam({ status: e.target.value || null })} className={control}>
          <option value="">ทุกสถานะ ({rows.length})</option>
          {statuses.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label} ({s.count})
            </option>
          ))}
        </select>
      </div>

      <p className="text-sm text-slate-600" aria-live="polite">
        แสดง {visible.length} จาก {rows.length} ส่วนงาน
      </p>

      {visible.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-surface p-6 text-sm text-slate-600">ไม่พบส่วนงานตามเงื่อนไขที่เลือก</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-surface shadow-sm">
          <table className="w-full min-w-[60rem] text-sm">
            <thead>
              <tr className="bg-brand-700 text-left text-white">
                <Th k="code" className="pl-4">ส่วนงาน</Th>
                <Th k="state">สถานะไตรมาส {quarter}</Th>
                <Th k="submittedPct" className="text-right">ส่งผลแล้ว</Th>
                <th className="px-3 py-2.5 font-semibold">กำหนดส่ง</th>
                <Th k="score" className="text-right">คะแนน MOU</Th>
                <Th k="rank" className="text-center">ลำดับ</Th>
                <Th k="delta" className="text-right">เทียบปีก่อน</Th>
                <th className="px-3 py-2.5 font-semibold">ผลการประเมิน</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => (
                <tr key={r.id} className={`border-b border-slate-100 last:border-0 hover:bg-brand-50 ${i % 2 ? "bg-slate-50/60" : ""}`}>
                  <td className="py-2.5 pl-4 pr-3">
                    <Link href={`/departments/${r.id}?q=${quarter}`} className="font-semibold text-brand-ink hover:underline">
                      {r.code}
                    </Link>
                    <span className="block max-w-[18rem] truncate text-xs text-slate-500" title={r.name}>
                      {r.name}
                    </span>
                    <span className="block text-xs text-slate-400">{r.typeLabel} · {r.commandLine}</span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${r.stateBadge}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${r.stateDot}`} aria-hidden />
                      {r.stateLabel}
                    </span>
                    {r.returned > 0 && <span className="mt-1 block text-xs text-red-700">ถูกตีกลับรอแก้ {r.returned}</span>}
                    {r.followUp && <span className="mt-1 block text-xs text-slate-500">ติดตาม: {r.followUp}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {r.submitted}/{r.total}
                    <span className="block h-1.5 w-full min-w-16 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                      <span className={`block h-full ${r.submittedPct >= 100 ? "bg-emerald-600" : "bg-amber-500"}`} style={{ width: `${r.submittedPct}%` }} />
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">{r.dueText}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{r.score === null ? <span className="font-normal text-slate-400">–</span> : <span className={`inline-block rounded px-2 py-0.5 ${scoreChipClass(r.score)}`}>{r.score.toFixed(3)}</span>}</td>
                  <td className="px-3 py-2.5 text-center tabular-nums text-slate-600">{r.rank ?? "–"}</td>
                  <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${r.delta === null ? "text-slate-400" : r.delta > 0 ? "text-emerald-700" : r.delta < 0 ? "text-red-700" : ""}`}>
                    {r.delta === null ? "–" : `${r.delta > 0 ? "▲ +" : r.delta < 0 ? "▼ −" : ""}${Math.abs(r.delta).toFixed(3)}`}
                  </td>
                  <td className="px-3 py-2.5">
                    {r.pass === null ? (
                      <span className="text-xs text-slate-500">ยังไม่ประเมิน</span>
                    ) : r.pass ? (
                      <span className="whitespace-nowrap rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-300">✓ ผ่าน</span>
                    ) : (
                      <span className="whitespace-nowrap rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-800 ring-1 ring-red-300">✗ ไม่ผ่าน</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
