"use client";
// ─── پوستهٔ بازی: حلقهٔ زمان، ذخیره، چیدمان (WBS: TIM/SAV/UIF) ───────────
import { useCallback, useEffect, useRef, useState } from "react";
import type { GameState } from "@/game/types";
import { newGame, advanceDay, Actions, gdpRank, milRank, applyDecision, migrate } from "@/game/engine";
import { fa, faNum, faDate } from "@/game/jalali";
import MapView from "./MapView";
import CountryPicker from "./CountryPicker";
import { TopBar, NewsFeed } from "./TopBar";
import { EconomyPanel, PoliticsPanel, MilitaryPanel, DiplomacyPanel, MarketPanel } from "./panels";

const SAVE_KEY = "farmanroo_save_v1";
const SPEED_MS: Record<number, number> = { 0: 0, 1: 600, 2: 250, 3: 90 };
const flagOf = (iso2: string) => String.fromCodePoint(...[...iso2.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65));

export default function GameShell() {
  const [screen, setScreen] = useState<"picker" | "game">("picker");
  const [hasSave, setHasSave] = useState(false);
  const [, bump] = useState(0);
  const [tab, setTab] = useState<"econ" | "mkt" | "pol" | "mil" | "dip">("econ");
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [hover, setHover] = useState<{ iso: string; x: number; y: number } | null>(null);
  const ref = useRef<GameState | null>(null);
  const lastMonth = useRef(0);

  useEffect(() => { setHasSave(!!localStorage.getItem(SAVE_KEY)); }, []);

  const rerender = useCallback(() => bump(v => v + 1), []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  }, []);

  // حلقهٔ زمان
  useEffect(() => {
    if (screen !== "game" || !ref.current) return;
    const ms = SPEED_MS[ref.current.speed];
    if (!ms) return;
    const t = setInterval(() => {
      const s = ref.current;
      if (!s) return;
      advanceDay(s);
      if (s.monthCount !== lastMonth.current) {
        lastMonth.current = s.monthCount;
        try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); setHasSave(true); } catch { /* پر */ }
      }
      rerender();
      if (s.gameOver) clearInterval(t);
    }, ms);
    return () => clearInterval(t);
  }, [screen, rerender, ref.current?.speed, ref.current?.gameOver]);

  const start = (iso: string) => {
    ref.current = newGame(iso);
    lastMonth.current = 0;
    setScreen("game");
    rerender();
  };
  const continueGame = () => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return;
      ref.current = migrate(JSON.parse(raw) as GameState);
      lastMonth.current = ref.current.monthCount;
      setScreen("game");
      rerender();
    } catch { showToast("خطا در خواندن ذخیره"); }
  };
  const act = useCallback((f: (s: GameState) => string | null | void) => {
    const s = ref.current;
    if (!s) return;
    const err = f(s);
    if (typeof err === "string") showToast(err);
    rerender();
  }, [rerender, showToast]);

  const save = () => {
    if (!ref.current) return;
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(ref.current)); setHasSave(true); showToast("بازی ذخیره شد ✓"); }
    catch { showToast("ذخیره‌سازی ناموفق (حافظهٔ مرورگر پر است)"); }
  };

  if (screen === "picker" || !ref.current) {
    return <CountryPicker onStart={start} hasSave={hasSave} onContinue={continueGame} />;
  }
  const s = ref.current;
  const p = s.countries[s.playerIso];

  const TABS: [typeof tab, string][] = [["econ", "💼 اقتصاد"], ["mkt", "📈 بازار"], ["pol", "🗳 سیاست"], ["mil", "⚔ نظامی"], ["dip", "🤝 دیپلماسی"]];

  return (
    <div className="flex h-screen flex-col bg-[#0a1120] text-slate-200">
      <TopBar s={s} onSpeed={v => act(st => Actions.setSpeed(st, v))} onMenu={() => setMenuOpen(true)}
        onToggleMode={() => act(st => Actions.setMapMode(st, st.mapMode === "political" ? "relations" : "political"))} />

      <div className="flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
        {/* پنل مدیریت */}
        <div className="flex w-full flex-col border-slate-700 lg:w-[360px] lg:border-e">
          <div className="flex border-b border-slate-700 bg-slate-800/40">
            {TABS.map(([k, label]) => (
              <button key={k} onClick={() => setTab(k)}
                className={`flex-1 py-2 text-xs font-bold transition ${tab === k ? "border-b-2 border-emerald-400 text-emerald-300" : "text-slate-400 hover:text-slate-200"}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {tab === "econ" && <EconomyPanel s={s} act={act} />}
            {tab === "mkt" && <MarketPanel s={s} />}
            {tab === "pol" && <PoliticsPanel s={s} />}
            {tab === "mil" && <MilitaryPanel s={s} act={act} />}
            {tab === "dip" && <DiplomacyPanel s={s} act={act} />}
          </div>
        </div>

        {/* نقشه */}
        <div className="relative min-h-[320px] flex-1 p-2">
          <MapView state={s} onPick={iso => act(st => Actions.select(st, iso))}
            onHover={(iso, x, y) => setHover(iso ? { iso, x, y } : null)} />
          {hover && s.countries[hover.iso] && (
            <div className="pointer-events-none absolute z-10 rounded-lg border border-slate-600 bg-slate-900/95 px-3 py-1.5 text-xs text-slate-100 shadow-xl"
              style={{ top: hover.y + 14, left: hover.x + 14 }}>
              <b>{s.countries[hover.iso].name}</b>
              <span className="text-slate-400"> · {faNum(s.countries[hover.iso].pop * s.countries[hover.iso].gdpPc, 0)} میلیارد $</span>
            </div>
          )}
          {s.sel && s.countries[s.sel] && s.sel !== s.playerIso && (
            <div className="absolute bottom-14 right-4 z-10 w-64 rounded-xl border border-slate-600 bg-slate-900/95 p-3 text-xs shadow-2xl">
              <div className="mb-1 font-black text-white">{flagOf(s.countries[s.sel].iso2)} {s.countries[s.sel].name}</div>
              <div className="text-slate-400">کلیک کنید تا در پنل دیپلماسی اقدام کنید</div>
              <button onClick={() => { setTab("dip"); }}
                className="mt-1.5 w-full rounded bg-sky-700 py-1 text-[11px] font-bold text-white hover:bg-sky-600">
                نمایش در پنل دیپلماسی
              </button>
            </div>
          )}
        </div>

        {/* اخبار */}
        <div className="h-48 w-full shrink-0 border-t border-slate-700 bg-[#0d1626] lg:h-auto lg:w-[290px] lg:border-s lg:border-t-0">
          <NewsFeed s={s} />
        </div>
      </div>

      {/* توست */}
      {toast && (
        <div className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-red-900/90 px-4 py-2 text-xs font-bold text-white shadow-2xl">
          {toast}
        </div>
      )}

      {/* رویداد تصمیم (EVT) — زمان متوقف است */}
      {s.pending && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4">
          <div className="w-[24rem] max-w-full space-y-3 rounded-2xl border border-amber-600/60 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-center gap-2">
              <span className="text-2xl">⚡</span>
              <div className="text-base font-black text-amber-300">{s.pending.title}</div>
            </div>
            <p className="text-xs leading-6 text-slate-300">{s.pending.text}</p>
            <div className="space-y-2">
              {s.pending.options.map((o, i) => (
                <button key={i} onClick={() => act(st => applyDecision(st, i))}
                  className="w-full rounded-xl border border-slate-700 bg-slate-800/70 px-3 py-2.5 text-right transition hover:border-emerald-500 hover:bg-slate-700/70">
                  <span className="block text-xs font-bold text-slate-100">{o.label}</span>
                  <span className="block text-[10px] text-slate-400">{o.hint}</span>
                </button>
              ))}
            </div>
            <div className="text-center text-[10px] text-slate-500">⏸ زمان تا تصمیم شما متوقف است</div>
          </div>
        </div>
      )}

      {/* منو */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setMenuOpen(false)}>
          <div className="w-80 space-y-2 rounded-2xl border border-slate-700 bg-slate-900 p-4" onClick={e => e.stopPropagation()}>
            <div className="text-center text-sm font-black text-white">وضعیت: {p.name}</div>
            <div className="rounded-lg bg-slate-800/60 p-3 text-[11px] leading-6 text-slate-300">
              تاریخ: {faDate(s.day)}<br />
              رتبهٔ اقتصادی: #{fa(gdpRank(s, p.iso3), 0)} · رتبهٔ نظامی: #{fa(milRank(s, p.iso3), 0)}<br />
              تولید: {faNum(p.pop * p.gdpPc, 0)} میلیارد $ · خزانه: {faNum(p.treasury, 1)} میلیارد $<br />
              متحدین: {p.allies.length ? p.allies.map(a => s.countries[a]?.name).join("، ") : "—"}<br />
              توافق‌های تجاری: {fa(p.trade.length, 0)}
            </div>
            <button onClick={save} className="w-full rounded-lg bg-emerald-600 py-2 text-xs font-bold text-white hover:bg-emerald-500">ذخیرهٔ بازی</button>
            <button onClick={() => { setMenuOpen(false); setScreen("picker"); }} className="w-full rounded-lg bg-slate-700 py-2 text-xs font-bold text-white hover:bg-slate-600">بازگشت به انتخاب کشور</button>
            <button onClick={() => { setMenuOpen(false); act(st => Actions.setSpeed(st, 0)); }} className="w-full rounded-lg bg-slate-800 py-2 text-xs text-slate-300 hover:bg-slate-700">ادامهٔ بازی</button>
          </div>
        </div>
      )}

      {/* پایان بازی */}
      {s.gameOver && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4">
          <div className="max-w-md space-y-4 rounded-2xl border border-red-800 bg-slate-900 p-6 text-center">
            <div className="text-5xl">💀</div>
            <h2 className="text-xl font-black text-red-400">
              {s.gameOver === "coup" ? "کودتا! دولت شما سرنگون شد" : "فروپاشی دولت — انقلاب شد"}
            </h2>
            <p className="text-xs leading-6 text-slate-400">
              {p.name} در تاریخ {faDate(s.day)} از دست شما رفت.
              تولید نهایی: {faNum(p.pop * p.gdpPc, 0)} میلیارد دلار · رتبهٔ اقتصادی #{fa(gdpRank(s, p.iso3), 0)} ·
              محبوبیت نهایی {fa(p.approval, 0)}٪ · ثبات {fa(p.stability, 0)}٪.
              درس تاریخ: محبوبیت و ثبات را بی‌توجه رها نکنید.
            </p>
            <button onClick={() => { setScreen("picker"); ref.current = null; }}
              className="w-full rounded-xl bg-gradient-to-l from-amber-500 to-emerald-500 py-3 text-sm font-black text-slate-900 hover:brightness-110">
              بازی دوباره
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
