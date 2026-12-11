import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { isDepartmentRole } from "@/lib/permissions";
import { db } from "@/lib/db";
import { deductionLabel } from "@/lib/mou-scores";
import type { DepartmentScoreRow } from "@/lib/department-scores";
import { YearScoreChart } from "../dashboard/year-score-chart";
import { getViewFiscalYear } from "@/lib/view-year";
import {
  defaultTrackingQuarter,
  dimensionCompare,
  formatScore,
  getTrackingOverview,
  trackingYear,
  type DepartmentTracking,
} from "@/lib/tracking";
import { LineChart, SCORE_BANDS, SERIES_COLORS, scoreBandIndex } from "@/components/charts";
import {
  CARD,
  CARD_BODY,
  CARD_FOOT,
  CARD_HEAD,
  DeltaText,
  EmptyState,
  KpiCard,
  PassBadge,
} from "@/components/tracking-ui";
import { ExecutiveLineNote } from "@/components/executive-line-note";

export const dynamic = "force-dynamic";
export const metadata = { title: "ติดตามคะแนน MOU | ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน" };

// ============================================================================
// ติดตามคะแนน MOU - จัดอันดับ เปรียบเทียบส่วนงาน แนวโน้ม และตัวชี้วัดที่ยังไม่มีคะแนน
// ============================================================================
// คะแนนรายตัวชี้วัด (น้ำหนัก / คะแนนที่ได้เทียบคะแนนเต็ม) อยู่ที่หน้ารายละเอียดส่วนงาน
// หน้านี้ไม่คำนวณเอง ใช้ getTrackingOverview ชุดเดียวกับแดชบอร์ด
// เกณฑ์ผ่านอ่านจากปีบัญชีที่ดู (เปลี่ยนรายปีได้ที่ ตั้งค่าระบบ > ปีบัญชี)
// ============================================================================

type Filter = "all" | "pass" | "fail" | "none";
const FILTER_LABEL: Record<Filter, string> = {
  all: "ทั้งหมด",
  pass: "ผ่านเกณฑ์",
  fail: "ไม่ผ่านเกณฑ์",
  none: "ยังไม่ประเมิน",
};
const MAX_COMPARE = 5;
// ชื่อสีของช่วงคะแนน (ลำดับเดียวกับ SCORE_BANDS) ใช้ในคำอธิบายสีของตารางจัดอันดับ
const BAND_NAMES = ["สีแดง", "สีส้ม", "สีเหลือง", "สีเขียวอ่อน", "สีเขียวเข้ม"] as const;

