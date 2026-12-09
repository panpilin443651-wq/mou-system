"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { canManageSystem } from "@/lib/permissions";
import { writeAudit, diffFields } from "@/lib/audit";
import { runQuarterlyReminders, REMINDER_KIND_LABEL } from "@/lib/reminders";

// ============================================================================
// ตั้งค่าแจ้งเตือนอัตโนมัติรายไตรมาส และสั่งตรวจ/ส่งทันที - เฉพาะส่วนกลาง
// ============================================================================

export type ReminderFormState = { error: string | null; message?: string | null };

/** แปลง "7, 3,1" -> [7, 3, 1] (1-90 วัน ไม่ซ้ำ ไม่เกิน 5 ค่า) - null = รูปแบบไม่ถูกต้อง */
function parseDays(raw: string): number[] | null {
  const parts = raw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.some((p) => !/^\d{1,2}$/.test(p))) return null;
  const days = [...new Set(parts.map(Number))].filter((n) => n >= 1 && n <= 90).sort((a, b) => b - a);
  if (days.length !== new Set(parts.map(Number)).size || days.length > 5) return null;
  return days;
}

export async function updateReminderSettingsAction(
  windowId: string,
  _prev: ReminderFormState,
  formData: FormData,
): Promise<ReminderFormState> {
  const actor = await requireUser();
  if (!canManageSystem(actor)) return { error: "คุณไม่มีสิทธิ์ตั้งค่าแจ้งเตือน" };

  const existing = await db.submissionWindow.findUnique({ where: { id: windowId } });
  if (!existing) return { error: "ไม่พบไตรมาสที่จะตั้งค่า" };

  const remindBefore = formData.get("remindBefore") === "on";
  const days = remindBefore ? parseDays(String(formData.get("remindBeforeDays") ?? "")) : [];
  if (days === null || (remindBefore && days.length === 0)) {
    return { error: "จำนวนวันเตือนล่วงหน้าต้องเป็นตัวเลข 1-90 คั่นด้วยจุลภาค ไม่เกิน 5 ค่า เช่น 7, 1" };
  }

  const data = {
    remindOpen: formData.get("remindOpen") === "on",
    remindBeforeDays: days,
    remindOverdue: formData.get("remindOverdue") === "on",
    remindPlan: existing.quarter === 1 ? formData.get("remindPlan") === "on" : existing.remindPlan,
  };
  await db.submissionWindow.update({ where: { id: windowId }, data });

  await writeAudit({
    userId: actor.id,
    action: "REMINDER_SETTINGS_UPDATE",
    entity: "SubmissionWindow",
    entityId: windowId,
    detail: diffFields(
      { remindOpen: existing.remindOpen, remindBeforeDays: existing.remindBeforeDays.join(","), remindOverdue: existing.remindOverdue, remindPlan: existing.remindPlan },
      { ...data, remindBeforeDays: data.remindBeforeDays.join(",") },
    ),
  });
  revalidatePath("/admin/windows");
  return { error: null, message: `บันทึกการแจ้งเตือนไตรมาส ${existing.quarter} แล้ว` };
}

/** ตรวจตามกำหนดและส่งแจ้งเตือนที่ถึงเวลาทันที (ทำงานเหมือนรอบอัตโนมัติ 08:30 น. ไม่ส่งซ้ำ) */
export async function runRemindersNowAction(): Promise<ReminderFormState> {
  const actor = await requireUser();
  if (!canManageSystem(actor)) return { error: "คุณไม่มีสิทธิ์สั่งส่งแจ้งเตือน" };

  const result = await runQuarterlyReminders();
  await writeAudit({ userId: actor.id, action: "REMINDER_RUN", entity: "SubmissionWindow", detail: { sent: result.sent.length } });
  revalidatePath("/admin/windows");

  if (result.year === null) return { error: "ยังไม่มีปีบัญชีที่ใช้งานอยู่" };
  if (result.sent.length === 0) return { error: null, message: "ตรวจแล้ว ยังไม่มีแจ้งเตือนที่ถึงกำหนดส่ง (หรือส่งไปแล้ว)" };
  const people = result.sent.reduce((s, x) => s + x.recipients, 0);
  const kinds = [...new Set(result.sent.map((x) => `ไตรมาส ${x.quarter} ${REMINDER_KIND_LABEL(x.kind)}`))].join(" · ");
  return { error: null, message: `ส่งแจ้งเตือน ${result.sent.length} รายการ ถึง ${people} คน (${kinds})` };
}
