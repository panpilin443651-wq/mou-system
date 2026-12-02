-- ย้อนกลับ migration 20261202150000_mou_deductions
-- รันด้วยมือ แล้วลบประวัติ migration นี้:
--   DELETE FROM "_prisma_migrations" WHERE migration_name = '20261202150000_mou_deductions';
-- ข้อมูลที่จะหาย: รายการหักคะแนนทั้งหมด (คะแนนจะกลับไปเป็นคะแนนก่อนหัก)
-- ต้องย้อนโค้ดกลับไปก่อน commit ของ migration นี้ด้วย

DROP TABLE IF EXISTS "MouDeduction";