export default async function ScoresPage({
  searchParams,
}: {
  searchParams: Promise<{ sq?: string; filter?: string; cmp?: string | string[] }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;
  const ownOnly = isDepartmentRole(user.role);
  // ผู้ใช้ของส่วนงานไม่มีหน้านี้แล้ว (8 ธ.ค. 2569) - เปิดลิงก์เก่าเข้ามาให้ไปหน้าภาพรวมแทน
  if (ownOnly) redirect("/dashboard");
  // ผู้บริหารที่กำหนดสายบังคับบัญชา: ทุกตัวเลขในหน้านี้เป็นของส่วนงานในสายเท่านั้น
  const inLine = user.role === "EXECUTIVE" && !!user.lineDepartmentIds;

  const view = await getViewFiscalYear();
  const year = view ? await trackingYear(view.id) : null;
  if (!year) return <EmptyState title="ยังไม่ได้ตั้งปีบัญชี" />;

  const sqParam = Number(sp.sq);
  const chosenSq = Number.isInteger(sqParam) && sqParam >= 1 && sqParam <= 4 ? sqParam : undefined;
  const data = await getTrackingOverview(user, year, defaultTrackingQuarter(year.year), { scoreQuarter: chosenSq });
  const sq = data.scoreQuarter;
  const quartersWithScores = [...new Set(data.trend.filter((p) => p.year === year.year).map((p) => p.quarter))];

  const filter: Filter = (["pass", "fail", "none"] as const).find((f) => f === sp.filter) ?? "all";
  const ranked = [...data.departments].sort(
    (a, b) => (b.score ?? -1) - (a.score ?? -1) || a.code.localeCompare(b.code, "th")
  );
  const shown = ranked.filter((d) =>
    filter === "pass" ? d.pass === true : filter === "fail" ? d.pass === false : filter === "none" ? d.pass === null : true
  );
  const scored = ranked.filter((d) => d.score !== null);

  // ---- เปรียบเทียบส่วนงาน: รับเฉพาะ id ที่อยู่ในรายการที่ผู้ใช้เห็นได้ ----
  const cmpRaw = Array.isArray(sp.cmp) ? sp.cmp : sp.cmp ? [sp.cmp] : [];
  const compareRows = cmpRaw
    .map((id) => data.departments.find((d) => d.id === id))
    .filter((d): d is DepartmentTracking => !!d)
    .slice(0, MAX_COMPARE);
  const compare = await dimensionCompare(year.id, compareRows.map((d) => d.id), sq);

  // สายบังคับบัญชา (ย้ายมาจากหน้าภาพรวม) - ตั้งค่าได้ที่ ตั้งค่าระบบ > สายบังคับบัญชา
  const commandLines = await db.commandLine.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true } });
  const lineGroups = [...commandLines.map((l) => l.name), null]
    .map((name) => {
      const rows = data.departments.filter((d) => d.commandLine === name).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
      const withScore = rows.filter((r) => r.score !== null);
      return {
        name: name ?? "ยังไม่ระบุสาย",
        rows,
        average: withScore.length === 0 ? null : withScore.reduce((s, r) => s + r.score!, 0) / withScore.length,
      };
    })
    .filter((g) => g.rows.length > 0);
  const barRows: DepartmentScoreRow[] = data.departments.map((d) => ({
    rank: d.rank ?? 0,
    code: d.code,
    sourceName: d.code,
    quarterScores: { "1": d.quarterScores[0], "2": d.quarterScores[1], "3": d.quarterScores[2], "4": d.quarterScores[3] },
    yearScore: d.score,
    line: d.commandLine,
    inSystem: true,
  }));

  // ---- ตัวชี้วัดที่ยังไม่มีคะแนน ณ ไตรมาสที่ดู ----
  const missing = ranked.filter((d) => d.indicatorCount > 0 && d.scoredCount < d.indicatorCount);

  const trendYears = [...new Set(data.trend.map((p) => p.year))].slice(-4);
  const series = trendYears.map((y, i) => ({
    label: `ปีบัญชี ${y}`,
    values: [1, 2, 3, 4].map((q) => data.trend.find((p) => p.year === y && p.quarter === q)?.average ?? null),
    ...SERIES_COLORS[i % SERIES_COLORS.length],
  }));

  const href = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    if (chosenSq) p.set("sq", String(chosenSq));
    if (filter !== "all") p.set("filter", filter);
    for (const id of compareRows.map((d) => d.id)) p.append("cmp", id);
    for (const [k, v] of Object.entries(patch)) {
      p.delete(k);
      if (v) p.set(k, v);
    }
    const s = p.toString();
    return `/scores${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">ติดตามคะแนน MOU</h1>
          <p className="mt-1 text-sm text-slate-600">
            ปีบัญชี {year.year} · {sq ? `คะแนน ณ ไตรมาส ${sq}` : "ยังไม่มีคะแนน"} · เกณฑ์ผ่าน ≥ {year.passScore.toFixed(3)} · คะแนนเต็ม 5
          </p>
          <div className="mt-2"><ExecutiveLineNote user={user} /></div>
        </div>
        {quartersWithScores.length > 0 && (
          <nav aria-label="เลือกไตรมาสของคะแนน" className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-surface p-1 text-sm">
            {quartersWithScores.sort().map((q) => (
              <Link
                key={q}
                href={href({ sq: String(q) })}
                aria-current={q === sq ? "page" : undefined}
                className={`inline-flex min-h-9 items-center rounded-md px-3 ${q === sq ? "bg-brand-700 font-semibold text-white" : "hover:bg-brand-50"}`}
              >
                คะแนน ณ ไตรมาส {q}
              </Link>
            ))}
          </nav>
        )}
      </div>

      {!sq ? (
        <EmptyState title={`ปีบัญชี ${year.year} ยังไม่มีคะแนน MOU`}>
          คะแนนจะแสดงเมื่อส่วนกลางกรอกคะแนนรายตัวชี้วัดแล้ว{data.prevYear && ` · ดูปี ${data.prevYear.year} ได้จากแถบเลือกปีด้านบน`}
        </EmptyState>
      ) : (
        <>
          {ownOnly ? (
            // ผู้ใช้ของส่วนงาน: เห็นเฉพาะคะแนน ลำดับ และผลการประเมินของส่วนงานตัวเอง
            (() => {
              const me = data.departments[0];
              return (
                <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <KpiCard
                    label={`คะแนนของส่วนงาน ณ ไตรมาส ${sq}`}
                    value={formatScore(me?.score ?? null)}
                    hint={me ? `${me.code} · เต็ม 5${me.deduction > 0 ? ` · หักคะแนน ${me.deduction.toFixed(4)}` : ""}` : undefined}
                    tone="brand"
                  />
                  <KpiCard
                    label="ลำดับของส่วนงาน"
                    value={me?.rank != null ? `ลำดับที่ ${me.rank}` : "–"}
                    hint={inLine ? "เทียบกับส่วนงานในสาย" : "เทียบกับทุกส่วนงาน"}
                    tone="default"
                  />
                  <KpiCard
                    label="ผ่าน / ไม่ผ่านเกณฑ์"
                    value={me?.pass === true ? "ผ่านเกณฑ์" : me?.pass === false ? "ไม่ผ่านเกณฑ์" : "ยังไม่ประเมิน"}
                    hint={`เกณฑ์ผ่าน ≥ ${year.passScore.toFixed(3)}`}
                    tone={me?.pass === true ? "good" : me?.pass === false ? "bad" : "default"}
                  />
                </dl>
              );
            })()
          ) : (
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard label="คะแนนเฉลี่ยรวม" value={formatScore(data.totals.averageScore)} hint={`${scored.length} ส่วนงานที่มีคะแนน`} tone="brand" />
            <KpiCard label="สูงสุด" value={formatScore(scored[0]?.score ?? null)} hint={scored[0]?.code} tone="good" />
            <KpiCard label="ต่ำสุด" value={formatScore(scored.at(-1)?.score ?? null)} hint={scored.at(-1)?.code} tone="warn" />
            <KpiCard label="ผ่าน / ไม่ผ่านเกณฑ์" value={`${data.totals.passed} / ${data.totals.failed}`} hint={data.totals.notEvaluated ? `ยังไม่ประเมิน ${data.totals.notEvaluated}` : "ส่วนงาน"} tone={data.totals.failed ? "bad" : "good"} />
          </dl>
          )}

          {/* ---- จัดอันดับ ---- */}
          <section className={CARD}>
            <div className={`${CARD_HEAD} flex flex-wrap items-center justify-between gap-3`}>
              <div>
                <h2 className="font-semibold">{ownOnly ? "คะแนนรวม MOU ของส่วนงาน" : "จัดอันดับคะแนนรวม MOU"}</h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  {ownOnly ? "คะแนนรายไตรมาส เทียบปีก่อน และผลการประเมินของส่วนงานคุณ" : `เรียงจากมากไปน้อย · เลือกส่วนงาน (สูงสุด ${MAX_COMPARE}) แล้วกดเปรียบเทียบ`}
                </p>
                {/* คำอธิบายสีของแถบคะแนนผลการดำเนินงาน */}
                <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600" aria-label="คำอธิบายสีคะแนน">
                  {SCORE_BANDS.map((b, i) => (
                    <li key={b.label} className="inline-flex items-center gap-1.5">
                      <span className={`h-2.5 w-2.5 rounded-sm ${b.dot}`} aria-hidden />
                      {b.label} ({BAND_NAMES[i]})
                    </li>
                  ))}
                </ul>
              </div>
              {!ownOnly && (
              <nav aria-label="กรองผลการประเมิน" className="flex flex-wrap gap-1 text-sm">
                {(Object.keys(FILTER_LABEL) as Filter[]).map((f) => (
                  <Link key={f} href={href({ filter: f === "all" ? null : f })} aria-current={f === filter ? "page" : undefined}
                    className={`rounded-full px-3 py-1 ring-1 ${f === filter ? "bg-brand-700 text-white ring-brand-700" : "ring-slate-300 hover:bg-brand-50"}`}>
                    {FILTER_LABEL[f]}
                  </Link>
                ))}
              </nav>
              )}
            </div>
            <form action="/scores" method="get">
              {chosenSq && <input type="hidden" name="sq" value={chosenSq} />}
              {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
              <div className="relative overflow-x-auto">
                <table className="w-full min-w-[60rem] text-sm">
                  <thead>
                    <tr className="bg-brand-700 text-white">
                      {!ownOnly && <th className="w-10 px-3 py-2.5"><span className="sr-only">เลือกเปรียบเทียบ</span></th>}
                      <th className="px-3 py-2.5 text-center font-semibold">ลำดับ</th>
                      <th className="px-3 py-2.5 text-left font-semibold">ส่วนงาน</th>
                      <th className="px-3 py-2.5 text-left font-semibold">คะแนนผลการดำเนินงาน (หลังหัก · เต็ม 5)</th>
                      <th className="px-2 py-2.5 text-right font-semibold">หักคะแนน</th>
                      {[1, 2, 3, 4].map((q) => (
                        <th key={q} className="px-2 py-2.5 text-right font-semibold">ไตรมาส {q}</th>
                      ))}
                      <th className="px-3 py-2.5 text-right font-semibold">ปีก่อน</th>
                      <th className="px-3 py-2.5 text-right font-semibold">ผลต่าง</th>
                      <th className="px-3 py-2.5 text-center font-semibold">ผลการประเมิน</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.length === 0 ? (
                      <tr><td colSpan={13} className="px-4 py-6 text-center text-slate-500">ไม่มีส่วนงานในกลุ่มนี้</td></tr>
                    ) : shown.map((d, i) => (
                      <tr key={d.id} className={`border-b border-slate-100 ${i % 2 ? "bg-slate-50/60" : ""}`}>
                        {!ownOnly && (
                          <td className="px-3 py-2 text-center">
                            <input type="checkbox" name="cmp" value={d.id} defaultChecked={compareRows.some((c) => c.id === d.id)} aria-label={`เลือก ${d.code} เพื่อเปรียบเทียบ`} className="h-4 w-4 accent-brand-700" />
                          </td>
                        )}
                        <td className="px-3 py-2 text-center tabular-nums text-slate-600">{d.rank ?? "–"}</td>
                        <td className="px-3 py-2">
                          <Link href={`/departments/${d.id}`} className="font-semibold text-brand-ink hover:underline">{d.code}</Link>
                          <span className="block max-w-[16rem] truncate text-xs text-slate-500" title={d.name}>{d.name}</span>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <span className="relative h-2.5 w-32 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                              {/* สีตามช่วงคะแนน 5 ช่วง (แดง ส้ม เหลือง เขียวอ่อน เขียวเข้ม) ชุดเดียวกับกราฟคะแนน */}
                              <span className={`absolute inset-y-0 left-0 ${d.score === null ? "" : SCORE_BANDS[scoreBandIndex(d.score)].dot}`} style={{ width: `${((d.score ?? 0) / 5) * 100}%` }} />
                              <span className="absolute inset-y-0 w-0.5 bg-ink/60" style={{ left: `${(year.passScore / 5) * 100}%` }} />
                            </span>
                            <span className="font-semibold tabular-nums">{formatScore(d.score)}</span>
                          </div>
                          {d.score !== null && d.scoredCount < d.indicatorCount && (
                            <span className="text-xs text-amber-700">ประเมินแล้ว {d.scoredCount}/{d.indicatorCount} ตัวชี้วัด</span>
                          )}
                        </td>
                        <td
                          className="px-2 py-2 text-right text-xs tabular-nums text-red-700"
                          title={d.deductionItems.map((x) => `${deductionLabel(x.category)} ${x.points}`).join(", ") || undefined}
                        >
                          {d.deduction > 0 ? `−${d.deduction.toFixed(4)}` : <span className="text-slate-300">–</span>}
                        </td>
                        {d.quarterScores.map((v, qi) => (
                          <td key={qi} className={`px-2 py-2 text-right tabular-nums ${qi + 1 === sq ? "font-semibold" : "text-slate-600"}`}>{formatScore(v)}</td>
                        ))}
                        <td className="px-3 py-2 text-right tabular-nums text-slate-600">{formatScore(d.prevScore)}</td>
                        <td className="px-3 py-2 text-right"><DeltaText delta={d.delta} /></td>
                        <td className="px-3 py-2 text-center"><PassBadge pass={d.pass} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!ownOnly && (
                <div className="flex flex-wrap items-center gap-3 border-t border-slate-200 px-5 py-3 sm:px-6">
                  <button type="submit" className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-4 text-sm font-medium text-white transition hover:bg-brand-800">
                    เปรียบเทียบส่วนงานที่เลือก
                  </button>
                  {compareRows.length > 0 && (
                    <Link href={href({ cmp: null })} className="text-sm text-brand-ink hover:underline">ล้างการเลือก</Link>
                  )}
                  <span className="text-xs text-slate-500">
                    ปีก่อน = {data.prevYear?.quarter ? `ปี ${data.prevYear.year} ไตรมาส ${data.prevYear.quarter}` : "ไม่มีข้อมูล"} · เส้นดำในแถบ = เกณฑ์ผ่าน
                  </span>
                </div>
              )}
            </form>
          </section>

          {/* ---- กราฟแท่งรายส่วนงาน (ตามแบบของส่วนกลาง ย้ายมาจากหน้าภาพรวม) ---- */}
          {!ownOnly && (
            <section className={CARD}>
              <div className={`${CARD_BODY} pt-6`}>
                <YearScoreChart
                  rows={barRows}
                  myCode={null}
                  hrefFor={(code) => {
                    const d = data.departments.find((x) => x.code === code);
                    return d ? `/departments/${d.id}` : null;
                  }}
                  title={`คะแนนผลการดำเนินงานแต่ละส่วนงาน ณ ไตรมาส ${sq}`}
                  axisLabel={`คะแนนหลังหักคะแนน ณ ไตรมาส ${sq}`}
                />
              </div>
              <p className={CARD_FOOT}>ปีบัญชี {year.year} · คะแนนหลังหักคะแนน · เรียงจากมากไปน้อย · คะแนนเต็ม 5 · กดชื่อส่วนงานเพื่อดูรายละเอียด</p>
            </section>
          )}

          {/* ---- แยกตามสายบังคับบัญชา (ย้ายมาจากหน้าภาพรวม) ---- */}
          {!ownOnly && (
            <section className={CARD}>
              <div className={CARD_HEAD}>
                <h2 className="font-semibold">คะแนนแยกตามสายบังคับบัญชา</h2>
                <p className="mt-0.5 text-sm text-slate-600">คะแนนหลังหัก ณ ไตรมาส {sq} · แต่ละสายเรียงจากคะแนนมากไปน้อย · &quot;ลำดับ&quot; เทียบกับ{inLine ? "ส่วนงานในสาย" : "ทุกส่วนงาน"}</p>
              </div>
              <div className={`${CARD_BODY} grid gap-6 lg:grid-cols-2 [&>*]:min-w-0`}>
                {lineGroups.map((g) => (
                  <div key={g.name}>
                    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="font-semibold text-brand-ink">
                        {g.name} <span className="text-sm font-normal text-slate-500">{g.rows.length} ส่วนงาน</span>
                      </h3>
                      <p className="text-sm text-slate-600">
                        เฉลี่ย <span className="font-semibold tabular-nums text-brand-ink">{formatScore(g.average)}</span>
                      </p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[26rem] border-collapse text-sm">
                        <thead>
                          <tr className="bg-brand-700 text-white">
                            <th className="px-3 py-2 text-center font-semibold">ลำดับ</th>
                            <th className="px-3 py-2 text-left font-semibold">ส่วนงาน</th>
                            <th className="px-3 py-2 text-right font-semibold">คะแนน</th>
                            <th className="px-3 py-2 text-right font-semibold">เทียบปีก่อน</th>
                            <th className="px-3 py-2 text-center font-semibold">ผล</th>
                          </tr>
                        </thead>
                        <tbody>
                          {g.rows.map((d, i) => (
                            <tr key={d.id} className={`border-b border-slate-200 ${i % 2 ? "bg-slate-50" : ""}`}>
                              <td className="px-3 py-2 text-center tabular-nums text-slate-500">{d.rank ?? "–"}</td>
                              <td className="px-3 py-2">
                                <Link href={`/departments/${d.id}`} className="font-medium text-brand-ink hover:underline" title={d.name}>{d.code}</Link>
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums">{formatScore(d.score)}</td>
                              <td className="px-3 py-2 text-right"><DeltaText delta={d.delta} /></td>
                              <td className="px-3 py-2 text-center"><PassBadge pass={d.pass} /></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ---- เปรียบเทียบ ---- */}
          {compareRows.length > 0 && (
            <section className={CARD}>
              <div className={CARD_HEAD}>
                <h2 className="font-semibold">เปรียบเทียบส่วนงาน: {compareRows.map((d) => d.code).join(" · ")}</h2>
                <p className="mt-0.5 text-sm text-slate-600">คะแนนถ่วงน้ำหนักแยกตามมิติ ณ ไตรมาส {sq} (ตัวเลขในวงเล็บ = น้ำหนักรวมของมิติ)</p>
              </div>
              <div className={`${CARD_BODY} space-y-6`}>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[40rem] text-sm">
                    <thead>
                      <tr className="border-b border-slate-300 text-slate-600">
                        <th className="py-2 text-left font-medium">มิติ</th>
                        {compareRows.map((d) => <th key={d.id} className="py-2 text-right font-medium">{d.code}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {compare.dimensions.map((dim) => (
                        <tr key={dim} className="border-b border-slate-100">
                          <td className="py-2">{dim}</td>
                          {compareRows.map((d) => {
                            const c = compare.byDepartment.get(d.id)?.get(dim);
                            return (
                              <td key={d.id} className="py-2 text-right tabular-nums">
                                {c ? <>{formatScore(c.weighted, 4)} <span className="text-xs text-slate-400">({c.weight})</span></> : <span className="text-slate-300">ไม่มี</span>}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      <tr className="font-semibold">
                        <td className="py-2">คะแนนรวม</td>
                        {compareRows.map((d) => <td key={d.id} className="py-2 text-right tabular-nums">{formatScore(d.score, 4)}</td>)}
                      </tr>
                    </tbody>
                  </table>
                </div>
                <LineChart
                  ariaLabel="คะแนนรวมรายไตรมาสของส่วนงานที่เลือก"
                  xLabels={["ไตรมาส 1", "ไตรมาส 2", "ไตรมาส 3", "ไตรมาส 4"]}
                  series={compareRows.map((d, i) => ({ label: d.code, values: d.quarterScores, ...SERIES_COLORS[i % SERIES_COLORS.length], ...(i >= SERIES_COLORS.length ? { stroke: "stroke-slate-500", fill: "fill-slate-500", dot: "bg-slate-500" } : {}) }))}
                  threshold={{ value: year.passScore, label: `เกณฑ์ผ่าน ${year.passScore.toFixed(2)}` }}
                />
              </div>
            </section>
          )}
        </>
      )}

      {/* ---- แนวโน้ม ---- */}
      <section className={CARD}>
        <div className={CARD_HEAD}>
          <h2 className="font-semibold">แนวโน้มคะแนนเฉลี่ยย้อนหลัง</h2>
          <p className="mt-0.5 text-sm text-slate-600">{ownOnly ? "คะแนนของส่วนงานคุณ" : inLine ? "คะแนนเฉลี่ยของส่วนงานในสาย" : "คะแนนเฉลี่ยของทุกส่วนงาน"} รายไตรมาส แยกตามปีบัญชี</p>
        </div>
        <div className={CARD_BODY}>
          {series.length === 0 ? (
            <EmptyState title="ยังไม่มีคะแนน MOU ในระบบ" />
          ) : (
            <LineChart
              ariaLabel="แนวโน้มคะแนนเฉลี่ยรายไตรมาส แยกตามปีบัญชี"
              xLabels={["ไตรมาส 1", "ไตรมาส 2", "ไตรมาส 3", "ไตรมาส 4"]}
              series={series}
              threshold={{ value: year.passScore, label: `เกณฑ์ผ่าน ${year.passScore.toFixed(2)}` }}
            />
          )}
        </div>
      </section>

      {/* ---- ยังไม่มีคะแนน ---- */}
      <section className={CARD}>
        <div className={CARD_HEAD}>
          <h2 className="font-semibold">ตัวชี้วัดที่ยังไม่มีผลการประเมิน{sq ? ` ณ ไตรมาส ${sq}` : ""}</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {missing.length === 0 ? "ประเมินครบทุกตัวชี้วัดแล้ว" : `${missing.length} ส่วนงาน · รวม ${missing.reduce((s, d) => s + d.indicatorCount - d.scoredCount, 0)} ตัวชี้วัด`}
          </p>
        </div>
        {missing.length > 0 && (
          <ul className="divide-y divide-slate-100">
            {missing.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm sm:px-6">
                <span>
                  <Link href={`/departments/${d.id}`} className="font-semibold text-brand-ink hover:underline">{d.code}</Link>
                  <span className="text-slate-600"> · ยังไม่มีคะแนน {d.indicatorCount - d.scoredCount} จาก {d.indicatorCount} ตัวชี้วัด</span>
                </span>
                <span className="text-xs text-slate-500">ส่งผลไตรมาส {data.quarter} แล้ว {d.submittedCount}/{d.indicatorCount}</span>
              </li>
            ))}
          </ul>
        )}
        <p className={CARD_FOOT}>
          คะแนนผลการดำเนินงาน = ผลรวม (คะแนนรายตัวชี้วัด × น้ำหนัก ÷ 100) − หักคะแนน · น้ำหนักรวมของแต่ละส่วนงาน = 100 คะแนนเต็มจึงเป็น 5 เท่ากันทุกหน่วย ·
          ดูน้ำหนักและคะแนนรายตัวชี้วัดได้ที่หน้ารายละเอียดของแต่ละส่วนงาน
        </p>
      </section>
    </div>
  );
}
