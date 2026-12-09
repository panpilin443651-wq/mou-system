import { z } from "zod";
import { db } from "@/lib/db";
import { EMPLOYEE_CODE } from "@/lib/validation";

// ============================================================================
// แปลง "ชื่อผู้ใช้" ที่กรอกในหน้าเข้าสู่ระบบ เป็นอีเมลสำหรับ Supabase Auth
// ============================================================================
// ผู้ใช้เข้าระบบด้วยรหัสพนักงาน 4 หลัก แต่ Supabase Auth ยืนยันตัวตนด้วยอีเมล + รหัสผ่าน
// จึงหาอีเมลของบัญชีจากรหัสพนักงานก่อน แล้วค่อยส่งให้ Supabase ตรวจรหัสผ่าน
//
// ช่วงเปลี่ยนผ่าน (ส่วนกลางยังกรอกรหัสพนักงานให้ไม่ครบทุกบัญชี) ยังรับอีเมลได้ด้วย
// ============================================================================

const emailSchema = z.string().email();

/**
 * คืนอีเมลที่ใช้ยืนยันตัวตน หรือ null ถ้ารูปแบบไม่ถูกต้อง / ไม่พบรหัสพนักงานนี้
 * ผู้เรียกต้องตอบผู้ใช้ด้วยข้อความกลางๆ เสมอ ไม่บอกว่าไม่พบรหัสพนักงาน (กันการเดารหัส)
 */
export async function resolveLoginEmail(identifier: string): Promise<string | null> {
  const value = identifier.trim();
  if (EMPLOYEE_CODE.test(value)) {
    const user = await db.user.findUnique({ where: { employeeCode: value }, select: { email: true } });
    return user?.email ?? null;
  }
  const email = emailSchema.safeParse(value.toLowerCase());
  return email.success ? email.data : null;
}
