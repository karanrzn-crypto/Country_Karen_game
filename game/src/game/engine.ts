// ─── موتور شبیه‌سازی v0.2 — هماهنگی همهٔ ماژول‌ها (WBS: ARC/CTR/TIM) ────
import { COUNTRY_ROWS } from "./data";
import { buildProvinces, POLICIES, mkChokepoints } from "./data2";
import type { Country, GameState, GovType, War, NewsItem, Decision, CommodityKey, Negotiation } from "./types";
import { COMMODITIES } from "./types";
import { nextRand, localRng } from "./rng";
import { initEcon, econMonthly, clamp, gdpB } from "./economy";
import { initPolitics, politicsMonthly, initOrgs, orgMonthly, casusBelli } from "./politics";
import { initMilitary, warMonthly, power, aiMilitaryMonthly, urbMonthly, settleWar } from "./military";
import { marketMonthly, mkInitHist, tradeMonthly, evaluateOffer, aiCounteroffer, concludeTrade, computeCalibration } from "./trade";
import { envMonthly, globalEnvMonthly, tecMonthly, intelMonthly, makeDecision, chainsMonthly, aiMonthly } from "./systems";
import { checkObjectives } from "./objectives";
import { initSim, simMonthly, simMarketMonthly } from "./sim";
import { deepMonthly, deepFeeds, deepTests, deepRepair, DEEP_DOMAINS } from "./sim/deep";

export { clamp, gdpB } from "./economy";
export { power } from "./military";
export { casusBelli } from "./politics";
export { domesticPrice, supplyOf, demandOf, MKT_BOUNDS } from "./trade";
export { simFeeds, mktFeeds, SIM_DOMAINS, marketIntegrity, RES_CATALOG, RECIPES, initSim } from "./sim";
export { deepFeeds, deepTests, DEEP_DOMAINS } from "./sim/deep";
export { runSimTests } from "./sim/tests";

// ─── داده‌های ثابت سناریوی ۲۰۲۵ (SCN) ───
const PRESET_REL: [string, string, number][] = [
  ["USA","GBR",80],["USA","CAN",85],["USA","AUS",80],["USA","JPN",80],["USA","KOR",75],
  ["USA","DEU",70],["USA","FRA",65],["USA","ISR",85],["USA","SAU",60],
  ["USA","RUS",-70],["USA","PRK",-85],["USA","IRN",-70],["USA","CHN",-35],["USA","VEN",-60],["USA","CUB",-50],
  ["RUS","UKR",-100],["RUS","BLR",85],["RUS","IRN",50],["RUS","PRK",55],["RUS","CHN",60],["RUS","SYR",55],
  ["RUS","DEU",-55],["RUS","FRA",-55],["RUS","GBR",-60],["RUS","POL",-65],
  ["CHN","PRK",60],["CHN","PAK",65],["CHN","IRN",50],["CHN","RUS",60],
  ["IND","PAK",-75],["KOR","PRK",-85],["KOR","JPN",55],
  ["IRN","ISR",-85],["IRN","SAU",-55],["ISR","PSE",-90],["ISR","SYR",-60],["ISR","LBN",-65],
  ["ISR","EGY",-30],["IRN","IRQ",35],["SAU","IRQ",35],["SAU","EGY",40],["EGY","IRN",-20],
  ["GRC","TUR",-40],["ARM","AZE",-60],["SDN","SSD",-70],
  ["DEU","FRA",75],["FRA","GBR",70],["DEU","POL",70],["POL","UKR",70],["GBR","UKR",70],
  ["UKR","DEU",65],["UKR","USA",75],["FRA","ITA",70],["ESP","PRT",75],["SWE","FIN",80],
  ["AUS","NZL",80],["BRA","ARG",55],["CHN","TWN",-75],["TWN","JPN",60],["JPN","KOR",55],
  ["NGA","GHA",40],["ETH","EGY",-35],["ETH","ERI",-60],["RWA","UGA",40],["VEN","COL",-55],
  ["IRN","CHN",55],["IRN","IND",45],["IRN","RUS",55],["IRN","VEN",50],["SYR","IRN",60],["IRQ","IRN",40],
];
const INITIAL_WARS: [string, string, number, number, number, number][] = [
  ["RUS","UKR", 12, 35, 700, 780],
];
const DEBT_RATIO: Record<string, number> = {
  USA: 1.25, JPN: 2.5, GRC: 1.55, ITA: 1.35, FRA: 1.1, GBR: 1.0, DEU: 0.65,
  CHN: 0.85, IND: 0.82, BRA: 0.85, EGY: 0.9, TUR: 0.35, IRN: 0.4, RUS: 0.2,
};
const NUCLEAR_ARMED_2025 = ["USA", "RUS", "GBR", "FRA", "CHN", "IND", "PAK", "ISR", "PRK"];
const SANCTION_PRESET: Record<string, string[]> = {
  IRN: ["USA", "GBR", "DEU", "FRA", "CAN", "AUS", "JPN"],
  RUS: ["USA", "GBR", "DEU", "FRA", "ITA", "CAN", "AUS", "JPN", "POL"],
  PRK: ["USA", "JPN", "KOR", "GBR", "FRA"],
  VEN: ["USA"], CUB: ["USA"], SYR: ["USA", "TUR"], BLR: ["USA", "DEU", "FRA", "GBR"],
  AFG: ["USA"],
};
const IDEAL_WEL: Record<GovType, number> = { democracy: 9, hybrid: 6, authoritarian: 3, monarchy: 5 };
const AI_TAX: Record<GovType, number> = { democracy: 35, hybrid: 28, authoritarian: 22, monarchy: 20 };
const AI_WEL: Record<GovType, number> = { democracy: 10, hybrid: 6, authoritarian: 4, monarchy: 5 };
const AI_INF: Record<GovType, number> = { democracy: 3, hybrid: 2, authoritarian: 2, monarchy: 3 };

export const relGet = (s: GameState, a: string, b: string) => s.countries[a]?.rel[b] ?? 0;
export function addNews(s: GameState, cat: NewsItem["cat"], text: string, iso?: string) {
  s.news.unshift({ id: s.nextId++, day: s.day, cat, text, iso });
  if (s.news.length > 150) s.news.pop();
}

function mkCountry(r: (typeof COUNTRY_ROWS)[number], rng: () => number): Country {
  const [iso3, iso2, name, region, pop, gdpPc, baseGrowth, govt, army, res] = r;
  const g = govt as GovType;
  const c: Country = {
    iso3, iso2, name, nameEn: iso3, region,
    pop, gdpPc, baseGrowth, govt: g,
    stability: clamp(55 + (g === "authoritarian" ? 10 : 0) + (rng() * 12 - 6), 25, 92),
    approval: clamp(50 + (rng() * 16 - 8), 20, 80),
    army, tech: clamp(1.1 + gdpPc / 45, 1.1, 2.8),
    tax: AI_TAX[g], wel: AI_WEL[g], inf: AI_INF[g],
    treasury: 0, debt: 0, res,
    atWar: [], rel: {}, allies: [], trade: [],
    infBoost: 0, elec: g === "democracy" ? 12 + Math.floor(rng() * 36) : (g === "hybrid" ? 24 + Math.floor(rng() * 24) : 0),
    couped: false,
    nuclear: 0, nuclearArmed: false, sanctionedBy: [],
    macro: undefined as never, sectors: undefined as never, deposits: undefined as never, popS: undefined as never,
    pol: undefined as never, forces: undefined as never, urb: undefined as never,
    tec: undefined as never, intel: undefined as never, env: undefined as never,
    personality: undefined as never,
  };
  const gdp = gdpB(c);
  c.treasury = gdp * 0.04;
  c.debt = gdp * (DEBT_RATIO[iso3] ?? 0.55);
  initEcon(c, rng);
  initPolitics(c, rng);
  initMilitary(c, rng);
  c.sim = initSim(c, rng);
  return c;
}

