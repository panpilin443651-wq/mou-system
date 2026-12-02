"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canManageMouScores } from "@/lib/permissions";
import { firstError } from "@/lib/validation";
import { writeAudit } from "@/lib/audit";
import { DEDUCTION_CATEGORIES, deductionLabel } from "@/lib/mou-scores";

// ============================================================================
// บันทึก / ลบ การหักคะแนนของส่วนงาน - เฉพาะส่วนกลาง (สิทธิ์เดียวกับการให้คะแนน MOU)
// คะแนนผลการดำเนินงานทุกหน้า = คะแนนรวมถ่วงน้ำหนัก - ยอดหักของงวดนั้น
// ============================================================================

export type DeductionState = { error: string | null; message?: string | null };

const schema = z.object({
  fiscalYearId: z.coerce.number().int().positive(),
  departmentId: z.string().min(1).max(64),
  quarter: z.coerce.number().int().min(1, "ไตรมาสไม่ถูกต้อง").max(4, "ไตรมาสไม่ถูกต้อง"),
  category: z.enum(DEDUCTION_CATEGORIES, { message: "ประเภทการหักไม่ถูกต้อง" }),
  points: z.coerce
    .number({ message: "คะแนนที่หักต้องเป็นตัวเลข" })
    .gt(0, "คะแนนที่หักต้องมากกว่า 0")
    .max(5, "คะแนนที่หักต้องไม่เกิน 5 (คะแนนเต็ม)"),
  note: z.string().trim().max(500, "หมายเหตุยาวเกิน 500 ตัวอักษร"),
});

function revalidate(departmentId: string) {
  revalidatePath("/dashboard");
  revalidatePath("/scores");
  revalidatePath("/departments");
  revalidatePath(`/departments/${departmentId}`);
  revalidatePath("/indicators");
}

/** เพิ่มหรือแก้ยอดหัก (ประเภทละ 1 รายการต่องวด - บันทึกซ้ำประเภทเดิม = แก้ยอด) */
export async function saveDeductionAction(_prev: DeductionState, formData: FormData): Promise<DeductionState> {
  const user = await requireUser();
  if (!canManageMouScores(user)) return { error: "เฉพาะส่วนกลางเท่านั้นที่บันทึกการหักคะแนนได้" };

  const parsed = schema.safeParse({
    fiscalYearId: formData.get("fiscalYearId"),
    departmentId: formData.get("departmentId"),
    quarter: formData.get("quarter"),
    category: formData.get("category"),
    points: formData.get("points"),
    note: formData.get("note") ?? "",
  });
  if (!parsed.success) return { error: firstError(parsed.error) };
  const input = parsed.data;
  if (input.category === "OTHER" && !input.note) return { error: "ประเภท \"หักอื่นๆ\" ต้องระบุเหตุผลในหมายเหตุ" };

  const [department, year] = await Promise.all([
    db.department.findUnique({ where: { id: input.departmentId }, select: { code: true } }),
    db.fiscalYear.findUnique({ where: { id: input.fiscalYearId }, select: { year: true } }),
  ]);
  if (!department || !year) return { error: "ไม่พบส่วนงานหรือปีบัญชี" };

  const key = {
    fiscalYearId_departmentId_quarter_category: {
      fiscalYearId: input.fiscalYearId,
      departmentId: input.departmentId,
      quarter: input.quarter,
      category: input.category,
    },
  };
  const before = await db.mouDeduction.findUnique({ where: key, select: { points: true, note: true } });
  await db.mouDeduction.upsert({
    where: key,
    create: { ...key.fiscalYearId_departmentId_quarter_category, points: input.points, note: input.note || null, updatedById: user.id },
    update: { points: input.points, note: input.note || null, updatedById: user.id },
  });

  await writeAudit({
    userId: user.id,
    action: "MOU_DEDUCTION_SAVE",
    entity: "MouScore",
    entityId: input.departmentId,
    detail: {
      year: year.year,
      quarter: input.quarter,
      category: input.category,
      from: before ? { points: before.points, note: before.note } : null,
      to: { points: input.points, note: input.note || null },
      note: `${deductionLabel(input.category)} ${input.points}${input.note ? ` (${input.note})` : ""}`,
    },
  });
  revalidate(input.departmentId);
  return { error: null, message: `บันทึก${deductionLabel(input.category)} ${input.points} คะแนน ของ ${department.code} แล้ว` };
}

/** ลบรายการหัก */
export async function deleteDeductionAction(deductionId: string): Promise<DeductionState> {
  const user = await requireUser();
  if (!canManageMouScores(user)) return { error: "เฉพาะส่วนกลางเท่านั้นที่ลบการหักคะแนนได้" };

  const row = await db.mouDeduction.findUnique({
    where: { id: deductionId },
    select: { departmentId: true, quarter: true, category: true, points: true, note: true, fiscalYear: { select: { year: true } } },
  });
  if (!row) return { error: "ไม่พบรายการนี้ อาจถูกลบไปแล้ว" };

  await db.mouDeduction.delete({ where: { id: deductionId } });
  await writeAudit({
    userId: user.id,
    action: "MOU_DEDUCTION_DELETE",
    entity: "MouScore",
    entityId: row.departmentId,
    detail: {
      year: row.fiscalYear.year,
      quarter: row.quarter,
      category: row.category,
      from: { points: row.points, note: row.note },
      note: `ลบ${deductionLabel(row.category)} ${row.points}`,
    },
  });
  revalidate(row.departmentId);
  return { error: null, message: `ลบ${deductionLabel(row.category)} แล้ว` };
}
