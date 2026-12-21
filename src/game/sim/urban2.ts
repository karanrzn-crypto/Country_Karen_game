// ─── URB2: زیرساخت، شهرسازی و حکمرانی منطقه‌ای — ۱۰ ویژگی WBS (خانوادهٔ URB) ──
// ماژول خودبسندهٔ لایهٔ عمیق: بدون وابستگی اجرایی به ماژول‌های هم‌گروه.
// قطعیت (ARC-005): تصادف فقط از nextRand(s) در توابع ماهانه/AI و از rng در مقداردهی.
import type { Country, GameState, Province } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";

// ═══ URB-FE01: کاتالوگ دسته‌های زیرساختی — هزینه/ظرفیت/سهم نگهداشت ═══
export type UrbCat = "road" | "rail" | "port" | "airport" | "power" | "water" | "housing" | "school" | "hospital" | "digital";
export type GovernorDirective = "develop" | "extract" | "suppress" | "conserve";
const DIRECTIVES: GovernorDirective[] = ["develop", "extract", "suppress", "conserve"];

export const DIRECTIVE_FA: Record<GovernorDirective, string> = {
  develop: "توسعه", extract: "بهره‌کشی", suppress: "سرکوب", conserve: "حفاظت",
};
export interface UrbCatDef {
  id: UrbCat; nameFa: string; unitFa: string;
  baseMonths: number;   // مدت ساخت پایه (ماه)
  costPctGdp: number;   // هزینهٔ پایه ٪ از تولید ناخالص داخلی
  capacityPerUnit: number; // واحد ظرفیت افزوده
  maintShare: number;   // ضریب بار نگهداشت
  infraBoost: number;   // ارتقای زیرساخت استان در پایان کار
  service: boolean;     // خدمت‌محور است؟ (برای پوشش خدمات)
}
export const URB_CATALOG: UrbCatDef[] = [
  { id: "road", nameFa: "بزرگراه اصلی", unitFa: "کریدور", baseMonths: 18, costPctGdp: 0.9, capacityPerUnit: 8, maintShare: 1.4, infraBoost: 2.5, service: false },
  { id: "rail", nameFa: "ریل بین‌شهری", unitFa: "خط", baseMonths: 30, costPctGdp: 1.6, capacityPerUnit: 6, maintShare: 1.1, infraBoost: 3, service: true },
  { id: "port", nameFa: "بندر دریایی", unitFa: "اسکله", baseMonths: 24, costPctGdp: 1.2, capacityPerUnit: 7, maintShare: 1.2, infraBoost: 2.5, service: false },
  { id: "airport", nameFa: "فرودگاه", unitFa: "باند", baseMonths: 22, costPctGdp: 1.0, capacityPerUnit: 5, maintShare: 0.9, infraBoost: 2, service: false },
  { id: "power", nameFa: "نیروگاه و شبکهٔ برق", unitFa: "بلوک", baseMonths: 20, costPctGdp: 1.4, capacityPerUnit: 9, maintShare: 1.3, infraBoost: 2.5, service: true },
  { id: "water", nameFa: "سامانهٔ آبرسانی", unitFa: "شبکه", baseMonths: 14, costPctGdp: 0.7, capacityPerUnit: 8, maintShare: 1.0, infraBoost: 2, service: true },
  { id: "housing", nameFa: "انبوه‌سازی مسکن", unitFa: "مجتمع", baseMonths: 16, costPctGdp: 0.8, capacityPerUnit: 10, maintShare: 0.6, infraBoost: 1.5, service: false },
  { id: "school", nameFa: "مجتمع آموزشی", unitFa: "مدرسه", baseMonths: 10, costPctGdp: 0.4, capacityPerUnit: 6, maintShare: 0.7, infraBoost: 1.5, service: true },
  { id: "hospital", nameFa: "بیمارستان منطقه‌ای", unitFa: "مرکز", baseMonths: 20, costPctGdp: 0.9, capacityPerUnit: 6, maintShare: 0.8, infraBoost: 2, service: true },
  { id: "digital", nameFa: "شبکهٔ دیجیتال/پهن‌باند", unitFa: "گره", baseMonths: 12, costPctGdp: 0.5, capacityPerUnit: 7, maintShare: 0.5, infraBoost: 1.5, service: true },
];
export const URB_CATS: UrbCat[] = URB_CATALOG.map(d => d.id);
const catDef = (cat: UrbCat): UrbCatDef => URB_CATALOG.find(d => d.id === cat)!;

// معادل‌های فارسی دسته‌ها برای همگام‌سازی idempotent با صف قدیمی UrbanPlan
const LEGACY_CAT_FA: Record<UrbCat, string[]> = {
  road: ["بزرگراه", "جاده"], rail: ["ریل", "قطار"], port: ["بندر"], airport: ["فرودگاه"],
  power: ["نیروگاه", "برق"], water: ["سد و آب", "آب"], housing: ["مسکن"],
  school: ["مدرسه"], hospital: ["بیمارستان"], digital: ["دیجیتال", "پهن‌باند"],
};

// ═══ ساختارهای وضعیت ═══
export interface UrbProject2 {
  id: number; cat: UrbCat; prov: string;
  phase: "queued" | "funded" | "construction" | "operational"; // چرخهٔ حیات (URB-FE02)
  monthsTotal: number; monthsLeft: number;
  costB: number; spentB: number;  // هزینهٔ کل و پرداخت‌شده (میلیارد $)
  overrun: number;                // اضافه‌هزینهٔ انباشته ٪
  capacity: number;               // ظرفیت افزوده
  monthsOperational: number;
}
export interface SiteRejection { cat: string; prov: string; reason: string; altProv?: string; }

