// ─── ماژول اقتصاد (WBS: MAC/POP/AGR/RES/IND — ۶۸۰ وظیفه) ────────────────
import type { Country, GameState, CommodityKey } from "./types";
import { COMMODITIES } from "./types";
import { nextRand } from "./rng";
import { CHAINS, POLICIES, LANDLOCKED } from "./data2";

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const gdpB = (c: Country) => Math.max(0.05, c.pop * c.gdpPc);
const POLICY_COST: Record<string, number> = Object.fromEntries(POLICIES.map(p => [p.id, p.costPct]));

// ─── مقداردهی اولیهٔ زیرسیستم‌های اقتصادی (نیاز برای newGame و migrate) ───
export function initEcon(c: Country, rng: () => number = Math.random): void {
  const gdp = gdpB(c);
  const oilGas = c.res.includes("OIL"), hasGas = c.res.includes("GAS"), hasOre = c.res.includes("ORE"), hasFood = c.res.includes("FOOD"), hasTech = c.res.includes("TECH"), hasFin = c.res.includes("FIN");
  // ترکیب بخشی بر اساس توسعه‌یافتگی
  const dev = clamp(c.gdpPc / 60, 0.05, 1);
  const agr = clamp(0.28 - dev * 0.23, 0.02, 0.4) * (hasFood ? 1.35 : 1);
  const ind = clamp(0.2 + (1 - dev) * 0.16, 0.12, 0.45) * (hasOre || oilGas ? 1.25 : 1);
  const tot = agr + ind + (1 - 0.35);
  c.sectors = {
    agr: agr / tot * 0.99, ind: ind / tot * 0.99, serv: Math.max(0.05, 1 - agr / tot - ind / tot),
    agrProd: 0.6 + dev * 0.7, indProd: 0.55 + dev * 0.8, servProd: 0.55 + dev * 0.85,
    capacityUtil: 70 + rng() * 8,
    chains: {},
  };
  for (const ch of CHAINS) c.sectors.chains[ch.id] = oilGas && ch.input === "oil" ? 60 : hasGas && ch.input === "gas" ? 55 : hasOre && ch.input === "ore" ? 58 : hasFood && ch.input === "food" ? 62 : hasTech && ch.input === "tech" ? 45 : 20 + rng() * 15;
  c.macro = {
    inflation: 2 + rng() * 3 + (oilGas ? 1.5 : 0),
    unemployment: clamp(9 - dev * 6 + rng() * 2, 2.5, 28),
    cpi: 100, gdpReal: gdp, gdpNominal: gdp,
    cycle: rng() * 2 - 1,
    cbRate: clamp(3 + rng() * 3, 0.5, 18),
    moneyPrint: 0, fx: 1, currencyName: "واحد پول ملی", freeFloat: c.govt === "democracy" || c.govt === "hybrid",
    fxReserves: gdp * (0.06 + rng() * 0.12),
    budgetPlan: { tax: c.tax, wel: c.wel, milS: clamp(c.army * 0.045 * 12 / Math.max(gdp, 1) * 100, 1, 30), inf: c.inf, edR: 3 },
    autoStabilizer: c.govt === "democracy",
  };
  c.deposits = {
    oil: oilGas ? 40 + rng() * 120 : 0, gas: hasGas ? 45 + rng() * 120 : 0,
    ore: hasOre ? 50 + rng() * 90 : 15 + rng() * 20,
    food: 30 + rng() * 50 + (hasFood ? 60 : 0), gold: rng() < 0.3 ? 15 + rng() * 40 : 0,
    oilMined: 0, exploration: 0,
    stock: { oil: 1.5, food: 3, gas: 1 },
  };
  const young = clamp(0.42 - dev * 0.18, 0.15, 0.45);
  const old = clamp(0.05 + dev * 0.15, 0.03, 0.25);
  c.popS = {
    young, old, adult: 1 - young - old,
    birthRate: clamp(30 - dev * 20 + (c.region === "AF" ? 8 : 0), 7, 44),
    deathRate: clamp(10 - dev * 6.5, 4, 15), lifeExp: 60 + dev * 20,
    literacy: clamp(55 + dev * 40, 30, 99), urbanShare: clamp(45 + dev * 35, 15, 95),
    laborPart: 52 + rng() * 12, unemp: 0, realWage: c.gdpPc * 0.55,
    migration: 0, refugeesIn: 0, gini: clamp(0.45 - dev * 0.1 + (c.region === "SA" ? 0.08 : 0), 0.24, 0.62),
    poverty: clamp(40 - dev * 35, 2, 70), eduSpend: 3,
  };
  c.popS.unemp = c.macro.unemployment;
  // مقادیر مشتق پیش‌فرض (برای کالیبراسیون بازار در روز صفر)
  (c as Country & { foodSec?: number }).foodSec = clamp(55 + dev * 35, 30, 95);
  (c as Country & { oilOut?: number }).oilOut = oilGas ? 1.5 : 0;
  // ضد-توپُل MAC-FE14: رشد پایهٔ کشورهای بزرگ کمی کمتر (بازده نزولی مقیاس)
  if (gdp > 5000) c.baseGrowth = Math.min(c.baseGrowth, 2.6);
}

