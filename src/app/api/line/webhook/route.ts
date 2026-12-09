import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { writeAudit } from "@/lib/audit";
import { howToLinkText, lineReply, linkedFlex, verifyLineSignature } from "@/lib/line";

// ============================================================================
// Webhook ของ LINE Official Account - LINE ส่งเหตุการณ์ในแชทมาที่นี่
// ============================================================================
// - เพิ่มเพื่อน (follow)        ตอบวิธีเชื่อมต่อบัญชี
// - พิมพ์รหัส 6 หลัก (message)   ผูก LINE userId เข้ากับบัญชีที่สร้างรหัสนั้น (รหัสใช้ได้ครั้งเดียว หมดอายุ 10 นาที)
// - บล็อก (unfollow)            ยกเลิกการผูก ไม่ส่งแจ้งเตือนอีก
//
// ตรวจลายเซ็น x-line-signature ทุกครั้ง ไม่งั้นใครก็ยิงมาผูกบัญชีคนอื่นได้
// ตอบ 200 เสมอเมื่อลายเซ็นถูก (LINE ส่งซ้ำถ้าไม่ได้ 200)
// ============================================================================

export const dynamic = "force-dynamic";

type LineEvent = {
  type: string;
  replyToken?: string;
  source?: { type?: string; userId?: string };
  message?: { type?: string; text?: string };
};

const LINK_CODE = /^\d{6}$/;

export async function POST(request: Request) {
  const raw = await request.text();
  if (!verifyLineSignature(raw, request.headers.get("x-line-signature"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  let events: LineEvent[] = [];
  try {
    events = (JSON.parse(raw) as { events?: LineEvent[] }).events ?? [];
  } catch {
    return NextResponse.json({ ok: true });
  }

  for (const event of events) {
    try {
      await handleEvent(event);
    } catch (error) {
      console.error("จัดการเหตุการณ์จาก LINE ไม่สำเร็จ:", error);
    }
  }
  return NextResponse.json({ ok: true });
}

async function handleEvent(event: LineEvent) {
  // รับเฉพาะแชทส่วนตัว ไม่รับในกลุ่ม (ในกลุ่มไม่รู้ว่าใครเป็นคนพิมพ์รหัส)
  const lineUserId = event.source?.type === "user" ? event.source.userId : undefined;
  if (!lineUserId) return;

  if (event.type === "unfollow") {
    const linked = await db.user.findUnique({ where: { lineUserId }, select: { id: true } });
    if (linked) {
      await db.user.update({ where: { id: linked.id }, data: { lineUserId: null, lineLinkedAt: null } });
      await writeAudit({ userId: linked.id, action: "LINE_UNLINK", entity: "User", entityId: linked.id, detail: { by: "unfollow" } });
    }
    return;
  }

  if (!event.replyToken) return;

  if (event.type === "follow") {
    await lineReply(event.replyToken, [howToLinkText("ขอบคุณที่เพิ่มเพื่อน")]);
    return;
  }

  if (event.type !== "message" || event.message?.type !== "text") return;
  const text = (event.message.text ?? "").trim();

  if (!LINK_CODE.test(text)) {
    await lineReply(event.replyToken, [howToLinkText()]);
    return;
  }

  const user = await db.user.findUnique({
    where: { lineLinkCode: text },
    select: { id: true, name: true, isActive: true, lineLinkCodeExpiresAt: true, department: { select: { code: true, name: true } } },
  });
  if (!user || !user.isActive || !user.lineLinkCodeExpiresAt || user.lineLinkCodeExpiresAt < new Date()) {
    await lineReply(event.replyToken, [howToLinkText("รหัสไม่ถูกต้องหรือหมดอายุแล้ว กรุณาสร้างรหัสใหม่ในระบบ")]);
    return;
  }

  // LINE หนึ่งบัญชีผูกได้กับผู้ใช้ระบบคนเดียว - ถ้าเคยผูกกับบัญชีอื่น ย้ายมาบัญชีนี้
  await db.$transaction([
    db.user.updateMany({ where: { lineUserId, id: { not: user.id } }, data: { lineUserId: null, lineLinkedAt: null } }),
    db.user.update({
      where: { id: user.id },
      data: { lineUserId, lineLinkedAt: new Date(), lineLinkCode: null, lineLinkCodeExpiresAt: null },
    }),
  ]);
  await writeAudit({ userId: user.id, action: "LINE_LINK", entity: "User", entityId: user.id });

  const dept = user.department ? `${user.department.code} ${user.department.name}` : null;
  await lineReply(event.replyToken, [linkedFlex(user.name, dept)]);
}
