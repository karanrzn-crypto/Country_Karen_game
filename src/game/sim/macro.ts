// ─── MAC: اقتصاد کلان و مالی — ۲۴ ویژگی WBS M2 (TK002..TK006) ────────────
import type { Country, GameState } from "../types";
import type { FeedSection } from "./types";
import { clamp, gdpB, addNewsOnce } from "../economy";
import { nextRand } from "../rng";

const dev = (c: Country) => clamp(c.gdpPc / 60, 0.04, 1);

// ═══ TK002 — مکانیک هسته ═══
export function macMonthly(s: GameState, c: Country): void {
  const a = c.sim; if (!a) return;
  const d = dev(c), M = c.macro, gdp = gdpB(c), pol = c.pol.policies;

  // MAC-FE01: حساب‌های ملی — سهم‌های تقاضا (سادهٔ SNA)
  const ac = a.accounts;
  const cT = clamp(0.86 - d * 0.12 + (a.household.savingsRate < 8 ? 0.03 : 0), 0.55, 0.93);
  const iT = clamp(0.14 + d * 0.12 + M.cycle * 0.02 - (c.macro.inflation > 25 ? 0.04 : 0), 0.08, 0.34);
  const gT = clamp((c.tax + c.wel + c.inf) / 100 + 0.06, 0.1, 0.38);
  ac.c += (cT - ac.c) * 0.02; ac.i += (iT - ac.i) * 0.02; ac.g += (gT - ac.g) * 0.02;
  ac.nx = clamp(1 - ac.c - ac.i - ac.g, -0.15, 0.25);
  ac.vaAgr = c.sectors.agr; ac.vaInd = c.sectors.ind; ac.vaServ = c.sectors.serv;
  ac.gdpRealB = gdp; ac.gdpNominalB = gdp * M.cpi / 100;
  ac.deflator = M.cpi;

  // MAC-FE02: واقعی/اسمی — تورم GDP-deflator با CPI همگرا
  M.gdpReal = gdp; M.gdpNominal = ac.gdpNominalB;

  // MAC-FE03: سنجش CPI — سبد و هسته/کل
  const cp = a.cpiS;
  cp.foodShare = clamp(0.42 - d * 0.24, 0.13, 0.5);
  cp.energyShare = clamp(0.12 + ((a.energy.oil + a.energy.gas + a.energy.coal) * 0.05), 0.06, 0.22);
  cp.measured = clamp(cp.measured * 0.85 + M.inflation * 0.15, -3, 240);
  cp.headline = cp.measured;
  cp.core = clamp(cp.core * 0.9 + (cp.measured - cp.foodShare * ((s.market.food - 100) / 100) * 30 - cp.energyShare * ((s.market.oil - 90) / 90) * 25) * 0.1, -2, 90);

  // MAC-FE04: مالیات — پایه‌ها، پایبندی، اقتصاد سایه
  const t = a.tax;
  t.compliance = clamp(t.compliance + ((42 + d * 42 + (pol["anti_corr"] ? 8 : 0) - c.pol.corruption * 0.28) - t.compliance) * 0.015, 12, 96);
  t.shadowShare = clamp(t.shadowShare + ((46 - d * 32 + c.pol.corruption * 0.14) - t.shadowShare) * 0.01, 4, 62);
  const baseSum = t.base.vat + t.base.income + t.base.corporate + t.base.trade + t.base.property + t.base.excise;
  const effRateT = clamp(baseSum / 100 * (t.compliance / 100) * (1 - t.shadowShare / 220), 0.03, 0.52);
  t.effRate += (effRateT - t.effRate) * 0.02;
  t.lafferPeak = clamp(38 + d * 14, 30, 62); // نرخ اوج لافر تقریبی
  // هم‌گام‌سازی با مالیات کلی بازیکن
  t.base.income = clamp(c.tax * 0.55, 0, 45); t.base.vat = clamp(c.tax * 0.3, 0, 25); t.base.corporate = clamp(c.tax * 0.25, 0, 35);

  // MAC-FE05/06: بودجه — اجرا، سرریز، بدهی معوق
  const b = a.budget;
  const planRev = gdp * t.effRate / 12;
  const planExp = gdp * (c.wel + c.inf + c.popS.eduSpend + c.tec.funding + M.budgetPlan.milS) / 100 / 12 + (c.army * 0.045) / 12;
  b.planRev = planRev; b.planExp = planExp;
  b.actualRev = planRev * (0.9 + t.compliance / 500 + (nextRand(s) - 0.5) * 0.05);
  b.actualExp = planExp * clamp(1 + c.pol.corruption / 400 + (c.atWar.length ? 0.08 : 0), 0.95, 1.3);
  b.executionRate = clamp(b.actualExp / Math.max(1e-6, planExp) * 100, 60, 135);
  b.overrun = clamp(b.executionRate - 100, -20, 40);
  b.arrears = Math.max(0, b.arrears * 0.98 + (b.actualExp - b.actualRev > 0 && c.treasury < 0 ? (b.actualExp - b.actualRev) * 0.2 : 0));

  // MAC-FE07/08: بدهی — ساختار، CDS، رتبه، پایداری
  const dbt = a.debt;
  dbt.domestic += (c.debt * 0.62 - dbt.domestic) * 0.02;
  dbt.foreign = Math.max(0, c.debt - dbt.domestic);
  dbt.avgMaturity = clamp(dbt.avgMaturity + ((4 + d * 5) - dbt.avgMaturity) * 0.01, 1.5, 12);
  const dr = c.debt / Math.max(gdp, 0.1);
  dbt.cdsSpread = clamp(60 + dr * 380 + (M.inflation - 4) * 14 + (c.stability < 45 ? 120 : 0) - d * 90, 20, 4200);
  const ratingScore = clamp(22 - dr * 8 - (M.inflation - 3) * 0.35 - dbt.cdsSpread / 300 + d * 8 + (dbt.defaultHistory > 0 ? -4 : 0), 0, 23);
  const RATINGS = ["D", "C", "CCC-", "CCC", "CCC+", "B-", "B", "B+", "BB-", "BB", "BB+", "BBB-", "BBB", "BBB+", "A-", "A", "A+", "AA-", "AA", "AA+", "AAA-", "AAA"];
  dbt.rating = RATINGS[Math.round(clamp(ratingScore, 0, 21))];
  dbt.sustainabilityGap = clamp((dr - 0.85) * 12 + (M.inflation > 15 ? 3 : 0) + (c.treasury < 0 ? 2.5 : 0), -6, 24);
  // نکول: بازسازی بدهی (رویداد نادر اما واقعی)
  if (dr > 2.6 && nextRand(s) < 0.15) {
    dbt.defaultHistory += 1; c.debt *= 0.5; c.stability = clamp(c.stability - 12, 0, 100);
    addNewsOnce(s, "econ", `${c.name}: نکول sovereign — رتبهٔ اعتباری به «${dbt.rating}» سقوط کرد.`, c.iso3);
  }

  // MAC-FE10: چرخهٔ تجاری (بروزرسانی از econMonthly گرفته می‌شود؛ اینجا فاصلهٔ تولید)
  const outputGap = M.cycle * 3.2;
  // MAC-FE13: تثبیت‌کننده‌های خودکار
  const st = a.stabilizers;
  st.autoStab = clamp(0.15 + t.effRate * 1.3 + (c.wel / 16) * 0.3, 0.05, 0.85);
  st.policyLagMonths = clamp(5 + (1 - d) * 5 + c.pol.corruption / 25, 2, 14);
  st.fiscalSpace = clamp(90 - dr * 55 - dbt.sustainabilityGap * 2.2, -30, 80);
  st.countercyclicalIdx = clamp(st.countercyclicalIdx * 0.95 + (outputGap < -1 ? 0.3 : outputGap > 2 ? -0.2 : 0.05) * (st.fiscalSpace > 15 ? 1.6 : 0.4), -1, 1);

  // MAC-FE15: تاب‌آوری — تنوع، پوشش، جایگزینی
  const r = a.resilience;
  const expoShares: number[] = [];
  for (const k of ["oil", "gas", "ore", "tech", "food"] as const) {
    const out = k === "oil" ? (c.sim!.ops.oil?.output ?? 0) : k === "gas" ? (c.sim!.ops.gas?.output ?? 0) : k === "ore" ? (c.sim!.ops.ore?.output ?? 0) : k === "tech" ? c.tec.lv.inf * 6 : ((c as Country & { foodSec?: number }).foodSec ?? 60) / 12;
    expoShares.push(clamp(out, 0, 20));
  }
  const es = expoShares.reduce((x, y) => x + y, 0) || 1;
  let hhi = 0; for (const e of expoShares) hhi += Math.pow(e / es, 2);
  r.diversification = clamp(100 - hhi * 82 - (expoShares.filter(e => e < 0.1).length) * 4, 5, 98);
  r.fxHedge = clamp(r.fxHedge + ((d * 62) - r.fxHedge) * 0.01, 2, 92);
  r.importSubstitution = clamp(r.importSubstitution + (c.sim!.indAnalytics.importDependence < 40 ? 0.1 : -0.05), 2, 80);
  r.bufferMonths = clamp((c.macro.fxReserves / Math.max(0.05, gdp * 0.22)) * 12, 0.2, 24);
  // ضد-توپُل (MAC-FE15): غول‌ها رشد را با تاب‌آوری بالا ادامه می‌دهند نه با انباشت خام
  if (r.diversification < 30 && gdp > 3000) c.baseGrowth = Math.min(c.baseGrowth, 1.8);

  // MAC-FE16: رژیم ارزی
  const rg = a.regime;
  rg.parallelRate = clamp(rg.parallelRate * 0.92 + (M.inflation > 15 ? 1 + M.inflation / 40 : 1.02) * 0.08, 0.9, 9);
  if (rg.regime === "free") M.freeFloat = true;
  else if (rg.regime === "peg" || rg.regime === "currency_board") {
    M.freeFloat = false;
    if (M.inflation > 12 && M.fxReserves < gdp * 0.02) { rg.regime = "managed"; addNewsOnce(s, "econ", `${c.name}: پگ ارزی فروپاشید — عبور به شناور مدیریت‌شده.`, c.iso3); }
  }
  rg.convertibility = clamp(rg.convertibility + ((c.sanctionedBy.length > 2 ? 22 : 68 + d * 30) - rg.convertibility) * 0.02, 5, 100);

  // MAC-FE17/18: بانک مرکزی و ابزارها
  const cb = a.cb;
  cb.independence = clamp(cb.independence + ((c.govt === "democracy" ? 72 : c.govt === "hybrid" ? 48 : 28) - cb.independence) * 0.01, 5, 95);
  cb.inflationTarget = 2 + (c.govt === "authoritarian" ? 2 : 0);
  // قانون تیلور با تأخیر نهادی
  const taylor = clamp(2 + M.inflation * 1.25 - cb.inflationTarget * 1.2 + M.cycle * 1.4, 0.25, 30);
  cb.policyRate += clamp((taylor - cb.policyRate) * (cb.independence / 100 * 0.3 + 0.05), -0.8, 0.8);
  M.cbRate = clamp(cb.policyRate, 0.25, 30);
  cb.reserveRatio = clamp(cb.reserveRatio + ((7 + (M.inflation > 12 ? 4 : 0)) - cb.reserveRatio) * 0.03, 3, 20);
  cb.omoNet = clamp((cb.policyRate - 4) * -0.02 * gdp / 12, -gdp * 0.004, gdp * 0.004);
  cb.credibility = clamp(cb.credibility + ((100 - Math.abs(M.inflation - cb.inflationTarget) * 5) * (cb.independence / 100) - cb.credibility) * 0.02, 5, 98);

  // MAC-FE19: انتقال پولی
  const tr = a.transmission;
  tr.passThrough = clamp(0.4 + cb.credibility / 180 + d * 0.2, 0.3, 0.92);
  tr.creditChannel = clamp(0.35 + (1 - c.sim!.labor.informality / 130) * 0.4, 0.2, 0.9);
  tr.fxChannel = clamp(M.freeFloat ? 0.65 : 0.25, 0.1, 0.85);
  tr.expectationsChannel = clamp(cb.credibility / 115, 0.1, 0.95);

  // MAC-FE21: تنش مالی و بحران — NPL، شکاف اعتباری، فرار سرمایه
  const fs = a.stress;
  fs.nplRatio = clamp(fs.nplRatio + ((4 + (M.inflation > 20 ? 6 : 0) + (c.stability < 45 ? 5 : 0) + (M.unemployment > 14 ? 4 : 0) - d * 2.5) - fs.nplRatio) * 0.03, 0.5, 42);
  fs.creditGap = clamp(fs.creditGap * 0.92 + M.cycle * 2.2, -12, 22);
  fs.bankCapital = clamp(fs.bankCapital + ((15 + d * 4 - (fs.nplRatio > 10 ? 4 : 0)) - fs.bankCapital) * 0.02, 3, 24);
  fs.capitalFlight = clamp((M.inflation > 25 ? gdp * 0.004 : 0) + (c.stability < 40 ? gdp * 0.003 : 0) + (rg.parallelRate > 1.6 ? gdp * 0.002 : 0), 0, gdp * 0.012);
  M.fxReserves = Math.max(0, M.fxReserves - fs.capitalFlight / 12);
  fs.index = clamp(fs.nplRatio * 1.8 + Math.max(0, fs.creditGap) * 1.5 + (fs.bankCapital < 10 ? 22 : 0) + (rg.parallelRate > 1.5 ? 16 : 0) + (c.macro.inflation > 30 ? 15 : 0), 0, 100);
  fs.crisisProb = clamp(fs.index * 0.7 + (dr > 1.8 ? 12 : 0), 0, 95);
  // بحران واقعی (MAC-FE22): وام‌دهی اضطراری / ریاضت
  if (fs.index > 68 && nextRand(s) < 0.1) {
    c.approval = clamp(c.approval - 5, 0, 100); c.stability = clamp(c.stability - 6, 0, 100);
    addNewsOnce(s, "econ", `${c.name}: بحران مالی! بانک‌ها در تنگنا؛ احتمال بحران ${fs.crisisProb.toFixed(0)}٪.`, c.iso3);
    if (c.iso3 !== s.playerIso) { c.wel = Math.max(1, c.wel - 0.5); }
  }

  // MAC-FE23: تعامل نهادی مالی-پولی — استقلال CB توسط قدرت سیاسی
  if (c.pol.emergency > 0 && cb.independence > 40) cb.independence -= 0.5;
  if (M.moneyPrint > 2 && cb.credibility > 50) cb.credibility -= 0.8;
}

