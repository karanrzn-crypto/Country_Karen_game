"use client";
// ─── نمودار کندل OHLC بازار جهانی (WBS: MKT — قیمت‌های ماهانه) ────────────
import type { Candle } from "@/game/types";
import { faNum } from "@/game/jalali";

const UP = "#34d399", DOWN = "#f87171";

export default function CandleChart({ candles, title }: { candles: Candle[]; title: string }) {
  const data = candles.slice(-24);
  if (data.length < 2) {
    return (
      <div className="flex h-[130px] items-center justify-center text-xs text-slate-500">
        داده‌های کافی برای نمودار نیست…
      </div>
    );
  }
  const W = 340, H = 140, PT = 16, PB = 14;
  const min = Math.min(...data.map(c => c.l)), max = Math.max(...data.map(c => c.h));
  const span = max - min || 1;
  const y = (v: number) => PT + (1 - (v - min) / span) * (H - PT - PB);
  const bw = (W - 8) / data.length;
  const last = data[data.length - 1];
  const chg = ((last.c - last.o) / last.o) * 100;
  const col = last.c >= last.o ? UP : DOWN;

  return (
    <div dir="ltr">
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-xs font-bold" style={{ color: col }}>{title}</span>
        <span className="text-xs">
          <b style={{ color: col }}>{faNum(last.c, 1)}</b>
          <span className="ms-1 text-[10px]" style={{ color: chg >= 0 ? UP : DOWN }}>
            {chg >= 0 ? "▲" : "▼"} {faNum(Math.abs(chg), 1)}٪
          </span>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {/* خط قیمت آخر */}
        <line x1="4" x2={W - 4} y1={y(last.c)} y2={y(last.c)} stroke={col} strokeWidth="0.6" strokeDasharray="4,3" opacity="0.7" />
        {data.map((c, i) => {
          const x = 6 + i * bw + bw / 2;
          const up = c.c >= c.o;
          const color = up ? UP : DOWN;
          const top = y(Math.max(c.o, c.c));
          const bot = y(Math.min(c.o, c.c));
          const h = Math.max(1.2, bot - top);
          return (
            <g key={i}>
              <line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth="0.8" />
              <rect x={x - bw * 0.3} y={top} width={bw * 0.6} height={h} fill={color} opacity={i === data.length - 1 ? 1 : 0.85} />
            </g>
          );
        })}
        <text x="4" y="10" fontSize="8" fill="#94a3b8">{faNum(max, 0)}</text>
        <text x="4" y={H - 3} fontSize="8" fill="#94a3b8">{faNum(min, 0)}</text>
        <text x={W - 4} y={y(last.c) - 3} fontSize="8" fill={col} textAnchor="end">{faNum(last.c, 0)}</text>
      </svg>
    </div>
  );
}
