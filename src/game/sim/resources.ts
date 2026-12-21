// ─── RES: منابع و انرژی — ۱۳ ویژگی WBS M2 (TK002..TK006) ────────────────
import type { Country, GameState, CommodityKey } from "../types";
import type { SimState, ResKey, ResCatalogEntry, FeedSection } from "./types";
import { clamp, gdpB, addNewsOnce } from "../economy";
import { faNum } from "../jalali";
import { nextRand } from "../rng";

const dev = (c: Country) => clamp(c.gdpPc / 60, 0.04, 1);

// ═══ TK050 (RES-FE10): پارامترهای برون‌خطیِ جایگزینی/بازیافت/بهره‌وری — قابل کالیبراسیون ═══
export const SUBST_PARAMS = {
  scarcityThreshold: 1.35, // نسبت قیمت به مرجع که «کمیابی» تلقی می‌شود
  priceGapMin: 0.08,        // حداقل صرفهٔ قیمتی جایگزین برای شروع جابه‌جایی
  substSpeed: 0.08,         // سرعت حرکت سهم جایگزینی در ماه (تدریجی)
  maxSubstShare: 0.55,      // سقف سهم جایگزینی ورودی
  substCostPenalty: 0.004,  // جریمهٔ هزینهٔ تبدیل (کسری از رشد ماهانه به‌ازای هر سهم جایگزینی)
  recycleSpeed: 0.06,       // سرعت رشد بازیافت در کمیابی
  recycleBase: 0.35,        // سهم پایهٔ بازیافت از پتانسیل کاتالوگ در شرایط عادی
  recycleScarcityBoost: 0.45, // افزایش سهم در کمیابی
  recycleMax: 85,           // سقف نرخ بازیافت ٪
  effSpeed: 0.006,          // سرعت بهبود بهره‌وری مصرف در کمیابی پیوسته
  effGainMax: 0.18,         // حداکثر بهبود بهره‌وری انباشته
} as const;

// ═══ TK001 data-model: کاتالوگ منابع (RES-FE01) ═══
export const RES_CATALOG: ResCatalogEntry[] = [
  { key: "oil", unitFa: "میلیون بشکه", category: "energy", priceRef: 80, recyclable: 0, strategicWeight: 0.9 },
  { key: "gas", unitFa: "میلیارد m³", category: "energy", priceRef: 4.5, substitutableBy: "oil", recyclable: 0, strategicWeight: 0.7 },
  { key: "coal", unitFa: "میلیون تن", category: "energy", priceRef: 120, substitutableBy: "gas", recyclable: 0, strategicWeight: 0.3 },
  { key: "ore", unitFa: "میلیون تن سنگ", category: "metal", priceRef: 110, recyclable: 75, strategicWeight: 0.4 },
  { key: "copper", unitFa: "هزار تن", category: "metal", priceRef: 8500, substitutableBy: "rare_earth", recyclable: 90, strategicWeight: 0.6 },
  { key: "lithium", unitFa: "هزار تن LCE", category: "strategic", priceRef: 14000, recyclable: 55, strategicWeight: 0.85 },
  { key: "rare_earth", unitFa: "هزار تن اکسید", category: "strategic", priceRef: 9000, recyclable: 35, strategicWeight: 0.95 },
  { key: "uranium", unitFa: "هزار تن U₃O₈", category: "strategic", priceRef: 70000, recyclable: 95, strategicWeight: 0.8 },
  { key: "gold", unitFa: "تن", category: "strategic", priceRef: 68000, recyclable: 99, strategicWeight: 0.5 },
];
export const RES_KEYS: ResKey[] = RES_CATALOG.map(r => r.key);
const mkRes = (s: GameState, key: ResKey, has: boolean, scale: number): { deposit: SimState["deposits"][string]; op: SimState["ops"][string] } => {
  const r = nextRand(s);
  const proved = has ? scale * (0.5 + r) : (key === "ore" ? scale * 0.3 * r : r < 0.08 ? scale * 0.2 : 0);
  return {
    deposit: { proved, probable: proved * (0.6 + r * 0.8), p90: proved * 0.55, grade: clamp(0.4 + r * 0.5, 0.1, 0.95), depth: clamp(r * 0.8, 0.05, 0.9) },
    op: { capacity: proved > 0 ? (0.4 + r * 0.5) * Math.max(0.4, proved / 40) : 0, output: 0, unitCost: RES_CATALOG.find(x => x.key === key)!.priceRef * (0.35 + (1 - clamp(0.4 + r * 0.5, 0.1, 0.95)) * 0.4 + r * 0.25), declineRate: key === "oil" || key === "gas" ? 4 + r * 4 : 1.5 + r * 2, utilization: 70 + r * 20, rigCount: Math.round(proved * 0.8 + r * 3) },
  };
};

