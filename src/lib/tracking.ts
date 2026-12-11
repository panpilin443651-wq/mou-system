import { db } from "@/lib/db";
import type { Actor } from "@/lib/permissions";
import { canViewDepartment, departmentRowScope } from "@/lib/permissions";
import { windowRange } from "@/lib/submission-window";
import { isReportRequired } from "@/lib/plan";
import { currentFiscalQuarter } from "@/lib/datetime";
import {
  latestScoredQuarter,
  mouDeductionsByYear,
  mouTotalsByYear,
  netScore,
  type DeductionItem,
  type MouTotals,
  roundScore,
  type MouQuarterTotal,
} from "@/lib/mou-scores";

// ============================================================================
// การติดตามผลรายส่วนงาน - จุดคำนวณกลางของ "ภาพรวม" "ติดตามรายส่วนงาน"
// "คะแนน MOU" "แจ้งเตือนและติดตามงาน" และไฟล์ Excel สรุปภาพรวม
// ============================================================================
// ทุกหน้าเรียกฟังก์ชันชุดนี้ชุดเดียว ตัวเลขบนแดชบอร์ดกับหน้ารายละเอียดจึงตรงกันเสมอ
//
// สถานะการรายงานของส่วนงาน (ต่อไตรมาส) - ตามที่ส่วนกลางยืนยัน 2 ธ.ค. 2569
//   "รายงานแล้ว" = หัวหน้าส่วนงานกดส่งผลแล้ว (QuarterlyReport.status = SUBMITTED)
//   ครบทุกตัวชี้วัด             -> รายงานแล้ว (เขียว)
//   เลยวันปิดรับผลแต่ยังไม่ครบ   -> เกินกำหนด (แดง)  นับวันขยายเวลาเฉพาะส่วนงานด้วย
//   ส่งบางตัว / มีร่าง           -> อยู่ระหว่างดำเนินการ (ส้ม)
//   ยังไม่มีอะไรเลย             -> ยังไม่รายงาน
//   ไตรมาสยังมาไม่ถึง           -> ยังไม่ถึงกำหนด
//
// คะแนน - ตามที่ส่วนกลางยืนยัน 2 ธ.ค. 2569
//   ใช้คะแนน MOU รายตัวชี้วัดที่ส่วนกลางประเมิน (ตาราง MouScore) รวมแบบถ่วงน้ำหนัก
//   ของ "ไตรมาสล่าสุดที่มีคะแนน" ของปีนั้น (ไตรมาสเดียวกันทุกส่วนงาน จึงเทียบกันได้)
//   ผ่านเกณฑ์ = คะแนนรวม >= FiscalYear.passScore (ค่าเริ่มต้น 3.000 เปลี่ยนรายปีได้)
// ============================================================================

export type ReportState =
  | "REPORTED"
  | "IN_PROGRESS"
  | "NOT_REPORTED"
  | "OVERDUE"
  | "NOT_DUE"
  | "NOT_REQUIRED"
  | "NO_INDICATORS";

/** ป้ายและสีของสถานะ - ใช้ชุดเดียวกันทุกหน้า (เขียว = รายงานแล้ว ส้ม = ระหว่างดำเนินการ แดง = ล่าช้า) */
export const REPORT_STATE_META: Record<
  ReportState,
  { label: string; badge: string; dot: string; fill: string }
> = {
  REPORTED: {
    label: "รายงานแล้ว",
    badge: "bg-emerald-50 text-emerald-800 ring-emerald-300",
    dot: "bg-emerald-600",
    fill: "fill-emerald-600",
  },
  IN_PROGRESS: {
    label: "อยู่ระหว่างดำเนินการ",
    badge: "bg-amber-50 text-amber-800 ring-amber-300",
    dot: "bg-amber-500",
    fill: "fill-amber-500",
  },
  NOT_REPORTED: {
    label: "ยังไม่รายงาน",
    badge: "bg-slate-100 text-slate-700 ring-slate-300",
    dot: "bg-slate-400",
    fill: "fill-slate-400",
  },
  OVERDUE: {
    label: "เกินกำหนด",
    badge: "bg-red-50 text-red-800 ring-red-300",
    dot: "bg-red-600",
    fill: "fill-red-600",
  },
  NOT_DUE: {
    label: "ยังไม่ถึงกำหนด",
    badge: "bg-slate-50 text-slate-500 ring-slate-200",
    dot: "bg-slate-300",
    fill: "fill-slate-300",
  },
  // ไตรมาสที่ไม่ต้องรายงานผล เช่น ไตรมาส 1 ปี 2569 ที่ยังไม่ได้ลงนาม MOU (ดู NO_REPORT_QUARTERS)
  NOT_REQUIRED: {
    label: "ไม่ต้องรายงาน",
    badge: "bg-slate-50 text-slate-500 ring-slate-200",
    dot: "bg-slate-200",
    fill: "fill-slate-200",
  },
  NO_INDICATORS: {
    label: "ไม่มีตัวชี้วัด",
    badge: "bg-slate-50 text-slate-500 ring-slate-200",
    dot: "bg-slate-200",
    fill: "fill-slate-200",
  },
};