export interface UrbState2 {
  pipeline: UrbProject2[];                 // کل چرخهٔ حیات پروژه‌ها
  condition: Record<UrbCat, number>;       // URB-FE03: شاخص وضعیت هر دسته ۵..۱۰۰
  assetBase: Record<UrbCat, number>;       // پایهٔ دارایی هر دسته
  lastSelection: { cat: string; prov: string; score: number; rationale: string } | null; // URB-FE04
  lastRejections: SiteRejection[];         // URB-FE05: دلایل رد با متن فارسی
  housingPressure: number;                 // URB-FE06: فشار مسکن ۰..۱۰۰
  zoning: { residential: number; industrial: number; agricultural: number }; // URB-FE07 (جمع=۱)
  serviceCoverage: number;                 // URB-FE07: پوشش خدمات ۰..۱۰۰
  serviceDisruption: number;               // ماه‌های اختلال فعال
  disruptionRisk: number;                  // ۰..۱ برای پایش
  directives: Record<string, GovernorDirective>; // URB-FE08: دستور استاندار هر استان
  wasteFactor: number;                     // URB-FE09: ضریب اتلاف ۱..۱٫۸
  corruptionLeak: number;                  // URB-FE09: نشتی فساد ۰..۰٫۴۵
  governorsReplaced: number;               // URB-FE09: شمار برکناری
  transferPctOfBudget: number;             // URB-FE10: انتقالات ٪ بودجه ۰..۸
  transferSpentB: number;                  // مخارج انتقالی ماه جاری (میلیارد $)
  nextProjId: number;
}

// ═══ مقداردهی اولیه از مشخصات کشور ═══
export function initUrb2(c: Country, rng: () => number): UrbState2 {
  const dev = clamp(c.gdpPc / 60, 0.04, 1);
  const condition = {} as Record<UrbCat, number>;
  const assetBase = {} as Record<UrbCat, number>;
  for (const d of URB_CATALOG) {
    condition[d.id] = clamp(48 + dev * 30 + rng() * 18, 10, 95);
    assetBase[d.id] = clamp(1.5 + dev * 8 + rng() * 3, 1, 14);
  }
  const zoning = {
    residential: clamp(0.55 - c.sectors.ind * 0.2, 0.3, 0.72),
    industrial: clamp(0.15 + c.sectors.ind * 0.3, 0.06, 0.4),
    agricultural: 0,
  };
  zoning.agricultural = clamp(1 - zoning.residential - zoning.industrial, 0.08, 0.55);
  return {
    pipeline: [], condition, assetBase,
    lastSelection: null, lastRejections: [],
    housingPressure: clamp(35 + (1 - dev) * 15 + rng() * 10, 5, 90),
    zoning, serviceCoverage: clamp(30 + dev * 55, 5, 95), serviceDisruption: 0, disruptionRisk: 0,
    directives: {},
    wasteFactor: 1.1, corruptionLeak: 0.08, governorsReplaced: 0,
    transferPctOfBudget: clamp(1.5 + rng() * 1.5, 0.5, 4),
    transferSpentB: 0, nextProjId: 1,
  };
}

// هزینهٔ پروژه بر اساس دسته + زمین استان + سطح توسعه (URB-FE01/04)
function projectCostB(c: Country, cat: UrbCat, prov: Province | undefined): number {
  const def = catDef(cat);
  const dev = clamp(c.gdpPc / 60, 0.04, 1);
  const terrainMult = prov
    ? (prov.terrain === "mountain" ? 1.35 : prov.terrain === "desert" ? 1.15 : 1.05)
    : 1.1;
  return gdpB(c) * (def.costPctGdp / 100) * terrainMult * (1.25 - dev * 0.45);
}

// ═══ URB-FE04/05: امتیازدهی مکان‌ها برای یک دسته (صادراتی برای UI/تست) ═══
export interface SiteScore { prov: string; name: string; score: number; ok: boolean; blockers: string[]; }
export function scoreSites(s: GameState, c: Country, cat: UrbCat): SiteScore[] {
  const provs = s.provinces[c.iso3] ?? [];
  return provs.map(p => {
    const blockers: string[] = [];
    if (cat === "port" && p.terrain !== "coast") blockers.push("بدون دسترسی دریایی");
    if (p.occupiedBy) blockers.push("اشغال‌شده توسط " + p.occupiedBy);
    if (p.unrest > 70) blockers.push("ناآرامی بالا (نامناسب برای ساخت)");
    // امتیاز: جمعیت + سهم تولید + شکاف زیرساخت − ناآرامی − هزینهٔ زمین
    let score = p.pop * 2.1 + p.gdpShare * 55 + (62 - p.infra) * 0.55 + (p.unrest < 30 ? 5 : -p.unrest * 0.1);
    if (p.terrain === "mountain" && (cat === "rail" || cat === "road")) score -= 10;
    if (p.terrain === "desert") score -= 4;
    if ((cat === "power" || cat === "water") && p.pop > 4) score += 4;
    if (cat === "school" || cat === "hospital") score += p.pop * 0.8;
    return { prov: p.id, name: p.name, score: isFinite(score) ? score : 0, ok: blockers.length === 0, blockers };
  }).sort((a, b) => b.score - a.score);
}