// ─── بازی جدید ───
export function newGame(playerIso: string, seed = (Date.now() % 2147483647) | 0): GameState {
  const gen = localRng(seed);
  const rng = gen.rng;
  const countries: Record<string, Country> = {};
  for (const r of COUNTRY_ROWS) countries[r[0]] = mkCountry(r, rng);
  if (countries.UKR) { countries.UKR.stability = 80; countries.UKR.approval = 65; }
  if (countries.RUS) countries.RUS.stability = 68;
  if (countries.PSE) { countries.PSE.stability = 30; countries.PSE.approval = 35; }
  if (countries.ISR) countries.ISR.stability = 55;
  for (const [a, b, v] of PRESET_REL) {
    if (countries[a] && countries[b]) { countries[a].rel[b] = v; countries[b].rel[a] = v; }
  }
  const wars: War[] = [];
  for (const [a, b, score, months, casA, casB] of INITIAL_WARS) {
    if (countries[a] && countries[b]) {
      wars.push({ a, b, score, months, casA, casB, fronts: [], exA: 45, exB: 55, aims: "limited", blockade: 0, peaceOffer: null, orderQueue: [], theaters: 1 });
      countries[a].atWar.push(b); countries[b].atWar.push(a);
    }
  }
  for (const iso of NUCLEAR_ARMED_2025) if (countries[iso]) { countries[iso].nuclearArmed = true; countries[iso].nuclear = 100; }
  for (const target in SANCTION_PRESET) {
    if (!countries[target]) continue;
    for (const by of SANCTION_PRESET[target]) if (countries[by] && !countries[target].sanctionedBy.includes(by)) countries[target].sanctionedBy.push(by);
  }
  // قیمت‌های آغازین = مرجع‌های MKT_GOODS (منبع یگانه — ISS-MKT-FE13-2)؛ گاز بر مبنای واقع‌گرایانهٔ $/MMBtu
  const market = { oil: 80, gas: 4.2, food: 100, ore: 100, tech: 120, gold: 2050 } as Record<CommodityKey, number>;
  const s: GameState = {
    day: 0, speed: 1, playerIso, countries, wars,
    news: [], notifications: [], chains: [], hist: [],
    objDone: [], objScore: 0, startGdp: countries[playerIso] ? gdpB(countries[playerIso]) : 0,
    market, mktCal: computeCalibration({ countries } as unknown as GameState), mktLedger: [], snapshots: [], mktVolume: { oil: 100, gas: 80, food: 120, ore: 90, tech: 140, gold: 30 },
    chokepoints: mkChokepoints(), contracts: [],
    mktHist: mkInitHist(market, rng),
    treaties: [], negots: [], orgs: initOrgs(),
    provinces: buildProvinces(rng),
    pending: null, nextId: 1, sel: null, mapMode: "political", gameOver: null, monthCount: 0,
    co2: 424, tempAnomaly: 1.2,
    settings: { colorblind: false, fontLarge: false, sound: true, autoPauseCritical: false, perfOverlay: false, tutorialStep: 0 },
    rngState: gen.state(), seed,
    saveVersion: 2, perfMs: 0,
  };
  addNews(s, "world", "سال ۲۰۲۵ — شما اکنون ارادهٔ راهبردی «" + countries[playerIso]?.name + "» هستید. آیندهٔ ملت را بسازید.");
  addNews(s, "war", "جنگ روسیه و اوکراین ادامه دارد؛ جبهه‌ها فعال است.");
  addNews(s, "world", "بازارهای جهانی: نفت ۸۰ دلار، تنش‌های تجاری بالا است.");
  return s;
}

// ─── رویدادهای پیش‌رو — قرارداد داده‌ای UI ساعت/سرعت (TIM-006) ───
export interface UpcomingEvent { inMonths: number; kind: "election" | "treaty_expiry" | "debt_maturity" | "harvest" | "census"; label: string; iso?: string; }
export function upcomingEvents(s: GameState, limit = 6): UpcomingEvent[] {
  const out: UpcomingEvent[] = [];
  const P = s.countries[s.playerIso];
  if (!P) return out;
  if (P.govt === "democracy" || P.govt === "hybrid") out.push({ inMonths: Math.max(0, P.elec), kind: "election", label: `انتخابات ${P.govt === "democracy" ? "ریاست‌جمهوری/پارلمانی" : "عمومی"}`, iso: P.iso3 });
  for (const t of s.treaties) {
    if (!t.parties.includes(s.playerIso) || t.duration === 0) continue;
    const left = t.duration - t.months;
    if (left <= 12) out.push({ inMonths: Math.max(0, left), kind: "treaty_expiry", label: `پایان معاهده با ${s.countries[t.parties.find(x => x !== s.playerIso) ?? ""]?.name ?? "?"}`, iso: t.parties.find(x => x !== s.playerIso) });
  }
  if (P.sim?.debt.avgMaturity !== undefined && P.sim.debt.avgMaturity * 12 - (s.monthCount % 12) < 14) out.push({ inMonths: 12, kind: "debt_maturity", label: "بازپرداخت دفعهٔ بدهی داخلی", iso: P.iso3 });
  const north = P.region === "NA" || P.region === "EU" || P.region === "AS" || P.region === "ME";
  const harvestMonth = north ? 8 : 2; // سپتامبر / مارس
  const m = s.monthCount % 12;
  const toHarvest = (harvestMonth - m + 12) % 12;
  out.push({ inMonths: toHarvest, kind: "harvest", label: "فصل برداشت اصلی محصولات", iso: P.iso3 });
  if (s.monthCount % 36 === 1) out.push({ inMonths: 35, kind: "census", label: "سرشماری عمومی جمعیت", iso: P.iso3 });
  return out.sort((a, b) => a.inMonths - b.inMonths).slice(0, limit);
}

// ─── زمان‌بند سیستم‌ها — کلاس‌های بسامد و ترتیب ثابت (TIM-002 + ARC-004) ───
export const SCHEDULER: { system: string; freq: "monthly" | "bimonthly" | "quarterly"; order: number; note: string }[] = [
  { system: "marketMonthly", freq: "monthly", order: 1, note: "بازار جهانی + گلوگاه‌ها" },
  { system: "simMarketMonthly", freq: "monthly", order: 2, note: "تسویهٔ بازار عمیق + قراردادها" },
  { system: "globalEnvMonthly", freq: "monthly", order: 3, note: "اقلیم جهانی" },
  { system: "econMonthly+simMonthly", freq: "monthly", order: 4, note: "اقتصاد + شبیه‌سازی عمیق هر کشور" },
  { system: "politicsMonthly", freq: "monthly", order: 5, note: "سیاست داخلی" },
  { system: "warMonthly", freq: "monthly", order: 6, note: "جبهه‌ها" },
  { system: "orgMonthly", freq: "monthly", order: 7, note: "سازمان‌های بین‌المللی" },
  { system: "tradeMonthly", freq: "monthly", order: 8, note: "معاهدات و مذاکرات" },
  { system: "intelMonthly", freq: "monthly", order: 9, note: "عملیات اطلاعاتی" },
  { system: "chainsMonthly+aiMonthly", freq: "monthly", order: 10, note: "زنجیره‌های علّی + AI کشورها" },
];

// ─── پیشرفت زمان (TIM) ───
export function monthsSinceStart(day: number): number {
  const d = new Date(Date.UTC(2025, 0, 1 + day));
  return (d.getUTCFullYear() - 2025) * 12 + d.getUTCMonth();
}
export function advanceDay(s: GameState): void {
  if (s.gameOver || s.pending) return;
  const before = monthsSinceStart(s.day);
  s.day += 1;
  if (monthsSinceStart(s.day) > before) { s.monthCount += 1; monthlyUpdate(s); }
}

// ─── به‌روزرسانی ماهانه: ترتیب ثابت سیستم‌ها (ARC) ───
export function monthlyUpdate(s: GameState): void {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const P = s.countries[s.playerIso];
  if (!P) return;

  // ۱) بازار جهانی و گلوگاه‌ها
  marketMonthly(s);
  // ۱٫ب) لایهٔ عمیق M2: بازار تسویه‌ای + قراردادها (TK002 MKT/TRD)
  simMarketMonthly(s);
  // ۲) اقلیم جهانی
  globalEnvMonthly(s);
  // ۳) سهم جهانی برای ضد-توپُل
  const worldGdp = Object.values(s.countries).reduce((a, c) => a + gdpB(c), 0) || 1;
  // ۴) کشورها: اقتصاد → سیاست → اقلیم → فناوری → شهرسازی → نظامی AI
  for (const iso in s.countries) {
    const c = s.countries[iso];
    econMonthly(s, c, gdpB(c) / worldGdp);
    simMonthly(s, c); // لایهٔ عمیق M2 (POP/RES/AGR/IND/MAC + گاردها + AI)
    politicsMonthly(s, c);
    envMonthly(s, c);
    tecMonthly(s, c);
    urbMonthly(s, c);
    aiMilitaryMonthly(s, c);
    deepMonthly(s, c); // لایهٔ عمیق M3/M4 — پس از آینه‌های نظامی و قبل از حلقهٔ جنگ موتور
  }
  // ۵) جنگ‌ها و جبهه‌ها
  warMonthly(s);
  // ۶) سازمان‌های بین‌المللی
  orgMonthly(s);
  // ۷) تجارت و معاهدات
  tradeMonthly(s);
  // ۸) اطلاعات
  intelMonthly(s);
  // ۹) زنجیره‌های علّی
  chainsMonthly(s);
  // ۱۰) هوش مصنوعی کشورها
  aiMonthly(s);
  // ۱۱) رویداد تصمیم بازیکن
  if (!s.pending && nextRand(s) < 0.11) makeDecision(s);
  // اسنپ‌شات دوسالانه برای مقایسهٔ تاریخی (EVT-FE08)
  if (s.monthCount % 24 === 0) {
    const gdpMap: Record<string, number> = {};
    for (const iso in s.countries) gdpMap[iso] = +gdpB(s.countries[iso]).toFixed(1);
    s.snapshots.push({ m: s.monthCount, gdp: gdpMap });
    if (s.snapshots.length > 10) s.snapshots.shift();
  }
  // ۱۲) اعلان‌ها: تلفیق خبرهای مهم
  digestNotifications(s);
  // ۱۳) تاریخچه و پایان بازی
  s.hist.push({ m: s.monthCount, treasury: P.treasury, gdp: gdpB(P), approval: P.approval, inflation: P.macro.inflation, unemp: P.macro.unemployment });
  if (s.hist.length > 240) s.hist.shift();
  // ۱۴) اهداف راهبردی (GAM)
  checkObjectives(s);
  if (s.notifications.length > 60) s.notifications.splice(0, s.notifications.length - 60);
  if (!s.gameOver && P.stability < 20 && nextRand(s) < 0.08) {
    s.gameOver = "collapse";
    addNews(s, "pol", "اعتصاب عمومی و فروپاشی نظم — دولت شما سرنگون شد.");
  }
  s.perfMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
}

