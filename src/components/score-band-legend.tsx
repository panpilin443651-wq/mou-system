import { SCORE_BAND_LIST, scoreChipClass } from "@/lib/score-bands";

/** ตัวเลขคะแนนในป้ายสีตามช่วงคะแนน - ยังไม่มีคะแนนแสดง "–" */
export function ScoreChip({ score, digits = 3 }: { score: number | null | undefined; digits?: number }) {
  if (score === null || score === undefined) return <span className="font-normal text-slate-400">–</span>;
  return <span className={`inline-block rounded px-2 py-0.5 ${scoreChipClass(score)}`}>{score.toFixed(digits)}</span>;
}

// คำอธิบายสีของคะแนนผลการดำเนินงาน (5 ช่วง) - วางใกล้ตารางที่ใช้สีคะแนน
export function ScoreBandLegend({ className = "" }: { className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 ${className}`} aria-label="คำอธิบายสีคะแนน">
      {SCORE_BAND_LIST.map((b) => (
        <li key={b.label} className="inline-flex items-center gap-1.5">
          <span className={`h-2.5 w-2.5 rounded-sm ${b.bg}`} aria-hidden />
          {b.label} ({b.name})
        </li>
      ))}
    </ul>
  );
}
