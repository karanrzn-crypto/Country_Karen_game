"use client";
// ─── نوار بالا (WBS: UIF-FE01/07/10 + TIM-006 قرارداد داده‌ای رویدادهای پیش‌رو) ───
import type { GameState } from "@/game/types";
import { fa, faNum, faDate } from "@/game/jalali";
import { gdpB } from "@/game/engine";

const MODE_LABEL: Record<GameState["mapMode"], string> = {
  political: "نمای سیاسی", relations: "نمای روابط", wars: "نمای جنگ‌ها", economy: "نمای اقتصاد", tech: "نمای فناوری", climate: "نمای اقلیم",
};
const MODES: GameState["mapMode"][] = ["political", "relations", "wars", "economy", "tech", "climate"];
const flagOf = (iso2: string) => iso2?.length === 2 ? String.fromCodePoint(...[...iso2.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : "🏳";

export function TopBar({ s, onSpeed, onMenu, onCycleMode, onRankings, onSettings, onNotif, onTutorial, onObjectives }: {
  s: GameState;
  onSpeed: (v: 0 | 1 | 2 | 3) => void;
  onMenu: () => void;
  onCycleMode: (m: GameState["mapMode"]) => void;
  onRankings: () => void;
  onSettings: () => void;
  onNotif: () => void;
  onTutorial: () => void;
  onObjectives: () => void;
}) {
  const p = s.countries[s.playerIso];
  if (!p) return null;
  const unread = s.notifications.filter(n => !n.read).length;
  const idx = MODES.indexOf(s.mapMode);
  const trend = s.hist.length > 1 ? (s.hist[s.hist.length - 1].approval ?? 0) - (s.hist[0].approval ?? 0) : 0;
  return (
    <div className="glass flex flex-wrap items-center gap-2 border-b px-3 py-1.5" style={{ borderColor: "var(--border)" }}>
      <div className="flex items-center gap-2 ps-1">
        <span className="text-lg drop-shadow">👑</span>
        <div className="leading-tight">
          <div className="text-sm font-black text-white">{flagOf(p.iso2)} {p.name}</div>
          <div className="text-[9px] muted">{faDate(s.day)}{s.pending ? " · رویداد در انتظار" : ""}</div>
        </div>
      </div>
      <div className="mx-1 hidden h-7 w-px sm:block" style={{ background: "var(--border)" }} />
      <div className="hidden flex-wrap items-center gap-1.5 md:flex">
        <span className="chip" title="خزانهٔ دولت">💰 {faNum(p.treasury, 0)}<span className="muted"> میلیارد $</span></span>
        <span className="chip" title="تولید ناخالص داخلی">📈 {faNum(gdpB(p), 0)}<span className="muted"> B$</span></span>
        <span className="chip" title="محبوبیت دولت">😊 {fa(p.approval, 0)}٪ {trend > 2 ? "▲" : trend < -2 ? "▼" : ""}</span>
        <span className="chip" title="ثبات سیاسی">🛡 {fa(p.stability, 0)}٪</span>
        <span className={`chip ${p.macro.inflation > 12 ? "!border-red-500/50 !bg-red-950/50 !text-red-300" : ""}`} title="تورم سالانه">~ {fa(p.macro.inflation, 1)}٪ تورم</span>
        <span className={`chip ${p.macro.unemployment > 14 ? "!border-amber-500/50 !bg-amber-950/40 !text-amber-300" : ""}`} title="بیکاری">👥 {fa(p.macro.unemployment, 1)}٪ بیکاری</span>
        {p.atWar.length > 0 && <span className="chip !border-red-500/60 !bg-red-950/60 !text-red-200">⚔ جنگ: {fa(p.atWar.length, 0)}</span>}
        <button onClick={onObjectives} className="chip cursor-pointer !border-amber-600/50 !bg-amber-950/40 !text-amber-200 hover:!border-amber-500/70" title="اهداف راهبردی — مأموریت بازی">
          🎯 {fa(s.objScore ?? 0, 0)}<span className="muted"> امتیاز</span>
        </button>
      </div>
      <div className="ms-auto flex items-center gap-1.5">
        <button onClick={() => onCycleMode(MODES[(idx + 1) % MODES.length])} title="تغییر نمای نقشه"
          className="chip hover:!border-[var(--gold)]/50 cursor-pointer">
          🗺 {MODE_LABEL[s.mapMode]}
        </button>
        <div className="flex overflow-hidden rounded-xl border" style={{ borderColor: "var(--border-strong)" }}>
          {([["⏸", 0, "!bg-amber-500"], ["▶", 1, "!bg-emerald-500"], ["⏩", 2, "!bg-emerald-500"], ["⏭", 3, "!bg-emerald-500"]] as [string, 0 | 1 | 2 | 3, string][]).map(([ic, v, active]) => (
            <button key={v} onClick={() => onSpeed(v)} className={`px-2.5 py-1.5 text-xs transition ${s.speed === v ? `${active} text-slate-950 font-black` : "text-slate-300 hover:bg-white/5"}`}>{ic}</button>
          ))}
        </div>
        <button onClick={onNotif} className="chip relative cursor-pointer" title="اعلان‌ها">
          🔔{unread > 0 && <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white shadow">{fa(unread, 0)}</span>}
        </button>
        <button onClick={onRankings} className="chip cursor-pointer" title="رتبه‌بندی جهانی">🏆</button>
        <button onClick={onTutorial} className="chip cursor-pointer" title="راهنما">❓</button>
        <button onClick={onSettings} className="chip cursor-pointer" title="تنظیمات">⚙</button>
        <button onClick={onMenu} className="btn-gold rounded-xl px-3 py-1.5 text-[11px]">ذخیره / منو</button>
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
      <div className="sect-title border-b px-3 py-2" style={{ borderColor: "var(--border)" }}>📰 خبرگزاری جهان</div>
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {s.news.slice(0, 40).map((n, i) => (
          <div key={n.id} className={`glass rounded-xl px-2.5 py-1.5 text-[11px] leading-5 ${i === 0 ? "fade-up" : ""}`}>
            <span className={CAT_COLOR[n.cat] ?? "text-slate-300"}>{CAT_ICON[n.cat] ?? "•"} {n.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
