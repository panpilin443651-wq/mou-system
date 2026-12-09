-- ย้อนกลับ migration 20261209120000_employee_code_line
-- รันด้วยมือ แล้วลบประวัติ migration นี้:
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261209120000_employee_code_line';
-- ข้อมูลที่จะหาย: รหัสพนักงานและการผูก LINE ของทุกบัญชี (ผู้ใช้กลับไปเข้าระบบด้วยอีเมล)
-- ต้องย้อนโค้ดกลับไปก่อน commit ของ migration นี้ด้วย

DROP INDEX IF EXISTS "User_lineLinkCode_key";
DROP INDEX IF EXISTS "User_lineUserId_key";
DROP INDEX IF EXISTS "User_employeeCode_key";
ALTER TABLE "User" DROP COLUMN IF EXISTS "lineLinkCodeExpiresAt";
ALTER TABLE "User" DROP COLUMN IF EXISTS "lineLinkCode";
ALTER TABLE "User" DROP COLUMN IF EXISTS "lineLinkedAt";
ALTER TABLE "User" DROP COLUMN IF EXISTS "lineUserId";
ALTER TABLE "User" DROP COLUMN IF EXISTS "employeeCode";
