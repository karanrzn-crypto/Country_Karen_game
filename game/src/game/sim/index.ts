// ─── لایهٔ شبیه‌سازی عمیق: تجمیع، مقداردهی و رجیستری (WBS M2) ────────────
import type { Country, GameState } from "../types";
import type { SimState, FeedSection } from "./types";
import { RES_CATALOG, RES_KEYS } from "./resources";
import { RECIPES } from "./industry";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import { popMonthly, popEdgeGuards, popAiDecide, popFeed } from "./pop";
import { resMonthly, resEdgeGuards, resAiDecide, resFeed } from "./resources";
import { agrMonthly, agrEdgeGuards, agrAiDecide, agrFeed } from "./agriculture";
import { indMonthly, indEdgeGuards, indAiDecide, indFeed } from "./industry";
import { macMonthly, macEdgeGuards, macAiDecide, macFeed } from "./macro";
import { mktMonthlyDeep, mktFeed, marketIntegrity } from "./markets";
import { contractsMonthly, contractsEdgeGuards, tradeAiDecide, trdFeed } from "./trade";

export * from "./types";
export { deepMonthly, deepFeeds, deepTests, deepRepair, DEEP_DOMAINS } from "./deep";
export { RES_CATALOG, RECIPES, marketIntegrity };

const CROP_INIT = [
  { id: "wheat", nameFa: "گندم", share: 0.4 },
  { id: "rice", nameFa: "برنج", share: 0.2 },
  { id: "corn", nameFa: "ذرت", share: 0.25 },
  { id: "roots", nameFa: "ریشه‌ای", share: 0.15 },
];