// ═══ حلقهٔ ماهانهٔ شهرسازی — ترتیب ثابت (ARC-004) ═══
export function urb2Monthly(s: GameState, c: Country, st: UrbState2): void {
  const gdp = gdpB(c);
  const provs = s.provinces[c.iso3] ?? [];

  // ── URB-FE02: چرخهٔ حیات پروژه‌ها (صف → تأمین‌مالی → ساخت → بهره‌برداری)
  for (let i = st.pipeline.length - 1; i >= 0; i--) {
    const pr = st.pipeline[i];
    const def = catDef(pr.cat);
    const prov = provs.find(p => p.id === pr.prov);
    if (pr.phase === "queued") {
      if (c.treasury > gdp * 0.015) pr.phase = "funded"; // گوارانتی بودجه برای شروع
      continue;
    }
    if (pr.phase === "funded") { pr.phase = "construction"; continue; }
    if (pr.phase === "construction") {
      // تأخیر از فساد، نگهداشت ضعیف و ناآرامی استان (URB-FE02/03/09)
      const delayRisk = (c.pol.corruption / 100) * 0.2 + (c.urb.maintenance < 40 ? 0.1 : 0) + (prov ? prov.unrest / 420 : 0);
      if (nextRand(s) < delayRisk) { pr.overrun = clamp(pr.overrun + 2.5, 0, 60); continue; } // ماه معطل‌مانده
      const slice = (pr.costB / Math.max(1, pr.monthsTotal)) * (1 + pr.overrun / 100) * st.wasteFactor;
      if (c.treasury - slice < -gdp * 0.06) { pr.overrun = clamp(pr.overrun + 1.5, 0, 60); continue; } // کمبود وجه
      c.treasury -= slice;
      pr.spentB += slice;
      const speed = 0.62 + (prov ? prov.govComp : 55) / 160 + (c.urb.maintenance > 60 ? 0.1 : 0);
      pr.monthsLeft -= speed;
      if (pr.monthsLeft <= 0) {
        pr.phase = "operational"; pr.monthsLeft = 0; pr.monthsOperational = 0;
        st.assetBase[pr.cat] = Math.min(60, st.assetBase[pr.cat] + pr.capacity);
        if (prov) prov.infra = clamp(prov.infra + def.infraBoost, 0, 100); // ارتقای زیرساخت استان
        // همگام‌سازی idempotent با صف قدیمی UrbanPlan: پروژهٔ هم‌ارز تکمیل‌شده علامت می‌خورد
        for (const lp of c.urb.projects) {
          if (lp.prov === pr.prov && lp.monthsLeft > 0 && (lp.cat === pr.cat || LEGACY_CAT_FA[pr.cat].some(n => lp.cat.includes(n)))) lp.monthsLeft = 0;
        }
        if (c.iso3 === s.playerIso) {
          s.news.unshift({ id: s.nextId++, day: s.day, cat: "econ", text: `پروژهٔ «${def.nameFa}» در ${prov?.name ?? pr.prov} به بهره‌برداری رسید.`, iso: c.iso3 });
          if (s.news.length > 150) s.news.pop();
        }
      }
      continue;
    }
    // عملیاتی: پیر شدن دارایی و بازنشستگی (URB-FE03)
    pr.monthsOperational += 1;
    if (pr.monthsOperational > 300 && st.pipeline.length > 60) {
      st.assetBase[pr.cat] = Math.max(1, st.assetBase[pr.cat] - pr.capacity * 0.5);
      st.pipeline.splice(i, 1);
    }
  }

  // ── URB-FE03: نگهداشت، فرسایش دارایی و اختلال خدمات
  const maintBudget = (c.inf / 100) * 18 + c.urb.maintenance * 0.4;
  for (const d of URB_CATALOG) {
    const load = st.assetBase[d.id] * d.maintShare * 1.05;
    const target = clamp(30 + maintBudget - load + (c.urb.maintenance > 60 ? 12 : 0), 5, 100);
    st.condition[d.id] = clamp(st.condition[d.id] + (target - st.condition[d.id]) * 0.06, 5, 100);
  }
  if (st.serviceDisruption > 0) st.serviceDisruption -= 1;
  const worstCond = Math.min(...URB_CATS.map(cat => st.condition[cat]));
  st.disruptionRisk = clamp((40 - worstCond) / 55, 0, 1);
  if (worstCond < 40 && nextRand(s) < 0.2 && provs.length) {
    st.serviceDisruption = 2 + Math.floor(nextRand(s) * 3);
    const p = provs[Math.floor(nextRand(s) * provs.length)];
    p.unrest = clamp(p.unrest + 3, 0, 100);
    c.approval = clamp(c.approval - 1, 0, 100);
    if (c.iso3 === s.playerIso) {
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "econ", text: `اختلال خدمات زیرساختی در استان ${p.name} — وضعیت دارایی‌ها بحرانی است.`, iso: c.iso3 });
      if (s.news.length > 150) s.news.pop();
    }
  }

  // ── URB-FE06: رشد شهری و تقاضای مسکن — فشار از شکاف دستمزد روستا-شهر
  const wageGap = clamp((c.sectors.servProd - c.sectors.agrProd) * 100, -25, 45);
  const urbanPull = clamp(wageGap * 0.22 + (c.sim ? c.sim.migration.internalUrban * 1.4 : 8) - (c.env.water > 75 ? 5 : 0), -6, 20);
  const housingSupply = st.assetBase.housing * (st.condition.housing / 100);
  const demandT = clamp(34 + urbanPull * 1.3 + Math.max(0, c.popS.urbanShare - 45) * 0.28 - housingSupply * 3.4 + (c.pol.policies["housing"] ? -9 : 0) + (c.atWar.length ? 6 : 0), 0, 100);
  st.housingPressure = clamp(st.housingPressure + (demandT - st.housingPressure) * 0.07, 0, 100);

  // ── URB-FE07: منطقه‌بندی و پوشش خدمات
  const resT = clamp(0.5 + st.housingPressure * 0.0022 - c.sectors.ind * 0.18, 0.32, 0.72);
  const indT = clamp(0.16 + c.sectors.ind * 0.4, 0.07, 0.44);
  st.zoning.residential += (resT - st.zoning.residential) * 0.05;
  st.zoning.industrial += (indT - st.zoning.industrial) * 0.05;
  st.zoning.agricultural = clamp(1 - st.zoning.residential - st.zoning.industrial, 0.05, 0.55);
  const zsum = st.zoning.residential + st.zoning.industrial + st.zoning.agricultural;
  if (isFinite(zsum) && zsum > 0) {
    st.zoning.residential /= zsum; st.zoning.industrial /= zsum; st.zoning.agricultural /= zsum;
  }
  const svcCats: UrbCat[] = ["water", "power", "school", "hospital", "digital", "rail"];
  let svcCap = 0;
  for (const cat of svcCats) svcCap += st.assetBase[cat] * (st.condition[cat] / 100);
  const access = c.sim ? (c.sim.services.waterAccess + c.sim.services.electricityAccess) / 2 : 60;
  const covT = clamp((svcCap * 130) / Math.max(0.3, c.pop) * 0.55 + access * 0.45 - (st.serviceDisruption > 0 ? 12 : 0), 3, 100);
  st.serviceCoverage = clamp(st.serviceCoverage + (covT - st.serviceCoverage) * 0.06, 0, 100);

  // ── URB-FE08: دستورهای استانداران — اثر ماهانه بر استان‌ها
  for (const p of provs) {
    const dir = st.directives[p.id] ?? "develop";
    if (dir === "develop") { p.infra = clamp(p.infra + 0.06, 0, 100); p.unrest = clamp(p.unrest - 0.04, 0, 100); }
    else if (dir === "extract") {
      p.unrest = clamp(p.unrest + 0.09, 0, 100);
      p.gdpShare = p.gdpShare * 1.0003; // رشد آرام اقتصادی استان
      if (p.resKey) c.env.forest = clamp(c.env.forest - 0.012, 2, 95);
    } else if (dir === "suppress") {
      p.unrest = clamp(p.unrest - 0.3, 0, 100);
      p.insurgency = clamp(p.insurgency - 0.35, 0, 100);
      c.pol.legitimacy = clamp(c.pol.legitimacy - 0.04, 0, 100);
    } else { // conserve
      p.unrest = clamp(p.unrest - 0.02, 0, 100);
      c.env.forest = clamp(c.env.forest + 0.006, 2, 95);
      c.env.water = clamp(c.env.water - 0.015, 0, 100);
    }
  }
  // بازنرمال‌سازی سهم تولید استان‌ها (قاعدهٔ province-share-sum در سناریو)
  if (provs.length > 1) {
    const sum = provs.reduce((a, p) => a + p.gdpShare, 0);
    if (isFinite(sum) && sum > 0.01 && Math.abs(sum - 1) > 0.02) for (const p of provs) p.gdpShare = p.gdpShare / sum;
  }

  // ── URB-FE09: شایستگی استانداران، اتلاف/نشتی و پاسخ‌گویی
  const avgGov = provs.length ? provs.reduce((a, p) => a + p.govComp, 0) / provs.length : 55;
  st.wasteFactor = clamp(st.wasteFactor + ((1 + clamp((60 - avgGov) / 100, 0, 0.7)) - st.wasteFactor) * 0.04, 1, 1.8);
  st.corruptionLeak = clamp(st.corruptionLeak + ((c.pol.corruption / 100) * 0.28 + clamp((45 - avgGov) / 220, 0, 0.15) - st.corruptionLeak) * 0.05, 0, 0.45);
  c.treasury -= gdp * 0.00012 * st.corruptionLeak * Math.min(8, st.pipeline.length + 1); // نشتی فساد
  // پاسخ‌گویی: برکناری استاندار استان بحران‌زا (هزینهٔ مشروعیت)
  for (const p of provs) {
    if (p.unrest > 72 && nextRand(s) < 0.1) {
      p.govComp = clamp(45 + nextRand(s) * 40, 0, 100); // استاندار جدید
      p.unrest = clamp(p.unrest - 5, 0, 100);
      c.pol.legitimacy = clamp(c.pol.legitimacy - 1, 0, 100);
      st.governorsReplaced += 1;
      if (c.iso3 === s.playerIso) {
        s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: `استاندار ${p.name} در پی ناآرامی برکنار شد — دولت جایگزین معرفی کرد.`, iso: c.iso3 });
        if (s.news.length > 150) s.news.pop();
      }
      break; // حداکثر یک برکناری در ماه
    }
  }

  // ── URB-FE10: انتقالات مالی مرکز-استان و فشار خودمختاری
  const avgUnrest = provs.length ? provs.reduce((a, p) => a + p.unrest, 0) / provs.length : 10;
  const infraGap = provs.length ? clamp(62 - provs.reduce((a, p) => a + p.infra, 0) / provs.length, 0, 62) : 12;
  const trTarget = clamp(1.1 + avgUnrest / 16 + infraGap / 28 - (c.treasury < gdp * 0.01 ? 1.4 : 0), 0, 8);
  st.transferPctOfBudget = clamp(st.transferPctOfBudget + (trTarget - st.transferPctOfBudget) * 0.06, 0, 8);
  const spend = gdp * (st.transferPctOfBudget / 100) / 12;
  st.transferSpentB = spend;
  if (spend > 0 && provs.length) {
    const calm = clamp((spend / Math.max(0.001, gdp)) * 380, 0, 1.4); // قدرت آرام‌سازی ماهانه
    const needs = provs.map(p => Math.max(1, p.unrest + (62 - p.infra) * 0.6 + (p.occupiedBy ? 18 : 0)));
    const nsum = needs.reduce((a, b) => a + b, 0) || 1;
    for (let i = 0; i < provs.length; i++) {
      provs[i].unrest = clamp(provs[i].unrest - (calm * needs[i]) / nsum, 0, 100);
      // فشار خودمختاری: استان پرفتنش با سهم اندک انتقال
      if (provs[i].unrest > 60 && st.transferPctOfBudget < 1.2) provs[i].unrest = clamp(provs[i].unrest + 0.08, 0, 100);
    }
    c.treasury -= spend;
  }
  c.treasury = Math.max(c.treasury, -gdp * 0.08);
}

