import type { Role } from "@prisma/client";

// ============================================================================
// กฎเรื่องสิทธิ์ทั้งหมดของระบบ - รวมไว้ที่ไฟล์เดียว
// ============================================================================
// ทำไมต้องรวมไว้ที่เดียว?
// เพราะกฎเหล่านี้ถูกเรียกใช้จากหลายหน้า ถ้าเขียนกระจายไปตามแต่ละหน้า
// เวลาแก้กฎจะแก้ไม่ทั่ว แล้วจะเกิดช่องโหว่ที่บางหน้าลืมตรวจ
//
// กฎที่ยืนยันแล้ว:
//   ADMIN      = ส่วนกลาง ทำได้ทุกอย่าง สร้าง/แก้ตัวชี้วัดให้ทุกส่วนงาน
//   DEPT_USER  = ผู้รายงาน เห็นเฉพาะคะแนนและรายงานผลการดำเนินงานของส่วนงานตัวเอง
//                (หน้าภาพรวมแสดงเฉพาะส่วนงานตัวเอง) แก้ตัวชี้วัดไม่ได้ กรอกแผน/ผลและบันทึกร่างได้ แต่กดส่งไม่ได้
//   DEPT_HEAD  = หัวหน้าส่วนงาน/หัวหน้าหน่วยงานที่ไม่สังกัดส่วนงาน เห็นและแก้ได้เหมือน DEPT_USER
//                และเป็นผู้กดส่งแผน/ส่งผล รับแจ้งเตือนเมื่อส่วนกลางตีกลับ
//   EXECUTIVE  = ดูได้อย่างเดียว แก้ไขอะไรไม่ได้เลย · เห็นเฉพาะส่วนงานในสายบังคับบัญชาที่ส่วนกลางกำหนดให้
//                (ไม่มีสาย = ไม่เห็นส่วนงานใดเลย ต้องให้ส่วนกลางกำหนดสายก่อน) - ดู lineDepartmentIds
// ============================================================================

/** ข้อมูลผู้ใช้เท่าที่จำเป็นต่อการตัดสินสิทธิ์ */
export type Actor = {
  role: Role;
  departmentId: string | null;
  /**
   * เฉพาะ EXECUTIVE: id ส่วนงานในสายบังคับบัญชาที่กำกับ (โหลดตอน login ที่ lib/session.ts)
   * ไม่มี/[] = ยังไม่ได้กำหนดสาย หรือสายที่ยังไม่มีส่วนงาน → เห็นไม่ได้สักหน่วย
   */
  lineDepartmentIds?: string[] | null;
};

/** ส่วนงานที่ผู้บริหารคนนี้ถูกจำกัดให้เห็น - null = ไม่จำกัด (หรือไม่ใช่ผู้บริหาร) */
function executiveLine(actor: Actor): string[] | null {
  // ผู้บริหารที่ไม่มีข้อมูลสาย = ไม่เห็นอะไรเลย (ปิดไว้ก่อน ไม่เปิดให้เห็นทุกส่วนงาน)
  return actor.role === "EXECUTIVE" ? actor.lineDepartmentIds ?? [] : null;
}

/** ผู้ใช้ของส่วนงาน (ผู้รายงาน หรือ หัวหน้าส่วนงาน) - เห็นและแก้ได้เฉพาะส่วนงานตัวเอง */
export function isDepartmentRole(role: Role): boolean {
  return role === "DEPT_USER" || role === "DEPT_HEAD";
}

// ---------------------------------------------------------------------------
// สิทธิ์ต่อตัวชี้วัด
// ---------------------------------------------------------------------------

/** สร้าง แก้ไข หรือลบตัวชี้วัดได้หรือไม่ - เฉพาะส่วนกลางเท่านั้น */
export function canManageIndicators(actor: Actor): boolean {
  return actor.role === "ADMIN";
}

/**
 * กรอกและแก้คะแนนประเมินรายตัวชี้วัดได้หรือไม่ - เฉพาะส่วนกลางเท่านั้น
 *
 * แยกจาก canSubmitReport เพราะคนละเรื่องกัน: ส่วนงานกรอก "ผลการดำเนินงาน"
 * ของตัวเองได้ แต่ "คะแนนที่ได้" ต้องเป็นส่วนกลางเป็นคนให้ ไม่งั้นก็ให้คะแนนตัวเอง
 */
export function canManageMouScores(actor: Actor): boolean {
  return actor.role === "ADMIN";
}

// ---------------------------------------------------------------------------
// สิทธิ์ต่อการรายงานผล
// ---------------------------------------------------------------------------

