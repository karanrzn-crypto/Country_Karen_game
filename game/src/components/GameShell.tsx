"use client";
// ─── پوستهٔ بازی v0.2 (WBS: TIM/SAV/UIF) ─────────────────────────────────
import { useCallback, useEffect, useRef, useState } from "react";
import type { GameState } from "@/game/types";
import { newGame, advanceDay, Actions, gdpRank, milRank, applyDecision, migrate, gdpB, upcomingEvents } from "@/game/engine";
import { persistSave, loadSave, hasAnySave, wipeSaves } from "@/game/storage";
import { fa, faNum, faDate } from "@/game/jalali";
import MapView from "./MapView";
import CountryPicker from "./CountryPicker";
import { TopBar, NewsFeed } from "./TopBar";
import { EconomyPanel, MarketPanel, PoliticsPanel, MilitaryPanel, DiplomacyPanel, TechPanel, IntelPanel, EnvPanel, ProvincePanel, CountryCard, SimPanel, ObjectivesPanel } from "./panels";
import type { Act } from "./panels";

const SAVE_KEY = "farmanroo_save_v1"; // فقط برای تشخیص قدیمی؛ خواندن/نوشتن از storage.ts
const SPEED_MS: Record<number, number> = { 0: 0, 1: 600, 2: 250, 3: 90 };
const flagOf = (iso2: string) => String.fromCodePoint(...[...iso2.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65));

type Tab = "econ" | "soc" | "mkt" | "pol" | "mil" | "dip" | "tec" | "int" | "env" | "prov";
const TABS: [Tab, string, string][] = [
  ["econ", "💼", "اقتصاد"], ["soc", "👥", "جامعه"], ["mkt", "📈", "بازار"], ["pol", "🗳", "سیاست"], ["mil", "⚔", "نظامی"],
  ["dip", "🤝", "دیپلماسی"], ["tec", "🔬", "فناوری"], ["int", "🕵", "اطلاعات"], ["env", "🌪", "اقلیم"], ["prov", "🏙", "استان‌ها"],
];
const TAB_TITLE: Record<Tab, string> = {
  econ: "اقتصاد و بودجه", soc: "جامعه و شبیه‌سازی عمیق", mkt: "بازار و تجارت", pol: "سیاست داخلی", mil: "نظامی و جنگ", dip: "دیپلماسی",
  tec: "فناوری", int: "اطلاعات", env: "اقلیم و محیط", prov: "استان‌ها و شهرها",
};

function beep(freq: number, ms: number) {
  try {
    const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.06, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + ms / 1000);
    o.start(); o.stop(ctx.currentTime + ms / 1000);
    setTimeout(() => ctx.close(), ms + 100);
  } catch { /* صدا در دسترس نیست */ }
}

const TUTORIAL_STEPS = [
  { t: "خوش آمدید!", b: "شما «ارادهٔ راهبردی» کشور هستید. زمان با دکمه‌های ▶/⏩ جلو می‌رود و هر ماه، اقتصاد/سیاست/جنگ به‌روز می‌شود. با Space هم می‌توانید توقف/ادامه کنید." },
  { t: "هدف بازی", b: "دکمهٔ 🎯 در نوار بالا، «اهداف راهبردی» را نشان می‌دهد: ۱۱ هدف از تثبیت قدرت تا ابرقدرت شدن، با امتیاز و اعلان. مسیر فتح: جنگ ← پیشروی جبهه ۱۰۰٪ ← اشغال ← الحاق." },
  { t: "نقشه", b: "با درگ جابه‌جا و با اسکرول زوم کنید. حالت نقشه (سیاسی/روابط/جنگ/اقتصاد/فناوری/اقلیم) از نوار بالایی عوض می‌شود. کلیک روی هر کشور آن را برای دیپلماسی انتخاب می‌کند." },
  { t: "پنل‌ها", b: "هر تب یک وزارتخانه است: اقتصاد (مالیات/تورم/بودجه)، بازار (قیمت‌ها و مذاکره)، سیاست (احزاب/قانون/اعتراض)، نظامی (جبهه‌ها/دکترین/الحاق)، دیپلماسی (پیمان‌ها/تحریم)، فناوری، اطلاعات، اقلیم و استان‌ها. هر دکمه اثر خود را با پیام ✓ یا خبر نشان می‌دهد." },
  { t: "آماده‌اید", b: "بُرد! هر زمان خواستید با ❓ این آموزش را دوباره ببینید و با 🎯 اهداف را چک کنید." },
];

