-- รหัสพนักงาน 4 หลัก (ใช้เข้าสู่ระบบ) และการผูกบัญชี LINE เพื่อรับแจ้งเตือน
-- เพิ่มคอลัมน์ที่เป็น null ได้ทั้งหมด ไม่กระทบข้อมูลเดิม
ALTER TABLE "User" ADD COLUMN "employeeCode" TEXT;
ALTER TABLE "User" ADD COLUMN "lineUserId" TEXT;
ALTER TABLE "User" ADD COLUMN "lineLinkedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN "lineLinkCode" TEXT;
ALTER TABLE "User" ADD COLUMN "lineLinkCodeExpiresAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_employeeCode_key" ON "User"("employeeCode");
CREATE UNIQUE INDEX "User_lineUserId_key" ON "User"("lineUserId");
CREATE UNIQUE INDEX "User_lineLinkCode_key" ON "User"("lineLinkCode");
