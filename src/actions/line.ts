"use server";

import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { writeAudit } from "@/lib/audit";
import { canManageSystem } from "@/lib/permissions";
import { isLinePushEnabled, linePush, notificationFlex } from "@/lib/line";
import { LINE_PROMPT_DISMISS } from "@/lib/line-prompt";

// ============================================================================
// ผูก/ยกเลิกการผูกบัญชี LINE ของผู้ใช้ที่เข้าสู่ระบบอยู่ (หน้า "บัญชีของฉัน")
// ผู้ใช้จัดการได้เฉพาะบัญชีของตัวเอง
// ============================================================================

const CODE_TTL_MS = 10 * 60 * 1000;

export type LineActionState = { error: string | null; message?: string | null };

/** สร้างรหัสเชื่อมต่อ 6 หลัก (ใช้ได้ครั้งเดียว หมดอายุใน 10 นาที) ให้ผู้ใช้พิมพ์ในแชท LINE OA */
export async function createLineLinkCodeAction(): Promise<LineActionState> {
  const user = await requireUser();
  const expiresAt = new Date(Date.now() + CODE_TTL_MS);

  // สุ่มจนได้รหัสที่ไม่ซ้ำกับรหัสของคนอื่นที่ยังรออยู่ (โอกาสซ้ำต่ำมาก)
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    try {
      await db.user.update({ where: { id: user.id }, data: { lineLinkCode: code, lineLinkCodeExpiresAt: expiresAt } });
      revalidatePath("/account");
      return { error: null };
    } catch {
      // รหัสซ้ำ (unique) - สุ่มใหม่
    }
  }
  return { error: "สร้างรหัสไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
}

/** สถานะการเชื่อมต่อ LINE ของตัวเอง - pop up ชวนเชื่อมต่อใช้ตรวจเป็นระยะหลังผู้ใช้ส่งรหัสในแชท */
export async function lineLinkStatusAction(): Promise<{ linked: boolean }> {
  const user = await requireUser();
  const me = await db.user.findUnique({ where: { id: user.id }, select: { lineUserId: true } });
  return { linked: Boolean(me?.lineUserId) };
}

/**
 * ปิด pop up ชวนเชื่อมต่อ LINE (กด "ไว้ทีหลัง" / ปิด / เชื่อมต่อเสร็จแล้วกดเสร็จสิ้น) - ไม่แสดงอีกจนกว่าจะเข้าสู่ระบบครั้งถัดไป
 * เก็บเป็นประวัติใน AuditLog (ไม่ต้องเพิ่มคอลัมน์) - ดู lib/line-prompt.ts
 */
export async function dismissLinePromptAction(): Promise<void> {
  const user = await requireUser();
  await writeAudit({ userId: user.id, action: LINE_PROMPT_DISMISS, entity: "User", entityId: user.id });
}

/** ยกเลิกการผูก LINE - หยุดส่งแจ้งเตือนเข้า LINE */
export async function unlinkLineAction(): Promise<LineActionState> {
  const user = await requireUser();
  await db.user.update({
    where: { id: user.id },
    data: { lineUserId: null, lineLinkedAt: null, lineLinkCode: null, lineLinkCodeExpiresAt: null },
  });
  await writeAudit({ userId: user.id, action: "LINE_UNLINK", entity: "User", entityId: user.id, detail: { by: "user" } });
  revalidatePath("/account");
  return { error: null, message: "ยกเลิกการเชื่อมต่อ LINE แล้ว" };
}

/**
 * ส่วนกลางส่งแจ้งเตือนทดสอบถึงผู้ใช้คนหนึ่ง - เข้ากระดิ่งเสมอ และเข้า LINE ถ้าผู้ใช้ผูกไว้
 * ใช้ตรวจว่าผู้ใช้คนนั้นได้รับแจ้งเตือนจริง (เส้นทางเดียวกับแจ้งเตือนจริง: กระดิ่ง + Flex Message)
 * คืนผลแยกช่องทาง ให้ส่วนกลางรู้ว่า LINE ถึงหรือไม่ และถ้าไม่ถึงเพราะอะไร
 */
export async function sendTestNotificationToUserAction(userId: string): Promise<LineActionState> {
  const actor = await requireUser();
  if (!canManageSystem(actor)) return { error: "เฉพาะส่วนกลางเท่านั้นที่ส่งแจ้งเตือนทดสอบได้" };

  const target = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, isActive: true, lineUserId: true },
  });
  if (!target) return { error: "ไม่พบบัญชีผู้ใช้นี้" };
  if (!target.isActive) return { error: "บัญชีนี้ปิดใช้งานอยู่ ส่งแจ้งเตือนไม่ได้" };

  const message = {
    title: "ทดสอบการแจ้งเตือนจากส่วนกลาง",
    body: `ข้อความทดสอบจาก${actor.name} (ส่วนกลาง) ถึงคุณ${target.name} หากได้รับข้อความนี้ แสดงว่าระบบแจ้งเตือนของคุณทำงานปกติ ไม่ต้องดำเนินการใดๆ`,
    link: "/notifications",
  };
  await db.notification.create({ data: { userId: target.id, ...message } });

  let lineResult: string;
  if (!isLinePushEnabled()) lineResult = "ไม่ได้ส่ง LINE (ระบบยังไม่ได้ตั้งค่า LINE)";
  else if (!target.lineUserId) lineResult = "ไม่ได้ส่ง LINE (ผู้ใช้ยังไม่ได้เชื่อมต่อ LINE)";
  else lineResult = (await linePush(target.lineUserId, [notificationFlex(message)])) ? "ส่งเข้า LINE แล้ว" : "ส่งเข้า LINE ไม่สำเร็จ (ผู้ใช้อาจบล็อก LINE OA)";

  await writeAudit({ userId: actor.id, action: "NOTIFICATION_TEST", entity: "User", entityId: target.id, detail: { line: lineResult } });
  return { error: null, message: `ส่งเข้ากระดิ่งแล้ว · ${lineResult}` };
}

/** ส่งข้อความทดสอบเข้า LINE ของตัวเอง */
export async function sendLineTestAction(): Promise<LineActionState> {
  const user = await requireUser();
  if (!isLinePushEnabled()) return { error: "ระบบยังไม่ได้ตั้งค่า LINE กรุณาติดต่อส่วนกลาง" };
  const me = await db.user.findUnique({ where: { id: user.id }, select: { lineUserId: true } });
  if (!me?.lineUserId) return { error: "ยังไม่ได้เชื่อมต่อ LINE" };
  const ok = await linePush(me.lineUserId, [
    notificationFlex({
      title: "ทดสอบการแจ้งเตือน",
      body: `สวัสดีคุณ${user.name} ข้อความนี้ยืนยันว่าระบบส่งแจ้งเตือนเข้า LINE ของคุณได้`,
      link: "/notifications",
    }),
  ]);
  return ok ? { error: null, message: "ส่งข้อความทดสอบแล้ว ตรวจดูในแชท LINE" } : { error: "ส่งข้อความไม่สำเร็จ กรุณาลองใหม่อีกครั้ง" };
}
