import Link from "next/link";
import { requireUser } from "@/lib/session";
import {
  ROLE_LABEL,
  homePath,
  indicatorsMenuLabel,
  isDepartmentRole,
  visibleMenus,
} from "@/lib/permissions";
import { db } from "@/lib/db";
import { logoutAction } from "@/actions/auth";
import Image from "next/image";
import { MobileNav } from "./mobile-nav";
import { SideNav } from "./side-nav";
import { unreadCount } from "@/lib/notifications";
import { getViewFiscalYear } from "@/lib/view-year";
import { YearPicker } from "./year-picker";
import { LinePromptDialog } from "./line-prompt-dialog";
import { lineNotificationExamples, linePromptData } from "@/lib/line-prompt";
import { appUrl, lineAddFriendQr, lineAddFriendUrl, lineBasicId } from "@/lib/line";
import { formatThaiDateTime } from "@/lib/datetime";

// โฟลเดอร์ (main) ที่มีวงเล็บ = จัดกลุ่มไฟล์โดยไม่กลายเป็นส่วนหนึ่งของ URL
// ทุกหน้าในกลุ่มนี้จะได้แถบเมนูนี้ และต้อง login ก่อนเสมอ

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const menus = visibleMenus(user);

  // แสดงชื่อส่วนงานที่สังกัด เพื่อให้ผู้ใช้เห็นชัดว่ากำลังดูข้อมูลของหน่วยไหน
  const department = user.departmentId
    ? await db.department.findUnique({
        where: { id: user.departmentId },
        select: { code: true, name: true },
      })
    : null;

  // กระดิ่ง: แจ้งเตือนที่ยังไม่อ่าน (เช่น ส่วนกลางตีกลับแผน/ผล) - มีแล้วกระดิ่งเป็นสีแดง
  const unread = await unreadCount(user.id);

  // pop up ชวนเชื่อมต่อ LINE เมื่อเข้าสู่ระบบครั้งแรก (ทุกสิทธิ์) - ดู lib/line-prompt.ts
  const linePrompt = await linePromptData(user.id, user.role);

  // แถบเลือกปีบัญชีที่จะดู (ทุกสิทธิ์) - ดู lib/view-year.ts
  const [years, viewYear] = await Promise.all([
    db.fiscalYear.findMany({ select: { year: true, isActive: true }, orderBy: { year: "desc" } }),
    getViewFiscalYear(),
  ]);
  const activeYear = years.find((y) => y.isActive)?.year ?? null;

  const links = [
    { href: "/dashboard", label: "ภาพรวม", show: menus.dashboard },
    // ติดตามผล (2 ธ.ค. 2569) - ผู้ใช้ของส่วนงานเห็นเฉพาะส่วนงานตัวเองในทุกหน้า
    {
      href: "/departments",
      label: isDepartmentRole(user.role) ? "ผลการดำเนินงานของส่วนงาน" : "ติดตามผลรายส่วนงาน",
      show: true,
    },
    // ผู้ใช้ของส่วนงานไม่มีเมนูนี้ (8 ธ.ค. 2569) - ดูคะแนนของตัวเองได้ที่หน้าภาพรวมและผลการดำเนินงานของส่วนงาน
    { href: "/scores", label: "ติดตามคะแนน MOU", show: !isDepartmentRole(user.role) },
    { href: "/follow-up", label: "แจ้งเตือนและติดตามงาน", show: true },
    { href: "/indicators", label: indicatorsMenuLabel(user), show: menus.indicators },
    // แผน (ขั้นตอนที่ 1) กับรายงานผล (ขั้นตอนที่ 2) แยกเป็นคนละเมนู
    { href: "/plans", label: "แผนการดำเนินงาน", show: menus.plans },
    { href: "/reports", label: "รายงานผลการดำเนินงาน", show: menus.reports },
    { href: "/admin", label: "ตั้งค่าระบบ", show: menus.admin },
    { href: "/account", label: "บัญชีของฉัน", show: true },
  ].filter((l) => l.show);

  return (
    <div className="relative isolate min-h-screen">
      {/* พื้นหลังภาพเดียวกับหน้าเข้าสู่ระบบ (public/app-bg.jpg เบลอเล็กน้อยไว้แล้ว)
          ทับด้วยสีพื้นโปร่งไล่ระดับ ด้านบนทึบกว่า (หัวข้อหน้าอยู่ตรงนี้ ต้องอ่านง่าย)
          ด้านล่างโปร่งกว่า ให้เห็นสวนยางและคลื่นเขียวชัดขึ้น การ์ดสีขาวยังเด่นกว่าภาพ
          fixed = ภาพอยู่กับที่เวลาเลื่อนหน้า ไม่ใช้ background-attachment เพราะมือถือหลายรุ่นไม่รองรับ */}
      <div className="pointer-events-none fixed inset-0 -z-10 print:hidden" aria-hidden>
        <div className="absolute inset-0 bg-[url(/app-bg.jpg)] bg-cover bg-center" />
        <div className="absolute inset-0 bg-gradient-to-b from-page/55 to-page/35" />
      </div>

      {/* แถบหัวเว็บเขียวป่าไล่เฉด ขอบล่างทอง ตัวหนังสือขาว (โทนเดียวกับหน้าเข้าสู่ระบบ) */}
      <header className="border-b-2 border-accent-400 bg-gradient-to-r from-header-from to-header-to text-white shadow-md print:hidden">
        {/* relative จำเป็นสำหรับให้เมนูมือถือเลื่อนลงมาวางตำแหน่งถูกต้อง */}
        <div className="relative mx-auto flex max-w-[120rem] items-center gap-3 px-4 py-3 lg:px-6">
          <MobileNav links={links} />

          <Link href={homePath(user)} className="flex min-w-0 flex-1 items-center gap-2.5">
            {/* ไอคอนระบบ MOU Alert (public/mou-icon.png มีขอบวงกลมในตัว ไม่ต้องรองพื้น) */}
            <Image
              src="/mou-icon.png"
              alt="ไอคอนระบบ MOU Alert"
              width={52}
              height={52}
              priority
              className="h-12 w-12 shrink-0 drop-shadow-md sm:h-[52px] sm:w-[52px]"
            />
            <span className="min-w-0">
              {/* ชื่อระบบยาว ให้ขึ้นบรรทัดใหม่ได้ไม่เกิน 2 บรรทัด แทนการตัดท้ายทิ้ง */}
              {/* จอมือถือที่แคบ แสดงชื่อสั้นแทน ไม่ให้ชื่อยาวถูกบีบจนอ่านไม่ออก */}
              <span className="block truncate text-sm font-semibold text-white sm:hidden">ระบบ MOU</span>
              <span className="hidden text-sm font-semibold leading-snug text-white sm:line-clamp-2">
                ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน
              </span>
              <span className="block truncate text-xs text-white/80">
                {department ? `${department.code} ${department.name}` : ROLE_LABEL[user.role]}
              </span>
            </span>
          </Link>

          <Link
            href="/notifications"
            aria-label={unread > 0 ? `แจ้งเตือน ยังไม่อ่าน ${unread} รายการ` : "แจ้งเตือน"}
            title={unread > 0 ? `มีแจ้งเตือนใหม่ ${unread} รายการ` : "แจ้งเตือน"}
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition ${
              unread > 0 ? "text-accent-300 hover:bg-white/15" : "text-white hover:bg-white/15"
            }`}
          >
            <svg viewBox="0 0 24 24" fill={unread > 0 ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.8} className="h-6 w-6" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0" />
            </svg>
            {unread > 0 && (
              <span className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white">
                {unread > 99 ? "99+" : unread}
              </span>
            )}
          </Link>

          {/* ชื่อ-สกุลผู้ใช้ที่เข้าสู่ระบบ + สิทธิ์ (จอมือถือซ่อน ดูได้ที่เมนูบัญชีของฉัน) */}
          <Link
            href="/account"
            title={`${user.name} · ${ROLE_LABEL[user.role]}`}
            className="hidden shrink-0 items-center gap-2.5 rounded-lg px-1.5 py-1 transition hover:bg-white/10 sm:flex"
          >
            <span className="max-w-56 text-right leading-tight">
              <span className="block truncate text-sm font-semibold text-white">{user.name}</span>
              <span className="block truncate text-xs text-accent-200">
                {ROLE_LABEL[user.role]}
                {department ? ` ${department.code}` : ""}
              </span>
            </span>
            <span
              aria-hidden="true"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-b from-accent-300 to-accent-500 text-header-from ring-2 ring-white/80"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-6 w-6">
                <circle cx="12" cy="8" r="4.2" />
                <path d="M3.8 20.5c0-4.3 3.7-7.2 8.2-7.2s8.2 2.9 8.2 7.2z" />
              </svg>
            </span>
          </Link>

          <form action={logoutAction}>
            <button
              type="submit"
              className="min-h-11 rounded-lg border border-white/60 px-3 py-2 text-sm font-medium text-white transition hover:bg-white/15"
            >
              ออกจากระบบ
            </button>
          </form>
        </div>
      </header>

      {viewYear && years.length > 0 && (
        <div
          className={`border-b print:hidden ${
            viewYear.isActive ? "border-accent-200 bg-accent-50/95" : "border-amber-200 bg-amber-50"
          }`}
        >
          <div className="mx-auto flex max-w-[120rem] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 lg:px-6">
            <YearPicker years={years} current={viewYear.year} />
            {!viewYear.isActive && (
              <p className="text-sm text-amber-900">
                กำลังดูข้อมูลปีบัญชี {viewYear.year}
                {activeYear !== null && ` · ปีปัจจุบันของระบบคือ ${activeYear}`}
              </p>
            )}
          </div>
        </div>
      )}

      {/* เมนูอยู่แถบซ้ายบนจอใหญ่ - จอเล็กซ่อนแถบนี้แล้วใช้ปุ่มเมนูบนหัวเว็บแทน */}
      <div className="mx-auto flex max-w-[120rem] gap-6 px-4 py-6 lg:px-6 print:block print:max-w-none print:p-0">
        <aside className="hidden w-64 shrink-0 md:block print:hidden">
          <SideNav links={links} />
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>

      {linePrompt && (
        <LinePromptDialog
          setupNeeded={linePrompt.setupNeeded}
          loginKey={linePrompt.loginKey}
          webhookUrl={appUrl("/api/line/webhook")}
          examples={lineNotificationExamples(user.role)}
          linked={linePrompt.linked}
          linkedAtLabel={linePrompt.linkedAt ? formatThaiDateTime(linePrompt.linkedAt) : null}
          code={linePrompt.code}
          codeExpiresLabel={linePrompt.codeExpiresAt ? formatThaiDateTime(linePrompt.codeExpiresAt) : null}
          basicId={lineBasicId()}
          addFriendUrl={lineAddFriendUrl()}
          qrUrl={lineAddFriendQr()}
        />
      )}
    </div>
  );
}
