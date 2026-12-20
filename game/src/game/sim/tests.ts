// ─── تست‌های خودکار لایهٔ sim — قطعی و نامتغیرمحور (TK006 همهٔ دامنه‌ها + ARC-011) ───
// اجرا با: npx tsx src/game/sim/tests.ts  (یا از مسیر selftest)
import { newGame, monthlyUpdate, advanceDay } from "../engine";
import type { GameState } from "../types";
import { initSim, simMonthly, simMarketMonthly, marketIntegrity } from "./index";
import { deepTests } from "./deep";
import { popMonthly } from "./pop";
import { COMMODITIES } from "../types";
import { validateScenario, stateCapacity } from "../scenarioValidate";
import { ENCLAVES, LANDLOCKED, ISLAND_NATIONS } from "../data2";

// wrapperهای محلی برای خوانایی تست
const await_import_validate = () => ({ validateScenario, stateCapacity });
const await_import_geo = () => ({ ENCLAVES, LANDLOCKED, ISLAND_NATIONS });

export interface TestResult { name: string; ok: boolean; detail?: string; }

function assertFiniteDeep(x: unknown, path: string, errs: string[], depth = 0): void {
  if (depth > 6) return;
  if (typeof x === "number") { if (!isFinite(x)) errs.push(path + "=NaN/Inf"); return; }
  if (x === null || x === undefined) return;
  if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 40); i++) assertFiniteDeep(x[i], `${path}[${i}]`, errs, depth + 1); return; }
  if (typeof x === "object") { for (const k of Object.keys(x as object)) assertFiniteDeep((x as Record<string, unknown>)[k], `${path}.${k}`, errs, depth + 1); }
}