// ═══ TK002 — مکانیک هسته ═══
export function resMonthly(s: GameState, c: Country): void {
  const sim = c.sim; if (!sim) return;
  const d = dev(c);

  // RES-FE02/03: موجودی و عملیات استخراج — منحنی افت + فرسایش ذخیره
  for (const k of RES_KEYS) {
    const dep = sim.deposits[k], op = sim.ops[k];
    if (!dep || !op) continue;
    if (dep.proved <= 0.01) { op.output = 0; op.utilization = 0; continue; }
    // تولید هدف: ظرفیت × کارکرد؛ چاه‌های قدیمی افت می‌کنند
    const techBoost = 1 + (c.tec.lv.nrg - 3) * 0.06;
    const maxOut = op.capacity * Math.max(0.2, dep.proved / Math.max(1, dep.proved + 12)) * techBoost;
    // کاربرد هدف: اگر هزینهٔ واحد به قیمت جهانی نزدیک/بالاتر بود تولید کم می‌شود (RES-FE11)
    const cat = RES_CATALOG.find(x => x.key === k)!;
    const worldPx = (s.market as unknown as Record<string, number>)[k] ?? cat.priceRef;
    const costRatio = op.unitCost / Math.max(1, worldPx);
    const wantUtil = clamp(96 - Math.max(0, costRatio - 0.65) * 70, 30, 96);
    op.utilization += (wantUtil - op.utilization) * 0.15;
    op.output = maxOut * op.utilization / 100;
    // افت سالانهٔ میدان (ماهانه)
    op.capacity *= 1 - op.declineRate / 100 / 12;
    // کاهش ذخیرهٔ اثبات‌شده با استخراج
    const extracted = op.output;
    dep.proved = Math.max(0, dep.proved - extracted / Math.max(0.3, op.capacity * 12));
    dep.probable = Math.max(dep.proved * 0.4, dep.probable - extracted / Math.max(0.3, op.capacity * 12) * 0.3);
    // اقتصاد استخراج (RES-FE11): هزینهٔ واحد با فرسایش و عمق بالا می‌رود
    op.unitCost = clamp(op.unitCost * (1 + (1 - dep.grade) * 0.0006 + dep.depth * 0.0004), 1, 1e6);
  }
  // آینهٔ خروجی نفت برای اقتصاد قدیمی
  (c as Country & { oilOut?: number }).oilOut = sim.ops.oil ? sim.ops.oil.output * 8 : 0;

  // RES-FE04/TK050: بازیافت و فرسایش‌پذیری — نرخ کل فلزات (قدیمی، برای فید)
  sim.recycling = clamp(sim.recycling + ((sim.ops.ore ? 32 : 0) + d * 28 + c.tec.lv.ind * 1.5 - sim.recycling) * 0.01, 0, 72);

  // ═══ TK050 (RES-FE10): جایگزینی، بازیافت و بهره‌وری در پاسخ به کمیابی ═══
  // برای هر منبعِ کاتالوگ: کمیابی = نسبت قیمت جهانی به مرجع. سه پاسخ:
  // (۱) جایگزینی ورودی به منبع ارزان‌تر (substitutableBy) — تدریجی، با جریمهٔ هزینه
  // (۲) عرضهٔ ثانویهٔ بازیافتی — با کمیابی شتاب می‌گیرد (سقف = پتانسیل کاتالوگ)
  // (۳) بهره‌وری مصرف — در کمیابی پیوسته بهبود می‌یابد (سقف effGainMax)
  for (const k of RES_KEYS) {
    const cat = RES_CATALOG.find(x => x.key === k)!;
    const worldPx = (s.market as unknown as Record<string, number>)[k] ?? cat.priceRef;
    const scarcity = worldPx / cat.priceRef;
    // (۱) جایگزینی ورودی — صرفهٔ قیمت «نسبی به مرجع هر کالا» سنجیده می‌شود
    // (واحدهای قیمتی کالاهای مختلف ناهم‌جنس‌اند: بشکه/MMBtu/تن → مقایسهٔ مطلق بی‌معناست)
    if (cat.substitutableBy) {
      const altKey = cat.substitutableBy as ResKey;
      const altCat = RES_CATALOG.find(x => x.key === altKey);
      const altPx = altCat ? ((s.market as unknown as Record<string, number>)[altKey] ?? altCat.priceRef) : Infinity;
      const altScarcity = altPx / (altCat?.priceRef ?? altPx);
      const relGap = (scarcity - altScarcity) / Math.max(0.01, scarcity); // گران‌تر بودن نسبی کالای کمیاب
      const target = scarcity > SUBST_PARAMS.scarcityThreshold && relGap > SUBST_PARAMS.priceGapMin
        ? clamp(relGap * 1.2, 0, SUBST_PARAMS.maxSubstShare) : 0;
      const cur = sim.substShare?.[k] ?? 0;
      if (!sim.substShare) sim.substShare = {};
      sim.substShare[k] = clamp(cur + (target - cur) * SUBST_PARAMS.substSpeed, 0, SUBST_PARAMS.maxSubstShare);
      // جریمهٔ هزینهٔ تبدیل: جایگزینی رایگان نیست — اثر کوچک منفی بر رشد از طریق آلودگی/اتلاف
      c.env.pollution = clamp(c.env.pollution + (sim.substShare[k] ?? 0) * SUBST_PARAMS.substCostPenalty, 0, 100);
    }
    // (۲) عرضهٔ ثانویهٔ بازیافتی (سهمی از مصرف)
    const recycleTarget = clamp(
      cat.recyclable * (SUBST_PARAMS.recycleBase + (scarcity > 1.2 ? SUBST_PARAMS.recycleScarcityBoost : 0)) / 100 * (0.55 + d * 0.45),
      0, SUBST_PARAMS.recycleMax / 100,
    );
    if (!sim.secondarySupply) sim.secondarySupply = {};
    const curSS = sim.secondarySupply[k] ?? 0;
    sim.secondarySupply[k] = clamp(curSS + (recycleTarget - curSS) * SUBST_PARAMS.recycleSpeed, 0, 1);
    // (۳) بهره‌وری مصرف در کمیابی پیوسته
    if (!sim.demandEfficiency) sim.demandEfficiency = {};
    const curEff = sim.demandEfficiency[k] ?? 0;
    if (scarcity > SUBST_PARAMS.scarcityThreshold) {
      sim.demandEfficiency[k] = Math.min(curEff + SUBST_PARAMS.effSpeed, SUBST_PARAMS.effGainMax);
    } else {
      sim.demandEfficiency[k] = Math.max(0, curEff - SUBST_PARAMS.effSpeed * 0.4); // بازگشت آرام
    }
  }
  // اتصال جایگزینی به ترکیب انرژی: سهم جایگزینی گاز → سهم نفت در سهم فسیلی (مکمل مسیر بالا)
  const gasSubst = sim.substShare?.gas ?? 0;
  if (gasSubst > 0.01) {
    const e2 = sim.energy;
    const shift = gasSubst * 0.06; // تدریجی؛ حداکثر ~۳٫۳٪ ماهانه در سقف جایگزینی
    e2.oil = clamp(e2.oil + shift * (1 - e2.renewables), 0.01, 0.95);
    e2.gas = clamp(e2.gas - shift * (1 - e2.renewables), 0, 0.95);
    const mixSum2 = e2.oil + e2.gas + e2.coal + e2.hydro + e2.nuclear + e2.renewables;
    e2.oil /= mixSum2; e2.gas /= mixSum2; e2.coal /= mixSum2; e2.hydro /= mixSum2; e2.nuclear /= mixSum2; e2.renewables /= mixSum2;
  }

  // RES-FE05: اکتشاف — احتمال کشف با بودجهٔ انباشته
  if (c.treasury > gdpB(c) * 0.03) {
    c.deposits.exploration = (c.deposits.exploration ?? 0) + 0.6 + d;
    if (nextRand(s) < 0.008 + (c.deposits.exploration ?? 0) * 0.0006) {
      const found = 6 + nextRand(s) * 34;
      const pick = RES_KEYS[Math.floor(nextRand(s) * RES_KEYS.length)];
      if (sim.deposits[pick]) sim.deposits[pick].proved += found * (sim.deposits[pick].proved > 1 ? 1 : 0.35);
      sim.deposits[pick].probable += found * 0.7;
      c.deposits.exploration = 0;
      if (c.iso3 === s.playerIso) addNewsOnce(s, "econ", `اکتشاف موفق: ${found.toFixed(0)} واحد ${RES_CATALOG.find(x => x.key === pick)!.unitFa} به ذخایر اضافه شد.`, c.iso3);
    }
  }

  // RES-FE06: ذخایر راهبردی — هدف‌گیری ماهانه
  for (const k of ["oil", "gas", "food"] as const) {
    const st = sim.stockpiles[k]; if (!st) continue;
    const domestic = k === "food" ? ((c as Country & { foodSec?: number }).foodSec ?? 60) / 100 : (sim.ops[k]?.output ?? 0) > 0.05 ? 1 : 0.2;
    st.current += (domestic > 0.5 ? 0.25 : -0.2) * (st.target - st.current > 0 ? 1.2 : 0.8);
    st.current = clamp(st.current, 0, st.target * 1.6);
    st.releaseRate = c.atWar.length > 0 || (c as Country & { foodSec?: number }).foodSec !== undefined && ((c as Country & { foodSec?: number }).foodSec ?? 100) < 30 ? 0.25 : 0.06;
  }

  // RES-FE07: آب — تنش با برداشت و جمعیت؛ شیرین‌سازی با ثروت
  const wd = sim.water;
  wd.withdrawal = wd.renewable * (0.2 + (1 - d) * 0.45) + c.pop * 0.004;
  wd.stress = clamp(wd.withdrawal / Math.max(1, wd.renewable) * 55 - d * 12 + (c.env.water - 50) * 0.35, 2, 98);
  wd.desalination = clamp(wd.desalination + ((wd.stress > 70 && d > 0.4 ? 2.4 : 0.2) - 0.1), 0, 42);
  for (const b of wd.basins) b.stress = clamp(b.stress + (wd.stress - b.stress) * 0.05 + (nextRand(s) - 0.5), 2, 99);
  if (wd.stress > 82 && nextRand(s) < 0.05) { c.env.water = clamp(c.env.water + 6, 0, 100); addNewsOnce(s, "env", `${c.name}: بحران آب — حوضه‌های آبی در حال تخلیه‌اند.`, c.iso3); }

  // RES-FE08: حامل‌های انرژی و برق — ترکیب با تبدیل تدریجی به تجدیدپذیر
  const e = sim.energy;
  const hasOil = (sim.deposits.oil?.proved ?? 0) > 5, hasGas = (sim.deposits.gas?.proved ?? 0) > 5, hasCoal = (sim.deposits.coal?.proved ?? 0) > 3;
  const renewT = clamp(0.08 + d * 0.4 + c.tec.lv.nrg * 0.025 + (c.pol.policies["green_deal"] ? 0.08 : 0), 0.04, 0.75);
  e.renewables += (renewT - e.renewables) * 0.012;
  const fossilT = (hasOil ? 0.3 : 0.1) + (hasGas ? 0.32 : 0.12) + (hasCoal ? 0.25 : 0.05);
  const fossilSum = Math.max(0.2, fossilT);
  e.oil += ((hasOil ? 0.32 : 0.08) / fossilSum * (1 - e.renewables - e.hydro - e.nuclear) - e.oil) * 0.01;
  e.gas += ((hasGas ? 0.34 : 0.12) / fossilSum * (1 - e.renewables - e.hydro - e.nuclear) - e.gas) * 0.01;
  e.coal += ((hasCoal ? 0.28 : 0.05) / fossilSum * (1 - e.renewables - e.hydro - e.nuclear) - e.coal) * 0.01;
  e.hydro = clamp(e.hydro + ((0.09 + (c.region === "SA" || c.region === "AF" ? 0.05 : 0)) - e.hydro) * 0.006, 0.01, 0.3);
  e.nuclear = clamp(e.nuclear + ((c.nuclearArmed || d > 0.7 ? 0.05 : 0.005) - e.nuclear) * 0.004, 0, 0.28);
  const mixSum = e.oil + e.gas + e.coal + e.hydro + e.nuclear + e.renewables;
  e.oil /= mixSum; e.gas /= mixSum; e.coal /= mixSum; e.hydro /= mixSum; e.nuclear /= mixSum; e.renewables /= mixSum;
  e.electricityGen = clamp(e.electricityGen * (1 + 0.0018 + d * 0.001) , 0.5, 1e4);
  e.electrification = clamp(e.electrification + (99 * d + 40 * (1 - d) - e.electrification) * 0.01, 20, 99.8);
  e.gridLoss = clamp(e.gridLoss + ((14 - d * 8 - c.inf * 0.3) - e.gridLoss) * 0.02, 2, 25);
  e.capacityMargin = clamp(e.capacityMargin + ((16 - d * 6 + (c.inf > 6 ? 5 : 0) - (c.atWar.length ? 6 : 0)) - e.capacityMargin) * 0.03, 1, 40);

  // RES-FE09: طلا و رابطهٔ پولی — سهم طلای ذخایر
  const g = sim.gold;
  g.production = clamp(g.production * 0.999 + (sim.ops.gold?.output ?? 0) * 1.6, 0, 500);
  g.tonnes = Math.max(0, g.tonnes + g.production / 12 - (c.macro.inflation > 40 ? g.tonnes * 0.002 : 0));
  g.shareOfReserves = clamp(g.tonnes * 68000 / Math.max(1e8, c.macro.fxReserves * 1e9) * 100, 0, 95);

  // RES-FE13: قلاب‌های محیطی — شدت استخراج آلودگی می‌سازد
  const extractIntensity = RES_KEYS.reduce((a, k) => a + (sim.ops[k]?.output ?? 0) * (RES_CATALOG.find(x => x.key === k)!.strategicWeight), 0);
  c.env.pollution = clamp(c.env.pollution + extractIntensity * 0.004 - 0.05, 0, 100);

  // به‌روزرسانی ذخایر رابطهٔ قدیمی (deposits.oil سال)
  c.deposits.oil = sim.deposits.oil?.proved ?? 0;
  c.deposits.gas = sim.deposits.gas?.proved ?? 0;
  c.deposits.ore = sim.deposits.ore?.proved ?? 0;
  c.deposits.gold = sim.deposits.gold?.proved ?? 0;
}