export const FOLLOW_UP_STATUSES = ["PENDING", "CONTACTED", "RESOLVED"] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];
export const FOLLOW_UP_LABEL: Record<FollowUpStatus, string> = {
  PENDING: "รอติดตาม",
  CONTACTED: "ติดตามแล้ว รอส่วนงานดำเนินการ",
  RESOLVED: "เสร็จสิ้น",
};

export type AlertKind =
  | "OVERDUE"
  | "DUE_SOON"
  | "NOT_REPORTED"
  | "RETURNED"
  | "MISSING_DATA"
  | "NOT_EVALUATED"
  | "FOLLOW_UP_DUE";

export type Alert = {
  kind: AlertKind;
  /** high = แดง · medium = ส้ม · low = ข้อมูล */
  severity: "high" | "medium" | "low";
  departmentId: string;
  departmentCode: string;
  title: string;
  detail: string;
  href: string;
  dueAt: Date | null;
};

export const ALERT_KIND_LABEL: Record<AlertKind, string> = {
  OVERDUE: "เกินกำหนดรายงาน",
  DUE_SOON: "ใกล้ถึงกำหนดส่งรายงาน",
  NOT_REPORTED: "ยังไม่รายงานผล",
  RETURNED: "ต้องแก้ไข/ส่งข้อมูลเพิ่มเติม",
  MISSING_DATA: "ตัวชี้วัดที่ยังไม่มีข้อมูล",
  NOT_EVALUATED: "คะแนนที่ยังไม่ได้รับการประเมิน",
  FOLLOW_UP_DUE: "เลยวันนัดส่งที่ส่วนกลางกำหนด",
};

export type TrackingYear = {
  id: number;
  year: number;
  isActive: boolean;
  passScore: number;
  dueSoonDays: number;
};

export type DepartmentTracking = {
  id: string;
  code: string;
  name: string;
  type: "DIVISION" | "INDEPENDENT_UNIT";
  commandLine: string | null;

  indicatorCount: number;
  /** ตัวชี้วัดที่กดส่งผลไตรมาสนี้แล้ว */
  submittedCount: number;
  /** บันทึกร่างไว้ ยังไม่ส่ง (รวมที่ถูกตีกลับ) */
  draftCount: number;
  /** ผล/แผนที่ส่วนกลางตีกลับและยังไม่ได้ส่งใหม่ */
  returnedCount: number;
  /** ตัวชี้วัดที่ยังไม่มีรายงานไตรมาสนี้เลย (แม้แต่ร่าง) */
  missingCount: number;
  /** ส่งผลแล้ว แต่ส่วนกลางยังไม่ได้ให้คะแนน MOU ของไตรมาสนี้ */
  notEvaluatedCount: number;
  submittedPct: number;
  state: ReportState;

  /** วันปิดรับผลที่ใช้จริง (รวมการขยายเวลาเฉพาะส่วนงาน) */
  closeAt: Date;
  openAt: Date;
  extended: boolean;
  /** เหลือกี่วันก่อนปิดรับผล (ปัดขึ้น) - null เมื่อไม่ได้อยู่ในช่วงเปิดรับ */
  daysLeft: number | null;

  followUp: {
    status: FollowUpStatus;
    dueAt: Date | null;
    note: string | null;
    updatedAt: Date;
    updatedBy: string | null;
  } | null;

  /** คะแนนผลการดำเนินงาน = คะแนนหลังหักคะแนน (เต็ม 5) ณ scoreQuarter - null = ยังไม่ได้ประเมิน */
  score: number | null;
  /** คะแนนรวมถ่วงน้ำหนักก่อนหัก ณ scoreQuarter */
  grossScore: number | null;
  /** ยอดหักคะแนน ณ scoreQuarter (0 = ไม่มีการหัก) */
  deduction: number;
  deductionItems: DeductionItem[];
  /** จำนวนตัวชี้วัดที่มีคะแนน ณ scoreQuarter */
  scoredCount: number;
  /** คะแนนหลังหักรายไตรมาส (ช่อง 0 = ไตรมาส 1) */
  quarterScores: (number | null)[];
  /** คะแนนปีก่อน ณ ไตรมาสที่ใช้เทียบ - null = ไม่มีข้อมูลปีก่อน */
  prevScore: number | null;
  /** score - prevScore (ปัด 4 ตำแหน่ง) */
  delta: number | null;
  /** true = ผ่าน · false = ไม่ผ่าน · null = ยังไม่ได้ประเมิน */
  pass: boolean | null;
  /** ลำดับตามคะแนน (1 = สูงสุด) ในกลุ่มที่มองเห็น - null = ไม่มีคะแนน */
  rank: number | null;
};