// ═══ مسیرهای خطا و حالت‌های مرزی — گارد پایان ماه (TK003) ═══
export function urb2EdgeGuards(st: UrbState2): void {
  const fin = (v: number, d: number): number => (isFinite(v) ? v : d);
  for (const cat of URB_CATS) {
    st.condition[cat] = clamp(fin(st.condition[cat], 50), 5, 100);
    st.assetBase[cat] = clamp(fin(st.assetBase[cat], 3), 0, 80);
  }
  st.housingPressure = clamp(fin(st.housingPressure, 40), 0, 100);
  st.serviceCoverage = clamp(fin(st.serviceCoverage, 50), 0, 100);
  st.serviceDisruption = Math.max(0, Math.round(fin(st.serviceDisruption, 0)));
  st.disruptionRisk = clamp(fin(st.disruptionRisk, 0), 0, 1);
  st.wasteFactor = clamp(fin(st.wasteFactor, 1.1), 1, 1.8);
  st.corruptionLeak = clamp(fin(st.corruptionLeak, 0.08), 0, 0.45);
  st.transferPctOfBudget = clamp(fin(st.transferPctOfBudget, 2), 0, 8);
  st.transferSpentB = Math.max(0, fin(st.transferSpentB, 0));
  if (!isFinite(st.nextProjId) || st.nextProjId < 1) st.nextProjId = 1;
  st.governorsReplaced = Math.max(0, Math.round(fin(st.governorsReplaced, 0)));
  // منطقه‌بندی: جمع دقیقاً ۱ و در کران
  const z = st.zoning;
  z.residential = clamp(fin(z.residential, 0.5), 0.05, 0.9);
  z.industrial = clamp(fin(z.industrial, 0.2), 0.02, 0.6);
  z.agricultural = clamp(fin(z.agricultural, 0.3), 0.02, 0.8);
  const zs = z.residential + z.industrial + z.agricultural;
  if (!isFinite(zs) || zs <= 0) { z.residential = 0.55; z.industrial = 0.2; z.agricultural = 0.25; }
  else { z.residential /= zs; z.industrial /= zs; z.agricultural /= zs; }
  // پروژه‌ها: فاز معتبر، ارقام متناهی، monthsLeft نامنفی
  st.pipeline = st.pipeline.filter(pr => pr && URB_CATS.includes(pr.cat) && isFinite(pr.monthsLeft) && isFinite(pr.costB) && pr.costB > 0);
  for (const pr of st.pipeline) {
    pr.monthsTotal = Math.max(1, Math.round(fin(pr.monthsTotal, 12)));
    pr.monthsLeft = clamp(pr.monthsLeft, 0, pr.monthsTotal);
    pr.costB = Math.max(1e-6, pr.costB);
    pr.spentB = clamp(fin(pr.spentB, 0), 0, pr.costB * 2);
    pr.overrun = clamp(fin(pr.overrun, 0), 0, 60);
    pr.capacity = clamp(fin(pr.capacity, 5), 0, 60);
    pr.monthsOperational = Math.max(0, Math.round(fin(pr.monthsOperational, 0)));
    if (pr.phase !== "queued" && pr.phase !== "funded" && pr.phase !== "construction" && pr.phase !== "operational") pr.phase = "queued";
    if (pr.phase === "operational") pr.monthsLeft = 0;
  }
  // دستورها: فقط اعضای enum معتبر
  const keep: Record<string, GovernorDirective> = {};
  for (const pid in st.directives) if (DIRECTIVES.includes(st.directives[pid])) keep[pid] = st.directives[pid];
  st.directives = keep;
  // رد مکان‌ها: حداکثر ۶ مورد با متن فارسی معتبر
  st.lastRejections = st.lastRejections
    .filter(rj => rj && typeof rj.reason === "string" && rj.reason.length > 2)
    .slice(0, 6)
    .map(rj => ({ cat: String(rj.cat), prov: String(rj.prov), reason: rj.reason, altProv: rj.altProv }));
  if (st.lastSelection && (!isFinite(st.lastSelection.score) || typeof st.lastSelection.rationale !== "string")) st.lastSelection = null;
}

