"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import {
  canReturnSubmission,
  canSendForDepartment,
  canSubmitReport,
} from "@/lib/permissions";
import { notifyAdmins, notifyDepartmentUsers } from "@/lib/notifications";
import { readReturnDueDate } from "@/lib/return-due";
import {
  clearComments,
  combineComments,
  commentSections,
  readComments,
  replaceCommentsOps,
  returnedSectionTouched,
  rowCommentLabels,
} from "@/lib/review-comments";
import { reportSchema, firstError } from "@/lib/validation";
import { calcProgressPct, calcScoreLevel } from "@/lib/scoring";
import { writeAudit, diffFields } from "@/lib/audit";
import { getWindowStatus } from "@/lib/submission-window";
import { returnedResultSections, submittedLockMessage } from "@/lib/report-lock";
import { isReportRequired } from "@/lib/plan";

// ============================================================================
// Server Action สำหรับรายงานผลรายไตรมาส (ข้อ 4, 5)
// ============================================================================
// ส่วนงานกรอกผลงานจริงเอง ระบบคำนวณ % ความก้าวหน้าและคะแนน 1-5 ให้อัตโนมัติ
// แล้วเก็บค่าที่คำนวณได้ลงฐานข้อมูล เพื่อให้ Dashboard ดึงไปสรุปได้เร็ว
// โดยไม่ต้องคำนวณใหม่ทุกครั้งที่เปิดหน้า
//
// ระบบอ่านตัวเลขจากไฟล์แนบเองไม่ได้ (เป็น PDF/Word/สแกน)
// ไฟล์แนบจึงเป็นแค่หลักฐานประกอบ ตัวเลขต้องมาจากที่ส่วนงานกรอก
// ============================================================================

export type FormState = { error: string | null; success?: boolean; message?: string };

/**
 * รายงานของไตรมาสล่าสุดก่อนหน้า `quarter` ที่มีการกรอกไว้
 * ใช้ยกข้อมูลไปเป็นค่าตั้งต้นของไตรมาสใหม่ ผู้กรอกจะได้แก้ต่อจากของเดิม ไม่ต้องพิมพ์ใหม่ทั้งหมด
 */
async function previousReport(indicatorId: string, quarter: number) {
  return db.quarterlyReport.findFirst({
    where: { indicatorId, quarter: { lt: quarter } },
    orderBy: { quarter: "desc" },
    include: { criteriaProgress: { select: { level: true, text: true } } },
  });
}

