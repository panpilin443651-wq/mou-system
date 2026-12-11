import { db } from "@/lib/db";

// แถบบอกผู้บริหารว่าหน้านี้แสดงเฉพาะส่วนงานในสายบังคับบัญชาของตน
// (ผู้บริหารที่ไม่ได้กำหนดสาย และสิทธิ์อื่น ไม่แสดงอะไร)
export async function ExecutiveLineNote({
  user,
}: {
  user: { id: string; role: string; lineDepartmentIds?: string[] | null };
}) {
  if (user.role !== "EXECUTIVE" || !user.lineDepartmentIds) return null;
  const me = await db.user.findUnique({
    where: { id: user.id },
    select: { commandLine: { select: { name: true } } },
  });
  if (!me?.commandLine) return null;
  return (
    <p className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-ink">
      สายบังคับบัญชา <strong>{me.commandLine.name}</strong> · แสดงเฉพาะ {user.lineDepartmentIds.length} ส่วนงาน/หน่วยงานในสาย
    </p>
  );
}
