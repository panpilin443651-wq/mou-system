import { db } from "@/lib/db";
import type { CurrentUser } from "@/lib/session";
import { canManagePlan } from "@/lib/permissions";
import { getQuarterStatuses, monthLocks } from "@/lib/submission-window";

// เงื่อนไขที่ใช้ AI ร่างแผน / เพิ่มแผนที่ AI ร่างได้ - ใช้ร่วมกันทั้ง route ร่างแผนและ action เพิ่มลงแผน
// ตรงกับที่ savePlanAction อนุญาตให้เพิ่มบรรทัด:
//   ต้องแก้แผนของส่วนงานนี้ได้ · ส่งแผนแล้วผู้รับผิดชอบส่วนงานเพิ่มบรรทัดไม่ได้ (ส่วนกลางได้)
//   ถูกตีกลับรายขั้นตอนอยู่ = แก้ได้เฉพาะขั้นตอนที่ตีกลับ เพิ่มบรรทัดใหม่ไม่ได้

export async function aiPlanGuard(
  user: CurrentUser,
  indicator: { id: string; departmentId: string; fiscalYearId: number },
): Promise<{ error: string } | { lockedMonths: boolean[] }> {
  if (!canManagePlan(user, indicator.departmentId)) {
    return { error: "คุณไม่มีสิทธิ์แก้ไขแผนของส่วนงานนี้" };
  }
  const isAdmin = user.role === "ADMIN";
  const header = await db.planHeader.findUnique({
    where: { indicatorId: indicator.id },
    select: { confirmedAt: true, returnedAt: true },
  });
  if (!isAdmin && header?.confirmedAt) {
    return { error: "ส่งแผนแล้ว เพิ่มรายการในแผนไม่ได้ ติดต่อส่วนกลางหากต้องแก้แผน" };
  }
  if (!isAdmin && header?.returnedAt) {
    return { error: "แผนถูกตีกลับ แก้ได้เฉพาะขั้นตอนที่ กปม. ตีกลับเท่านั้น จึงใช้ AI ร่างแผนเพิ่มไม่ได้" };
  }
  const statuses = await getQuarterStatuses({
    fiscalYearId: indicator.fiscalYearId,
    departmentId: indicator.departmentId,
    actor: user,
  });
  return { lockedMonths: monthLocks(statuses).plan };
}
