import { requireUser } from "@/lib/session";
import { ROLE_LABEL } from "@/lib/permissions";
import { db } from "@/lib/db";
import { PasswordForm } from "./password-form";
import { LineLinkCard } from "./line-link-card";
import { formatThaiDateTime } from "@/lib/datetime";
import { isInternalLoginEmail } from "@/lib/validation";
import { isLinePushEnabled, lineAddFriendQr, lineAddFriendUrl, lineBasicId } from "@/lib/line";

export const dynamic = "force-dynamic";
export const metadata = { title: "บัญชีของฉัน | ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน" };

export default async function AccountPage() {
  const user = await requireUser();

  const department = user.departmentId
    ? await db.department.findUnique({
        where: { id: user.departmentId },
        select: { code: true, name: true },
      })
    : null;

  // ข้อมูลบัญชีที่ไม่ได้อยู่ใน session: รหัสพนักงาน และสถานะการเชื่อมต่อ LINE
  const me = await db.user.findUnique({
    where: { id: user.id },
    select: { employeeCode: true, lineUserId: true, lineLinkedAt: true, lineLinkCode: true, lineLinkCodeExpiresAt: true },
  });
  const codeValid = Boolean(me?.lineLinkCode && me.lineLinkCodeExpiresAt && me.lineLinkCodeExpiresAt > new Date());

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <h1 className="text-xl font-bold sm:text-2xl">บัญชีของฉัน</h1>

      <section className="rounded-xl border border-slate-200 bg-surface p-5 shadow-sm sm:p-6">
        <dl className="space-y-3 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-slate-600">ชื่อ</dt>
            <dd className="font-medium">{user.name}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-slate-600">รหัสพนักงาน</dt>
            <dd className="font-medium tabular-nums">
              {me?.employeeCode ?? <span className="font-normal text-amber-700">ยังไม่กำหนด (เข้าสู่ระบบด้วยอีเมล)</span>}
            </dd>
          </div>
          {/* บัญชีใหม่ใช้อีเมลภายในที่ระบบสร้างจากรหัสพนักงาน ไม่ต้องแสดง - แสดงเฉพาะบัญชีเก่าที่มีอีเมลจริง */}
          {!isInternalLoginEmail(user.email) && (
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">อีเมล</dt>
              <dd className="break-all font-medium">{user.email}</dd>
            </div>
          )}
          <div className="flex justify-between gap-4">
            <dt className="text-slate-600">สิทธิ์</dt>
            <dd className="font-medium">{ROLE_LABEL[user.role]}</dd>
          </div>
          {department && (
            <div className="flex justify-between gap-4">
              <dt className="text-slate-600">สังกัด</dt>
              <dd className="text-right font-medium">
                {department.code} {department.name}
              </dd>
            </div>
          )}
        </dl>
      </section>

      <section className="rounded-xl border border-slate-200 bg-surface p-5 shadow-sm sm:p-6">
        <h2 className="font-semibold">การแจ้งเตือนผ่าน LINE</h2>
        <p className="mt-1 mb-4 text-sm text-slate-600">
          รับแจ้งเตือนเดียวกับกระดิ่งในระบบทาง LINE เช่น เมื่อส่วนกลางตีกลับแผนหรือผลการดำเนินงาน
        </p>
        <LineLinkCard
          enabled={isLinePushEnabled()}
          linked={Boolean(me?.lineUserId)}
          linkedAtLabel={me?.lineLinkedAt ? formatThaiDateTime(me.lineLinkedAt) : null}
          code={codeValid ? me!.lineLinkCode : null}
          codeExpiresLabel={codeValid ? formatThaiDateTime(me!.lineLinkCodeExpiresAt!) : null}
          basicId={lineBasicId()}
          addFriendUrl={lineAddFriendUrl()}
          qrUrl={lineAddFriendQr()}
        />
      </section>

      <section className="rounded-xl border border-slate-200 bg-surface p-5 shadow-sm sm:p-6">
        <h2 className="font-semibold">เปลี่ยนรหัสผ่าน</h2>
        <p className="mt-1 mb-4 text-sm text-slate-600">
          รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร
        </p>
        <PasswordForm />
      </section>
    </div>
  );
}