export async function saveReportAction(
  indicatorId: string,
  quarter: number,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const user = await requireUser();

  if (![1, 2, 3, 4].includes(quarter)) return { error: "ไตรมาสไม่ถูกต้อง" };

  const indicator = await db.indicator.findUnique({
    where: { id: indicatorId },
    include: {
      criteria: { orderBy: { level: "asc" } },
      department: { select: { code: true, name: true } },
    },
  });
  if (!indicator) return { error: "ไม่พบตัวชี้วัดนี้" };

  if (!canSubmitReport(user, indicator.departmentId)) {
    return { error: "คุณไม่มีสิทธิ์กรอกผลการดำเนินงานของส่วนงานนี้" };
  }

  // ไตรมาสที่ไม่ต้องรายงานผล (เช่น ไตรมาส 1 ปี 2569 ยังไม่ลงนาม MOU) - กันการยิงตรงมาบันทึก
  const fy = await db.fiscalYear.findUnique({ where: { id: indicator.fiscalYearId }, select: { year: true } });
  if (fy && !isReportRequired(fy.year, quarter)) {
    return { error: `ไตรมาส ${quarter} ปีบัญชี ${fy.year} ไม่ต้องรายงานผล` };
  }

  // ตรวจช่วงเวลาเปิด-ปิดก่อนบันทึกเสมอ (ข้อ 9)
  // ตรวจที่นี่ ไม่ใช่แค่ซ่อนปุ่มบนหน้าจอ เพราะ Server Action ถูกเรียกตรงได้
  const window = await getWindowStatus({
    fiscalYearId: indicator.fiscalYearId,
    quarter,
    departmentId: indicator.departmentId,
    actor: user,
  });
  if (!window.canWrite) {
    return { error: `บันทึกไม่ได้ — ${window.message}` };
  }

  // ขั้นตอนแรกต้องกรอกแผนดำเนินงานและกด "ส่งแผน" ก่อน จึงรายงานผลรายไตรมาสได้
  // ส่วนกลางข้ามได้ เพราะต้องแก้ข้อมูลให้ส่วนงานได้ทุกกรณี
  if (user.role !== "ADMIN") {
    const planHeader = await db.planHeader.findUnique({
      where: { indicatorId },
      select: { confirmedAt: true },
    });
    if (!planHeader?.confirmedAt) {
      return { error: "กรุณากรอกแผนดำเนินงานและกดส่งแผนก่อน จึงจะรายงานผลรายไตรมาสได้" };
    }
  }

  const parsed = reportSchema.safeParse({
    intent: formData.get("intent") ?? "draft",
    actualValue: formData.get("actualValue") ?? "",
    scoreOverride: formData.get("scoreOverride") ?? "",
    scoreNote: formData.get("scoreNote") ?? "",
  });
  if (!parsed.success) return { error: firstError(parsed.error) };
  const input = parsed.data;

  // ผลถูกตีกลับ และ กปม. ไม่ได้ตีกลับรายการใดในตาราง "เป้าหมายตัวชี้วัด":
  // ผลงานที่ทำได้จริงและคะแนนของไตรมาสคงค่าเดิม (ค่าที่ฟอร์มส่งมาถูกทิ้ง) แต่ยังบันทึก/ส่งผลใหม่ได้
  const returnedSections = await returnedResultSections(indicatorId, quarter, user.role === "ADMIN");
  const targetRows = returnedSections
    ? await db.actionPlan.findMany({
        where: { indicatorId, section: "TARGET" },
        select: { id: true, section: true, criteriaLevel: true },
      })
    : [];
  if (returnedSections && !returnedSectionTouched(returnedSections, "TARGET", targetRows)) {
    const before = await db.quarterlyReport.findUnique({
      where: { indicatorId_quarter: { indicatorId, quarter } },
      select: { actualValue: true, scoreLevel: true, scoreOverridden: true, scoreNote: true },
    });
    if (before) {
      input.actualValue = before.actualValue;
      input.scoreOverride = before.scoreOverridden ? before.scoreLevel : null;
      input.scoreNote = before.scoreNote;
    }
  }

  // คำนวณจากตัวเลขที่กรอก โดยดู "ทิศทาง" ของตัวชี้วัดเสมอ
  const progressPct = calcProgressPct(
    input.actualValue,
    indicator.targetValue,
    indicator.direction
  );
  const autoScore = calcScoreLevel(input.actualValue, indicator.criteria, indicator.direction);

  const existing = await db.quarterlyReport.findUnique({
    where: { indicatorId_quarter: { indicatorId, quarter } },
  });

  // ฟอร์มไม่มีช่องปรับคะแนนด้วยมือแล้ว (11 ธ.ค. 2569) - scoreLevel คือคะแนนคาดการณ์ (ประเมินตนเอง)
  // คะแนนจริงกองประเมินผลบันทึกที่ตาราง MouScore · รายงานเก่าที่เคยปรับด้วยมือไว้ คงค่าที่ปรับไว้ไม่ทับทิ้ง
  if (!formData.has("scoreOverride") && existing?.scoreOverridden) {
    input.scoreOverride = existing.scoreLevel;
    input.scoreNote = existing.scoreNote;
  }
  const overridden = input.scoreOverride !== null;
  const scoreLevel = overridden ? input.scoreOverride : autoScore;

  const submitting = input.intent === "submit";
  // ส่งผลแล้ว หัวหน้าส่วนงานและผู้รายงานแก้ไม่ได้ จนกว่าส่วนกลางจะตีกลับ (ส่วนกลางแก้ได้เสมอ)
  if (existing?.status === "SUBMITTED" && user.role !== "ADMIN") {
    return { error: submittedLockMessage(quarter) };
  }
  // ส่งผล = หัวหน้าส่วนงาน/หน่วยงาน (หรือส่วนกลาง) เท่านั้น ผู้รายงานบันทึกร่างได้อย่างเดียว
  if (submitting && !canSendForDepartment(user, indicator.departmentId)) {
    return {
      error: "ผู้กดส่งผลการดำเนินงานต้องเป็นหัวหน้าส่วนงาน/หัวหน้าหน่วยงาน · บันทึกร่างไว้แล้วแจ้งหัวหน้าให้กดส่ง",
    };
  }

  const data = {
    actualValue: input.actualValue,
    progressPct,
    scoreLevel,
    scoreOverridden: overridden,
    scoreNote: input.scoreNote,
    status: submitting ? ("SUBMITTED" as const) : ("DRAFT" as const),
    submittedAt: submitting ? new Date() : null,
    submittedById: submitting ? user.id : null,
    // ส่งใหม่หลังถูกตีกลับ ล้างเหตุผลที่ตีกลับทิ้ง (บันทึกร่างยังเก็บไว้ให้เห็นว่าต้องแก้อะไร)
    ...(submitting ? { returnedAt: null, returnNote: null, returnDueAt: null } : {}),
  };

  // ช่องปัญหาอุปสรรค ปัจจัย และผลรายค่าเกณฑ์ ถูกเอาออกจากฟอร์มแล้ว (17 ก.ย. 2569)
  // ไม่เขียนทับคอลัมน์และตาราง CriteriaProgress เดิม ข้อมูลที่เคยกรอกจึงไม่หาย
  if (existing) {
    await db.quarterlyReport.update({ where: { id: existing.id }, data });
    // ส่งใหม่หลังถูกตีกลับ ล้างข้อสังเกตใต้แต่ละส่วนของไตรมาสนี้
    if (submitting) await clearComments(indicatorId, quarter);
  } else {
    // รายงานไตรมาสใหม่ ยกข้อมูลทั้งหมดของไตรมาสก่อนหน้ามาด้วย
    // (ช่องที่อยู่ในฟอร์มยกไปตั้งแต่ตอนเปิดหน้าแล้ว ตรงนี้ยกช่องที่ไม่อยู่ในฟอร์ม)
    const previous = await previousReport(indicatorId, quarter);
    await db.quarterlyReport.create({
      data: {
        indicatorId,
        quarter,
        ...data,
        ...(previous
          ? {
              narrative: previous.narrative,
              responsible: previous.responsible,
              objective: previous.objective,
              keyProjects: previous.keyProjects,
              problems: previous.problems,
              supportFactors: previous.supportFactors,
              obstacleFactors: previous.obstacleFactors,
              criteriaProgress: {
                create: previous.criteriaProgress.map((c) => ({ level: c.level, text: c.text })),
              },
            }
          : {}),
      },
    });
  }

  // แจ้งส่วนกลางว่ามีผลส่งเข้ามา (ส่งปกติ หรือส่งแก้ไขหลังถูกตีกลับ)
  if (submitting) {
    const resubmitted = existing?.returnedAt != null;
    await notifyAdmins(
      {
        title: `${indicator.department.code} ${
          resubmitted ? "ส่งผลการดำเนินงานที่แก้ไขแล้ว (หลังตีกลับ)" : "ส่งผลการดำเนินงาน"
        } ข้อ ${indicator.code} ไตรมาส ${quarter}`,
        body: `${indicator.department.name}\n${indicator.name}`,
        link: `/reports/${indicatorId}/${quarter}`,
      },
      user.id,
    );
  }

  await writeAudit({
    userId: user.id,
    action: submitting ? "REPORT_SUBMIT" : "REPORT_SAVE_DRAFT",
    entity: "QuarterlyReport",
    entityId: existing?.id ?? null,
    detail: existing
      ? diffFields(
          {
            actualValue: existing.actualValue,
            scoreLevel: existing.scoreLevel,
            status: existing.status,
          },
          { actualValue: input.actualValue, scoreLevel, status: data.status }
        )
      : {
          indicatorCode: indicator.code,
          quarter,
          actualValue: input.actualValue,
          scoreLevel,
        },
  });

  revalidatePath("/reports");
  revalidatePath(`/reports/${indicatorId}/${quarter}`);
  revalidatePath(`/indicators/${indicatorId}`);
  revalidatePath("/dashboard");
  return {
    error: null,
    success: true,
    message: submitting
      ? `ส่งผลการดำเนินงานไตรมาส ${quarter} เรียบร้อยแล้ว`
      : `บันทึกร่างผลการดำเนินงานไตรมาส ${quarter} เรียบร้อยแล้ว ยังแก้ไขต่อได้`,
  };
}

