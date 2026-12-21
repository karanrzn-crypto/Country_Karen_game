"use client";
// ─── خودآزمایی موتور هنگام شروع (BUG-REP-04 — نسخهٔ فشرده) ─────────────────
// نشان کوچک گوشهٔ صفحه: سبز = موتور سالم، قرمز = باگ. با کلیک، جزئیات و
// دکمهٔ اجرای آزمایشگاه کامل (۱۶۴ تست) باز می‌شود.
import { useEffect, useState } from "react";
import { newGame, advanceDay, gdpB } from "@/game/engine";
import { runSimTests, type TestResult } from "@/game/sim/tests";
import { fa } from "@/game/jalali";

interface SmokeResult { name: string; ok: boolean; detail?: string; }

function runSmokeTests(): SmokeResult[] {
  const out: SmokeResult[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });

  try {
    for (const iso of ["IRN", "USA", "CHN", "DEU", "NGA"]) {
      const s = newGame(iso);
      if (!s.countries[iso]) throw new Error(`${iso}: کشور بازیکن پیدا نشد`);
      if (Object.keys(s.countries).length < 150) throw new Error(`${iso}: تعداد کشورها کم است`);
    }
    T("ساخت بازی برای ۵ کشور بازیکن", true);
  } catch (e) { T("ساخت بازی برای ۵ کشور بازیکن", false, String(e)); }

  try {
    const s = newGame("IRN", 20251221);
    for (let d = 0; d < 90; d++) advanceDay(s);
    const p = s.countries.IRN;
    const g = gdpB(p);
    T("پیشروی ۹۰ روز بدون خطا", true, `${fa(s.monthCount, 0)} ماه`);
    T("ناوردا: تولید نهایی محدود و مثبت", isFinite(g) && g > 0 && g < 200000, `GDP=${g.toFixed(1)}B`);
    T("ناوردا: جمعیت و محبوبیت عددی‌اند", isFinite(p.pop) && isFinite(p.approval));
    const prices = Object.values(s.market);
    T("ناوردا: قیمت‌های جهانی عددی‌اند", prices.every(v => isFinite(v) && v > 0));
    let anomalies = 0;
    for (const c of Object.values(s.countries)) {
      const cg = gdpB(c);
      if (!isFinite(cg) || cg <= 0 || cg > 200000) anomalies++;
      if (!isFinite(c.approval) || !isFinite(c.pop)) anomalies++;
    }
    T("ناوردا: هر ۱۷۳ کشور سالم‌اند", anomalies === 0, `${fa(anomalies, 0)} ناهنجاری`);
  } catch (e) { T("پیشروی ۹۰ روز بدون خطا", false, String(e)); }

  try {
    const a = newGame("IRN", 999), b = newGame("IRN", 999);
    for (let d = 0; d < 30; d++) { advanceDay(a); advanceDay(b); }
    const same = a.countries.IRN.gdpPc === b.countries.IRN.gdpPc && a.market.oil === b.market.oil;
    T("قطعیت: seed یکسان → جهان یکسان", same);
  } catch (e) { T("قطعیت: seed یکسان → جهان یکسان", false, String(e)); }

  return out;
}

export default function StartupSelfTest() {
  const [smoke, setSmoke] = useState<SmokeResult[] | null>(null);
  const [ms, setMs] = useState(0);
  const [open, setOpen] = useState(false);
  const [lab, setLab] = useState<{ running: boolean; results?: TestResult[]; ms?: number }>({ running: false });

  useEffect(() => {
    const t = setTimeout(() => {
      const t0 = performance.now();
      try { setSmoke(runSmokeTests()); }
      catch (e) { console.error(e); setSmoke([{ name: "اجرای خودآزمایی", ok: false, detail: String(e) }]); }
      setMs(Math.round(performance.now() - t0));
    }, 300);
    return () => clearTimeout(t);
  }, []);

  const runFullLab = () => {
    setLab({ running: true });
    setTimeout(() => {
      const t0 = performance.now();
      try { setLab({ running: false, results: runSimTests(), ms: Math.round(performance.now() - t0) }); }
      catch (e) { console.error(e); setLab({ running: false, results: [{ name: "اجرای آزمایشگاه", ok: false, detail: String(e) }] }); }
    }, 60);
  };

  if (smoke === null) {
    return (
      <div className="absolute bottom-3 left-3 z-40 flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-[10px] text-slate-400 backdrop-blur">
        <span className="dot y" /> آزمایش موتور…
      </div>
    );
  }

  const failed = smoke.filter(t => !t.ok);
  const ok = failed.length === 0;
  const labFailed = lab.results?.filter(t => !t.ok) ?? [];

  return (
    <div className="absolute bottom-3 left-3 z-40">
      {open && (
        <div className="glass-solid mb-2 w-80 max-w-[85vw] rounded-2xl p-3 shadow-2xl">
          <div className="mb-1.5 flex items-center justify-between">
            <span className={`text-xs font-black ${ok ? "text-emerald-300" : "text-red-300"}`}>
              🧪 خودآزمایی موتور — {ok ? "همه موفق" : `${fa(failed.length, 0)} خطا`}
            </span>
            <button onClick={() => setOpen(false)} className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700">بستن</button>
          </div>
          <div className="max-h-44 space-y-1 overflow-y-auto text-[10px] leading-5">
            {smoke.map((t, i) => (
              <div key={i} className={t.ok ? "text-slate-400" : "font-bold text-red-300"}>
                {t.ok ? "✓" : "✗"} {t.name}{t.detail ? ` — ${t.detail}` : ""}
              </div>
            ))}
          </div>
          <button onClick={runFullLab} disabled={lab.running}
            className="mt-2 w-full rounded-lg border border-slate-600 bg-slate-800/70 py-1.5 text-[10px] font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-50">
            {lab.running ? "… در حال اجرای ۱۶۴ تست" : "🔬 اجرای آزمایشگاه کامل (۱۶۴ تست)"}
          </button>
          {lab.results && (
            <div className={`mt-2 rounded-lg border p-2 text-[10px] ${labFailed.length === 0 ? "border-emerald-800 bg-emerald-950/40 text-emerald-300" : "border-red-800 bg-red-950/40 text-red-200"}`}>
              {labFailed.length === 0 ? (
                <b>🔬 هر {fa(lab.results.length, 0)} تست موفق در {fa(lab.ms ?? 0, 0)} میلی‌ثانیه ✓</b>
              ) : (
                <div>
                  <b>{fa(labFailed.length, 0)} تست از {fa(lab.results.length, 0)} شکست:</b>
                  <ul className="mt-1 list-disc pr-4">
                    {labFailed.slice(0, 6).map((t, i) => <li key={i}>{t.name}{t.detail ? ` (${t.detail})` : ""}</li>)}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}
      <button onClick={() => setOpen(v => !v)}
        className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[10px] font-bold backdrop-blur transition ${ok
          ? "border-emerald-700/60 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-900/50"
          : "border-red-700/60 bg-red-950/50 text-red-300 hover:bg-red-900/50"}`}>
        <span className={`dot ${ok ? "g" : "r"}`} />
        {ok ? `موتور سالم ${fa(smoke.length, 0)}/${fa(smoke.length, 0)} · ${fa(ms, 0)}ms` : `${fa(failed.length, 0)} خطای موتور`}
      </button>
    </div>
  );
}
