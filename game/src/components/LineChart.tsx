"use client";
// ─── نمودار خطی SVG (WBS: MKT/UIF — نمایش سری‌های زمانی) ────────────────
import { fa, faNum } from "@/game/jalali";

export default function LineChart({ data, color, title, unit }: {
  data: number[]; color: string; title: string; unit?: string;
}) {
  const W = 340, H = 130, P = 26;
  if (data.length < 2) {
    return (
      <div className="flex h-[130px] items-center justify-center text-xs text-slate-500">
        داده‌های کافی برای نمودار نیست — چند ماه صبر کنید…
      </div>
    );
  }
  const min = Math.min(...data), max = Math.max(...data);
  const span = max - min || 1;
  const x = (i: number) => P + (i / (data.length - 1)) * (W - P - 8);
  const y = (v: number) => H - P / 2 - ((v - min) / span) * (H - P - 10);
  const path = data.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${path} L${x(data.length - 1)},${H - P / 2} L${x(0)},${H - P / 2} Z`;
  const last = data[data.length - 1];
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-xs font-bold" style={{ color }}>{title}</span>
        <span className="text-xs text-slate-300">{faNum(last, 1)}{unit ? ` ${unit}` : ""}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        <defs>
          <linearGradient id={`g-${color.replace("#", "")}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map(f => (
          <line key={f} x1={P} x2={W - 8} y1={H - P / 2 - f * (H - P - 10)} y2={H - P / 2 - f * (H - P - 10)}
            stroke="#334155" strokeWidth="0.5" strokeDasharray="3,3" />
        ))}
        <path d={area} fill={`url(#g-${color.replace("#", "")})`} />
        <path d={path} fill="none" stroke={color} strokeWidth="1.8" />
        <circle cx={x(data.length - 1)} cy={y(last)} r="3" fill={color} />
        <text x={P} y={10} fontSize="8" fill="#94a3b8">{faNum(max, 0)}</text>
        <text x={P} y={H - 4} fontSize="8" fill="#94a3b8">{faNum(min, 0)}</text>
      </svg>
    </div>
  );
}