// ═══ TK003 — مسیرهای خطا ═══
export function macEdgeGuards(c: Country): void {
  const a = c.sim; if (!a) return;
  const ac = a.accounts;
  const sum4 = ac.c + ac.i + ac.g + Math.max(0, ac.nx);
  if (!isFinite(sum4) || sum4 < 0.5 || sum4 > 1.6) { ac.c = 0.72; ac.i = 0.2; ac.g = 0.16; ac.nx = -0.08; }
  else { const k = 1 / sum4; ac.c *= k; ac.i *= k; ac.g *= k; }
  a.cpiS.measured = clamp(a.cpiS.measured, -5, 300);
  a.cpiS.core = clamp(a.cpiS.core, -3, 120);
  a.tax.effRate = clamp(a.tax.effRate, 0.02, 0.55);
  for (const k of Object.keys(a.tax.base) as (keyof typeof a.tax.base)[]) a.tax.base[k] = clamp(a.tax.base[k], 0, 60);
  a.budget.executionRate = clamp(a.budget.executionRate, 40, 150);
  a.budget.arrears = clamp(a.budget.arrears, 0, gdpB(c) * 0.3);
  a.debt.domestic = clamp(a.debt.domestic, 0, gdpB(c) * 4);
  a.debt.foreign = clamp(a.debt.foreign, 0, gdpB(c) * 4);
  a.debt.cdsSpread = clamp(a.debt.cdsSpread, 15, 5000);
  a.debt.avgMaturity = clamp(a.debt.avgMaturity, 1, 15);
  const rs = a.debt.rateStructure; const rsum = rs.short + rs.mid + rs.long;
  if (!isFinite(rsum) || rsum <= 0) { rs.short = 0.3; rs.mid = 0.4; rs.long = 0.3; } else { rs.short /= rsum; rs.mid /= rsum; rs.long /= rsum; }
  a.stabilizers.fiscalSpace = clamp(a.stabilizers.fiscalSpace, -40, 90);
  a.stabilizers.autoStab = clamp(a.stabilizers.autoStab, 0.03, 0.9);
  a.resilience.diversification = clamp(a.resilience.diversification, 3, 99);
  a.resilience.bufferMonths = clamp(a.resilience.bufferMonths, 0, 26);
  a.regime.parallelRate = clamp(a.regime.parallelRate, 0.85, 12);
  a.regime.convertibility = clamp(a.regime.convertibility, 0, 100);
  a.cb.policyRate = clamp(a.cb.policyRate, 0.25, 32);
  a.cb.credibility = clamp(a.cb.credibility, 2, 99);
  for (const k of ["passThrough", "creditChannel", "fxChannel", "expectationsChannel"] as const) a.transmission[k] = clamp(a.transmission[k], 0.05, 0.95);
  a.stress.index = clamp(a.stress.index, 0, 100);
  a.stress.nplRatio = clamp(a.stress.nplRatio, 0.2, 45);
  a.stress.bankCapital = clamp(a.stress.bankCapital, 1, 26);
  a.stress.crisisProb = clamp(a.stress.crisisProb, 0, 97);
  a.stress.capitalFlight = clamp(a.stress.capitalFlight, 0, gdpB(c) * 0.02);
}