// ─── حلقهٔ ماهانهٔ اقتصاد هر کشور ───
export function econMonthly(s: GameState, c: Country, worldGdpShare: number): void {
  const gdp = gdpB(c);
  const M = c.macro, S = c.sectors, P = c.popS;

  // ۱) چرخهٔ تجاری (MAC-FE11): موج سینوسی + شوک
  M.cycle = clamp(M.cycle * 0.93 + Math.sin(s.monthCount / 14) * 0.12 + (nextRand(s) - 0.5) * 0.09, -1, 1);

  // ۲) رشد واقعی: پایه + زیرساخت + ثبات + فناوری + چرخه − جنگ − تحریم − تورم بالا − بازده نزولی مقیاس (ضد-توپُل)
  // اثر فناوری: افزایش بهره‌وری پله‌ای و محدود، نه مرکب ماهانه (رفع انفجار GDP)
  let g = (c.baseGrowth / 100 / 12) * 0.75; // ضریب تعادل جهانی (BAL): رشد پایهٔ واقع‌بینانه‌تر
  g += (c.inf / 100) * 0.02;
  g += ((c.stability - 50) / 100) * 0.0007;
  if (c.infBoost > 0) g += 0.0016;
  g += (S.capacityUtil - 72) * 0.00004;
  g += M.cycle * 0.0009;
  g += Math.min(0.002, (c.tec.lv.ind - 3) * 0.0006 + (c.tec.lv.inf - 3) * 0.0005); // اثر فناوری سقف‌دار
  const myWar = s.wars.find(w => (w.a === c.iso3 || w.b === c.iso3));
  g -= c.atWar.length * (myWar?.blockade === 2 ? 0.008 : 0.0035);
  g -= Math.min(0.006, c.sanctionedBy.length * 0.0009); // تحریم: کاهش رشد با سازگاری تدریجی
  g -= Math.max(0, M.inflation - 12) * 0.0004;
  // ضد-توپُل MAC-FE14: مالیات تصاعدی بر رشدِ فراتر از ۰٫۴٪ ماهانه برای غول‌های بیش از ۱۸٪ سهم جهانی
  const over = g - 0.004;
  if (over > 0 && worldGdpShare > 0.18) g = 0.004 + over * (1 - Math.min(0.8, (worldGdpShare - 0.18) * 5));
  g -= c.pol.emergency > 0 ? 0.0015 : 0;
  g += (nextRand(s) - 0.5) * 0.0016;

  // ۳) تورم (MAC-FE03): چاپ پول + گرمایش + قیمت واردات (نفت/غذا) + جنگ
  let infl = 0;
  infl += M.moneyPrint * 1.4;
  infl += Math.max(0, M.cycle) * 0.05 + (S.capacityUtil > 88 ? (S.capacityUtil - 88) * 0.03 : 0);
  infl += ((s.market.oil - 90) / 90) * 0.05 + ((s.market.food - 110) / 110) * 0.07; // عبور قیمت وارداتی معتدل
  infl -= M.cbRate * 0.032;
  if (c.atWar.length) infl += 0.35 * c.atWar.length;
  infl += (c.pol.corruption / 100) * 0.15;
  M.inflation = clamp(M.inflation * 0.82 + (M.inflation + infl * 12) * 0.18, -2.5, 220);
  // مهار ابرتورم: ریاضت پولی خودکار (MAC-FE20/21)
  if (M.inflation > 18) M.moneyPrint *= 0.55;
  if (M.inflation > 40 && c.iso3 !== s.playerIso) { c.wel = Math.max(1, c.wel - 0.3); c.tax = clamp(c.tax + 0.5, 0, 60); M.moneyPrint = 0; }
  M.cpi *= 1 + M.inflation / 100 / 12;
  // بانک مرکزی دوطرفه: هم مهار تورم هم مهار رکود (MAC-FE17/21)
  M.cbRate = clamp(M.cbRate + clamp((M.inflation - 4) * 0.05, -0.5, 0.6), 0.25, 24);

  // ۴) ارز (MAC-FE19/20): فشار از تورم+کسری؛ دفاع با ذخایر
  const pressure = (M.inflation - 3) / 100 / 12 + (c.treasury <= 0 ? 0.004 : 0) + c.atWar.length * 0.003 - (M.freeFloat ? 0 : 0.002);
  if (M.freeFloat) M.fx *= 1 + pressure;
  else {
    if (pressure > 0.004 && M.fxReserves > gdp * 0.01) { M.fxReserves -= gdp * 0.006; }
    else if (pressure > 0.004) { M.fx *= 1 + pressure * 2.2; addNewsOnce(s, "econ", `${c.name}: فشار بر ارز ملی — ذخایر کافی نیست، کاهش ارزش پول.`, c.iso3); }
  }
  if (M.fx > 250) { // بحران ارزی → اصلاح
    M.fx = 1; M.inflation = clamp(M.inflation * 0.6, 3, 60); M.fxReserves *= 0.4;
    c.approval = clamp(c.approval - 6, 0, 100);
    addNewsOnce(s, "econ", `${c.name}: سقوط پول ملی و اصلاح ارزی!`, c.iso3);
  }

  // ۵) بیکاری (MAC-FE09/POP-FE06): اوکان + رشد + سیاست‌ها
  const unempTarget = clamp(11 - (g * 12 * 100) * 1.6 - dev2(c) * 5 + (S.capacityUtil < 60 ? 4 : 0) - (c.pol.policies["sme_credit"] ? 1.2 : 0) - (c.pol.policies["housing"] ? 1 : 0), 1.5, 22);
  P.unemp = clamp(P.unemp + (unempTarget - P.unemp) * 0.18, 1.2, 24);
  M.unemployment = P.unemp;

  // ۶) جمعیت (POP-FE02/03/04): تولد/مرگ/پیوست‌ها + پناهندگان
  const pol0 = c.pol.policies;
  const birthAdj = (pol0["baby_boost"] ? 1.5 : 0) + (pol0["uhc"] ? 0.4 : 0) - (pol0["pension_up"] ? 0.3 : 0);
  P.birthRate = clamp(P.birthRate * 0.995 + birthAdj * 0.02, 6, 46);
  P.deathRate = clamp(P.deathRate * 0.998 - (c.tec.lv.med - 3) * 0.015, 3.4, 16);
  const births = (P.birthRate / 1000) * c.pop / 12;
  const deaths = (P.deathRate / 1000) * c.pop / 12;
  const warDeath = c.atWar.length ? c.pop * 0.00012 * c.atWar.length : 0;
  c.pop = Math.max(0.05, c.pop + births - deaths - warDeath + P.migration / 12);
  // سنی‌شدن آرام
  const youngT = clamp(P.birthRate / 42 * 0.42, 0.14, 0.46);
  P.young += (youngT - P.young) * 0.008; P.old += (0.03 + dev2(c) * 0.16 - P.old) * 0.006; P.adult = 1 - P.young - P.old;
  P.lifeExp = clamp(P.lifeExp + (c.tec.lv.med - 3) * 0.004 + (pol0["uhc"] ? 0.008 : 0), 52, 92);
  P.urbanShare = clamp(P.urbanShare + (75 - P.urbanShare) * 0.0015, 12, 96);
  // مشارکت نیروی کار (POP-FE05): با توسعه و سیاست‌ها بالا می‌رود
  P.laborPart = clamp(P.laborPart + ((52 + dev2(c) * 18 + (pol0["uhc"] ? 3 : 0) + (pol0["free_edu"] ? 2.5 : 0)) - P.laborPart) * 0.012, 38, 78);
  // شکل‌گیری دستمزد واقعی (POP-FE06): بهره‌وری + بازار کار؛ عقب‌ماندگی = فقر بیشتر
  const wageTarget = c.gdpPc * 0.55 * (1 + (S.capacityUtil - 72) * 0.003) * (P.unemp > 12 ? 0.92 : 1);
  P.realWage += (wageTarget - P.realWage) * 0.06;
  // نابرابری/فقر (POP-FE11)
  P.gini = clamp(P.gini + ((c.wel > 4 ? -0.0008 : 0.001)) + (pol0["wealth_tax"] ? -0.001 : 0) + (P.unemp > 14 ? 0.0008 : 0), 0.22, 0.68);
  P.poverty = clamp(P.poverty + (P.gini - 0.42) * 1.2 + (g * 12 * 100 - 2) * -0.25 - (pol0["subsidy_food"] ? 0.25 : 0) + (P.realWage < c.gdpPc * 0.4 ? 0.15 : -0.05), 1, 80);
  // مهاجرت: فقر/جنگ می‌فرستد، ثروت/ثبات می‌گیرد (POP-FE13) — متناسب با جمعیت کشور
  const pushF = (P.poverty / 100) * 0.4 + (c.stability < 45 ? 0.5 : 0) + c.atWar.length * 1.2;
  const pullF = (c.gdpPc > 30 && c.stability > 60 ? 0.5 : 0) + (pol0["skill_visa"] || pol0["e_visa"] ? 0.3 : 0);
  P.migration = clamp(P.migration + (pullF - pushF) * 0.06, -0.02 * c.pop, 0.012 * c.pop);
  if (c.stability < 30 || c.atWar.length) P.refugeesIn = Math.max(0, P.refugeesIn - 0.01); // مبدأ

  // ۷) کشاورزی و امنیت غذایی (AGR): تولید از زمین/آب/فناوری/آب‌وهوا
  const provs = s.provinces[c.iso3];
  const land = provs ? provs.reduce((a, p) => a + p.farmland * p.pop, 0) / Math.max(1, provs.reduce((a, p) => a + p.pop, 0)) * c.pop : c.pop * (c.res.includes("FOOD") ? 0.32 : 0.16);
  const weather = clamp(1 - (c.env.water - 45) * 0.004 - (c.env.disasterExp - 40) * 0.002, 0.55, 1.2);
  // فصل‌ها (AGR-FE06): نیم‌کرهٔ شمالی/جنوبی
  const north = c.region === "NA" || c.region === "EU" || c.region === "AS" || c.region === "ME";
  const seasonal = 1 + 0.09 * Math.sin((s.monthCount % 12) / 12 * 2 * Math.PI + (north ? -2 : 1));
  // دام‌داری (AGR-FE03) و شیلات (AGR-FE04)
  const livestock = land * 0.16 * (c.tec.lv.agr / 3); // گوشت و لبنیات
  const hasCoast = provs ? provs.some(pv => pv.terrain === "coast") : c.region !== "EU" || c.gdpPc > 20;
  const fisheries = (hasCoast ? 1 : 0.15) * c.pop * 0.012 * c.sectors.agrProd;
  // جنگل‌داری پایدار (AGR-FE05): برداشت در حد رشد
  const forestry = Math.min(c.env.forest / 100, 1) * c.pop * 0.006;
  const foodProd = (land * (1 + (c.tec.lv.agr - 1) * 0.09) * c.sectors.agrProd * weather * seasonal * 1.35) + livestock + fisheries + forestry; // میلیون تن معادل
  const foodNeed = c.pop * 0.5 * (0.9 + P.gini * 0.3);
  c.deposits.stock.food = Math.max(0, (c.deposits.stock.food ?? 0) + (foodProd - foodNeed) / foodNeed * 0.9);
  const foodSec = clamp(((foodProd + (c.trade.length + 1) * foodNeed * 0.14) / foodNeed) * 60, 5, 100); // شاخص امنیت غذایی
  (c as Country & { foodSec?: number }).foodSec = Math.round(foodSec);
  if (foodSec < 28 && nextRand(s) < 0.16) {
    c.stability = clamp(c.stability - 4, 0, 100); c.approval = clamp(c.approval - 5, 0, 100);
    addNewsOnce(s, "econ", `${c.name}: بحران غذایی! قحطی محلی گزارش می‌شود.`, c.iso3);
    s.chains.push({ id: "famine" + s.monthCount, steps: ["بحران غذایی", "ناآرامی شهری"], current: 0, iso: c.iso3 });
  }

  // ۸) منابع (RES): استخراج/فرسایش/اکتشاف
  const capOil = c.deposits.oil > 0 ? 1.5 + (c.tec.lv.nrg - 1) * 0.2 : 0;
  const frac = 1 / Math.max(6, c.deposits.oil * 1.2);
  c.deposits.oilMined += capOil * frac;
  const depl = clamp(1 - c.deposits.oilMined / Math.max(1, c.deposits.oil + c.deposits.oilMined) * 1.6, 0.25, 1);
  (c as Country & { oilOut?: number }).oilOut = c.deposits.oil > 0 ? capOil * depl : 0;
  if (c.deposits.stock.oil !== undefined) c.deposits.stock.oil = clamp((c.deposits.stock.oil ?? 1) + (c.res.includes("OIL") ? 0.1 : -0.12), 0, 24);
  // اکتشاف (RES-FE05)
  if (c.treasury > gdp * 0.04 && nextRand(s) < 0.02 + c.deposits.exploration * 0.0004) {
    c.deposits.exploration = 0;
    const found = 10 + nextRand(s) * 40;
    c.deposits.oil += found * (c.res.includes("OIL") ? 1 : 0.4);
    c.deposits.gold += nextRand(s) < 0.3 ? found * 0.5 : 0;
    if (c.iso3 === s.playerIso) addNewsOnce(s, "econ", `اکتشاف موفق: ذخیرهٔ ${found.toFixed(0)}‌سالهٔ جدید منابع کشف شد!`, c.iso3);
  }

  // ۹) صنعت (IND): کارگیری ظرفیت، گلوگاه، بهره‌وری
  const inputAvail = (k: CommodityKey) => {
    const own = k === "oil" ? (c as Country & { oilOut?: number }).oilOut ?? 0 : k === "ore" ? c.deposits.ore / 60 : k === "food" ? foodSec / 70 : k === "tech" ? c.tec.lv.inf * 8 : k === "gas" ? c.deposits.gas / 55 : 1;
    const imported = 1 + c.trade.length * 0.05 - c.sanctionedBy.length * 0.06 - (c.atWar.length ? 0.15 : 0);
    return clamp(own * imported, 0.15, 1.6);
  };
  let bottleneck = 100;
  for (const ch of CHAINS) {
    const av = ch.input ? inputAvail(ch.input) : 1;
    const target = clamp(58 * av * (0.7 + c.tech / 3.2) * (1 - Math.max(0, 12 - M.inflation) * -0.002), 8, 100);
    const cur = c.sectors.chains[ch.id] ?? 20;
    c.sectors.chains[ch.id] = clamp(cur + (target - cur) * 0.15, 5, 100);
    bottleneck = Math.min(bottleneck, c.sectors.chains[ch.id]);
  }
  (c as Country & { bottleneck?: number }).bottleneck = Math.round(bottleneck); // IND-FE05
  const utilTarget = clamp(66 + M.cycle * 8 + (S.capacityUtil > 92 ? -4 : 0) + (c.atWar.length ? 4 : 0), 45, 97);
  S.capacityUtil += (utilTarget - S.capacityUtil) * 0.2;
  S.indProd = clamp(S.indProd * (1 + 0.0006 * (c.tec.lv.ind - 3) + (c.inf / 100) * 0.002), 0.3, 3);
  S.agrProd = clamp(S.agrProd * (1 + 0.0005 * (c.tec.lv.agr - 3)), 0.3, 3);
  S.servProd = clamp(S.servProd * (1 + 0.0005 * (c.tec.lv.inf - 3) + (pol0["tech_park"] ? 0.0008 : 0)), 0.3, 3);

  // ۱۰) رشد نهایی و اسمی‌سازی (MAC-FE02) — سقف/کف رشد ماهانه؛ کشش تورمی محدود
  const inflDrag = Math.min(0.012, Math.max(0, M.inflation - 10) / 100 / 12 * 0.35);
  let gTot = clamp(g - inflDrag, -0.04, 0.014);
  if (c.gdpPc < 2.5) gTot += 0.0015; // رشد هم‌گرایی اقتصادهای فقیر (BAL)
  c.gdpPc = Math.max(0.1, c.gdpPc * (1 + gTot));
  M.gdpReal = gdpB(c); M.gdpNominal = M.gdpReal * (M.cpi / 100);

  // ۱۱) بودجه ماهانه (MAC-FE05/06): درآمد/هزینه با بازده مالیاتی و تورم
  const eff = clamp(0.45 + c.stability / 260 + (c.pol.corruption < 40 ? 0.05 : -0.05), 0.3, 0.8);
  const rev = (gdpB(c) * (c.tax / 100) * eff) / 12 * (1 + (pol0["flat_tax"] ? -0.05 : 0) + (pol0["wealth_tax"] ? 0.04 : 0));
  let expo = 0;
  for (const k of COMMODITIES) {
    const price = s.market[k] / 100;
    const outK = k === "oil" ? (c as Country & { oilOut?: number }).oilOut ?? 0 : (c.res.includes(k.toUpperCase()) ? 2 : 0.15);
    expo += outK * price * (k === "gold" ? 8 : k === "tech" ? 12 : k === "oil" ? 22 : k === "gas" ? 15 : k === "ore" ? 4 : 3);
  }
  expo *= Math.max(0.25, 1 - 0.14 * c.sanctionedBy.length);
  // ترانزیت محصور در خشکی (LOG-FE09): پیمان دفاعی با یک کشور ساحلی = حق عبور
  if (LANDLOCKED.has(c.iso3)) {
    const hasAccess = c.allies.some(a2 => !LANDLOCKED.has(a2) && s.countries[a2]);
    expo *= hasAccess ? 0.96 : 0.82;
  }
  expo *= 1 + c.trade.length * 0.06;
  if (c.atWar.some(w3 => { const ww = s.wars.find(x => (x.a === c.iso3 && x.b === w3) || (x.b === c.iso3 && x.a === w3)); return ww?.blockade; })) expo *= 0.72;
  const mil = Math.min(c.army * 0.045 * (1 + c.forces.procurement / 100), gdpB(c) * 0.1 / 12); // سقف دفاعی ۱۰٪ تولید در سال (BAL)
  const adm = gdpB(c) * 0.0005 * (1 + c.pol.corruption / 130);
  const wel = (gdpB(c) * c.wel) / 100 / 12;
  const edu = (gdpB(c) * P.eduSpend) / 100 / 12;
  const resB = (gdpB(c) * c.tec.funding) / 100 / 12;
  const pensions = (gdpB(c) * P.old * 0.22 * (pol0["pension_up"] ? 1.5 : 1)) / 12; // هزینهٔ سالمندی (POP-FE18)
  const infra = (gdpB(c) * c.inf) / 100 / 12;
  let policies = 0;
  for (const pid in c.pol.policies) { const d = POLICY_COST[pid]; if (d) policies += gdpB(c) * d / 100; }
  const interest = (c.debt * (0.035 + (c.debt > gdpB(c) * 1.4 ? 0.03 : 0))) / 12;
  const bal = rev + expo - mil - adm - wel - edu - resB - pensions - infra - policies - interest;
  c.treasury += bal;
  if (c.treasury < 0) {
    // تامین کسری: اول ذخایر/استقراض، بعد چاپ پول (MAC-FE07)
    const deficit = -c.treasury;
    if (M.fxReserves > deficit) { M.fxReserves -= deficit * 0.5; c.debt += deficit * 0.5; c.treasury = 0; }
    else { c.debt += deficit * 0.5; M.moneyPrint = clamp(M.moneyPrint + 0.3, 0, 6); c.treasury = 0; }
  } else {
    M.moneyPrint *= 0.85;
    if (c.treasury > gdpB(c) * 0.1 && c.debt > 0) { const pay = Math.min(c.debt, c.treasury * 0.08); c.debt -= pay; c.treasury -= pay; }
  }
  // پایداری بدهی و نکول (MAC-FE08)
  const debtRatio = c.debt / Math.max(gdpB(c), 1);
  if (debtRatio > 1.6) {
    c.approval = clamp(c.approval - 2, 0, 100);
    if (debtRatio > 2.3) {
      c.debt *= 0.55; c.tax = clamp(c.tax + 3, 0, 46); c.wel = Math.max(1, c.wel - 1.5);
      c.stability = clamp(c.stability - 10, 0, 100);
      addNewsOnce(s, "econ", `${c.name}: نکول sovereign! بازسازی بدهی و ریاضت اضطراری.`, c.iso3);
      s.chains.push({ id: "def" + s.monthCount, steps: ["نکول دولتی", "ریاضت", "ناآرامی"], current: 0, iso: c.iso3 });
    }
  }
}

const dev2 = (c: Country) => clamp(c.gdpPc / 60, 0.05, 1);
function addNewsOnce(s: GameState, cat: import("./types").NewsItem["cat"], text: string, iso?: string) {
  // خبر فقط برای بازیکن یا کشورهای مهم، نرخ محدود برای جلوگیری از سیل اخبار
  if (iso === s.playerIso || nextRand(s) < 0.05) s.news.unshift({ id: s.nextId++, day: s.day, cat, text, iso });
  if (s.news.length > 150) s.news.pop();
}
export { addNewsOnce };