/** กรอกผลและแนบไฟล์ของส่วนงานนี้ได้หรือไม่ */
export function canSubmitReport(actor: Actor, departmentId: string): boolean {
  if (actor.role === "ADMIN") return true;
  if (isDepartmentRole(actor.role)) return actor.departmentId === departmentId;
  return false; // EXECUTIVE ดูได้อย่างเดียว
}

/**
 * กด "ส่งแผน" และ "ส่งผล" ของส่วนงานนี้ได้หรือไม่
 *
 * ผู้รายงานกรอกและบันทึกร่างได้ แต่การส่งต้องเป็นหัวหน้าส่วนงาน/หน่วยงาน (หรือส่วนกลาง)
 * แยกจาก canSubmitReport ซึ่งตอบแค่ว่า "กรอกได้ไหม"
 */
export function canSendForDepartment(actor: Actor, departmentId: string): boolean {
  if (actor.role === "ADMIN") return true;
  return actor.role === "DEPT_HEAD" && actor.departmentId === departmentId;
}

/**
 * บันทึกสถานะการติดตามงาน วันนัดส่ง และส่งแจ้งเตือนติดตามถึงส่วนงาน - เฉพาะส่วนกลาง
 * ผู้บริหารเห็นรายการติดตามได้ แต่แก้ไม่ได้ ผู้ใช้ของส่วนงานเห็นเฉพาะของส่วนงานตัวเอง
 */
export function canManageFollowUp(actor: Actor): boolean {
  return actor.role === "ADMIN";
}

/** ตีกลับแผน/ผลที่ส่งมาแล้วให้ส่วนงานแก้ - เฉพาะส่วนกลาง */
export function canReturnSubmission(actor: Actor): boolean {
  return actor.role === "ADMIN";
}

// ---------------------------------------------------------------------------
// สิทธิ์ต่อแผนการดำเนินงาน (ข้อ 6)
// ---------------------------------------------------------------------------

/**
 * เพิ่ม แก้ไข หรือลบกิจกรรมในแผนของส่วนงานนี้ได้หรือไม่
 *
 * แผนงานเป็นของส่วนงานเจ้าของตัวชี้วัด ต่างจากตัวชี้วัดที่ส่วนกลางกำหนดให้
 * ส่วนงานจึงวางแผนของตัวเองได้ ส่วนกลางช่วยแก้ให้ได้ทุกส่วนงาน
 * ผู้บริหารดูได้อย่างเดียว
 */
export function canManagePlan(actor: Actor, departmentId: string): boolean {
  if (actor.role === "ADMIN") return true;
  if (isDepartmentRole(actor.role)) return actor.departmentId === departmentId;
  return false;
}

// ---------------------------------------------------------------------------
// สิทธิ์ต่อการตั้งค่าระบบ (ปีบัญชี, ช่วงเวลาเปิด-ปิด, ผู้ใช้, ส่วนงาน)
// ---------------------------------------------------------------------------

export function canManageSystem(actor: Actor): boolean {
  return actor.role === "ADMIN";
}

// ---------------------------------------------------------------------------
// การมองเห็นข้อมูล - ส่วนที่สำคัญที่สุด
// ---------------------------------------------------------------------------

/** ดูข้อมูลของส่วนงานนี้ได้หรือไม่ */
export function canViewDepartment(actor: Actor, departmentId: string): boolean {
  if (actor.role === "ADMIN") return true;
  if (actor.role === "EXECUTIVE") return executiveLine(actor)!.includes(departmentId);
  return actor.departmentId === departmentId;
}

/**
 * เงื่อนไขกรองส่วนงานสำหรับใส่ใน Prisma query
 *
 * ใช้แบบนี้:
 *   const indicators = await db.indicator.findMany({
 *     where: { fiscalYearId, ...departmentScope(actor) },
 *   });
 *
 * ADMIN              -> {}                    (ไม่กรอง เห็นทุกส่วนงาน)
 * EXECUTIVE          -> { departmentId: { in: [...] } } (เฉพาะส่วนงานในสายบังคับบัญชา)
 * DEPT_USER          -> { departmentId: "..." } (เห็นเฉพาะของตัวเอง)
 *
 * กรณี DEPT_USER ที่ไม่มีสังกัด จะคืนเงื่อนไขที่ไม่ match อะไรเลย
 * เพื่อไม่ให้หลุดเห็นข้อมูลทั้งหมดโดยไม่ตั้งใจ
 */
