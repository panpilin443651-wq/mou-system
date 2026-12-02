// ============================================================================
// กราฟโดนัทและกราฟเส้น - SVG ล้วน เรนเดอร์ฝั่งเซิร์ฟเวอร์ ไม่ต้องโหลดไลบรารีกราฟ
// ============================================================================
// สีส่งเข้ามาเป็นคลาส Tailwind (fill-* / stroke-*) ธีมมืดจึงปรับสีให้เองผ่านตัวแปรสีชุดเดิม
// ทุกกราฟมีตัวเลขกำกับเป็นข้อความด้วยเสมอ ไม่ต้องอาศัยสีอย่างเดียว (คนตาบอดสีอ่านได้)
// กราฟแท่งรายส่วนงานใช้ YearScoreChart เดิมของหน้าภาพรวม (ตามแบบที่ส่วนกลางกำหนด)
// ============================================================================

export type DonutSegment = {
  label: string;
  value: number;
  /** คลาสสีพื้นของชิ้น เช่น "fill-emerald-600" */
  fill: string;
  /** คลาสสีของจุดในคำอธิบาย เช่น "bg-emerald-600" */
  dot: string;
};

export function DonutChart({
  segments,
  centerValue,
  centerLabel,
  ariaLabel,
}: {
  segments: DonutSegment[];
  centerValue: string;
  centerLabel: string;
  ariaLabel: string;
}) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const R = 42;
  const r = 27;
  let angle = -Math.PI / 2;

  const point = (rad: number, a: number) => [50 + rad * Math.cos(a), 50 + rad * Math.sin(a)];

  const paths = segments
    .filter((s) => s.value > 0)
    .map((s) => {
      const sweep = (s.value / total) * Math.PI * 2;
      // ชิ้นเดียวเต็มวง วาดด้วยเส้นโค้งเดียวไม่ได้ จึงลดลงนิดหน่อย
      const a0 = angle;
      const a1 = angle + Math.min(sweep, Math.PI * 2 - 0.0001);
      angle += sweep;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const [x0, y0] = point(R, a0);
      const [x1, y1] = point(R, a1);
      const [x2, y2] = point(r, a1);
      const [x3, y3] = point(r, a0);
      const d = `M${x0} ${y0} A${R} ${R} 0 ${large} 1 ${x1} ${y1} L${x2} ${y2} A${r} ${r} 0 ${large} 0 ${x3} ${y3} Z`;
      return { d, s };
    });

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      <svg viewBox="0 0 100 100" className="h-40 w-40 shrink-0" role="img" aria-label={ariaLabel}>
        {total === 0 ? (
          <circle cx="50" cy="50" r={(R + r) / 2} className="fill-none stroke-slate-200" strokeWidth={R - r} />
        ) : (
          paths.map(({ d, s }) => (
            <path key={s.label} d={d} className={`${s.fill} stroke-surface`} strokeWidth="0.8">
              <title>{`${s.label}: ${s.value}`}</title>
            </path>
          ))
        )}
        <text x="50" y="49" textAnchor="middle" className="fill-ink text-[15px] font-bold">
          {centerValue}
        </text>
        <text x="50" y="61" textAnchor="middle" className="fill-slate-500 text-[7px]">
          {centerLabel}
        </text>
      </svg>
      <ul className="w-full space-y-1.5 text-sm">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span className={`h-3 w-3 shrink-0 rounded-full ${s.dot}`} aria-hidden />
              {s.label}
            </span>
            <span className="font-semibold tabular-nums">
              {s.value.toLocaleString("th-TH")}
              <span className="ml-1 font-normal text-slate-500">
                ({total === 0 ? 0 : Math.round((s.value / total) * 100)}%)
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type LineSeries = {
  label: string;
  /** ค่าตามลำดับของ xLabels - null = ไม่มีข้อมูลจุดนั้น (เส้นขาด) */
  values: (number | null)[];
  /** คลาสสีเส้น เช่น "stroke-brand-600" */
  stroke: string;
  /** คลาสสีจุด เช่น "fill-brand-600" */
  fill: string;
  dot: string;
};

