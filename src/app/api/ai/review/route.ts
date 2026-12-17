import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/lib/session";
import { canReturnSubmission } from "@/lib/permissions";
import { writeAudit } from "@/lib/audit";
import { aiErrorMessage, isAiEnabled, loadIndicatorForAi, reviewSubmission } from "@/lib/ai";

// AI ช่วยผู้ตรวจ (ส่วนกลาง) ตรวจแผน/ผล และร่างข้อสังเกต กปม. - คืนผลตรวจ ไม่ตีกลับเอง

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const bodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("plan"), indicatorId: z.string().min(1).max(64) }),
  z.object({
    kind: z.literal("report"),
    indicatorId: z.string().min(1).max(64),
    quarter: z.number().int().min(1).max(4),
  }),
]);

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบใหม่" }, { status: 401 });
  if (!canReturnSubmission(user)) {
    return NextResponse.json({ error: "เฉพาะส่วนกลางเท่านั้นที่ใช้ AI ช่วยตรวจได้" }, { status: 403 });
  }
  if (!isAiEnabled()) return NextResponse.json({ error: "ระบบยังไม่ได้เปิดใช้ AI" }, { status: 503 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  const body = parsed.data;

  const indicator = await loadIndicatorForAi(body.indicatorId);
  if (!indicator) return NextResponse.json({ error: "ไม่พบตัวชี้วัดนี้" }, { status: 404 });

  try {
    const quarter = body.kind === "report" ? body.quarter : undefined;
    const result = await reviewSubmission(indicator, body.kind, quarter);
    await writeAudit({
      userId: user.id,
      action: "AI_REVIEW",
      entity: "Indicator",
      entityId: indicator.id,
      detail: { kind: body.kind, quarter: quarter ?? null, issues: result.issues.length },
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: aiErrorMessage(error) }, { status: 502 });
  }
}
