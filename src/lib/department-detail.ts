import { db } from "@/lib/db";
import type { Actor } from "@/lib/permissions";
import { canViewDepartment } from "@/lib/permissions";
import { compareCode, mouDeductionsByYear, mouTotalsByYear, netScore, roundScore } from "@/lib/mou-scores";
import { targetLabel } from "@/lib/scoring";
import {
  getTrackingOverview,
  type DepartmentTracking,
  type TrackingOverview,
  type TrackingYear,
} from "@/lib/tracking";

// ============================================================================
// รายละเอียดผลการดำเนินงานของส่วนงานเดียว (หน้า /departments/[id], หน้าพิมพ์ และไฟล์ Excel)
// ============================================================================
// ตัวเลขสรุปของส่วนงาน (สถานะ คะแนนรวม เทียบปีก่อน) มาจาก getTrackingOverview ชุดเดียวกับแดชบอร์ด
// ไฟล์นี้เพิ่มเฉพาะรายละเอียดรายตัวชี้วัด หลักฐาน และประวัติ ซึ่งแดชบอร์ดไม่ต้องใช้
// ============================================================================

export type IndicatorDetail = {
  id: string;
  code: string;
  name: string;
  dimension: string | null;
  unit: string;
  weight: number;
  /** คะแนนเต็มถ่วงน้ำหนักของข้อนี้ = 5 × น้ำหนัก ÷ 100 */
  fullWeighted: number;
  target: string;
  direction: "HIGHER_IS_BETTER" | "LOWER_IS_BETTER";
  /** ผลการดำเนินงานจริงที่ส่วนงานรายงาน ของไตรมาสที่เลือก */
  actualValue: number | null;
  /** ร้อยละความสำเร็จ (คำนวณตอนบันทึกผล ตามสูตรใน lib/scoring.ts) */
  progressPct: number | null;
  reportStatus: "SUBMITTED" | "DRAFT" | "RETURNED" | "NONE";
  submittedAt: Date | null;
  planConfirmed: boolean;
  /** คะแนน MOU รายไตรมาส (ช่อง 0 = ไตรมาส 1) */
  mouScores: (number | null)[];
  /** คะแนน MOU ณ ไตรมาสคะแนนของปี */
  score: number | null;
  /** คะแนนถ่วงน้ำหนัก = คะแนน × น้ำหนัก ÷ 100 */
  weightedScore: number | null;
  mouNote: string | null;
  evidenceCount: number;
};

export type EvidenceFile = {
  id: string;
  kind: "report" | "plan";
  href: string;
  name: string;
  indicatorCode: string;
  quarter: number | null;
  sizeBytes: number;
  uploadedAt: Date;
  uploadedBy: string | null;
};

export type HistoryEntry = {
  at: Date;
  who: string | null;
  action: string;
  label: string;
  indicatorCode: string | null;
  quarter: number | null;
  note: string | null;
};

export type DepartmentDetail = {
  department: { id: string; code: string; name: string; type: string; commandLine: string | null };
  overview: TrackingOverview;
  row: DepartmentTracking;
  /** คะแนนรวมปีก่อนรายไตรมาส (ช่อง 0 = ไตรมาส 1) - null ทั้งแถว = ไม่มีปีก่อน */
  prevQuarterScores: (number | null)[] | null;
  indicators: IndicatorDetail[];
  evidence: EvidenceFile[];
  history: HistoryEntry[];
};

const ACTION_LABEL: Record<string, string> = {
  REPORT_SUBMIT: "ส่งผลการดำเนินงาน",
  REPORT_SAVE_DRAFT: "บันทึกร่างผลการดำเนินงาน",
  REPORT_REOPEN: "ดึงผลกลับมาแก้ไข",
  REPORT_RETURN: "ส่วนกลางตีกลับผล",
  PLAN_CONFIRM: "ส่งแผน",
  PLAN_SAVE: "บันทึกแผน",
  PLAN_RETURN: "ส่วนกลางตีกลับแผน",
  ATTACHMENT_UPLOAD: "แนบไฟล์หลักฐาน",
  ATTACHMENT_DELETE: "ลบไฟล์หลักฐาน",
  PLAN_ATTACHMENT_UPLOAD: "แนบไฟล์หลักฐานในแผน",
  PLAN_ATTACHMENT_DELETE: "ลบไฟล์หลักฐานในแผน",
  INDICATOR_CREATE: "เพิ่มตัวชี้วัด",
  INDICATOR_UPDATE: "แก้ไขตัวชี้วัด",
  INDICATOR_ARCHIVE: "ยกเลิกตัวชี้วัด",
  MOU_SCORE_SAVE: "ส่วนกลางบันทึกคะแนน MOU",
  FOLLOW_UP_SAVE: "ส่วนกลางบันทึกการติดตาม",
};

const round4 = roundScore;