// ═══ مقداردهی اولیهٔ SimState هر کشور ═══
export function initSim(c: Country, rng: () => number): SimState {
  const d = clamp(c.gdpPc / 60, 0.04, 1);
  const gdp = gdpB(c);
  const r = () => rng();
  const has = (k: string) => c.res.includes(k.toUpperCase());
  const deposits: SimState["deposits"] = {}, ops: SimState["ops"] = {}, stockpiles: SimState["stockpiles"] = {};
  for (const k of RES_KEYS) {
    const ent = RES_CATALOG.find(x => x.key === k)!;
    const base = k === "oil" ? (has("oil") ? 55 + r() * 110 : r() < 0.12 ? 8 : 0)
      : k === "gas" ? (has("gas") ? 50 + r() * 100 : r() < 0.15 ? 10 : 0)
      : k === "coal" ? (r() < 0.5 ? 20 + r() * 80 : r() * 8)
      : k === "ore" ? (has("ore") ? 40 + r() * 60 : 12 + r() * 25)
      : k === "gold" ? (r() < 0.3 ? 12 + r() * 35 : r() * 3)
      : k === "copper" ? (r() < 0.4 ? 10 + r() * 40 : r() * 5)
      : k === "lithium" ? (r() < 0.18 ? 8 + r() * 30 : r() * 2)
      : k === "rare_earth" ? (r() < 0.14 ? 6 + r() * 24 : r() * 1.5)
      : (r() < 0.2 ? 5 + r() * 20 : r() * 2); // uranium
    const cap = base > 1 ? (0.35 + r() * 0.55) * Math.max(0.35, base / 42) : 0;
    deposits[k] = { proved: base, probable: base * (0.55 + r() * 0.9), p90: base * 0.5, grade: clamp(0.35 + r() * 0.55, 0.08, 0.95), depth: clamp(r() * 0.85, 0.05, 0.92) };
    ops[k] = { capacity: cap, output: cap * 0.8, unitCost: ent.priceRef * (0.35 + r() * 0.4), declineRate: (k === "oil" || k === "gas" ? 4.5 + r() * 4 : 1.6 + r() * 2), utilization: base > 1 ? 72 + r() * 16 : 0, rigCount: Math.round(base * 0.6 + r() * 2) };
  }
  stockpiles.oil = { target: 3, current: 1.5, releaseRate: 0.06 };
  stockpiles.gas = { target: 2, current: 1, releaseRate: 0.06 };
  stockpiles.food = { target: 4, current: 2.5, releaseRate: 0.12 };
  const arable = clamp(c.pop * (has("food") ? 0.42 : 0.18) * (0.6 + r() * 0.8), 0.05, 320);
  const cohorts = Array.from({ length: 17 }, (_, i) => {
    const young = clamp(0.42 - d * 0.18, 0.14, 0.46) * 1000;
    return i < 4 ? young / 4 : i < 13 ? (1000 - young - clamp(0.05 + d * 0.16, 0.04, 0.24) * 1000) / 9 : clamp(0.05 + d * 0.16, 0.04, 0.24) * 1000 / 4;
  });
  const sim: SimState = {
    cohorts,
    fertility: { tfr: clamp(5 - d * 3.1 + (c.region === "AF" ? 0.8 : 0), 1.1, 6.9), asfr: [7, 52, 118, 92, 40, 12, 2], wantedFertility: clamp(2.6 - d * 0.7, 1.5, 4.4), contraceptivePrevalence: clamp(28 + d * 46, 8, 84), teenBirths: clamp(52 - d * 40, 4, 110) },
    mortality: { qx: cohorts.map((_, i) => clamp(1 / (62 + d * 22) * Math.pow(1.12, i) * 12, 0.4, 280)), lifeExp: clamp(58 + d * 25, 48, 88), lifeExp65: clamp(14 + d * 5, 12, 22), infantMortality: clamp(42 - d * 36, 2, 96), maternalMortality: clamp(340 - d * 300, 8, 700), epidemicLoad: clamp(30 - d * 22, 2, 70) },
    labor: { partRate: clamp(50 + d * 18 + r() * 6, 38, 74), bySector: [clamp(0.4 - d * 0.3, 0.03, 0.62), 0.28, 0.32], informality: clamp(68 - d * 46, 6, 84), wageIndex: 100, minWagePc: 0.45, unionDensity: clamp(10 + r() * 30, 2, 72), underemployment: 8 + r() * 8 },
    skills: { primary: clamp(52 + d * 43, 22, 99), secondary: clamp(30 + d * 55, 9, 97), tertiary: clamp(6 + d * 46, 1, 74), quality: clamp(340 + d * 280, 305, 630), humanCapital: clamp(30 + d * 55, 8, 95), stemShare: clamp(14 + d * 16, 7, 40), adultLiteracy: clamp(56 + d * 40, 22, 99) },
    groups: { urban: clamp(45 + d * 35, 14, 95), rural: 0, class: [clamp(62 - d * 38, 14, 76), 30, 12], ethnicFrac: r() * 0.7, religiousFrac: r() * 0.6 },
    household: { incomePc: c.gdpPc * 0.55, spend: { food: clamp(0.45 - d * 0.22, 0.14, 0.5), housing: 0.17, health: 0.07, transport: 0.09, education: 0.04, other: 0.2 }, savingsRate: clamp(12 + d * 14, -2, 38), debtService: clamp(8 + (1 - d) * 10, 2, 30) },
    living: { hdi: clamp(0.35 + d * 0.5, 0.15, 0.93), lifeQuality: clamp(40 + d * 45, 12, 92), servicesAccess: clamp(40 + d * 45, 10, 95), happiness: clamp(38 + d * 40 + r() * 8, 12, 90) },
    inequality: { gini: clamp(0.58 - d * 0.16 + (c.region === "SA" ? 0.05 : 0), 0.26, 0.63), palma: 2.4, regionalGap: 1.6, wealthGini: 0.72 },
    migration: { internalUrban: clamp(6 - d * 3, 1, 12), intlNet: 0, brainDrainIdx: clamp(30 - d * 22 + (c.stability < 50 ? 20 : 0), 3, 85), skilledEmi: 0, returnees: 0 },
    refugees: { inCountry: c.pop > 30 && d > 0.4 ? r() * 0.8 : 0, outCountry: 0, camps: Math.round(r() * 5), protracted: 0, resettled: 0 },
    shock: { kind: null, monthsLeft: 0, severity: 0 },
    welfare: { coverage: clamp(20 + d * 55, 4, 92), targetingEff: clamp(45 + d * 30, 15, 90), leakage: 30, programs: {}, adminCost: clamp(16 - d * 8, 4, 22) },
    services: { healthCap: clamp(30 + d * 55, 8, 94), eduCap: clamp(32 + d * 55, 8, 94), waterAccess: clamp(55 + d * 40, 20, 99), electricityAccess: clamp(55 + d * 42, 15, 99.5), sanitation: clamp(45 + d * 48, 10, 99), digitalAccess: clamp(25 + d * 65, 4, 95) },
    pensions: { contributors: c.pop * 0.35, beneficiaries: c.pop * 0.09, fundBalance: gdp * 0.05, replacementRate: clamp(32 + d * 14, 14, 70), dependencyRatio: 0.26, pillar2Assets: gdp * (d > 0.45 ? 0.12 : 0.01) },
    housing: { priceToIncome: clamp(11 - d * 4, 3, 15), supplyIdx: 98, homelessness: 1.5, rentBurden: clamp(30 + (1 - d) * 15, 12, 55) },
    popFeedback: { livingApproval: 0, mobilityIdx: 50, protestRisk: 20 },
    deposits, ops, stockpiles,
    water: { renewable: clamp(c.pop * 0.5 + 10, 5, 1900), withdrawal: 0, stress: clamp(30 + (c.env.water - 50) * 0.4, 5, 90), basins: [{ name: "حوضهٔ اصلی", stress: 40, shared: r() < 0.4 }, { name: "حوضهٔ فرعی", stress: 25, shared: r() < 0.2 }], desalination: 0 },
    energy: { oil: 0.34, gas: 0.24, coal: 0.2, hydro: 0.08, nuclear: 0.03, renewables: 0.11, electricityGen: clamp(c.pop * 4.2, 1, 6000), electrification: clamp(60 + d * 38, 18, 99.6), gridLoss: clamp(12 - d * 7, 2.5, 22), capacityMargin: 14 },
    gold: { tonnes: clamp(gdp * 0.4 + r() * 40, 0, 1000), shareOfReserves: 12, production: deposits.gold.proved > 2 ? 2 + r() * 20 : 0 },
    recycling: clamp(15 + d * 30, 2, 60),
    land: { arableHa: arable, irrigatedShare: clamp(18 + d * 22, 2, 88), suitability: clamp(38 + (has("food") ? 28 : 0) + d * 15, 12, 92), soilQuality: clamp(42 + (has("food") ? 22 : 0) + d * 15, 12, 92), erosion: 1.2, organicShare: clamp(d * 10, 0.2, 12) },
    crops: CROP_INIT.map(x => { const y = 2.2 + d * 2.4 + (has("food") ? 0.8 : 0); return { id: x.id, nameFa: x.nameFa, area: arable * x.share, yieldT: y, output: arable * x.share * y, trend: 0 }; }),
    livestock: { herds: clamp(c.pop * 0.35, 0.1, 300), pastureHa: clamp(arable * 2.2, 0.5, 800), yieldIdx: clamp(35 + d * 45, 12, 92), outputMt: 0 },
    fisheries: { catchMt: 0.2, msy: clamp(0.3 + r() * 2.5, 0.05, 12), fleetCap: clamp(30 + r() * 50, 5, 98), stockHealth: 70, aquaculture: clamp(d * 45, 2, 70) },
    forestry: { standingM3: clamp(c.pop * 8 + 60, 40, 3000), harvestM3: 0, regrowthM3: 0, certifiedShare: clamp(d * 50, 1, 80), deforestation: 0 },
    storage: { grainMt: clamp(c.pop * 0.08, 0.1, 40), spoilageRate: clamp(13 - d * 9, 0.8, 17), pestLoss: clamp(8 - d * 6, 0.5, 11), coldChain: clamp(d * 60, 3, 88), siloUtil: 55 },
    distribution: { roadAccess: clamp(35 + d * 45, 8, 95), marketAccess: 50, margin: clamp(34 - d * 12, 8, 50), strategicReserves: 2 },
    foodDemand: { kcalPcDay: clamp(2350 + d * 650, 1750, 3800), proteinPcDay: clamp(50 + d * 32, 34, 112), affordability: clamp(75 - (c.popS.poverty || 20) * 0.5, 10, 95), wasteShare: clamp(12 - d * 5, 3, 22) },
    nutrition: { stunting: clamp(30 - d * 24, 1.5, 48), obesity: clamp(d * 25, 2, 40), anemia: clamp(26 - d * 18, 4, 52), dietDiversity: clamp(35 + d * 40, 6, 92) },
    foodSec: { fsi: clamp(55 + (has("food") ? 22 : 0) + d * 12, 20, 92), selfSufficiency: clamp((has("food") ? 125 : 78) + r() * 20, 35, 160), importDep: 30, volatility: 18, reservesMonths: 3 },
    factories: RECIPES.slice(0, 7).map((rec, i) => ({ id: "F" + i, recipe: rec.id, capacity: clamp(8 + d * 16 + (has("ore") && rec.id === "STEEL" ? 10 : 0) + (has("oil") && (rec.id === "OIL_REF" || rec.id === "CHEM") ? 12 : 0), 4, 60), age: 4 + i * 3, tech: clamp(38 + d * 40 + r() * 12, 15, 92), status: "run" as const, monthsLeft: 0, financed: 100 })),
    indOps: { utilization: 72, oee: 62, inputCoverage: 85, bottleneckChain: null, stoppageCause: "none", stoppageMonths: 0, restartCost: 6 },
    projects: [],
    indAnalytics: { specialization: 0.32, importDependence: clamp(45 - d * 18, 10, 78), civilMilRatio: 92, productivityIdx: 100, pollutionIntensity: clamp(260 - d * 150, 40, 380) },
    accounts: { c: 0.74, i: 0.19, g: 0.15, nx: -0.08, vaAgr: c.sectors.agr, vaInd: c.sectors.ind, vaServ: c.sectors.serv, gdpRealB: gdp, gdpNominalB: gdp, deflator: 100 },
    cpiS: { basket: { food: 0.3, housing: 0.2, transport: 0.12, health: 0.07, energy: 0.1, other: 0.21 }, headline: c.macro.inflation, core: c.macro.inflation * 0.8, foodShare: 0.3, energyShare: 0.1, measured: c.macro.inflation },
    tax: { base: { vat: c.tax * 0.3, income: c.tax * 0.55, corporate: c.tax * 0.25, trade: 6, property: 1.5, excise: 3 }, effRate: c.tax / 100 * 0.62, compliance: clamp(45 + d * 42, 12, 94), lafferPeak: clamp(38 + d * 14, 30, 62), shadowShare: clamp(44 - d * 30, 4, 58) },
    budget: { planRev: gdp * c.tax / 100 / 12, actualRev: 0, planExp: 0, actualExp: 0, executionRate: 97, overrun: 0, arrears: 0 },
    debt: { domestic: c.debt * 0.62, foreign: c.debt * 0.38, avgMaturity: clamp(4.5 + d * 4, 1.6, 11), rateStructure: { short: 0.32, mid: 0.4, long: 0.28 }, cdsSpread: clamp(120 + (c.debt / Math.max(gdp, 0.1)) * 260, 30, 2200), rating: "BBB", sustainabilityGap: 0, defaultHistory: 0 },
    stabilizers: { autoStab: clamp(0.2 + c.tax / 100, 0.05, 0.8), policyLagMonths: clamp(6 + (1 - d) * 5, 2, 13), fiscalSpace: clamp(80 - (c.debt / Math.max(gdp, 0.1)) * 50, -20, 70), countercyclicalIdx: 0.1 },
    resilience: { diversification: clamp(100 - (has("oil") ? 35 : 8) - (has("gas") ? 12 : 0), 20, 95), fxHedge: clamp(d * 60, 3, 90), importSubstitution: clamp(28 - d * 8, 5, 60), bufferMonths: clamp((c.macro.fxReserves / Math.max(0.05, gdp * 0.22)) * 12, 0.5, 20) },
    regime: { regime: c.macro.freeFloat ? "free" : "managed", pegTo: "USD", bands: 2, convertibility: clamp(60 + d * 32 - c.sanctionedBy.length * 6, 10, 98), parallelRate: 1 + c.macro.inflation / 90 },
    cb: { independence: clamp(c.govt === "democracy" ? 70 : c.govt === "hybrid" ? 48 : 28, 8, 92), policyRate: c.macro.cbRate, reserveRatio: 8, omoNet: 0, inflationTarget: c.govt === "authoritarian" ? 4 : 2, credibility: clamp(75 - c.macro.inflation * 1.2, 15, 95) },
    transmission: { passThrough: 0.55, creditChannel: 0.5, fxChannel: c.macro.freeFloat ? 0.6 : 0.3, expectationsChannel: 0.5 },
    stress: { index: clamp(14 + (c.macro.inflation - 5) * 0.6, 2, 70), nplRatio: clamp(7 - d * 3, 1, 14), creditGap: 0, bankCapital: clamp(14 + d * 5, 5, 22), capitalFlight: 0, crisisProb: clamp(10 + (c.macro.inflation - 6), 3, 80) },
  };
  sim.groups.rural = 100 - sim.groups.urban;
  sim.livestock.outputMt = sim.livestock.herds * sim.livestock.yieldIdx / 100 * 0.28;
  return sim;
}

