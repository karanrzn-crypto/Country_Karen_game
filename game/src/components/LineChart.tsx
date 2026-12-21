"use client";
// ─── نمودار خطی SVG (WBS: MKT/UIF) — محور پایدار با گام‌های «خوش‌خوان» ────
// مشکل قبلی: min/max محور هر ماه جابه‌جا می‌شد و کل منحنی می‌پرید.
// راه‌حل: گرد کردن کف/سقف به مضرب گام‌های 1/2/5×10^k + پنجرهٔ ۶۰ ماهه + خطوط راهنمای عددی.
import { fa, faNum } from "@/game/jalali";

const niceStep = (range: number): number => {
  if (!(range > 0) || !isFinite(range)) return 1;
  const pow = Math.pow(10, Math.floor(Math.log10(range / 4)));
  const d = range / 4 / pow;
  return (d <= 1 ? 1 : d <= 2 ? 2 : d <= 5 ? 5 : 10) * pow;
};

export default function LineChart({ data, color, title, unit, maxPoints = 60 }: {
  data: number[]; color: string; title: string; unit?: string; maxPoints?: number;
}) {
  const W = 340, H = 140, P = 30;
  if (data.length < 2) {
    return (
      <div className="flex h-[130px] items-center justify-center rounded-xl border border-dashed border-slate-700/60 text-xs text-slate-500">
        📉 نمودار پس از ۲ ماه داده می‌گیرد — زمان را ▶ کنید
      </div>
    );
  }
  const d = data.length > maxPoints ? data.slice(-maxPoints) : data.slice();
  const rawMin = Math.min(...d), rawMax = Math.max(...d);
  let min = rawMin, max = rawMax;
  if (max - min < 1e-9) { min -= 1; max += 1; }
  const pad = (max - min) * 0.12;
  const step = niceStep(max - min + pad * 2);
  const lo = Math.floor((min - pad) / step) * step;
  const hi = Math.ceil((max + pad) / step) * step;
  const x = (i: number) => P + (i / (d.length - 1)) * (W - P - 8);
  const y = (v: number) => H - P / 2 - ((v - lo) / (hi - lo)) * (H - P - 12);
  const path = d.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${path} L${x(d.length - 1)},${H - P / 2} L${x(0)},${H - P / 2} Z`;
  const last = d[d.length - 1];
  const first = d[0];
  const deltaPct = first !== 0 ? ((last - first) / Math.abs(first)) * 100 : 0;
  // خطوط راهنما (حداکثر ۵)
  const lines: number[] = [];
  for (let v = lo; v <= hi + step * 0.01 && lines.length < 6; v += step) lines.push(+v.toFixed(10));
  const gid = `g-${color.replace("#", "")}`;
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-xs font-bold" style={{ color }}>{title}</span>
        <span className="text-xs text-slate-300">
          {faNum(last, 1)}{unit ? ` ${unit}` : ""}
          <span className={`ms-1 text-[10px] ${deltaPct >= 0 ? "text-green-400" : "text-red-400"}`}>
            ({deltaPct >= 0 ? "▲" : "▼"}{fa(Math.abs(deltaPct), 1)}٪)
          </span>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {lines.map((v, i) => (
          <g key={i}>
            <line x1={P} x2={W - 8} y1={y(v)} y2={y(v)} stroke="#334155" strokeWidth="0.5" strokeDasharray={Math.abs(v) < 1e-12 ? "" : "3,3"} />
            <text x={P - 3} y={y(v) + 2.5} fontSize="7.5" fill="#94a3b8" textAnchor="end">{faNum(v, 0)}</text>
          </g>
        ))}
        <path d={area} fill={`url(#${gid})`} />
        <path d={path} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
        <circle cx={x(d.length - 1)} cy={y(last)} r="3" fill={color} />
        <text x={W - 8} y={H - 3} fontSize="7.5" fill="#64748b" textAnchor="end">
          {fa(d.length, 0)} ماه اخیر
        </text>
      </svg>
    </div>
  );
}
