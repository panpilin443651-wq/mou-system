import type { Role } from "@prisma/client";
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { isLinePushEnabled } from "@/lib/line";

// ============================================================================
// Pop up ชวนเชื่อมต่อ LINE ทุกครั้งที่เข้าสู่ระบบ จนกว่าจะเชื่อมต่อ (ทุกสิทธิ์)
// ============================================================================
// แสดงเมื่อ: ระบบตั้งค่า LINE แล้ว + ผู้ใช้ยังไม่เชื่อมต่อ LINE + ยังไม่ได้ปิด pop up ตั้งแต่เข้าสู่ระบบรอบนี้
// ปิดแล้ว (ไว้ทีหลัง / Esc / เสร็จสิ้น) ไม่แสดงอีกจนกว่าจะเข้าสู่ระบบครั้งถัดไป (23 ธ.ค. 2569: เดิมแสดงครั้งเดียว)
// ระบบยังไม่ได้ตั้งค่า LINE: ส่วนกลางเห็น pop up บอกวิธีตั้งค่าแทน (ทุกครั้งที่เข้าสู่ระบบจนกว่าจะตั้งค่า) สิทธิ์อื่นไม่เห็น
// การปิดเก็บเป็นประวัติใน AuditLog action = LINE_PROMPT_DISMISS เทียบกับ User.lastLoginAt
// (เข้าสู่ระบบทุกครั้งอัปเดต lastLoginAt - การปิดก่อนหน้านั้นจึงไม่นับ) ไม่ต้องเพิ่มคอลัมน์ในตาราง User
// เชื่อมต่อสำเร็จใน pop up แล้ว ยังแสดงต่อ (สถานะสำเร็จ + ส่งข้อความทดสอบ) จนผู้ใช้กดเสร็จสิ้น
// ============================================================================

export const LINE_PROMPT_DISMISS = "LINE_PROMPT_DISMISS";
/**
 * cookie ที่เบราว์เซอร์ตั้งทันทีตอนปิด pop up (ค่า = loginKey ของการเข้าสู่ระบบรอบนั้น)
 * กันกรณีปิดแล้วรีเฟรช/เปลี่ยนหน้าทันทีจนคำสั่งบันทึก AuditLog ถูกยกเลิกกลางทาง แล้ว pop up เด้งซ้ำ
 * เข้าสู่ระบบใหม่ loginKey เปลี่ยน cookie เดิมจึงไม่มีผล
 */
export const LINE_PROMPT_COOKIE = "mou_line_prompt_closed";

/** เชื่อมต่อภายในช่วงนี้ = เพิ่งเชื่อมต่อจาก pop up ให้แสดงสถานะสำเร็จต่อ */
const JUST_LINKED_MS = 30 * 60 * 1000;

export type LinePromptData = {
  /** ระบบยังไม่ได้ตั้งค่า LINE - แสดงเฉพาะส่วนกลาง เป็นคำแนะนำวิธีตั้งค่า (ผู้ใช้อื่นไม่แสดงอะไร) */
  setupNeeded: boolean;
  /** รหัสของการเข้าสู่ระบบรอบนี้ (เวลา lastLoginAt) - ใช้เป็นค่า cookie ตอนปิด */
  loginKey: string;
  linked: boolean;
  linkedAt: Date | null;
  code: string | null;
  codeExpiresAt: Date | null;
};

/** ข้อมูลสำหรับ pop up - null = ไม่ต้องแสดง */
export async function linePromptData(userId: string, role: Role): Promise<LinePromptData | null> {
  // ยังไม่ได้ตั้งค่า LINE: ผู้ใช้ทั่วไปเชื่อมต่อไม่ได้ จึงไม่แสดง แต่ส่วนกลางต้องรู้ว่าทำไม pop up ไม่ขึ้น และต้องตั้งค่าอะไร
  const setupNeeded = !isLinePushEnabled();
  if (setupNeeded && role !== "ADMIN") return null;
  const me = await db.user.findUnique({
    where: { id: userId },
    select: { lineUserId: true, lineLinkedAt: true, lineLinkCode: true, lineLinkCodeExpiresAt: true, lastLoginAt: true },
  });
  if (!me) return null;
  const loginKey = String(me.lastLoginAt?.getTime() ?? 0);
  if ((await cookies()).get(LINE_PROMPT_COOKIE)?.value === loginKey) return null;
  const linked = Boolean(me.lineUserId);
  if (!setupNeeded && linked && !(me.lineLinkedAt && Date.now() - me.lineLinkedAt.getTime() < JUST_LINKED_MS)) return null;

  const dismissed = await db.auditLog.findFirst({
    where: {
      userId,
      action: LINE_PROMPT_DISMISS,
      ...(me.lastLoginAt ? { createdAt: { gte: me.lastLoginAt } } : {}),
    },
    select: { id: true },
  });
  if (dismissed) return null;

  const codeValid = Boolean(me.lineLinkCode && me.lineLinkCodeExpiresAt && me.lineLinkCodeExpiresAt > new Date());
  return {
    setupNeeded,
    loginKey,
    linked,
    linkedAt: me.lineLinkedAt,
    code: codeValid ? me.lineLinkCode : null,
    codeExpiresAt: codeValid ? me.lineLinkCodeExpiresAt : null,
  };
}

/** ตัวอย่างแจ้งเตือนที่สิทธิ์นี้จะได้รับ (เหมือนกระดิ่งในระบบ) */
export function lineNotificationExamples(role: Role): string[] {
  switch (role) {
    case "DEPT_USER":
    case "DEPT_HEAD":
      return [
        "ส่วนกลางตีกลับแผนหรือผลการดำเนินงาน พร้อมวันที่ต้องแก้ไขให้เสร็จ",
        "เปิดรอบรายงานผลรายไตรมาส และเตือนก่อนครบกำหนดส่ง",
      ];
    case "ADMIN":
      return [
        "ส่วนงานส่งแผนหรือผลการดำเนินงาน (รวมถึงส่งใหม่หลังถูกตีกลับ)",
        "สรุปรายชื่อส่วนงานที่ยังไม่ส่งผลหลังครบกำหนด",
      ];
    default:
      return ["แจ้งเตือนทุกเรื่องที่เข้ากระดิ่งของคุณในระบบ"];
  }
}
