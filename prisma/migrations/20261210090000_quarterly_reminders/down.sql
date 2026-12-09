-- ย้อนกลับ migration 20261210090000_quarterly_reminders
-- รันด้วยมือ แล้วลบประวัติ migration นี้:
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261210090000_quarterly_reminders';
-- ข้อมูลที่จะหาย: การตั้งค่าแจ้งเตือนรายไตรมาส และประวัติการส่งแจ้งเตือนอัตโนมัติ
-- ต้องย้อนโค้ดกลับไปก่อน commit ของ migration นี้ด้วย

DROP TABLE IF EXISTS "ReminderLog";
ALTER TABLE "SubmissionWindow" DROP COLUMN IF EXISTS "remindPlan";
ALTER TABLE "SubmissionWindow" DROP COLUMN IF EXISTS "remindOverdue";
ALTER TABLE "SubmissionWindow" DROP COLUMN IF EXISTS "remindBeforeDays";
ALTER TABLE "SubmissionWindow" DROP COLUMN IF EXISTS "remindOpen";