// ═══ TK003 — مسیرهای خطا ═══
export function resEdgeGuards(c: Country): void {
  const sim = c.sim; if (!sim) return;
  for (const k of RES_KEYS) {
    const dep = sim.deposits[k], op = sim.ops[k];
    if (!dep) continue;
    dep.proved = clamp(isFinite(dep.proved) ? dep.proved : 0, 0, 5000);
    dep.probable = clamp(dep.probable, 0, dep.proved * 3);
    dep.p90 = clamp(dep.p90, 0, dep.proved);
    dep.grade = clamp(dep.grade, 0.05, 0.98);
    dep.depth = clamp(dep.depth, 0.02, 0.95);
    if (!op) continue;
    op.capacity = clamp(isFinite(op.capacity) ? op.capacity : 0, 0, 200);
    op.output = clamp(op.output, 0, op.capacity * 1.05);
    op.unitCost = clamp(isFinite(op.unitCost) ? op.unitCost : 40, 0.5, 5e5);
    op.utilization = clamp(op.utilization, 0, 99);
    if (dep.proved <= 0.01) { op.output = 0; op.utilization = 0; } // میدان تمام‌شده
  }
  const e = sim.energy;
  const mix = ["oil", "gas", "coal", "hydro", "nuclear", "renewables"] as const;
  const ms = mix.reduce((a, k) => a + (isFinite(e[k]) ? e[k] : 0), 0);
  if (ms <= 0.3 || !isFinite(ms)) { e.oil = 0.33; e.gas = 0.25; e.coal = 0.2; e.hydro = 0.1; e.nuclear = 0.04; e.renewables = 0.08; }
  else for (const k of mix) e[k] = clamp(isFinite(e[k]) ? e[k] : 0, 0, 1) / ms;
  e.electricityGen = clamp(e.electricityGen || 10, 0.2, 2e4);
  e.capacityMargin = clamp(e.capacityMargin, 0, 45);
  sim.water.stress = clamp(sim.water.stress, 0, 99);
  sim.water.renewable = Math.max(0.5, sim.water.renewable || 10);
  sim.water.withdrawal = Math.max(0, sim.water.withdrawal || 0);
  sim.gold.tonnes = clamp(sim.gold.tonnes, 0, 40000);
  sim.recycling = clamp(sim.recycling, 0, 80);
  // TK050: گاردهای فیلدهای جایگزینی/بازیافت/بهره‌وری
  if (sim.substShare) for (const k of Object.keys(sim.substShare)) sim.substShare[k as ResKey] = clamp(sim.substShare[k as ResKey] ?? 0, 0, 1);
  if (sim.secondarySupply) for (const k of Object.keys(sim.secondarySupply)) sim.secondarySupply[k as ResKey] = clamp(sim.secondarySupply[k as ResKey] ?? 0, 0, 1);
  if (sim.demandEfficiency) for (const k of Object.keys(sim.demandEfficiency)) sim.demandEfficiency[k as ResKey] = clamp(sim.demandEfficiency[k as ResKey] ?? 0, 0, 0.5);
  if (sim.committedExports && !isFinite(sim.committedExports.month)) sim.committedExports = { month: 0, qty: {} };
  if (sim.contractImports && !isFinite(sim.contractImports.month)) sim.contractImports = { month: 0, qty: {} };
  for (const k of ["oil", "gas", "food"] as const) { const st = sim.stockpiles[k]; if (st) { st.current = clamp(st.current, 0, st.target * 2); st.target = clamp(st.target, 0.5, 36); } }
}

