// ─── POP: شبیه‌سازی جمعیت عمیق — ۲۲ ویژگی WBS M2 (TK002..TK006) ──────────
import type { Country, GameState } from "../types";
import type { SimState, FeedSection } from "./types";
import { clamp } from "../economy";
import { gdpB } from "../economy";
import { addNewsOnce } from "../economy";
import { nextRand } from "../rng";

const dev = (c: Country) => clamp(c.gdpPc / 60, 0.04, 1);

// ═══ TK002 — مکانیک هسته ═══
export function popMonthly(s: GameState, c: Country): void {
  const sim = c.sim; if (!sim) return;
  const P = sim, pop = c.pop, d = dev(c);
  const pol = c.pol.policies;

  // POP-FE01/02: باروری — TFR به باروری مطلوب همگرا + سیاست‌ها + زنان تحصیل‌کرده
  const wanted = clamp(1.6 + (1 - d) * 1.9 + (pol["baby_boost"] ? 0.35 : 0) - P.skills.tertiary / 100 * 0.25, 1.05, 5.2);
  P.fertility.wantedFertility = wanted;
  P.fertility.tfr = clamp(P.fertility.tfr + (wanted - P.fertility.tfr) * 0.02 + (pol["uhc"] ? 0.01 : 0) - (P.fertility.contraceptivePrevalence < 40 && d > 0.3 ? 0.01 : 0), 0.85, 7.2);
  P.fertility.contraceptivePrevalence = clamp(P.fertility.contraceptivePrevalence + (30 + d * 45 - P.fertility.contraceptivePrevalence) * 0.015, 5, 88);
  P.fertility.teenBirths = clamp(P.fertility.teenBirths + ((45 * (1 - d) + 8) - P.fertility.teenBirths) * 0.02, 2, 120);
  // توزیع ASFR: وزن گروه‌های ۲۰-۳۴
  const asfrSum = P.fertility.asfr.reduce((a, b) => a + b, 0) || 1;
  const targetAsfr = P.fertility.tfr * 1000 / 30; // نرمال‌سازی تقریبی
  for (let i = 0; i < P.fertility.asfr.length; i++) P.fertility.asfr[i] = clamp(P.fertility.asfr[i] * (0.985 + 0.015 * targetAsfr / (asfrSum / P.fertility.asfr.length || 1)), 4, 320);

  // POP-FE03: مرگ‌میر — جدول عمر؛ امید زندگی با سلامت/فقر/جنگ
  const leTarget = clamp(56 + d * 26 + P.services.healthCap * 0.09 - c.atWar.length * 2.5 - P.shock.severity * 0.05, 46, 93);
  P.mortality.lifeExp = clamp(P.mortality.lifeExp + (leTarget - P.mortality.lifeExp) * 0.02, 45, 93);
  P.mortality.lifeExp65 = clamp(P.mortality.lifeExp - 12 + d * 4, 12, 22);
  P.mortality.infantMortality = clamp(P.mortality.infantMortality * 0.97 + (35 * (1 - d) + 3) * 0.03 - (pol["uhc"] ? 0.4 : 0), 1.5, 110);
  P.mortality.maternalMortality = clamp(P.mortality.maternalMortality * 0.97 + (280 * (1 - d) + 8) * 0.03 - (P.services.sanitation > 70 ? 1 : 0), 2, 850);
  P.mortality.epidemicLoad = clamp(P.mortality.epidemicLoad * 0.95 + (P.services.healthCap < 40 ? 6 : 0) + (c.env.pollution > 60 ? 3 : 0) + (P.shock.kind === "epidemic" ? P.shock.severity * 0.5 : 0), 0, 100);
  // به‌روزرسانی qx از امید زندگی (جدول سادهٔ کوآرت)
  for (let i = 0; i < 17; i++) {
    const ageFactor = Math.pow(1.11, i); // مرگ‌ومیر نمایی با سن
    P.mortality.qx[i] = clamp((1 / (P.mortality.lifeExp * ageFactor)) * 12, 0.004, 260);
  }

  // POP-FE04: تکامل کوهورت‌ها — تولد وارد کوهورت ۰، مرگ خروج، سنی‌شدن
  const birthsPm = (P.fertility.tfr / 2.05 / 1000) * pop / 12 * (pop > 0 ? 1 : 0); // تقریب: TFR→CBR
  const cbr = clamp(P.fertility.tfr * 10.5 * (1 - P.cohorts[9] * 0.3), 6, 48) / 1000;
  const births = cbr * pop / 12;
  const cdr = clamp(1000 / P.mortality.lifeExp * 1.05, 5, 26) / 1000;
  const deaths = cdr * pop / 12 + c.atWar.reduce((a, e) => a + pop * 0.00006, 0);
  void birthsPm;
  // شیفت سالانه (هر ۱۲ ماه یک پلهٔ سنی): انتقال ۱/۱۲ هر گروه به بعدی
  for (let i = 16; i >= 1; i--) {
    const move = P.cohorts[i - 1] / 12 * (1 - P.mortality.qx[i] / 1000);
    P.cohorts[i] += move; P.cohorts[i - 1] -= move;
  }
  P.cohorts[0] += births / Math.max(pop, 0.01) * 12 / 17 - P.cohorts[0] * P.mortality.qx[0] / 1000 / 12;
  for (let i = 0; i < 17; i++) P.cohorts[i] = Math.max(0, P.cohorts[i]);
  const tot = P.cohorts.reduce((a, b) => a + b, 0) || 1;
  for (let i = 0; i < 17; i++) P.cohorts[i] = P.cohorts[i] / tot * 1000;
  c.pop = Math.max(0.05, c.pop + births - deaths + P.migration.intlNet / 12);
  // آینه‌های قدیمی PopStruct
  c.popS.birthRate = cbr * 1000; c.popS.deathRate = cdr * 1000;
  c.popS.lifeExp = P.mortality.lifeExp;

  // POP-FE05: مشارکت نیروی کار + اشتغال بخشی
  const partTarget = clamp(48 + d * 22 + (P.skills.secondary > 70 ? 3 : 0) + (pol["uhc"] ? 2 : 0) - P.mortality.epidemicLoad * 0.04, 36, 74);
  P.labor.partRate += (partTarget - P.labor.partRate) * 0.015;
  const agrEmpT = clamp(c.sectors.agr * 1.7, 0.02, 0.65);
  P.labor.bySector[0] += (agrEmpT - P.labor.bySector[0]) * 0.01;
  const indEmpT = clamp(c.sectors.ind * 1.15, 0.08, 0.42);
  P.labor.bySector[1] += (indEmpT - P.labor.bySector[1]) * 0.01;
  P.labor.bySector[2] = clamp(1 - P.labor.bySector[0] - P.labor.bySector[1], 0.15, 0.85);
  P.labor.informality = clamp(P.labor.informality + ((72 - d * 48 - (c.stability - 50) * 0.15) - P.labor.informality) * 0.015, 4, 88);
  P.labor.unionDensity = clamp(P.labor.unionDensity + ((8 + d * 32 * (c.govt === "authoritarian" ? 0.3 : 1)) - P.labor.unionDensity) * 0.02, 1, 75);
  P.labor.underemployment = clamp(c.macro.unemployment * 0.6 + P.labor.informality * 0.18, 1, 45);

  // POP-FE06: بیکاری و دستمزد — اوکان + مذاکرهٔ دستمزد
  const wagePressure = (c.macro.inflation - 3) * 0.05 + (c.macro.unemployment < 6 ? 0.3 : -0.15) + (pol["min_wage"] ? 0.5 : 0);
  P.labor.wageIndex = clamp(P.labor.wageIndex * (1 + clamp(wagePressure, -0.01, 0.012) / 12 * 12), 40, 400);
  P.labor.minWagePc = clamp(P.labor.minWagePc + ((pol["min_wage"] ? 0.75 : 0.45) - P.labor.minWagePc) * 0.03, 0.2, 1.6);

  // POP-FE07: مهارت — انباشت با بودجهٔ آموزش/کیفیت
  const eduSpend = c.popS.eduSpend;
  P.skills.primary = clamp(P.skills.primary + (eduSpend > 3 ? 0.12 : 0.02) + (d > 0.6 ? 0.05 : 0), 25, 99.5);
  P.skills.secondary = clamp(P.skills.secondary + (eduSpend > 3.5 ? 0.15 : 0.03) + (d > 0.5 ? 0.04 : 0), 12, 99);
  P.skills.tertiary = clamp(P.skills.tertiary + (eduSpend > 4.5 && P.skills.secondary > 60 ? 0.13 : 0.02) + (pol["free_edu"] ? 0.1 : 0), 1, 85);
  P.skills.quality = clamp(P.skills.quality + (350 + d * 300 + eduSpend * 12 - P.skills.quality) * 0.01, 300, 640);
  P.skills.stemShare = clamp(P.skills.stemShare + ((16 + d * 12) - P.skills.stemShare) * 0.01, 8, 42);
  P.skills.adultLiteracy = clamp(P.skills.adultLiteracy + ((P.skills.primary - 8) * 0.01), 20, 99.4);
  P.skills.humanCapital = clamp(P.skills.primary * 0.25 + P.skills.secondary * 0.35 + P.skills.tertiary * 0.2 + (P.skills.quality - 300) / 340 * 20, 5, 100);

  // POP-FE08: گروه‌های اجتماعی — طبقهٔ متوسط با توسعه رشد می‌کند
  const midT = clamp(18 + d * 46 - P.inequality.gini * 30, 8, 68);
  P.groups.class[1] += (midT - P.groups.class[1]) * 0.008;
  P.groups.class[0] = clamp(P.groups.class[0] * 0.999 - (d > 0.5 ? 0.06 : -0.02), 12, 78);
  P.groups.class[2] = clamp(100 - P.groups.class[0] - P.groups.class[1], 2, 35);
  P.groups.urban = clamp(P.groups.urban + P.migration.internalUrban * 0.01, 8, 97);
  P.groups.rural = 100 - P.groups.urban;
  c.popS.urbanShare = P.groups.urban;

  // POP-FE09: حساب‌های خانوار — سبد هزینهٔ انگل
  const incTarget = c.gdpPc * 0.55 * (P.labor.wageIndex / 100);
  P.household.incomePc += (incTarget - P.household.incomePc) * 0.05;
  const engel = clamp(0.45 - Math.log10(Math.max(1, P.household.incomePc)) * 0.11, 0.12, 0.55);
  P.household.spend.food += (engel - P.household.spend.food) * 0.02;
  const rest = 1 - P.household.spend.food;
  const hT = clamp(0.18 + (1 - d) * 0.1, 0.12, 0.3), hlt = clamp(0.1 - d * 0.05, 0.03, 0.12), trT = clamp(0.07 + d * 0.04, 0.05, 0.14), edT = clamp(0.03 + d * 0.04, 0.02, 0.09);
  P.household.spend.housing = rest * hT; P.household.spend.health = rest * hlt; P.household.spend.transport = rest * trT; P.household.spend.education = rest * edT;
  P.household.spend.other = Math.max(0.02, rest - P.household.spend.housing - P.household.spend.health - P.household.spend.transport - P.household.spend.education);
  P.household.savingsRate = clamp(14 + d * 14 - (P.household.spend.food > 0.4 ? 8 : 0) - (c.macro.inflation > 20 ? 5 : 0), -3, 42);
  P.household.debtService = clamp(P.household.debtService + ((c.macro.cbRate + 2) * 0.9 * (1 - d * 0.3) - P.household.debtService) * 0.02, 2, 45);

  // POP-FE10: سطح زندگی — HDI سه‌بخشی
  const leIdx = (P.mortality.lifeExp - 45) / (90 - 45);
  const eduIdx = (P.skills.adultLiteracy / 100 * 0.66 + P.skills.secondary / 100 * 0.33);
  const incIdx = (Math.log10(Math.max(100, P.household.incomePc)) - 2) / (Math.log10(90000) - 2);
  P.living.hdi = clamp((leIdx + eduIdx + clamp(incIdx, 0, 1)) / 3, 0.1, 0.98);
  P.living.servicesAccess = clamp(P.services.waterAccess * 0.25 + P.services.electricityAccess * 0.25 + P.services.healthCap * 0.25 + P.services.eduCap * 0.25, 2, 100);
  P.living.lifeQuality = clamp(P.living.hdi * 60 + P.services.sanitation * 0.18 + (100 - P.mortality.epidemicLoad) * 0.12 - P.inequality.gini * 25, 5, 98);
  P.living.happiness = clamp(P.living.lifeQuality * 0.5 + c.approval * 0.25 + (100 - P.inequality.gini * 100) * 0.12 + (c.atWar.length ? -12 : 6), 5, 95);

  // POP-FE11: نابرابری — جینی/پالما/شکاف منطقه‌ای
  const giniT = clamp(0.62 - d * 0.18 - c.wel * 0.008 + (pol["wealth_tax"] ? -0.03 : 0) + (P.labor.informality > 55 ? 0.05 : 0) - (P.skills.tertiary > 45 ? 0.03 : 0), 0.22, 0.66);
  P.inequality.gini += (giniT - P.inequality.gini) * 0.01;
  P.inequality.palma = clamp(P.inequality.gini * 6.2, 0.8, 5.5);
  P.inequality.wealthGini = clamp(P.inequality.gini + 0.14, 0.35, 0.88);
  const provs = s.provinces[c.iso3];
  if (provs && provs.length > 1) {
    const mx = Math.max(...provs.map(p => p.infra)), mn = Math.min(...provs.map(p => p.infra));
    P.inequality.regionalGap = clamp(1 + (mx - mn) / 60, 1, 3.2);
  }
  c.popS.gini = P.inequality.gini;
  c.popS.poverty = clamp((P.inequality.gini - 0.25) * 90 - d * 22 + (P.household.incomePc < 1500 ? 18 : 0), 0.5, 72);

  // POP-FE12: مهاجرت داخلی و شهرنشینی
  const urbanPull = clamp((P.living.servicesAccess - 45) * 0.08 + (c.env.water < 55 ? 4 : 0), -3, 12);
  P.migration.internalUrban += (urbanPull - P.migration.internalUrban) * 0.03;

  // POP-FE13: مهاجرت بین‌المللی و فرار مغزها
  const drainT = clamp((1 - d) * 30 + (c.stability < 45 ? 25 : 0) + (c.atWar.length ? 30 : 0) + (P.skills.tertiary > 30 && P.labor.wageIndex < 90 ? 15 : 0) - (pol["skill_visa"] ? -10 : 0), 2, 92);
  P.migration.brainDrainIdx += (drainT - P.migration.brainDrainIdx) * 0.02;
  P.migration.skilledEmi = P.migration.brainDrainIdx * c.pop * 0.0022 * (P.skills.tertiary / 60);
  P.migration.returnees = clamp(P.migration.returnees * 0.9 + (c.stability > 65 && d > 0.4 ? P.migration.skilledEmi * 0.15 : 0), 0, 50);
  const netT = clamp((d > 0.5 && c.stability > 55 ? P.migration.brainDrainIdx * -0.06 + c.pop * 0.0012 : -(P.migration.skilledEmi / 1000)) + (c.stability < 35 ? -c.pop * 0.004 : 0), -c.pop * 0.02, c.pop * 0.012);
  P.migration.intlNet += (netT - P.migration.intlNet) * 0.06;
  c.popS.migration = P.migration.intlNet;

  // POP-FE14: پناهندگان — جنگ/فقر تولید می‌کند، ثبات جذب
  if (c.atWar.length) P.refugees.outCountry = clamp(P.refugees.outCountry + c.pop * 0.0011 * c.atWar.length, 0, c.pop * 0.15);
  else P.refugees.outCountry *= 0.985;
  P.refugees.inCountry = clamp(P.refugees.inCountry * 0.99 + (c.stability > 62 && d > 0.35 ? 0.008 : 0), 0, c.pop * 0.08);
  P.refugees.protracted = clamp(P.refugees.inCountry * (P.refugees.camps > 3 ? 0.7 : 0.3), 0, 5);
  c.popS.refugeesIn = P.refugees.inCountry;

  // POP-FE15: شوک‌های جمعیتی
  if (P.shock.monthsLeft > 0) { P.shock.monthsLeft -= 1; if (P.shock.monthsLeft === 0) P.shock.kind = null; }
  else {
    if (c.atWar.length && nextRand(s) < 0.02) { P.shock = { kind: "war_displacement", monthsLeft: 4 + Math.floor(nextRand(s) * 6), severity: 30 + c.atWar.length * 15 }; }
    else if (P.mortality.epidemicLoad > 55 && nextRand(s) < 0.015) { P.shock = { kind: "epidemic", monthsLeft: 3 + Math.floor(nextRand(s) * 9), severity: P.mortality.epidemicLoad }; addNewsOnce(s, "econ", `${c.name}: همه‌گیری — بار بیماری روی نیروی کار سنگین است.`, c.iso3); }
    else if ((c as Country & { foodSec?: number }).foodSec !== undefined && ((c as Country & { foodSec?: number }).foodSec ?? 100) < 25 && nextRand(s) < 0.12) { P.shock = { kind: "famine", monthsLeft: 5, severity: 60 }; }
  }
  if (P.shock.kind === "famine") { c.pop = Math.max(0.05, c.pop * (1 - 0.0008 * P.shock.severity / 60)); P.mortality.qx[0] *= 1.06; P.mortality.qx[16] *= 1.05; }
  if (P.shock.kind === "epidemic") P.labor.partRate -= P.shock.severity * 0.004;

  // POP-FE16: رفاه — پوشش/نشتی/هدف‌گیری
  const welBudget = c.wel;
  P.welfare.coverage = clamp(P.welfare.coverage + ((welBudget > 8 ? 78 : welBudget * 9) + (pol["uhc"] ? 12 : 0) - P.welfare.coverage) * 0.02, 3, 98);
  P.welfare.targetingEff = clamp(45 + c.pol.corruption * -0.25 + d * 25 + (pol["anti_corr"] ? 12 : 0), 15, 95);
  P.welfare.leakage = clamp(100 - P.welfare.targetingEff - 8, 2, 65);
  P.welfare.adminCost = clamp(14 - d * 6, 4, 22);
  P.welfare.programs["food"] = { budgetPct: pol["subsidy_food"] ? 0.35 : 0.05, reach: P.welfare.coverage * 0.9 };
  P.welfare.programs["health"] = { budgetPct: pol["uhc"] ? 0.6 : 0.1, reach: P.welfare.coverage * 0.75 };
  P.welfare.programs["pension"] = { budgetPct: 0.5, reach: clamp(P.pensions.beneficiaries / Math.max(0.1, P.pensions.beneficiaries + c.pop * 0.1) * 100, 10, 95) };

  // POP-FE17: ظرفیت خدمات عمومی — سرمایه‌گذاری/فرسودگی
  const invSv = (c.inf / 100) * 10 + (c.popS.eduSpend / 100) * 8 + (pol["uhc"] ? 3 : 0);
  P.services.healthCap = clamp(P.services.healthCap * 0.992 + invSv * 0.35, 8, 98);
  P.services.eduCap = clamp(P.services.eduCap * 0.993 + invSv * 0.4, 8, 98);
  P.services.waterAccess = clamp(P.services.waterAccess * 0.997 + (d * 1.4 + (c.inf > 5 ? 0.5 : 0)), 15, 99.5);
  P.services.electricityAccess = clamp(P.services.electricityAccess * 0.997 + (d * 1.5 + (c.res.includes("OIL") || c.res.includes("GAS") ? 0.6 : 0)), 12, 99.8);
  P.services.sanitation = clamp(P.services.sanitation * 0.996 + d * 1.2, 8, 99);
  P.services.digitalAccess = clamp(P.services.digitalAccess * 0.99 + (c.tec.lv.inf * 2.2 + d * 3), 3, 97);

  // POP-FE18: بازنشستگی — نسبت وابستگی و موجودی صندوق
  const oldShare = P.cohorts.slice(13).reduce((a, b) => a + b, 0) / 1000;
  const workShare = P.cohorts.slice(4, 13).reduce((a, b) => a + b, 0) / 1000;
  P.pensions.contributors = c.pop * workShare * P.labor.partRate / 100 * (1 - P.labor.informality / 130);
  P.pensions.beneficiaries = c.pop * oldShare * 0.86;
  P.pensions.dependencyRatio = clamp(P.pensions.beneficiaries / Math.max(0.05, P.pensions.contributors), 0.05, 1.2);
  const contrib = P.pensions.contributors * P.household.incomePc * 0.09 / 1000;
  const payout = P.pensions.beneficiaries * P.household.incomePc * (P.pensions.replacementRate / 100) / 1000 / 1.4;
  P.pensions.fundBalance = P.pensions.fundBalance * 1.001 + contrib - payout;
  P.pensions.replacementRate = clamp(P.pensions.replacementRate + ((35 + d * 12 + (pol["pension_up"] ? 12 : 0)) - P.pensions.replacementRate) * 0.01, 12, 78);
  P.pensions.pillar2Assets = clamp(P.pensions.pillar2Assets * 1.003 + (d > 0.45 ? gdpB(c) * 0.0011 : 0), 0, gdpB(c) * 0.9);

  // POP-FE19: مسکن — نسبت قیمت به درآمد با عرضه
  const supplyT = 100 + (pol["housing"] ? 14 : 0) + (c.inf > 6 ? 8 : 0) - (P.migration.internalUrban > 6 ? 10 : 0);
  P.housing.supplyIdx += (supplyT - P.housing.supplyIdx) * 0.02;
  P.housing.priceToIncome = clamp(P.housing.priceToIncome + ((P.housing.supplyIdx < 100 ? 9.5 : 5.5) + P.inequality.regionalGap * 1.5 - P.housing.priceToIncome) * 0.015, 2.2, 18);
  P.housing.rentBurden = clamp((P.housing.priceToIncome - 3) * 6 + 18, 10, 68);
  P.housing.homelessness = clamp((P.housing.priceToIncome - 5) * 0.45 + P.inequality.gini * 9, 0.2, 14);

  // POP-FE20: بازخورد سیاسیِ سطح زندگی
  const livingTrend = P.living.lifeQuality - 50;
  P.popFeedback.livingApproval = clamp(livingTrend * 0.8 + (P.household.savingsRate - 14) * 0.5 - (P.housing.rentBurden > 40 ? 10 : 0) - (c.popS.poverty > 30 ? 12 : 0), -100, 100);
  P.popFeedback.mobilityIdx = clamp(P.groups.class[1] * 1.1 + P.skills.tertiary * 0.3 - P.inequality.gini * 55, 0, 100);
  P.popFeedback.protestRisk = clamp(-P.popFeedback.livingApproval * 0.6 + (P.welfare.coverage < 30 ? 18 : 0) + c.pol.protestLevel * 0.3, 0, 100);
  if (P.popFeedback.protestRisk > 72 && nextRand(s) < 0.08) {
    c.pol.protestLevel = clamp(c.pol.protestLevel + 8, 0, 100);
    addNewsOnce(s, "pol", `${c.name}: اعتراض معیشتی — مردم از گرانی و نابرابری خشمگین‌اند.`, c.iso3);
  }
}

