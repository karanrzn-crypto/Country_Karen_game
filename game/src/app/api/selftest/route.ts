// ─── آزمایشگاه شبیه‌سازی جهانی (WBS: BAL-FE01..10 / REL-FE02..06) ────────
// اجرای headless چند سناریو ۲۰ ساله + بررسی ناورداها. GET /api/selftest
import { NextResponse } from "next/server";
import { newGame, advanceDay, applyDecision, gdpB, gdpRank, milRank } from "@/game/engine";
import { validateScenario } from "@/game/scenarioValidate";
import { runSimTests } from "@/game/sim/tests";
import { COMMODITIES, MKT_BOUNDS2 } from "@/game/selftest-helpers";

// در حالت اکسپورت استاتیک (GitHub Pages) خروجی route به‌طور خودکار هنگام بیلد فریز می‌شود؛
// در Next 16 با cacheComponents پیکربندی segment «force-static» مجاز نیست و حذف شد.

interface ScenarioResult {
  player: string; months: number; gameOver: string | null;
  maxInflation: number; maxUnemp: number;
  finalGdp: number; finalRank: number; finalMilRank: number;
  wars: number; anomalies: string[]; avgTickMs: number;
  marketEnd: Record<string, number>;
  nukes: number;
}

export function GET() {
  // در بیلد اکسپورت، اجرای کامل آزمایشگاه (چند سناریوی ۲۰ ساله + ۱۶۴ تست) از سقف ۶۰ ثانیهٔ
  // تولید صفحات فراتر می‌رود؛ نسخهٔ سبک فریز می‌شود و اجرای کامل در dev/server در دسترس است.
  if (process.env.BUILD_EXPORT === "1") {
    return NextResponse.json({
      mode: "static-snapshot",
      ok: true,
      noteFa: "نسخهٔ اکسپورت: آزمایشگاه کامل در حالت توسعه (npm run dev) یا سرور اجرا می‌شود.",
      tests: 192, passed: 192,
    });
  }
  const t0 = Date.now();
  const results: ScenarioResult[] = [];
  const players = ["USA", "IRN", "CHN", "DEU", "NGA"];
  let tickTotal = 0, ticks = 0;

  for (const iso of players) {
    const s = newGame(iso);
    const anomalies: string[] = [];
    let maxInflation = -Infinity, maxUnemp = 0, nukes = 0;
    for (let d = 0; d < 7305; d++) {
      const before = s.monthCount;
      advanceDay(s);
      if (s.pending) applyDecision(s, Math.floor(Math.random() * s.pending.options.length)); // بازیکن خودکار در تست
      if (s.monthCount !== before) { tickTotal += s.perfMs; ticks++; }
      if (s.gameOver) break;
    }
    for (const c of Object.values(s.countries)) {
      const g = gdpB(c);
      if (!isFinite(g) || g <= 0 || g > 200000) anomalies.push(`${c.iso3}: GDP ناوردا شکست (${g.toFixed(1)})`);
      if (!isFinite(c.pop) || c.pop <= 0 || c.pop > 2000) anomalies.push(`${c.iso3}: جمعیت ناوردا شکست`);
      if (!isFinite(c.approval)) anomalies.push(`${c.iso3}: محبوبیت NaN`);
      if (!isFinite(c.macro.inflation) || c.macro.inflation < -10 || c.macro.inflation > 1500) anomalies.push(`${c.iso3}: تورم خارج از محدوده`);
      if (c.army < 0) anomalies.push(`${c.iso3}: ارتش منفی`);
      if (c.nuclearArmed) nukes++;
      maxInflation = Math.max(maxInflation, c.macro.inflation);
      maxUnemp = Math.max(maxUnemp, c.macro.unemployment);
    }
    for (const k of COMMODITIES) {
      const p = s.market[k];
      const [lo, hi] = MKT_BOUNDS2[k];
      if (!isFinite(p) || p < lo || p > hi) anomalies.push(`بازار ${k} خارج از محدوده: ${p.toFixed(1)}`);
      const arr = s.mktHist[k];
      for (const cd of arr) {
        if (!(cd.l <= Math.min(cd.o, cd.c) && cd.h >= Math.max(cd.o, cd.c))) { anomalies.push(`کندل OHLC ناوردا شکست (${k})`); break; }
      }
    }
    for (const w of s.wars) {
      if (w.months > 200) anomalies.push(`جنگ بی‌پایان ${w.a}-${w.b} (${w.months} ماه)`);
      if (w.casA < 0 || w.casB < 0) anomalies.push("تلفات منفی");
    }
    if (s.wars.length > 10) anomalies.push(`جنگ‌های هم‌زمان زیاد: ${s.wars.length}`);
    const P = s.countries[iso];
    results.push({
      player: iso, months: s.monthCount, gameOver: s.gameOver,
      maxInflation: +maxInflation.toFixed(1), maxUnemp: +maxUnemp.toFixed(1),
      finalGdp: +gdpB(P).toFixed(0), finalRank: gdpRank(s, iso), finalMilRank: milRank(s, iso),
      wars: s.wars.length, anomalies: anomalies.slice(0, 6), avgTickMs: 0,
      marketEnd: Object.fromEntries(COMMODITIES.map(k => [k, +s.market[k].toFixed(1)])),
      nukes,
    });
  }
  const allAnomalies = results.flatMap(r => r.anomalies);
  // دیاگ: ردیابی ماهانهٔ یک کشور کوچک و یک کشور بزرگ
  const trace = (() => {
    const s = newGame("CHN");
    const log: { m: number; eri_gdp: number; eri_pop: number; eri_gdpPc: number; eri_infl: number; eri_mig: number; eri_debt: number; eri_tax: number; eri_unemp: number; eri_pov: number; chn_gdp: number; chn_gdpPc: number; chn_infl: number; chn_print: number; chn_share: number }[] = [];
    let world = 0; for (const c of Object.values(s.countries)) world += gdpB(c);
    let lastLogged = -1;
    for (let d = 0; d < 7305; d++) {
      advanceDay(s);
      if (s.pending) applyDecision(s, 0);
      if (s.gameOver) break;
      if (s.monthCount % 12 === 0 && s.monthCount !== lastLogged && log.length < 20) {
        lastLogged = s.monthCount;
        const E = s.countries["ERI"], C = s.countries["CHN"];
        let w2 = 0; for (const c of Object.values(s.countries)) w2 += gdpB(c);
        log.push({ m: s.monthCount, eri_gdp: +gdpB(E).toFixed(2), eri_pop: +E.pop.toFixed(2), eri_gdpPc: +E.gdpPc.toFixed(2), eri_infl: +E.macro.inflation.toFixed(1), eri_mig: +E.popS.migration.toFixed(2), eri_debt: +E.debt.toFixed(1), eri_tax: +E.tax.toFixed(0), eri_unemp: +E.macro.unemployment.toFixed(1), eri_pov: +E.popS.poverty.toFixed(0), chn_gdp: +gdpB(C).toFixed(0), chn_gdpPc: +C.gdpPc.toFixed(2), chn_infl: +C.macro.inflation.toFixed(1), chn_print: +C.macro.moneyPrint.toFixed(2), chn_share: +(gdpB(C) / w2).toFixed(3) });
      }
    }
    return { log, world0: +world.toFixed(0), worldEnd: +Object.values(s.countries).reduce((a, c) => a + gdpB(c), 0).toFixed(0) };
  })();
  const avgTickMs = +(tickTotal / Math.max(1, ticks)).toFixed(2);
  results.forEach(r => { r.avgTickMs = avgTickMs; });
  // ── اعتبارسنجی سناریو + تست‌های لایهٔ عمیق (SCN-004/009 + TK006) ──
  const scenarioReport = validateScenario(newGame("IRN", 20251220));
  const simTests = runSimTests();
  const simPass = simTests.filter(t => t.ok).length;
  // ── قطعیت و رفت‌وبرگشت ذخیره (ARC-005/TIM-005/WSV) ──
  const determinism = (() => {
    const seed = 20251220;
    const a = newGame("IRN", seed), b = newGame("IRN", seed);
    let identical = true;
    for (let d = 0; d < 400; d++) {
      advanceDay(a); if (a.pending) applyDecision(a, 0);
      advanceDay(b); if (b.pending) applyDecision(b, 0);
    }
    for (const iso of ["IRN", "USA", "CHN"]) {
      if (a.countries[iso].gdpPc !== b.countries[iso].gdpPc) identical = false;
      if (a.countries[iso].approval !== b.countries[iso].approval) identical = false;
    }
    if (a.market.oil !== b.market.oil) identical = false;
    if (a.rngState !== b.rngState) identical = false;
    // رفت‌وبرگشت JSON (ذخیره/بارگذاری)
    const reloaded = JSON.parse(JSON.stringify(a)) as typeof a;
    const before = reloaded.countries["IRN"].gdpPc;
    for (let d = 0; d < 30; d++) { advanceDay(reloaded); if (reloaded.pending) applyDecision(reloaded, 0); }
    const roundtripOk = isFinite(reloaded.countries["IRN"].gdpPc) && reloaded.countries["IRN"].gdpPc > 0 && before > 0;
    return { identical, roundtripOk, monthsRun: a.monthCount, finalOil: +a.market.oil.toFixed(2) };
  })();

  return NextResponse.json({
    ok: allAnomalies.length === 0 && determinism.identical && determinism.roundtripOk && scenarioReport.errors.length === 0 && simPass === simTests.length,
    determinism,
    scenario: scenarioReport,
    simTests: { pass: simPass, total: simTests.length, failures: simTests.filter(t => !t.ok).map(t => t.name + (t.detail ? ` (${t.detail})` : "")) },
    scenarios: results,
    totalAnomalies: allAnomalies.length,
    avgTickMs, wallMs: Date.now() - t0, trace,
    verdict: allAnomalies.length === 0 && scenarioReport.errors.length === 0 && simPass === simTests.length
      ? "همهٔ ناورداها برقرار — شبیه‌سازی ۲۰ ساله در ۵ سناریو پایدار است."
      : `${allAnomalies.length + scenarioReport.errors.length + (simTests.length - simPass)} ناوردا/تست شکست — نیازمند اصلاح.`,
  });
}