// ═══ TK004 — AI ═══
export function resAiDecide(s: GameState, c: Country): void {
  const sim = c.sim; if (!sim) return;
  // ذخیرهٔ راهبردی را در تنش بالا افزایش بده
  if (c.atWar.length || c.sanctionedBy.length > 2) {
    for (const k of ["oil", "gas", "food"] as const) { const st = sim.stockpiles[k]; if (st && st.target < 6) st.target += 0.15; }
  }
  // تنش آب → زیرساخت
  if (sim.water.stress > 75 && c.treasury > gdpB(c) * 0.02 && nextRand(s) < 0.08) c.inf = clamp(c.inf + 0.3, 0, 14);
  // انرژی تجدیدپذیر برای ثروتمندها
  if (dev(c) > 0.6 && sim.energy.renewables < 0.3 && c.tec.funding < 4) c.tec.funding = clamp(c.tec.funding + 0.08, 0.5, 9);
  // اکتشاف اگر ذخایر رو به اتمام
  if ((sim.deposits.oil?.proved ?? 0) < 8 && (sim.deposits.oil?.proved ?? 0) > 0.5) c.deposits.exploration = (c.deposits.exploration ?? 0) + 0.4;
}

// ═══ TK005 — فید UI ═══
export function resFeed(c: Country): FeedSection[] {
  const sim = c.sim; if (!sim) return [];
  const rows: { k: string; v: string; tone?: "good" | "bad" | "warn" | "neutral" }[] = [];
  for (const k of ["oil", "gas", "ore", "gold", "lithium", "rare_earth"] as ResKey[]) {
    const dep = sim.deposits[k], op = sim.ops[k];
    if (!dep || dep.proved < 0.5) continue;
    const ent = RES_CATALOG.find(x => x.key === k)!;
    rows.push({ k: ent.unitFa + " — " + (k === "oil" ? "نفت" : k === "gas" ? "گاز" : k === "ore" ? "کانه" : k === "gold" ? "طلا" : k === "lithium" ? "لیتیوم" : "خاک کمیاب"), v: `ذخیره ${dep.proved.toFixed(0)} / تولید ${((op?.output ?? 0) * 12).toFixed(1)} در سال`, tone: dep.proved < 6 ? "warn" : "neutral" });
  }
  const e = sim.energy;
  // TK050: سطرهای جایگزینی/بازیافت/بهره‌وری (فقط منابع دارای دینامیک معنادار)
  const substRows: { k: string; v: string; tone?: "good" | "bad" | "warn" | "neutral" }[] = [];
  for (const k of ["gas", "coal", "copper"] as ResKey[]) {
    const cat = RES_CATALOG.find(x => x.key === k)!;
    const subst = (sim.substShare?.[k] ?? 0) * 100;
    const ss = (sim.secondarySupply?.[k] ?? 0) * 100;
    const eff = (sim.demandEfficiency?.[k] ?? 0) * 100;
    if (subst > 0.5 || ss > 1) substRows.push({
      k: (cat.substitutableBy ? `جایگزینی ${k === "gas" ? "گاز" : k === "coal" ? "زغال" : "مس"}` : `بازیافت ${k === "copper" ? "مس" : k}`),
      v: `${subst > 0.5 ? `جایگزینی ${faNum(subst, 0)}٪` : "—"} · ثانویه ${faNum(ss, 0)}٪ · بهره‌وری +${faNum(eff, 1)}٪`,
      tone: ss > 30 ? "good" : "neutral",
    });
  }
  return [
    { title: "ذخایر و استخراج", rows: rows.length ? rows : [{ k: "—", v: "بدون ذخایر قابل‌استخراج", tone: "neutral" }] },
    {
      title: "انرژی",
      rows: [
        { k: "ترکیب: نفت/گاز/زغال", v: `${(e.oil * 100).toFixed(0)}٪ / ${(e.gas * 100).toFixed(0)}٪ / ${(e.coal * 100).toFixed(0)}٪`, tone: "neutral" },
        { k: "تجدیدپذیر + آب + هسته‌ای", v: `${((e.renewables + e.hydro + e.nuclear) * 100).toFixed(0)}٪`, tone: e.renewables + e.hydro + e.nuclear > 0.4 ? "good" : "warn" },
        { k: "تولید برق", v: e.electricityGen.toFixed(0) + " TWh", tone: "neutral" },
        { k: "حاشیهٔ ظرفیت برق", v: e.capacityMargin.toFixed(0) + "٪", tone: e.capacityMargin < 8 ? "bad" : "good" },
        { k: "تلفات شبکه", v: e.gridLoss.toFixed(1) + "٪", tone: e.gridLoss > 12 ? "bad" : "good" },
        { k: "بازیافت مواد", v: sim.recycling.toFixed(0) + "٪", tone: sim.recycling > 45 ? "good" : "warn" },
      ],
    },
    ...(substRows.length ? [{ title: "جایگزینی و بازیافت (پاسخ به کمیابی)", rows: substRows }] : []),
    {
      title: "آب و طلا",
      rows: [
        { k: "تنش آبی", v: sim.water.stress.toFixed(0) + "/۱۰۰", tone: sim.water.stress > 70 ? "bad" : "neutral" },
        { k: "شیرین‌سازی", v: sim.water.desalination.toFixed(1) + "٪", tone: "neutral" },
        { k: "طلای بانک مرکزی", v: sim.gold.tonnes.toFixed(0) + " تن (" + sim.gold.shareOfReserves.toFixed(0) + "٪ ذخایر)", tone: "neutral" },
        { k: "ذخیرهٔ راهبردی نفت", v: sim.stockpiles.oil ? sim.stockpiles.oil.current.toFixed(1) + " ماه" : "—", tone: sim.stockpiles.oil && sim.stockpiles.oil.current < 1 ? "bad" : "good" },
      ],
    },
  ];
}