/**
 * ดึงรายงานกลับมาแก้ไข (จากส่งแล้วเป็นร่าง)
 *
 * ไม่มีขั้นตอนอนุมัติในระบบนี้ การส่งจึงไม่ใช่การล็อกถาวร
 * แต่ต้องกดปุ่มนี้ก่อนแก้ เพื่อให้เห็นชัดว่ากำลังแก้ของที่ส่งไปแล้ว
 */
export async function reopenReportAction(
  indicatorId: string,
  quarter: number,
  _prev: FormState,
  _formData: FormData
): Promise<FormState> {
  const user = await requireUser();

  const indicator = await db.indicator.findUnique({
    where: { id: indicatorId },
    select: { id: true, departmentId: true, code: true, fiscalYearId: true },
  });
  if (!indicator) return { error: "ไม่พบตัวชี้วัดนี้" };

  // ดึงผลที่ส่งแล้วกลับมาแก้ = ส่วนกลางเท่านั้น
  // ส่วนงาน (หัวหน้า/ผู้รายงาน) ต้องให้ส่วนกลางตีกลับผล จึงแก้ได้ (2 ต.ค. 2569)
  if (user.role !== "ADMIN") {
    return { error: "ส่งผลแล้ว ดึงกลับมาแก้ไม่ได้ · ถ้าต้องแก้ติดต่อส่วนกลางให้ตีกลับผล" };
  }

  const window = await getWindowStatus({
    fiscalYearId: indicator.fiscalYearId,
    quarter,
    departmentId: indicator.departmentId,
    actor: user,
  });
  if (!window.canWrite) {
    return { error: `ดึงกลับมาแก้ไม่ได้ — ${window.message}` };
  }

  const existing = await db.quarterlyReport.findUnique({
    where: { indicatorId_quarter: { indicatorId, quarter } },
  });
  if (!existing) return { error: "ยังไม่มีรายงานของไตรมาสนี้" };
  if (existing.status !== "SUBMITTED") return { error: "รายงานนี้เป็นร่างอยู่แล้ว" };

  await db.quarterlyReport.update({
    where: { id: existing.id },
    data: { status: "DRAFT", submittedAt: null, submittedById: null },
  });

  await writeAudit({
    userId: user.id,
    action: "REPORT_REOPEN",
    entity: "QuarterlyReport",
    entityId: existing.id,
    detail: { indicatorCode: indicator.code, quarter },
  });

  revalidatePath("/reports");
  revalidatePath(`/reports/${indicatorId}/${quarter}`);
  revalidatePath("/dashboard");
  return {
    error: null,
    success: true,
    message: `ดึงผลไตรมาส ${quarter} กลับมาเป็นร่างแล้ว แก้ไขแล้วกดส่งผลการดำเนินงานใหม่`,
  };
}

