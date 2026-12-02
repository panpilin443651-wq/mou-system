// หน้าระหว่างโหลด - แสดงทันทีที่กดเปลี่ยนหน้า ระหว่างที่เซิร์ฟเวอร์ดึงข้อมูลและคำนวณคะแนน
// วางเฉพาะหน้าติดตามผลที่คำนวณหนัก (ไม่วางระดับกลุ่ม เพราะ loading ทำให้หน้าเดิมที่เรียก notFound()
// ตอบสถานะ 200 แทน 404 - ไม่ต้องการเปลี่ยนพฤติกรรมของหน้าเดิม) แถบเมนูยังอยู่ระหว่างโหลด
// โครงเป็นการ์ดตัวเลข + กล่องเนื้อหา ใกล้เคียงหน้าส่วนใหญ่ของระบบ หน้าจะไม่กระโดดตอนข้อมูลมาถึง

export default function Loading() {
  return (
    <div className="space-y-6" role="status" aria-live="polite">
      <span className="sr-only">กำลังโหลดข้อมูล...</span>
      <div className="space-y-2" aria-hidden>
        <div className="h-7 w-72 max-w-full animate-pulse rounded-lg bg-slate-200" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-slate-200/80" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-xl border border-slate-200 bg-surface p-4 shadow-sm">
            <div className="h-3 w-24 rounded bg-slate-200" />
            <div className="mt-3 h-7 w-16 rounded bg-slate-200" />
            <div className="mt-3 h-3 w-32 rounded bg-slate-100" />
          </div>
        ))}
      </div>
      <div className="animate-pulse rounded-xl border border-slate-200 bg-surface p-5 shadow-sm" aria-hidden>
        <div className="h-4 w-48 rounded bg-slate-200" />
        <div className="mt-5 space-y-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-4 rounded bg-slate-100" style={{ width: `${95 - i * 7}%` }} />
          ))}
        </div>
      </div>
      <p className="text-center text-sm text-slate-500" aria-hidden>
        กำลังโหลดข้อมูล...
      </p>
    </div>
  );
}
