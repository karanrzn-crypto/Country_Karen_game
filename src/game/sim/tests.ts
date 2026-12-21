// ─── تست‌های خودکار لایهٔ sim — قطعی و نامتغیرمحور (TK006 همهٔ دامنه‌ها + ARC-011) ───
// اجرا با: npx tsx src/game/sim/tests.ts  (یا از مسیر selftest)
import { newGame, monthlyUpdate, advanceDay } from "../engine";
import type { GameState } from "../types";
import { initSim, simMonthly, simMarketMonthly, marketIntegrity } from "./index";
import { mkCandle, aggregate } from "./markets";
import { contractsMonthly, effectivePrice } from "./trade";
import { SUBST_PARAMS, RES_CATALOG } from "./resources";
import { provinceZone } from "../data2";
import { aggregateProvinceZones } from "./climate";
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

  // ── MKT: پایپ‌لاین کامل ماهانه (ISS-MKT-FE13-5): همهٔ نویسندگان قیمت/کندل با هم اجرا می‌شوند
  try {
    const s = newGame("CHN", 2024);
    for (let m = 0; m < 18; m++) monthlyUpdate(s);
    const integ = marketIntegrity(s as GameState);
    T("MKT: همهٔ نامتغیرهای یکپارچگی برقرار (پایپ‌لاین کامل)", integ.invariants.every(i => i.ok), integ.invariants.filter(i => !i.ok).map(i => i.name).join(","));
    // اسکن نامتغیر OHLC روی کل تاریخچه، شامل ماه‌های ۱–۳ (ISS-MKT-FE08-5)
    let ohlcOk = true, detail = "";
    for (const k of COMMODITIES) {
      const h = s.mktHist[k];
      for (let i = 0; i < h.length; i++) {
        const c = h[i];
        if (!(isFinite(c.o) && isFinite(c.h) && isFinite(c.l) && isFinite(c.c) && c.h >= Math.max(c.o, c.c) - 1e-9 && c.l <= Math.min(c.o, c.c) + 1e-9)) { ohlcOk = false; detail = `${k}[${i}]`; break; }
      }
      if (!ohlcOk) break;
    }
    T("MKT: OHLC سازگار روی کل تاریخچه (h≥max, l≤min)", ohlcOk, detail);
    // تک‌نویسندهٔ کندل (ISS-MKT-FE08-1): هر ماه دقیقاً ۱ کندل → ۳۶ + ۱۸ = ۵۴
    const candleCountOk = COMMODITIES.every(k => s.mktHist[k].length === 36 + 18);
    T("MKT: تک‌نویسندهٔ کندل — هر ماه دقیقاً یک کندل", candleCountOk, `oil=${s.mktHist.oil.length} (انتظار ۵۴)`);
    const inBounds = COMMODITIES.every(k => s.market[k] > 0 && isFinite(s.market[k]));
    T("MKT: قیمت‌ها مثبت و متناهی", inBounds);
    T("MKT: دفتر تراکنش پر شده", s.mktLedger.length > 0, s.mktLedger.length + " tx");
    // گاز از روز صفر در کران یگانه (ISS-MKT-FE13-2)
    const s2 = newGame("NOR", 11);
    const gasOk = s2.market.gas >= 0.8 && s2.market.gas <= 40;
    T("MKT: قیمت آغازین گاز در کران یگانه [۰٫۸، ۴۰]", gasOk, s2.market.gas.toFixed(2));
  } catch (e) { T("MKT: نامتغیرها", false, String(e)); }

  // ── MKT: تست واحد mkCandle + تجمیع + حمله‌ای یکپارچگی (ISS-MKT-FE08-5 / FE13-5)
  try {
    const s = newGame("CHN", 2024);
    // بدون معامله → کندل تخت روی بستهٔ قبل
    const flat = mkCandle(s, "oil", [], 85);
    T("MKT-u: بدون معامله → کندل تخت", flat.o === 85 && flat.c === 85 && flat.h === 85 && flat.l === 85 && flat.v === 0, JSON.stringify(flat));
    // o خارج از کران clamp می‌شود (ISS-MKT-FE08-2)
    const clamped = mkCandle(s, "gas", [], 75);
    T("MKT-u: «o» خارج از کران به کران clamp می‌شود", clamped.o <= 40 && clamped.o >= 0.8, clamped.o.toFixed(2));
    // v = مجموع qty معاملات
    const txs = [
      { id: 1, month: 1, good: "oil" as const, buyer: "A", seller: "B", qty: 2, price: 90, kind: "spot" as const },
      { id: 2, month: 1, good: "oil" as const, buyer: "A", seller: "C", qty: 3, price: 95, kind: "spot" as const },
    ];
    const withTx = mkCandle(s, "oil", txs, 85);
    T("MKT-u: حجم = مجموع qty؛ h/l شامل o و c", withTx.v === 5 && withTx.h === 95 && withTx.l === 85 && withTx.c === 95, JSON.stringify(withTx));
    // prevCloses نامعتبر (۰/NaN) → مرجع کالا
    const badPrev = mkCandle(s, "gold", [], NaN);
    T("MKT-u: prevCloses نامعتبر → مرجع کالا", badPrev.o === 2050, String(badPrev.o));
    // تجمیع: semantics حفظ می‌شود
    const series = Array.from({ length: 6 }, (_, i) => ({ o: 100 + i, h: 105 + i, l: 95 + i, c: 102 + i, v: 10 }));
    const agg = aggregate(series, 3);
    T("MKT-u: تجمیع ۳تایی — o اول، c آخر، v جمع", agg.length === 2 && agg[0].o === 100 && agg[0].c === 104 && agg[0].v === 30 && agg[0].h === 107 && agg[0].l === 95, JSON.stringify(agg[0]));
    // حمله‌ای: قیمت خارج از کران → نقض؛ NaN در close → نقض (نه پاس بی‌صدا)
    const s3 = newGame("CHN", 2024);
    for (const iso in s3.countries) if (!s3.countries[iso].sim) s3.countries[iso].sim = initSim(s3.countries[iso], () => 0.5);
    s3.market.gas = 999;
    const bad1 = marketIntegrity(s3);
    T("MKT-u: قیمت خارج از کران → نامتغیر نقض می‌شود", bad1.invariants.some(i => !i.ok));
    const s4 = newGame("CHN", 2024);
    (s4.mktHist.gold[s4.mktHist.gold.length - 1] as { c: number }).c = NaN;
    const bad2 = marketIntegrity(s4);
    T("MKT-u: NaN در close کندل → نقض تشخیص داده می‌شود (نه پاس بی‌صدا)", bad2.invariants.some(i => !i.ok), bad2.invariants.filter(i => !i.ok).map(i => i.name).join(","));
  } catch (e) { T("MKT: تست واحد mkCandle", false, String(e)); }

  // ── TRD: قراردادها — ترتیب جدول، سقف حجم، تقارن خزانه، تسویهٔ موجودی، نکول مالی
  try {
    const s = newGame("DEU", 5);
    for (const iso in s.countries) if (!s.countries[iso].sim) s.countries[iso].sim = initSim(s.countries[iso], () => 0.5);
    // جدول شیب‌دار [1,2,3] با حجم ۶ — باید از قلم اول شروع شود و از حجم عبور نکند (ISS-TRD-FE06-2)
    s.contracts = [{
      id: 1, from: "DEU", to: "FRA",
      terms: { good: "oil", volume: 6, price: 80, priceModel: "fixed", durationMonths: 3, paymentTerms: "lc", currency: "USD", sanctionsClause: true, forceMajeure: true },
      schedule: [{ month: 1, qty: 1, shipped: 0, route: "دریایی", inTransit: 0, delayed: 0 }, { month: 2, qty: 2, shipped: 0, route: "دریایی", inTransit: 0, delayed: 0 }, { month: 3, qty: 3, shipped: 0, route: "دریایی", inTransit: 0, delayed: 0 }],
      delivered: 0, paid: 0, status: "active", breachCount: 0, goodwill: 60,
    }];
    const DEU = s.countries.DEU, FRA = s.countries.FRA;
    const t0 = { from: DEU.treasury, to: FRA.treasury };
    contractsMonthly(s);
    const ct = s.contracts[0];
    T("TRD: قلم اول جدول اول تحویل می‌شود (نه آخر)", ct.schedule[0].shipped > 0 && ct.schedule[2].shipped === 0, `shipped=[${ct.schedule.map(d => d.shipped.toFixed(2)).join(",")}]`);
    T("TRD: تحویل ≤ حجم قرارداد", ct.delivered <= 6.0001, ct.delivered.toFixed(2));
    // تقارن خزانه: Δfrom + Δto = −0.4×fxCost (مقدار فرو بردهٔ ارز)
    const dF = DEU.treasury - t0.from, dT = FRA.treasury - t0.to;
    const fxCost = ct.lastSettle?.fxCostB ?? 0;
    T("TRD: تقارن خزانه (ضد خلق پول)", Math.abs(dF + dT + fxCost * 0.4) < 1e-9, `Δ=${(dF + dT).toFixed(4)} vs −${(fxCost * 0.4).toFixed(4)}`);
    // تسویهٔ موجودی (ISS-TRD-FE06-1): تعهد صادراتی فروشنده و واردات خریدار ثبت شد
    T("TRD: تسویهٔ موجودی — تعهد صادراتی ثبت شد", (DEU.sim?.committedExports?.qty?.oil ?? 0) > 0, String(DEU.sim?.committedExports?.qty?.oil));
    T("TRD: تسویهٔ موجودی — واردات قراردادی ثبت شد", (FRA.sim?.contractImports?.qty?.oil ?? 0) > 0, String(FRA.sim?.contractImports?.qty?.oil));
    // ادامه تا تکمیل + پاک‌سازی با ماه مطلق (ISS-TRD-FE06-3)
    for (let m = 0; m < 12; m++) { s.monthCount += 1; contractsMonthly(s); }
    const done = s.contracts.find(x => x.id === 1);
    T("TRD: قرارداد تکمیل و تا ۱۲ ماه نگه داشته می‌شود", done?.status === "completed" && done?.endedAtMonth !== undefined, done?.status);
    // نکول مالی: واردکنندهٔ ورشکسته (ISS-TRD-FE06-6)
    s.contracts = [{
      id: 2, from: "DEU", to: "FRA",
      terms: { good: "oil", volume: 50, price: 90, priceModel: "fixed", durationMonths: 6, paymentTerms: "lc", currency: "USD", sanctionsClause: true, forceMajeure: true },
      schedule: Array.from({ length: 6 }, () => ({ month: 1, qty: 50 / 6, shipped: 0, route: "دریایی", inTransit: 0, delayed: 0 })),
      delivered: 0, paid: 0, status: "active", breachCount: 0, goodwill: 60,
    }];
    FRA.treasury = -500; // ورشکسته
    contractsMonthly(s);
    const ct2 = s.contracts.find(x => x.id === 2);
    T("TRD: واردکنندهٔ ورشکسته → نکول مالی", ct2?.status === "defaulted", ct2?.status);
    const errs: string[] = []; assertFiniteDeep(s.contracts, "contracts", errs);
    T("TRD: بدون NaN/Inf در قراردادها", errs.length === 0, errs.slice(0, 3).join(","));
    // قیمت مؤثر هر سه مدل (ISS-TRD-FE06-7)
    const p1 = effectivePrice({ good: "oil", volume: 1, price: 90, priceModel: "fixed", durationMonths: 1, paymentTerms: "lc", currency: "USD", sanctionsClause: true, forceMajeure: true }, 200);
    const p2 = effectivePrice({ good: "oil", volume: 1, price: 90, priceModel: "floor_ceiling", durationMonths: 1, paymentTerms: "lc", currency: "USD", sanctionsClause: true, forceMajeure: true, floor: 85, ceiling: 125 }, 200);
    const p3 = effectivePrice({ good: "oil", volume: 1, price: 90, priceModel: "spot_plus_premium", durationMonths: 1, paymentTerms: "lc", currency: "USD", sanctionsClause: true, forceMajeure: true, premium: 3 }, 80);
    T("TRD: قیمت مؤثر — fixed/floor_ceiling/spot+premium", p1 === 90 && p2 === 125 && p3 === 83, `${p1}/${p2}/${p3}`);
  } catch (e) { T("TRD: قراردادها", false, String(e)); }

  // ── GEO-003: رستِر زمین و اقلیم در تفکیک استان — پوشش کامل + نمونه‌گیری + قطعیت
  try {
    const s = newGame("IRN", 42);
    const terrains = new Set(["mountain", "plain", "desert", "forest", "coast"]);
    const zones = new Set(["tropical", "arid", "temperate", "continental", "polar"]);
    let total = 0, bad = 0;
    for (const iso in s.provinces) for (const p of s.provinces[iso]) {
      total++;
      if (!terrains.has(p.terrain) || !zones.has(p.climate)) bad++;
    }
    T("GEO: هر استان terrain و climate معتبر دارد", total >= 150 && bad === 0, `${total} استان، ${bad} نامعتبر`);
    // قطعیت: seed یکسان → رستِر یکسان
    const s2b = newGame("IRN", 42);
    const same = JSON.stringify(s.provinces.IRN.map(p => [p.id, p.climate])) === JSON.stringify(s2b.provinces.IRN.map(p => [p.id, p.climate]));
    T("GEO: رستِر اقلیم قطعی است (seed یکسان)", same);
    // نمونه‌گیری — سازگار با مدل مستند (docs/geo-province-raster.md):
    // مصر (بیابان غالب) → خشک؛ روسیه (جمعیت‌وزنی مسکو/پترزبورگ ۵۵–۶۰°) → قاره‌ای
    const zEGY = aggregateProvinceZones(s.provinces.EGY);
    const zRUS = aggregateProvinceZones(s.provinces.RUS);
    T("GEO: نمونه‌گیری — مصر خشک، روسیه قاره‌ای", zEGY === "arid" && zRUS === "continental", `${zEGY}/${zRUS}`);
    // تنوع درون‌کشوری: برزیل هم حاره‌ای هم معتدل دارد؛ همهٔ استان‌های بیابانی خشک‌اند
    const braZones = new Set(s.provinces.BRA.map(p => p.climate));
    T("GEO: برزیل هم اقلیم حاره‌ای هم معتدل دارد", braZones.has("tropical") && braZones.has("temperate"), [...braZones].join(","));
    const desertsOk = Object.values(s.provinces).flat().every(p => p.terrain !== "desert" || p.climate === "arid");
    T("GEO: هر استان بیابانی اقلیم خشک دارد", desertsOk);
    // شمالی‌ترین استان سردترین کلاس را دارد
    const all = Object.values(s.provinces).flat();
    const northmost = all.reduce((a, b) => (b.lat > a.lat ? b : a));
    T("GEO: شمالی‌ترین استان قطبی است", northmost.climate === "polar", `${northmost.id} @${northmost.lat}°`);
    // تناقض‌سنجی: provinceZone با باند عرضی سازگار است
    const zoneOk = [0, 10, 20, 30, 35, 50, 57, 70, -5, -20, -30, -47, -65].every(lat => {
      const z = provinceZone(lat); const a = Math.abs(lat);
      return (a < 23.5) === (z === "tropical") && (a >= 23.5 && a < 45) === (z === "temperate") && (a >= 45 && a < 60) === (z === "continental") && a >= 60 === (z === "polar");
    });
    T("GEO: باندهای عرضی provinceZone سازگارند", zoneOk);
  } catch (e) { T("GEO: رستِر استان", false, String(e)); }

  // ── RES-TK050: جایگزینی/بازیافت/بهره‌وری در پاسخ به کمیابی — پارامترهای برون‌خطی
  try {
    const s = newGame("JPN", 77);
    const JPN = s.countries.JPN;
    for (const iso in s.countries) if (!s.countries[iso].sim) s.countries[iso].sim = initSim(s.countries[iso], () => 0.5);
    // کمیابی مصنوعی: گاز ۳× مرجع → جایگزینی و بازیافت و بهره‌وری باید بالا بروند
    s.market.gas = 4.2 * 3; // گران‌تر از مرجع ۴٫۲
    s.market.oil = 40;      // ارزان‌تر از گاز (صرفهٔ جایگزینی مثبت)
    for (let m = 0; m < 24; m++) simMonthly(s, JPN);
    const subst = JPN.sim?.substShare?.gas ?? 0;
    const ss = JPN.sim?.secondarySupply?.ore ?? 0;
    const eff = JPN.sim?.demandEfficiency?.gas ?? 0;
    T("RES: کمیابی گاز → سهم جایگزینی بالا می‌رود", subst > 0.02, subst.toFixed(3));
    T("RES: عرضهٔ ثانویهٔ بازیافتی فعال است", ss > 0.05, ss.toFixed(3));
    T("RES: کمیابی پیوسته → بهبود بهره‌وری مصرف", eff > 0.02, eff.toFixed(3));
    T("RES: سقف‌ها رعایت می‌شوند", subst <= SUBST_PARAMS.maxSubstShare && eff <= SUBST_PARAMS.effGainMax + 1e-9, `${subst.toFixed(2)}/${eff.toFixed(2)}`);
    // پارامترها برون‌خطی‌اند: مقدار پیش‌فرض در بازهٔ منطقی و در کاتالوگ قابل تغییر
    T("RES: پارامترهای SUBST_PARAMS برون‌خطی و منطقی", SUBST_PARAMS.substSpeed > 0 && SUBST_PARAMS.substSpeed < 1 && SUBST_PARAMS.maxSubstShare <= 1 && RES_CATALOG.every(x => x.priceRef > 0));
    // بدون کمیابی: جایگزینی به صفر بازمی‌گردد
    const s5 = newGame("JPN", 78);
    const J2 = s5.countries.JPN;
    for (const iso in s5.countries) if (!s5.countries[iso].sim) s5.countries[iso].sim = initSim(s5.countries[iso], () => 0.5);
    s5.market.gas = 4.2; s5.market.oil = 80;
    J2.sim!.substShare = { gas: 0.3 };
    for (let m = 0; m < 30; m++) simMonthly(s5, J2);
    T("RES: بدون کمیابی → جایگزینی به صفر میل می‌کند", (J2.sim?.substShare?.gas ?? 1) < 0.05, (J2.sim?.substShare?.gas ?? 1).toFixed(3));
  } catch (e) { T("RES: جایگزینی/بازیافت", false, String(e)); }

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
