import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { isDepartmentRole } from "@/lib/permissions";
import { getViewFiscalYear } from "@/lib/view-year";
import { formatThaiDate } from "@/lib/datetime";
import {
  FOLLOW_UP_LABEL,
  REPORT_STATE_META,
  defaultTrackingQuarter,
  getTrackingOverview,
  parseQuarter,
  trackingYear,
  type ReportState,
} from "@/lib/tracking";
import { EmptyState, QuarterTabs } from "@/components/tracking-ui";
import { DepartmentTable, type TableRow } from "./department-table";
import { ScoreBandLegend } from "@/components/score-band-legend";
import { ExecutiveLineNote } from "@/components/executive-line-note";

export const dynamic = "force-dynamic";
export const metadata = { title: "ติดตามผลรายส่วนงาน | ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน" };

// ติดตามผลรายส่วนงาน (ชั้นที่ 1) - ทั้ง 30 ส่วนงานในตารางเดียว ค้นหา กรองสถานะ เรียงลำดับได้
// ผู้ใช้ของส่วนงานเห็นได้หน่วยเดียว จึงพาเข้าหน้ารายละเอียดของตัวเองเลย

export default async function DepartmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requireUser();
  const sp = await searchParams;

  if (isDepartmentRole(user.role)) {
    if (user.departmentId) redirect(`/departments/${user.departmentId}${sp.q ? `?q=${sp.q}` : ""}`);
  }

  const view = await getViewFiscalYear();
  const year = view ? await trackingYear(view.id) : null;
  if (!year) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold sm:text-2xl">ติดตามผลรายส่วนงาน</h1>
        <EmptyState title="ยังไม่ได้ตั้งปีบัญชี" />
      </div>
    );
  }

  const quarter = parseQuarter(sp.q, defaultTrackingQuarter(year.year));
  // ทุกตัวเลขในหน้านี้เป็นของไตรมาสที่เลือก: สถานะการรายงาน คะแนน MOU และการเทียบปีก่อน (ไตรมาสเดียวกัน)
  const data = await getTrackingOverview(user, year, quarter, { scoreQuarter: quarter });

  const rows: TableRow[] = data.departments.map((d) => {
    const meta = REPORT_STATE_META[d.state];
    const dueText =
      d.state === "REPORTED"
        ? "ส่งครบแล้ว"
        : d.daysLeft !== null
          ? `${formatThaiDate(d.closeAt)} (เหลือ ${d.daysLeft} วัน)`
          : `${d.state === "NOT_DUE" ? "เปิด " + formatThaiDate(d.openAt) : formatThaiDate(d.closeAt)}`;
    return {
      id: d.id,
      code: d.code,
      name: d.name,
      typeLabel: d.type === "INDEPENDENT_UNIT" ? "หน่วยงานที่ไม่สังกัดส่วนงาน" : "ส่วนงาน",
      commandLine: d.commandLine ?? "ยังไม่ระบุสาย",
      state: d.state,
      stateLabel: meta.label,
      stateBadge: meta.badge,
      stateDot: meta.dot,
      submitted: d.submittedCount,
      total: d.indicatorCount,
      submittedPct: d.submittedPct,
      returned: d.returnedCount,
      dueText: dueText + (d.extended ? " · ขยายเวลา" : ""),
      score: d.score,
      rank: d.rank,
      delta: d.delta,
      pass: d.pass,
      followUp: d.followUp ? FOLLOW_UP_LABEL[d.followUp.status] : null,
    };
  });

  const statuses = (["REPORTED", "IN_PROGRESS", "NOT_REPORTED", "OVERDUE", "NOT_DUE"] as ReportState[])
    .map((s) => ({
      value: s,
      label: REPORT_STATE_META[s].label,
      count: data.departments.filter((d) => d.state === s).length,
    }))
    .filter((s) => s.count > 0 || s.value !== "NOT_DUE");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">ติดตามผลรายส่วนงาน</h1>
          <p className="mt-1 text-sm text-slate-600">
            ปีบัญชี {year.year} · ข้อมูลไตรมาส {quarter} (สถานะการรายงานและคะแนน MOU)
            {data.departments.every((d) => d.score === null) && ` · ไตรมาส ${quarter} ยังไม่มีคะแนน MOU`}
            {data.prevYear?.quarter && ` · เทียบปี ${data.prevYear.year} ไตรมาส ${data.prevYear.quarter}`} · เปลี่ยนปีบัญชีได้จากแถบด้านบน
          </p>
          <div className="mt-2"><ExecutiveLineNote user={user} /></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <QuarterTabs current={quarter} hrefFor={(q) => `/departments?q=${q}`} />
          <a
            href={`/api/export/summary?q=${quarter}`}
            className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-surface px-4 text-sm font-medium transition hover:bg-slate-50"
          >
            ดาวน์โหลด Excel
          </a>
        </div>
      </div>

      <DepartmentTable rows={rows} statuses={statuses} quarter={quarter} />

      {/* พื้นทึบ: ข้อความเล็กวางบนภาพพื้นหลังโดยตรงจะอ่านไม่ออก */}
      <div className="rounded-lg bg-surface/95 px-4 py-3 text-xs text-slate-600 shadow-sm">
        <p>
        &quot;รายงานแล้ว&quot; = หัวหน้าส่วนงานกดส่งผลครบทุกตัวชี้วัดของไตรมาส · &quot;เกินกำหนด&quot; = เลยวันปิดรับผล (รวมวันที่ขยายให้เฉพาะส่วนงาน) แล้วยังส่งไม่ครบ ·
        คะแนน MOU = คะแนนผลการดำเนินงานหลังหักคะแนน (ผลรวม คะแนนรายตัวชี้วัด × น้ำหนัก ÷ 100 − หักคะแนน) เต็ม 5 · ผ่านเกณฑ์เมื่อ ≥ {year.passScore.toFixed(3)}
        </p>
        <ScoreBandLegend className="mt-2" />
      </div>
    </div>
  );
}
