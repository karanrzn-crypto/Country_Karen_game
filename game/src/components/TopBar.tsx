"use client";
// ─── نوار بالا (WBS: UIF-FE01/07/10) ─────────────────────────────────────
import type { GameState } from "@/game/types";
import { fa, faNum, faDate } from "@/game/jalali";
import { gdpB } from "@/game/engine";

const MODE_LABEL: Record<GameState["mapMode"], string> = {
  political: "نمای سیاسی", relations: "نمای روابط", wars: "نمای جنگ‌ها", economy: "نمای اقتصاد", tech: "نمای فناوری", climate: "نمای اقلیم",
};
const MODES: GameState["mapMode"][] = ["political", "relations", "wars", "economy", "tech", "climate"];

export function TopBar({ s, onSpeed, onMenu, onCycleMode, onRankings, onSettings, onNotif, onTutorial }: {
  s: GameState;
  onSpeed: (v: 0 | 1 | 2 | 3) => void;
  onMenu: () => void;
  onCycleMode: (m: GameState["mapMode"]) => void;
  onRankings: () => void;
  onSettings: () => void;
  onNotif: () => void;
  onTutorial: () => void;
}) {
  const p = s.countries[s.playerIso];
  if (!p) return null;
  const unread = s.notifications.filter(n => !n.read).length;
  const idx = MODES.indexOf(s.mapMode);
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-slate-700 bg-[#0d1626] px-3 py-1.5">
      <div className="flex items-center gap-1">
        <span className="text-lg">👑</span>
        <span className="text-sm font-black text-white">{p.name}</span>
      </div>
      <div className="rounded-lg bg-slate-800/70 px-2.5 py-1 text-[11px] leading-5 text-slate-300">
        {faDate(s.day)}
        {s.pending && <span className="ms-1 text-amber-400">· رویداد در انتظار</span>}
      </div>
      <div className="hidden items-center gap-2 text-[11px] md:flex">
        <span className="rounded bg-slate-800/70 px-2 py-1">💰 {faNum(p.treasury, 0)}<span className="text-slate-500"> میلیارد</span></span>
        <span className="rounded bg-slate-800/70 px-2 py-1">📈 {faNum(gdpB(p), 0)}<span className="text-slate-500"> B$</span></span>
        <span className="rounded bg-slate-800/70 px-2 py-1">😊 {fa(p.approval, 0)}٪</span>
        <span className="rounded bg-slate-800/70 px-2 py-1">🛡 {fa(p.stability, 0)}٪</span>
        <span className={`rounded px-2 py-1 ${p.macro.inflation > 12 ? "bg-red-900/60 text-red-300" : "bg-slate-800/70"}`}>~ {fa(p.macro.inflation, 1)}٪ تورم</span>
        {p.atWar.length > 0 && <span className="rounded bg-red-900/70 px-2 py-1 text-red-200">⚔ جنگ: {fa(p.atWar.length, 0)}</span>}
      </div>
      <div className="ms-auto flex items-center gap-1.5">
        <button onClick={() => onCycleMode(MODES[(idx + 1) % MODES.length])} title="تغییر نمای نقشه"
          className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-slate-700">
          🗺 {MODE_LABEL[s.mapMode]}
        </button>
        <div className="flex overflow-hidden rounded-lg border border-slate-600">
          <button onClick={() => onSpeed(0)} className={`px-2 py-1.5 text-xs ${s.speed === 0 ? "bg-amber-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>⏸</button>
          <button onClick={() => onSpeed(1)} className={`px-2 py-1.5 text-xs ${s.speed === 1 ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>▶</button>
          <button onClick={() => onSpeed(2)} className={`px-2 py-1.5 text-xs ${s.speed === 2 ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>⏩</button>
          <button onClick={() => onSpeed(3)} className={`px-2 py-1.5 text-xs ${s.speed === 3 ? "bg-emerald-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}>⏭</button>
        </div>
        <button onClick={onNotif} className="relative rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs hover:bg-slate-700" title="اعلان‌ها">
          🔔{unread > 0 && <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white">{fa(unread, 0)}</span>}
        </button>
        <button onClick={onRankings} className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs hover:bg-slate-700" title="رتبه‌بندی جهانی">🏆</button>
        <button onClick={onTutorial} className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs hover:bg-slate-700" title="آموزش">❓</button>
        <button onClick={onSettings} className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs hover:bg-slate-700" title="تنظیمات">⚙</button>
        <button onClick={onMenu} className="rounded-lg bg-slate-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-slate-600">ذخیره / منو</button>
      </div>
    </div>
  );
}

export function NewsFeed({ s }: { s: GameState }) {
  const CAT_COLOR: Record<string, string> = {
    econ: "text-emerald-300", war: "text-red-300", pol: "text-amber-300",
    dip: "text-sky-300", world: "text-slate-300", intel: "text-violet-300", env: "text-lime-300", tec: "text-cyan-300",
  };
  const CAT_ICON: Record<string, string> = {
    econ: "💼", war: "⚔", pol: "🗳", dip: "🤝", world: "🌐", intel: "🕵", env: "🌪", tec: "🔬",
  };
  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-700 px-3 py-1.5 text-xs font-black text-slate-300">📰 خبرگزاری جهان</div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {s.news.slice(0, 40).map(n => (
          <div key={n.id} className="rounded-lg bg-slate-800/50 px-2.5 py-1.5 text-[11px] leading-5">
            <span className={CAT_COLOR[n.cat] ?? "text-slate-300"}>{CAT_ICON[n.cat] ?? "•"} {n.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