// ═══ URB: تصمیم‌های AI — صف پروژه، استانداران، انتقالات (TK004) ═══
export function urb2AiDecide(s: GameState, c: Country, st: UrbState2): void {
  const gdp = gdpB(c);
  const provs = s.provinces[c.iso3] ?? [];
  const inFlightCount = () => st.pipeline.filter(p => p.phase !== "operational").length;

  // تلاش برای صف‌کردن یک پروژه از دستهٔ داده‌شده (URB-FE02/04/05)
  const tryQueue = (cat: UrbCat): void => {
    const sites = scoreSites(s, c, cat);
    const viable = sites.filter(x => x.ok);
    if (!viable.length) {
      const blocked = sites[0];
      st.lastRejections.unshift({ cat, prov: blocked?.prov ?? "—", reason: blocked && blocked.blockers.length ? blocked.blockers.join("، ") : "هیچ استان واجد شرایط", altProv: undefined });
    } else {
      const best = viable[0];
      const costB = projectCostB(c, cat, provs.find(p => p.id === best.prov));
      const committed = st.pipeline.filter(p => p.phase === "construction").reduce((a, p) => a + (p.costB - p.spentB), 0);
      if (c.treasury > gdp * 0.02 && committed + costB * 0.5 < gdp * 0.08) {
        const def = catDef(cat);
        const months = def.baseMonths + Math.floor(nextRand(s) * 5);
        st.pipeline.push({ id: st.nextProjId++, cat, prov: best.prov, phase: "queued", monthsTotal: months, monthsLeft: months, costB, spentB: 0, overrun: 0, capacity: def.capacityPerUnit, monthsOperational: 0 });
        st.lastSelection = { cat, prov: best.prov, score: Math.round(best.score * 10) / 10, rationale: `استان ${best.name}: جمعیت و شکاف زیرساخت بالاترین امتیاز را دارد` };
      } else {
        st.lastRejections.unshift({ cat, prov: best.prov, reason: "بودجه ناکافی برای آغاز پروژه", altProv: viable[1]?.prov }); // پیشنهاد گزینهٔ دوم
      }
    }
    if (st.lastRejections.length > 6) st.lastRejections.pop();
  };

  // ۱) پروژهٔ جدید — دستهٔ ضعیف‌ترین وضعیت با فشار نیاز (هر ماه با احتمال)
  if (inFlightCount() < 3 && nextRand(s) < 0.3) {
    const ranked = URB_CATALOG.map(d => ({
      cat: d.id,
      need: (75 - st.condition[d.id])
        + (d.id === "housing" ? st.housingPressure * 0.4 : 0)
        + (d.id === "water" && c.env.water > 65 ? 15 : 0)
        + (d.id === "power" && (c.sim?.energy.capacityMargin ?? 15) < 12 ? 15 : 0)
        + nextRand(s) * 8,
    })).sort((a, b) => b.need - a.need);
    tryQueue(ranked[0].cat);
  }
  // ۲) دستور کار استانداران — بازنگری سالانه/بحرانی/استان بی‌دستور (URB-FE08)
  const needAll = Object.keys(st.directives).length < provs.length;
  if (s.monthCount % 12 === 0 || provs.some(p => p.unrest > 78) || needAll) {
    for (const p of provs) {
      if (s.monthCount % 12 !== 0 && p.unrest <= 78 && st.directives[p.id] !== undefined) continue;
      const sc: Record<GovernorDirective, number> = {
        develop: (62 - p.infra) * 0.55 + p.pop * 0.35,
        extract: (p.resKey ? 26 : 0) + c.personality.aggression * 9 - 4,
        suppress: p.unrest * 0.75 + p.insurgency * 0.6 - 14,
        conserve: (p.farmland > 0.35 ? 14 : 0) + (c.env.forest < 30 ? 9 : 0) + (c.env.water > 70 ? 11 : 0),
      };
      let best: GovernorDirective = "develop", bv = -1e9;
      for (const k of DIRECTIVES) { const v = sc[k] + nextRand(s) * 3; if (v > bv) { bv = v; best = k; } }
      st.directives[p.id] = best;
    }
  }
  // ۳) مالی: خزانهٔ ضعیف → کاهش انتقالات؛ وضعیت بد دارایی‌ها → نگهداشت بیشتر
  if (c.treasury < gdp * 0.006) st.transferPctOfBudget = clamp(st.transferPctOfBudget - 0.5, 0, 8);
  const worstCond = Math.min(...URB_CATS.map(cat => st.condition[cat]));
  if (worstCond < 45 && c.treasury > gdp * 0.02) c.urb.maintenance = clamp(c.urb.maintenance + 2, 0, 100);
  // ۴) فشار مسکن بالا → صف‌کردن پروژهٔ مسکن (URB-FE06)
  if (st.housingPressure > 72 && inFlightCount() < 4 && nextRand(s) < 0.25) tryQueue("housing");
}

