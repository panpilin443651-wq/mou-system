"use client";

import ErrorPage from "./(main)/error";

// ข้อผิดพลาดที่เกิดนอกกลุ่ม (main) - เช่น หน้าเข้าสู่ระบบ หรือ layout ของกลุ่ม (main) เอง
// (layout ดึงข้อมูลผู้ใช้จากฐานข้อมูลก่อนทุกหน้า ถ้าฐานข้อมูลล่ม ข้อผิดพลาดจะมาจบที่นี่)
// ใช้การ์ดชุดเดียวกับ (main)/error.tsx แต่เพิ่มระยะขอบ เพราะระดับนี้ไม่มีแถบเมนูและกรอบหน้าครอบให้

export default function RootError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="min-h-screen bg-page px-4 py-16">
      <ErrorPage {...props} />
    </main>
  );
}
