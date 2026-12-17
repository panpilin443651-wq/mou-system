import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/session";
import { canSubmitReport } from "@/lib/permissions";
import { writeAudit } from "@/lib/audit";
import {
  aiErrorMessage,
  currentValuesSchema,
  draftReport,
  isAiEnabled,
  loadIndicatorForAi,
} from "@/lib/ai";

// AI ช่วยผู้รายงานร่างรายงานผล - คืนข้อความร่าง ไม่บันทึกอะไรลงฐานข้อมูล
// ใช้ route แยก (ไม่ใช่ Server Action) เพื่อตั้งเวลาให้นานพอสำหรับ AI

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({
  indicatorId: z.string().min(1).max(64),
  quarter: z.number().int().min(1).max(4),
  current: currentValuesSchema,
});

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบใหม่" }, { status: 401 });
  if (!isAiEnabled()) return NextResponse.json({ error: "ระบบยังไม่ได้เปิดใช้ AI" }, { status: 503 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  const { indicatorId, quarter, current } = parsed.data;

  const indicator = await loadIndicatorForAi(indicatorId);
  if (!indicator) return NextResponse.json({ error: "ไม่พบตัวชี้วัดนี้" }, { status: 404 });
  if (!canSubmitReport(user, indicator.departmentId)) {
    return NextResponse.json({ error: "คุณไม่มีสิทธิ์รายงานผลของส่วนงานนี้" }, { status: 403 });
  }

  try {
    const draft = await draftReport(indicator, quarter, current);
    await writeAudit({
      userId: user.id,
      action: "AI_DRAFT_REPORT",
      entity: "Indicator",
      entityId: indicator.id,
      detail: { quarter },
    });
    return NextResponse.json(draft);
  } catch (error) {
    return NextResponse.json({ error: aiErrorMessage(error) }, { status: 502 });
  }
}