// ═══ حلقهٔ ماهانهٔ لایهٔ sim — ترتیب ثابت (ARC-004) ═══
export function simMonthly(s: GameState, c: Country): void {
  if (!c.sim) c.sim = initSim(c, () => nextRand(s));
  popMonthly(s, c);
  resMonthly(s, c);
  agrMonthly(s, c);
  indMonthly(s, c);
  macMonthly(s, c);
  // گاردهای مرزی هر دامنه (TK003)
  popEdgeGuards(c); resEdgeGuards(c); agrEdgeGuards(c); indEdgeGuards(c); macEdgeGuards(c);
  // تصمیم‌های AI (TK004) — بازیکن مشمول AI-حکومتی نیست
  if (c.iso3 !== s.playerIso) { popAiDecide(s, c); resAiDecide(s, c); agrAiDecide(s, c); indAiDecide(s, c); macAiDecide(s, c); tradeAiDecide(s, c); }
}

export function simMarketMonthly(s: GameState): void {
  mktMonthlyDeep(s);
  contractsMonthly(s);
  contractsEdgeGuards(s);
}

// ═══ فیدهای UI یکجا (TK005) ═══
export function simFeeds(s: GameState, c: Country): { pop: FeedSection[]; res: FeedSection[]; agr: FeedSection[]; ind: FeedSection[]; mac: FeedSection[]; trd: FeedSection[] } {
  if (!c.sim) c.sim = initSim(c, () => nextRand(s));
  return { pop: popFeed(c), res: resFeed(c), agr: agrFeed(c), ind: indFeed(c), mac: macFeed(c), trd: trdFeed(s, c) };
}
export function mktFeeds(s: GameState): FeedSection[] { return mktFeed(s); }

// ═══ ثبت ویژگی‌ها برای پنل‌ها و ردیابی (رجیستری) ═══
export const SIM_DOMAINS: { id: string; nameFa: string; features: number; color: string }[] = [
  { id: "pop", nameFa: "جمعیت و جامعه", features: 22, color: "#8ecae6" },
  { id: "res", nameFa: "منابع و انرژی", features: 13, color: "#ffd166" },
  { id: "agr", nameFa: "کشاورزی و غذا", features: 14, color: "#a7c957" },
  { id: "ind", nameFa: "صنعت و تولید", features: 13, color: "#f4a261" },
  { id: "mac", nameFa: "اقتصاد کلان و مالی", features: 24, color: "#e76f51" },
  { id: "mkt", nameFa: "بازارهای جهانی", features: 19, color: "#c77dff" },
  { id: "trd", nameFa: "تجارت و قراردادها", features: 10, color: "#90be6d" },
];