function digestNotifications(s: GameState): void {
  // ALERT-FATIGUE (UIF-FE08): خبرهای بحرانی بازیکن به اعلان تبدیل می‌شود؛ حداکثر ۲ در ماه
  let made = 0;
  for (const n of s.news.slice(0, 6)) {
    if (made >= 2) break;
    if (n.iso === s.playerIso && (n.cat === "war" || n.cat === "env") && n.id > (s as GameState & { lastNotifId?: number }).lastNotifId!) {
      const lvl: "info" | "warn" | "critical" = n.cat === "env" ? "warn" : "critical";
      s.notifications.push({ id: s.nextId++, day: s.day, title: lvl === "critical" ? "وضعیت جنگی" : "رویداد محیطی", body: n.text, sev: lvl, read: false });
      (s as GameState & { lastNotifId?: number }).lastNotifId = n.id;
      made++;
    }
  }
  if (s.settings.autoPauseCritical) {
    const unreadCrit = s.notifications.find(n => !n.read && n.sev === "critical");
    if (unreadCrit && s.speed !== 0) { s.speed = 0; }
  }
}

// ─── مهاجرت ذخیره‌های قدیمی (SAV-FE03) ───
export function migrate(s: GameState): GameState {
  const t = s as GameState & Record<string, unknown>;
  if (!s.notifications) s.notifications = [];
  if (!s.chains) s.chains = [];
  if (!s.treaties) s.treaties = [];
  if (!s.negots) s.negots = [];
  if (!s.orgs) s.orgs = initOrgs();
  if (!s.provinces) s.provinces = buildProvinces(() => nextRand(s));
  if (s.co2 === undefined) s.co2 = 424;
  if (s.tempAnomaly === undefined) s.tempAnomaly = 1.2;
  if (!s.settings) s.settings = { colorblind: false, fontLarge: false, sound: true, autoPauseCritical: false, perfOverlay: false, tutorialStep: 5 };
  else if (s.saveVersion < 4 && s.settings.autoPauseCritical) { s.settings.autoPauseCritical = false; s.saveVersion = 4; } // مهاجرت یک‌باره: توقف خودکار دیگر پیش‌فرض نیست
  if (!s.objDone) s.objDone = [];
  if (s.objScore === undefined) s.objScore = 0;
  if (s.startGdp === undefined) s.startGdp = s.hist?.[0]?.gdp ?? (s.countries[s.playerIso] ? gdpB(s.countries[s.playerIso]) : 0);
  if (!s.mktVolume) s.mktVolume = { oil: 100, gas: 80, food: 120, ore: 90, tech: 140, gold: 30 };
  if (!s.mktCal) s.mktCal = computeCalibration(s);
  if (!s.mktLedger) s.mktLedger = [];
  if (!s.contracts) s.contracts = [];
  if (!s.chokepoints) s.chokepoints = mkChokepoints();
  if (!s.snapshots) s.snapshots = [];
  if (s.rngState === undefined) s.rngState = (Date.now() % 2147483647) | 0;
  if (s.seed === undefined) s.seed = s.rngState;
  if (!s.market.gas) s.market.gas = 75;
  if (!s.market.gold) s.market.gold = 2050;
  if (!s.mktHist || !s.mktHist.oil) s.mktHist = mkInitHist(s.market, () => nextRand(s));
  if (!s.mktHist.gas || !s.mktHist.gold) s.mktHist = mkInitHist(s.market, () => nextRand(s));
  if (s.pending === undefined) s.pending = null;
  if (typeof s.saveVersion !== "number" || s.saveVersion < 3) {
    for (const iso in s.countries) {
      const c = s.countries[iso] as Country;
      if (c.nuclear === undefined) c.nuclear = 0;
      if (c.nuclearArmed === undefined) c.nuclearArmed = NUCLEAR_ARMED_2025.includes(iso);
      if (c.sanctionedBy === undefined) {
        c.sanctionedBy = [];
        const pre = SANCTION_PRESET[iso];
        if (pre) for (const by of pre) if (s.countries[by]) c.sanctionedBy.push(by);
      }
      if (!c.macro) initEcon(c, () => nextRand(s)); else {
        if (c.macro.budgetPlan === undefined) c.macro.budgetPlan = { tax: c.tax, wel: c.wel, milS: 8, inf: c.inf, edR: 3 };
      }
      if (!c.sectors || !c.sectors.chains) initEcon(c, () => nextRand(s));
      if (!c.deposits) initEcon(c, () => nextRand(s));
      if (!c.popS) initEcon(c, () => nextRand(s));
      if (!c.pol || !c.pol.parties) initPolitics(c, () => nextRand(s));
      if (!c.pol.constitution) c.pol.constitution = { term: 48, termLimit: c.govt === "democracy" ? 2 : 99, amendmentThreshold: 67, electoralSystem: "prorata" };
      if (!c.pol.cabinet) c.pol.cabinet = { defense: { name: "—", comp: 50 }, economy: { name: "—", comp: 50 }, foreign: { name: "—", comp: 50 }, interior: { name: "—", comp: 50 } };
      if (c.pol.courtIndependence === undefined) c.pol.courtIndependence = c.govt === "democracy" ? 60 : 25;
      if (c.pol.termCount === undefined) c.pol.termCount = 0;
      if (c.popS && c.popS.realWage === undefined) c.popS.realWage = c.gdpPc * 0.55;
      if (!c.forces) initMilitary(c, () => nextRand(s));
      if (!c.urb) initMilitary(c, () => nextRand(s));
      if (!c.tec || !c.tec.lv) initMilitary(c, () => nextRand(s));
      if (!c.intel) initMilitary(c, () => nextRand(s));
      if (!c.env) initMilitary(c, () => nextRand(s));
      if (!c.personality) initMilitary(c, () => nextRand(s));
      if (!c.sim) c.sim = initSim(c, () => nextRand(s));
    }
    s.saveVersion = 3;
  }
  // جنگ‌های قدیمی بدون فیلدهای جدید
  for (const w of s.wars) {
    if (!w.fronts) w.fronts = [];
    if (!w.orderQueue) w.orderQueue = [];
    if (w.theaters === undefined) w.theaters = 1;
    for (const f of w.fronts) { if (f.committedA === undefined) { f.committedA = 34; f.committedB = 34; } }
    if (w.exA === undefined) { w.exA = 40; w.exB = 40; }
    if (!w.aims) w.aims = "limited";
    if (w.blockade === undefined) w.blockade = 0;
    if (w.peaceOffer === undefined) w.peaceOffer = null;
  }
  // مهاجرت v4: لایهٔ عمیق M3/M4 — وضعیت‌های خراب حذف تا در اولین تیک بازسازی شوند (SAV)
  if (s.saveVersion < 4) {
    for (const iso in s.countries) deepRepair(s, s.countries[iso]);
    s.saveVersion = 4;
  }
  return s;
}

