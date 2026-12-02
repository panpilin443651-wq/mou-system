"use client";

import Link from "next/link";
import { useEffect } from "react";

// หน้าเมื่อเกิดข้อผิดพลาด (เช่น ต่อฐานข้อมูลไม่ได้ชั่วคราว) - แทนหน้าขาวหรือข้อความภาษาอังกฤษของ Next.js
// วางที่ระดับกลุ่ม (main) แถบเมนูจึงยังอยู่ ผู้ใช้ลองใหม่หรือไปหน้าอื่นได้
// ไม่แสดงรายละเอียดทางเทคนิคให้ผู้ใช้ แสดงเฉพาะรหัสอ้างอิง (digest) ไว้แจ้งผู้ดูแลระบบ
// รายละเอียดจริงอยู่ใน log ของเซิร์ฟเวอร์ (Vercel) ค้นด้วยรหัสเดียวกันได้

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="mx-auto max-w-xl rounded-xl border border-red-200 bg-surface p-6 text-center shadow-sm sm:p-8">
      <p className="text-4xl" aria-hidden>
        ⚠
      </p>
      <h1 className="mt-2 text-lg font-bold">ไม่สามารถแสดงข้อมูลได้ในขณะนี้</h1>
      <p className="mt-2 text-sm text-slate-600">
        ระบบขัดข้องระหว่างดึงข้อมูล อาจเกิดจากการเชื่อมต่อฐานข้อมูลชั่วคราว ข้อมูลที่บันทึกไว้แล้วไม่สูญหาย
        กรุณาลองใหม่อีกครั้ง หากยังไม่ได้ ให้แจ้งผู้ดูแลระบบพร้อมรหัสอ้างอิงด้านล่าง
      </p>
      {error.digest && (
        <p className="mt-3 text-xs text-slate-500">
          รหัสอ้างอิง: <code className="rounded bg-slate-100 px-1.5 py-0.5">{error.digest}</code>
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-5 text-sm font-medium text-white transition hover:bg-brand-800"
        >
          ลองใหม่
        </button>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 px-5 text-sm font-medium transition hover:bg-slate-50"
        >
          กลับหน้าแรก
        </Link>
      </div>
    </div>
  );
}
