import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { canViewDashboard, homePath, isDepartmentRole } from "@/lib/permissions";
import { getViewFiscalYear } from "@/lib/view-year";
import { deductionLabel } from "@/lib/mou-scores";
import { formatThaiDateTime } from "@/lib/datetime";
import {
  FOLLOW_UP_LABEL,
  REPORT_STATE_META,
  defaultTrackingQuarter,
  formatScore,
  getTrackingOverview,
  parseQuarter,
  trackingYear,
} from "@/lib/tracking";
import {
  DonutChart,
  GaugeChart,
  LineChart,
  PieChart,
  SCORE_BANDS,
  SERIES_COLORS,
  Sparkline,
  scoreBandIndex,
} from "@/components/charts";
import { EmptyState, QuarterTabs } from "@/components/tracking-ui";
import { DashboardTable, type DashboardRow } from "./dashboard-table";
import { scoreBand } from "@/lib/score-bands";
import { ScoreBandLegend, ScoreChip } from "@/components/score-band-legend";
import { ExecutiveLineNote } from "@/components/executive-line-note";

export const dynamic = "force-dynamic";
export const metadata = { title: "ภาพรวม | ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน" };

// ============================================================================
// หน้าภาพรวมสำหรับผู้บริหารและส่วนกลาง - จัดวางตามแบบที่ส่วนกลางให้มา (2 ธ.ค. 2569)
// ============================================================================
//   แถว 1  การ์ด: ส่วนงานทั้งหมด · รายงานผลแล้ว · อยู่ระหว่างดำเนินการ · คะแนนเฉลี่ยรวม
//   แถว 2  โดนัทสถานะการรายงาน · เกจคะแนนโดยรวม · แนวโน้มคะแนนรายปี
//   แถว 3  สัดส่วนตามระดับคะแนน · 5 อันดับสูงสุด · สถานะการรายงานรายส่วนงาน
//   แถว 4  ตารางรายละเอียดรายส่วนงาน (ค้นหา / ดาวน์โหลด / ดูรายละเอียด)
//
// ปรับจากแบบให้ตรงกับระบบจริง: ใช้โทนสีเขียวเดิมของระบบ · คะแนนเต็ม 5 (ไม่ใช่ 100) ·
// ระดับคะแนนใช้ 5 ช่วงสีที่ส่วนกลางกำหนดไว้ในกราฟคะแนนเดิม
//
// คะแนนทุกจุด = คะแนนผลการดำเนินงานหลังหักคะแนน (ส่วนกลางยืนยัน 2 ธ.ค. 2569)
// คำนวณจากฐานข้อมูลสดผ่าน lib/tracking.ts ชุดเดียวกับหน้าอื่นและไฟล์ Excel
// กราฟแท่งรายส่วนงานและคะแนนแยกสายบังคับบัญชา ย้ายไปอยู่ที่หน้า "ติดตามคะแนน MOU"
// ============================================================================

