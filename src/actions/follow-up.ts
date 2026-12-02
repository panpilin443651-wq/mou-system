"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canManageFollowUp, canManageSystem } from "@/lib/permissions";
import { firstError } from "@/lib/validation";
import { writeAudit } from "@/lib/audit";
import { bangkokDateToUtc, formatThaiDate, utcToBangkokDateInput } from "@/lib/datetime";
import { notifyDepartmentUsers } from "@/lib/notifications";
import { FOLLOW_UP_LABEL, FOLLOW_UP_STATUSES } from "@/lib/tracking";

// ============================================================================
// บันทึกการติดตามงานรายส่วนงาน และตั้งค่าเกณฑ์การประเมินรายปี (เฉพาะส่วนกลาง)
// ============================================================================
// ตรวจสิทธิ์และตรวจข้อมูลที่ฝั่งเซิร์ฟเวอร์ทุกครั้ง การซ่อนฟอร์มบนหน้าจอเป็นแค่ความสะดวก
// ============================================================================

export type FollowUpState = { error: string | null; message?: string | null };

const followUpSchema = z.object({
  fiscalYearId: z.coerce.number().int().positive(),
  departmentId: z.string().min(1).max(64),
  quarter: z.coerce.number().int().min(1, "ไตรมาสไม่ถูกต้อง").max(4, "ไตรมาสไม่ถูกต้อง"),
  status: z.enum(FOLLOW_UP_STATUSES, { message: "สถานะการติดตามไม่ถูกต้อง" }),
  dueDate: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "รูปแบบวันที่ไม่ถูกต้อง"),
  note: z.string().trim().max(1000, "หมายเหตุยาวเกิน 1,000 ตัวอักษร"),
  notify: z.boolean(),
});

export async function saveFollowUpAction(_prev: FollowUpState, formData: FormData): Promise<FollowUpState> {
  const user = await requireUser();
  if (!canManageFollowUp(user)) return { error: "เฉพาะส่วนกลางเท่านั้นที่บันทึกการติดตามได้" };

  const parsed = followUpSchema.safeParse({
    fiscalYearId: formData.get("fiscalYearId"),
    departmentId: formData.get("departmentId"),
    quarter: formData.get("quarter"),
    status: formData.get("status"),
    dueDate: formData.get("dueDate") ?? "",
    note: formData.get("note") ?? "",
    notify: formData.get("notify") === "on",
  });
  if (!parsed.success) return { error: firstError(parsed.error) };
  const input = parsed.data;

  // ส่วนงานและปีบัญชีต้องมีอยู่จริง กันการยิง id มั่วเข้ามา
  const [department, year] = await Promise.all([
    db.department.findUnique({ where: { id: input.departmentId }, select: { id: true, code: true } }),
    db.fiscalYear.findUnique({ where: { id: input.fiscalYearId }, select: { year: true } }),
  ]);
  if (!department || !year) return { error: "ไม่พบส่วนงานหรือปีบัญชี" };

  const dueAt = input.dueDate ? bangkokDateToUtc(input.dueDate, true) : null;
  // แปลงกลับต้องได้วันเดิม - กันวันที่ไม่มีจริงอย่าง 2026-02-30 ที่ Date.UTC ปัดข้ามไปเดือนถัดไปเงียบๆ
  if (input.dueDate && (!dueAt || utcToBangkokDateInput(dueAt) !== input.dueDate)) {
    return { error: "วันที่นัดส่งไม่ถูกต้อง" };
  }

  const key = {
    fiscalYearId_departmentId_quarter: {
      fiscalYearId: input.fiscalYearId,
      departmentId: input.departmentId,
      quarter: input.quarter,
    },
  };
  const before = await db.followUp.findUnique({ where: key, select: { status: true, dueAt: true, note: true } });
  await db.followUp.upsert({
    where: key,
    create: {
      fiscalYearId: input.fiscalYearId,
      departmentId: input.departmentId,
      quarter: input.quarter,
      status: input.status,
      dueAt,
      note: input.note || null,
      updatedById: user.id,
    },
    update: { status: input.status, dueAt, note: input.note || null, updatedById: user.id },
  });

  let notified = 0;
  if (input.notify && input.status !== "RESOLVED") {
    notified = await notifyDepartmentUsers(input.departmentId, {
      title: `ส่วนกลางติดตามการรายงานผล MOU ไตรมาส ${input.quarter}/${year.year}`,
      body: [input.note || null, dueAt ? `กรุณาดำเนินการภายใน ${formatThaiDate(dueAt)}` : null]
        .filter(Boolean)
        .join(" · ") || null,
      link: `/departments/${input.departmentId}?q=${input.quarter}`,
      dueAt,
    });
  }

  await writeAudit({
    userId: user.id,
    action: "FOLLOW_UP_SAVE",
    entity: "FollowUp",
    entityId: input.departmentId,
    detail: {
      year: year.year,
      quarter: input.quarter,
      from: before ? { status: before.status, dueAt: before.dueAt?.toISOString() ?? null, note: before.note } : null,
      to: { status: input.status, dueAt: dueAt?.toISOString() ?? null, note: input.note || null },
      note: input.note || null,
      notified,
    },
  });

  revalidatePath("/follow-up");
  revalidatePath("/dashboard");
  revalidatePath("/departments");
  return {
    error: null,
    message:
      `บันทึก "${FOLLOW_UP_LABEL[input.status]}" ของ ${department.code} แล้ว` +
      (input.notify ? (notified > 0 ? ` · แจ้งเตือนส่วนงานแล้ว ${notified} คน` : " · ส่วนงานนี้ยังไม่มีบัญชีผู้ใช้ จึงไม่มีผู้รับแจ้งเตือน") : ""),
  };
}

