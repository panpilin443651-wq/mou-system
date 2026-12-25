import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { homePath, ROLE_BADGE } from "@/lib/permissions";
import { isDemoLoginEnabled } from "@/auth";
import { demoLoginAction } from "@/actions/auth";
import { db } from "@/lib/db";
import { Logo } from "@/components/logo";
import { LoginForm } from "./login-form";

// ต้องอ่านสวิตช์โหมดจำลองสิทธิ์และรายชื่อผู้ใช้ใหม่ทุกครั้ง ห้ามเก็บหน้าไว้ล่วงหน้า
export const dynamic = "force-dynamic";

/** รายชื่อผู้ใช้ให้เลือกในโหมดจำลองสิทธิ์ - ผู้ดูแลระบบอยู่ท้ายสุดตามรูปแบบที่ใช้ทดลอง */
async function demoUsers() {
  const users = await db.user.findMany({
    where: { isActive: true },
    select: {
      id: true,
      name: true,
      role: true,
      department: { select: { code: true, sortOrder: true } },
    },
    orderBy: { name: "asc" },
  });

  const roleOrder = { DEPT_USER: 0, DEPT_HEAD: 1, EXECUTIVE: 2, ADMIN: 3 } as const;
  return users.sort(
    (a, b) =>
      roleOrder[a.role] - roleOrder[b.role] ||
      (a.department?.sortOrder ?? 0) - (b.department?.sortOrder ?? 0)
  );
}