// ─── اعمال تصمیم بازیکن (EVT-FE05) ───
export function applyDecision(s: GameState, opt: number): void {
  const d = s.pending;
  if (!d) return;
  const P = s.countries[s.playerIso];
  if (!P) { s.pending = null; return; }
  const gdp = gdpB(P);
  const T = s.countries[d.iso ?? ""];
  const setRel = (iso: string, dv: number) => { const v = clamp((P.rel[iso] ?? 0) + dv, -100, 100); P.rel[iso] = v; if (s.countries[iso]) s.countries[iso].rel[P.iso3] = v; };
  switch (d.kind) {
    case "peaceOffer": {
      const idx = s.wars.findIndex(w => (w.a === P.iso3 && w.b === d.iso) || (w.b === P.iso3 && w.a === d.iso));
      if (idx >= 0) {
        if (opt === 0) {
          const rep = d.amount ?? 0;
          if (rep > 0) P.treasury += rep;
          settleWar(s, idx, false);
          addNews(s, "war", "آتش‌بس امضا شد؛ جنگ پایان یافت." + (rep > 0 ? ` غرامت ${Math.round(rep)} میلیارد دلاری دریافت شد.` : ""));
        } else { addNews(s, "war", "پیشنهاد صلح رد شد — جنگ ادامه دارد. (برای پایان، از دکمهٔ «پیشنهاد صلح» در پنل نظامی استفاده کنید)"); const w = s.wars[idx]; if (w) { w.exA = clamp(w.exA + 2, 0, 100); w.exB = clamp(w.exB + 2, 0, 100); } } // peaceOffer نگه داشته می‌شود تا پیشنهاد تکراری نیاید
      }
      break;
    }
    case "epidemic":
      if (opt === 0) { P.macro.cycle -= 0.5; P.stability = clamp(P.stability + 6, 0, 100); P.gdpPc *= 0.995; addNews(s, "pol", "قرنطینهٔ سخت اعمال شد؛ اقتصاد کند اما مرگ‌ها مهار شد."); }
      else if (opt === 1) { P.treasury = Math.max(0, P.treasury - gdp * 0.015); P.tec.lv.med = Math.min(10, P.tec.lv.med + 1); addNews(s, "tec", "برنامهٔ واکسیناسیون اضطراری موفق بود؛ فناوری پزشکی بالا رفت."); }
      else { P.pop = Math.max(0.05, P.pop * 0.999); P.approval = clamp(P.approval - 4, 0, 100); addNews(s, "pol", "سیاست عادی‌انگاری؛ موج دوم بیماری فرا رسید و محبوبیت افت کرد."); }
      break;
    case "energyShock":
      if (opt === 0) { P.sectors.chains.STEEL = Math.max(5, (P.sectors.chains.STEEL ?? 50) - 8); P.sectors.chains.CHEM = Math.max(5, (P.sectors.chains.CHEM ?? 50) - 8); addNews(s, "econ", "صنایع انرژی‌بر موقتاً قطع شد؛ خانه‌ها گرم ماند."); }
      else if (opt === 1) { P.treasury = Math.max(0, P.treasury - gdp * 0.02); addNews(s, "econ", "خرید اضطراری گاز انجام شد؛ هزینه سنگین ولی شبکه پایدار ماند."); }
      else { P.approval = clamp(P.approval - 8, 0, 100); addNews(s, "pol", "خاموشی‌های گردانی اعلام شد؛ نارضایتی عمومی بالا رفت."); }
      break;
    case "summitInvite":
      if (T) {
        if (opt === 0) { setRel(T.iso3, 15); P.trade.includes(T.iso3) || P.trade.push(T.iso3); T.trade.includes(P.iso3) || T.trade.push(P.iso3); P.popS.migration += 0.1; addNews(s, "dip", `عضویت در اجلاس ${T.name} تصویب شد؛ تعرفه‌ها کاهش یافت.`); }
        else if (opt === 1) { setRel(T.iso3, 5); addNews(s, "dip", `عضویت ناظر در اجلاس ${T.name}.`); }
        else { setRel(T.iso3, -8); addNews(s, "dip", `دعوت ${T.name} رد شد.`); }
      }
      break;
    case "aidRequest":
      if (T) {
        if (opt === 0) { P.treasury = Math.max(0, P.treasury - gdp * 0.005); setRel(T.iso3, 20); for (const c of Object.values(s.countries)) if (c.govt === "democracy" && c.iso3 !== P.iso3) c.rel[P.iso3] = clamp((c.rel[P.iso3] ?? 0) + 4, -100, 100); addNews(s, "world", `بستهٔ امدادی به ${T.name} ارسال شد؛ وجههٔ جهانی بالا رفت.`); }
        else if (opt === 1) { P.treasury = Math.max(0, P.treasury - gdp * 0.001); setRel(T.iso3, 5); addNews(s, "world", `کمک نمادین به ${T.name}.`); }
        else { setRel(T.iso3, -10); addNews(s, "world", `درخواست کمک ${T.name} بی‌پاسخ ماند.`); }
      }
      break;
    case "brainDrain":
      if (opt === 0) { P.treasury = Math.max(0, P.treasury - gdp * 0.004); P.tec.rp += 40; P.popS.literacy = clamp(P.popS.literacy + 0.5, 0, 99); addNews(s, "tec", "بستهٔ نگهداشت نخبگان: بودجهٔ پژوهش بالا رفت و خروج متوقف شد."); }
      else if (opt === 1) { P.approval = clamp(P.approval - 4, 0, 100); P.tec.diffusion = clamp(P.tec.diffusion - 5, 10, 90); addNews(s, "pol", "سخت‌گیری بر خروج نخبگان؛ نارضایتی در دانشگاه‌ها."); }
      else { P.tec.rp = Math.max(0, P.tec.rp - 30); P.popS.migration -= 0.15; addNews(s, "tec", "موج مهاجرت نخبگان ادامه دارد؛ پژوهش آسیب دید."); }
      break;
    case "hijack":
      if (T) {
        if (opt === 0) {
          if (nextRand(s) < 0.6) { P.approval = clamp(P.approval + 10, 0, 100); setRel(T.iso3, -12); addNews(s, "war", `عملیات کماندویی موفق! گروگان‌ها آزاد شدند؛ ${T.name} اعتراض کرد.`); }
          else { P.approval = clamp(P.approval - 8, 0, 100); setRel(T.iso3, -30); P.stability = clamp(P.stability - 4, 0, 100); addNews(s, "war", `عملیات نجات فاجعه‌بار! تلفات داخلی و بحران دیپلماتیک با ${T.name}.`); }
        }
        else if (opt === 1) { P.treasury = Math.max(0, P.treasury - gdp * 0.002); addNews(s, "dip", "مذاکرهٔ پنهان: گروگان‌ها آزاد شدند؛ جزئیات محرمانه ماند."); }
        else { setRel(T.iso3, -6); P.approval = clamp(P.approval - 2, 0, 100); addNews(s, "dip", `فشار دیپلماتیک بر ${T.name}.`); }
      }
      break;
    case "generalStrike":
      if (opt === 0) { P.wel = Math.min(15, P.wel + 0.5); P.treasury = Math.max(0, P.treasury - gdp * 0.008); P.approval = clamp(P.approval + 5, 0, 100); addNews(s, "pol", "دولت خواسته‌های کارگری را پذیرفت؛ اعتصاب پایان یافت."); }
      else if (opt === 1) { P.stability = clamp(P.stability + 5, 0, 100); P.approval = clamp(P.approval - 8, 0, 100); for (const iso in s.countries) { const c = s.countries[iso]; if (c.govt === "democracy" && c !== P) c.rel[P.iso3] = clamp((c.rel[P.iso3] ?? 0) - 4, -100, 100); } addNews(s, "pol", "سرکوب اعتراضات کارگری؛ بازداشت‌های گسترده."); }
      else { P.treasury = Math.max(0, P.treasury - gdp * 0.003); P.approval = clamp(P.approval + 2, 0, 100); P.stability = clamp(P.stability + 2, 0, 100); addNews(s, "pol", "مذاکرات با اتحادیه‌ها به توافق رسید."); }
      break;
    case "corruption":
      if (opt === 0) { P.approval = clamp(P.approval + 4, 0, 100); P.pol.corruption = clamp(P.pol.corruption - 6, 0, 100); addNews(s, "pol", "وزرای متهم از دولت کنار رفتند."); }
      else if (opt === 1) { P.treasury = Math.max(0, P.treasury - gdp * 0.002); P.approval = clamp(P.approval + 2, 0, 100); P.pol.legitimacy = clamp(P.pol.legitimacy + 4, 0, 100); addNews(s, "pol", "شورای شفافیت تشکیل شد."); }
      else { P.approval = clamp(P.approval - 4, 0, 100); P.stability = clamp(P.stability + 1, 0, 100); addNews(s, "pol", "دولت از وزران دفاع کرد؛ اعتماد عمومی کاهش یافت."); }
      break;
    case "techOffer":
      if (opt === 0) { P.treasury = Math.max(0, P.treasury - gdp * 0.02); P.tech = Math.min(3, P.tech + 0.04); P.tec.lv.inf = Math.min(10, P.tec.lv.inf + 1); addNews(s, "tec", "قرارداد انتقال فناوری امضا شد."); }
      else if (opt === 1) { P.treasury = Math.max(0, P.treasury - gdp * 0.01); P.infBoost += 12; addNews(s, "tec", "مسیر بومی‌سازی انتخاب شد؛ ۱۲ ماه رشد تسریع."); }
      else { P.approval = clamp(P.approval + 1, 0, 100); addNews(s, "tec", "پیشنهاد رد شد؛ بخش داخلی حمایت شد."); }
      break;
    case "borderTension":
      if (T) {
        if (opt === 0) { setRel(T.iso3, 8); P.treasury = Math.max(0, P.treasury - gdp * 0.001); addNews(s, "dip", `تنش مرزی با ${T.name} فروکش کرد.`); }
        else if (opt === 1) { P.army += 20; setRel(T.iso3, -8); P.approval = clamp(P.approval + 3, 0, 100); addNews(s, "war", `بسیج مرزی؛ ارتش +۲۰ هزار.`); }
        else { setRel(T.iso3, 4); P.approval = clamp(P.approval - 5, 0, 100); addNews(s, "dip", `عقب‌نشینی از مرز ${T.name}.`); }
      }
      break;
    case "refugeeWave":
      if (T) {
        if (opt === 0) { P.pop += 0.8; P.wel = Math.min(15, P.wel + 0.3); P.approval = clamp(P.approval - 3, 0, 100); setRel(T.iso3, 12); addNews(s, "world", `پناهندگان ${T.name} پذیرفته شدند.`); }
        else { setRel(T.iso3, -8); P.approval = clamp(P.approval + 2, 0, 100); addNews(s, "world", "مرزها بسته شد."); }
      }
      break;
    case "discovery":
      if (opt === 0) { P.treasury += gdp * 0.03; addNews(s, "econ", "امتیاز میدان جدید به کنسرسیوم خارجی فروخته شد."); }
      else { P.treasury = Math.max(0, P.treasury - gdp * 0.01); P.infBoost += 12; addNews(s, "econ", "توسعهٔ ملی میدان جدید آغاز شد."); }
      break;
  }
  s.pending = null;
}