// ═══ TK004 — AI: سیاست ضدچرخه‌ای ═══
export function macAiDecide(s: GameState, c: Country): void {
  const a = c.sim; if (!a) return;
  const M = c.macro, gdp = gdpB(c);
  // انقباض: تورم بالا → افزایش مالیات/کاهش هزینه
  if (M.inflation > 18 && c.iso3 !== s.playerIso) {
    c.tax = clamp(c.tax + 0.4, 0, 52); c.wel = Math.max(1, c.wel - 0.25); M.moneyPrint *= 0.6;
  }
  // انبساط: رکود و فضا → سرمایه‌گذاری
  if (M.cycle < -0.5 && a.stabilizers.fiscalSpace > 20 && nextRand(s) < 0.1) {
    c.inf = clamp(c.inf + 0.35, 0, 14);
    if (c.iso3 === s.playerIso) addNewsOnce(s, "econ", "شورای پولی: پیشنهاد بستهٔ محرک زیرساختی در میز است.", c.iso3);
  }
  // بحران بدهی → ریاضت
  if (a.debt.sustainabilityGap > 10 && c.iso3 !== s.playerIso) { c.wel = Math.max(1, c.wel - 0.4); c.tax = clamp(c.tax + 0.3, 0, 52); }
  // تنش مالی → نرخ بهرهٔ اضطراری
  if (a.stress.index > 70) a.cb.policyRate = clamp(a.cb.policyRate + 0.6, 0.25, 32);
}

