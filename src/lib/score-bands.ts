// ============================================================================
// สีของคะแนนผลการดำเนินงานตามช่วงคะแนน - ใช้ชุดเดียวทั้งระบบ ทุกสิทธิ์
// ============================================================================
// ตามคำอธิบายสีของตาราง "จัดอันดับคะแนนรวม MOU" (ส่วนกลางกำหนด 11 ธ.ค. 2569)
//   0.0 – 1.0 สีแดง · 1.1 – 2.0 สีส้ม · 2.1 – 3.0 สีเหลือง · 3.1 – 4.0 สีเขียวอ่อน · 4.1 – 5.0 สีเขียวเข้ม
// ค่าบนสุดของแต่ละช่วงนับรวมในช่วงนั้น (เช่น 3.000 = เหลือง, 3.001 = เขียวอ่อน)
// ใช้ได้ทั้งคะแนนรวมของส่วนงาน (ทศนิยม) และคะแนนรายตัวชี้วัด (ระดับ 1–5)
//
// เขียนชื่อคลาสเต็มๆ ไว้ในไฟล์นี้ (ไม่ต่อสตริง) เพื่อให้ Tailwind หาเจอตอนสร้าง CSS
// ============================================================================

export const SCORE_BAND_LIST = [
  {
    max: 1,
    label: "0.0 – 1.0",
    name: "สีแดง",
    hex: "#e5383b",
    bg: "bg-[#e5383b]",
    fill: "fill-[#e5383b]",
    stroke: "stroke-[#e5383b]",
    border: "border-l-[#e5383b]",
    chip: "bg-[#e5383b] text-white",
  },
  {
    max: 2,
    label: "1.1 – 2.0",
    name: "สีส้ม",
    hex: "#f97a42",
    bg: "bg-[#f97a42]",
    fill: "fill-[#f97a42]",
    stroke: "stroke-[#f97a42]",
    border: "border-l-[#f97a42]",
    chip: "bg-[#f97a42] text-slate-900",
  },
  {
    max: 3,
    label: "2.1 – 3.0",
    name: "สีเหลือง",
    hex: "#fbd347",
    bg: "bg-[#fbd347]",
    fill: "fill-[#fbd347]",
    stroke: "stroke-[#fbd347]",
    border: "border-l-[#fbd347]",
    chip: "bg-[#fbd347] text-slate-900",
  },
  {
    max: 4,
    label: "3.1 – 4.0",
    name: "สีเขียวอ่อน",
    hex: "#93cb67",
    bg: "bg-[#93cb67]",
    fill: "fill-[#93cb67]",
    stroke: "stroke-[#93cb67]",
    border: "border-l-[#93cb67]",
    chip: "bg-[#93cb67] text-slate-900",
  },
  {
    max: 5,
    label: "4.1 – 5.0",
    name: "สีเขียวเข้ม",
    hex: "#0e9f6e",
    bg: "bg-[#0e9f6e]",
    fill: "fill-[#0e9f6e]",
    stroke: "stroke-[#0e9f6e]",
    border: "border-l-[#0e9f6e]",
    chip: "bg-[#0e9f6e] text-white",
  },
] as const;

export type ScoreBand = (typeof SCORE_BAND_LIST)[number];

/** ลำดับช่วงคะแนน 0–4 (แดง → เขียวเข้ม) */
export function scoreBandIndexOf(score: number): number {
  const i = SCORE_BAND_LIST.findIndex((b) => score <= b.max);
  return i < 0 ? SCORE_BAND_LIST.length - 1 : i;
}

/** ช่วงคะแนนของค่านี้ - null = ยังไม่มีคะแนน */
export function scoreBand(score: number | null | undefined): ScoreBand | null {
  if (score === null || score === undefined || !Number.isFinite(score)) return null;
  return SCORE_BAND_LIST[scoreBandIndexOf(score)];
}

/** คลาสป้ายคะแนน (พื้นสีตามช่วง + สีตัวอักษรที่อ่านออก) - ยังไม่มีคะแนนเป็นสีเทา */
export function scoreChipClass(score: number | null | undefined): string {
  return scoreBand(score)?.chip ?? "bg-slate-100 text-slate-600";
}