// ═══ TK003 — مسیرهای خطا و حالت‌های مرزی (guardها در انتهای هر ماه) ═══
export function popEdgeGuards(c: Country): void {
  const P = c.sim; if (!P) return;
  const f = P.fertility;
  f.tfr = clamp(f.tfr || 1.8, 0.85, 7.2);
  if (!Array.isArray(f.asfr) || f.asfr.length !== 7) f.asfr = [6, 45, 110, 90, 40, 12, 2];
  if (!Array.isArray(P.cohorts) || P.cohorts.length !== 17 || P.cohorts.some(x => !isFinite(x) || x < 0)) P.cohorts = Array(17).fill(1000 / 17);
  const cs = P.cohorts.reduce((a, b) => a + (isFinite(b) ? b : 0), 0);
  if (cs <= 0) P.cohorts = Array(17).fill(1000 / 17); else for (let i = 0; i < 17; i++) P.cohorts[i] = clamp(P.cohorts[i] / cs * 1000, 0, 400);
  if (!Array.isArray(P.mortality.qx) || P.mortality.qx.length !== 17) P.mortality.qx = Array(17).fill(5);
  P.mortality.qx = P.mortality.qx.map(q => clamp(isFinite(q) ? q : 5, 0.3, 300));
  P.mortality.lifeExp = clamp(P.mortality.lifeExp || 70, 45, 93);
  P.labor.partRate = clamp(P.labor.partRate, 30, 78);
  const bs = P.labor.bySector; const sum3 = bs[0] + bs[1] + bs[2];
  if (!isFinite(sum3) || sum3 <= 0) { bs[0] = 0.3; bs[1] = 0.25; bs[2] = 0.45; } else { bs[0] /= sum3; bs[1] /= sum3; bs[2] /= sum3; }
  const sp = P.household.spend; const sm = sp.food + sp.housing + sp.health + sp.transport + sp.education + sp.other;
  if (!isFinite(sm) || sm <= 0.3 || sm > 1.7) { sp.food = 0.35; sp.housing = 0.18; sp.health = 0.06; sp.transport = 0.08; sp.education = 0.04; sp.other = 0.29; }
  const cl = P.groups.class; const csm = cl[0] + cl[1] + cl[2];
  if (!isFinite(csm) || csm <= 0) { cl[0] = 45; cl[1] = 35; cl[2] = 20; } else { cl[0] = cl[0] / csm * 100; cl[1] = cl[1] / csm * 100; cl[2] = cl[2] / csm * 100; }
  P.inequality.gini = clamp(P.inequality.gini, 0.2, 0.7);
  P.living.hdi = clamp(P.living.hdi, 0.05, 0.99);
  P.pensions.dependencyRatio = clamp(P.pensions.dependencyRatio || 0.3, 0.03, 1.3);
  P.pensions.fundBalance = isFinite(P.pensions.fundBalance) ? clamp(P.pensions.fundBalance, -gdpB(c) * 1.5, gdpB(c) * 2) : 0;
  P.housing.priceToIncome = clamp(P.housing.priceToIncome || 6, 2, 19);
  P.migration.intlNet = clamp(P.migration.intlNet || 0, -c.pop * 0.03, c.pop * 0.02);
  P.refugees.inCountry = Math.max(0, P.refugees.inCountry || 0); P.refugees.outCountry = Math.max(0, P.refugees.outCountry || 0);
  if (P.shock.monthsLeft < 0 || !isFinite(P.shock.monthsLeft)) P.shock = { kind: null, monthsLeft: 0, severity: 0 };
  P.welfare.coverage = clamp(P.welfare.coverage, 0, 100);
  for (const k of ["healthCap", "eduCap", "waterAccess", "electricityAccess", "sanitation", "digitalAccess"] as const) P.services[k] = clamp(P.services[k], 2, 99.9);
  P.popFeedback.livingApproval = clamp(P.popFeedback.livingApproval, -100, 100);
}