// ═══ TK005 — فید UI ═══
export function macFeed(c: Country): FeedSection[] {
  const a = c.sim; if (!a) return [];
  const tone = (ok: boolean) => (ok ? "good" : "bad") as "good" | "bad";
  return [
    {
      title: "حساب‌های ملی",
      rows: [
        { k: "GDP واقعی / اسمی", v: `${a.accounts.gdpRealB.toFixed(0)} / ${a.accounts.gdpNominalB.toFixed(0)} میلیارد $`, tone: "neutral" },
        { k: "سهم مصرف/سرمایه/دولت", v: `${(a.accounts.c * 100).toFixed(0)}٪ / ${(a.accounts.i * 100).toFixed(0)}٪ / ${(a.accounts.g * 100).toFixed(0)}٪`, tone: "neutral" },
        { k: "تورم CPI (کل/هسته)", v: `${a.cpiS.headline.toFixed(1)}٪ / ${a.cpiS.core.toFixed(1)}٪`, tone: tone(a.cpiS.headline < 8) },
        { k: "نرخ مؤثر مالیات", v: (a.tax.effRate * 100).toFixed(1) + "٪ GDP", tone: "neutral" },
        { k: "پایبندی مالیاتی", v: a.tax.compliance.toFixed(0) + "٪", tone: tone(a.tax.compliance > 60) },
        { k: "اقتصاد سایه", v: a.tax.shadowShare.toFixed(0) + "٪", tone: a.tax.shadowShare > 35 ? "bad" : "good" },
      ],
    },
    {
      title: "بودجه و بدهی",
      rows: [
        { k: "اجرأ بودجه", v: a.budget.executionRate.toFixed(0) + "٪ (سرریز " + a.budget.overrun.toFixed(1) + "٪)", tone: tone(a.budget.overrun < 8) },
        { k: "بدهی داخلی/خارجی", v: `${a.debt.domestic.toFixed(0)} / ${a.debt.foreign.toFixed(0)} میلیارد $`, tone: "neutral" },
        { k: "رتبهٔ اعتباری / CDS", v: `${a.debt.rating} / ${a.debt.cdsSpread.toFixed(0)}bp`, tone: tone(a.debt.cdsSpread < 400) },
        { k: "میانگین سررسید", v: a.debt.avgMaturity.toFixed(1) + " سال", tone: tone(a.debt.avgMaturity > 4) },
        { k: "شکاف پایداری بدهی", v: a.debt.sustainabilityGap.toFixed(1) + "٪ GDP", tone: tone(a.debt.sustainabilityGap < 5) },
        { k: "فضای مالی", v: a.stabilizers.fiscalSpace.toFixed(0) + "٪ GDP", tone: tone(a.stabilizers.fiscalSpace > 20) },
      ],
    },
    {
      title: "پول و بانک مرکزی",
      rows: [
        { k: "نرخ سیاستی", v: a.cb.policyRate.toFixed(2) + "٪", tone: "neutral" },
        { k: "استقلال بانک مرکزی", v: a.cb.independence.toFixed(0) + "/۱۰۰", tone: tone(a.cb.independence > 55) },
        { k: "اعتبار سیاستی", v: a.cb.credibility.toFixed(0) + "/۱۰۰", tone: tone(a.cb.credibility > 60) },
        { k: "رژیم ارزی", v: a.regime.regime === "free" ? "شناور آزاد" : a.regime.regime === "managed" ? "شناور مدیریت‌شده" : a.regime.regime === "peg" ? "پگ" : a.regime.regime, tone: "neutral" },
        { k: "نرخ موازی/رسمی", v: a.regime.parallelRate.toFixed(2) + "×", tone: tone(a.regime.parallelRate < 1.3) },
        { k: "شاخص تنش مالی", v: a.stress.index.toFixed(0) + "/۱۰۰ (بحران " + a.stress.crisisProb.toFixed(0) + "٪)", tone: tone(a.stress.index < 45) },
        { k: "NPL بانک‌ها", v: a.stress.nplRatio.toFixed(1) + "٪", tone: tone(a.stress.nplRatio < 8) },
        { k: "تنوع صادراتی", v: a.resilience.diversification.toFixed(0) + "/۱۰۰", tone: tone(a.resilience.diversification > 45) },
      ],
    },
  ];
}
