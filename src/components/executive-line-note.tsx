import { db } from "@/lib/db";

// แถบบอกผู้บริหารว่าหน้านี้แสดงเฉพาะส่วนงานในสายบังคับบัญชาของตน (สิทธิ์อื่นไม่แสดงอะไร)
// ผู้บริหารที่ส่วนกลางยังไม่ได้กำหนดสาย จะไม่เห็นส่วนงานใดเลย จึงบอกให้ติดต่อส่วนกลาง
export async function ExecutiveLineNote({
  user,
}: {
  user: { id: string; role: string; lineDepartmentIds?: string[] | null };
}) {
  if (user.role !== "EXECUTIVE") return null;
  const me = await db.user.findUnique({
    where: { id: user.id },
    select: { commandLine: { select: { name: true } } },
  });
  if (!me?.commandLine) {
    return (
      <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        บัญชีนี้ยังไม่ได้กำหนดสายบังคับบัญชา จึงยังไม่แสดงข้อมูลส่วนงาน · ติดต่อส่วนกลางเพื่อกำหนดสาย
      </p>
    );
  }
  return (
    <p className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-ink">
      สายบังคับบัญชา <strong>{me.commandLine.name}</strong> · แสดงเฉพาะ {user.lineDepartmentIds?.length ?? 0} ส่วนงาน/หน่วยงานในสาย
    </p>
  );
}
