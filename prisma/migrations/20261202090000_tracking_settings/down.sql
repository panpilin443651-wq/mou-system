-- ย้อนกลับ migration 20261202090000_tracking_settings
-- รันด้วยมือเมื่อต้องการถอนการเปลี่ยนแปลง แล้วลบประวัติ migration นี้ออก:
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261202090000_tracking_settings';
-- ข้อมูลที่จะหาย: สถานะการติดตามทั้งหมด และเกณฑ์ผ่าน/วันเตือนที่ตั้งไว้รายปี (ไม่กระทบตารางอื่น)
-- ต้องย้อนโค้ดกลับไปก่อน commit ของ migration นี้ด้วย ไม่งั้น Prisma จะหาคอลัมน์ไม่เจอ

DROP TABLE IF EXISTS "FollowUp";
ALTER TABLE "FiscalYear" DROP COLUMN IF EXISTS "dueSoonDays";
ALTER TABLE "FiscalYear" DROP COLUMN IF EXISTS "passScore";