export type TrendPoint = { year: number; quarter: number; average: number | null; count: number };

export type TrackingOverview = {
  fiscalYear: TrackingYear | null;
  /** ไตรมาสของสถานะการรายงาน */
  quarter: number;
  /** ไตรมาสของคะแนนที่แสดง - null = ปีนี้ยังไม่มีคะแนน MOU */
  scoreQuarter: number | null;
  prevYear: { year: number; quarter: number | null } | null;
  departments: DepartmentTracking[];
  totals: {
    departments: number;
    reported: number;
    inProgress: number;
    notReported: number;
    overdue: number;
    notDue: number;
    /** ร้อยละของส่วนงานที่รายงานครบแล้ว */
    successPct: number;
    indicatorCount: number;
    submittedIndicators: number;
    averageScore: number | null;
    passed: number;
    failed: number;
    notEvaluated: number;
    improved: number;
    declined: number;
    unchanged: number;
    comparable: number;
  };
  /** คะแนนเฉลี่ยรายไตรมาสของทุกปีที่มีคะแนน เรียงตามเวลา */
  trend: TrendPoint[];
  alerts: Alert[];
};

const DAY_MS = 24 * 3600 * 1000;

const round4 = roundScore;

/** ไตรมาสของสถานะการรายงานที่ควรแสดงเป็นค่าเริ่มต้น: ไตรมาสปัจจุบัน บีบให้อยู่ใน 1-4 */
export function defaultTrackingQuarter(year: number, now = new Date()): number {
  return Math.min(4, Math.max(1, currentFiscalQuarter(year, now)));
}

export function parseQuarter(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 4 ? n : fallback;
}

/** ปีบัญชีพร้อมค่าตั้งเกณฑ์ - เลือกตาม id (ปีที่ผู้ใช้เลือกดู) */
export async function trackingYear(fiscalYearId: number): Promise<TrackingYear | null> {
  return db.fiscalYear.findUnique({
    where: { id: fiscalYearId },
    select: { id: true, year: true, isActive: true, passScore: true, dueSoonDays: true },
  });
}

/**
 * ข้อมูลติดตามของทุกส่วนงานที่ผู้ใช้มองเห็น
 *
 * ผู้ใช้ของส่วนงาน (ผู้รายงาน/หัวหน้า) ได้เฉพาะส่วนงานตัวเอง - กรองที่คำถามฐานข้อมูล
 * `onlyDepartmentId` ใช้ตอนเปิดหน้ารายละเอียดของส่วนงานเดียว (ยังผ่านการกรองสิทธิ์ก่อนเสมอ)
 */
