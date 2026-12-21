// ─── AGR: کشاورزی و امنیت غذایی — ۱۴ ویژگی WBS M2 (TK002..TK006) ─────────
import type { Country, GameState } from "../types";
import type { FeedSection } from "./types";
import { clamp, addNewsOnce } from "../economy";
import { nextRand } from "../rng";

const dev = (c: Country) => clamp(c.gdpPc / 60, 0.04, 1);
const CROPS: { id: string; nameFa: string; baseYield: number; kcalPerT: number }[] = [
  { id: "wheat", nameFa: "گندم", baseYield: 3.4, kcalPerT: 3.3e6 },
  { id: "rice", nameFa: "برنج", baseYield: 4.6, kcalPerT: 3.6e6 },
  { id: "corn", nameFa: "ذرت", baseYield: 5.8, kcalPerT: 3.5e6 },
  { id: "roots", nameFa: "ریشه‌ای/سیب‌زمینی", baseYield: 18, kcalPerT: 0.9e6 },
];

// ═══ TK002 — مکانیک هسته ═══
export function agrMonthly(s: GameState, c: Country): void {
  const a = c.sim; if (!a) return;
  const d = dev(c), pol = c.pol.policies;

  // AGR-FE01: زمین — فرسایش خاک با کشت شدید، بهبود با آبیاری
  a.land.erosion = clamp(a.land.erosion + (a.land.suitability > 60 && a.land.irrigatedShare < 30 ? 0.05 : -0.02), 0.1, 6);
  a.land.soilQuality = clamp(a.land.soilQuality - a.land.erosion * 0.012 + (pol["land_reform"] ? 0.05 : 0) + c.tec.lv.agr * 0.008, 5, 99);
  a.land.irrigatedShare = clamp(a.land.irrigatedShare + ((a.water.stress < 45 ? 34 + d * 18 : 12) - a.land.irrigatedShare) * 0.008, 2, 92);
  a.land.organicShare = clamp(a.land.organicShare + (d > 0.6 ? 0.03 : -0.01), 0.2, 18);

  // AGR-FE02: مدل محصول — عملکرد = پتانسیل × خاک × آب × فناوری × فصل
  const north = c.region === "NA" || c.region === "EU" || c.region === "AS" || c.region === "ME";
  const seasonal = 1 + 0.14 * Math.sin((s.monthCount % 12) / 12 * 2 * Math.PI + (north ? -2 : 1));
  const climateHit = clamp(1 - Math.max(0, s.tempAnomaly - 1.5) * 0.12 - (c.env.water > 70 ? 0.08 : 0), 0.5, 1);
  for (const cr of a.crops) {
    const base = CROPS.find(x => x.id === cr.id)!;
    const potYield = base.baseYield * (0.45 + a.land.soilQuality / 130) * (0.6 + a.land.irrigatedShare / 180) * (1 + (c.tec.lv.agr - 1) * 0.13) * seasonal * climateHit;
    cr.yieldT = clamp(cr.yieldT + (potYield - cr.yieldT) * 0.1, 0.3, 60);
    cr.output = cr.area * cr.yieldT;
    cr.trend = clamp(cr.trend * 0.9 + (potYield - cr.yieldT) * 0.02, -2, 2);
  }
  const cropKcal = a.crops.reduce((ac, cr) => ac + cr.output * 1e6 * (CROPS.find(x => x.id === cr.id)?.kcalPerT ?? 3e6), 0); // خروجی Mt × کیلوکالری بر تن

  // AGR-FE03: دام — ظرفیت مرتع و بهره‌وری
  a.livestock.yieldIdx = clamp(a.livestock.yieldIdx + ((30 + d * 50 + c.tec.lv.agr * 4) - a.livestock.yieldIdx) * 0.015, 10, 99);
  a.livestock.outputMt = a.livestock.herds * a.livestock.yieldIdx / 100 * 0.28;
  a.livestock.pastureHa = clamp(a.livestock.pastureHa * (1 + (c.env.forest < 25 ? -0.001 : 0.0005)), 0.1, 900);

  // AGR-FE04: شیلات — MSY و سلامت ذخایر
  const f = a.fisheries;
  f.catchMt = clamp(f.fleetCap / 100 * f.msy * 0.9, 0, f.msy * 1.6);
  f.stockHealth = clamp(f.stockHealth + ((f.catchMt > f.msy ? -3.5 : 1.8) + (c.env.pollution > 65 ? -1.2 : 0)) , 2, 100);
  if (f.stockHealth < 15 && f.catchMt > f.msy * 0.9) f.catchMt *= 0.92; // فروپاشی ذخایر
  f.aquaculture = clamp(f.aquaculture + ((d > 0.45 ? 45 : 12) - f.aquaculture) * 0.01, 2, 80);

  // AGR-FE05: جنگل — برداشت ≤ رشد برای پایداری
  const fo = a.forestry;
  fo.regrowthM3 = fo.standingM3 * 0.021;
  fo.harvestM3 = clamp(fo.harvestM3 * (1 + 0.002) , 0, fo.regrowthM3 * (c.pol.policies["sustain forestry"] ? 1 : 1.8));
  fo.deforestation = clamp((fo.harvestM3 - fo.regrowthM3) / Math.max(1, fo.regrowthM3) * 100, -5, 60);
  fo.standingM3 = Math.max(1, fo.standingM3 + fo.regrowthM3 - fo.harvestM3);
  fo.certifiedShare = clamp(fo.certifiedShare + ((d * 55) - fo.certifiedShare) * 0.01, 1, 90);
  c.env.forest = clamp(fo.standingM3 / 900 * 30 + 5, 2, 95);

  // AGR-FE06: فصلی بودن — برداشت‌های اصلی در ماه‌های مشخص
  const harvestMonth = north ? (s.monthCount % 12 === 8 || s.monthCount % 12 === 9) : (s.monthCount % 12 === 2 || s.monthCount % 12 === 3);
  const harvestBoost = harvestMonth ? 1.6 : 0.92;

  // AGR-FE07: انبارش — فساد/آفت با زیرساخت
  a.storage.spoilageRate = clamp(14 - d * 9 - c.inf * 0.35 + (a.storage.coldChain < 20 ? 3 : 0), 0.8, 18);
  a.storage.pestLoss = clamp(9 - c.tec.lv.agr * 0.8 + (a.storage.siloUtil > 90 ? 2.5 : 0), 0.4, 12);
  a.storage.coldChain = clamp(a.storage.coldChain + ((d * 65) - a.storage.coldChain) * 0.01, 2, 90);
  const effectiveHarvest = cropKcal * harvestBoost;
  const netStored = effectiveHarvest * (1 - (a.storage.spoilageRate + a.storage.pestLoss) / 100);

  // AGR-FE08: توزیع و دسترسی به بازار
  a.distribution.roadAccess = clamp(a.distribution.roadAccess + ((30 + c.inf * 5 + d * 20) - a.distribution.roadAccess) * 0.015, 5, 99);
  a.distribution.marketAccess = clamp(a.distribution.marketAccess + (a.distribution.roadAccess * 0.7 + (100 - a.distribution.margin) * 0.3 - a.distribution.marketAccess) * 0.02, 5, 99);
  a.distribution.margin = clamp(38 - a.distribution.roadAccess * 0.18 - d * 8 + (a.storage.coldChain < 25 ? 6 : 0), 8, 55);

  // AGR-FE09/10: تقاضا و تغذیه
  const gd = a.foodDemand;
  gd.kcalPcDay = clamp(gd.kcalPcDay + ((2400 + d * 700) * (1 + (pol["subsidy_food"] ? 0.03 : 0)) - gd.kcalPcDay) * 0.01, 1700, 3900);
  gd.proteinPcDay = clamp(gd.proteinPcDay + ((48 + d * 34) - gd.proteinPcDay) * 0.01, 32, 115);
  gd.affordability = clamp(100 - c.popS.poverty * 0.8 - Math.max(0, c.macro.inflation - 8) * 1.2 + (pol["subsidy_food"] ? 8 : 0), 5, 98);
  gd.wasteShare = clamp(6 + (1 - d) * 8 + gd.kcalPcDay / 3900 * 6, 3, 26);
  const n = a.nutrition;
  n.stunting = clamp(n.stunting + ((28 * (1 - d) * (1 - (a.distribution.marketAccess / 200)) - (pol["uhc"] ? 4 : 0)) - n.stunting) * 0.015, 1, 52);
  n.obesity = clamp(n.obesity + ((d * 26 - gd.kcalPcDay / 3900 * 6) - n.obesity) * 0.02, 2, 42);
  n.anemia = clamp(n.anemia + ((24 * (1 - d) + 4) - n.anemia) * 0.01, 3, 55);
  n.dietDiversity = clamp(n.dietDiversity + ((a.distribution.marketAccess * 0.5 + d * 30) - n.dietDiversity) * 0.01, 5, 95);

  // AGR-FE11: امنیت غذایی — خودکفایی + واردات + ذخایر
  const needKcal = c.pop * 1e6 * gd.kcalPcDay * 365;
  const supplyKcal = netStored + a.livestock.outputMt * 1e6 * 2.2e6 + f.catchMt * 1e6 * 1.1e6 * (1 + f.aquaculture / 100);
  const importsKcal = (c.trade.length + 1) * needKcal * clamp(0.06 + (1 - d) * 0.08, 0.03, 0.2) * (c.sanctionedBy.length > 3 ? 0.6 : 1) - (c.atWar.some(x => { const w = s.wars.find(w2 => (w2.a === c.iso3 && w2.b === x) || (w2.b === c.iso3 && w2.a === x)); return w?.blockade === 2; }) ? needKcal * 0.1 : 0);
  const coverage = (supplyKcal + Math.max(0, importsKcal)) / Math.max(1, needKcal);
  a.foodSec.selfSufficiency = clamp(supplyKcal / Math.max(1, needKcal) * 100, 3, 165);
  a.foodSec.importDep = clamp(100 - a.foodSec.selfSufficiency + (coverage < 1 ? 12 : 0), 2, 85);
  a.foodSec.reservesMonths = clamp(a.storage.grainMt / Math.max(0.02, c.pop * 0.018), 0.2, 14);
  a.foodSec.volatility = clamp(12 + (a.land.irrigatedShare < 20 ? 10 : 0) + (climateHit < 0.9 ? 14 : 0) - d * 6, 4, 55);
  a.foodSec.fsi = clamp(coverage * 62 + a.foodSec.reservesMonths * 2.4 - a.foodSec.volatility * 0.35 - a.foodSec.importDep * 0.18 + gd.affordability * 0.08, 2, 100);
  a.storage.grainMt = clamp(a.storage.grainMt + (supplyKcal - needKcal) / 3.3e6 / 12 * 0.4, 0.2, c.pop * 0.35);
  a.storage.siloUtil = clamp(a.storage.grainMt / Math.max(0.3, c.pop * 0.15) * 100, 2, 110);
  // آینهٔ قدیمی
  (c as Country & { foodSec?: number }).foodSec = Math.round(a.foodSec.fsi);
  c.deposits.stock.food = a.foodSec.reservesMonths;

  // AGR-FE12: سیاست‌های غذایی — واکنش به بحران
  if (a.foodSec.fsi < 35) {
    if (nextRand(s) < 0.18) {
      c.stability = clamp(c.stability - 3, 0, 100); c.approval = clamp(c.approval - 4, 0, 100);
      addNewsOnce(s, "econ", `${c.name}: ناامنی غذایی — قیمت‌ها بالا و گرسنگی در حال گسترش.`, c.iso3);
      s.chains.push({ id: "food" + s.monthCount, steps: ["قحطی موضعی", "گرانی", "ناآرامی"], current: 0, iso: c.iso3 });
    }
    if (c.treasury > 0 && c.iso3 !== s.playerIso) c.wel = clamp(c.wel + 0.4, 1, 16); // AI: یارانهٔ غذا
  }
  // AGR-FE13: تجارت/کمک مرزی — کشورهای ثروتمند کمک می‌کنند
  if (a.foodSec.fsi < 30 && c.sanctionedBy.length < 3) a.foodSec.fsi += 2; // واردات اضطراری
  // AGR-FE14: اقلیم-عملکرد در شرایط گرمایش
  if (s.tempAnomaly > 2) a.land.suitability = clamp(a.land.suitability - 0.08 * (s.tempAnomaly - 2), 5, 99);
}

