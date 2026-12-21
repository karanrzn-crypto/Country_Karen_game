"use client";
// ─── نمودار کندل OHLC بازار جهانی + نوار حجم (WBS: MKT — MKT-FE10-TK056) ────
// حجم هر کندل = مجموع مقدار معاملات اجراشدهٔ همان دوره (نه دلار).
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
  const W = 340, H = 148, PT = 14, PB = 10, VH = 26; // VH: ارتفاع نوار حجم
  const priceH = H - PT - PB - VH;
  const min = Math.min(...data.map(c => c.l)), max = Math.max(...data.map(c => c.h));
  const span = max - min || 1;
  const y = (v: number) => PT + (1 - (v - min) / span) * priceH;
  const bw = (W - 8) / data.length;
  const last = data[data.length - 1];
  const chg = ((last.c - last.o) / last.o) * 100;
  const col = last.c >= last.o ? UP : DOWN;
  const vmax = Math.max(...data.map(c => c.v), 0.001);
  const vy = (v: number) => H - PB - (v / vmax) * VH; // ارتفاع میلهٔ حجم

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
        {/* جداکنندهٔ ناحیهٔ حجم */}
        <line x1="0" x2={W} y1={H - PB - VH} y2={H - PB - VH} stroke="#334155" strokeWidth="0.5" strokeDasharray="2,3" />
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
              {/* نوار حجم (MKT-FE10) */}
              <rect x={x - bw * 0.3} y={vy(c.v)} width={bw * 0.6} height={Math.max(0.5, H - PB - vy(c.v))} fill="#38bdf8" opacity={i === data.length - 1 ? 0.55 : 0.3} />
            </g>
          );
        })}
        <text x="4" y="10" fontSize="8" fill="#94a3b8">{faNum(max, 0)}</text>
        <text x="4" y={PT + priceH - 1} fontSize="8" fill="#94a3b8">{faNum(min, 0)}</text>
        <text x={W - 4} y={y(last.c) - 3} fontSize="8" fill={col} textAnchor="end">{faNum(last.c, 0)}</text>
        <text x={W - 4} y={H - 2} fontSize="7" fill="#38bdf8" textAnchor="end">حجم: {faNum(last.v, 0)}</text>
      </svg>
    </div>
  );
}