// ─── اقدامات بازیکن (گسترده) ───
export const Actions = {
  setSpeed(s: GameState, v: 0 | 1 | 2 | 3) { s.speed = v; },
  setTax(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.tax = clamp(v, 0, 60); },
  setWel(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.wel = clamp(v, 0, 15); },
  setInf(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.inf = clamp(v, 0, 10); },
  setEdu(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.popS.eduSpend = clamp(v, 0, 10); },
  setResearch(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.tec.funding = clamp(v, 0, 10); },
  setProcurement(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.forces.procurement = clamp(v, 0, 25); },
  setMoneyPrint(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.macro.moneyPrint = clamp(v, 0, 8); },
  select(s: GameState, iso: string | null) { s.sel = iso; },
  setMapMode(s: GameState, m: GameState["mapMode"]) { s.mapMode = m; },
  markNotifRead(s: GameState, id: number) { const n = s.notifications.find(x => x.id === id); if (n) n.read = true; },
  markAllRead(s: GameState) { s.notifications.forEach(n => { n.read = true; }); },
  setSettings(s: GameState, patch: Partial<GameState["settings"]>) { Object.assign(s.settings, patch); },
  nextTutorial(s: GameState) { s.settings.tutorialStep = Math.min(5, s.settings.tutorialStep + 1); },
  skipTutorial(s: GameState) { s.settings.tutorialStep = 5; },

  // ── قانون‌گذاری (LAW/ELE) ──
  enactPolicy(s: GameState, id: string): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const def = POLICIES.find(x => x.id === id);
    if (!def) return "سیاست ناشناخته";
    if (p.pol.policies[id]) return "این سیاست فعال است";
    if ((p.pol.policyCooldown[id] ?? 0) > 0) return `دورهٔ انتظار: ${p.pol.policyCooldown[id]} ماه`;
    if (def.govt && p.govt !== def.govt && !(def.govt === "democracy" && p.govt === "hybrid") && !(def.govt === "authoritarian" && p.govt !== "democracy")) return "ناسازگار با نوع حکومت";
    const dem = p.govt === "democracy" || p.govt === "hybrid";
    if (dem) {
      p.pol.bills.push({ id: s.nextId++, name: defName(id), status: "vote", months: 0, support: p.pol.legitimacy / 6, effect: id });
      addNews(s, "pol", `لایحهٔ «${defName(id)}» به پارلمان تقدیم شد.`);
      return null;
    }
    p.pol.policies[id] = 1;
    p.pol.legitimacy = clamp(p.pol.legitimacy - 2, 0, 100);
    addNews(s, "pol", `فرمان اجرایی: «${defName(id)}» اعمال شد (مشروعیت −۲).`);
    return null;
  },
  repealPolicy(s: GameState, id: string): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    if (!p.pol.policies[id]) return "فعال نیست";
    delete p.pol.policies[id];
    p.pol.policyCooldown[id] = 12;
    addNews(s, "pol", `سیاست «${defName(id)}» لغو شد.`);
    return null;
  },
  declareEmergency(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    if (p.pol.emergency > 0) return "وضعیت اضطراری فعال است";
    p.pol.emergency = 12;
    p.stability = clamp(p.stability + 8, 0, 100);
    p.pol.legitimacy = clamp(p.pol.legitimacy - 10, 0, 100);
    addNews(s, "pol", "وضعیت اضطراری ۱۲‌ماهه اعلام شد (بند غروب).");
    return null;
  },
  campaignPush(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const cost = gdpB(p) * 0.006;
    if (p.treasury < cost) return "خزانه کافی نیست";
    if (p.elec > 30) return "زمان انتخابات نزدیک نیست";
    p.treasury -= cost; p.pol.campaignFund += cost;
    addNews(s, "pol", "کمپین تبلیغاتی سنگین آغاز شد.");
    return null;
  },

  // ── مذاکرهٔ تجاری (TRD) ──
  startNegotiation(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    if (p.iso3 === iso) return "خودتان!";
    if (p.atWar.includes(iso)) return "در جنگ با این کشور هستید";
    if (s.negots.some(n => n.iso === iso && n.status === "active")) return "مذاکره‌ای فعال دارید";
    s.negots.push({ id: s.nextId++, iso, round: 1, maxRounds: 4, ourTariffCut: 3, theirTariffCut: 3, ourVolume: 5, theirVolume: 5, loan: 0, techAccess: false, status: "active", lastMsg: "مذاکره آغاز شد — پیشنهاد اولیه را بدهید.", theirTrust: 0 });
    return null;
  },
  updateNegotiation(s: GameState, id: number, patch: Partial<Negotiation>): string | null {
    const n = s.negots.find(x => x.id === id);
    if (!n || n.status !== "active") return null;
    Object.assign(n, patch);
    return null;
  },
  submitOffer(s: GameState, id: number): string | null {
    const p = s.countries[s.playerIso];
    const n = s.negots.find(x => x.id === id);
    if (!p || !n || n.status !== "active") return null;
    const t = s.countries[n.iso];
    if (!t) return null;
    if (n.loan > 0 && p.treasury < n.loan) return "خزانه برای این وام کافی نیست";
    const ev = evaluateOffer(s, p, t, n);
    if (ev.ok) { concludeTrade(s, n); n.status = "done"; n.lastMsg = ev.msg; return null; }
    if (n.round >= n.maxRounds) { n.status = "failed"; n.lastMsg = ev.msg; return null; }
    aiCounteroffer(n);
    n.round += 1;
    n.lastMsg = ev.msg + " (شرایط جدید مقابل را ببینید و دوباره پیشنهاد بدهید.)";
    return null;
  },
  cancelNegotiation(s: GameState, id: number) { const n = s.negots.find(x => x.id === id); if (n) { n.status = "failed"; n.lastMsg = "مذاکره را ما رها کردیم."; } },

  // ── دیپلماسی (DIP) ──
  improveRel(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    const cost = gdpB(p) * 0.0015;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    const nv = clamp((p.rel[iso] ?? 0) + 10, -100, 100);
    p.rel[iso] = nv; t.rel[s.playerIso] = nv;
    addNews(s, "dip", `دیپلماسی فعال: روابط با ${t.name} بهبود یافت.`);
    return `✓ روابط با ${t.name} +۱۰ شد (فعلی ${Math.round(nv)})`;
  },
  gift(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    const amount = gdpB(p) * 0.004;
    if (p.treasury < amount) return "خزانه کافی نیست";
    p.treasury -= amount; t.treasury += amount;
    const nv = clamp((p.rel[iso] ?? 0) + 14, -100, 100);
    p.rel[iso] = nv; t.rel[s.playerIso] = nv;
    addNews(s, "dip", `بستهٔ کمک مالی به ${t.name} — روابط گرم‌تر شد.`);
    return `✓ روابط با ${t.name} +۱۴ شد (فعلی ${Math.round(nv)})`;
  },
  treaty(s: GameState, iso: string, kind: "nonaggression" | "defense" | "scientific"): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    if (s.treaties.some(x => x.kind === kind && x.parties.includes(p.iso3) && x.parties.includes(iso) && !x.broken)) return "پیمان از قبل برقرار است";
    const need = kind === "defense" ? 70 : kind === "nonaggression" ? 25 : 45;
    if (relGet(s, p.iso3, iso) < need) return `روابط حداقل ${need}+ لازم است`;
    if (t.atWar.includes(p.iso3)) return "در جنگ هستید";
    s.treaties.push({ id: s.nextId++, kind, parties: [p.iso3, iso], months: 0, duration: kind === "nonaggression" ? 120 : 0, tariff: 0, compliance: 80 });
    const nv = clamp((p.rel[iso] ?? 0) + 6, -100, 100);
    p.rel[iso] = nv; t.rel[s.playerIso] = nv;
    addNews(s, "dip", `پیمان ${kind === "defense" ? "دفاع مشترک" : kind === "nonaggression" ? "عدم‌تجاوز" : "همکاری علمی"} با ${t.name} امضا شد.`);
    return `✓ پیمان با ${t.name} امضا شد`;
  },
  sanction(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    if (t.sanctionedBy.includes(p.iso3)) return "قبلاً تحریم کرده‌اید";
    if (p.trade.includes(iso)) return "ابتدا توافق تجاری را لغو کنید";
    if (p.allies.includes(iso)) return "تحریم متحد ممکن نیست";
    t.sanctionedBy.push(p.iso3);
    p.rel[iso] = clamp((p.rel[iso] ?? 0) - 15, -100, 100);
    t.rel[s.playerIso] = clamp((t.rel[s.playerIso] ?? 0) - 15, -100, 100);
    addNews(s, "dip", `${p.name} علیه ${t.name} تحریم‌های اقتصادی اعمال کرد.`);
    return `✓ ${t.name} تحریم شد`;
  },
  liftSanction(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    const i = t.sanctionedBy.indexOf(p.iso3);
    if (i < 0) return "تحریمی در کار نیست";
    t.sanctionedBy.splice(i, 1);
    p.rel[iso] = clamp((p.rel[iso] ?? 0) + 8, -100, 100);
    t.rel[s.playerIso] = clamp((t.rel[s.playerIso] ?? 0) + 8, -100, 100);
    addNews(s, "dip", `تحریم‌ها علیه ${t.name} لغو شد.`);
    return `✓ تحریم ${t.name} لغو شد`;
  },
  breakTreaty(s: GameState, id: number): string | null {
    const tr = s.treaties.find(x => x.id === id);
    if (!tr) return null;
    if (!tr.parties.includes(s.playerIso)) return null;
    const other = tr.parties.find(x => x !== s.playerIso)!;
    tr.broken = true;
    s.treaties.splice(s.treaties.indexOf(tr), 1);
    const P = s.countries[s.playerIso], T = s.countries[other];
    if (P && T) {
      P.rel[other] = clamp((P.rel[other] ?? 0) - 25, -100, 100);
      T.rel[s.playerIso] = clamp((T.rel[s.playerIso] ?? 0) - 30, -100, 100);
      for (const c of Object.values(s.countries)) if (c !== P && c !== T) c.rel[P.iso3] = clamp((c.rel[P.iso3] ?? 0) - 5, -100, 100); // بی‌اعتباری (DIP-FE07)
    }
    if (tr.kind === "trade" && P && T) { P.trade = P.trade.filter(x => x !== other); T.trade = T.trade.filter(x => x !== s.playerIso); }
    addNews(s, "dip", `پیمان با ${T?.name ?? "?"} یک‌جانبه لغو شد — اعتبار دیپلماتیک آسیب دید.`);
    return null;
  },
  imfLoan(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const gdp = gdpB(p);
    if (p.treasury > gdp * 0.05) return "نیاز فوری ندارید";
    const loan = gdp * 0.05;
    p.treasury += loan; p.debt += loan * 1.05;
    p.wel = Math.max(1.5, p.wel - 1.5); p.tax = clamp(p.tax + 2, 0, 60);
    p.approval = clamp(p.approval - 5, 0, 100);
    addNews(s, "econ", `بستهٔ وام IMF پذیرفته شد: ${Math.round(loan)} میلیارد دلار در ازای ریاضت.`);
    return `✓ وام ${Math.round(loan)} میلیارد $ دریافت شد`;
  },

  // ── نظامی (MIL/WAR/LOG) ──
  recruit(s: GameState, k: number): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const cost = k * 0.08;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost; p.army += k;
    addNews(s, "war", `${k.toLocaleString("fa")} نیروی جدید به ارتش پیوستند.`);
    return `✓ ارتش +${k.toLocaleString("fa")} هزار نفر شد`;
  },
  setDoctrine(s: GameState, d: "mass" | "tech" | "defense" | "naval"): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    if (p.forces.doctrine === d) return null;
    const cost = gdpB(p) * 0.004;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    p.forces.doctrine = d;
    addNews(s, "war", "دکترین نظامی جدید اتخاذ شد — سازمان یگان‌ها بازطراحی می‌شود.");
    return `✓ دکترین به «${d === "mass" ? "کثرت‌گرا" : d === "tech" ? "فناورانه" : d === "defense" ? "دفاعی" : "دریامحور"}» تغییر کرد`;
  },
  modernize(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    if (p.tech >= 3) return "سطح فناوری در سقف است";
    const cost = gdpB(p) * 0.012;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost; p.tech = Math.min(3, p.tech + 0.05);
    p.forces.equipment = clamp(p.forces.equipment + 3, 0, 100);
    addNews(s, "war", "برنامهٔ نوسازی تسلیحاتی آغاز شد.");
    return `✓ نوسازی: تجهیزات +۳ شد (${Math.round(p.forces.equipment)}٪)`;
  },
  blockade(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    const w = s.wars.find(x => (x.a === p.iso3 && x.b === iso) || (x.b === p.iso3 && x.a === iso));
    if (!w) return "ابتدا در جنگ باشید";
    if (w.blockade === 2) return "بلوکاژ کامل است";
    const need = w.blockade === 0 ? 1 : 2;
    const cost = gdpB(p) * 0.008 * need;
    if (p.treasury < cost) return "خزانه کافی نیست";
    if (p.forces.navy < t.forces.navy * 0.8) return "ناوگان شما کافی نیست";
    p.treasury -= cost;
    w.orderQueue.push({ kind: "blockade", arg: need, monthsLeft: 1 }); // تأخیر فرمان (WAR-FE04)
    addNews(s, "war", `فرمان ${need === 1 ? "بلوکاژ دریایی" : "بلوکاژ کامل"} ${t.name} صادر شد — تا رسیدن به جبهه یک ماه.`);
    return `✓ فرمان بلوکاژ صادر شد — یک ماه بعد اجرا می‌شود`;
  },
  investInfra(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const cost = gdpB(p) * 0.02;
    if (p.treasury < cost) return "خزانه کافی نیست";
    if (p.infBoost > 0) return "پروژهٔ زیرساختی قبلی هنوز فعال است";
    p.treasury -= cost; p.infBoost = 24;
    addNews(s, "econ", "پروژهٔ ملی زیرساخت آغاز شد — ۲۴ ماه رشد تسریع‌شده.");
    return "✓ پروژهٔ ملی زیرساخت آغاز شد (۲۴ ماه رشد سریع‌تر)";
  },
  buildProject(s: GameState, provId: string, cat: string): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const provs = s.provinces[p.iso3] ?? [];
    const prov = provs.find(x => x.id === provId);
    if (!prov) return "استان نامعتبر";
    if (p.urb.projects.length >= 3) return "حداکثر ۳ پروژهٔ هم‌زمان";
    const cost = gdpB(p) * 0.012 * (1 + provs.length / 20);
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    p.urb.projects.push({ id: s.nextId++, cat, prov: provId, monthsLeft: cat === "سد و آب" ? 18 : cat === "بندر" ? 15 : cat === "ریل" ? 20 : 12, cost });
    addNews(s, "econ", `پروژهٔ «${cat}» در استان ${prov.name} آغاز شد (${Math.round(cost)} میلیارد $).`);
    return `✓ پروژهٔ «${cat}» در ${prov.name} آغاز شد`;
  },
  provinceInvest(s: GameState, provId: string): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const prov = (s.provinces[p.iso3] ?? []).find(x => x.id === provId);
    if (!prov) return null;
    const cost = gdpB(p) * 0.003;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    prov.unrest = clamp(prov.unrest - 14, 0, 100);
    prov.infra = clamp(prov.infra + 4, 0, 100);
    return `✓ ${prov.name}: زیرساخت +۴ و ناآرامی −۱۴`;
  },
  declareWar(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    if (p.atWar.includes(iso)) return "قبلاً در جنگ هستید";
    if (t.nuclearArmed && !p.nuclearArmed) return "بازدارندگی هسته‌ای: حمله به قدرت هسته‌ای خودکشی است";
    const cb = casusBelli(s, p, t);
    s.wars.push({ a: p.iso3, b: iso, score: 0, months: 0, casA: 0, casB: 0, fronts: [], exA: 0, exB: 5, aims: "limited", blockade: 0, peaceOffer: null, orderQueue: [], theaters: 1 });
    p.atWar.push(iso); t.atWar.push(p.iso3);
    p.rel[iso] = -100; t.rel[s.playerIso] = -100;
    let condemned = 0;
    for (const o in s.countries) {
      const c = s.countries[o];
      if (c !== p && c !== t && c.govt === "democracy") { c.rel[p.iso3] = clamp((c.rel[p.iso3] ?? 0) - 6, -100, 100); condemned++; }
    }
    addNews(s, "dip", `سازمان ملل حمله به ${t.name} را محکوم کرد (${condemned} دموکراسی روابط سردتر شد).`);
    // بهانۀ جنگ روی محبوبیت اثر دارد (DIP-FE10)
    p.approval = clamp(p.approval + (cb.score > 40 ? 4 : relGet(s, p.iso3, iso) < -70 ? 2 : -8), 0, 100);
    addNews(s, "war", `اعلان جنگ! ${p.name} به ${t.name} حمله کرد. بهانه: ${cb.label}.`);
    return `✓ جنگ با ${t.name} آغاز شد — از پنل ⚔ نظامی، جبهه‌ها را پیش ببرید تا اشغال و الحاق انجام شود`;
  },
  offerPeace(s: GameState, iso: string): string | null {
    const idx = s.wars.findIndex(w => (w.a === s.playerIso && w.b === iso) || (w.b === s.playerIso && w.a === iso));
    if (idx < 0) return "جنگی یافت نشد";
    const w = s.wars[idx];
    const myScore = w.a === s.playerIso ? w.score : -w.score;
    const myEx = w.a === s.playerIso ? w.exA : w.exB;
    const accept = myScore < -20 || w.months > 12 || myEx > 55 || nextRand(s) < 0.4;
    if (accept) { settleWar(s, idx, false); addNews(s, "war", "پیشنهاد صلح پذیرفته شد — جنگ پایان یافت."); return null; }
    addNews(s, "war", "پیشنهاد صلح رد شد — دشمن جنگ را ادامه می‌دهد.");
    return null;
  },
  totalWar(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const w = s.wars.find(x => x.a === p.iso3 || x.b === p.iso3);
    if (!w) return "جنگی در جریان نیست";
    if (w.aims === "total") return "قبلاً جنگ تمام‌عیار اعلام شده";
    w.orderQueue.push({ kind: "total", monthsLeft: 1 });
    p.approval = clamp(p.approval - 5, 0, 100);
    addNews(s, "war", "فرمان بسیج عمومی صادر شد — اقتصاد جنگی از ماه بعد فعال می‌شود.");
    return null;
  },

  // الحاق رسمی استان اشغال‌شده به خاک کشور (GAM/WAR-FE10) — مسیر مستقیم «گرفتن زمین» برای بازیکن
  annexProvince(s: GameState, provId: string): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const w = s.wars.find(x => x.a === p.iso3 || x.b === p.iso3);
    if (!w) return "جنگی در جریان نیست — ابتدا از پنل دیپلماسی جنگ اعلان کنید";
    const enemyIso = w.a === p.iso3 ? w.b : w.a;
    const list = s.provinces[enemyIso];
    if (!list || !list.length) return "دشمن استان مدیریتی ندارد؛ با پیروزی قاطع در صلح، غرامت بگیرید";
    const prov = list.find(x => x.id === provId);
    if (!prov) return "استان یافت نشد";
    if (prov.occupiedBy !== p.iso3) return "این استان هنوز اشغال نشده — پیشروی جبهه را به ۱۰۰٪ برسانید";
    const myScore = w.a === p.iso3 ? w.score : -w.score;
    if (myScore < 15) return `برتری جبهه کافی نیست (فعلی ${Math.round(myScore)} — لازم: ۱۵+)؛ جبهه‌ها را پیش ببرید یا نیرو تخصیص دهید`;
    const cost = gdpB(p) * 0.008;
    // ادغام همیشه ممکن است: کسری خزانه با استقراض (۱٫۲ برابر) تأمین می‌شود
    if (p.treasury >= cost) p.treasury -= cost;
    else { const shortfall = cost - p.treasury; p.treasury = 0; p.debt += shortfall * 1.2; }
    // انتقال رسمی مالکیت
    list.splice(list.indexOf(prov), 1);
    prov.iso = p.iso3; prov.occupiedBy = undefined; prov.unrest = 60; prov.insurgency = 45; prov.govComp = 30;
    (s.provinces[p.iso3] ??= []).push(prov);
    p.pop = p.pop + prov.pop;
    w.score = (w.a === p.iso3 ? 1 : -1) * clamp(myScore - 22, -100, 100); // دفعات الحاق، برتری باقی‌مانده را می‌کاهد
    // واکنش بین‌المللی
    let newSanct = 0;
    for (const iso in s.countries) {
      const c = s.countries[iso];
      if (c === p) continue;
      if (c.govt === "democracy") {
        c.rel[p.iso3] = clamp((c.rel[p.iso3] ?? 0) - 12, -100, 100);
        if ((c.rel[p.iso3] ?? 0) < -15 && nextRand(s) < 0.3 && !p.sanctionedBy.includes(iso)) { p.sanctionedBy.push(iso); newSanct++; }
      }
    }
    p.approval = clamp(p.approval + 6, 0, 100);   // موج ملی‌گرایی
    p.stability = clamp(p.stability - 3, 0, 100);  // بار ادغام
    addNews(s, "war", `🚩 الحاق: استان «${prov.name}» رسماً بخشی از خاک ${p.name} شد. ${newSanct > 0 ? newSanct + " دموکراسی تحریم اعمال کرد." : "جامعهٔ جهانی محکوم کرد."}`);
    s.notifications.push({ id: s.nextId++, day: s.day, title: "الحاق استان", body: `«${prov.name}» رسماً ضمیمهٔ خاک شد. ناآرامی بالا — امنیت و زیرساخت آن را مدیریت کنید.`, sev: "critical", read: false });
    return `✓ استان «${prov.name}» رسماً به خاک شما الحاق شد!`;
  },

  // ── اطلاعات (INT) ──
  launchIntel(s: GameState, iso: string, kind: "spy" | "cyber" | "sat" | "coop"): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    if (p.intel.ops.some(o => o.target === iso)) return "عملیاتی روی این کشور فعال است";
    const costs: Record<string, number> = { spy: 0.002, cyber: 0.003, sat: 0.008, coop: 0.001 };
    const cost = gdpB(p) * costs[kind];
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    p.intel.ops.push({ id: s.nextId++, kind, target: iso, monthsLeft: kind === "sat" ? 4 : kind === "coop" ? 2 : 3, risk: kind === "cyber" ? 0.4 : 0.25 });
    addNews(s, "intel", kind === "coop" ? `پیشنهاد همکاری اطلاعاتی به ${t.name} داده شد.` : `عملیات ${kind === "spy" ? "جاسوسی" : kind === "cyber" ? "سایبری" : "ماهواره‌ای"} علیه ${t.name} آغاز شد.`);
    return null;
  },
  fundCounterintel(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const cost = gdpB(p) * 0.003;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    p.intel.counterintel = clamp(p.intel.counterintel + 8, 0, 100);
    return null;
  },

  // ── فناوری (TEC) ──
  startResearch(s: GameState, dom: string): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const lv = p.tec.lv[dom] ?? 1;
    if (lv >= 10) return "سقف این دامنه";
    if (p.tec.active.some(a => a.id.split("_")[0] === dom)) return "پروژه‌ای در این دامنه فعال است";
    const cost = 8 + lv * 4;
    if (p.tec.rp < cost) return `امتیاز پژوهش کافی نیست (${Math.round(p.tec.rp)}/${cost})`;
    p.tec.rp -= cost;
    p.tec.active.push({ id: `${dom}_${lv}`, monthsLeft: 6 + lv * 2 });
    addNews(s, "tec", `پروژهٔ پژوهشی جدید در دامنهٔ ${dom} آغاز شد.`);
    return null;
  },
  // ── حاکمیتیت قانون اساسی/کابینه/دادگاه (GOV-FE02/04/10, ELE-FE02) ──
  amendConstitution(s: GameState, kind: "term" | "system" | "termLimit"): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const P = p.pol;
    const cost = gdpB(p) * 0.004;
    if (p.treasury < cost) return "خزانه کافی نیست";
    const dem = p.govt === "democracy" || p.govt === "hybrid";
    if (dem) {
      const govSeats = P.parties.filter(x => P.rulingCoalition.includes(x.id)).reduce((a, x) => a + x.seats, 0);
      if (govSeats + P.legitimacy / 8 < P.constitution.amendmentThreshold) return `اکثریت اصلاح (${P.constitution.amendmentThreshold}+) در پارلمان نیست`;
    }
    p.treasury -= cost;
    P.legitimacy = clamp(P.legitimacy - 5, 0, 100);
    if (kind === "term") P.constitution.term = P.constitution.term === 48 ? 60 : 48;
    if (kind === "termLimit") P.constitution.termLimit = P.constitution.termLimit >= 99 ? 2 : 99;
    if (kind === "system") P.constitution.electoralSystem = P.constitution.electoralSystem === "prorata" ? "mixed" : P.constitution.electoralSystem === "mixed" ? "majoritarian" : "prorata";
    addNews(s, "pol", `اصلاحیهٔ قانون اساسی تصویب شد (${kind === "term" ? "دورهٔ انتخاباتی" : kind === "termLimit" ? "سقف دوره" : "نظام انتخاباتی: " + P.constitution.electoralSystem}).`);
    return null;
  },
  appointMinister(s: GameState, portfolio: string): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    if (!p.pol.cabinet[portfolio]) return "وزارتخانه نامعتبر";
    const cost = gdpB(p) * 0.001;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    p.pol.cabinet[portfolio] = { name: "وزیر جدید", comp: 45 + Math.floor(nextRand(s) * 45) };
    p.pol.legitimacy = clamp(p.pol.legitimacy - 1, 0, 100);
    addNews(s, "pol", `وزیر جدید ${portfolio === "defense" ? "دفاع" : portfolio === "economy" ? "اقتصاد" : portfolio === "foreign" ? "خارجه" : "کشور"} معرفی شد.`);
    return null;
  },
  appointJudges(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const cost = gdpB(p) * 0.002;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    p.pol.courtIndependence = clamp(p.pol.courtIndependence + 6, 0, 100);
    p.pol.legitimacy = clamp(p.pol.legitimacy + 2, 0, 100);
    return null;
  },
  // ── سازمان‌ها (ORG-FE01/02/09) ──
  joinOrg(s: GameState, orgId: string): string | null {
    const p = s.countries[s.playerIso]; const o = s.orgs.find(x => x.id === orgId);
    if (!p || !o) return null;
    if (o.members.includes(p.iso3)) return "قبلاً عضو هستید";
    if (o.kind === "military" && p.atWar.length > 0) return "در جلبیدن عضویت نظامی ممکن نیست";
    const needRel = o.kind === "military" ? 40 : 20;
    let ok = 0;
    for (const m of o.members) if ((s.countries[m]?.rel[p.iso3] ?? 0) > needRel) ok++;
    if (ok < Math.max(1, Math.floor(o.members.length * 0.3))) return "حداقل ۳۰٪ اعضا باید موافق باشند";
    o.members.push(p.iso3);
    addNews(s, "dip", `عضویت در ${o.fa} تصویب شد.`);
    return null;
  },
  leaveOrg(s: GameState, orgId: string): string | null {
    const p = s.countries[s.playerIso]; const o = s.orgs.find(x => x.id === orgId);
    if (!p || !o) return null;
    if (!o.members.includes(p.iso3)) return "عضو نیستید";
    o.members = o.members.filter(m => m !== p.iso3);
    for (const m of o.members) { const C = s.countries[m]; if (C) C.rel[p.iso3] = clamp((C.rel[p.iso3] ?? 0) - 5, -100, 100); }
    addNews(s, "dip", `خروج از ${o.fa} — اعضا ناراضی شدند.`);
    return null;
  },
  foundOrg(s: GameState, name: string): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    if (p.allies.length < 2) return "حداقل ۲ متحد لازم است";
    const cost = gdpB(p) * 0.01;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    s.orgs.push({ id: "P" + s.nextId, name, fa: name, members: [p.iso3, ...p.allies.slice(0, 3)], permanent: [], voting: "one", budget: 0.05, resolutions: [], kind: "political" });
    addNews(s, "dip", `سازمان جدید «${name}» با محوریت ${p.name} تأسیس شد!`);
    return null;
  },
  // تخصیص نیرو به جبهه (WAR-FE02)
  reallocFront(s: GameState, warIdx: number, provId: string, pct: number): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const w = s.wars[warIdx];
    if (!w || (w.a !== p.iso3 && w.b !== p.iso3)) return "جنگ شما نیست";
    const f = w.fronts.find(x => x.prov === provId);
    if (!f) return "جبهه نامعتبر";
    const mine = w.a === p.iso3 ? "committedA" : "committedB";
    f[mine] = clamp(pct, 5, 90);
    return null;
  },
  // آموزش استاندارها (URB-FE09)
  trainGovernors(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const cost = gdpB(p) * 0.002;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    for (const pv of s.provinces[p.iso3] ?? []) pv.govComp = clamp(pv.govComp + 6, 0, 100);
    addNews(s, "pol", "برنامهٔ توانمندسازی استانداران تکمیل شد.");
    return null;
  },

  nuclearStep(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    if (p.nuclearArmed) return "برنامهٔ هسته‌ای تکمیل شده است";
    const cost = gdpB(p) * 0.02;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    const before = p.nuclear;
    p.nuclear = clamp(p.nuclear + 6 + nextRand(s) * 3, 0, 100);
    if (before < 50 && p.nuclear >= 50) addNews(s, "war", "آزمایش‌های زیرساختی برنامهٔ هسته‌ای افشا شد؛ آژانس بین‌المللی هشدار داد.");
    if (p.nuclear >= 100) {
      p.nuclear = 100; p.nuclearArmed = true;
      addNews(s, "war", "🧨 کشور شما رسماً قدرت هسته‌ای شد!");
      let newSanctions = 0;
      for (const iso in s.countries) {
        const c = s.countries[iso];
        if (c === p) continue;
        const hasOpinion = c.rel[p.iso3] !== undefined;
        if (hasOpinion || c.govt === "democracy") {
          c.rel[p.iso3] = clamp((c.rel[p.iso3] ?? 0) - 25, -100, 100);
          if ((c.rel[p.iso3] ?? 0) < 10 && nextRand(s) < 0.6 && !p.sanctionedBy.includes(iso)) { p.sanctionedBy.push(iso); newSanctions++; }
        }
      }
      if (newSanctions > 0) addNews(s, "dip", `موج تحریم‌های جدید: ${newSanctions} کشور علیه برنامهٔ هسته‌ای شما تحریم اعمال کرد.`);
    } else addNews(s, "war", `پیشبرد برنامهٔ هسته‌ای: ${p.nuclear.toFixed(0)}٪.`);
    return null;
  },
};

