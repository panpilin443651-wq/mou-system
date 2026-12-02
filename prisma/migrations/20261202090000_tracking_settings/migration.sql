-- แดชบอร์ดติดตามผล (2 ธ.ค. 2569)
-- 1) เกณฑ์ผ่านการประเมินและจำนวนวันเตือนใกล้ครบกำหนด แยกรายปีบัญชี
--    มีค่าเริ่มต้น แถวเดิมทุกปีจึงได้ค่า 3.000 และ 7 วันทันที ไม่กระทบข้อมูลอื่น
-- 2) ตาราง FollowUp เก็บสถานะการติดตามที่ส่วนกลางบันทึก (ตารางใหม่ ไม่แตะตารางเดิม)
-- ย้อนกลับได้ด้วย down.sql ในโฟลเดอร์เดียวกัน

ALTER TABLE "FiscalYear" ADD COLUMN "passScore" DOUBLE PRECISION NOT NULL DEFAULT 3;
ALTER TABLE "FiscalYear" ADD COLUMN "dueSoonDays" INTEGER NOT NULL DEFAULT 7;

CREATE TABLE "FollowUp" (
    "id" TEXT NOT NULL,
    "fiscalYearId" INTEGER NOT NULL,
    "departmentId" TEXT NOT NULL,
    "quarter" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "dueAt" TIMESTAMP(3),
    "note" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FollowUp_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FollowUp_fiscalYearId_departmentId_quarter_key" ON "FollowUp"("fiscalYearId", "departmentId", "quarter");
CREATE INDEX "FollowUp_fiscalYearId_quarter_idx" ON "FollowUp"("fiscalYearId", "quarter");

ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "FiscalYear"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "FollowUp" ADD CONSTRAINT "FollowUp_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ตาราง public ทุกตารางปิด Data API ของ Supabase ไว้ (ดู migration lock_data_api)
ALTER TABLE "FollowUp" ENABLE ROW LEVEL SECURITY;
