-- ผู้บริหารเห็นเฉพาะส่วนงานในสายบังคับบัญชาของตน
-- null = ยังไม่กำหนดสาย (ผู้บริหารเห็นไม่ได้สักส่วนงาน) · คอลัมน์ null ได้ ไม่กระทบข้อมูลเดิม
ALTER TABLE "User" ADD COLUMN "commandLineId" TEXT;

CREATE INDEX "User_commandLineId_idx" ON "User"("commandLineId");

ALTER TABLE "User" ADD CONSTRAINT "User_commandLineId_fkey" FOREIGN KEY ("commandLineId") REFERENCES "CommandLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;