/** คืน null เมื่อไม่พบ หรือผู้ใช้ไม่มีสิทธิ์ดูส่วนงานนี้ (หน้าเรียกแล้วตอบ 404 เหมือนกัน ไม่บอกว่ามีอยู่) */
export async function getDepartmentDetail(
  actor: Actor,
  departmentId: string,
  year: TrackingYear,
  quarter: number
): Promise<DepartmentDetail | null> {
  if (!canViewDepartment(actor, departmentId)) return null;

  const department = await db.department.findUnique({
    where: { id: departmentId },
    select: { id: true, code: true, name: true, type: true, commandLine: { select: { name: true } } },
  });
  if (!department) return null;

  // ทุกส่วนของหน้ารายละเอียดเป็นของไตรมาสที่เลือก (คะแนน การหัก การเทียบปีก่อน ไฟล์ และประวัติ)
  const overview = await getTrackingOverview(actor, year, quarter, { onlyDepartmentId: departmentId, scoreQuarter: quarter });
  const row = overview.departments[0];
  if (!row) return null;

  const scoreQuarter = overview.scoreQuarter;

  const indicators = await db.indicator.findMany({
    where: { fiscalYearId: year.id, departmentId, status: { not: "ARCHIVED" } },
    select: {
      id: true,
      code: true,
      name: true,
      dimension: true,
      unit: true,
      weight: true,
      targetValue: true,
      targetText: true,
      direction: true,
      planHeader: { select: { confirmedAt: true } },
      mouScores: { select: { quarter: true, score: true, note: true } },
      reports: {
        select: {
          id: true,
          quarter: true,
          status: true,
          actualValue: true,
          progressPct: true,
          submittedAt: true,
          returnedAt: true,
          returnNote: true,
          submittedBy: { select: { name: true } },
          attachments: {
            select: {
              id: true,
              originalName: true,
              sizeBytes: true,
              uploadedAt: true,
              uploadedBy: { select: { name: true } },
            },
          },
        },
      },
      plans: {
        select: {
          attachments: {
            select: {
              id: true,
              originalName: true,
              sizeBytes: true,
              uploadedAt: true,
              uploadedBy: { select: { name: true } },
            },
          },
        },
      },
    },
  });
  indicators.sort((a, b) => compareCode(a.code, b.code));

  const evidence: EvidenceFile[] = [];
  const history: HistoryEntry[] = [];

  const rows: IndicatorDetail[] = indicators.map((ind) => {
    const r = ind.reports.find((x) => x.quarter === quarter);
    const scoreCell = scoreQuarter ? ind.mouScores.find((s) => s.quarter === scoreQuarter) : undefined;
    const score = scoreCell?.score ?? null;

    let evidenceCount = 0;
    for (const rep of ind.reports) {
      if (rep.quarter !== quarter) continue;
      for (const f of rep.attachments) {
        evidenceCount++;
        evidence.push({
          id: f.id,
          kind: "report",
          href: `/api/attachments/${f.id}`,
          name: f.originalName,
          indicatorCode: ind.code,
          quarter: rep.quarter,
          sizeBytes: f.sizeBytes,
          uploadedAt: f.uploadedAt,
          uploadedBy: f.uploadedBy?.name ?? null,
        });
      }
      // ประวัติการส่งรายงานจากตัวรายงานเอง (ครบแม้รายการที่เกิดก่อนมีบันทึกประวัติ)
      if (rep.submittedAt) {
        history.push({
          at: rep.submittedAt,
          who: rep.submittedBy?.name ?? null,
          action: "REPORT_SUBMITTED_STATE",
          label: "ส่งผลการดำเนินงาน (สถานะปัจจุบัน)",
          indicatorCode: ind.code,
          quarter: rep.quarter,
          note: null,
        });
      }
      if (rep.returnedAt) {
        history.push({
          at: rep.returnedAt,
          who: null,
          action: "REPORT_RETURNED_STATE",
          label: "ส่วนกลางตีกลับผล (รอส่งใหม่)",
          indicatorCode: ind.code,
          quarter: rep.quarter,
          note: rep.returnNote,
        });
      }
    }
    for (const p of ind.plans) {
      for (const f of p.attachments) {
        evidenceCount++;
        evidence.push({
          id: f.id,
          kind: "plan",
          href: `/api/plan-attachments/${f.id}`,
          name: f.originalName,
          indicatorCode: ind.code,
          quarter: null,
          sizeBytes: f.sizeBytes,
          uploadedAt: f.uploadedAt,
          uploadedBy: f.uploadedBy?.name ?? null,
        });
      }
    }

    return {
      id: ind.id,
      code: ind.code,
      name: ind.name,
      dimension: ind.dimension,
      unit: ind.unit,
      weight: ind.weight,
      fullWeighted: round4((5 * ind.weight) / 100),
      target: targetLabel(ind),
      direction: ind.direction,
      actualValue: r?.actualValue ?? null,
      progressPct: r?.progressPct ?? null,
      reportStatus: !r ? "NONE" : r.status === "SUBMITTED" ? "SUBMITTED" : r.returnedAt ? "RETURNED" : "DRAFT",
      submittedAt: r?.submittedAt ?? null,
      planConfirmed: !!ind.planHeader?.confirmedAt,
      mouScores: [1, 2, 3, 4].map((q) => ind.mouScores.find((s) => s.quarter === q)?.score ?? null),
      score,
      weightedScore: score === null ? null : round4((score * ind.weight) / 100),
      mouNote: scoreCell?.note ?? null,
      evidenceCount,
    };
  });

  // ---- ประวัติการแก้ไขจากบันทึกการใช้งาน (AuditLog) ----
  const indicatorIds = indicators.map((i) => i.id);
  const reportIds = indicators.flatMap((i) => i.reports.map((r) => r.id));
  const codeById = new Map(indicators.map((i) => [i.id, i.code]));
  const codeByReport = new Map(indicators.flatMap((i) => i.reports.map((r) => [r.id, i.code] as const)));
  const quarterByReport = new Map(indicators.flatMap((i) => i.reports.map((r) => [r.id, r.quarter] as const)));
  const evidenceCode = new Map(evidence.map((e) => [e.id, e.indicatorCode]));

  const logs = await db.auditLog.findMany({
    where: {
      OR: [
        { entity: "QuarterlyReport", entityId: { in: reportIds } },
        { entity: { in: ["ActionPlan", "Indicator"] }, entityId: { in: indicatorIds } },
        { entity: { in: ["Attachment", "PlanAttachment"] }, entityId: { in: evidence.map((e) => e.id) } },
        { entity: { in: ["MouScore", "FollowUp"] }, entityId: departmentId },
      ],
    },
    select: { action: true, entityId: true, createdAt: true, detail: true, user: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  for (const l of logs) {
    const id = l.entityId ?? "";
    const detail = (l.detail ?? {}) as Record<string, unknown>;
    const note =
      typeof detail.returnNote === "string"
        ? detail.returnNote
        : typeof detail.note === "string"
          ? detail.note
          : null;
    history.push({
      at: l.createdAt,
      who: l.user?.name ?? null,
      action: l.action,
      label: ACTION_LABEL[l.action] ?? l.action,
      indicatorCode: codeByReport.get(id) ?? codeById.get(id) ?? evidenceCode.get(id) ?? null,
      quarter: quarterByReport.get(id) ?? (typeof detail.quarter === "number" ? detail.quarter : null),
      note,
    });
  }
  // บันทึกส่งผลใน AuditLog กับสถานะปัจจุบันของรายงานบอกเหตุการณ์เดียวกัน ถ้ามีทั้งคู่ เก็บของ AuditLog ไว้
  const fromLog = new Set(
    history.filter((h) => h.action === "REPORT_SUBMIT").map((h) => `${h.indicatorCode}|${h.quarter}`)
  );
  const merged = history.filter(
    (h) =>
      // รายการที่ระบุไตรมาส เก็บเฉพาะของไตรมาสที่เลือก (แผนดำเนินงาน/ตัวชี้วัดไม่มีไตรมาส ใช้ร่วมทั้งปี จึงเก็บไว้)
      (h.quarter === null || h.quarter === quarter) &&
      (h.action !== "REPORT_SUBMITTED_STATE" || !fromLog.has(`${h.indicatorCode}|${h.quarter}`))
  );
  merged.sort((a, b) => b.at.getTime() - a.at.getTime());

  // ---- คะแนนรวมปีก่อนรายไตรมาส ----
  let prevQuarterScores: (number | null)[] | null = null;
  if (overview.prevYear) {
    // ใช้ฟังก์ชันรวมคะแนนตัวเดียวกับแดชบอร์ด ตัวเลขจึงตรงกันทุกหลัก
    const prevRow = await db.fiscalYear.findUnique({
      where: { year: overview.prevYear.year },
      select: { id: true },
    });
    if (prevRow) {
      const [gross, ded] = await Promise.all([mouTotalsByYear([prevRow.id]), mouDeductionsByYear([prevRow.id])]);
      const byQuarter = gross.get(prevRow.id)?.get(departmentId);
      const dedByQuarter = ded.get(prevRow.id)?.get(departmentId);
      // คะแนนหลังหักคะแนน เหมือนแดชบอร์ด
      prevQuarterScores = [1, 2, 3, 4].map((q) => {
        const c = byQuarter?.get(q);
        return c ? netScore(c.value, dedByQuarter?.get(q)?.total ?? null) : null;
      });
    }
  }

  evidence.sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());

  return {
    department: {
      id: department.id,
      code: department.code,
      name: department.name,
      type: department.type,
      commandLine: department.commandLine?.name ?? null,
    },
    overview,
    row,
    prevQuarterScores,
    indicators: rows,
    evidence,
    history: merged,
  };
}

export const REPORT_STATUS_LABEL: Record<IndicatorDetail["reportStatus"], string> = {
  SUBMITTED: "ส่งผลแล้ว",
  DRAFT: "บันทึกร่าง",
  RETURNED: "ถูกตีกลับ",
  NONE: "ยังไม่มีข้อมูล",
};

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
