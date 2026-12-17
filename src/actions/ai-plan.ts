"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { PlanSection } from "@prisma/client";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { writeAudit } from "@/lib/audit";
import { normalizePlanItems, planDraftItemSchema } from "@/lib/ai";
import { aiPlanGuard } from "@/lib/ai-plan-guard";
import { MONTH_COUNT, planLevelGroups } from "@/lib/plan";

// เพิ่มรายการแผนที่ AI ร่าง (และผู้ใช้เลือกแล้ว) เป็นบรรทัดใหม่ต่อท้ายแต่ละตาราง - แผนยังเป็นร่าง ยังไม่ส่ง
// ไม่ลบหรือแก้บรรทัดเดิม · ตรวจสิทธิ์และสถานะแผนซ้ำที่นี่ (เรียก action ตรงได้โดยไม่ผ่านหน้าเว็บ)

const MAX_ITEMS = 60;
const itemsSchema = z.array(planDraftItemSchema).min(1).max(MAX_ITEMS);

export async function applyAiPlanAction(
  indicatorId: string,
  rawItems: unknown,
): Promise<{ error: string | null; message?: string }> {
  const user = await requireUser();
  const parsed = itemsSchema.safeParse(rawItems);
  if (!parsed.success) return { error: "รายการที่เลือกไม่ถูกต้อง กรุณาให้ AI ร่างใหม่" };

  const indicator = await db.indicator.findUnique({
    where: { id: indicatorId },
    select: {
      id: true,
      departmentId: true,
      fiscalYearId: true,
      unit: true,
      conditions: true,
      criteria: { select: { level: true, targetValue: true, description: true }, orderBy: { level: "asc" } },
      plans: { select: { section: true, criteriaLevel: true, sortOrder: true } },
    },
  });
  if (!indicator) return { error: "ไม่พบตัวชี้วัดนี้" };

  const guard = await aiPlanGuard(user, indicator);
  if ("error" in guard) return { error: guard.error };

  const levels = planLevelGroups(indicator.criteria, indicator.unit, indicator.conditions).map((g) => g.level);
  const items = normalizePlanItems(parsed.data, levels, guard.lockedMonths);
  if (items.length === 0) return { error: "ไม่มีรายการที่เพิ่มได้" };

  // ต่อท้ายลำดับเดิมของแต่ละตาราง/ระดับ
  const lastOrder = new Map<string, number>();
  const key = (section: PlanSection, level: number | null) => `${section}:${level ?? ""}`;
  for (const p of indicator.plans) {
    const k = key(p.section, p.criteriaLevel);
    lastOrder.set(k, Math.max(lastOrder.get(k) ?? 0, p.sortOrder));
  }

  await db.$transaction([
    db.planHeader.upsert({ where: { indicatorId }, create: { indicatorId }, update: {} }),
    ...items.map((item) => {
      const k = key(item.section, item.level);
      const sortOrder = (lastOrder.get(k) ?? 0) + 1;
      lastOrder.set(k, sortOrder);
      return db.actionPlan.create({
        data: {
          indicatorId,
          section: item.section,
          criteriaLevel: item.level,
          sortOrder,
          title: item.title,
          targetValue: item.targetValue,
          unit: item.unit || null,
          planMonths: item.months,
          actualMonths: Array(MONTH_COUNT).fill(null),
        },
      });
    }),
  ]);

  await writeAudit({
    userId: user.id,
    action: "AI_PLAN_APPLY",
    entity: "Indicator",
    entityId: indicatorId,
    detail: { added: items.length },
  });
  revalidatePath(`/plans/${indicatorId}`);
  return {
    error: null,
    message: `เพิ่ม ${items.length} รายการลงแผนแล้ว (ยังเป็นร่าง) · ตรวจและแก้ในตาราง แล้วกดบันทึกร่างแผน`,
  };
}