const settingsSchema = z.object({
  fiscalYearId: z.coerce.number().int().positive(),
  passScore: z.coerce
    .number({ message: "เกณฑ์ผ่านต้องเป็นตัวเลข" })
    .min(0, "เกณฑ์ผ่านต้องอยู่ระหว่าง 0 ถึง 5")
    .max(5, "เกณฑ์ผ่านต้องอยู่ระหว่าง 0 ถึง 5"),
  dueSoonDays: z.coerce
    .number({ message: "จำนวนวันต้องเป็นตัวเลข" })
    .int("จำนวนวันต้องเป็นจำนวนเต็ม")
    .min(0, "จำนวนวันต้องอยู่ระหว่าง 0 ถึง 90")
    .max(90, "จำนวนวันต้องอยู่ระหว่าง 0 ถึง 90"),
});

/** ตั้งเกณฑ์ผ่านการประเมินและจำนวนวันเตือนใกล้ครบกำหนด ของปีบัญชีหนึ่ง */
export async function saveEvaluationSettingsAction(_prev: FollowUpState, formData: FormData): Promise<FollowUpState> {
  const user = await requireUser();
  if (!canManageSystem(user)) return { error: "เฉพาะส่วนกลางเท่านั้นที่ตั้งค่าเกณฑ์ได้" };

  const parsed = settingsSchema.safeParse({
    fiscalYearId: formData.get("fiscalYearId"),
    passScore: formData.get("passScore"),
    dueSoonDays: formData.get("dueSoonDays"),
  });
  if (!parsed.success) return { error: firstError(parsed.error) };
  const input = parsed.data;

  const before = await db.fiscalYear.findUnique({
    where: { id: input.fiscalYearId },
    select: { year: true, passScore: true, dueSoonDays: true },
  });
  if (!before) return { error: "ไม่พบปีบัญชี" };

  await db.fiscalYear.update({
    where: { id: input.fiscalYearId },
    data: { passScore: input.passScore, dueSoonDays: input.dueSoonDays },
  });
  await writeAudit({
    userId: user.id,
    action: "EVALUATION_SETTINGS_UPDATE",
    entity: "FiscalYear",
    entityId: String(input.fiscalYearId),
    detail: {
      passScore: { from: before.passScore, to: input.passScore },
      dueSoonDays: { from: before.dueSoonDays, to: input.dueSoonDays },
    },
  });

  revalidatePath("/admin/fiscal-years");
  revalidatePath("/dashboard");
  revalidatePath("/scores");
  return { error: null, message: `บันทึกเกณฑ์ของปีบัญชี ${before.year} แล้ว` };
}
