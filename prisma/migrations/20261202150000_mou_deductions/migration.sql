-- การหักคะแนนของส่วนงาน (2 ธ.ค. 2569)
-- ส่วนกลางยืนยันให้คะแนนผลการดำเนินงานใช้ "คะแนนหลังหักคะแนน"
-- ตารางใหม่ ไม่แตะตารางเดิม · ย้อนกลับได้ด้วย down.sql ในโฟลเดอร์เดียวกัน

CREATE TABLE "MouDeduction" (
    "id" TEXT NOT NULL,
    "fiscalYearId" INTEGER NOT NULL,
    "departmentId" TEXT NOT NULL,
    "quarter" INTEGER NOT NULL,
    "category" TEXT NOT NULL,
    "points" DOUBLE PRECISION NOT NULL,
    "note" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MouDeduction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MouDeduction_fiscalYearId_departmentId_quarter_category_key" ON "MouDeduction"("fiscalYearId", "departmentId", "quarter", "category");
CREATE INDEX "MouDeduction_fiscalYearId_quarter_idx" ON "MouDeduction"("fiscalYearId", "quarter");

ALTER TABLE "MouDeduction" ADD CONSTRAINT "MouDeduction_fiscalYearId_fkey" FOREIGN KEY ("fiscalYearId") REFERENCES "FiscalYear"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MouDeduction" ADD CONSTRAINT "MouDeduction_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MouDeduction" ADD CONSTRAINT "MouDeduction_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ปิด Data API ของ Supabase เหมือนทุกตาราง (ดู migration lock_data_api)
ALTER TABLE "MouDeduction" ENABLE ROW LEVEL SECURITY;
