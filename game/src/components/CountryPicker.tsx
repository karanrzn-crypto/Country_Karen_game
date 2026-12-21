"use client";
// ─── صفحهٔ آغاز سینمایی v2 (UIF — بازطراحی کامل انتخاب کشور) ─────────────────
// به‌جای لیست تختِ کارت (که شبیه جدول رتبه‌بندی شده بود):
// نقشهٔ واقعی زمین تمام‌صفحه + منوی اصلی + انتخاب کشور روی خودِ نقشه
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { COUNTRY_ROWS } from "@/game/data";
import { GOV_FA, REGION_FA, RES_FA } from "@/game/types";
import type { GovType } from "@/game/types";
import { difficulty } from "@/game/engine";
import { fa, faNum } from "@/game/jalali";
import StartupSelfTest from "./StartupSelfTest";

const flag = (iso2: string) =>
  iso2.length === 2 ? String.fromCodePoint(...[...iso2.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : "🏳";

const DIFF_LABEL = ["", "آسان", "نرمال", "چالشی", "سخت", "بسیار سخت"];
const DIFF_COLOR = ["", "#34d399", "#a3e635", "#fbbf24", "#fb923c", "#f87171"];

interface Row { iso: string; iso2: string; name: string; region: string; pop: number; gdpPc: number; govt: GovType; army: number; res: string[]; gdp: number; }
const ROWS: Row[] = COUNTRY_ROWS.map(r => ({
  iso: r[0], iso2: r[1], name: r[2], region: r[3], pop: r[4], gdpPc: r[5],
  govt: r[7] as GovType, army: r[8], res: r[9] as string[], gdp: r[4] * r[5],
}));
const BY_ISO = new Map(ROWS.map(r => [r.iso, r]));

interface Feature { i: string; n: string; c: number[][][][]; }
let cached: Feature[] | null = null;

const W = 1000, H = 500;
const px = (lon: number) => ((lon + 180) / 360) * W;
const py = (lat: number) => ((90 - lat) / 180) * H;

function ringPath(ring: number[][]): string {
  let d = "";
  for (let k = 0; k < ring.length; k++) {
    d += (k === 0 ? "M" : "L") + px(ring[k][0]).toFixed(1) + " " + py(ring[k][1]).toFixed(1) + " ";
  }
  return d + "Z";
}

const gdpColor = (g: number): string =>
  g > 4000 ? "#fbbf24" : g > 1000 ? "#d4d464" : g > 250 ? "#9fbf6b" : g > 60 ? "#6b9f6b" : "#4f6b57";

const QUICK = ["IRN", "USA", "CHN", "DEU", "RUS"];

export default function CountryPicker({ onStart, hasSave, onContinue }: {
  onStart: (iso: string) => void;
  hasSave: boolean;
  onContinue: () => void;
}) {
  const [mode, setMode] = useState<"menu" | "select">("menu");
  const [feats, setFeats] = useState<Feature[]>(cached ?? []);
  const [vb, setVb] = useState({ x: 0, y: 0, w: W, h: H });
  const [sel, setSel] = useState<string | null>(null);
  const [hov, setHov] = useState<{ iso: string; x: number; y: number } | null>(null);
  const [q, setQ] = useState("");
  const [onlyMajor, setOnlyMajor] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ x: number; y: number; vb: typeof vb; moved: boolean } | null>(null);

  useEffect(() => {
    if (cached) return;
    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    fetch(`${base}/world.json`).then(r => r.json()).then((d: Feature[]) => { cached = d; setFeats(d); })
      .catch(() => { /* نقشه در دسترس نیست — لیست جایگزین می‌شود */ setListOpen(true); });
  }, []);

  const list = useMemo(() => ROWS
    .filter(c => (!onlyMajor || c.gdp >= 150) && (!q || c.name.includes(q) || c.iso.includes(q.toUpperCase())))
    .sort((a, b) => b.gdp - a.gdp), [q, onlyMajor]);

  // ── درگ/زوم نقشه ──
  const toWorld = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return {
      cx: vb.x + ((e.clientX - r.left) / r.width) * vb.w,
      cy: vb.y + ((e.clientY - r.top) / r.height) * vb.h,
    };
  };
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const { cx, cy } = toWorld(e);
    const k = e.deltaY > 0 ? 1.18 : 1 / 1.18;
    let w = vb.w * k; w = Math.max(60, Math.min(W, w));
    const h = w * (H / W);
    const x = Math.max(0, Math.min(W - w, cx - (cx - vb.x) * (w / vb.w)));
    const y = Math.max(0, Math.min(H - h, cy - (cy - vb.y) * (h / vb.h)));
    setVb({ x, y, w, h });
  };
  const onDown = (e: React.PointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, vb, moved: false };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !svgRef.current) return;
    if (Math.abs(e.clientX - drag.current.x) + Math.abs(e.clientY - drag.current.y) > 4) drag.current.moved = true;
    const r = svgRef.current.getBoundingClientRect();
    const dx = ((e.clientX - drag.current.x) / r.width) * drag.current.vb.w;
    const dy = ((e.clientY - drag.current.y) / r.height) * drag.current.vb.h;
    const x = Math.max(0, Math.min(W - drag.current.vb.w, drag.current.vb.x - dx));
    const y = Math.max(0, Math.min(H - drag.current.vb.h, drag.current.vb.y - dy));
    setVb({ ...drag.current.vb, x, y });
  };
  const onUp = () => { setTimeout(() => { drag.current = null; }, 0); };

  // کلیک روی کشور: بار اول = انتخاب و نمایش جزئیات، بار دوم = شروع
  const clickCountry = (iso: string) => {
    if (!BY_ISO.has(iso)) return;
    if (sel === iso) { onStart(iso); return; }
    setSel(iso);
  };

  // Enter = شروع، Escape = بازگشت
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Enter" && sel) onStart(sel);
      if (e.key === "Escape") { if (sel) setSel(null); else if (mode === "select") setMode("menu"); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [sel, mode, onStart]);

  const selRow = sel ? BY_ISO.get(sel) ?? null : null;
  const hovRow = hov ? BY_ISO.get(hov.iso) ?? null : null;
  const selDiff = selRow ? difficulty({ pop: selRow.pop, gdpPc: selRow.gdpPc, res: selRow.res, stability: 60 } as never) : 0;
  const selecting = mode === "select";

  return (
    <div dir="rtl" className="fixed inset-0 select-none overflow-hidden bg-[#070d1a] text-slate-100">
      {/* ─── نقشهٔ جهان تمام‌صفحه ─── */}
      <svg
        ref={svgRef} viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        preserveAspectRatio="xMidYMid slice"
        className={`absolute inset-0 h-full w-full transition-[filter] duration-500 ${selecting ? "cursor-grab active:cursor-grabbing touch-none" : "pointer-events-none"}`}
        style={{ filter: selecting ? "brightness(1) saturate(1.05)" : "brightness(0.5) saturate(0.8)" }}
        onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}
        onClick={e => { if (e.target === svgRef.current) setSel(null); }}
      >
        <defs>
          <filter id="st-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="0" stdDeviation="4" floodColor="#ffd700" floodOpacity="0.9" />
          </filter>
          <radialGradient id="st-ocean" cx="50%" cy="45%" r="75%">
            <stop offset="0%" stopColor="#10203a" /><stop offset="100%" stopColor="#070d1a" />
          </radialGradient>
        </defs>
        <rect x={0} y={0} width={W} height={H} fill="url(#st-ocean)" />
        {/* شبکهٔ جغرافیایی ظریف */}
        <g stroke="#1c2d4a" strokeWidth={0.4} opacity={0.55} className="pointer-events-none">
          {[1, 2, 3, 4, 5].map(i => <line key={"h" + i} x1={0} y1={(i * H) / 6} x2={W} y2={(i * H) / 6} />)}
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(i => <line key={"v" + i} x1={(i * W) / 12} y1={0} x2={(i * W) / 12} y2={H} />)}
        </g>
        {feats.map(f => {
          const r = BY_ISO.get(f.i);
          const isSel = sel === f.i, isHov = hov?.iso === f.i;
          return (
            <path
              key={f.i} data-iso={f.i}
              d={f.c.map(poly => poly.map(ringPath).join(" ")).join(" ")}
              fill={isSel ? "#e8c268" : r ? gdpColor(r.gdp) : "#4a5468"}
              fillRule="evenodd"
              stroke={isSel ? "#ffd700" : isHov ? "#f1f5f9" : "#0b1322"}
              strokeWidth={isSel ? 1.6 : isHov ? 1.1 : 0.4}
              vectorEffect="non-scaling-stroke"
              filter={isSel ? "url(#st-glow)" : undefined}
              className={`transition-[filter,fill] duration-150 ${isSel || isHov ? "brightness-125" : ""} ${r ? "cursor-pointer" : ""}`}
              onClick={() => { if (!drag.current?.moved) clickCountry(f.i); }}
              onMouseMove={e => setHov({ iso: f.i, x: e.clientX, y: e.clientY })}
              onMouseLeave={() => setHov(null)}
            />
          );
        })}
      </svg>

      {/* وینیت سینمایی */}
      <div className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(ellipse at center, transparent 30%, rgba(4,8,17,0.55) 75%, rgba(3,6,12,0.9) 100%)" }} />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-28"
        style={{ background: "linear-gradient(180deg, rgba(4,8,17,0.8), transparent)" }} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32"
        style={{ background: "linear-gradient(0deg, rgba(4,8,17,0.85), transparent)" }} />

      {/* ─── منوی اصلی ─── */}
      {mode === "menu" && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center px-6 fade-up">
          <div className="text-6xl" style={{ filter: "drop-shadow(0 0 18px rgba(232,194,104,0.55))" }}>♛</div>
          <h1 className="mt-3 bg-gradient-to-l from-amber-200 via-yellow-400 to-amber-500 bg-clip-text text-7xl font-black tracking-tight text-transparent md:text-8xl"
            style={{ filter: "drop-shadow(0 4px 26px rgba(232,194,104,0.35))" }}>فرمانروا</h1>
          <div className="mt-3 flex items-center gap-3 text-amber-300/70" aria-hidden>
            <span className="block h-px w-16 bg-gradient-to-l from-transparent to-amber-400/60" />
            <span className="text-[10px]">✦</span>
            <span className="block h-px w-16 bg-gradient-to-r from-transparent to-amber-400/60" />
          </div>
          <p className="mt-3 text-sm font-bold text-slate-200 md:text-base">شبیه‌ساز استراتژی کلان روی نقشهٔ واقعی زمین</p>
          <p className="mt-1.5 max-w-xl text-center text-[11px] leading-6 text-slate-400">
            ۱۷۳ کشور · اقتصاد و بازار جهانی · دیپلماسی و پیمان‌ها · جنگ و لجستیک · سیاست داخلی و انتخابات · اقلیم و فناوری
          </p>

          <div className="mt-8 flex flex-col items-center gap-3">
            <button onClick={() => setMode("select")}
              className="btn-gold shimmer rounded-2xl px-14 py-4 text-lg">
              ⚡ بازی جدید
            </button>
            {hasSave ? (
              <button onClick={onContinue}
                className="glass rounded-2xl px-10 py-3 text-sm font-bold text-slate-200 transition hover:border-amber-400/50 hover:text-amber-200">
                ▶ ادامهٔ بازی ذخیره‌شده
              </button>
            ) : (
              <button disabled
                className="glass cursor-not-allowed rounded-2xl px-10 py-3 text-sm font-bold text-slate-500 opacity-60">
                ▶ ادامهٔ بازی (ذخیره‌ای نیست)
              </button>
            )}
          </div>

          <p className="mt-10 text-[10px] text-slate-500">سال آغاز: ۲۰۲۵ · نسخهٔ ۰.۲ · داده‌های واقعی جهان</p>
        </div>
      )}

      {/* ─── حالت انتخاب کشور ─── */}
      {selecting && (
        <>
          {/* نوار بالا */}
          <div className="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 p-3">
            <button onClick={() => { setSel(null); setMode("menu"); }}
              className="glass rounded-xl px-4 py-2 text-xs font-bold text-slate-200 transition hover:text-amber-200">
              ⟵ بازگشت به منو
            </button>
            <div className="glass rounded-xl px-4 py-1.5 text-[11px] font-bold text-amber-200">
              کشور خود را انتخاب کنید
            </div>
            <button onClick={() => setListOpen(v => !v)}
              className="glass rounded-xl px-4 py-2 text-xs font-bold text-slate-200 transition hover:text-amber-200">
              {listOpen ? "✕ بستن لیست" : "🔍 جستجوی کشور"}
            </button>
          </div>

          {/* راهنما */}
          {!sel && !listOpen && (
            <div className="absolute inset-x-0 top-16 z-20 flex justify-center">
              <div className="glass fade-up rounded-full px-5 py-2 text-[11px] font-bold text-slate-200">
                روی هر کشورِ نقشه کلیک کنید — کلیکِ دوم همان کشور، بازی را شروع می‌کند
              </div>
            </div>
          )}

          {/* پنل جستجو/لیست */}
          {listOpen && (
            <div className="glass-solid fade-up absolute bottom-4 left-4 top-16 z-30 flex w-80 max-w-[85vw] flex-col rounded-2xl">
              <div className="border-b p-2.5" style={{ borderColor: "var(--border)" }}>
                <input value={q} onChange={e => setQ(e.target.value)} placeholder="جستجوی کشور… (مثلاً ایران)"
                  className="w-full rounded-xl bg-white/5 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:bg-white/10" autoFocus />
                <label className="mt-2 flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-slate-300">
                  <input type="checkbox" checked={onlyMajor} onChange={e => setOnlyMajor(e.target.checked)} className="accent-amber-400" />
                  فقط قدرت‌های بزرگ (تولید بالای ۱۵۰ میلیارد $)
                </label>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
                {list.map(c => {
                  const d = difficulty({ pop: c.pop, gdpPc: c.gdpPc, res: c.res, stability: 60 } as never);
                  return (
                    <button key={c.iso}
                      onClick={() => clickCountry(c.iso)}
                      onMouseEnter={() => setHov({ iso: c.iso, x: -999, y: -999 })}
                      onMouseLeave={() => setHov(null)}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-right transition ${sel === c.iso ? "bg-amber-400/15 ring-1 ring-amber-400/50" : "hover:bg-white/5"}`}>
                      <span className="flex items-center gap-2">
                        <span className="text-lg">{flag(c.iso2)}</span>
                        <span>
                          <span className="block text-xs font-bold text-slate-100">{c.name}</span>
                          <span className="block text-[9px] text-slate-400">{REGION_FA[c.region]} · {faNum(c.gdp, 0)} میلیارد $</span>
                        </span>
                      </span>
                      <span className="text-[9px] font-black" style={{ color: DIFF_COLOR[d] }}>{"★".repeat(d)}</span>
                    </button>
                  );
                })}
                {list.length === 0 && <div className="p-4 text-center text-xs text-slate-500">کشوری پیدا نشد.</div>}
              </div>
            </div>
          )}

          {/* شروع سریع (وقتی کشوری انتخاب نشده) */}
          {!sel && (
            <div className="absolute inset-x-0 bottom-5 z-20 flex flex-wrap items-center justify-center gap-2 px-4">
              <span className="text-[11px] font-bold text-slate-400">شروع سریع:</span>
              {QUICK.map(iso => {
                const r = BY_ISO.get(iso);
                if (!r) return null;
                return (
                  <button key={iso} onClick={() => onStart(iso)}
                    className="glass rounded-full px-3.5 py-1.5 text-xs font-bold text-slate-100 transition hover:border-amber-400/60 hover:text-amber-200">
                    {flag(r.iso2)} {r.name} ▸
                  </button>
                );
              })}
            </div>
          )}

          {/* کارت کشور انتخاب‌شده */}
          {selRow && (
            <div className="absolute inset-x-0 bottom-0 z-40 fade-up">
              <div className="glass-solid mx-auto mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-4 rounded-2xl border-amber-500/40 p-4 shadow-[0_10px_50px_rgba(0,0,0,0.65)]">
                <div className="flex items-center gap-4">
                  <span className="text-5xl drop-shadow">{flag(selRow.iso2)}</span>
                  <div>
                    <div className="text-xl font-black text-white">{selRow.name}</div>
                    <div className="mt-0.5 text-[11px] text-slate-300">
                      {GOV_FA[selRow.govt]} · {REGION_FA[selRow.region]} · جمعیت {faNum(selRow.pop, 0)} میلیون · تولید {faNum(selRow.gdp, 0)} میلیارد $
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-400">
                      ارتش {faNum(selRow.army, 0)} هزار · منابع: {selRow.res.length ? selRow.res.map(r => RES_FA[r]).join("، ") : "خاصی ندارد"}
                    </div>
                    <div className="mt-1 text-[11px] font-black" style={{ color: DIFF_COLOR[selDiff] }}>
                      دشواری: {DIFF_LABEL[selDiff]} {"★".repeat(selDiff)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-stretch gap-1.5">
                  <button onClick={() => onStart(selRow.iso)}
                    className="btn-gold shimmer rounded-2xl px-10 py-4 text-base">
                    شروع بازی با {selRow.name} ▸
                  </button>
                  <button onClick={() => setSel(null)}
                    className="rounded-lg px-3 py-1 text-center text-[10px] text-slate-400 hover:text-slate-200">
                    انتخاب کشور دیگر (Esc)
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* راهنمای نقشه */}
          <div className="pointer-events-none absolute bottom-4 right-4 z-10 rounded-lg bg-black/55 px-3 py-1.5 text-[10px] text-slate-300 backdrop-blur">
            اسکرول: بزرگ‌نمایی · درگ: جابه‌جایی · کلیک روی اقیانوس: لغو انتخاب
          </div>
        </>
      )}

      {/* تولتیپ کشور زیر نشانگر */}
      {selecting && hov && hov.x > 0 && (
        <div className="pointer-events-none fixed z-50 rounded-lg border border-slate-600 bg-slate-950/90 px-3 py-1.5 text-xs shadow-2xl backdrop-blur"
          style={{ top: hov.y + 16, left: hov.x + 16 }}>
          {hovRow ? (
            <>
              <b className="text-slate-100">{flag(hovRow.iso2)} {hovRow.name}</b>
              <span className="text-slate-400"> · {faNum(hovRow.gdp, 0)} میلیارد $</span>
            </>
          ) : (
            <span className="text-slate-400">{hov.iso}</span>
          )}
        </div>
      )}

      {/* نشان خودآزمایی موتور — همیشه در گوشه */}
      <StartupSelfTest />
    </div>
  );
}