// ═══ TK004 — تصمیم‌های AI کشوری ═══
export function popAiDecide(s: GameState, c: Country): void {
  const P = c.sim; if (!P) return;
  // AI رفاه: اگر فقر/اعتراض بالا → یارانه؛ اگر فضا مالی → آموزش
  if (c.popS.poverty > 32 && c.treasury > gdpB(c) * 0.02 && !c.pol.policies["subsidy_food"] && nextRand(s) < 0.1) c.wel = clamp(c.wel + 0.8, 1, 16);
  if (P.popFeedback.protestRisk > 60 && c.wel < 12) c.wel = clamp(c.wel + 0.5, 1, 16);
  if (P.pensions.dependencyRatio > 0.5 && P.pensions.fundBalance < 0) c.popS.eduSpend = Math.min(6, c.popS.eduSpend + 0.05); // سرمایه‌گذاری جایگزین
  if (P.skills.humanCapital < 40 && c.treasury > gdpB(c) * 0.05) c.popS.eduSpend = clamp(c.popS.eduSpend + 0.06, 1, 8);
  if (P.migration.brainDrainIdx > 70 && c.govt !== "authoritarian") { c.approval = clamp(c.approval + 1, 0, 100); c.wel = clamp(c.wel + 0.3, 1, 16); } // نرم‌سازی اجتماعی
  if (P.housing.priceToIncome > 12 && !c.pol.policies["housing"] && nextRand(s) < 0.06) c.inf = clamp(c.inf + 0.4, 0, 14);
}

