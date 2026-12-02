import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getViewFiscalYear } from "@/lib/view-year";
import { formatThaiDate, formatThaiDateTime } from "@/lib/datetime";
import { formatPct } from "@/lib/plan";
import {
  REPORT_STATE_META,
  defaultTrackingQuarter,
  formatDelta,
  formatScore,
  parseQuarter,
  trackingYear,
} from "@/lib/tracking";
import { REPORT_STATUS_LABEL, getDepartmentDetail } from "@/lib/department-detail";
import { deductionLabel } from "@/lib/mou-scores";
import { Logo } from "@/components/logo";
import { PrintButton } from "../../../reports/[indicatorId]/[quarter]/print/print-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "พิมพ์สรุปผลส่วนงาน | ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน" };

// หน้าสำหรับพิมพ์ / บันทึกเป็น PDF จากเบราว์เซอร์ (แนวทางเดียวกับหน้าพิมพ์รายงานผล)
// ใช้กลไกพิมพ์ของเบราว์เซอร์ เพราะวางสระและวรรณยุกต์ภาษาไทยได้ถูกต้องเสมอ

const TH = "border border-slate-400 px-2 py-1.5 text-center font-semibold";
const TD = "border border-slate-400 px-2 py-1.5";

export default async function PrintDepartmentPage({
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
  if (!year) notFound();
  const quarter = parseQuarter(sp.q, defaultTrackingQuarter(year.year));
  const detail = await getDepartmentDetail(user, id, year, quarter);
  if (!detail) notFound();

  const { department: dept, row, overview, indicators } = detail;

  return (
    <div className="mx-auto max-w-6xl bg-white text-black">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <a href={`/departments/${dept.id}?q=${quarter}`} className="inline-flex min-h-11 items-center text-sm text-brand-ink hover:underline">
          ← กลับไปหน้ารายละเอียด
        </a>
        <PrintButton />
      </div>

      <article className="space-y-4 p-2 text-[13px] leading-relaxed print:p-0">
        <header className="flex items-center gap-3 border-b-2 border-black pb-3">
          <Logo size={48} className="h-12 w-12" />
          <div>
            <h1 className="text-lg font-bold">สรุปผลการดำเนินงานตามบันทึกข้อตกลง (MOU) ปีบัญชี {year.year}</h1>
            <p>
              {dept.code} {dept.name} · {dept.type === "INDEPENDENT_UNIT" ? "หน่วยงานที่ไม่สังกัดส่วนงาน" : "ส่วนงาน"} · สาย{" "}
              {dept.commandLine ?? "ยังไม่ระบุ"}
            </p>
          </div>
        </header>

        <table className="w-full border-collapse">
          <tbody>
            <tr>
              <td className={`${TD} w-1/4 font-semibold`}>สถานะการรายงานไตรมาส {quarter}</td>
              <td className={TD}>
                {REPORT_STATE_META[row.state].label} · ส่งผลแล้ว {row.submittedCount}/{row.indicatorCount} ตัวชี้วัด ·
                ปิดรับผล {formatThaiDate(row.closeAt)}
              </td>
            </tr>
            <tr>
              <td className={`${TD} font-semibold`}>คะแนนผลการดำเนินงาน{overview.scoreQuarter ? ` ณ ไตรมาส ${overview.scoreQuarter}` : ""}</td>
              <td className={TD}>
                {formatScore(row.score, 4)} จาก 5{row.deduction > 0 ? ` (ก่อนหัก ${formatScore(row.grossScore, 4)} หัก ${row.deduction.toFixed(4)})` : ""} · ลำดับที่ {row.rank ?? "–"} ·{" "}
                {row.pass === null ? "ยังไม่ประเมิน" : row.pass ? "ผ่านเกณฑ์" : "ไม่ผ่านเกณฑ์"} (เกณฑ์ ≥ {year.passScore.toFixed(3)})
              </td>
            </tr>
            <tr>
              <td className={`${TD} font-semibold`}>เทียบปีก่อน</td>
              <td className={TD}>
                {overview.prevYear?.quarter
                  ? `ปี ${overview.prevYear.year} ไตรมาส ${overview.prevYear.quarter} = ${formatScore(row.prevScore, 4)} · ผลต่าง ${formatDelta(row.delta)}`
                  : "ไม่มีข้อมูลปีก่อน"}
              </td>
            </tr>
          </tbody>
        </table>

        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-slate-100">
              <th className={TH}>ข้อ</th>
              <th className={TH}>ตัวชี้วัด</th>
              <th className={TH}>น้ำหนัก</th>
              <th className={TH}>ค่าเป้าหมาย</th>
              <th className={TH}>ผลจริง (ไตรมาส {quarter})</th>
              <th className={TH}>% สำเร็จ</th>
              <th className={TH}>สถานะ</th>
              <th className={TH}>คะแนน</th>
              <th className={TH}>ถ่วงน้ำหนัก</th>
            </tr>
          </thead>
          <tbody>
            {indicators.map((ind) => (
              <tr key={ind.id} className="break-inside-avoid">
                <td className={`${TD} text-center`}>{ind.code}</td>
                <td className={TD}>{ind.name}</td>
                <td className={`${TD} text-right`}>{ind.weight}</td>
                <td className={TD}>{ind.target}</td>
                <td className={`${TD} text-right`}>{ind.actualValue === null ? "–" : `${ind.actualValue.toLocaleString("th-TH")} ${ind.unit}`}</td>
                <td className={`${TD} text-right`}>{ind.progressPct === null ? "–" : `${formatPct(ind.progressPct)}%`}</td>
                <td className={`${TD} text-center`}>{REPORT_STATUS_LABEL[ind.reportStatus]}</td>
                <td className={`${TD} text-right`}>{ind.score === null ? "–" : ind.score.toFixed(2)}</td>
                <td className={`${TD} text-right`}>{formatScore(ind.weightedScore, 4)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className={TD} colSpan={2}>{row.deduction > 0 ? "รวม (ก่อนหักคะแนน)" : "รวม"}</td>
              <td className={`${TD} text-right`}>{Math.round(indicators.reduce((s, i) => s + i.weight, 0) * 100) / 100}</td>
              <td className={TD} colSpan={5} />
              <td className={`${TD} text-right`}>{formatScore(row.grossScore, 4)}</td>
            </tr>
            {row.deductionItems.map((d) => (
              <tr key={d.id}>
                <td className={TD} colSpan={8}>{deductionLabel(d.category)}{d.note ? ` (${d.note})` : ""}</td>
                <td className={`${TD} text-right`}>−{d.points.toFixed(4)}</td>
              </tr>
            ))}
            {row.deduction > 0 && (
              <tr className="font-semibold">
                <td className={TD} colSpan={8}>คะแนนผลการดำเนินงาน (หลังหักคะแนน)</td>
                <td className={`${TD} text-right`}>{formatScore(row.score, 4)}</td>
              </tr>
            )}
          </tbody>
        </table>

        <p className="text-xs">
          คะแนนผลการดำเนินงาน = ผลรวม (คะแนนรายตัวชี้วัด × น้ำหนัก ÷ 100) จากคะแนน MOU ที่ส่วนกลางประเมิน − หักคะแนน · พิมพ์โดย {user.name} เมื่อ{" "}
          {formatThaiDateTime(new Date())}
        </p>
      </article>
    </div>
  );
}