const PANEL = "rounded-xl border border-slate-200 bg-surface p-5 shadow-sm";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  if (!canViewDashboard(user)) redirect(homePath(user));
  const sp = await searchParams;

  const view = await getViewFiscalYear();
  const year = view ? await trackingYear(view.id) : null;

  if (!year) {
    return (
      <div className="space-y-6">
        <h1 className="text-xl font-bold sm:text-2xl">ภาพรวม</h1>
        <EmptyState title="ยังไม่ได้ตั้งปีบัญชี">ส่วนกลางเพิ่มปีบัญชีได้ที่ ตั้งค่าระบบ &gt; ปีบัญชี</EmptyState>
      </div>
    );
  }

  const quarter = parseQuarter(sp.q, defaultTrackingQuarter(year.year));
  // ทุกตัวเลขเป็นของไตรมาสที่เลือก: สถานะการรายงาน คะแนน และการเทียบปีก่อน (ไตรมาสเดียวกัน)
  const data = await getTrackingOverview(user, year, quarter, { scoreQuarter: quarter });
  const t = data.totals;
  const sq = data.scoreQuarter;

  // ผู้ใช้ของส่วนงาน (ผู้รายงาน/หัวหน้า) - getTrackingOverview กรองมาให้เหลือส่วนงานตัวเองแล้ว
  // หน้านี้จึงแสดงตัวเลขระดับตัวชี้วัดของส่วนงานนั้นแทนการนับจำนวนส่วนงาน
  const own = isDepartmentRole(user.role);
  const mine = own ? (data.departments[0] ?? null) : null;
  if (own && !mine) {
    return (
      <div className="space-y-6">
        <h1 className="text-xl font-bold sm:text-2xl">แดชบอร์ดติดตามการรายงานผลการดำเนินงาน</h1>
        <EmptyState title="บัญชีนี้ยังไม่ได้ผูกกับส่วนงาน">ติดต่อส่วนกลางเพื่อกำหนดส่วนงานที่สังกัด</EmptyState>
      </div>
    );
  }
  const minePending = mine ? mine.draftCount + mine.missingCount : 0;
  // ---- ตัวเลขการ์ด ----
  const counted = data.departments.filter((d) => d.state !== "NO_INDICATORS").length;
  const pct = (n: number) => (counted === 0 ? 0 : Math.round((n / counted) * 10000) / 100);
  const notReportedAll = t.notReported + t.overdue + t.notDue;

  // คะแนนเฉลี่ยปีก่อน ณ ไตรมาสที่ใช้เทียบ (จากเส้นแนวโน้มชุดเดียวกัน)
  const prevAvg =
    data.prevYear?.quarter != null
      ? (data.trend.find((p) => p.year === data.prevYear!.year && p.quarter === data.prevYear!.quarter)?.average ?? null)
      : null;
  const avgDelta = t.averageScore !== null && prevAvg !== null ? Math.round((t.averageScore - prevAvg) * 1000) / 1000 : null;

  // แนวโน้มรายปี: จุดคะแนนเฉลี่ยรายไตรมาส ตั้งแต่ไตรมาส 1 ถึงไตรมาสที่เลือก แยกเส้นตามปีบัญชี
  // (เลือกไตรมาส 3 = พล็อตไตรมาส 1-3 · ไตรมาสที่ยังไม่มีคะแนนไม่มีจุด)
  const trendQuarters = Array.from({ length: quarter }, (_, i) => i + 1);
  const yearly = [...new Set(data.trend.map((p) => p.year))]
    .sort((a, b) => a - b)
    .filter((y) => y <= year.year)
    .slice(-3)
    .map((y, i) => ({
      label: `ปีบัญชี ${y}`,
      values: trendQuarters.map((q) => data.trend.find((p) => p.year === y && p.quarter === q)?.average ?? null),
      ...SERIES_COLORS[i % SERIES_COLORS.length],
    }));
  const hasTrend = yearly.some((s) => s.values.some((v) => v !== null));

  // สัดส่วนตามระดับคะแนน
  const scored = data.departments.filter((d) => d.score !== null);
  const bandCounts = SCORE_BANDS.map(() => 0);
  for (const d of scored) bandCounts[scoreBandIndex(d.score!)]++;
  const bandSegments = SCORE_BANDS.map((b, i) => ({ label: `${b.label} คะแนน`, value: bandCounts[i], fill: b.fill, dot: b.dot })).reverse();

  const top5 = [...scored].sort((a, b) => b.score! - a.score! || a.code.localeCompare(b.code, "th")).slice(0, 5);

  // ---- ตาราง ----
  const tableRows: DashboardRow[] = [...data.departments]
    .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || a.code.localeCompare(b.code, "th"))
    .map((d) => ({
      id: d.id,
      rank: d.rank,
      code: d.code,
      name: d.name,
      stateLabel: REPORT_STATE_META[d.state].label,
      stateBadge: REPORT_STATE_META[d.state].badge,
      submittedPct: d.submittedPct,
      submittedText: `${d.submittedCount}/${d.indicatorCount}`,
      score: d.score,
      delta: d.delta,
      note: [
        d.deductionItems.length ? d.deductionItems.map((x) => `${deductionLabel(x.category)} ${x.points}`).join(", ") : null,
        d.returnedCount ? `ถูกตีกลับรอแก้ ${d.returnedCount}` : null,
        d.followUp ? `ติดตาม: ${FOLLOW_UP_LABEL[d.followUp.status]}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    }));

  const urgent = data.alerts.filter((a) => a.severity === "high").length;

  return (
    <div className="space-y-5">
      {/* ---- หัวหน้า ---- */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold leading-snug sm:text-2xl">แดชบอร์ดติดตามการรายงานผลการดำเนินงาน</h1>
          <p className="mt-0.5 text-base font-semibold leading-snug text-brand-ink sm:text-lg">
            {mine
              ? `และติดตามผลคะแนนตามบันทึกข้อตกลงของ ${mine.code} ${mine.name}`
              : user.lineDepartmentIds && user.role === "EXECUTIVE"
                ? `และติดตามผลคะแนนตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน ส่วนงานตามสายบังคับบัญชา จำนวน ${t.departments} ส่วนงาน`
                : `และติดตามผลคะแนนตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน จำนวน ${t.departments} ส่วนงาน`}
          </p>
          <div className="mt-2"><ExecutiveLineNote user={user} /></div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
          <span>สถานะการรายงาน:</span>
          <QuarterTabs current={quarter} hrefFor={(q) => `/dashboard?q=${q}`} />
        </div>
        {data.alerts.length > 0 && (
          <Link
            href={`/follow-up?q=${quarter}`}
            className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium ring-1 transition ${
              urgent ? "bg-red-50 text-red-800 ring-red-200 hover:bg-red-100" : "bg-amber-50 text-amber-900 ring-amber-200 hover:bg-amber-100"
            }`}
          >
            ⚠ เรื่องที่ต้องติดตาม {data.alerts.length} เรื่อง{urgent ? ` (เร่งด่วน ${urgent})` : ""} →
          </Link>
        )}
      </div>

      {/* ---- แถว 1: การ์ด ---- */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {mine ? (
          <>
            <StatCard icon="doc" tone="blue" label="ตัวชี้วัดทั้งหมด" value={mine.indicatorCount} unit="ตัวชี้วัด" hint={`ไตรมาส ${quarter} · ${REPORT_STATE_META[mine.state].label}`} href="/indicators" />
            <StatCard
              icon="check"
              tone="green"
              label="ส่งผลแล้ว"
              value={mine.submittedCount}
              unit="ตัวชี้วัด"
              pill={`${mine.submittedPct.toFixed(2)}%`}
              bar={mine.submittedPct}
              href="/reports"
            />
            <StatCard
              icon="clock"
              tone="orange"
              label="ยังไม่ส่งผล"
              value={minePending}
              unit="ตัวชี้วัด"
              hint={`บันทึกร่าง ${mine.draftCount} · ยังไม่มีข้อมูล ${mine.missingCount}${mine.returnedCount ? ` · ถูกตีกลับ ${mine.returnedCount}` : ""}`}
              href="/reports"
            />
          </>
        ) : (
          <>
        <StatCard icon="doc" tone="blue" label="จำนวนส่วนงานทั้งหมด" value={t.departments} unit="ส่วนงาน" hint={`${t.indicatorCount.toLocaleString("th-TH")} ตัวชี้วัด`} href="/departments" />
        <StatCard
          icon="check"
          tone="green"
          label="รายงานผลแล้ว"
          value={t.reported}
          unit="ส่วนงาน"
          pill={`${pct(t.reported).toFixed(2)}%`}
          bar={pct(t.reported)}
          href={`/departments?q=${quarter}&status=REPORTED`}
        />
        <StatCard
          icon="clock"
          tone="orange"
          label="อยู่ระหว่างดำเนินการ"
          value={t.inProgress}
          unit="ส่วนงาน"
          pill={`${pct(t.inProgress).toFixed(2)}%`}
          bar={pct(t.inProgress)}
          href={`/departments?q=${quarter}&status=IN_PROGRESS`}
        />
          </>
        )}
        <div className="rounded-xl border border-slate-200 bg-surface p-4 shadow-sm">
          <div className="flex items-start gap-3">
            <Icon name="star" tone="purple" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{mine ? "คะแนนของส่วนงาน" : "คะแนนเฉลี่ยรวม"}</p>
              <div className="mt-1 flex items-end justify-between gap-2">
                <p className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-bold tabular-nums">{formatScore(t.averageScore)}</span>
                  <span className="text-sm text-slate-600">คะแนน</span>
                </p>
                <Sparkline
                  values={data.trend.map((p) => p.average).filter((v): v is number => v !== null)}
                  ariaLabel="แนวโน้มคะแนนเฉลี่ยรายไตรมาส"
                />
              </div>
              <p className="mt-0.5 text-xs">
                {avgDelta !== null ? (
                  <span className={avgDelta >= 0 ? "font-semibold text-emerald-700" : "font-semibold text-red-700"}>
                    {avgDelta >= 0 ? "▲ +" : "▼ −"}
                    {Math.abs(avgDelta).toFixed(3)} <span className="font-normal text-slate-500">จากปีก่อน</span>
                  </span>
                ) : (
                  <span className="text-slate-500">
                    {t.averageScore !== null ? `เต็ม 5 · หลังหักคะแนน ณ ไตรมาส ${sq}` : `ไตรมาส ${quarter} ยังไม่มีคะแนน`}
                    {mine?.rank ? ` · ลำดับที่ ${mine.rank}` : ""}
                  </span>
                )}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ---- แถว 2 ---- */}
      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <section className={PANEL}>
          <PanelTitle icon="bars">ภาพรวมการรายงานผล ไตรมาส {quarter}</PanelTitle>
          <div className="mt-4">
            {mine ? (
              <>
                <DonutChart
                  ariaLabel={`สถานะการส่งผลรายตัวชี้วัด ไตรมาส ${quarter}`}
                  centerValue={`${mine.submittedPct.toFixed(2)}%`}
                  centerLabel="ส่งผลแล้ว"
                  segments={[
                    { label: "ส่งผลแล้ว", value: mine.submittedCount, fill: REPORT_STATE_META.REPORTED.fill, dot: REPORT_STATE_META.REPORTED.dot },
                    { label: "บันทึกร่าง", value: mine.draftCount, fill: REPORT_STATE_META.IN_PROGRESS.fill, dot: REPORT_STATE_META.IN_PROGRESS.dot },
                    {
                      label: mine.state === "OVERDUE" ? "ยังไม่มีข้อมูล (เกินกำหนด)" : "ยังไม่มีข้อมูล",
                      value: mine.missingCount,
                      fill: REPORT_STATE_META[mine.state === "OVERDUE" ? "OVERDUE" : "NOT_REPORTED"].fill,
                      dot: REPORT_STATE_META[mine.state === "OVERDUE" ? "OVERDUE" : "NOT_REPORTED"].dot,
                    },
                  ]}
                />
                <p className="mt-3 text-center text-sm text-slate-600">
                  สถานะส่วนงาน: <strong>{REPORT_STATE_META[mine.state].label}</strong> · หน่วยนับ = ตัวชี้วัด
                </p>
              </>
            ) : (
            <DonutChart
              ariaLabel={`สถานะการรายงานผลไตรมาส ${quarter}`}
              centerValue={`${pct(t.reported).toFixed(2)}%`}
              centerLabel="รายงานแล้ว"
              segments={[
                { label: `รายงานแล้ว`, value: t.reported, fill: REPORT_STATE_META.REPORTED.fill, dot: REPORT_STATE_META.REPORTED.dot },
                { label: `อยู่ระหว่างดำเนินการ`, value: t.inProgress, fill: REPORT_STATE_META.IN_PROGRESS.fill, dot: REPORT_STATE_META.IN_PROGRESS.dot },
                { label: `ยังไม่รายงาน`, value: t.notReported + t.notDue, fill: REPORT_STATE_META.NOT_REPORTED.fill, dot: REPORT_STATE_META.NOT_REPORTED.dot },
                { label: `เกินกำหนด`, value: t.overdue, fill: REPORT_STATE_META.OVERDUE.fill, dot: REPORT_STATE_META.OVERDUE.dot },
              ]}
            />
            )}
          </div>
        </section>

        <section className={PANEL}>
          <PanelTitle icon="trophy">ผลคะแนนโดยรวม</PanelTitle>
          <div className="mt-3">
            <GaugeChart
              value={t.averageScore}
              max={5}
              arcClass={scoreBand(t.averageScore)?.stroke ?? "stroke-brand-600"}
              threshold={year.passScore}
              valueLabel={formatScore(t.averageScore)}
              unitLabel={t.averageScore !== null ? `คะแนน (เต็ม 5) ณ ไตรมาส ${sq}` : `ไตรมาส ${quarter} ยังไม่มีคะแนน`}
              ariaLabel={`คะแนนเฉลี่ยรวม ${formatScore(t.averageScore)} จาก 5`}
            />
          </div>
          <div className="mt-2 flex flex-wrap justify-center gap-2 text-sm">
            {avgDelta !== null && (
              <span className={`rounded-full px-3 py-1 font-medium ${avgDelta >= 0 ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
                {avgDelta >= 0 ? "▲ +" : "▼ −"}
                {Math.abs(avgDelta).toFixed(3)} จากปีก่อนหน้า
              </span>
            )}
            {mine ? (
              <>
                {mine.pass !== null && (
                  <span className={`rounded-full px-3 py-1 ${mine.pass ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
                    {mine.pass ? "ผ่านเกณฑ์" : "ไม่ผ่านเกณฑ์"}
                  </span>
                )}
                {mine.rank !== null && <span className="rounded-full bg-violet-50 px-3 py-1 text-violet-800">ลำดับที่ {mine.rank}</span>}
                {mine.deduction > 0 && <span className="rounded-full bg-amber-50 px-3 py-1 text-amber-900">หักคะแนน {mine.deduction.toFixed(4)}</span>}
              </>
            ) : (
              <>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-800">ผ่านเกณฑ์ {t.passed}</span>
                <span className="rounded-full bg-red-50 px-3 py-1 text-red-800">ไม่ผ่าน {t.failed}</span>
              </>
            )}
          </div>
          <p className="mt-2 text-center text-xs text-slate-500">
            เกณฑ์ผ่าน ≥ {year.passScore.toFixed(3)} (ขีดแดง)
            {!mine && t.comparable > 0 && ` · เทียบปีก่อน ดีขึ้น ${t.improved} · ลดลง ${t.declined} ส่วนงาน`}
            {!mine && t.notEvaluated > 0 && ` · ยังไม่ประเมิน ${t.notEvaluated}`}
            {mine && mine.score === null && " · ยังไม่ได้ประเมิน"}
          </p>
        </section>

        <section className={PANEL}>
          <PanelTitle icon="trend">แนวโน้มผลคะแนนรายปี</PanelTitle>
          <div className="mt-2">
            {!hasTrend ? (
              <p className="py-10 text-center text-sm text-slate-500">ยังไม่มีคะแนน MOU ถึงไตรมาส {quarter}</p>
            ) : (
              <>
                <LineChart
                  ariaLabel={`คะแนนเฉลี่ยหลังหักคะแนน ไตรมาส 1 ถึง ${quarter} แยกตามปีบัญชี`}
                  xLabels={trendQuarters.map((q) => `ไตรมาส ${q}`)}
                  series={yearly}
                  compact
                  threshold={{ value: year.passScore, label: `เกณฑ์ผ่าน ${year.passScore.toFixed(2)}` }}
                />
                <p className="mt-1 text-center text-xs text-slate-500">
                  {yearly.length === 1 && `${yearly[0].label} · `}คะแนนเฉลี่ยรายไตรมาส ตั้งแต่ไตรมาส 1 ถึงไตรมาส {quarter} · ไตรมาสที่ยังไม่มีคะแนนจะไม่มีจุด
                </p>
              </>
            )}
          </div>
        </section>
      </div>

      {/* ---- แถว 3 (เทียบระหว่างส่วนงาน จึงไม่แสดงให้ผู้ใช้ของส่วนงานที่เห็นหน่วยเดียว) ---- */}
      {!mine && (
      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <section className={PANEL}>
          <PanelTitle icon="pie">สัดส่วนผลคะแนนตามระดับคะแนน</PanelTitle>
          {scored.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">ยังไม่มีคะแนน</p>
          ) : (
            <div className="mt-4 @container">
            <div className="flex flex-col items-center gap-4 @sm:flex-row">
              <PieChart segments={bandSegments} ariaLabel="จำนวนส่วนงานแยกตามช่วงคะแนน" />
              <ul className="w-full space-y-1.5 text-sm">
                {bandSegments.map((b) => (
                  <li key={b.label} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      <span className={`h-3 w-3 shrink-0 rounded-full ${b.dot}`} aria-hidden />
                      {b.label}
                    </span>
                    <span className="whitespace-nowrap font-semibold tabular-nums">{b.value} <span className="font-normal text-slate-500">ส่วนงาน</span></span>
                  </li>
                ))}
              </ul>
            </div>
            </div>
          )}
        </section>

        <section className={PANEL}>
          <PanelTitle icon="star">อันดับผลคะแนนสูงสุด 5 อันดับ</PanelTitle>
          {top5.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">ยังไม่มีคะแนน</p>
          ) : (
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 text-center font-medium">อันดับ</th>
                  <th className="py-2 text-left font-medium">ส่วนงาน / หน่วยงาน</th>
                  <th className="py-2 text-right font-medium">คะแนน</th>
                </tr>
              </thead>
              <tbody>
                {top5.map((d) => (
                  <tr key={d.id} className="border-b border-slate-100 last:border-0">
                    <td className="py-2 text-center text-lg leading-none">
                      {d.rank === 1 ? "🥇" : d.rank === 2 ? "🥈" : d.rank === 3 ? "🥉" : <span className="text-sm tabular-nums text-slate-600">{d.rank}</span>}
                    </td>
                    <td className="py-2">
                      <Link href={`/departments/${d.id}`} className="hover:underline" title={d.code}>
                        {d.name}
                      </Link>
                    </td>
                    <td className="py-2 text-right font-semibold tabular-nums"><ScoreChip score={d.score} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className={PANEL}>
          <PanelTitle icon="list">สถานะการรายงานผลรายส่วนงาน</PanelTitle>
          <ul className="mt-5 space-y-5 text-sm">
            {[
              { label: "รายงานแล้ว", n: t.reported, bar: "bg-emerald-600" },
              { label: "อยู่ระหว่างดำเนินการ", n: t.inProgress, bar: "bg-amber-500" },
              { label: "ยังไม่รายงาน", n: notReportedAll, bar: "bg-slate-400", extra: t.overdue ? `เกินกำหนด ${t.overdue}` : null },
            ].map((s) => (
              <li key={s.label} className="space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">
                    {s.label}
                    {s.extra && <span className="ml-1.5 text-xs font-normal text-red-700">({s.extra})</span>}
                  </span>
                  <span className="whitespace-nowrap text-slate-700">
                    <span className="font-semibold tabular-nums">{s.n}</span> ส่วนงาน ({pct(s.n).toFixed(2)}%)
                  </span>
                </div>
                <span className="block h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                  <span className={`block h-full rounded-full ${s.bar}`} style={{ width: `${pct(s.n)}%` }} />
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-xs text-slate-500">
            &quot;รายงานแล้ว&quot; = หัวหน้าส่วนงานกดส่งผลครบทุกตัวชี้วัดของไตรมาส {quarter}
          </p>
        </section>
      </div>
      )}

      {/* ---- แถว 4 ---- */}
      <DashboardTable rows={tableRows} quarter={quarter} exportHref={`/api/export/summary?q=${quarter}`} />
      <ScoreBandLegend className="rounded-lg bg-surface/95 px-4 py-2 shadow-sm" />

      <p className="rounded-lg bg-surface/95 px-4 py-3 text-xs text-slate-600 shadow-sm">
        ปีบัญชี {year.year} · คะแนนที่ได้ = คะแนนผลการดำเนินงานหลังหักคะแนน (ผลรวม คะแนนรายตัวชี้วัด × น้ำหนัก ÷ 100 แล้วหักตามที่ส่วนกลางกำหนด) คะแนนเต็ม 5
        {sq ? ` ณ ไตรมาส ${sq}` : ""} · เปรียบเทียบกับปีก่อน ณ ไตรมาสเดียวกัน · ข้อมูล ณ {formatThaiDateTime(new Date())}
        {!mine && (
          <>
            {" "}· กราฟแท่งรายส่วนงานและคะแนนแยกสายบังคับบัญชาอยู่ที่{" "}
            <Link href="/scores" className="text-brand-ink underline">ติดตามคะแนน MOU</Link>
          </>
        )}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ชิ้นส่วนของหน้านี้
// ---------------------------------------------------------------------------

const ICON_PATH = {
  doc: "M9 12h6m-6 4h6M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z",
  check: "m5 13 4 4L19 7",
  clock: "M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  star: "M11.48 3.5a.56.56 0 0 1 1.04 0l2.12 5.11a.56.56 0 0 0 .48.35l5.52.44c.5.04.7.66.32.99l-4.2 3.6a.56.56 0 0 0-.18.56l1.28 5.39a.56.56 0 0 1-.84.61l-4.72-2.89a.56.56 0 0 0-.59 0l-4.72 2.89a.56.56 0 0 1-.84-.61l1.28-5.39a.56.56 0 0 0-.18-.56l-4.2-3.6a.56.56 0 0 1 .32-.99l5.52-.44a.56.56 0 0 0 .48-.35L11.48 3.5Z",
  bars: "M4 20V10m6 10V4m6 16v-7m4 7H2",
  trophy: "M8 21h8m-4-4v4m-5-17h10v5a5 5 0 0 1-10 0V4Zm10 2h3a3 3 0 0 1-3 3M7 6H4a3 3 0 0 0 3 3",
  trend: "M3 17l6-6 4 4 8-8m0 0h-5m5 0v5",
  pie: "M11 3.05A9 9 0 1 0 20.95 13H11V3.05ZM14 3.5V10h6.5A7.5 7.5 0 0 0 14 3.5Z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
} as const;

const TONE = {
  blue: "bg-sky-50 text-sky-600",
  green: "bg-emerald-50 text-emerald-600",
  orange: "bg-amber-50 text-amber-600",
  purple: "bg-violet-50 text-violet-600",
} as const;

function Icon({ name, tone }: { name: keyof typeof ICON_PATH; tone: keyof typeof TONE }) {
  return (
    <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ${TONE[tone]}`} aria-hidden>
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2.2}>
        <path strokeLinecap="round" strokeLinejoin="round" d={ICON_PATH[name]} />
      </svg>
    </span>
  );
}

function PanelTitle({ icon, children }: { icon: keyof typeof ICON_PATH; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 text-base font-bold">
      <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-brand-700" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d={ICON_PATH[icon]} />
      </svg>
      {children}
    </h2>
  );
}

function StatCard({
  icon,
  tone,
  label,
  value,
  unit,
  hint,
  pill,
  bar,
  href,
}: {
  icon: keyof typeof ICON_PATH;
  tone: keyof typeof TONE;
  label: string;
  value: number;
  unit: string;
  hint?: string;
  pill?: string;
  bar?: number;
  href: string;
}) {
  const barColor = tone === "green" ? "bg-emerald-600" : tone === "orange" ? "bg-amber-500" : "bg-sky-600";
  const pillColor = tone === "green" ? "bg-emerald-50 text-emerald-800" : tone === "orange" ? "bg-amber-50 text-amber-800" : "bg-sky-50 text-sky-800";
  return (
    <Link href={href} className="block rounded-xl border border-slate-200 bg-surface p-4 shadow-sm transition hover:border-brand-300 hover:shadow">
      <div className="flex items-start gap-3">
        <Icon name={icon} tone={tone} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{label}</p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-baseline gap-1.5">
              <span className="text-3xl font-bold tabular-nums">{value.toLocaleString("th-TH")}</span>
              <span className="text-sm text-slate-600">{unit}</span>
            </p>
            {pill && <span className={`rounded-full px-2.5 py-1 text-sm font-semibold tabular-nums ${pillColor}`}>{pill}</span>}
          </div>
          {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
        </div>
      </div>
      {bar !== undefined && (
        <span className="mt-3 block h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
          <span className={`block h-full rounded-full ${barColor}`} style={{ width: `${Math.min(100, bar)}%` }} />
        </span>
      )}
    </Link>
  );
}