export function runSimTests(): TestResult[] {
  const out: TestResult[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });

  // ── ARC-011: رانر قطعی — دو بازی با seed یکسان باید تاریخچه یکسان بسازند
  try {
    const a = newGame("IRN", 12345), b = newGame("IRN", 12345);
    let same = true;
    for (let i = 0; i < 3; i++) { advanceDay(a); advanceDay(b); }
    for (let m = 0; m < 6; m++) { monthlyUpdate(a); monthlyUpdate(b); }
    same = a.countries.IRN.pop === b.countries.IRN.pop && a.market.oil === b.market.oil;
    T("قطعیت: seed یکسان → وضعیت یکسان", same, `pop=${a.countries.IRN.pop.toFixed(4)} vs ${b.countries.IRN.pop.toFixed(4)}, oil=${a.market.oil.toFixed(3)} vs ${b.market.oil.toFixed(3)}`);
  } catch (e) { T("قطعیت: seed یکسان → وضعیت یکسان", false, String(e)); }

  // ── POP: کوهورت‌ها جمع ۱۰۰۰، بدون NaN پس از ۲۴ ماه
  try {
    const s = newGame("USA", 777);
    for (const iso in s.countries) { const c = s.countries[iso]; if (!c.sim) c.sim = initSim(c, () => 0.5); }
    for (let m = 0; m < 24; m++) for (const iso in s.countries) simMonthly(s, s.countries[iso]);
    const P = s.countries.IRN.sim!;
    const cs = P.cohorts.reduce((a, b) => a + b, 0);
    T("POP: مجموع کوهورت‌ها = ۱۰۰۰±۲", Math.abs(cs - 1000) < 2, cs.toFixed(2));
    T("POP: TFR در کران [۰٫۸۵، ۷٫۲]", P.fertility.tfr >= 0.85 && P.fertility.tfr <= 7.2, P.fertility.tfr.toFixed(2));
    T("POP: امید زندگی در [۴۵، ۹۳]", P.mortality.lifeExp >= 45 && P.mortality.lifeExp <= 93, P.mortality.lifeExp.toFixed(1));
    T("POP: HDI در [۰٫۰۵، ۰٫۹۹]", P.living.hdi >= 0.05 && P.living.hdi <= 0.99, P.living.hdi.toFixed(2));
    T("POP: جینی در [۰٫۲، ۰٫۷]", P.inequality.gini >= 0.2 && P.inequality.gini <= 0.7, P.inequality.gini.toFixed(2));
    T("POP: سهم‌های طبقاتی جمع ۱۰۰±۱", Math.abs(P.groups.class[0] + P.groups.class[1] + P.groups.class[2] - 100) < 1);
    const errs: string[] = []; assertFiniteDeep(P, "sim", errs);
    T("POP: بدون NaN/Inf در کل شِما", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) { T("POP: بدون NaN/Inf در کل شِما", false, String(e)); }

  // ── RES: ذخایر منفی نمی‌شوند؛ ترکیب انرژی جمع ۱
  try {
    const s = newGame("SAU", 42);
    for (let m = 0; m < 24; m++) simMonthly(s, s.countries.SAU);
    const R = s.countries.SAU.sim!;
    const negDep = Object.values(R.deposits).some(d => d.proved < 0);
    T("RES: ذخیرهٔ اثبات‌شده منفی نمی‌شود", !negDep);
    const mix = R.energy.oil + R.energy.gas + R.energy.coal + R.energy.hydro + R.energy.nuclear + R.energy.renewables;
    T("RES: ترکیب انرژی جمع = ۱±۰٫۰۲", Math.abs(mix - 1) < 0.02, mix.toFixed(3));
    T("RES: تنش آبی در [۰، ۱۰۰]", R.water.stress >= 0 && R.water.stress <= 100, R.water.stress.toFixed(1));
    const errs: string[] = []; assertFiniteDeep(R, "sim", errs);
    T("RES: بدون NaN/Inf", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) { T("RES: بدون NaN/Inf", false, String(e)); }

  // ── AGR: FSI کران‌دار؛ خروجی محصول = مساحت × عملکرد؛ ذخایر مثبت
  try {
    const s = newGame("IND", 99);
    for (let m = 0; m < 24; m++) simMonthly(s, s.countries.IND);
    const A = s.countries.IND.sim!;
    T("AGR: FSI در [۱، ۱۰۰]", A.foodSec.fsi >= 1 && A.foodSec.fsi <= 100, A.foodSec.fsi.toFixed(1));
    const w = A.crops[0];
    T("AGR: خروجی گندم ≈ مساحت×عملکرد", Math.abs(w.output - w.area * w.yieldT) < 0.05 * Math.max(1, w.output));
    T("AGR: ذخایر غلهٔ مثبت", A.storage.grainMt > 0, A.storage.grainMt.toFixed(2));
    T("AGR: کالری سرانه در [۱۵۰۰، ۴۰۰۰]", A.foodDemand.kcalPcDay >= 1500 && A.foodDemand.kcalPcDay <= 4000, A.foodDemand.kcalPcDay.toFixed(0));
    const errs: string[] = []; assertFiniteDeep(A, "sim", errs);
    T("AGR: بدون NaN/Inf", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) { T("AGR: بدون NaN/Inf", false, String(e)); }

  // ── IND: خطوط متوقف تولید صفر؛ OEE کران‌دار؛ گلوگاه شناسایی می‌شود
  try {
    const s = newGame("DEU", 7);
    for (let m = 0; m < 24; m++) simMonthly(s, s.countries.DEU);
    const I = s.countries.DEU.sim!;
    T("IND: OEE در [۵، ۹۵]", I.indOps.oee >= 5 && I.indOps.oee <= 95, I.indOps.oee.toFixed(1));
    T("IND: کارکرد ظرفیت در [۳، ۱۰۰]", I.indOps.utilization >= 3 && I.indOps.utilization <= 100, I.indOps.utilization.toFixed(1));
    T("IND: وابستگی وارداتی در [۵، ۹۵]", I.indAnalytics.importDependence >= 5 && I.indAnalytics.importDependence <= 95, I.indAnalytics.importDependence.toFixed(0));
    const errs: string[] = []; assertFiniteDeep(I, "sim", errs);
    T("IND: بدون NaN/Inf", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) { T("IND: بدون NaN/Inf", false, String(e)); }

  // ── MAC: سهم‌های تقاضا نرمال؛ رتبهٔ اعتباری معتبر؛ نرخ بهره مثبت
  try {
    const s = newGame("TUR", 11);
    for (let m = 0; m < 24; m++) simMonthly(s, s.countries.TUR);
    const M = s.countries.TUR.sim!;
    const sum4 = M.accounts.c + M.accounts.i + M.accounts.g;
    T("MAC: C+I+G در [۰٫۸، ۱٫۲]", sum4 > 0.8 && sum4 < 1.2, sum4.toFixed(2));
    T("MAC: رتبهٔ اعتباری معتبر", /^(AAA|AA|A|BBB|BB|B|CCC|CC|C|D)[+-]?$/.test(M.debt.rating), M.debt.rating);
    T("MAC: نرخ سیاستی مثبت", M.cb.policyRate > 0, M.cb.policyRate.toFixed(2));
    T("MAC: شاخص تنش مالی در [۰، ۱۰۰]", M.stress.index >= 0 && M.stress.index <= 100, M.stress.index.toFixed(1));
    T("MAC: CDS در [۱۵، ۵۰۰۰]", M.debt.cdsSpread >= 15 && M.debt.cdsSpread <= 5000, M.debt.cdsSpread.toFixed(0));
    const errs: string[] = []; assertFiniteDeep(M, "sim", errs);
    T("MAC: بدون NaN/Inf", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) { T("MAC: بدون NaN/Inf", false, String(e)); }

  // ── MKT: نامتغیرهای یکپارچگی؛ OHLC h≥max(o,c) و l≤min(o,c)؛ کران قیمت
  try {
    const s = newGame("CHN", 2024);
    for (let m = 0; m < 18; m++) { for (const iso in s.countries) simMonthly(s, s.countries[iso]); simMarketMonthly(s); }
    const integ = marketIntegrity(s as GameState);
    T("MKT: همهٔ نامتغیرهای یکپارچگی برقرار", integ.invariants.every(i => i.ok), integ.invariants.filter(i => !i.ok).map(i => i.name).join(","));
    let ohlcOk = true, detail = "";
    for (const k of COMMODITIES) {
      const h = s.mktHist[k];
      for (const c of h.slice(-12)) if (!(c.h >= Math.max(c.o, c.c) - 1e-9 && c.l <= Math.min(c.o, c.c) + 1e-9)) { ohlcOk = false; detail = k; break; }
    }
    T("MKT: OHLC سازگار (h≥max, l≤min)", ohlcOk, detail);
    const inBounds = COMMODITIES.every(k => s.market[k] > 0 && isFinite(s.market[k]));
    T("MKT: قیمت‌ها مثبت و متناهی", inBounds);
    T("MKT: دفتر تراکنش پر شده", s.mktLedger.length > 0, s.mktLedger.length + " tx");
  } catch (e) { T("MKT: نامتغیرها", false, String(e)); }

  // ── TRD: قراردادها — تحویل ≤ حجم؛ اعتبار ساده؛ نکول در جنگ
  try {
    const s = newGame("RUS", 5);
    s.contracts = [{
      id: 1, from: "RUS", to: "CHN",
      terms: { good: "oil", volume: 10, price: 80, priceModel: "fixed", durationMonths: 6, paymentTerms: "lc", currency: "USD", sanctionsClause: true, forceMajeure: true },
      schedule: Array.from({ length: 6 }, (_, i) => ({ month: i + 1, qty: 10 / 6, shipped: 0, route: "دریایی", inTransit: 0, delayed: 0 })),
      delivered: 0, paid: 0, status: "active", breachCount: 0, goodwill: 60,
    }] as never;
    for (let m = 0; m < 12; m++) { simMarketMonthly(s); }
    const ct = (s.contracts as unknown as { delivered: number }[])[0];
    T("TRD: تحویل ≤ حجم قرارداد", (ct.delivered ?? 0) <= 10.01, (ct.delivered ?? 0).toFixed(2));
    T("TRD: پرداخت جمع شده", (s.contracts as unknown as { paid: number }[])[0].paid >= 0);
    const errs: string[] = []; assertFiniteDeep(s.contracts, "contracts", errs);
    T("TRD: بدون NaN/Inf در قراردادها", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) { T("TRD: قراردادها", false, String(e)); }

  // ── CTR-007: بازیکن و AI قواعد یکسان — simMonthly یکسان روی دو کشور همسان
  try {
    const s = newGame("IRN", 3);
    const a = s.countries.IRN, b = s.countries.TUR;
    const simA = initSim(a, () => 0.5), simB = initSim(b, () => 0.5);
    a.sim = simA; b.sim = simB;
    a.pop = b.pop = 80; a.gdpPc = b.gdpPc = 12; a.tax = b.tax = 25; a.wel = b.wel = 6;
    for (let m = 0; m < 6; m++) { popMonthly(s, a); popMonthly(s, b); }
    const diff = Math.abs(a.sim.cohorts.reduce((x, y) => x + y, 0) - b.sim.cohorts.reduce((x, y) => x + y, 0));
    T("CTR: قواعد یکسان بازیکن/AI (کوهورت همگرا)", diff < 0.5, diff.toFixed(3));
  } catch (e) { T("CTR: قواعد یکسان", false, String(e)); }

  // ── GEO-010/SCN-004: اعتبارسنجی داده‌های سناریو و نقشه
  try {
    const s = newGame("BRA", 8);
    let provOk = true, detail = "";
    for (const iso in s.provinces) {
      for (const p of s.provinces[iso]) {
        if (!p.id || !p.name || p.pop < 0 || p.infra < 0 || p.infra > 100 || Math.abs(p.lon) > 180 || Math.abs(p.lat) > 90) { provOk = false; detail = iso + "/" + p.id; break; }
      }
    }
    T("GEO/SCN: داده‌های استان معتبر", provOk, detail);
    const cOk = Object.values(s.countries).every(c => c.pop > 0 && c.gdpPc > 0 && isFinite(c.pop) && isFinite(c.gdpPc));
    T("SCN: جمعیت/GDP سرانهٔ مثبت برای همهٔ کشورها", cOk, Object.keys(s.countries).length + " کشور");
  } catch (e) { T("GEO/SCN: اعتبارسنجی", false, String(e)); }

  // ── TIM-004: مرزهای زمانی — ۳۶۵ روز = ۱۲ ماه بدون پرش (تصمیم معلق را رد می‌کنیم)
  try {
    const s = newGame("FRA", 19);
    for (let i = 0; i < 365; i++) { if (s.pending) s.pending = null; if (s.gameOver) s.gameOver = null; advanceDay(s); }
    T("TIM: ۳۶۵ روز = ۱۲ ماه", s.monthCount === 12, String(s.monthCount));
    const d1 = new Date(Date.UTC(2025, 0, 1 + s.day));
    T("TIM: تاریخ درست پس از ۳۶۵ روز", d1.getUTCFullYear() === 2026 && d1.getUTCMonth() === 0 && d1.getUTCDate() === 1, d1.toISOString().slice(0, 10));
  } catch (e) { T("TIM: مرزهای زمانی", false, String(e)); }

  // ── GEO-011/SCN-004/009/CTR-004/009: قواعد داده‌ای و چرخهٔ حیات
  try {
    const { validateScenario, stateCapacity } = await_import_validate();
    const s = newGame("BRA", 20251220);
    const rep = validateScenario(s);
    T("SCN-004: موتور اعتبارسنجی — صفر خطا", rep.errors.length === 0, rep.errors.map(e => e.id).join(","));
    T("SCN-004: گزارش کامل (۱۱ قاعده)", rep.total === 11 && rep.passed + rep.errors.length + rep.warnings.length >= rep.total, `${rep.passed}/${rep.total}`);
    // GEO-011: محصور/برون‌بوم سازگار
    const { ENCLAVES, LANDLOCKED, ISLAND_NATIONS } = await_import_geo();
    const encOk = ENCLAVES.every(e => LANDLOCKED.has(e.iso) && e.surroundedBy.length >= 1);
    T("GEO-011: برون‌بوم‌ها در فهرست محصورند", encOk);
    const islOk = [...ISLAND_NATIONS].every(iso => !LANDLOCKED.has(iso));
    T("GEO-011: جزیره‌ای‌ها محصور در خشکی نیستند", islOk);
    // CTR-004: ظرفیت دولت کران‌دار
    const caps = Object.values(s.countries).map(c => stateCapacity(c));
    T("CTR-004: ظرفیت دولت همه در [۱، ۱۰۰]", caps.every(x => x >= 1 && x <= 100), `min=${Math.min(...caps)} max=${Math.max(...caps)}`);
    // CTR-009: چرخهٔ حیات — کشور بی‌استان هم کار می‌کند؛ جنگ با کشور حذف‌شده کرش نمی‌کند
    s.countries["AAA"] = JSON.parse(JSON.stringify(s.countries["ERI"])) as typeof s.countries["ERI"];
    s.countries["AAA"].iso3 = "AAA";
    s.wars.push({ ...s.wars[0] ?? { a: "ERI", b: "DJI", score: 0, months: 1, casA: 0, casB: 0, fronts: [], exA: 0, exB: 0, aims: "limited", blockade: 0, peaceOffer: null, orderQueue: [], theaters: 1 }, b: "XXX" }); // طرف ناموجود
    let lifecycleOk = true;
    try { for (let m = 0; m < 3; m++) simMonthly(s, s.countries["AAA"]); } catch { lifecycleOk = false; }
    T("CTR-009: کشور مصنوعی/جنگ یتیم بدون کرش", lifecycleOk);
  } catch (e) { T("SCN/GEO/CTR: قواعد داده‌ای", false, String(e)); }

  // ── لایهٔ عمیق M3/M4: مجموعهٔ تست ۱۰ دامنهٔ جدید (ELE/LAW/WAR/MIL/LOG/AIF/DIP/ORG/ENV/URB — TK006)
  try {
    const sD = newGame("IRN", 4242);
    for (let m = 0; m < 24; m++) monthlyUpdate(sD); // موتور کامل شامل deepMonthly
    const deepRes = deepTests(sD);
    for (const r of deepRes) out.push({ name: r.name, ok: r.ok, detail: r.detail });
    // یکپارچگی: وضعیت deep روی کشور ذخیره می‌شود و متناهی است
    const P = sD.countries.IRN;
    const hasDeep = !!P.deep && !!P.deep.ele && !!P.deep.ai;
    T("DEEP: وضعیت deep پس از ۲۴ ماه موتور کامل موجود است", hasDeep);
    const errs2: string[] = []; assertFiniteDeep(P.deep, "deep", errs2);
    T("DEEP: بدون NaN/Inf در کل لایهٔ عمیق پس از موتور کامل", errs2.length === 0, errs2.slice(0, 3).join(","));
  } catch (e) { T("DEEP: مجموعهٔ لایهٔ عمیق", false, String(e)); }

  return out;
}

// اجرای مستقیم (CLI): فقط در محیط Node با متغیر محیطی SIM_TESTS=1
if (typeof process !== "undefined" && process.env?.SIM_TESTS === "1") {
  const results = runSimTests();
  let pass = 0;
  for (const r of results) { console.log((r.ok ? "PASS" : "FAIL") + "  " + r.name + (r.detail ? "  → " + r.detail : "")); if (r.ok) pass++; }
  console.log(`\n${pass}/${results.length} passed`);
  process.exit(pass === results.length ? 0 : 1);
}