export default function GameShell() {
  const [screen, setScreen] = useState<"picker" | "game">("picker");
  const [hasSave, setHasSave] = useState(false);
  const [, bump] = useState(0);
  const [tab, setTab] = useState<Tab>("econ");
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [toastOk, setToastOk] = useState(false);
  const [hover, setHover] = useState<{ iso: string; x: number; y: number } | null>(null);
  const [modal, setModal] = useState<null | "settings" | "rankings" | "notif" | "tutorial" | "country" | "objectives">(null);
  const ref = useRef<GameState | null>(null);
  const lastMonth = useRef(0);
  const lastNotifId = useRef(0);

  useEffect(() => { hasAnySave().then(setHasSave); }, []);

  const rerender = useCallback(() => bump(v => v + 1), []);

  const showToast = useCallback((msg: string, ok = false) => {
    setToast(ok ? "✓‌ " + msg.replace(/^✓\s*/, "") : msg);
    setToastOk(ok);
    setTimeout(() => setToast(null), ok ? 2400 : 3200);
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
        void persistSave(s).then(r => { if (r.ok) setHasSave(true); }); // ARC-008: ذخیرهٔ خودکار ماهانه (IDB+LS)
      }
      // صدای اعلان بحرانی
      const crit = s.notifications.find(n => !n.read && n.sev === "critical" && n.id > lastNotifId.current);
      if (crit) { lastNotifId.current = crit.id; if (s.settings.sound) beep(320, 180); }
      rerender();
      if (s.gameOver) clearInterval(t);
    }, ms);
    return () => clearInterval(t);
  }, [screen, rerender, ref.current?.speed, ref.current?.gameOver]);

  // میان‌برهای کیبورد (UIF-FE12)
  useEffect(() => {
    if (screen !== "game") return;
    const h = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const s = ref.current; if (!s) return;
      if (e.code === "Space") { e.preventDefault(); act(st => Actions.setSpeed(st, st.speed === 0 ? 1 : 0)); }
      if (e.key === "1") act(st => Actions.setSpeed(st, 1));
      if (e.key === "2") act(st => Actions.setSpeed(st, 2));
      if (e.key === "3") act(st => Actions.setSpeed(st, 3));
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const start = (iso: string) => {
    try { wipeSaves(); } catch { /* بی‌اهمیت */ }
    try {
      ref.current = newGame(iso);
      lastMonth.current = 0;
      setScreen("game");
      rerender();
    } catch (e) {
      console.error(e);
      showToast("خطا در شروع بازی — دوباره تلاش کنید");
    }
  };
  const continueGame = async () => {
    try {
      const loaded = await loadSave();
      if (!loaded) { showToast("ذخیره‌ای یافت نشد"); return; }
      ref.current = migrate(loaded);
      lastMonth.current = ref.current.monthCount;
      setScreen("game");
      rerender();
    } catch {
      showToast("خطا در خواندن ذخیره — بازی جدید شروع کنید");
    }
  };
  const act = useCallback((f: (s: GameState) => string | null | void) => {
    const s = ref.current;
    if (!s) return;
    const err = f(s);
    if (typeof err === "string") showToast(err, err.startsWith("✓"));
    rerender();
  }, [rerender, showToast]);

  const save = () => {
    if (!ref.current) return;
    persistSave(ref.current).then(r => {
      const whereFa = r.where === "idb+ls" ? "دو مخزن" : r.where === "idb" ? "IndexedDB" : "مرورگر";
      if (r.ok) { setHasSave(true); showToast(`بازی ذخیره شد ✓ (${whereFa})`); }
      else showToast("ذخیره‌سازی ناموفق — مرورگر را ببندید و دوباره امتحان کنید");
    });
  };

  if (screen === "picker" || !ref.current) {
    return <CountryPicker onStart={start} hasSave={hasSave} onContinue={continueGame} />;
  }
  const s = ref.current;
  const p = s.countries[s.playerIso];
  const unreadCount = s.notifications.filter(n => !n.read).length;
  const rankings = Object.values(s.countries).sort((a, b) => gdpB(b) - gdpB(a)).slice(0, 15);
  const bigFont = s.settings.fontLarge;

  return (
    <div className={`flex h-screen flex-col text-slate-200 ${bigFont ? "text-[15px]" : ""}`} style={{ fontFamily: "inherit" }}>
      <TopBar s={s} onSpeed={v => act(st => Actions.setSpeed(st, v))} onMenu={() => setMenuOpen(true)}
        onCycleMode={m => act(st => Actions.setMapMode(st, m))}
        onRankings={() => setModal("rankings")} onSettings={() => setModal("settings")}
        onNotif={() => setModal("notif")} onTutorial={() => setModal("tutorial")} onObjectives={() => setModal("objectives")} />

      <div className="flex min-h-0 flex-1 flex-col-reverse lg:flex-row">
        {/* پنل مدیریت */}
        <div className="glass flex w-full flex-col lg:w-[380px] lg:border-e" style={{ borderColor: "var(--border)" }}>
          <div className="grid shrink-0 grid-cols-5 gap-0.5 border-b px-1.5 py-1.5 lg:grid-cols-10" style={{ borderColor: "var(--border)", background: "linear-gradient(180deg, rgba(15,24,42,0.6), transparent)" }}>
            {TABS.map(([k, icon, label]) => (
              <button key={k} onClick={() => setTab(k)} title={TAB_TITLE[k]}
                className={`tab-btn ${tab === k ? "active" : ""}`}>
                <span className="text-sm leading-none">{icon}</span>
                <span className="tl">{label}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 border-b px-3 py-1" style={{ borderColor: "var(--border)" }}>
            <span className="dot g" />
            <span className="text-[10px] font-bold text-slate-400">{TAB_TITLE[tab]}</span>
          </div>
          <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-2.5">
            {tab === "econ" && <EconomyPanel s={s} act={act} />}
            {tab === "soc" && <SimPanel s={s} />}
            {tab === "mkt" && <MarketPanel s={s} act={act} />}
            {tab === "pol" && <PoliticsPanel s={s} act={act} />}
            {tab === "mil" && <MilitaryPanel s={s} act={act} />}
            {tab === "dip" && <DiplomacyPanel s={s} act={act} />}
            {tab === "tec" && <TechPanel s={s} act={act} />}
            {tab === "int" && <IntelPanel s={s} act={act} />}
            {tab === "env" && <EnvPanel s={s} act={act} />}
            {tab === "prov" && <ProvincePanel s={s} act={act} />}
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
              <span className="text-slate-400"> · {faNum(gdpB(s.countries[hover.iso]), 0)} میلیارد $</span>
            </div>
          )}
          {s.sel && s.countries[s.sel] && s.sel !== s.playerIso && (
            <div className="absolute bottom-14 right-4 z-10 w-72 rounded-xl border border-slate-600 bg-slate-900/95 p-3 text-xs shadow-2xl">
              <div className="mb-1 font-black text-white">{flagOf(s.countries[s.sel].iso2)} {s.countries[s.sel].name}</div>
              <CountryCard s={s} iso={s.sel} act={act} />
              <button onClick={() => setModal("country")}
                className="mt-2 w-full rounded bg-sky-700 py-1 text-[11px] font-bold text-white hover:bg-sky-600">
                جزئیات و اقدامات بیشتر
              </button>
            </div>
          )}
          {s.settings.perfOverlay && (
            <div className="absolute left-4 top-4 z-10 rounded bg-black/60 px-2 py-1 text-[10px] text-lime-300">
              tick: {s.perfMs.toFixed(1)}ms · کشورها: {Object.keys(s.countries).length} · جنگ‌ها: {s.wars.length}
            </div>
          )}
        </div>

        {/* اخبار */}
        <div className="glass h-48 w-full shrink-0 lg:h-auto lg:w-[300px] lg:border-s lg:border-t-0" style={{ borderColor: "var(--border)" }}>
          <NewsFeed s={s} />
        </div>
      </div>

      {/* توست */}
      {toast && (
        <div className={`glass-solid fade-up fixed bottom-4 left-1/2 z-50 max-w-[92vw] -translate-x-1/2 rounded-xl px-4 py-2 text-xs font-bold shadow-2xl ${toastOk ? "text-emerald-200 !border-emerald-600/60" : "text-amber-200"}`}>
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

      {/* آموزش */}
      {s.settings.tutorialStep < 5 && modal !== "settings" && modal !== "rankings" && modal !== "notif" && !s.pending && (
        <div className="fixed inset-x-4 bottom-20 z-40 mx-auto max-w-md rounded-2xl border border-sky-600/60 bg-slate-900/95 p-4 shadow-2xl lg:bottom-6">
          <div className="text-sm font-black text-sky-300">{TUTORIAL_STEPS[s.settings.tutorialStep].t} <span className="text-[10px] text-slate-500">({fa(s.settings.tutorialStep + 1, 0)}/۵)</span></div>
          <p className="mt-1 text-[11px] leading-6 text-slate-300">{TUTORIAL_STEPS[s.settings.tutorialStep].b}</p>
          <div className="mt-2 flex gap-2">
            <button onClick={() => act(Actions.nextTutorial)} className="flex-1 rounded-lg bg-sky-600 py-1.5 text-xs font-bold text-white hover:bg-sky-500">بعدی</button>
            <button onClick={() => act(Actions.skipTutorial)} className="rounded-lg bg-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-600">رد کردن</button>
          </div>
        </div>
      )}

      {/* مودال‌ها */}
      {modal === "settings" && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={() => setModal(null)}>
          <div className="w-96 max-w-full space-y-2 rounded-2xl border border-slate-700 bg-slate-900 p-4" onClick={e => e.stopPropagation()}>
            <div className="text-sm font-black text-white">⚙ تنظیمات</div>
            {([["colorblind", "حالت کم‌توان رنگی (پالت نارنجی/آبی)"], ["fontLarge", "متن درشت"], ["sound", "صدای رویدادها"], ["autoPauseCritical", "توقف خودکار در رویداد بحرانی"], ["perfOverlay", "نمایش کارایی (دیباگ)"]] as [keyof GameState["settings"], string][]).map(([k, label]) => (
              <label key={k} className="flex items-center justify-between rounded-lg bg-slate-800/60 px-3 py-2 text-xs">
                {label}
                <input type="checkbox" checked={s.settings[k] as boolean} onChange={e => act(st => Actions.setSettings(st, { [k]: e.target.checked }))} className="accent-emerald-500" />
              </label>
            ))}
            <div className="text-[10px] leading-5 text-slate-500">
              میان‌برها: Space = توقف/ادامه · 1/2/3 = سرعت · درگ نقشه = جابه‌جایی · اسکرول = زوم
            </div>
            <button onClick={() => setModal(null)} className="w-full rounded-lg bg-slate-700 py-2 text-xs font-bold text-white hover:bg-slate-600">بستن</button>
          </div>
        </div>
      )}
      {modal === "rankings" && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={() => setModal(null)}>
          <div className="max-h-[80vh] w-[28rem] max-w-full overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4" onClick={e => e.stopPropagation()}>
            <div className="mb-2 text-sm font-black text-white">🏆 قدرت‌های اقتصادی جهان</div>
            <table className="w-full text-[11px]">
              <thead><tr className="text-slate-500"><th className="p-1 text-right">#</th><th className="text-right">کشور</th><th>تولید</th><th>نظامی</th><th>حکومت</th></tr></thead>
              <tbody>
                {rankings.map((c, i) => (
                  <tr key={c.iso3} className={`border-t border-slate-800 ${c.iso3 === p.iso3 ? "bg-emerald-900/30 font-bold" : ""}`}>
                    <td className="p-1">{fa(i + 1, 0)}</td>
                    <td>{flagOf(c.iso2)} {c.name}</td>
                    <td className="text-center">{faNum(gdpB(c), 0)}</td>
                    <td className="text-center">#{fa(milRank(s, c.iso3), 0)}</td>
                    <td className="text-center text-[10px]">{c.govt === "democracy" ? "دموکراسی" : c.govt === "authoritarian" ? "اقتدارگرا" : c.govt === "hybrid" ? "ترکیبی" : "پادشاهی"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button onClick={() => setModal(null)} className="mt-3 w-full rounded-lg bg-slate-700 py-2 text-xs font-bold text-white hover:bg-slate-600">بستن</button>
          </div>
        </div>
      )}
      {modal === "notif" && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={() => setModal(null)}>
          <div className="max-h-[80vh] w-[26rem] max-w-full overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-4" onClick={e => e.stopPropagation()}>
            <div className="mb-2 flex items-center justify-between">
              <div className="text-sm font-black text-white">🔔 مرکز اعلان‌ها ({fa(unreadCount, 0)} خوانده‌نشده)</div>
              <button onClick={() => act(Actions.markAllRead)} className="rounded bg-slate-700 px-2 py-1 text-[10px] hover:bg-slate-600">همه خوانده شد</button>
            </div>
            {s.notifications.length === 0 && <div className="text-xs text-slate-500">اعلانی نیست.</div>}
            {[...s.notifications].reverse().map(n => (
              <button key={n.id} onClick={() => act(st => Actions.markNotifRead(st, n.id))}
                className={`mb-1.5 block w-full rounded-lg border p-2 text-right ${n.read ? "border-slate-800 bg-slate-900/50 opacity-60" : n.sev === "critical" ? "border-red-700 bg-red-950/40" : n.sev === "warn" ? "border-amber-700/60 bg-amber-950/30" : "border-slate-700 bg-slate-800/50"}`}>
                <div className="text-[11px] font-bold text-slate-100">{n.title} <span className="text-slate-500">· {faDate(n.day)}</span></div>
                <div className="text-[10px] leading-5 text-slate-300">{n.body}</div>
              </button>
            ))}
          </div>
        </div>
      )}
      {modal === "country" && s.sel && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={() => setModal(null)}>
          <div className="w-[26rem] max-w-full rounded-2xl border border-slate-700 bg-slate-900 p-4" onClick={e => e.stopPropagation()}>
            <CountryCard s={s} iso={s.sel} act={act} />
            <div className="mt-3 flex gap-2">
              <button onClick={() => { setTab("dip"); setModal(null); }} className="flex-1 rounded-lg bg-sky-700 py-2 text-xs font-bold text-white hover:bg-sky-600">پنل دیپلماسی</button>
              <button onClick={() => { setTab("int"); setModal(null); }} className="flex-1 rounded-lg bg-violet-800 py-2 text-xs font-bold text-white hover:bg-violet-700">پنل اطلاعات</button>
              <button onClick={() => setModal(null)} className="rounded-lg bg-slate-700 px-3 py-2 text-xs text-white hover:bg-slate-600">بستن</button>
            </div>
          </div>
        </div>
      )}
      {modal === "objectives" && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={() => setModal(null)}>
          <div className="max-h-[85vh] w-[26rem] max-w-full overflow-y-auto rounded-2xl border border-amber-700/50 bg-slate-900 p-4" onClick={e => e.stopPropagation()}>
            <div className="mb-2 text-sm font-black text-amber-300">🎯 اهداف راهبردی — مأموریت شما</div>
            <ObjectivesPanel s={s} />
            <button onClick={() => setModal(null)} className="mt-3 w-full rounded-lg bg-slate-700 py-2 text-xs font-bold text-white hover:bg-slate-600">بستن</button>
          </div>
        </div>
      )}
      {modal === "tutorial" && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4" onClick={() => setModal(null)}>
          <div className="w-[24rem] max-w-full rounded-2xl border border-sky-700/60 bg-slate-900 p-4" onClick={e => e.stopPropagation()}>
            <div className="text-sm font-black text-sky-300">راهنمای سریع</div>
            <div className="mt-2 space-y-1.5 text-[11px] leading-6 text-slate-300">
              <div>⏱ زمان: ▶/⏩/⏭ یا کلیدهای 1-3 · Space = توقف</div>
              <div>🗺 نقشه: درگ/اسکرول + ۶ حالت نمایش از نوار بالا</div>
              <div>💼 اقتصاد: مالیات/رفاه/زیرساخت را تنظیم و تورم/بیکاری را مدیریت کنید</div>
              <div>📈 بازار: قیمت جهانی ۶ کالا + مذاکرهٔ تجاری چنددوره</div>
              <div>🗳 سیاست: ۲۴ سیاست قابل تصویب؛ در دموکراسی پارلمان رأی می‌دهد</div>
              <div>⚔ جنگ: جبهه‌های استانی، بلوکاژ، خستگی جنگی و صلح</div>
              <div>🔬 فناوری: ۶ دامنه × ۱۰ سطح · 🕵 اطلاعات: جاسوسی/سایبری</div>
            </div>
            <button onClick={() => setModal(null)} className="mt-3 w-full rounded-lg bg-slate-700 py-2 text-xs font-bold text-white hover:bg-slate-600">متوجه شدم</button>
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
              تولید: {faNum(gdpB(p), 0)} میلیارد $ · خزانه: {faNum(p.treasury, 1)} میلیارد $<br />
              تورم: {fa(p.macro.inflation, 1)}٪ · بیکاری: {fa(p.macro.unemployment, 1)}٪<br />
              متحدین: {p.allies.length ? p.allies.map(a => s.countries[a]?.name).join("، ") : "—"}<br />
              معاهدات: {fa(s.treaties.length, 0)} · تحریم‌کنندگان: {fa(p.sanctionedBy.length, 0)}
            </div>
            {/* TIM-006: رویدادهای پیش‌رو */}
            <div className="rounded-lg bg-slate-800/40 p-2.5">
              <div className="mb-1 text-[10px] font-black text-amber-300/90">📅 رویدادهای پیش‌رو</div>
              {upcomingEvents(s).map((ev, i) => (
                <div key={i} className="flex items-center justify-between py-0.5 text-[10px] text-slate-300">
                  <span>{ev.kind === "election" ? "🗳" : ev.kind === "treaty_expiry" ? "🤝" : ev.kind === "harvest" ? "🌾" : ev.kind === "debt_maturity" ? "💰" : "📊"} {ev.label}</span>
                  <span className="font-bold text-amber-300">{ev.inMonths === 0 ? "این ماه!" : fa(ev.inMonths, 0) + " ماه بعد"}</span>
                </div>
              ))}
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
              {s.gameOver === "coup" ? "کودتا! دولت شما سرنگون شد" : s.gameOver === "revolution" ? "انقلاب! نظام سیاسی فروریخت" : "فروپاشی دولت — انقلاب شد"}
            </h2>
            <p className="text-xs leading-6 text-slate-400">
              {p.name} در تاریخ {faDate(s.day)} از دست شما رفت.
              تولید نهایی: {faNum(gdpB(p), 0)} میلیارد دلار · رتبهٔ اقتصادی #{fa(gdpRank(s, p.iso3), 0)} ·
              محبوبیت نهایی {fa(p.approval, 0)}٪ · ثبات {fa(p.stability, 0)}٪.
              درس تاریخ: محبوبیت، مشروعیت و وفاداری ارتش را بی‌توجه رها نکنید.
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
