import { NextResponse } from "next/server";
import { runQuarterlyReminders } from "@/lib/reminders";

// ============================================================================
// รอบส่งแจ้งเตือนอัตโนมัติรายไตรมาส - Vercel Cron เรียกทุกวัน 01:30 UTC (08:30 น. เวลาไทย) ตาม vercel.json
// ============================================================================
// ต้องตั้ง CRON_SECRET ใน Vercel > Environment Variables
// Vercel แนบ "Authorization: Bearer <CRON_SECRET>" มาให้เองทุกครั้ง คนอื่นเรียกตรงไม่ได้
// ไม่ได้ตั้ง CRON_SECRET = ปิดการทำงาน (ไม่เปิดให้ใครก็ได้สั่งส่งแจ้งเตือน)
// ============================================================================

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const result = await runQuarterlyReminders();
  return NextResponse.json({
    year: result.year,
    sent: result.sent.length,
    recipients: result.sent.reduce((s, x) => s + x.recipients, 0),
    items: result.sent,
  });
}
