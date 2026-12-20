"use client";
// ─── نوار بالا (زمان/خزانه/سرعت) + فید اخبار (WBS: TIM/EVT) ─────────────
import type { GameState } from "@/game/types";
import { fa, faNum, faDate } from "@/game/jalali";
import { gdpB } from "@/game/engine";

export function TopBar({ s, onSpeed, onMenu, onToggleMode }: {
  s: GameState; onSpeed: (v: 0 | 1 | 2 | 3) => void; onMenu: () => void; onToggleMode: () => void;
}) {
  const p = s.countries[s.playerIso];
  const flag = String.fromCodePoint(...[...p.iso2.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65));
  const balance = p.treasury;
  const speeds: [0 | 1 | 2 | 3, string][] = [[0, "⏸"], [1, "▶"], [2, "⏩"], [3, "⏭"]];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-700 bg-[#0d1626]/95 px-4 py-2 backdrop-blur">
      <div className="flex items-center gap-2">
        <span className="text-2xl">{flag}</span>
        <div className="leading-tight">
          <div className="text-sm font-black text-white">{p.name}</div>
          <div className="text-[10px] text-slate-400">GDP: {faNum(gdpB(p), 0)} میلیارد $</div>
        </div>
      </div>
      <div className="rounded-lg bg-slate-800/80 px-3 py-1 text-center">
        <div className="text-xs font-bold text-amber-300">{faDate(s.day)}</div>
        <div className="text-[9px] text-slate-500">{new Date(Date.UTC(2025, 0, 1 + s.day)).toISOString().slice(0, 10)}</div>
      </div>
      <div className="flex items-center gap-1 rounded-lg bg-slate-800/80 p-0.5">
        {speeds.map(([v, icon]) => (
          <button key={v} onClick={() => onSpeed(v)}
            className={`rounded px-2.5 py-1 text-xs transition ${s.speed === v ? "bg-emerald-600 text-white" : "text-slate-400 hover:bg-slate-700"}`}>
            {icon}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span className="text-slate-400">خزانه: <b className={balance > 0 ? "text-emerald-400" : "text-red-400"}>{faNum(balance, 1)}</b> میلیارد $</span>
        <span className="text-slate-400">بدهی: <b className="text-amber-400">{faNum(p.debt, 0)}</b></span>
        <span className="text-slate-400">محبوبیت: <b className={p.approval > 45 ? "text-emerald-400" : "text-red-400"}>{fa(p.approval, 0)}٪</b></span>
        <span className="text-slate-400">ثبات: <b className={p.stability > 45 ? "text-emerald-400" : "text-red-400"}>{fa(p.stability, 0)}٪</b></span>
        <span className="text-slate-400">ارتش: <b className="text-slate-200">{faNum(p.army, 0)}</b> هزار</span>
        {p.nuclearArmed && <span className="font-bold text-orange-400" title="قدرت هسته‌ای">🧨</span>}
        {p.sanctionedBy?.length > 0 && (
          <span className="rounded bg-red-950/80 px-1.5 py-0.5 font-bold text-red-400" title={p.sanctionedBy.map(x => x).join("، ")}>
            🚫 تحریم ({fa(p.sanctionedBy.length, 0)})
          </span>
        )}
        {p.atWar.length > 0 && <span className="animate-pulse font-bold text-red-400">⚔ در جنگ ({fa(p.atWar.length, 0)})</span>}
      </div>
      <div className="ms-auto flex items-center gap-2">
        <button onClick={onToggleMode}
          className="rounded-lg border border-slate-600 px-2.5 py-1 text-[11px] text-slate-300 transition hover:bg-slate-700">
          {s.mapMode === "political" ? "نمای سیاسی" : "نمای روابط"}
        </button>
        <button onClick={onMenu}
          className="rounded-lg border border-slate-600 px-2.5 py-1 text-[11px] text-slate-300 transition hover:bg-slate-700">
          ذخیره / منو
        </button>
      </div>
    </div>
  );
}

const CAT_STYLE: Record<string, { icon: string; color: string }> = {
  econ: { icon: "💰", color: "border-r-emerald-500" },
  war: { icon: "⚔", color: "border-r-red-500" },
  pol: { icon: "🗳", color: "border-r-amber-500" },
  dip: { icon: "🤝", color: "border-r-sky-500" },
  world: { icon: "🌍", color: "border-r-indigo-500" },
};

export function NewsFeed({ s }: { s: GameState }) {
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-700 px-3 py-2 text-xs font-black text-slate-300">📰 اخبار جهان</div>
      <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
        {s.news.map(n => {
          const st = CAT_STYLE[n.cat];
          return (
            <div key={n.id} className={`rounded-md border-r-2 bg-slate-800/50 px-2.5 py-1.5 text-[11px] leading-5 text-slate-300 ${st.color}`}>
              <span className="me-1">{st.icon}</span>
              <span className="text-slate-500">[{faDate(n.day).split(" ").slice(0, 2).join(" ")}]</span> {n.text}
            </div>
          );
        })}
        {s.news.length === 0 && <div className="p-4 text-center text-xs text-slate-600">خبری نیست…</div>}
      </div>
    </div>
  );
}