// ═══ TK003 — مسیرهای خطا ═══
export function agrEdgeGuards(c: Country): void {
  const a = c.sim; if (!a) return;
  a.land.arableHa = clamp(isFinite(a.land.arableHa) ? a.land.arableHa : 1, 0.01, 600);
  a.land.soilQuality = clamp(a.land.soilQuality, 3, 99.5);
  a.land.suitability = clamp(a.land.suitability, 3, 99.5);
  a.land.irrigatedShare = clamp(a.land.irrigatedShare, 0, 95);
  if (!Array.isArray(a.crops) || a.crops.length !== 4 || a.crops.some(cr => !isFinite(cr.area) || !isFinite(cr.yieldT))) {
    const ar = a.land.arableHa;
    a.crops = CROPS.map((x, i) => ({ id: x.id, nameFa: x.nameFa, area: ar * [0.4, 0.2, 0.25, 0.15][i], yieldT: x.baseYield * 0.8, output: ar * [0.4, 0.2, 0.25, 0.15][i] * x.baseYield * 0.8, trend: 0 }));
  }
  for (const cr of a.crops) { cr.area = clamp(cr.area, 0, a.land.arableHa); cr.yieldT = clamp(cr.yieldT, 0.1, 70); cr.output = clamp(cr.area * cr.yieldT, 0, 1e4); }
  a.fisheries.msy = clamp(a.fisheries.msy, 0.01, 30);
  a.fisheries.catchMt = clamp(a.fisheries.catchMt, 0, a.fisheries.msy * 1.8);
  a.fisheries.stockHealth = clamp(a.fisheries.stockHealth, 1, 100);
  a.forestry.standingM3 = clamp(a.forestry.standingM3, 1, 5000);
  a.forestry.harvestM3 = clamp(a.forestry.harvestM3, 0, a.forestry.regrowthM3 * 2 + 10);
  a.storage.grainMt = clamp(isFinite(a.storage.grainMt) ? a.storage.grainMt : 0.5, 0, Math.max(1, c.pop * 0.4));
  a.foodSec.fsi = clamp(isFinite(a.foodSec.fsi) ? a.foodSec.fsi : 60, 1, 100);
  a.foodSec.selfSufficiency = clamp(a.foodSec.selfSufficiency, 2, 170);
  a.foodDemand.kcalPcDay = clamp(a.foodDemand.kcalPcDay, 1500, 4000);
  a.nutrition.stunting = clamp(a.nutrition.stunting, 0.5, 55);
  a.distribution.margin = clamp(a.distribution.margin, 5, 58);
}