export async function getTrackingOverview(
  actor: Actor,
  fiscalYear: TrackingYear | null,
  quarter: number,
  opts: {
    onlyDepartmentId?: string;
    now?: Date;
    /** ดูคะแนนของไตรมาสที่ระบุแทนไตรมาสล่าสุด (หน้าคะแนน MOU) - ไม่มีคะแนนไตรมาสนั้น = ทุกส่วนงานยังไม่ประเมิน */
    scoreQuarter?: number;
  } = {}
): Promise<TrackingOverview> {
  const now = opts.now ?? new Date();
  const emptyTotals: TrackingOverview["totals"] = {
    departments: 0,
    reported: 0,
    inProgress: 0,
    notReported: 0,
    overdue: 0,
    notDue: 0,
    successPct: 0,
    indicatorCount: 0,
    submittedIndicators: 0,
    averageScore: null,
    passed: 0,
    failed: 0,
    notEvaluated: 0,
    improved: 0,
    declined: 0,
    unchanged: 0,
    comparable: 0,
  };
  if (!fiscalYear) {
    return {
      fiscalYear: null,
      quarter,
      scoreQuarter: null,
      prevYear: null,
      departments: [],
      totals: emptyTotals,
      trend: [],
      alerts: [],
    };
  }

  // ---- ขอบเขตสิทธิ์: ส่วนงานไหนบ้างที่ผู้ใช้คนนี้เห็น ----
  // ผู้ใช้ของส่วนงานเห็นส่วนงานตัวเอง · ผู้บริหารที่กำหนดสายเห็นเฉพาะส่วนงานในสายบังคับบัญชา
  const deptWhere = {
    isActive: true,
    ...departmentRowScope(actor),
  };
  if (opts.onlyDepartmentId) {
    if (!canViewDepartment(actor, opts.onlyDepartmentId)) {
      return { fiscalYear, quarter, scoreQuarter: null, prevYear: null, departments: [], totals: emptyTotals, trend: [], alerts: [] };
    }
    Object.assign(deptWhere, { id: opts.onlyDepartmentId });
  }

  const allYears = await db.fiscalYear.findMany({
    select: { id: true, year: true },
    orderBy: { year: "asc" },
  });
  const prevYearRow = allYears.find((y) => y.year === fiscalYear.year - 1) ?? null;

  const [departments, indicators, windows, followUps, grossTotals, deductions] = await Promise.all([
    db.department.findMany({
      where: deptWhere,
      select: {
        id: true,
        code: true,
        name: true,
        type: true,
        sortOrder: true,
        commandLine: { select: { name: true } },
      },
      orderBy: { sortOrder: "asc" },
    }),
    db.indicator.findMany({
      where: {
        fiscalYearId: fiscalYear.id,
        status: { not: "ARCHIVED" },
        department: deptWhere,
      },
      select: {
        id: true,
        departmentId: true,
        reports: {
          where: { quarter },
          select: { status: true, returnedAt: true, returnDueAt: true },
        },
        planHeader: { select: { returnedAt: true, returnDueAt: true, confirmedAt: true } },
        mouScores: { where: { quarter }, select: { score: true } },
      },
    }),
    db.submissionWindow.findUnique({
      where: { fiscalYearId_quarter: { fiscalYearId: fiscalYear.id, quarter } },
      select: {
        isCustom: true,
        isForceClosed: true,
        openAt: true,
        closeAt: true,
        exceptions: { select: { departmentId: true, closeAt: true } },
      },
    }),
    db.followUp.findMany({
      where: { fiscalYearId: fiscalYear.id, quarter, department: deptWhere },
      select: {
        departmentId: true,
        status: true,
        dueAt: true,
        note: true,
        updatedAt: true,
        updatedBy: { select: { name: true } },
      },
    }),
    // คะแนนทุกปี ใช้ทั้งคะแนนปีนี้ ปีก่อน และกราฟแนวโน้ม
    mouTotalsByYear(allYears.map((y) => y.id)),
    mouDeductionsByYear(allYears.map((y) => y.id)),
  ]);

  // คะแนนที่ใช้ทุกจุดข้างล่าง (ลำดับ ผ่าน/ไม่ผ่าน เทียบปีก่อน แนวโน้ม) = คะแนนหลังหักคะแนน
  // แปลงตั้งแต่ตรงนี้ที่เดียว จะได้ไม่มีจุดไหนเผลอใช้คะแนนก่อนหัก
  const totals: MouTotals = new Map();
  for (const [yearId, byDept] of grossTotals) {
    const netByDept = new Map<string, Map<number, { value: number; scored: number }>>();
    for (const [deptId, byQuarter] of byDept) {
      const netByQuarter = new Map<number, { value: number; scored: number }>();
      for (const [q, cell] of byQuarter) {
        const ded = deductions.get(yearId)?.get(deptId)?.get(q)?.total ?? null;
        netByQuarter.set(q, { value: netScore(cell.value, ded)!, scored: cell.scored });
      }
      netByDept.set(deptId, netByQuarter);
    }
    totals.set(yearId, netByDept);
  }

  const visibleIds = new Set(departments.map((d) => d.id));
  const yearTotals = totals.get(fiscalYear.id);
  // ไตรมาสคะแนนคิดจากทั้งปี ไม่ใช่เฉพาะส่วนงานที่มองเห็น ให้ทุกคนเห็นงวดเดียวกัน
  const scoreQuarter = opts.scoreQuarter ?? latestScoredQuarter(yearTotals);

  // ปีก่อน: เทียบไตรมาสเดียวกันถ้ามี ไม่งั้นใช้ไตรมาสล่าสุดของปีก่อน
  const prevTotals = prevYearRow ? totals.get(prevYearRow.id) : undefined;
  let prevQuarter: number | null = null;
  if (prevTotals) {
    const latestPrev = latestScoredQuarter(prevTotals);
    const hasSame =
      scoreQuarter !== null &&
      [...prevTotals.values()].some((m) => m.has(scoreQuarter));
    // ระบุไตรมาสมาเอง (เลือกดูรายไตรมาส) = เทียบไตรมาสเดียวกันเท่านั้น ไม่ข้ามไปไตรมาสอื่น
    prevQuarter = hasSame ? scoreQuarter : opts.scoreQuarter !== undefined ? null : latestPrev;
  }

  const range = windowRange(fiscalYear.year, quarter, windows);
  const reportRequired = isReportRequired(fiscalYear.year, quarter);
  const followByDept = new Map(followUps.map((f) => [f.departmentId, f]));

  type Acc = {
    indicatorCount: number;
    submitted: number;
    draft: number;
    returned: number;
    missing: number;
    notEvaluated: number;
    returnedItems: { dueAt: Date | null; kind: "plan" | "report" }[];
  };
  const acc = new Map<string, Acc>();
  for (const ind of indicators) {
    const a = acc.get(ind.departmentId) ?? {
      indicatorCount: 0,
      submitted: 0,
      draft: 0,
      returned: 0,
      missing: 0,
      notEvaluated: 0,
      returnedItems: [],
    };
    a.indicatorCount++;
    const r = ind.reports[0];
    if (!r) a.missing++;
    else if (r.status === "SUBMITTED") {
      a.submitted++;
      if ((ind.mouScores[0]?.score ?? null) === null) a.notEvaluated++;
    } else {
      a.draft++;
      if (r.returnedAt) {
        a.returned++;
        a.returnedItems.push({ dueAt: r.returnDueAt, kind: "report" });
      }
    }
    if (ind.planHeader?.returnedAt && !ind.planHeader.confirmedAt) {
      a.returned++;
      a.returnedItems.push({ dueAt: ind.planHeader.returnDueAt, kind: "plan" });
    }
    acc.set(ind.departmentId, a);
  }

  const alerts: Alert[] = [];
  const rows: DepartmentTracking[] = departments.map((d) => {
    const a = acc.get(d.id);
    const indicatorCount = a?.indicatorCount ?? 0;
    const submitted = a?.submitted ?? 0;
    const draft = a?.draft ?? 0;

    const exception = windows?.exceptions.find((e) => e.departmentId === d.id) ?? null;
    const extended = !!exception && exception.closeAt > range.end;
    const closeAt = extended ? exception!.closeAt : range.end;
    const isOpen = !windows?.isForceClosed && now >= range.start && now <= closeAt;
    const daysLeft = isOpen ? Math.ceil((closeAt.getTime() - now.getTime()) / DAY_MS) : null;

    let state: ReportState;
    if (indicatorCount === 0) state = "NO_INDICATORS";
    else if (!reportRequired) state = "NOT_REQUIRED";
    else if (submitted === indicatorCount) state = "REPORTED";
    else if (now > closeAt) state = "OVERDUE";
    else if (now < range.start && submitted === 0 && draft === 0) state = "NOT_DUE";
    else if (submitted > 0 || draft > 0) state = "IN_PROGRESS";
    else state = "NOT_REPORTED";

    const deptTotals = yearTotals?.get(d.id);
    const cell: MouQuarterTotal | undefined =
      scoreQuarter !== null ? deptTotals?.get(scoreQuarter) : undefined;
    const score = cell ? round4(cell.value) : null;
    const prevCell =
      prevQuarter !== null ? prevTotals?.get(d.id)?.get(prevQuarter) : undefined;
    const prevScore = prevCell ? round4(prevCell.value) : null;

    const f = followByDept.get(d.id);
    const followUp = f
      ? {
          status: (FOLLOW_UP_STATUSES as readonly string[]).includes(f.status)
            ? (f.status as FollowUpStatus)
            : "PENDING",
          dueAt: f.dueAt,
          note: f.note,
          updatedAt: f.updatedAt,
          updatedBy: f.updatedBy?.name ?? null,
        }
      : null;

    // ---- แจ้งเตือนของส่วนงานนี้ (คำนวณสดจากข้อมูลจริงทุกครั้ง) ----
    const base = { departmentId: d.id, departmentCode: d.code, href: `/departments/${d.id}?q=${quarter}` };
    const remaining = indicatorCount - submitted;
    if (state === "OVERDUE") {
      alerts.push({
        ...base,
        kind: "OVERDUE",
        severity: "high",
        title: `${d.code} เกินกำหนดรายงานผลไตรมาส ${quarter}`,
        detail: `ยังไม่ส่งผล ${remaining} จาก ${indicatorCount} ตัวชี้วัด`,
        dueAt: closeAt,
      });
    } else if (
      state !== "REPORTED" &&
      state !== "NO_INDICATORS" &&
      state !== "NOT_REQUIRED" &&
      daysLeft !== null &&
      daysLeft <= fiscalYear.dueSoonDays
    ) {
      alerts.push({
        ...base,
        kind: "DUE_SOON",
        severity: "medium",
        title: `${d.code} ใกล้ถึงกำหนดส่งผลไตรมาส ${quarter} (เหลือ ${daysLeft} วัน)`,
        detail: `ยังไม่ส่งผล ${remaining} จาก ${indicatorCount} ตัวชี้วัด`,
        dueAt: closeAt,
      });
    } else if (state === "NOT_REPORTED" && isOpen) {
      alerts.push({
        ...base,
        kind: "NOT_REPORTED",
        severity: "low",
        title: `${d.code} ยังไม่เริ่มรายงานผลไตรมาส ${quarter}`,
        detail: `${indicatorCount} ตัวชี้วัด`,
        dueAt: closeAt,
      });
    }
    if (a && a.returnedItems.length > 0) {
      const lateReturns = a.returnedItems.filter((x) => x.dueAt && x.dueAt < now).length;
      const nearest = a.returnedItems
        .map((x) => x.dueAt)
        .filter((x): x is Date => x !== null)
        .sort((x, y) => x.getTime() - y.getTime())[0] ?? null;
      const plans = a.returnedItems.filter((x) => x.kind === "plan").length;
      const reports = a.returnedItems.length - plans;
      alerts.push({
        ...base,
        kind: "RETURNED",
        severity: lateReturns > 0 ? "high" : "medium",
        title: `${d.code} มีรายการถูกตีกลับรอแก้ไข ${a.returnedItems.length} รายการ`,
        detail:
          [plans > 0 ? `แผน ${plans}` : null, reports > 0 ? `ผลไตรมาส ${quarter} ${reports}` : null]
            .filter(Boolean)
            .join(" · ") + (lateReturns > 0 ? ` · เลยวันที่กำหนดให้แก้ ${lateReturns} รายการ` : ""),
        dueAt: nearest,
      });
    }
    if (
      a &&
      a.missing > 0 &&
      state !== "NOT_DUE" &&
      state !== "NOT_REQUIRED" &&
      state !== "NOT_REPORTED" &&
      state !== "OVERDUE"
    ) {
      // ยังไม่รายงานเลย/เกินกำหนด แจ้งไปแล้วข้างบน ไม่ต้องแจ้งซ้ำว่าขาดข้อมูล
      alerts.push({
        ...base,
        kind: "MISSING_DATA",
        severity: "low",
        title: `${d.code} มีตัวชี้วัดที่ยังไม่มีข้อมูลไตรมาส ${quarter} ${a.missing} ตัว`,
        detail: "ยังไม่ได้บันทึกผลแม้แต่ฉบับร่าง",
        dueAt: closeAt,
      });
    }
    if (a && a.notEvaluated > 0) {
      alerts.push({
        ...base,
        kind: "NOT_EVALUATED",
        severity: "low",
        title: `${d.code} มีผลที่ส่งแล้วแต่ยังไม่ได้ประเมินคะแนน ${a.notEvaluated} ตัวชี้วัด`,
        detail: `ไตรมาส ${quarter} · ส่วนกลางกรอกคะแนนได้ที่เมนูส่วนงานและหน่วยงาน`,
        dueAt: null,
      });
    }
    if (followUp && followUp.status !== "RESOLVED" && followUp.dueAt && followUp.dueAt < now && state !== "REPORTED") {
      alerts.push({
        ...base,
        kind: "FOLLOW_UP_DUE",
        severity: "high",
        title: `${d.code} เลยวันนัดส่งที่ส่วนกลางกำหนด`,
        detail: followUp.note ?? FOLLOW_UP_LABEL[followUp.status],
        dueAt: followUp.dueAt,
      });
    }

    return {
      id: d.id,
      code: d.code,
      name: d.name,
      type: d.type,
      commandLine: d.commandLine?.name ?? null,
      indicatorCount,
      submittedCount: submitted,
      draftCount: draft,
      returnedCount: a?.returned ?? 0,
      missingCount: a?.missing ?? 0,
      notEvaluatedCount: a?.notEvaluated ?? 0,
      submittedPct: indicatorCount === 0 ? 0 : Math.round((submitted / indicatorCount) * 100),
      state,
      closeAt,
      openAt: range.start,
      extended,
      daysLeft,
      followUp,
      score,
      grossScore: scoreQuarter !== null ? (grossTotals.get(fiscalYear.id)?.get(d.id)?.get(scoreQuarter)?.value ?? null) : null,
      deduction: (scoreQuarter !== null ? deductions.get(fiscalYear.id)?.get(d.id)?.get(scoreQuarter)?.total : 0) ?? 0,
      deductionItems: (scoreQuarter !== null ? deductions.get(fiscalYear.id)?.get(d.id)?.get(scoreQuarter)?.items : []) ?? [],
      scoredCount: cell?.scored ?? 0,
      quarterScores: [1, 2, 3, 4].map((q) => {
        const c = deptTotals?.get(q);
        return c ? round4(c.value) : null;
      }),
      prevScore,
      delta: score !== null && prevScore !== null ? round4(score - prevScore) : null,
      pass: score === null ? null : score >= fiscalYear.passScore,
      rank: null,
    };
  });

  // ลำดับตามคะแนน (มากไปน้อย) เทียบกับ "ทุกส่วนงาน" ไม่ใช่เฉพาะที่มองเห็น
  // ไม่งั้นผู้ใช้ของส่วนงานจะเห็นตัวเองเป็นลำดับ 1 เสมอ · คะแนนเท่ากันได้ลำดับเดียวกัน
  const allScores =
    scoreQuarter === null
      ? []
      : [...(yearTotals?.values() ?? [])]
          .map((m) => m.get(scoreQuarter)?.value)
          .filter((v): v is number => v !== undefined)
          .map(round4);
  for (const r of rows) {
    if (r.score !== null) r.rank = allScores.filter((v) => v > r.score!).length + 1;
  }

  const count = (s: ReportState) => rows.filter((r) => r.state === s).length;
  const counted = rows.filter((r) => r.state !== "NO_INDICATORS" && r.state !== "NOT_REQUIRED");
  const scored = rows.filter((r) => r.score !== null);
  const comparable = rows.filter((r) => r.delta !== null);

  // ---- แนวโน้ม: คะแนนเฉลี่ยของส่วนงานที่มองเห็น รายไตรมาส ทุกปีที่มีคะแนน ----
  const trend: TrendPoint[] = [];
  for (const y of allYears) {
    const byDept = totals.get(y.id);
    if (!byDept) continue;
    for (const q of [1, 2, 3, 4]) {
      const values = [...byDept.entries()]
        .filter(([deptId]) => visibleIds.has(deptId))
        .map(([, m]) => m.get(q)?.value)
        .filter((v): v is number => v !== undefined);
      if (values.length === 0) continue;
      trend.push({
        year: y.year,
        quarter: q,
        average: round4(values.reduce((s, v) => s + v, 0) / values.length),
        count: values.length,
      });
    }
  }

  const severityOrder = { high: 0, medium: 1, low: 2 } as const;
  alerts.sort(
    (x, y) =>
      severityOrder[x.severity] - severityOrder[y.severity] ||
      (x.dueAt?.getTime() ?? Infinity) - (y.dueAt?.getTime() ?? Infinity) ||
      x.departmentCode.localeCompare(y.departmentCode, "th")
  );

  return {
    fiscalYear,
    quarter,
    scoreQuarter,
    prevYear: prevYearRow ? { year: prevYearRow.year, quarter: prevQuarter } : null,
    departments: rows,
    totals: {
      departments: rows.length,
      reported: count("REPORTED"),
      inProgress: count("IN_PROGRESS"),
      notReported: count("NOT_REPORTED"),
      overdue: count("OVERDUE"),
      notDue: count("NOT_DUE"),
      successPct:
        counted.length === 0 ? 0 : Math.round((count("REPORTED") / counted.length) * 1000) / 10,
      indicatorCount: rows.reduce((s, r) => s + r.indicatorCount, 0),
      submittedIndicators: rows.reduce((s, r) => s + r.submittedCount, 0),
      averageScore:
        scored.length === 0
          ? null
          : round4(scored.reduce((s, r) => s + r.score!, 0) / scored.length),
      passed: rows.filter((r) => r.pass === true).length,
      failed: rows.filter((r) => r.pass === false).length,
      notEvaluated: rows.filter((r) => r.pass === null).length,
      improved: comparable.filter((r) => r.delta! > 0).length,
      declined: comparable.filter((r) => r.delta! < 0).length,
      unchanged: comparable.filter((r) => r.delta === 0).length,
      comparable: comparable.length,
    },
    trend,
    alerts,
  };
}