/** หน้าเลือกผู้ใช้ของโหมดจำลองสิทธิ์ แทนฟอร์มอีเมล-รหัสผ่าน */
async function DemoLogin() {
  const users = await demoUsers();

  return (
    <div className="flex min-h-screen justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-3xl">
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-surface shadow-sm">
          <div className="border-b border-slate-200 bg-brand-50 px-5 py-3">
            <h1 className="font-semibold text-brand-ink">เข้าสู่ระบบ</h1>
          </div>

          <div className="px-5 py-6">
            <Logo variant="full" size={120} className="mx-auto mb-5 h-28 w-28" />

            <p className="mb-4 text-sm text-slate-600">
              เลือกผู้ใช้เพื่อเข้าใช้งานระบบ (รอบนี้เป็นการจำลองสิทธิ์
              ยังไม่ได้เชื่อมต่อระบบยืนยันตัวตนขององค์กร)
            </p>

            {users.length === 0 ? (
              <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
                ยังไม่มีบัญชีผู้ใช้ที่เปิดใช้งานอยู่
              </p>
            ) : (
              <ul className="space-y-2">
                {users.map((u) => (
                  <li key={u.id}>
                    {/* ฟอร์มแยกต่อคน ปุ่มทั้งแถวจึงกดได้ และใช้ได้แม้ JavaScript ยังโหลดไม่เสร็จ */}
                    <form action={demoLoginAction}>
                      <input type="hidden" name="userId" value={u.id} />
                      <button
                        type="submit"
                        className="flex min-h-12 w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-slate-200 bg-surface px-4 py-3 text-left transition hover:border-brand-600 hover:bg-brand-50 focus:outline-none focus:ring-2 focus:ring-brand-600"
                      >
                        <span className="font-semibold text-slate-900">{u.name}</span>
                        <span className="rounded bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-ink">
                          {ROLE_BADGE[u.role]}
                        </span>
                        <span className="ml-auto text-sm text-slate-500">
                          {u.department?.code ?? ""}
                        </span>
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export const metadata = { title: "เข้าสู่ระบบ | ระบบรายงานผลการดำเนินงานตามบันทึกข้อตกลงของส่วนงานและหน่วยงานที่ไม่สังกัดส่วนงาน" };

export default async function LoginPage() {
  // ถ้า login อยู่แล้วก็ไม่ต้องเห็นหน้านี้อีก
  const user = await getCurrentUser();
  if (user) redirect(homePath(user));

  if (isDemoLoginEnabled()) return <DemoLogin />;

  return (
    // พื้นหลังเป็นภาพสวนยางพารา-ภูเขาโทนเขียว-ทอง (public/login-bg.jpg ตัดจากภาพต้นแบบ "หน้าระบบ MOU.png")
    // ตำแหน่งข้อความและการ์ดบนจอกว้างวางตามสัดส่วนของภาพต้นแบบ ใช้หน่วย vw จึงคงที่เมื่อย่อ-ขยายหน้าจอ
    // สีในหน้านี้กำหนดเป็นค่าตายตัว ไม่ใช้ token ของธีม เพราะพื้นหลังเป็นภาพถ่ายเดิมเสมอแม้เปิดโหมดมืด
    <div
      className="relative isolate flex min-h-screen flex-col overflow-hidden bg-cover bg-[position:20%_center] lg:bg-center"
      style={{
        backgroundImage:
          "url(/login-bg.jpg), linear-gradient(180deg, #e9ecd6 0%, #b9cf9a 45%, #4f8a3c 75%, #0d4a22 100%)",
      }}
    >
      <main className="flex w-full flex-1 flex-col items-center justify-center gap-8 px-4 py-10 lg:flex-row lg:justify-between lg:gap-10 lg:py-12 lg:pl-[15vw] lg:pr-[10vw]">
        {/* ฝั่งซ้าย: ชื่อระบบ จอเล็กมีพื้นขาวโปร่งให้อ่านออก จอกว้างวางบนหมอกขาวในภาพ */}
        <section className="w-full max-w-xl rounded-3xl bg-white/60 px-6 py-7 backdrop-blur-sm sm:px-10 lg:max-w-none lg:flex-1 lg:-translate-y-[4.5vh] lg:bg-transparent lg:p-0 lg:backdrop-blur-none">
          <MouWordmark />
          <h1 className="mt-6 text-xl font-bold leading-snug text-[#0a3c18] sm:text-3xl lg:mt-[2.6vw] lg:text-[clamp(1.5rem,2.1vw,2.4rem)]">
            ระบบรายงานผลตามบันทึกข้อตกลง
          </h1>
          <p className="mt-3 text-base leading-relaxed text-[#1c241c] sm:text-xl lg:mt-[1.2vw] lg:text-[clamp(1.05rem,1.55vw,1.7rem)]">
            การประเมินผลการดำเนินงานของส่วนงาน
            <br />
            และหน่วยงานที่ไม่สังกัดส่วนงาน
          </p>
        </section>

        {/* ฝั่งขวา: การ์ดเข้าสู่ระบบสีครีม ขอบทอง */}
        <section className="w-full max-w-md shrink-0 rounded-3xl border-2 border-[#d9ad4f] bg-gradient-to-b from-[#fdfaf1] to-[#f7f1dc] px-6 py-8 text-[#1c241c] shadow-[inset_0_0_0_3px_rgba(255,255,255,0.75),0_24px_60px_-16px_rgba(6,40,18,0.55)] sm:px-10 sm:py-10 lg:w-[33vw] lg:min-w-[420px] lg:max-w-[600px] lg:flex lg:min-h-[35.3vw] lg:flex-col lg:justify-center lg:px-[2.9vw] lg:py-[2.4vw]">
          <div className="mb-7 flex items-center gap-5 lg:mb-[2.6vw] lg:pl-[1.5vw]">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#0b3d1c] text-white shadow-md sm:h-[4.75rem] sm:w-[4.75rem]">
              <svg viewBox="0 0 24 24" className="h-8 w-8 sm:h-10 sm:w-10" fill="currentColor" aria-hidden>
                <circle cx="12" cy="7.5" r="4.5" />
                <path d="M3 21c0-4.4 4-7.5 9-7.5s9 3.1 9 7.5z" />
              </svg>
            </span>
            <div>
              <h2 className="text-2xl font-bold text-[#09411f] sm:text-[2.1rem]">เข้าสู่ระบบ</h2>
              <p className="mt-1 text-sm text-[#3a4636]">กรุณากรอกข้อมูลเพื่อเข้าใช้งานระบบ</p>
            </div>
          </div>

          <LoginForm />

          <p className="mt-8 border-t border-[#e3d7b6] pt-6 lg:mt-[2.4vw] lg:pt-[2.2vw] text-center text-sm text-[#2a2f28]">
            © สงวนลิขสิทธิ์ โดย การยางแห่งประเทศไทย
          </p>
        </section>
      </main>
    </div>
  );
}

/** ตัวอักษร MOU สีเขียวเข้ม มีเส้นโค้งสีทองพาดด้านบนขวาและเส้นทองขีดใต้ */
function MouWordmark() {
  return (
    <div className="flex flex-wrap items-center gap-x-[1.4vw] lg:flex-nowrap gap-y-2">
      <div className="relative inline-block pb-2 lg:pb-[0.6vw]">
        <svg viewBox="0 0 200 60" className="absolute -right-[18%] -top-[22%] h-[45%] w-[85%]" fill="none" aria-hidden>
          <defs>
            <linearGradient id="mou-gold" x1="0" x2="1">
              <stop offset="0" stopColor="#f5b81f" stopOpacity="0" />
              <stop offset="0.45" stopColor="#e0a00b" />
              <stop offset="1" stopColor="#fdd34d" />
            </linearGradient>
          </defs>
          <path d="M10 52 C 70 6, 160 -2, 196 34 C 165 14, 95 14, 18 56 Z" fill="url(#mou-gold)" />
        </svg>
        <span className="relative block text-7xl font-extrabold leading-none tracking-tight text-[#063d1c] sm:text-8xl lg:text-[clamp(4.5rem,6.9vw,8rem)]">
          MOU
        </span>
        <span className="absolute inset-x-0 bottom-0 h-1 rounded-full bg-gradient-to-r from-[#b98a1e] via-[#e3b34a] to-[#f6e3a6] lg:h-[0.3vw]" />
      </div>
      <div className="text-base font-semibold leading-snug text-[#0f4a24] sm:text-xl lg:text-[clamp(1rem,1.38vw,1.55rem)]">
        <span className="block">PERFORMANCE AGREEMENT</span>
        <span className="block">Management System</span>
      </div>
    </div>
  );
}
