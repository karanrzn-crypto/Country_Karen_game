"use client";
// ─── خودآزمایی موتور هنگام شروع (BUG-REP-04) ───────────────────────────────
// پاسخ به «مگر تست نذاشتی؟»: بله — حالا خودِ بازی هنگام باز شدن، موتورِ
// شبیه‌سازی را زنده آزمایش می‌کند: ساخت کشورها، تیک زمان، ناورداها و قطعیت.
// نتیجه با نشان سبز/قرمز روی صفحهٔ شروع دیده می‌شود؛ اگر باگی باشد، دقیقاً
// می‌گوید کدام تست و با چه مقداری شکسته است. آزمایشگاه کامل (۱۶۴ تست) هم
// با یک دکمه اجرا می‌شود.
import { useEffect, useState } from "react";
import { newGame, advanceDay, gdpB } from "@/game/engine";
import { runSimTests, type TestResult } from "@/game/sim/tests";
import { fa } from "@/game/jalali";

interface SmokeResult { name: string; ok: boolean; detail?: string; }

function runSmokeTests(): SmokeResult[] {
  const out: SmokeResult[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });

  // ۱) ساخت بازی برای چند کشور
  try {
    for (const iso of ["IRN", "USA", "CHN", "DEU", "NGA"]) {
      const s = newGame(iso);
      if (!s.countries[iso]) throw new Error(`${iso}: کشور بازیکن پیدا نشد`);
      if (Object.keys(s.countries).length < 150) throw new Error(`${iso}: تعداد کشورها کم است (${Object.keys(s.countries).length})`);
    }
    T("ساخت بازی برای ۵ کشور بازیکن", true);
  } catch (e) { T("ساخت بازی برای ۵ کشور بازیکن", false, String(e)); }

  // ۲) تیک زمان ۹۰ روز + ناورداها
  try {
    const s = newGame("IRN", 20251221);
    for (let d = 0; d < 90; d++) advanceDay(s);
    const p = s.countries.IRN;
    const g = gdpB(p);
    T("پیشروی ۹۰ روز بدون خطا", true, `${fa(s.monthCount, 0)} ماه`);
    T("ناوردا: تولید نهایی محدود و مثبت", isFinite(g) && g > 0 && g < 200000, `GDP=${g.toFixed(1)}B`);
    T("ناوردا: جمعیت و محبوبیت عددی‌اند", isFinite(p.pop) && isFinite(p.approval), `pop=${p.pop.toFixed(1)}M, approval=${p.approval.toFixed(1)}`);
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

  // ۳) قطعیت: دو بازی با seed یکسان باید یکسان بمانند
  try {
    const a = newGame("IRN", 999), b = newGame("IRN", 999);
    for (let d = 0; d < 30; d++) { advanceDay(a); advanceDay(b); }
    const same = a.countries.IRN.gdpPc === b.countries.IRN.gdpPc && a.market.oil === b.market.oil;
    T("قطعیت: seed یکسان → جهان یکسان", same,
      same ? undefined : `gdpPc=${a.countries.IRN.gdpPc.toFixed(4)}≠${b.countries.IRN.gdpPc.toFixed(4)}`);
  } catch (e) { T("قطعیت: seed یکسان → جهان یکسان", false, String(e)); }

  return out;
}

export default function StartupSelfTest() {
  const [smoke, setSmoke] = useState<SmokeResult[] | null>(null);
  const [ms, setMs] = useState(0);
  const [lab, setLab] = useState<{ running: boolean; results?: TestResult[]; ms?: number }>({ running: false });

  useEffect(() => {
    // کمی تأخیر تا اول رندر صفحه تمام شود، بعد آزمون موتور
    const t = setTimeout(() => {
      const t0 = performance.now();
      try { setSmoke(runSmokeTests()); } catch (e) { console.error(e); setSmoke([{ name: "اجرای خودآزمایی", ok: false, detail: String(e) }]); }
      setMs(Math.round(performance.now() - t0));
    }, 250);
    return () => clearTimeout(t);
  }, []);

  const runFullLab = () => {
    setLab({ running: true });
    // setTimeout تا UI اول وضعیت «در حال اجرا» را نشان دهد
    setTimeout(() => {
      const t0 = performance.now();
      try {
        const results = runSimTests();
        setLab({ running: false, results, ms: Math.round(performance.now() - t0) });
      } catch (e) {
        console.error(e);
        setLab({ running: false, results: [{ name: "اجرای آزمایشگاه", ok: false, detail: String(e) }] });
      }
    }, 60);
  };

  if (smoke === null) {
    return (
      <div className="glass mt-4 flex items-center gap-2 rounded-xl px-3 py-1.5 text-[10px] text-slate-400">
        <span className="dot y" /> خودآزمایی موتور در حال اجرا…
      </div>
    );
  }

  const failed = smoke.filter(t => !t.ok);
  const labFailed = lab.results?.filter(t => !t.ok) ?? [];
  const ok = failed.length === 0;

  return (
    <div className={`glass mt-4 w-full max-w-4xl rounded-2xl p-3 ${ok ? "" : "!border-red-600/70"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold">
          <span className={`dot ${ok ? "g" : "r"}`} />
          {ok ? (
            <span className="text-emerald-300">
              🧪 خودآزمایی موتور موفق — {fa(smoke.length, 0)}/{fa(smoke.length, 0)} آزمون در {fa(ms, 0)} میلی‌ثانیه
            </span>
          ) : (
            <span className="text-red-300">🐞 خودآزمایی شکست خورد — {fa(failed.length, 0)} آزمون از {fa(smoke.length, 0)}</span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button onClick={runFullLab} disabled={lab.running}
            className="rounded-lg border border-slate-600 bg-slate-800/70 px-3 py-1 text-[10px] font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-50">
            {lab.running ? "… در حال اجرای آزمایشگاه کامل" : "🔬 اجرای آزمایشگاه کامل (۱۶۴ تست)"}
          </button>
          <details className="text-[10px] text-slate-400">
            <summary className="cursor-pointer select-none">جزئیات</summary>
            <div className="mt-1 space-y-0.5 text-right">
              {smoke.map((t, i) => (
                <div key={i} className={t.ok ? "text-slate-400" : "font-bold text-red-300"}>
                  {t.ok ? "✓" : "✗"} {t.name}{t.detail ? ` — ${t.detail}` : ""}
                </div>
              ))}
            </div>
          </details>
        </div>
      </div>
      {lab.results && (
        <div className={`mt-2 rounded-lg border p-2 text-[10px] ${labFailed.length === 0 ? "border-emerald-800 bg-emerald-950/30 text-emerald-300" : "border-red-800 bg-red-950/30 text-red-200"}`}>
          {lab.running ? "در حال اجرا…" : labFailed.length === 0 ? (
            <b>🔬 آزمایشگاه کامل: هر {fa(lab.results.length, 0)} تست موفق در {fa(lab.ms ?? 0, 0)} میلی‌ثانیه ✓</b>
          ) : (
            <div>
              <b>🔬 آزمایشگاه: {fa(labFailed.length, 0)} تست از {fa(lab.results.length, 0)} شکست خورد:</b>
              <ul className="mt-1 list-disc space-y-0.5 pr-4">
                {labFailed.slice(0, 8).map((t, i) => (
                  <li key={i}>{t.name}{t.detail ? ` (${t.detail})` : ""}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