/** แสดงคะแนน 3 ตำแหน่ง หรือขีดถ้ายังไม่มี */
export function formatScore(v: number | null, digits = 3): string {
  return v === null ? "–" : v.toFixed(digits);
}

/** แสดงผลต่างพร้อมเครื่องหมาย เช่น "+0.125" */
export function formatDelta(v: number | null): string {
  if (v === null) return "–";
  if (v === 0) return "0.000";
  return `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(3)}`;
}

export type DimensionCompare = {
  dimensions: string[];
  /** ส่วนงาน -> มิติ -> { คะแนนถ่วงน้ำหนัก, น้ำหนักรวมของมิติ } */
  byDepartment: Map<string, Map<string, { weighted: number | null; weight: number }>>;
};

/**
 * คะแนนถ่วงน้ำหนักแยกตามมิติ สำหรับเปรียบเทียบส่วนงานที่เลือก (หน้าคะแนน MOU)
 * ผู้เรียกต้องกรองรายชื่อส่วนงานตามสิทธิ์มาก่อน (ใช้ id จาก getTrackingOverview)
 */
export async function dimensionCompare(
  fiscalYearId: number,
  departmentIds: string[],
  scoreQuarter: number | null
): Promise<DimensionCompare> {
  const byDepartment: DimensionCompare["byDepartment"] = new Map();
  if (departmentIds.length === 0) return { dimensions: [], byDepartment };
  const indicators = await db.indicator.findMany({
    where: { fiscalYearId, departmentId: { in: departmentIds }, status: { not: "ARCHIVED" } },
    select: {
      departmentId: true,
      dimension: true,
      weight: true,
      mouScores: scoreQuarter === null ? false : { where: { quarter: scoreQuarter }, select: { score: true } },
    },
  });
  const dims = new Set<string>();
  for (const ind of indicators) {
    const dim = ind.dimension ?? "(ไม่ระบุมิติ)";
    dims.add(dim);
    const perDept = byDepartment.get(ind.departmentId) ?? new Map();
    const cell = perDept.get(dim) ?? { weighted: null, weight: 0 };
    cell.weight = round4(cell.weight + ind.weight);
    const score = ind.mouScores ? ind.mouScores[0]?.score ?? null : null;
    if (score !== null) cell.weighted = round4((cell.weighted ?? 0) + (score * ind.weight) / 100);
    perDept.set(dim, cell);
    byDepartment.set(ind.departmentId, perDept);
  }
  return { dimensions: [...dims].sort((a, b) => a.localeCompare(b, "th")), byDepartment };
}
