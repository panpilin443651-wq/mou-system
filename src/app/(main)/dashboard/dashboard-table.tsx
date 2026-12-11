"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { scoreChipClass } from "@/lib/score-bands";

// ตาราง "รายละเอียดผลการดำเนินงานรายส่วนงาน" ท้ายหน้าภาพรวม - ค้นหาได้ทันทีในเบราว์เซอร์ (30 แถว)
// ข้อมูลคำนวณมาจากเซิร์ฟเวอร์แล้ว (lib/tracking.ts) ที่นี่แค่กรอง
// ตารางเต็มที่เรียง/กรองสถานะได้อยู่ที่หน้า "ติดตามผลรายส่วนงาน"

export type DashboardRow = {
  id: string;
  rank: number | null;
  code: string;
  name: string;
  stateLabel: string;
  stateBadge: string;
  submittedPct: number;
  submittedText: string;
  score: number | null;
  delta: number | null;
  note: string;
};

export function DashboardTable({ rows, quarter, exportHref }: { rows: DashboardRow[]; quarter: number; exportHref: string }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? rows.filter((r) => r.code.toLowerCase().includes(t) || r.name.toLowerCase().includes(t)) : rows;
  }, [rows, q]);

  return (
    <section className="rounded-xl border border-slate-200 bg-surface shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
        <h2 className="flex items-center gap-2 font-semibold">
          <ListIcon />
          รายละเอียดผลการดำเนินงานรายส่วนงาน
          <span className="font-normal text-slate-500">(ทั้งหมด {rows.length} ส่วนงาน)</span>
        </h2>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <label className="relative flex-1 sm:w-64 sm:flex-none">
            <span className="sr-only">ค้นหาส่วนงาน</span>
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" d="m21 21-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z" />
            </svg>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="ค้นหาส่วนงาน..."
              className="w-full rounded-lg border border-slate-300 bg-surface py-2 pl-9 pr-3 text-sm outline-none focus:border-brand-600 focus:ring-1 focus:ring-brand-600"
            />
          </label>
          <a href={exportHref} className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 text-sm font-medium text-brand-ink transition hover:bg-brand-100">
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
            ดาวน์โหลดรายงาน
          </a>
        </div>
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[62rem] text-sm">
          <thead>
            <tr className="bg-brand-800 text-white">
              <th className="px-3 py-2.5 text-center font-semibold">ลำดับ</th>
              <th className="px-3 py-2.5 text-left font-semibold">ส่วนงาน / หน่วยงาน</th>
              <th className="px-3 py-2.5 text-center font-semibold">สถานะการรายงาน (ไตรมาส {quarter})</th>
              <th className="px-3 py-2.5 text-left font-semibold">ผลการดำเนินงาน (ส่งผลแล้ว)</th>
              <th className="px-3 py-2.5 text-right font-semibold">คะแนนที่ได้</th>
              <th className="px-3 py-2.5 text-right font-semibold">เปรียบเทียบกับปีก่อน</th>
              <th className="px-3 py-2.5 text-left font-semibold">หมายเหตุ</th>
              <th className="px-3 py-2.5"><span className="sr-only">รายละเอียด</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-slate-500">ไม่พบส่วนงานตามคำค้น</td>
              </tr>
            ) : (
              shown.map((r, i) => (
                <tr key={r.id} className={`border-b border-slate-100 hover:bg-brand-50/60 ${i % 2 ? "bg-slate-50/60" : ""}`}>
                  <td className="px-3 py-2 text-center tabular-nums text-slate-600">{r.rank ?? "–"}</td>
                  <td className="px-3 py-2">
                    <span className="font-medium">{r.name}</span>
                    <span className="ml-1.5 text-xs text-slate-500">{r.code}</span>
                  </td>
                  <td className="px-3 py-2 text-center">
                    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${r.stateBadge}`}>{r.stateLabel}</span>
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <span className="h-2 w-28 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                        <span className={`block h-full rounded-full ${r.submittedPct >= 100 ? "bg-emerald-600" : r.submittedPct > 0 ? "bg-amber-500" : "bg-slate-300"}`} style={{ width: `${r.submittedPct}%` }} />
                      </span>
                      <span className="whitespace-nowrap tabular-nums text-slate-700">{r.submittedPct}%</span>
                      <span className="whitespace-nowrap text-xs text-slate-500">{r.submittedText}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.score === null ? <span className="font-normal text-slate-400">–</span> : <span className={`inline-block rounded px-2 py-0.5 ${scoreChipClass(r.score)}`}>{r.score.toFixed(3)}</span>}</td>
                  <td className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${r.delta === null ? "text-slate-400" : r.delta > 0 ? "text-emerald-700" : r.delta < 0 ? "text-red-700" : ""}`}>
                    {r.delta === null ? "–" : `${r.delta > 0 ? "▲ +" : r.delta < 0 ? "▼ −" : ""}${Math.abs(r.delta).toFixed(3)}`}
                  </td>
                  <td className="max-w-[16rem] px-3 py-2 text-xs text-slate-600">{r.note || "–"}</td>
                  <td className="px-3 py-2 text-right">
                    <Link href={`/departments/${r.id}`} className="inline-flex min-h-9 items-center whitespace-nowrap rounded-lg border border-brand-200 px-3 text-xs font-medium text-brand-ink transition hover:bg-brand-50">
                      ดูรายละเอียด ›
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ListIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 text-brand-700" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path strokeLinecap="round" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
    </svg>
  );
}