/**
 * ส่วนกลางตีกลับผลการดำเนินงานที่ส่งมาแล้ว (ผิดพลาด) ให้ส่วนงานแก้
 *
 * รายงานกลับเป็นร่าง เก็บเหตุผลไว้แสดงบนหน้ารายงาน แล้วแจ้งเตือนหัวหน้าส่วนงาน
 * ผู้รายงานแก้ไข แล้วหัวหน้าส่วนงานกดส่งผลใหม่ (ล้างเหตุผลใน saveReportAction)
 */
export async function returnReportAction(
  indicatorId: string,
  quarter: number,
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const user = await requireUser();
  if (!canReturnSubmission(user)) {
    return { error: "เฉพาะส่วนกลางเท่านั้นที่ตีกลับผลการดำเนินงานได้" };
  }

  const indicator = await db.indicator.findUnique({
    where: { id: indicatorId },
    select: {
      id: true,
      code: true,
      name: true,
      departmentId: true,
      criteria: { select: { level: true }, orderBy: { level: "asc" } },
      plans: { select: { id: true, section: true, criteriaLevel: true, sortOrder: true } },
    },
  });
  if (!indicator) return { error: "ไม่พบตัวชี้วัดนี้" };

  // ข้อสังเกต กปม. รายขั้นตอน (กล่องใต้แต่ละบรรทัด) ขั้นตอนที่ไม่มีข้อสังเกตจะถูกล็อกไว้ระหว่างแก้
  const comments = readComments(
    formData,
    commentSections(
      indicator.criteria.map((c) => c.level),
      indicator.plans.map((p) => p.id),
    ),
  );
  if (comments.length === 0) {
    return { error: "กรุณาเขียนข้อสังเกต กปม. ใต้ขั้นตอนที่ต้องแก้ อย่างน้อย 1 ขั้นตอนก่อนตีกลับ" };
  }
  const returnNote = combineComments(comments, rowCommentLabels(indicator.plans));
  const due = readReturnDueDate(formData);
  if (due.error) return { error: due.error };
  const returnDueAt = due.dueAt;

  const existing = await db.quarterlyReport.findUnique({
    where: { indicatorId_quarter: { indicatorId, quarter } },
  });
  if (!existing || existing.status !== "SUBMITTED") {
    return { error: "ตีกลับได้เฉพาะผลที่ส่งแล้ว" };
  }

  await db.$transaction([
    db.quarterlyReport.update({
      where: { id: existing.id },
      data: {
        status: "DRAFT",
        submittedAt: null,
        submittedById: null,
        returnedAt: new Date(),
        returnNote,
        returnDueAt,
      },
    }),
    ...replaceCommentsOps(indicatorId, quarter, comments),
  ]);

  await notifyDepartmentUsers(indicator.departmentId, {
    title: `ส่วนกลางตีกลับผลการดำเนินงาน ข้อ ${indicator.code} ไตรมาส ${quarter}`,
    body: `${indicator.name}
ข้อสังเกต กปม. (ขั้นตอนที่ต้องแก้):
${returnNote}`,
    link: `/reports/${indicatorId}/${quarter}#return`,
    dueAt: returnDueAt,
  });

  await writeAudit({
    userId: user.id,
    action: "REPORT_RETURN",
    entity: "QuarterlyReport",
    entityId: existing.id,
    detail: { indicatorCode: indicator.code, quarter, returnNote, returnDueAt },
  });

  revalidatePath("/reports");
  revalidatePath(`/reports/${indicatorId}/${quarter}`);
  revalidatePath("/dashboard");
  return {
    error: null,
    success: true,
    message: `ตีกลับผลไตรมาส ${quarter} แล้ว แจ้งเตือนผู้รายงานและหัวหน้าส่วนงานแล้ว`,
  };
}