export function LineChart({
  xLabels,
  series,
  yMax = 5,
  threshold,
  ariaLabel,
}: {
  xLabels: string[];
  series: LineSeries[];
  yMax?: number;
  /** เส้นประแนวนอน เช่น เกณฑ์ผ่าน */
  threshold?: { value: number; label: string };
  ariaLabel: string;
}) {
  const W = 640;
  const H = 240;
  // ขอบซ้าย/ขวากว้างพอให้ป้ายแกนนอนตัวแรกและตัวสุดท้าย (จัดกึ่งกลางที่จุด) ไม่ถูกตัด
  const pad = { l: 48, r: 44, t: 14, b: 40 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (xLabels.length <= 1 ? iw / 2 : (i / (xLabels.length - 1)) * iw);
  const y = (v: number) => pad.t + ih - (Math.min(yMax, Math.max(0, v)) / yMax) * ih;
  const ticks = Array.from({ length: yMax + 1 }, (_, i) => i);

  return (
    <figure>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[30rem]" role="img" aria-label={ariaLabel}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="stroke-slate-200" strokeWidth="1" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-500 text-[11px]">
                {t}
              </text>
            </g>
          ))}
          {threshold && (
            <g>
              <line
                x1={pad.l}
                x2={W - pad.r}
                y1={y(threshold.value)}
                y2={y(threshold.value)}
                className="stroke-red-500"
                strokeWidth="1.2"
                strokeDasharray="5 4"
              />
              <text x={W - pad.r} y={y(threshold.value) - 5} textAnchor="end" className="fill-red-700 text-[11px]">
                {threshold.label}
              </text>
            </g>
          )}
          {xLabels.map((l, i) => (
            <text key={l} x={x(i)} y={H - pad.b + 18} textAnchor="middle" className="fill-slate-600 text-[11px]">
              {l}
            </text>
          ))}
          {series.map((s) => {
            // เส้นขาดตรงจุดที่ไม่มีข้อมูล ไม่ลากข้ามไปให้ดูเหมือนมีค่า
            const segs: string[] = [];
            let cur = "";
            s.values.forEach((v, i) => {
              if (v === null) {
                if (cur) segs.push(cur);
                cur = "";
              } else cur += `${cur ? "L" : "M"}${x(i)} ${y(v)} `;
            });
            if (cur) segs.push(cur);
            return (
              <g key={s.label}>
                {segs.map((d) => (
                  <path key={d} d={d} className={`fill-none ${s.stroke}`} strokeWidth="2.5" strokeLinejoin="round" />
                ))}
                {s.values.map((v, i) =>
                  v === null ? null : (
                    <g key={i}>
                      <circle cx={x(i)} cy={y(v)} r="4" className={`${s.fill} stroke-surface`} strokeWidth="1.5">
                        <title>{`${s.label} ${xLabels[i]}: ${v.toFixed(3)}`}</title>
                      </circle>
                      <text x={x(i)} y={y(v) - 9} textAnchor="middle" className="fill-slate-700 text-[10px] tabular-nums">
                        {v.toFixed(2)}
                      </text>
                    </g>
                  )
                )}
              </g>
            );
          })}
        </svg>
      </div>
      {series.length > 1 && (
        <figcaption className="mt-2 flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm">
          {series.map((s) => (
            <span key={s.label} className="inline-flex items-center gap-2">
              <span className={`h-1 w-5 rounded ${s.dot}`} aria-hidden />
              {s.label}
            </span>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

/** ชุดสีของเส้นแยกตามปี ใช้วนตามลำดับ */
export const SERIES_COLORS = [
  { stroke: "stroke-brand-600", fill: "fill-brand-600", dot: "bg-brand-600" },
  { stroke: "stroke-accent-500", fill: "fill-accent-500", dot: "bg-accent-500" },
  { stroke: "stroke-sky-600", fill: "fill-sky-600", dot: "bg-sky-600" },
  { stroke: "stroke-fuchsia-600", fill: "fill-fuchsia-600", dot: "bg-fuchsia-600" },
] as const;