// ═══ URB: فید UI (TK005) ═══
export function urb2Feed(c: Country, st: UrbState2): FeedSection[] {
  const f0 = (x: number) => x.toFixed(0);
  const building = st.pipeline.filter(p => p.phase === "construction");
  const operational = st.pipeline.filter(p => p.phase === "operational");
  const worstCat = URB_CATS.reduce((a, b) => (st.condition[b] < st.condition[a] ? b : a));
  const dirCounts: Record<GovernorDirective, number> = { develop: 0, extract: 0, suppress: 0, conserve: 0 };
  for (const k of Object.values(st.directives)) dirCounts[k] += 1;
  const gdp = Math.max(0.05, c.pop * c.gdpPc);
  return [
    {
      title: "پروژه‌های زیرساختی (" + c.name + ")",
      rows: [
        { k: "در حال ساخت", v: `${building.length} پروژه`, tone: building.length ? "neutral" : "warn" },
        { k: "به‌بهره‌برداری‌رسیده (صف فعال)", v: `${operational.length} پروژه`, tone: "good" },
        { k: "آخرین انتخاب مکان", v: st.lastSelection ? `دستهٔ ${catLabel(st.lastSelection.cat)} در ${st.lastSelection.prov}` : "—", tone: "neutral" },
        { k: "استدلال انتخاب", v: st.lastSelection?.rationale ?? "—", tone: "neutral" },
        { k: "آخرین ردّها", v: st.lastRejections.length ? st.lastRejections.slice(0, 2).map(r => `${catLabel(r.cat)}: ${r.reason}`).join(" | ") : "—", tone: st.lastRejections.length ? "warn" : "good" },
      ],
    },
    {
      title: "نگهداشت و خدمات",
      rows: [
        { k: "ضعیف‌ترین دسته", v: `${catLabel(worstCat)} (${f0(st.condition[worstCat])}/۱۰۰)`, tone: st.condition[worstCat] < 40 ? "bad" : st.condition[worstCat] < 60 ? "warn" : "good" },
        { k: "پوشش خدمات", v: f0(st.serviceCoverage) + "/۱۰۰", tone: st.serviceCoverage < 40 ? "bad" : st.serviceCoverage > 65 ? "good" : "warn" },
        { k: "اختلال خدمات", v: st.serviceDisruption > 0 ? `${st.serviceDisruption} ماه فعال` : "—", tone: st.serviceDisruption > 0 ? "bad" : "good" },
        { k: "فشار مسکن", v: f0(st.housingPressure) + "/۱۰۰", tone: st.housingPressure > 70 ? "bad" : st.housingPressure > 50 ? "warn" : "good" },
        { k: "منطقه‌بندی (مسکونی/صنعتی/کشاورزی)", v: `${f0(st.zoning.residential * 100)}٪ / ${f0(st.zoning.industrial * 100)}٪ / ${f0(st.zoning.agricultural * 100)}٪`, tone: "neutral" },
      ],
    },
    {
      title: "استان‌ها و استانداران",
      rows: [
        { k: "دستور: توسعه", v: `${dirCounts.develop} استان`, tone: "neutral" },
        { k: "دستور: بهره‌کشی", v: `${dirCounts.extract} استان`, tone: dirCounts.extract > 4 ? "warn" : "neutral" },
        { k: "دستور: سرکوب", v: `${dirCounts.suppress} استان`, tone: dirCounts.suppress > 0 ? "warn" : "neutral" },
        { k: "دستور: حفاظت", v: `${dirCounts.conserve} استان`, tone: "neutral" },
        { k: "استانداران برکنارشده", v: `${st.governorsReplaced} مورد`, tone: "neutral" },
        { k: "ضریب اتلاف ساخت", v: st.wasteFactor.toFixed(2) + "×", tone: st.wasteFactor > 1.4 ? "bad" : "warn" },
      ],
    },
    {
      title: "مالیهٔ منطقه‌ای",
      rows: [
        { k: "انتقالات مرکز-استان", v: st.transferPctOfBudget.toFixed(1) + "٪ بودجه", tone: st.transferPctOfBudget > 6 ? "warn" : "neutral" },
        { k: "مخارج انتقالی ماه", v: st.transferSpentB.toFixed(1) + " میلیارد $ (" + ((st.transferSpentB / Math.max(0.001, gdp)) * 100).toFixed(2) + "٪ تولید/ماه)", tone: "neutral" },
        { k: "نشتی فساد ساخت‌وساز", v: f0(st.corruptionLeak * 100) + "٪", tone: st.corruptionLeak > 0.25 ? "bad" : "warn" },
        { k: "نگهداشت ملی", v: f0(c.urb.maintenance) + "/۱۰۰", tone: c.urb.maintenance < 40 ? "bad" : c.urb.maintenance > 60 ? "good" : "warn" },
      ],
    },
  ];
}
const catLabel = (cat: string): string => URB_CATALOG.find(d => d.id === cat)?.nameFa ?? cat;