export function departmentScope(actor: Actor): { departmentId?: string | { in: string[] } } {
  if (actor.role === "ADMIN") return {};
  if (actor.role === "EXECUTIVE") {
    const line = executiveLine(actor);
    return line ? { departmentId: { in: line } } : {};
  }
  return { departmentId: actor.departmentId ?? "__ไม่มีสังกัด__" };
}

/**
 * เงื่อนไขเดียวกับ departmentScope แต่ใช้กับตาราง Department เอง (กรองที่ id)
 *   db.department.findMany({ where: { isActive: true, ...departmentRowScope(actor) } })
 */
export function departmentRowScope(actor: Actor): { id?: string | { in: string[] } } {
  const scope = departmentScope(actor);
  return scope.departmentId === undefined ? {} : { id: scope.departmentId };
}

/** ผู้ใช้คนนี้เห็นส่วนงานแค่บางส่วน (ส่วนงานตัวเอง หรือผู้บริหารที่กำหนดสาย) หรือไม่ */
export function hasLimitedDepartmentView(actor: Actor): boolean {
  return departmentScope(actor).departmentId !== undefined;
}

/**
 * เข้าหน้าภาพรวม (และดาวน์โหลด Excel สรุปภาพรวม) ได้หรือไม่
 *
 * ทุกสิทธิ์เข้าได้ (8 ธ.ค. 2569) - ผู้ใช้ของส่วนงาน (ผู้รายงาน/หัวหน้า) เห็นเฉพาะส่วนงานตัวเอง
 * การกรองทำที่คำถามฐานข้อมูล (lib/tracking.ts, lib/dashboard.ts) ไม่ใช่ที่หน้าเว็บ
 */
export function canViewDashboard(actor: Actor): boolean {
  return actor.role === "ADMIN" || actor.role === "EXECUTIVE" || isDepartmentRole(actor.role);
}

/** หน้าแรกหลัง login ของ role นี้ - ผู้ใช้ของส่วนงานยังเริ่มที่หน้ารายงานผลเหมือนเดิม */
export function homePath(actor: Actor): string {
  return actor.role === "ADMIN" || actor.role === "EXECUTIVE" ? "/dashboard" : "/reports";
}

/**
 * ชื่อเมนูและหัวข้อหน้า /indicators ตาม role
 *
 * ผู้รับผิดชอบส่วนงานเห็นหน้านี้เพื่อดูคะแนนของหน่วยตัวเอง จึงใช้ชื่อที่บอกตรงๆ ว่าเป็นคะแนน
 */
export function indicatorsMenuLabel(actor: Actor): string {
  return isDepartmentRole(actor.role) ? "คะแนนของส่วนงาน/หน่วยงาน" : "ส่วนงานและหน่วยงาน";
}

// ---------------------------------------------------------------------------
// ตัวช่วยสำหรับหน้าเว็บ
// ---------------------------------------------------------------------------

/** ชื่อ role ภาษาไทย ใช้แสดงบนหน้าจอ */
export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: "ผู้ดูแลระบบ (ส่วนกลาง)",
  DEPT_USER: "ผู้รับผิดชอบส่วนงาน (ผู้รายงาน)",
  DEPT_HEAD: "หัวหน้าส่วนงาน/หัวหน้าหน่วยงานที่ไม่สังกัดส่วนงาน",
  EXECUTIVE: "ผู้บริหาร",
};

/** ชื่อ role แบบสั้น ใช้บนป้ายเล็กๆ เช่นรายชื่อผู้ใช้ในโหมดจำลองสิทธิ์ */
export const ROLE_BADGE: Record<Role, string> = {
  ADMIN: "ผู้ดูแลระบบ",
  DEPT_USER: "ผู้บันทึกข้อมูล",
  DEPT_HEAD: "หัวหน้าส่วนงาน",
  EXECUTIVE: "ผู้บริหาร",
};

/** เมนูที่ role นี้เห็น - ใช้ซ่อนเมนูให้หน้าจอสะอาด ไม่ใช่มาตรการความปลอดภัย */
export function visibleMenus(actor: Actor) {
  const isAdmin = actor.role === "ADMIN";
  return {
    dashboard: canViewDashboard(actor),
    indicators: true,
    // ผู้บริหารต้องเห็นเมนูรายงานผลด้วย เพราะเป็นคนอ่านผลเป็นหลัก
    // หน้าเหล่านั้นจะแสดงแบบอ่านอย่างเดียวให้เอง ไม่มีปุ่มกรอกหรือแก้
    reports: true,
    plans: true,
    admin: isAdmin,
  };
}