function defName(id: string): string {
  const map: Record<string, string> = {
    subsidy_food: "یارانهٔ معیشتی غذا", min_wage: "دستمزد حداقلی تهاجمی", uhc: "بیمهٔ همگانی سلامت", free_edu: "آموزش عالی رایگان",
    flat_tax: "مالیات تک‌نرخی", wealth_tax: "مالیات بر ثروت", anti_corr: "کمیسیون ضدفساد", press_free: "آزادی مطبوعات", censor: "سانت رسانه‌ای",
    nat_service: "خدمت وظیفهٔ عمومی", green_new: "انقلاب سبز", carbon_tax: "مالیات کربن", baby_boost: "بستهٔ فرزندآوری", pension_up: "بازنشستگی سخاوتمندانه",
    tech_park: "پارک‌های فناوری", import_sub: "جایگزینی واردات", open_door: "درهای باز تجاری", sme_credit: "اعتبار خرد و SME", housing: "ساخت انبوه مسکن",
    urban_rail: "قطار شهری بین‌استانی", e_visa: "ویزای الکترونیک باز", skill_visa: "ویزای استعداد", dig_gov: "دولت الکترونیک", state_cap: "سرمایه‌گذاری دولتی راهبردی",
  };
  return map[id] ?? id;
}

// ─── رتبه‌بندی ───
export function gdpRank(s: GameState, iso: string): number {
  const arr = Object.values(s.countries).sort((a, b) => gdpB(b) - gdpB(a));
  return arr.findIndex(c => c.iso3 === iso) + 1;
}
export function milRank(s: GameState, iso: string): number {
  const arr = Object.values(s.countries).sort((a, b) => power(s, b) - power(s, a));
  return arr.findIndex(c => c.iso3 === iso) + 1;
}
export function difficulty(c: Country): number {
  const gdp = gdpB(c);
  let sc = 0;
  if (gdp > 5000) sc = 1; else if (gdp > 1000) sc = 2; else if (gdp > 200) sc = 3; else if (gdp > 30) sc = 4; else sc = 5;
  if (c.res.length >= 3) sc = Math.max(1, sc - 1);
  if (c.stability < 40) sc = Math.min(5, sc + 1);
  return sc;
}
export { IDEAL_WEL };
