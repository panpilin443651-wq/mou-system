import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { windowRange } from "@/lib/submission-window";
import { getTrackingOverview, trackingYear, type DepartmentTracking } from "@/lib/tracking";
import { formatThaiDateTime } from "@/lib/datetime";
import { notifyAdmins, notifyDepartmentUsers } from "@/lib/notifications";
import type { Actor } from "@/lib/permissions";

// ============================================================================
// แจ้งเตือนอัตโนมัติรายไตรมาส (กระดิ่ง + LINE)
// ============================================================================
// Vercel Cron เรียก /api/cron/reminders วันละครั้ง 08:30 น. (เวลาไทย) - ส่วนกลางกด "ตรวจและส่งตอนนี้" ได้ด้วย
// ตั้งค่าแยกแต่ละไตรมาสที่ ตั้งค่าระบบ > ช่วงเวลาเปิด-ปิด (SubmissionWindow.remind*)
//
//   OPEN          วันเปิดรอบรายงาน (ส่งได้ภายใน 3 วันแรก)   -> ทุกส่วนงานที่มีตัวชี้วัด
//   BEFORE_<n>    เหลือ ≤ n วันก่อนปิดรับผล                -> ส่วนงานที่ยังส่งผลไม่ครบ
//   OVERDUE       เลยวันปิดรับผล 1-3 วัน                   -> ส่วนงานที่ยังส่งผลไม่ครบ
//   OVERDUE_SUMMARY  เลยวันปิดรับผลของไตรมาส 1-3 วัน       -> ส่วนกลาง (รายชื่อส่วนงานที่ยังค้าง)
//   PLAN_OPEN / PLAN_BEFORE_<n>  (ไตรมาส 1) เหมือน OPEN/BEFORE แต่เตือนส่วนงานที่ยังไม่ส่งแผน
//
// วันปิดรับผลของแต่ละส่วนงานนับการขยายเวลาเฉพาะส่วนงานด้วย
// แต่ละแบบส่งครั้งเดียวต่อไตรมาสต่อผู้รับ: เขียน ReminderLog ก่อนส่ง (unique) รันซ้ำ/รันพร้อมกันก็ไม่ส่งซ้ำ
// ถ้าเหลือเวลาน้อยกว่าหลายเกณฑ์พร้อมกัน (เช่น เปิดใช้ตอนเหลือ 1 วัน) ส่งเฉพาะเกณฑ์ที่ใกล้ที่สุด
// ============================================================================

const DAY = 24 * 60 * 60 * 1000;
const CATCH_UP_DAYS = 3;
const SYSTEM_ACTOR: Actor = { role: "ADMIN", departmentId: null };

export type ReminderSent = { quarter: number; kind: string; target: string; recipients: number };
export type ReminderRunResult = { year: number | null; sent: ReminderSent[] };

/** จำนวนวันตามปฏิทินไทยจาก a ถึง b (b หลัง a = บวก) */
function bkkDayDiff(a: Date, b: Date): number {
  const day = (d: Date) => Math.floor((d.getTime() + 7 * 60 * 60 * 1000) / DAY);
  return day(b) - day(a);
}

/**
 * เขียนประวัติก่อนส่ง - คืน id ถ้าได้สิทธิ์ส่ง, null ถ้าเคยส่งแล้ว
 * ใช้ skipDuplicates (ON CONFLICT DO NOTHING) แทนการจับ error เพื่อไม่ให้ log เต็มไปด้วย unique error ทุกวัน
 */
async function claim(windowId: string, kind: string, target: string): Promise<string | null> {
  const { count } = await db.reminderLog.createMany({ data: [{ windowId, kind, target }], skipDuplicates: true });
  if (count === 0) return null;
  const log = await db.reminderLog.findUnique({ where: { windowId_kind_target: { windowId, kind, target } }, select: { id: true } });
  return log?.id ?? null;
}

async function finish(logId: string, recipients: number, detail?: Prisma.InputJsonValue) {
  await db.reminderLog.update({ where: { id: logId }, data: { recipients, ...(detail ? { detail } : {}) } });
}

