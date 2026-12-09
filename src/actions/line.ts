"use server";

import crypto from "crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { writeAudit } from "@/lib/audit";
import { isLinePushEnabled, linePush, notificationFlex } from "@/lib/line";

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
