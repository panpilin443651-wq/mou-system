import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { ROLE_LABEL, canViewDashboard, homePath } from "@/lib/permissions";
import { db } from "@/lib/db";
import { getViewFiscalYear } from "@/lib/view-year";
import {
  ALERT_KIND_LABEL,
  REPORT_STATE_META,
  defaultTrackingQuarter,
  formatScore,
  getTrackingOverview,
  parseQuarter,
  trackingYear,
  type DepartmentTracking,
} from "@/lib/tracking";
import { formatThaiDate } from "@/lib/datetime";
import type { DepartmentScoreRow } from "@/lib/department-scores";
import { DonutChart, LineChart, SERIES_COLORS } from "@/components/charts";
import {
  CARD,
  CARD_BODY,
  CARD_FOOT,
  CARD_HEAD,
  DeltaText,
  EmptyState,
  KpiCard,
  PassBadge,
  QuarterTabs,
} from "@/components/tracking-ui";
import { YearScoreChart } from "./year-score-chart";

export const dynamic = "force-dynamic";
export const metadata = { title: "ภาพรวม | ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน" };

// ============================================================================
// หน้าภาพรวมสำหรับผู้บริหารและส่วนกลาง
// ============================================================================
// อ่านจากบนลงล่างตามคำถามที่ผู้บริหารถาม:
//   1. ส่งรายงานกันครบหรือยัง (การ์ดแถวแรก + โดนัท + รายการที่ต้องติดตาม)
//   2. ผลงานเป็นอย่างไร (การ์ดแถวสอง + กราฟแท่งรายส่วนงาน)
//   3. ดีขึ้นหรือแย่ลง (กราฟเส้นแนวโน้ม + เทียบปีก่อน)
//   4. แต่ละสายบังคับบัญชาเป็นอย่างไร
//
// ตัวเลขทุกตัวมาจาก lib/tracking.ts ที่คำนวณจากฐานข้อมูลสดทุกครั้ง
// (เดิมคะแนนอ่านจากไฟล์ department-scores.json ซึ่งมีแค่ปี 2569 และไม่เปลี่ยนตามการแก้คะแนนในระบบ
//  ส่วนกลางให้ใช้คะแนนรวมจากคะแนน MOU รายตัวชี้วัดแทน 2 ธ.ค. 2569)
// ============================================================================

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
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
  const data = await getTrackingOverview(user, year, quarter);
  const t = data.totals;

  const commandLines = await db.commandLine.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { name: true },
  });

  const scoreLabel = data.scoreQuarter ? `ณ ไตรมาส ${data.scoreQuarter}` : "";
  const counted = t.departments - (data.departments.filter((d) => d.state === "NO_INDICATORS").length);

  // ---- กราฟแท่ง: แปลงเป็นรูปแบบที่กราฟเดิมรับ (กราฟนี้ส่วนกลางออกแบบไว้แล้ว) ----
  const barRows: DepartmentScoreRow[] = data.departments.map((d) => ({
    rank: d.rank ?? 0,
    code: d.code,
    sourceName: d.code,
    quarterScores: { "1": d.quarterScores[0], "2": d.quarterScores[1], "3": d.quarterScores[2], "4": d.quarterScores[3] },
    yearScore: d.score,
    line: d.commandLine,
    inSystem: true,
  }));

  // ---- กราฟเส้น: หนึ่งเส้นต่อหนึ่งปีบัญชี แกนนอนเป็นไตรมาส ----
  const trendYears = [...new Set(data.trend.map((p) => p.year))].slice(-4);
  const series = trendYears.map((y, i) => ({
    label: `ปีบัญชี ${y}`,
    values: [1, 2, 3, 4].map((q) => data.trend.find((p) => p.year === y && p.quarter === q)?.average ?? null),
    ...SERIES_COLORS[i % SERIES_COLORS.length],
  }));

  const lineGroups = [...commandLines.map((l) => l.name), null].map((name) => {
    const rows = data.departments
      .filter((d) => d.commandLine === name)
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const scored = rows.filter((r) => r.score !== null);
    return {
      name: name ?? "ยังไม่ระบุสาย",
      rows,
      average: scored.length === 0 ? null : scored.reduce((s, r) => s + r.score!, 0) / scored.length,
    };
  }).filter((g) => g.rows.length > 0);

  const quarterHref = (q: number) => `/dashboard?q=${q}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">ภาพรวมการติดตามผลตามบันทึกข้อตกลง (MOU)</h1>
          <p className="mt-1 text-sm text-slate-600">
            {user.name} · {ROLE_LABEL[user.role]} · ปีบัญชี {year.year} · สถานะการรายงานไตรมาส {quarter}
            {data.departments[0] && ` (ปิดรับผล ${formatThaiDate(data.departments[0].closeAt)})`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <QuarterTabs current={quarter} hrefFor={quarterHref} />
          <a
            href={`/api/export/summary?q=${quarter}`}
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-surface px-4 text-sm font-medium transition hover:bg-slate-50"
          >
            ดาวน์โหลด Excel
          </a>
        </div>
      </div>

      {/* ---- แถวที่ 1: สถานะการรายงาน ---- */}
      <section aria-label="สถานะการรายงานผล">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <KpiCard label="ส่วนงานทั้งหมด" value={t.departments.toLocaleString("th-TH")} hint={`${t.indicatorCount.toLocaleString("th-TH")} ตัวชี้วัด`} tone="brand" href="/departments" />
          <KpiCard label="รายงานผลแล้ว" value={t.reported.toLocaleString("th-TH")} hint="กดส่งผลครบทุกตัวชี้วัด" tone="good" href={`/departments?q=${quarter}&status=REPORTED`} />
          <KpiCard label="อยู่ระหว่างดำเนินการ" value={t.inProgress.toLocaleString("th-TH")} hint="ส่งบางส่วน / บันทึกร่างไว้" tone="warn" href={`/departments?q=${quarter}&status=IN_PROGRESS`} />
          <KpiCard
            label="ยังไม่รายงาน"
            value={(t.notReported + t.overdue + t.notDue).toLocaleString("th-TH")}
            hint={t.overdue > 0 ? `เกินกำหนดแล้ว ${t.overdue} ส่วนงาน` : t.notDue > 0 ? "ยังไม่ถึงกำหนด" : "ยังไม่มีส่วนงานเกินกำหนด"}
            tone={t.overdue > 0 ? "bad" : "default"}
            href={`/departments?q=${quarter}&status=${t.overdue > 0 ? "OVERDUE" : "NOT_REPORTED"}`}
          />
          <KpiCard
            label="ร้อยละความสำเร็จการรายงาน"
            value={`${t.successPct.toLocaleString("th-TH")}%`}
            hint={`ส่งแล้ว ${t.submittedIndicators.toLocaleString("th-TH")}/${t.indicatorCount.toLocaleString("th-TH")} ตัวชี้วัด`}
            tone={t.successPct >= 100 ? "good" : t.successPct >= 50 ? "warn" : "bad"}
          />
        </dl>
      </section>

      {/* ---- แถวที่ 2: คะแนน MOU ---- */}
      <section aria-label="คะแนน MOU">
        <dl className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <KpiCard
            label={`คะแนนเฉลี่ยรวม MOU ${scoreLabel}`}
            value={formatScore(t.averageScore)}
            hint={data.scoreQuarter ? `เต็ม 5 · เฉลี่ย ${t.departments - t.notEvaluated} ส่วนงานที่มีคะแนน` : `ปีบัญชี ${year.year} ยังไม่มีคะแนน MOU`}
            tone="brand"
            href="/scores"
          />
          <KpiCard label={`ผ่านเกณฑ์ (≥ ${year.passScore.toFixed(3)})`} value={t.passed.toLocaleString("th-TH")} hint={t.notEvaluated > 0 ? `ยังไม่ประเมิน ${t.notEvaluated} ส่วนงาน` : "ส่วนงาน"} tone="good" href="/scores?filter=pass" />
          <KpiCard label="ไม่ผ่านเกณฑ์" value={t.failed.toLocaleString("th-TH")} hint="ส่วนงาน" tone={t.failed > 0 ? "bad" : "default"} href="/scores?filter=fail" />
          <KpiCard
            label={data.prevYear ? `เทียบปีบัญชี ${data.prevYear.year}` : "เทียบปีก่อน"}
            value={t.comparable === 0 ? "–" : `▲${t.improved} ▼${t.declined}`}
            hint={
              t.comparable === 0
                ? data.prevYear
                  ? "ยังไม่มีคะแนนพอเทียบได้ทั้งสองปี"
                  : "ไม่มีข้อมูลปีก่อน"
                : `คะแนนเพิ่มขึ้น ${t.improved} · ลดลง ${t.declined}${t.unchanged ? ` · เท่าเดิม ${t.unchanged}` : ""} ส่วนงาน`
            }
            tone={t.comparable === 0 ? "default" : t.improved >= t.declined ? "good" : "warn"}
          />
        </dl>
        {!data.scoreQuarter && (
          <p className="mt-3 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
            ปีบัญชี {year.year} ยังไม่มีคะแนน MOU ที่ส่วนกลางประเมิน คะแนนจะแสดงเมื่อกรอกคะแนนรายตัวชี้วัดแล้ว
            {data.prevYear && ` · ดูคะแนนปี ${data.prevYear.year} ได้จากแถบ "ปีบัญชีที่แสดง" ด้านบน`}
          </p>
        )}
      </section>

      {/* ---- สถานะ (โดนัท) + สิ่งที่ต้องติดตาม ---- */}
      <div className="grid gap-6 lg:grid-cols-5">
        <section className={`${CARD} min-w-0 lg:col-span-2`}>
          <div className={CARD_HEAD}>
            <h2 className="font-semibold">สถานะการรายงานผลไตรมาส {quarter}</h2>
            <p className="mt-0.5 text-sm text-slate-600">นับเป็นส่วนงาน · &quot;รายงานแล้ว&quot; = หัวหน้าส่วนงานกดส่งผลครบทุกตัวชี้วัด</p>
          </div>
          <div className={CARD_BODY}>
            <DonutChart
              ariaLabel={`สถานะการรายงานผลไตรมาส ${quarter}`}
              centerValue={`${t.reported}/${counted}`}
              centerLabel="รายงานแล้ว"
              segments={(["REPORTED", "IN_PROGRESS", "NOT_REPORTED", "OVERDUE", "NOT_DUE"] as const)
                .map((s) => ({
                  label: REPORT_STATE_META[s].label,
                  value: data.departments.filter((d) => d.state === s).length,
                  fill: REPORT_STATE_META[s].fill,
                  dot: REPORT_STATE_META[s].dot,
                }))
                .filter((s) => s.value > 0 || s.label !== REPORT_STATE_META.NOT_DUE.label)}
            />
          </div>
        </section>

        <section className={`${CARD} min-w-0 lg:col-span-3`}>
          <div className={`${CARD_HEAD} flex items-baseline justify-between gap-3`}>
            <div>
              <h2 className="font-semibold">เรื่องที่ต้องติดตาม</h2>
              <p className="mt-0.5 text-sm text-slate-600">คำนวณจากข้อมูลจริง ณ ตอนเปิดหน้า · เรียงจากเร่งด่วนที่สุด</p>
            </div>
            <Link href={`/follow-up?q=${quarter}`} className="shrink-0 text-sm font-medium text-brand-ink hover:underline">
              ดูทั้งหมด ({data.alerts.length}) →
            </Link>
          </div>
          {data.alerts.length === 0 ? (
            <p className={`${CARD_BODY} text-sm text-slate-600`}>ไม่มีเรื่องที่ต้องติดตามในไตรมาสนี้</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.alerts.slice(0, 7).map((a, i) => (
                <li key={i}>
                  <Link href={a.href} className="flex items-start gap-3 px-5 py-3 transition hover:bg-slate-50 sm:px-6">
                    <span
                      className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${
                        a.severity === "high" ? "bg-red-600" : a.severity === "medium" ? "bg-amber-500" : "bg-sky-500"
                      }`}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{a.title}</span>
                      <span className="block text-xs text-slate-500">
                        {ALERT_KIND_LABEL[a.kind]} · {a.detail}
                        {a.dueAt && ` · กำหนด ${formatThaiDate(a.dueAt)}`}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* ---- คะแนนรายส่วนงาน ---- */}
      {data.scoreQuarter ? (
        <section className={CARD}>
          <div className={`${CARD_BODY} pt-6`}>
            <YearScoreChart
              rows={barRows}
              myCode={null}
              hrefFor={(code) => {
                const d = data.departments.find((x) => x.code === code);
                return d ? `/departments/${d.id}` : null;
              }}
              title={`คะแนนรวม MOU แต่ละส่วนงาน ${scoreLabel}`}
              axisLabel={`คะแนนรวม MOU ${scoreLabel}`}
            />
          </div>
          <p className={CARD_FOOT}>
            ปีบัญชี {year.year} · คะแนนรวม = ผลรวม (คะแนนรายตัวชี้วัด × น้ำหนัก ÷ 100) จากคะแนน MOU ที่ส่วนกลางประเมิน ·
            เกณฑ์ผ่าน ≥ {year.passScore.toFixed(3)} · คะแนนเต็ม 5 · กดชื่อส่วนงานเพื่อดูรายละเอียด
          </p>
        </section>
      ) : null}

      {/* ---- แนวโน้ม ---- */}
      <section className={CARD}>
        <div className={CARD_HEAD}>
          <h2 className="font-semibold">แนวโน้มคะแนนเฉลี่ยรวม MOU ย้อนหลังตามปีบัญชี</h2>
          <p className="mt-0.5 text-sm text-slate-600">คะแนนเฉลี่ยของทุกส่วนงานที่มีคะแนน แยกรายไตรมาส · เส้นประสีแดง = เกณฑ์ผ่านของปี {year.year}</p>
        </div>
        <div className={CARD_BODY}>
          {series.length === 0 ? (
            <EmptyState title="ยังไม่มีคะแนน MOU ในระบบ" />
          ) : (
            <>
              <LineChart
                ariaLabel="แนวโน้มคะแนนเฉลี่ยรวม MOU รายไตรมาส แยกตามปีบัญชี"
                xLabels={["ไตรมาส 1", "ไตรมาส 2", "ไตรมาส 3", "ไตรมาส 4"]}
                series={series}
                threshold={{ value: year.passScore, label: `เกณฑ์ผ่าน ${year.passScore.toFixed(2)}` }}
              />
              {series.length === 1 && (
                <p className="mt-2 text-center text-xs text-slate-500">
                  มีคะแนนในระบบเพียงปีบัญชีเดียว เส้นของปีถัดไปจะปรากฏเมื่อมีการประเมินคะแนน
                </p>
              )}
            </>
          )}
        </div>
      </section>

      {/* ---- แยกตามสายบังคับบัญชา ---- */}
      {data.scoreQuarter && (
        <section className={CARD}>
          <div className={CARD_HEAD}>
            <h2 className="font-semibold">คะแนนแยกตามสายบังคับบัญชา</h2>
            <p className="mt-0.5 text-sm text-slate-600">คะแนนรวม MOU {scoreLabel} · แต่ละสายเรียงจากคะแนนมากไปน้อย · สายตั้งค่าได้ที่ ตั้งค่าระบบ &gt; สายบังคับบัญชา</p>
          </div>
          <div className={`${CARD_BODY} grid gap-6 lg:grid-cols-2`}>
            {lineGroups.map((g) => (
              <div key={g.name} className="min-w-0">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-semibold text-brand-ink">
                    {g.name} <span className="text-sm font-normal text-slate-500">{g.rows.length} ส่วนงาน</span>
                  </h3>
                  <p className="text-sm text-slate-600">
                    เฉลี่ย <span className="font-semibold tabular-nums text-brand-ink">{formatScore(g.average)}</span>
                  </p>
                </div>
                <LineTable rows={g.rows} />
              </div>
            ))}
          </div>
          <p className={CARD_FOOT}>&quot;ลำดับ&quot; คือลำดับเทียบกับทุกส่วนงาน ไม่ใช่ลำดับภายในสาย</p>
        </section>
      )}
    </div>
  );
}

function LineTable({ rows }: { rows: DepartmentTracking[] }) {
  return (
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
          {rows.map((d, i) => (
            <tr key={d.id} className={`border-b border-slate-200 ${i % 2 ? "bg-slate-50" : ""}`}>
              <td className="px-3 py-2 text-center tabular-nums text-slate-500">{d.rank ?? "–"}</td>
              <td className="px-3 py-2">
                <Link href={`/departments/${d.id}`} className="font-medium text-brand-ink hover:underline" title={d.name}>
                  {d.code}
                </Link>
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{formatScore(d.score)}</td>
              <td className="px-3 py-2 text-right"><DeltaText delta={d.delta} /></td>
              <td className="px-3 py-2 text-center"><PassBadge pass={d.pass} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