const pending = (d: DepartmentTracking) => d.indicatorCount > 0 && d.submittedCount < d.indicatorCount;

export async function runQuarterlyReminders(now = new Date()): Promise<ReminderRunResult> {
  const fy = await db.fiscalYear.findFirst({ where: { isActive: true } });
  if (!fy) return { year: null, sent: [] };
  const ty = await trackingYear(fy.id);
  const windows = await db.submissionWindow.findMany({ where: { fiscalYearId: fy.id }, orderBy: { quarter: "asc" } });
  const sent: ReminderSent[] = [];

  for (const w of windows) {
    if (w.isForceClosed) continue;
    const q = w.quarter;
    const { start, end } = windowRange(fy.year, q, w);
    const sinceOpen = bkkDayDiff(start, now);
    // นอกช่วงที่อาจต้องเตือน (ยังไม่เปิด หรือปิดไปนานแล้ว รวมเผื่อขยายเวลา) - ข้าม ไม่ต้องคำนวณสถานะ
    if (now < start) continue;
    const maxException = await db.windowException.aggregate({ where: { windowId: w.id }, _max: { closeAt: true } });
    const lastClose = maxException._max.closeAt && maxException._max.closeAt > end ? maxException._max.closeAt : end;
    if (bkkDayDiff(lastClose, now) > CATCH_UP_DAYS) continue;

    const overview = await getTrackingOverview(SYSTEM_ACTOR, ty, q, { now });
    const departments = overview.departments.filter((d) => d.indicatorCount > 0);
    const days = [...new Set(w.remindBeforeDays.filter((n) => n > 0))].sort((a, b) => a - b);

    // ส่วนงานที่ยังไม่ส่งแผน (ไตรมาส 1)
    let unplanned = new Map<string, number>();
    if (q === 1 && w.remindPlan) {
      const rows = await db.indicator.findMany({
        where: { fiscalYearId: fy.id, status: "ACTIVE", OR: [{ planHeader: null }, { planHeader: { confirmedAt: null } }] },
        select: { departmentId: true },
      });
      unplanned = rows.reduce((m, r) => m.set(r.departmentId, (m.get(r.departmentId) ?? 0) + 1), new Map<string, number>());
    }

    const send = async (kind: string, d: DepartmentTracking, message: { title: string; body: string; link: string; dueAt?: Date | null }) => {
      const logId = await claim(w.id, kind, `dept:${d.id}`);
      if (!logId) return;
      const n = await notifyDepartmentUsers(d.id, message);
      await finish(logId, n, { department: d.code });
      sent.push({ quarter: q, kind, target: d.code, recipients: n });
    };

    for (const d of departments) {
      const close = formatThaiDateTime(d.closeAt);
      const open = now <= d.closeAt;
      const left = d.daysLeft;

      // 1) เปิดรอบรายงาน
      if (w.remindOpen && open && sinceOpen <= CATCH_UP_DAYS - 1) {
        await send("OPEN", d, {
          title: `เปิดรับรายงานผลการดำเนินงานไตรมาส ${q} ปีบัญชี ${fy.year}`,
          body: `รายงานผลไตรมาส ${q} ได้ถึง ${close} (ส่วนงานมี ${d.indicatorCount} ตัวชี้วัด)`,
          link: "/reports",
          dueAt: d.closeAt,
        });
      }
      const planMissing = unplanned.get(d.id) ?? 0;
      if (planMissing > 0 && open && sinceOpen <= CATCH_UP_DAYS - 1) {
        await send("PLAN_OPEN", d, {
          title: `ยังไม่ได้ส่งแผนการดำเนินงาน ${planMissing} ตัวชี้วัด`,
          body: `ต้องส่งแผนการดำเนินงานก่อนจึงจะรายงานผลไตรมาส ${q} ได้ กรุณากรอกแผนและให้หัวหน้าส่วนงานกดส่งแผน`,
          link: "/plans",
        });
      }

      // 2) เตือนก่อนปิดรับผล - เลือกเกณฑ์ที่ใกล้ที่สุดที่ถึงแล้ว
      if (open && left !== null && days.length > 0) {
        const n = days.find((x) => left <= x);
        if (n !== undefined && pending(d)) {
          await send(`BEFORE_${n}`, d, {
            title: `อีก ${left} วันปิดรับรายงานผลไตรมาส ${q}`,
            body: `ส่งผลแล้ว ${d.submittedCount} จาก ${d.indicatorCount} ตัวชี้วัด · ปิดรับผล ${close} · หัวหน้าส่วนงานต้องกดส่งผลให้ครบก่อนปิดรับ`,
            link: "/reports",
            dueAt: d.closeAt,
          });
        }
        if (n !== undefined && planMissing > 0) {
          await send(`PLAN_BEFORE_${n}`, d, {
            title: `ยังไม่ได้ส่งแผนการดำเนินงาน ${planMissing} ตัวชี้วัด`,
            body: `อีก ${left} วันปิดรับรายงานผลไตรมาส ${q} (${close}) ต้องส่งแผนก่อนจึงจะรายงานผลได้`,
            link: "/plans",
            dueAt: d.closeAt,
          });
        }
      }

      // 3) เกินกำหนด
      const lateDays = bkkDayDiff(d.closeAt, now);
      if (w.remindOverdue && !open && lateDays >= 1 && lateDays <= CATCH_UP_DAYS && pending(d)) {
        await send("OVERDUE", d, {
          title: `เกินกำหนดรายงานผลไตรมาส ${q}`,
          body: `ปิดรับผลเมื่อ ${close} · ส่งผลแล้ว ${d.submittedCount} จาก ${d.indicatorCount} ตัวชี้วัด กรุณาติดต่อส่วนกลาง`,
          link: "/reports",
        });
      }
    }

    // 4) สรุปให้ส่วนกลาง เมื่อเลยวันปิดรับผลของไตรมาส (ไม่รวมส่วนงานที่ยังอยู่ในช่วงขยายเวลา)
    const sinceClose = bkkDayDiff(end, now);
    if (w.remindOverdue && now > end && sinceClose >= 1 && sinceClose <= CATCH_UP_DAYS) {
      const late = departments.filter((d) => now > d.closeAt && pending(d));
      if (late.length > 0) {
        const logId = await claim(w.id, "OVERDUE_SUMMARY", "admins");
        if (logId) {
          const list = late.map((d) => `${d.code} (${d.submittedCount}/${d.indicatorCount})`).join(", ");
          const n = await notifyAdmins({
            title: `สรุป: ${late.length} ส่วนงานยังส่งผลไตรมาส ${q} ไม่ครบ`,
            body: `เลยวันปิดรับผล ${formatThaiDateTime(end)} · ${list}`,
            link: `/follow-up?q=${q}`,
          });
          await finish(logId, n, { departments: late.map((d) => d.code) });
          sent.push({ quarter: q, kind: "OVERDUE_SUMMARY", target: "ส่วนกลาง", recipients: n });
        }
      }
    }
  }

  return { year: fy.year, sent };
}

export const REMINDER_KIND_LABEL = (kind: string): string => {
  if (kind === "OPEN") return "แจ้งเปิดรอบรายงาน";
  if (kind === "OVERDUE") return "แจ้งเกินกำหนด";
  if (kind === "OVERDUE_SUMMARY") return "สรุปเกินกำหนดถึงส่วนกลาง";
  if (kind === "PLAN_OPEN") return "เตือนส่งแผน (เปิดรอบ)";
  const before = kind.match(/^BEFORE_(\d+)$/);
  if (before) return `เตือนก่อนปิดรับผล ${before[1]} วัน`;
  const plan = kind.match(/^PLAN_BEFORE_(\d+)$/);
  if (plan) return `เตือนส่งแผน (ก่อนปิด ${plan[1]} วัน)`;
  return kind;
};