// ═══ تست‌های خودکار URB (TK006) — قطعی و کران‌محور ═══
export function urb2Tests(s: GameState): { name: string; ok: boolean; detail?: string }[] {
  const out: { name: string; ok: boolean; detail?: string }[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  const pickBiggest = (region: string): Country => {
    const list = Object.values(s.countries).filter(c => c.region === region);
    return (list.length ? list : Object.values(s.countries)).reduce((a, b) => (b.pop > a.pop ? b : a));
  };
  const trio = [pickBiggest("ME"), pickBiggest("EU"), pickBiggest("SA")];
  const finDeep = (x: unknown, path: string, errs: string[], depth = 0): void => {
    if (depth > 6) return;
    if (typeof x === "number") { if (!isFinite(x)) errs.push(path); return; }
    if (x === null || x === undefined) return;
    if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 40); i++) finDeep(x[i], path + "[" + i + "]", errs, depth + 1); return; }
    if (typeof x === "object") for (const k of Object.keys(x as object)) finDeep((x as Record<string, unknown>)[k], path + "." + k, errs, depth + 1);
  };

  // ۱) کاتالوگ دسته‌ها
  const catOk = URB_CATALOG.length === 10 && URB_CATALOG.every(d => d.costPctGdp > 0 && d.maintShare > 0 && d.baseMonths >= 6 && d.capacityPerUnit > 0 && d.nameFa.length > 1);
  T("URB: کاتالوگ ۱۰ دسته با هزینه/ظرفیت/نگهداشت مثبت", catOk, URB_CATALOG.length + " دسته");

  // اجرای ۳۶ ماهه روی سه کشور + بررسی نافزایندگی monthsLeft
  const sts = new Map<string, UrbState2>();
  for (const c of trio) sts.set(c.iso3, initUrb2(c, () => 0.5));
  const snaps: Map<string, number>[] = [];
  let monoOk = true, monoDetail = "", created = 0, completed = 0;
  const mc0 = s.monthCount;
  for (let m = 0; m < 36; m++) {
    s.monthCount = mc0 + m + 1; // پیشرفت زمان مانند advanceDay موتور
    const cur = new Map<string, number>();
    for (const c of trio) {
      const st = sts.get(c.iso3)!;
      urb2Monthly(s, c, st);
      urb2EdgeGuards(st);
      urb2AiDecide(s, c, st);
      for (const pr of st.pipeline) {
        cur.set(c.iso3 + ":" + pr.id, pr.monthsLeft); // کلید یکتا بر اساس کشور+شناسه
        if (pr.phase === "operational" && pr.monthsOperational === 1) completed += 1;
      }
      created = Math.max(created, st.nextProjId - 1);
    }
    snaps.push(cur);
    if (m > 0) for (const [id, v] of cur) {
      const prev = snaps[m - 1].get(id);
      if (prev !== undefined && v > prev + 1e-9) { monoOk = false; monoDetail = `id=${id} ${prev.toFixed(2)}→${v.toFixed(2)}`; }
    }
  }
  s.monthCount = mc0; // بازگرداندن زمان پایه
  // ۲) نافزایندگی و وجود پروژه
  T("URB: monthsLeft نافزاینده و پروژه‌ها ایجاد شدند", monoOk && created > 0, `ایجاد=${created}، تکمیل=${completed}، نقض=${monoDetail || "ندارد"}`);
  // ۳) وضعیت نگهداشت کران‌دار
  let condOk = true, condDetail = "";
  for (const c of trio) for (const cat of URB_CATS) {
    const v = sts.get(c.iso3)!.condition[cat];
    if (!(v >= 5 && v <= 100)) { condOk = false; condDetail = c.iso3 + "/" + cat + "=" + v; }
  }
  T("URB: فرسایش نگهداشت در کران [۵،۱۰۰]", condOk, condDetail || "بررسی شد");
  // ۴) دستورات استانداران در enum
  let dirOk = true, dirDetail = "";
  for (const c of trio) {
    const st = sts.get(c.iso3)!;
    for (const [pid, d] of Object.entries(st.directives)) if (!DIRECTIVES.includes(d)) { dirOk = false; dirDetail = pid + "→" + String(d); }
    const provs = s.provinces[c.iso3] ?? [];
    for (const p of provs) if (!DIRECTIVES.includes(st.directives[p.id] ?? "develop")) { dirOk = false; dirDetail = p.id; }
  }
  T("URB: دستور استانداران در enum مجاز", dirOk, dirDetail || "بررسی شد");
  // ۵) انتقالات در [۰،۸] و مخارج متناهی
  let trOk = true, trDetail = "";
  for (const c of trio) {
    const st = sts.get(c.iso3)!;
    if (!(st.transferPctOfBudget >= 0 && st.transferPctOfBudget <= 8 && isFinite(st.transferSpentB) && st.transferSpentB >= 0)) { trOk = false; trDetail = c.iso3; }
  }
  T("URB: انتقالات در [۰،۸] ٪ بودجه", trOk, trDetail || "بررسی شد");
  // ۶) مسکن/پوشش/منطقه‌بندی کران‌دار
  let hzOk = true, hzDetail = "";
  for (const c of trio) {
    const st = sts.get(c.iso3)!;
    const zs = st.zoning.residential + st.zoning.industrial + st.zoning.agricultural;
    if (!(st.housingPressure >= 0 && st.housingPressure <= 100 && st.serviceCoverage >= 0 && st.serviceCoverage <= 100 && Math.abs(zs - 1) < 0.011)) { hzOk = false; hzDetail = `${c.iso3} z=${zs.toFixed(3)}`; }
  }
  T("URB: مسکن/پوشش در [۰،۱۰۰] و منطقه‌بندی جمع ۱", hzOk, hzDetail || "بررسی شد");
  // ۷) اتلاف/نشتی/مشروعیت کران‌دار
  let wcOk = true, wcDetail = "";
  for (const c of trio) {
    const st = sts.get(c.iso3)!;
    if (!(st.wasteFactor >= 1 && st.wasteFactor <= 1.8 && st.corruptionLeak >= 0 && st.corruptionLeak <= 0.45 && c.pol.legitimacy >= 0 && c.pol.legitimacy <= 100 && Number.isInteger(st.governorsReplaced))) { wcOk = false; wcDetail = c.iso3; }
  }
  T("URB: اتلاف [۱،۱٫۸]، نشتی [۰،۰٫۴۵]، مشروعیت کران‌دار", wcOk, wcDetail || "بررسی شد");
  // ۸) بدون NaN/Inf
  let nanOk = true, nanDetail = "";
  for (const c of trio) { const errs: string[] = []; finDeep(sts.get(c.iso3)!, c.iso3, errs); if (errs.length) { nanOk = false; nanDetail = errs.slice(0, 3).join(","); } }
  T("URB: بدون NaN/Inf روی هر سه کشور", nanOk, nanDetail || "عمیق بررسی شد");

  // ۹) تکمیل پروژه → عملیاتی + ارتقای زیرساخت استان
  const cP = trio[0];
  const provsP = s.provinces[cP.iso3] ?? [];
  if (provsP.length) {
    const stP = initUrb2(cP, () => 0.5);
    const p0 = provsP[0];
    const infraBefore = p0.infra;
    stP.pipeline.push({ id: 900, cat: "road", prov: p0.id, phase: "construction", monthsTotal: 2, monthsLeft: 1, costB: 0.001, spentB: 0, overrun: 0, capacity: 8, monthsOperational: 0 });
    for (let m = 0; m < 10; m++) { urb2Monthly(s, cP, stP); urb2EdgeGuards(stP); }
    const pr = stP.pipeline.find(x => x.id === 900);
    T("URB: تکمیل پروژه → زیرساخت استان بالاتر", p0.infra > infraBefore && pr?.phase === "operational" && stP.assetBase.road > 2, `infra ${infraBefore.toFixed(1)}→${p0.infra.toFixed(1)}`);
  }
  // ۱۰) انتخاب مکان امتیازدار + دلایل رد فارسی با جایگزین
  const sites = scoreSites(s, trio[2], "port");
  let selOk = sites.length === 0, selDetail = "کشور بدون استان";
  if (sites.length) {
    const best = sites[0];
    selOk = isFinite(best.score) && best.prov.length > 2 && (best.ok || best.blockers.length > 0);
    selDetail = `${best.name}: ${best.score.toFixed(1)} ${best.ok ? "قابل‌قبول" : best.blockers.join("،")}`;
  }
  T("URB: امتیازدهی مکان معتبر", selOk, selDetail);
  const cR = trio[2];
  const stR = initUrb2(cR, () => 0.5);
  const savedTreas = cR.treasury;
  cR.treasury = 0;
  for (let i = 0; i < 40; i++) urb2AiDecide(s, cR, stR);
  cR.treasury = savedTreas;
  T("URB: رد پروژه با دلیل فارسی و پیشنهاد جایگزین", stR.lastRejections.length > 0 && stR.lastRejections.every(r => r.reason.length > 3), `${stR.lastRejections.length} رد: ${stR.lastRejections[0]?.reason ?? "—"}`);
  // ۱۱) انتقالات ناآرامی را کم می‌کند (مقایسهٔ A/B قطعی)
  const provsAB = s.provinces[cP.iso3] ?? [];
  if (provsAB.length) {
    const mkState = (): UrbState2 => {
      const st = initUrb2(cP, () => 0.5);
      st.pipeline = [];
      for (const cat of URB_CATS) st.condition[cat] = 70;
      st.directives = {};
      return st;
    };
    const before = provsAB.map(p => p.unrest);
    provsAB.forEach(p => { p.unrest = 55; });
    // سناریوی B: بدون انتقال
    const stB = mkState();
    for (let m = 0; m < 6; m++) { stB.transferPctOfBudget = 0; urb2Monthly(s, cP, stB); }
    const unrestB = provsAB.map(p => p.unrest);
    // بازگرداندن وضعیت و سناریوی A: انتقال ۸٪
    provsAB.forEach(p => { p.unrest = 55; });
    const stA = mkState();
    for (let m = 0; m < 6; m++) { stA.transferPctOfBudget = 8; urb2Monthly(s, cP, stA); }
    const avgA = provsAB.reduce((a, p) => a + p.unrest, 0) / provsAB.length;
    const avgB = unrestB.reduce((a, b) => a + b, 0) / unrestB.length;
    provsAB.forEach((p, i) => { p.unrest = before[i]; }); // بازگرداندن وضعیت اولیه
    T("URB: انتقالات ۸٪ ناآرامی را کم می‌کند", avgA < avgB - 0.3, `A=${avgA.toFixed(2)} < B=${avgB.toFixed(2)}`);
  }
  // ۱۲) بودجهٔ صفر → توقف پروژه بدون NaN
  const cZ = trio[1];
  const provsZ = s.provinces[cZ.iso3] ?? [];
  if (provsZ.length) {
    const stZ = initUrb2(cZ, () => 0.5);
    stZ.pipeline = [{ id: 901, cat: "school", prov: provsZ[0].id, phase: "construction", monthsTotal: 3, monthsLeft: 3, costB: gdpB(cZ) * 0.5, spentB: 0, overrun: 0, capacity: 6, monthsOperational: 0 }];
    const savedTreasZ = cZ.treasury;
    cZ.treasury = 0;
    for (let m = 0; m < 6; m++) { urb2Monthly(s, cZ, stZ); urb2EdgeGuards(stZ); }
    const pr = stZ.pipeline.find(x => x.id === 901);
    T("URB: بودجهٔ صفر → توقف بدون NaN", pr !== undefined && pr.phase === "construction" && isFinite(pr.monthsLeft) && isFinite(cZ.treasury), `monthsLeft=${pr?.monthsLeft.toFixed(2) ?? "؟"} خزانه=${cZ.treasury.toFixed(1)}`);
    cZ.treasury = savedTreasZ;
  }
  return out;
}
