import Link from "next/link";

// หน้าไม่พบข้อมูล - ใช้ทั้งกรณีไม่มีจริง และกรณีไม่มีสิทธิ์ดูข้อมูลของส่วนงานอื่น
// ตั้งใจใช้ข้อความเดียวกันทั้งสองกรณี เพื่อไม่บอกใบ้ว่าข้อมูลของส่วนงานนั้นมีอยู่

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-surface p-6 text-center shadow-sm sm:p-8">
      <p className="text-4xl font-bold text-slate-300">404</p>
      <h1 className="mt-2 text-lg font-bold">ไม่พบข้อมูลที่ต้องการ</h1>
      <p className="mt-2 text-sm text-slate-600">
        ข้อมูลนี้อาจไม่มีอยู่ ถูกยกเลิกไปแล้ว หรืออยู่นอกขอบเขตสิทธิ์การเข้าถึงของบัญชีนี้
      </p>
      <Link
        href="/"
        className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-5 text-sm font-medium text-white transition hover:bg-brand-800"
      >
        กลับหน้าแรก
      </Link>
    </div>
  );
}