// ═══ TK004 — AI ═══
export function agrAiDecide(s: GameState, c: Country): void {
  const a = c.sim; if (!a) return;
  if (a.foodSec.fsi < 45 && nextRand(s) < 0.12) {
    // گسترش کشت یا یارانه
    if (a.land.arableHa < c.pop * 0.35) a.land.arableHa *= 1.004;
    if (!c.pol.policies["subsidy_food"]) c.wel = clamp(c.wel + 0.3, 1, 16);
  }
  if (a.fisheries.stockHealth < 25) a.fisheries.fleetCap = clamp(a.fisheries.fleetCap - 3, 5, 100); // سهمیهٔ صید
  if (a.land.erosion > 3.5 && c.tec.lv.agr < 8) c.tec.funding = clamp(c.tec.funding + 0.05, 0.5, 9);
}

// ═══ TK005 — فید UI ═══
export function agrFeed(c: Country): FeedSection[] {
  const a = c.sim; if (!a) return [];
  const tone = (x: number, bad: number, good: number) => (x <= bad ? "bad" : x >= good ? "good" : "warn") as "bad" | "good" | "warn";
  return [
    {
      title: "زمین و تولید",
      rows: [
        { k: "زمین کشاورزی", v: a.land.arableHa.toFixed(1) + " م‌هکتار (" + a.land.irrigatedShare.toFixed(0) + "٪ آبی)", tone: "neutral" },
        { k: "کیفیت خاک", v: a.land.soilQuality.toFixed(0) + "/۱۰۰", tone: tone(a.land.soilQuality, 35, 70) },
        { k: "گندم", v: a.crops[0].yieldT.toFixed(1) + " تن/هکتار × " + a.crops[0].area.toFixed(1) + " م‌هکتار", tone: "neutral" },
        { k: "دامداری", v: a.livestock.outputMt.toFixed(1) + " میلیون تن", tone: "neutral" },
        { k: "شیلات (سلامت ذخایر)", v: a.fisheries.catchMt.toFixed(1) + " Mt — " + a.fisheries.stockHealth.toFixed(0) + "/۱۰۰", tone: tone(a.fisheries.stockHealth, 30, 70) },
        { k: "جنگل", v: a.forestry.standingM3.toFixed(0) + " م³ (جنگل‌زدایی " + a.forestry.deforestation.toFixed(0) + "٪)", tone: a.forestry.deforestation > 20 ? "bad" : "good" },
      ],
    },
    {
      title: "تغذیه و تقاضا",
      rows: [
        { k: "کالری سرانه", v: a.foodDemand.kcalPcDay.toFixed(0) + " کیلوکالری/روز", tone: a.foodDemand.kcalPcDay < 2100 ? "bad" : "good" },
        { k: "کوتاهی قد کودکان", v: a.nutrition.stunting.toFixed(0) + "٪", tone: a.nutrition.stunting > 20 ? "bad" : "good" },
        { k: "توان خرید غذا", v: a.foodDemand.affordability.toFixed(0) + "٪", tone: tone(a.foodDemand.affordability, 40, 75) },
        { k: "ضایعات", v: a.foodDemand.wasteShare.toFixed(0) + "٪", tone: a.foodDemand.wasteShare > 18 ? "warn" : "good" },
      ],
    },
    {
      title: "امنیت غذایی",
      rows: [
        { k: "شاخص FSI", v: a.foodSec.fsi.toFixed(0) + "/۱۰۰", tone: tone(a.foodSec.fsi, 35, 70) },
        { k: "خودکفایی", v: a.foodSec.selfSufficiency.toFixed(0) + "٪", tone: a.foodSec.selfSufficiency < 60 ? "warn" : "good" },
        { k: "ذخایر راهبردی", v: a.foodSec.reservesMonths.toFixed(1) + " ماه", tone: a.foodSec.reservesMonths < 2 ? "bad" : "good" },
        { k: "فساد/آفت", v: (a.storage.spoilageRate + a.storage.pestLoss).toFixed(1) + "٪", tone: a.storage.spoilageRate + a.storage.pestLoss > 12 ? "bad" : "good" },
      ],
    },
  ];
}
