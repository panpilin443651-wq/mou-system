import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/session";
import { writeAudit } from "@/lib/audit";
import { aiErrorMessage, draftPlan, isAiEnabled, loadIndicatorForAi } from "@/lib/ai";
import { aiPlanGuard } from "@/lib/ai-plan-guard";

// AI ช่วยผู้รายงานร่างแผนการดำเนินงานให้สอดคล้องกับค่าเกณฑ์ - คืนรายการร่าง ไม่บันทึกอะไร
// ผู้ใช้เลือกรายการแล้วกดเพิ่มลงแผนเอง (actions/ai-plan.ts)

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.object({ indicatorId: z.string().min(1).max(64) });

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบใหม่" }, { status: 401 });
  if (!isAiEnabled()) return NextResponse.json({ error: "ระบบยังไม่ได้เปิดใช้ AI" }, { status: 503 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });

  const indicator = await loadIndicatorForAi(parsed.data.indicatorId);
  if (!indicator) return NextResponse.json({ error: "ไม่พบตัวชี้วัดนี้" }, { status: 404 });

  const guard = await aiPlanGuard(user, indicator);
  if ("error" in guard) return NextResponse.json({ error: guard.error }, { status: 403 });
  if (indicator.criteria.length === 0) {
    return NextResponse.json({ error: "ตัวชี้วัดนี้ยังไม่มีค่าเกณฑ์ จึงยังร่างแผนไม่ได้" }, { status: 400 });
  }

  try {
    const draft = await draftPlan(indicator, guard.lockedMonths);
    await writeAudit({
      userId: user.id,
      action: "AI_DRAFT_PLAN",
      entity: "Indicator",
      entityId: indicator.id,
      detail: { items: draft.items.length },
    });
    return NextResponse.json(draft);
  } catch (error) {
    return NextResponse.json({ error: aiErrorMessage(error) }, { status: 502 });
  }
}