// ═══ TK005 — فید UI ═══
export function popFeed(c: Country): FeedSection[] {
  const P = c.sim; if (!P) return [];
  const f = (x: number) => x.toFixed(1), p = (x: number) => x.toFixed(0) + "٪";
  return [
    {
      title: "جمعیت و کوهورت‌ها",
      rows: [
        { k: "جمعیت", v: c.pop.toFixed(1) + " میلیون", tone: "neutral" },
        { k: "TFR (باروری کل)", v: f(P.fertility.tfr), tone: P.fertility.tfr < 1.6 ? "bad" : P.fertility.tfr > 3.4 ? "warn" : "good" },
        { k: "امید زندگی", v: f(P.mortality.lifeExp) + " سال", tone: P.mortality.lifeExp < 60 ? "bad" : "good" },
        { k: "مرگ نوزادان", v: f(P.mortality.infantMortality) + " در هزار", tone: P.mortality.infantMortality > 30 ? "bad" : "good" },
        { k: "سالمندان (۶۵+)", v: p(P.cohorts.slice(13).reduce((a, b) => a + b, 0) / 10), tone: "neutral" },
        { k: "شوک فعال", v: P.shock.kind ? P.shock.kind + " (" + P.shock.monthsLeft + " ماه)" : "—", tone: P.shock.kind ? "bad" : "good" },
      ],
    },
    {
      title: "کار و مهارت",
      rows: [
        { k: "مشارکت نیروی کار", v: p(P.labor.partRate), tone: "neutral" },
        { k: "اشتغال غیررسمی", v: p(P.labor.informality), tone: P.labor.informality > 55 ? "bad" : "warn" },
        { k: "شاخص سرمایهٔ انسانی", v: p(P.skills.humanCapital), tone: P.skills.humanCapital < 40 ? "bad" : "good" },
        { k: "تحصیلات عالی", v: p(P.skills.tertiary), tone: "neutral" },
        { k: "فرار مغزها", v: p(P.migration.brainDrainIdx), tone: P.migration.brainDrainIdx > 60 ? "bad" : "good" },
        { k: "دستمزد واقعی", v: p(P.labor.wageIndex), tone: P.labor.wageIndex < 80 ? "bad" : "good" },
      ],
    },
    {
      title: "رفاه و عدالت",
      rows: [
        { k: "پوشش رفاه", v: p(P.welfare.coverage), tone: P.welfare.coverage < 30 ? "bad" : "good" },
        { k: "جینی", v: f(P.inequality.gini), tone: P.inequality.gini > 0.5 ? "bad" : "good" },
        { k: "فقر", v: p(c.popS.poverty), tone: c.popS.poverty > 30 ? "bad" : "good" },
        { k: "HDI", v: f(P.living.hdi), tone: P.living.hdi < 0.55 ? "bad" : "good" },
        { k: "نسبت قیمت مسکن به درآمد", v: f(P.housing.priceToIncome), tone: P.housing.priceToIncome > 10 ? "bad" : "good" },
        { k: "نسبت وابستگی بازنشستگی", v: f(P.pensions.dependencyRatio), tone: P.pensions.dependencyRatio > 0.6 ? "warn" : "neutral" },
        { k: "بازخورد معیشتی مردم", v: f(P.popFeedback.livingApproval), tone: P.popFeedback.livingApproval < -20 ? "bad" : "good" },
      ],
    },
  ];
}
