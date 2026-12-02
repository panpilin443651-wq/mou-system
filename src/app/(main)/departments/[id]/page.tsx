import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { canManageMouScores, isDepartmentRole } from "@/lib/permissions";
import { getViewFiscalYear } from "@/lib/view-year";
import { formatThaiDate, formatThaiDateTime } from "@/lib/datetime";
import { formatPct } from "@/lib/plan";
import { DEDUCTION_CATEGORIES, deductionLabel } from "@/lib/mou-scores";
import { DeductionEditor } from "./deduction-editor";
import {
  FOLLOW_UP_LABEL,
  defaultTrackingQuarter,
  formatScore,
  parseQuarter,
  trackingYear,
} from "@/lib/tracking";
import {
  REPORT_STATUS_LABEL,
  formatFileSize,
  getDepartmentDetail,
  type IndicatorDetail,
} from "@/lib/department-detail";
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
  StatusBadge,
} from "@/components/tracking-ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "รายละเอียดส่วนงาน | ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน" };

const STATUS_TONE: Record<IndicatorDetail["reportStatus"], string> = {
  SUBMITTED: "bg-emerald-50 text-emerald-800 ring-emerald-300",
  DRAFT: "bg-amber-50 text-amber-800 ring-amber-300",
  RETURNED: "bg-red-50 text-red-800 ring-red-300",
  NONE: "bg-slate-100 text-slate-600 ring-slate-200",
};

