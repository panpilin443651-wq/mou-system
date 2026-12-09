-- แจ้งเตือนอัตโนมัติรายไตรมาส: ตั้งค่าในแต่ละไตรมาส + ประวัติการส่ง (กันส่งซ้ำ)
-- เพิ่มคอลัมน์ที่มีค่าเริ่มต้น และตารางใหม่ ไม่กระทบข้อมูลเดิม
ALTER TABLE "SubmissionWindow" ADD COLUMN "remindOpen" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SubmissionWindow" ADD COLUMN "remindBeforeDays" INTEGER[] DEFAULT ARRAY[7, 1]::INTEGER[];
ALTER TABLE "SubmissionWindow" ADD COLUMN "remindOverdue" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "SubmissionWindow" ADD COLUMN "remindPlan" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "ReminderLog" (
    "id" TEXT NOT NULL,
    "windowId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "detail" JSONB,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReminderLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReminderLog_windowId_kind_target_key" ON "ReminderLog"("windowId", "kind", "target");
CREATE INDEX "ReminderLog_windowId_idx" ON "ReminderLog"("windowId");

ALTER TABLE "ReminderLog" ADD CONSTRAINT "ReminderLog_windowId_fkey" FOREIGN KEY ("windowId") REFERENCES "SubmissionWindow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ReminderLog" ENABLE ROW LEVEL SECURITY;
