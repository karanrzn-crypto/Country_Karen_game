"use client";
// ─── نقشهٔ جهان (WBS: GEO — رندر نقشهٔ واقعی، انتخاب کشور) ────────────────
import { useEffect, useRef, useState, useCallback } from "react";
import type { GameState } from "@/game/types";
import { GOV_COLOR } from "@/game/types";
import { relGet } from "@/game/engine";

interface Feature { i: string; n: string; c: number[][][][]; }
let cached: Feature[] | null = null;

const W = 1000, H = 500;
const px = (lon: number) => ((lon + 180) / 360) * W;
const py = (lat: number) => ((90 - lat) / 180) * H;

function ringPath(ring: number[][]): string {
  let d = "";
  for (let k = 0; k < ring.length; k++) {
    const x = px(ring[k][0]).toFixed(1), y = py(ring[k][1]).toFixed(1);
    d += (k === 0 ? "M" : "L") + x + " " + y + " ";
  }
  return d + "Z";
}

export default function MapView({ state, onPick, onHover }: {
  state: GameState;
  onPick: (iso: string) => void;
  onHover?: (iso: string | null, x: number, y: number) => void;
}) {
  const [feats, setFeats] = useState<Feature[]>(cached ?? []);
  const [vb, setVb] = useState({ x: 0, y: 0, w: W, h: H });
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; vb: typeof vb } | null>(null);

  useEffect(() => {
    if (cached) return;
    fetch("/world.json").then(r => r.json()).then((d: Feature[]) => { cached = d; setFeats(d); });
  }, []);

  const fill = useCallback((iso: string): string => {
    const c = state.countries[iso];
    if (!c) return "#9aa2ad";
    if (iso === state.playerIso) return "#2fbf71";
    if (state.mapMode === "relations") {
      const r = relGet(state, state.playerIso, iso);
      if (c.atWar.includes(state.playerIso)) return "#c0392b";
      if (r > 40) return "#58b368";
      if (r > 10) return "#7ba05b";
      if (r < -40) return "#c0392b";
      if (r < -10) return "#b0806a";
      return "#8a8f98";
    }
    if (c.atWar.includes(state.playerIso)) return "#c0392b";
    return GOV_COLOR[c.govt];
  }, [state]);

  const toWorld = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const r = svg.getBoundingClientRect();
    const cx = vb.x + ((e.clientX - r.left) / r.width) * vb.w;
    const cy = vb.y + ((e.clientY - r.top) / r.height) * vb.h;
    return { cx, cy };
  };

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const { cx, cy } = toWorld(e);
    const k = e.deltaY > 0 ? 1.18 : 1 / 1.18;
    let w = vb.w * k, h = vb.h * k;
    w = Math.max(60, Math.min(W, w)); h = w * (H / W);
    const x = Math.max(0, Math.min(W - w, cx - (cx - vb.x) * (w / vb.w)));
    const y = Math.max(0, Math.min(H - h, cy - (cy - vb.y) * (h / vb.h)));
    setVb({ x, y, w, h });
  };

  const onDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, vb };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !svgRef.current) return;
    const r = svgRef.current.getBoundingClientRect();
    const dx = ((e.clientX - drag.current.x) / r.width) * drag.current.vb.w;
    const dy = ((e.clientY - drag.current.y) / r.height) * drag.current.vb.h;
    let x = drag.current.vb.x - dx, y = drag.current.vb.y - dy;
    x = Math.max(0, Math.min(W - drag.current.vb.w, x));
    y = Math.max(0, Math.min(H - drag.current.vb.h, y));
    setVb({ ...drag.current.vb, x, y });
  };
  const onUp = () => { drag.current = null; };

  return (
    <div className="relative h-full w-full overflow-hidden rounded-xl border border-slate-700 bg-[#0d1626]">
      <svg
        ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        className="h-full w-full cursor-grab active:cursor-grabbing touch-none"
        onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}
      >
        <defs>
          <filter id="glow"><feDropShadow dx="0" dy="0" stdDeviation="3" floodColor="#ffd700" /></filter>
        </defs>
        {feats.map(f => (
          <path
            key={f.i}
            d={f.c.map(poly => poly.map(ringPath).join(" ")).join(" ")}
            fill={fill(f.i)}
            fillRule="evenodd"
            stroke={f.i === state.sel ? "#ffffff" : f.i === state.playerIso ? "#ffd700" : "#0d1626"}
            strokeWidth={f.i === state.sel ? 1.4 : f.i === state.playerIso ? 1.2 : 0.4}
            vectorEffect="non-scaling-stroke"
            filter={f.i === state.playerIso ? "url(#glow)" : undefined}
            className="cursor-pointer transition-[filter] hover:brightness-125"
            onClick={() => { if (!drag.current) onPick(f.i); }}
            onMouseEnter={(e) => onHover?.(f.i, e.clientX, e.clientY)}
            onMouseLeave={() => onHover?.(null, 0, 0)}
          />
        ))}
      </svg>
      {feats.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center text-slate-400">در حال بارگذاری نقشه…</div>
      )}
      <div className="pointer-events-none absolute bottom-2 left-2 rounded-lg bg-black/60 px-3 py-1.5 text-[11px] text-slate-200 backdrop-blur">
        {state.mapMode === "political"
          ? <span className="flex items-center gap-3">
              <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: GOV_COLOR.democracy }} />دموکراسی
              <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: GOV_COLOR.hybrid }} />ترکیبی
              <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: GOV_COLOR.authoritarian }} />اقتدارگرا
              <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: GOV_COLOR.monarchy }} />پادشاهی
              <i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#c0392b]" />در جنگ با شما
              <i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#2fbf71]" />کشور شما
            </span>
          : <span className="flex items-center gap-3">
              <i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#58b368]" />دوست
              <i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#8a8f98]" />بی‌طرف
              <i className="inline-block h-2.5 w-2.5 rounded-sm bg-[#c0392b]" />دشمن/جنگ
            </span>}
      </div>
      <div className="pointer-events-none absolute bottom-2 right-2 rounded-lg bg-black/60 px-3 py-1.5 text-[11px] text-slate-300 backdrop-blur">
        اسکرول: بزرگ‌نمایی · درگ: جابه‌جایی · کلیک روی کشور: انتخاب
      </div>
    </div>
  );
}