export default async function DepartmentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;

  const view = await getViewFiscalYear();
  const year = view ? await trackingYear(view.id) : null;
  if (!year) return <EmptyState title="ยังไม่ได้ตั้งปีบัญชี" />;

  const quarter = parseQuarter(sp.q, defaultTrackingQuarter(year.year));
  // คืน null ทั้งกรณีไม่พบและไม่มีสิทธิ์ ตอบ 404 เหมือนกัน ไม่บอกว่าส่วนงานนั้นมีอยู่
  const detail = await getDepartmentDetail(user, id, year, quarter);
  if (!detail) notFound();

  const { department: dept, row, overview, indicators } = detail;
  const sq = overview.scoreQuarter;
  const totalWeight = indicators.reduce((s, i) => s + i.weight, 0);
  const noScore = indicators.filter((i) => i.score === null);
  const noData = indicators.filter((i) => i.reportStatus === "NONE");

  return (
    <div className="space-y-6">
      <div>
        {!isDepartmentRole(user.role) && (
          <Link href={`/departments?q=${quarter}`} className="inline-flex min-h-11 items-center text-sm text-brand-ink hover:underline">
            ← กลับไปรายชื่อส่วนงาน
          </Link>
        )}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold sm:text-2xl">
              {dept.code} <span className="font-semibold text-slate-700">{dept.name}</span>
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {dept.type === "INDEPENDENT_UNIT" ? "หน่วยงานที่ไม่สังกัดส่วนงาน" : "ส่วนงาน"} ·
              สาย {dept.commandLine ?? "ยังไม่ระบุ"} · ปีบัญชี {year.year} · {indicators.length} ตัวชี้วัด
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <QuarterTabs current={quarter} hrefFor={(q) => `/departments/${dept.id}?q=${q}`} />
            <a href={`/api/export/department/${dept.id}?q=${quarter}`} className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-surface px-4 text-sm font-medium transition hover:bg-slate-50">
              Excel
            </a>
            <Link href={`/departments/${dept.id}/print?q=${quarter}`} className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-4 text-sm font-medium text-white transition hover:bg-brand-800">
              PDF / พิมพ์
            </Link>
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-surface p-4 shadow-sm">
          <dt className="text-sm text-slate-600">สถานะการรายงานไตรมาส {quarter}</dt>
          <dd className="mt-2"><StatusBadge state={row.state} /></dd>
          <p className="mt-2 text-xs text-slate-500">
            {row.daysLeft !== null ? `ปิดรับผล ${formatThaiDate(row.closeAt)} · เหลือ ${row.daysLeft} วัน` : `ปิดรับผล ${formatThaiDate(row.closeAt)}`}
            {row.extended && " (ขยายเวลาให้เฉพาะส่วนงาน)"}
          </p>
        </div>
        <KpiCard
          label="ส่งผลแล้ว"
          value={`${row.submittedCount}/${row.indicatorCount}`}
          hint={`${row.submittedPct}% · ร่าง ${row.draftCount} · ยังไม่มีข้อมูล ${row.missingCount}${row.returnedCount ? ` · ถูกตีกลับ ${row.returnedCount}` : ""}`}
          tone={row.state === "REPORTED" ? "good" : row.state === "OVERDUE" ? "bad" : "warn"}
        />
        <KpiCard
          label={`คะแนนผลการดำเนินงาน${sq ? ` ณ ไตรมาส ${sq}` : ""}`}
          value={formatScore(row.score)}
          hint={
            row.score === null
              ? "ยังไม่ได้ประเมิน"
              : `เต็ม 5 · ลำดับที่ ${row.rank ?? "–"}${row.deduction > 0 ? ` · ก่อนหัก ${formatScore(row.grossScore)} หัก ${row.deduction.toFixed(4)}` : " · ไม่มีการหักคะแนน"}`
          }
          tone={row.pass === false ? "bad" : row.pass ? "good" : "default"}
        />
        <div className="rounded-xl border border-slate-200 bg-surface p-4 shadow-sm">
          <dt className="text-sm text-slate-600">ผลการประเมิน / เทียบปีก่อน</dt>
          <dd className="mt-2 flex flex-wrap items-center gap-2">
            <PassBadge pass={row.pass} />
            <span className="text-lg font-bold"><DeltaText delta={row.delta} /></span>
          </dd>
          <p className="mt-2 text-xs text-slate-500">
            เกณฑ์ผ่าน ≥ {year.passScore.toFixed(3)} ·{" "}
            {overview.prevYear?.quarter
              ? `ปี ${overview.prevYear.year} ไตรมาส ${overview.prevYear.quarter} ได้ ${formatScore(row.prevScore)}`
              : "ไม่มีข้อมูลปีก่อน"}
          </p>
        </div>
      </dl>

      {row.followUp && (
        <p className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          การติดตามของส่วนกลาง (ไตรมาส {quarter}): <strong>{FOLLOW_UP_LABEL[row.followUp.status]}</strong>
          {row.followUp.dueAt && ` · นัดส่งภายใน ${formatThaiDate(row.followUp.dueAt)}`}
          {row.followUp.note && ` · ${row.followUp.note}`}
        </p>
      )}

      {/* ---- คะแนนรายไตรมาส เทียบปีก่อน ---- */}
      <section className={CARD}>
        <div className={CARD_HEAD}>
          <h2 className="font-semibold">คะแนนผลการดำเนินงาน (หลังหักคะแนน) รายไตรมาส เทียบปีก่อน</h2>
        </div>
        <div className={`${CARD_BODY} overflow-x-auto`}>
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-slate-600">
                <th className="py-2 text-left font-medium">ปีบัญชี</th>
                {[1, 2, 3, 4].map((q) => (
                  <th key={q} className="py-2 text-right font-medium">ไตรมาส {q}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-100">
                <td className="py-2 font-semibold">{year.year}</td>
                {row.quarterScores.map((v, i) => (
                  <td key={i} className="py-2 text-right font-semibold tabular-nums">{formatScore(v)}</td>
                ))}
              </tr>
              {detail.prevQuarterScores && overview.prevYear && (
                <tr className="border-b border-slate-100 text-slate-600">
                  <td className="py-2">{overview.prevYear.year}</td>
                  {detail.prevQuarterScores.map((v, i) => (
                    <td key={i} className="py-2 text-right tabular-nums">{formatScore(v)}</td>
                  ))}
                </tr>
              )}
              {detail.prevQuarterScores && (
                <tr className="text-xs">
                  <td className="py-2 text-slate-500">ผลต่าง</td>
                  {row.quarterScores.map((v, i) => {
                    const p = detail.prevQuarterScores![i];
                    return (
                      <td key={i} className="py-2 text-right">
                        <DeltaText delta={v !== null && p !== null ? Math.round((v - p) * 10000) / 10000 : null} />
                      </td>
                    );
                  })}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ---- รายตัวชี้วัด ---- */}
      <section className={CARD}>
        <div className={CARD_HEAD}>
          <h2 className="font-semibold">ผลการดำเนินงานและคะแนนรายตัวชี้วัด</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            ผลการดำเนินงานไตรมาส {quarter} · คะแนน MOU {sq ? `ณ ไตรมาส ${sq}` : "(ยังไม่มีคะแนน)"} · คะแนนถ่วงน้ำหนัก = คะแนน × น้ำหนัก ÷ 100
          </p>
        </div>
        {indicators.length === 0 ? (
          <div className={CARD_BODY}><EmptyState title="ส่วนงานนี้ยังไม่มีตัวชี้วัดในปีบัญชีนี้" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[72rem] text-sm">
              <thead>
                <tr className="bg-brand-700 text-white">
                  <th className="px-3 py-2.5 text-left font-semibold">ข้อ</th>
                  <th className="px-3 py-2.5 text-left font-semibold">ตัวชี้วัด</th>
                  <th className="px-3 py-2.5 text-right font-semibold">น้ำหนัก (%)</th>
                  <th className="px-3 py-2.5 text-left font-semibold">ค่าเป้าหมาย</th>
                  <th className="px-3 py-2.5 text-right font-semibold">ผลจริง</th>
                  <th className="px-3 py-2.5 text-right font-semibold">ร้อยละความสำเร็จ</th>
                  <th className="px-3 py-2.5 text-center font-semibold">สถานะรายงาน</th>
                  <th className="px-3 py-2.5 text-right font-semibold">คะแนน (เต็ม 5)</th>
                  <th className="px-3 py-2.5 text-right font-semibold">ถ่วงน้ำหนัก / เต็ม</th>
                  <th className="px-3 py-2.5 text-center font-semibold">หลักฐาน</th>
                </tr>
              </thead>
              <tbody>
                {indicators.map((ind, i) => (
                  <tr key={ind.id} className={`border-b border-slate-100 align-top ${i % 2 ? "bg-slate-50/60" : ""}`}>
                    <td className="px-3 py-2.5 tabular-nums">{ind.code}</td>
                    <td className="px-3 py-2.5">
                      <Link href={`/reports/${ind.id}/${quarter}`} className="text-brand-ink hover:underline">{ind.name}</Link>
                      {ind.dimension && <span className="block text-xs text-slate-500">{ind.dimension}</span>}
                      {ind.mouNote && <span className="block text-xs text-amber-800">หมายเหตุคะแนน: {ind.mouNote}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{ind.weight}</td>
                    <td className="px-3 py-2.5 text-xs">
                      {ind.target}
                      {ind.direction === "LOWER_IS_BETTER" && <span className="block text-slate-500">ค่าน้อยยิ่งดี</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {ind.actualValue === null ? <span className="text-slate-400">–</span> : `${ind.actualValue.toLocaleString("th-TH")} ${ind.unit}`}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {ind.progressPct === null ? <span className="text-slate-400">–</span> : `${formatPct(ind.progressPct)}%`}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ring-1 ${STATUS_TONE[ind.reportStatus]}`}>
                        {REPORT_STATUS_LABEL[ind.reportStatus]}
                      </span>
                      {!ind.planConfirmed && <span className="mt-1 block text-xs text-amber-700">ยังไม่ส่งแผน</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {ind.score === null ? <span className="text-xs font-normal text-slate-500">ยังไม่ประเมิน</span> : ind.score.toFixed(2)}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">
                      {formatScore(ind.weightedScore, 4)} <span className="text-slate-400">/ {ind.fullWeighted.toFixed(4)}</span>
                    </td>
                    <td className="px-3 py-2.5 text-center tabular-nums">{ind.evidenceCount || <span className="text-slate-400">–</span>}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-semibold">
                  <td className="px-3 py-2.5" colSpan={2}>{row.deduction > 0 ? "รวม (ก่อนหักคะแนน)" : "รวม"}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{Math.round(totalWeight * 100) / 100}</td>
                  <td colSpan={4} />
                  <td className="px-3 py-2.5 text-right text-xs font-normal text-slate-600">ประเมินแล้ว {indicators.length - noScore.length}/{indicators.length}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {formatScore(row.grossScore, 4)} <span className="font-normal text-slate-500">/ 5.0000</span>
                  </td>
                  <td />
                </tr>
                {row.deductionItems.map((d) => (
                  <tr key={d.id} className="text-red-700">
                    <td className="px-3 py-1.5" colSpan={8}>
                      {deductionLabel(d.category)}
                      {d.note && <span className="ml-2 text-xs text-slate-500">{d.note}</span>}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">−{d.points.toFixed(4)}</td>
                    <td />
                  </tr>
                ))}
                {row.deduction > 0 && (
                  <tr className="bg-brand-50 font-semibold">
                    <td className="px-3 py-2.5" colSpan={8}>คะแนนผลการดำเนินงาน (หลังหักคะแนน)</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatScore(row.score, 4)}</td>
                    <td />
                  </tr>
                )}
              </tfoot>
            </table>
          </div>
        )}
        <p className={CARD_FOOT}>
          {Math.abs(totalWeight - 100) > 0.01 && indicators.length > 0 && (
            <strong className="text-red-700">น้ำหนักรวมไม่เท่ากับ 100 ({Math.round(totalWeight * 100) / 100}) กรุณาตรวจตัวชี้วัด · </strong>
          )}
          ร้อยละความสำเร็จคำนวณตอนบันทึกผลตามทิศทางของตัวชี้วัด (ค่าน้อยยิ่งดีใช้ เป้าหมาย ÷ ผลจริง) และไม่เกิน 100 ·
          {noData.length > 0 && ` ยังไม่มีข้อมูลไตรมาส ${quarter}: ${noData.map((i) => i.code).join(", ")} ·`}
          {canManageMouScores(user) && (
            <>
              {" "}กรอก/แก้คะแนน MOU ได้ที่{" "}
              <Link href={`/indicators?dept=${dept.id}`} className="text-brand-ink underline">ส่วนงานและหน่วยงาน</Link>
            </>
          )}
        </p>
      </section>

      {/* ---- การหักคะแนน: ส่วนกลางแก้ได้ ---- */}
      {canManageMouScores(user) && sq !== null && (
        <section className={CARD}>
          <div className={CARD_HEAD}>
            <h2 className="font-semibold">การหักคะแนน ณ ไตรมาส {sq}</h2>
            <p className="mt-0.5 text-sm text-slate-600">
              คะแนนผลการดำเนินงาน = คะแนนรวมถ่วงน้ำหนัก − ยอดหัก · บันทึกประเภทเดิมซ้ำ = แก้ยอดของประเภทนั้น · มีผลกับทุกหน้าทันที
            </p>
          </div>
          <div className={CARD_BODY}>
            <DeductionEditor
              fiscalYearId={year.id}
              departmentId={dept.id}
              quarter={sq}
              items={row.deductionItems.map((d) => ({ id: d.id, label: deductionLabel(d.category), points: d.points, note: d.note }))}
              categories={DEDUCTION_CATEGORIES.map((c) => ({ value: c, label: deductionLabel(c) }))}
            />
          </div>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-2 [&>*]:min-w-0">
        {/* ---- หลักฐาน ---- */}
        <section className={CARD}>
          <div className={CARD_HEAD}>
            <h2 className="font-semibold">เอกสารหลักฐานประกอบการรายงาน</h2>
            <p className="mt-0.5 text-sm text-slate-600">ทุกไตรมาสของปีบัญชี {year.year} · {detail.evidence.length} ไฟล์</p>
          </div>
          {detail.evidence.length === 0 ? (
            <p className={`${CARD_BODY} text-sm text-slate-600`}>ยังไม่มีไฟล์หลักฐาน</p>
          ) : (
            <ul className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto">
              {detail.evidence.map((f) => (
                <li key={`${f.kind}-${f.id}`} className="flex items-start justify-between gap-3 px-5 py-2.5 text-sm sm:px-6">
                  <span className="min-w-0">
                    <a href={f.href} className="break-all font-medium text-brand-ink hover:underline">{f.name}</a>
                    <span className="block text-xs text-slate-500">
                      ข้อ {f.indicatorCode} · {f.kind === "plan" ? "แผนดำเนินงาน" : `ผลไตรมาส ${f.quarter}`} · {formatFileSize(f.sizeBytes)} ·{" "}
                      {formatThaiDateTime(f.uploadedAt)}{f.uploadedBy && ` · ${f.uploadedBy}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ---- ประวัติ ---- */}
        <section className={CARD}>
          <div className={CARD_HEAD}>
            <h2 className="font-semibold">ประวัติการส่งรายงานและการแก้ไขข้อมูล</h2>
            <p className="mt-0.5 text-sm text-slate-600">ล่าสุดอยู่บนสุด · จากบันทึกการใช้งานของระบบ</p>
          </div>
          {detail.history.length === 0 ? (
            <p className={`${CARD_BODY} text-sm text-slate-600`}>ยังไม่มีประวัติ</p>
          ) : (
            <ol className="max-h-[28rem] divide-y divide-slate-100 overflow-y-auto">
              {detail.history.slice(0, 150).map((h, i) => (
                <li key={i} className="px-5 py-2.5 text-sm sm:px-6">
                  <span className="font-medium">{h.label}</span>
                  {h.indicatorCode && <span className="text-slate-600"> · ข้อ {h.indicatorCode}</span>}
                  {h.quarter && <span className="text-slate-600"> · ไตรมาส {h.quarter}</span>}
                  <span className="block text-xs text-slate-500">
                    {formatThaiDateTime(h.at)}{h.who && ` · ${h.who}`}
                    {h.note && ` · ${h.note}`}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </div>
  );
}
