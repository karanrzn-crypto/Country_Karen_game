// ─── IND: صنعت و زنجیره‌های تولید — ۱۳ ویژگی WBS M2 (TK002..TK006) ────────
import type { Country, GameState } from "../types";
import type { Recipe, Factory, FeedSection } from "./types";
import { clamp, gdpB, addNewsOnce } from "../economy";
import { nextRand } from "../rng";

const dev = (c: Country) => clamp(c.gdpPc / 60, 0.04, 1);

// ═══ TK001 data-model: کاتالوگ دستور تولید (IND-FE01) ═══
export const RECIPES: Recipe[] = [
  { id: "OIL_REF", nameFa: "پالایش نفت", inputs: { oil: 1.0 }, output: "سوخت و پتروشیمی", buildMonths: 18, capexPerUnit: 3.2 },
  { id: "GAS_PRC", nameFa: "فرآورش گاز", inputs: { gas: 1.0 }, output: "LNG و برق", buildMonths: 16, capexPerUnit: 2.8 },
  { id: "STEEL", nameFa: "فولاد", inputs: { ore: 0.9, energy: 0.4 }, output: "فولاد و آلیاژ", buildMonths: 22, capexPerUnit: 2.4 },
  { id: "CHEM", nameFa: "پتروشیمی", inputs: { oil: 0.6, gas: 0.2 }, output: "مواد شیمیایی", buildMonths: 20, capexPerUnit: 2.6 },
  { id: "FOOD_PROC", nameFa: "صنایع غذایی", inputs: { food: 0.8 }, output: "مواد غذایی فرآوری‌شده", buildMonths: 10, capexPerUnit: 1.1 },
  { id: "ELEC", nameFa: "نیروگاه و برق", inputs: { gas: 0.5, coal: 0.3 }, output: "برق", buildMonths: 30, capexPerUnit: 3.5 },
  { id: "DEF", nameFa: "صنایع دفاعی", inputs: { ore: 0.5, tech: 0.4 }, output: "تجهیزات نظامی", buildMonths: 24, capexPerUnit: 3.8 },
  { id: "HI_TECH", nameFa: "الکترونیک پیشرفته", inputs: { tech: 1.2, rare_earth: 0.15 }, output: "تراشه و سامانه", buildMonths: 26, capexPerUnit: 4.2 },
  { id: "TEXTILE", nameFa: "نساجی", inputs: {}, output: "پوشاک", buildMonths: 8, capexPerUnit: 0.7 },
  { id: "CEMENT", nameFa: "سیمان و ساختمان", inputs: { ore: 0.3, energy: 0.3 }, output: "مصالح", buildMonths: 12, capexPerUnit: 1.3 },
];
export const recipeById = (id: string) => RECIPES.find(r => r.id === id);

// ═══ TK002 — مکانیک هسته ═══
export function indMonthly(s: GameState, c: Country): void {
  const a = c.sim; if (!a) return;
  const d = dev(c);

  // IND-FE02/04: کارخانه‌ها — پوشش ورودی تعیین می‌کند کار کند یا بایستد
  let bottleneck = 100, bottleneckId: string | null = null;
  for (const f of a.factories) {
    if (f.status === "build") {
      f.monthsLeft -= 1;
      if (f.monthsLeft <= 0) { f.status = "run"; f.age = 0; addNewsOnce(s, "econ", `${c.name}: پروژهٔ صنعتی «${recipeById(f.recipe)?.nameFa ?? f.recipe}» به بهره‌برداری رسید.`, c.iso3); }
      continue;
    }
    const rec = recipeById(f.recipe);
    let coverage = 1;
    if (rec) for (const k in rec.inputs) {
      const need = rec.inputs[k]!;
      const own = k === "oil" ? (c.sim!.ops.oil?.output ?? 0) : k === "gas" ? (c.sim!.ops.gas?.output ?? 0) : k === "ore" ? (c.sim!.ops.ore?.output ?? 0) : k === "rare_earth" ? (c.sim!.ops.rare_earth?.output ?? 0) : k === "food" ? ((c as Country & { foodSec?: number }).foodSec ?? 60) / 70 : k === "tech" ? c.tec.lv.inf * 8 : k === "energy" ? (c.sim!.energy.capacityMargin > 10 ? 1.2 : 0.7) : k === "coal" ? (c.sim!.ops.coal?.output ?? 0) : 1;
      const imported = 1 + c.trade.length * 0.055 - c.sanctionedBy.length * 0.05 - (c.atWar.length ? 0.12 : 0);
      coverage = Math.min(coverage, clamp(own * imported / Math.max(0.2, need), 0.1, 1.5));
    }
    // IND-FE06: توقف — ورودی/برق/کار/مالی
    const powerOk = c.sim!.energy.capacityMargin > 5;
    const laborOk = c.sim!.labor.partRate > 40;
    const finOk = c.macro.cbRate < 22; // هزینهٔ سرمایهٔ بحرانی
    if (coverage < 0.35 || !powerOk || !laborOk) {
      if (f.status !== "stopped") { f.status = "stopped"; a.indOps.stoppageCause = coverage < 0.35 ? "input" : !powerOk ? "power" : "labor"; addNewsOnce(s, "econ", `${c.name}: توقف خط «${recipeById(f.recipe)?.nameFa ?? f.recipe}» — ${coverage < 0.35 ? "کمبود ورودی" : !powerOk ? "قطعی برق" : "کمبود نیروی کار"}.`, c.iso3); }
      a.indOps.stoppageMonths += 1;
      f.tech = Math.max(10, f.tech - 0.5); // زنگ‌زدگی مهارت
    } else {
      if (f.status === "stopped") { f.status = "run"; a.indOps.stoppageMonths = Math.max(0, a.indOps.stoppageMonths - 1); } // راه‌اندازی مجدد
      f.status = coverage < 0.7 ? "idle" : "run";
      f.age += 1 / 12;
      f.tech = clamp(f.tech + (c.tec.lv.ind - 3) * 0.15 + 0.05, 5, 100);
    }
    const eff = (f.status === "run" ? 0.95 : f.status === "idle" ? 0.5 : 0.08) * (0.55 + f.tech / 160) * clamp(1 - f.age / 90, 0.45, 1);
    const chainScore = f.capacity * eff;
    const rec2 = recipeById(f.recipe);
    if (rec2) {
      c.sectors.chains[rec2.id] = clamp(chainScore / 8, 3, 100); // آینهٔ قدیمی
      if (chainScore / 8 < bottleneck && f.capacity > 8) { bottleneck = chainScore / 8; bottleneckId = rec2.id; }
    }
  }
  a.indOps.bottleneckChain = bottleneckId;
  (c as Country & { bottleneck?: number }).bottleneck = Math.round(clamp(bottleneck, 3, 100));

  // IND-FE03: کارایی — OEE = در دسترس × عملکرد × کیفیت
  const running = a.factories.filter(f => f.status === "run").length || 1;
  const avgTech = a.factories.reduce((x, f) => x + f.tech, 0) / Math.max(1, a.factories.length);
  a.indOps.oee = clamp((a.factories.reduce((x, f) => x + (f.status === "run" ? 62 + avgTech * 0.3 : 0), 0) / running) * 0.94, 10, 92);
  a.indOps.utilization = clamp(a.factories.filter(f => f.status !== "stopped").length / Math.max(1, a.factories.length) * 100 * 0.9, 5, 99);
  c.sectors.capacityUtil = a.indOps.utilization;
  a.indOps.inputCoverage = clamp(a.indOps.inputCoverage * 0.7 + bottleneck * 0.3, 5, 100);

  // IND-FE08: پروژه‌ها — تأمین مالی و تأخیر
  for (const p of a.projects.slice()) {
    if (p.funded < 100) {
      const need = p.cost * (1 - p.funded / 100) / Math.max(1, p.monthsLeft);
      if (c.treasury > need) { c.treasury -= need; p.funded = Math.min(100, p.funded + need / p.cost * 100); }
      else p.overrun += 0.6; // دیرکرد کمبود بودجه
    }
    p.monthsLeft -= 1;
    if (p.monthsLeft <= 0) {
      a.projects.splice(a.projects.indexOf(p), 1);
      if (p.kind === "factory") a.factories.push(mkFactory(p.id + "", "STEEL", 8 + p.cost / 3));
      if (p.kind === "energy") c.sim!.energy.capacityMargin = clamp(c.sim!.energy.capacityMargin + 4, 0, 45);
      if (p.kind === "infra") { c.inf = clamp(c.inf + 0.5, 0, 14); for (const pr of s.provinces[c.iso3] ?? []) pr.infra = clamp(pr.infra + 2, 5, 100); }
    }
  }

  // IND-FE09: تمرکز/تخصص — HHI ظرفیت
  const capTotal = a.factories.reduce((x, f) => x + f.capacity, 0) || 1;
  let hhi = 0;
  const byRec: Record<string, number> = {};
  for (const f of a.factories) byRec[f.recipe] = (byRec[f.recipe] ?? 0) + f.capacity;
  for (const r in byRec) hhi += Math.pow(byRec[r] / capTotal, 2);
  a.indAnalytics.specialization = clamp(hhi, 0.05, 1);
  // IND-FE10: بهره‌وری — سرمایهٔ انسانی + فناوری + مقیاس
  a.indAnalytics.productivityIdx = clamp(a.indAnalytics.productivityIdx * (1 + 0.0004 * (c.tec.lv.ind - 2) + 0.0003 * (c.sim!.skills.humanCapital - 40) + (a.indAnalytics.specialization > 0.55 ? 0.0008 : 0)), 30, 320);
  // IND-FE11: وابستگی وارداتی ورودی‌های حیاتی
  const critInputs = ["tech", "rare_earth", "ore"];
  a.indAnalytics.importDependence = clamp(a.indAnalytics.importDependence + ((30 + (1 - d) * 30 - ((c.sim!.deposits.rare_earth?.proved ?? 0) > 2 ? 15 : 0) + critInputs.filter(k => (c.sim!.ops[k]?.output ?? 0) < 0.05).length * 14) - a.indAnalytics.importDependence) * 0.01, 8, 92);
  // IND-FE12: تخصیص غیرنظامی/نظامی
  const milShare = clamp(c.forces.procurement * 0.8 + (c.atWar.length ? 18 : 0), 4, 55);
  a.indAnalytics.civilMilRatio = 100 - milShare;
  // IND-FE13: شدت آلودگی — فناوری پاک می‌کاهد
  a.indAnalytics.pollutionIntensity = clamp(a.indAnalytics.pollutionIntensity * (1 - 0.0015 * c.tec.lv.ind) + (a.indOps.utilization > 85 ? 0.4 : 0), 5, 500);
  c.env.pollution = clamp(c.env.pollution + a.indAnalytics.pollutionIntensity * 0.00015 * (a.indOps.utilization / 100), 0, 100);
}

export function mkFactory(id: string, recipe: string, capacity: number): Factory {
  return { id, recipe, capacity, age: 0, tech: 45 + Math.random() * 25, status: "run", monthsLeft: 0, financed: 100 };
}

// ═══ TK003 — مسیرهای خطا ═══
export function indEdgeGuards(c: Country): void {
  const a = c.sim; if (!a) return;
  if (!Array.isArray(a.factories) || a.factories.length === 0) {
    a.factories = RECIPES.slice(0, 6).map((r, i) => ({ id: "F" + i, recipe: r.id, capacity: 10 + (i === 2 ? 8 : 0), age: 5 + i * 2, tech: 40 + i * 6, status: "run" as const, monthsLeft: 0, financed: 100 }));
  }
  for (const f of a.factories) {
    f.capacity = clamp(isFinite(f.capacity) ? f.capacity : 8, 0.5, 500);
    f.tech = clamp(f.tech, 5, 100);
    f.age = clamp(isFinite(f.age) ? f.age : 5, 0, 80);
    if (f.status === "build" && (!isFinite(f.monthsLeft) || f.monthsLeft > 120)) f.monthsLeft = 12;
    if (f.status !== "build" && f.status !== "run" && f.status !== "idle" && f.status !== "stopped") f.status = "run";
  }
  if (a.factories.length > 40) a.factories.length = 40; // سقف ردیابی
  a.indOps.oee = clamp(a.indOps.oee, 5, 95);
  a.indOps.utilization = clamp(a.indOps.utilization, 3, 99.5);
  a.indOps.inputCoverage = clamp(a.indOps.inputCoverage, 3, 100);
  a.indOps.stoppageMonths = clamp(a.indOps.stoppageMonths, 0, 240);
  a.indOps.restartCost = clamp(a.indOps.restartCost || 6, 1, 25);
  if (!["none", "input", "power", "labor", "finance", "maintenance"].includes(a.indOps.stoppageCause)) a.indOps.stoppageCause = "none";
  a.indAnalytics.specialization = clamp(a.indAnalytics.specialization || 0.3, 0.05, 1);
  a.indAnalytics.importDependence = clamp(a.indAnalytics.importDependence, 5, 95);
  a.indAnalytics.civilMilRatio = clamp(a.indAnalytics.civilMilRatio, 40, 99);
  a.indAnalytics.productivityIdx = clamp(isFinite(a.indAnalytics.productivityIdx) ? a.indAnalytics.productivityIdx : 100, 20, 350);
  for (const p of a.projects) { p.cost = Math.max(0.01, p.cost); p.monthsLeft = clamp(p.monthsLeft, 0, 120); p.funded = clamp(p.funded, 0, 100); p.overrun = clamp(p.overrun, 0, 90); }
}

// ═══ TK004 — AI: سرمایه‌گذاری صنعتی ═══
export function indAiDecide(s: GameState, c: Country): void {
  const a = c.sim; if (!a) return;
  const gdp = gdpB(c);
  // کشورهای با فضا → پروژهٔ جدید صنعتی
  if (a.projects.length < 3 && c.treasury > gdp * 0.05 && nextRand(s) < 0.05) {
    const rec = RECIPES[Math.floor(nextRand(s) * RECIPES.length)];
    const cost = gdp * (0.008 + nextRand(s) * 0.02);
    a.projects.push({ id: s.nextId++, name: rec.nameFa, kind: rec.id === "ELEC" ? "energy" : "factory", cost, monthsLeft: rec.buildMonths, funded: 0, overrun: 0 });
    c.treasury -= cost * 0.15;
  }
  // جنگ → تخصیص دفاعی
  if (c.atWar.length && a.indAnalytics.civilMilRatio < 80) a.indAnalytics.civilMilRatio += 0.5;
  // وابستگی بالا → جایگزینی واردات
  if (a.indAnalytics.importDependence > 70 && c.tec.funding < 4) c.tec.funding = clamp(c.tec.funding + 0.07, 0.5, 9);
}

// ═══ TK005 — فید UI ═══
export function indFeed(c: Country): FeedSection[] {
  const a = c.sim; if (!a) return [];
  const running = a.factories.filter(f => f.status === "run").length;
  const stopped = a.factories.filter(f => f.status === "stopped").length;
  const rows = a.factories.slice(0, 8).map(f => ({
    k: recipeById(f.recipe)?.nameFa ?? f.recipe,
    v: `${f.capacity.toFixed(0)} ظرفیت · ${f.status === "run" ? "فعال" : f.status === "idle" ? "نیمه‌تعطیل" : f.status === "build" ? "در ساخت (" + f.monthsLeft + " ماه)" : "متوقف"} · فناوری ${f.tech.toFixed(0)}`,
    tone: (f.status === "run" ? "good" : f.status === "idle" ? "warn" : "bad") as "good" | "warn" | "bad",
  }));
  return [
    { title: "خطوط تولید", rows },
    {
      title: "عملیات",
      rows: [
        { k: "کارایی کلی تجهیزات (OEE)", v: a.indOps.oee.toFixed(0) + "/۱۰۰", tone: a.indOps.oee < 45 ? "bad" : "good" },
        { k: "کارکرد ظرفیت", v: a.indOps.utilization.toFixed(0) + "٪", tone: a.indOps.utilization < 55 ? "bad" : "good" },
        { k: "گلوگاه اصلی", v: a.indOps.bottleneckChain ? (recipeById(a.indOps.bottleneckChain)?.nameFa ?? a.indOps.bottleneckChain) : "—", tone: a.indOps.bottleneckChain ? "warn" : "good" },
        { k: "پوشش ورودی", v: a.indOps.inputCoverage.toFixed(0) + "٪", tone: a.indOps.inputCoverage < 50 ? "bad" : "good" },
        { k: "ماه‌های توقف تجمعی", v: a.indOps.stoppageMonths.toFixed(0), tone: a.indOps.stoppageMonths > 10 ? "bad" : "neutral" },
        { k: `کارخانه‌ها: ${running} فعال / ${stopped} متوقف`, v: "—", tone: stopped > running ? "bad" : "good" },
      ],
    },
    {
      title: "تحلیل راهبردی",
      rows: [
        { k: "شاخص تمرکز (HHI)", v: a.indAnalytics.specialization.toFixed(2), tone: "neutral" },
        { k: "وابستگی وارداتی ورودی", v: a.indAnalytics.importDependence.toFixed(0) + "٪", tone: a.indAnalytics.importDependence > 65 ? "bad" : "good" },
        { k: "سهم غیرنظامی تولید", v: a.indAnalytics.civilMilRatio.toFixed(0) + "٪", tone: a.indAnalytics.civilMilRatio < 70 ? "warn" : "good" },
        { k: "شاخص بهره‌وری", v: a.indAnalytics.productivityIdx.toFixed(0), tone: a.indAnalytics.productivityIdx > 120 ? "good" : "neutral" },
        { k: "شدت آلودگی صنعتی", v: a.indAnalytics.pollutionIntensity.toFixed(0) + " tCO₂/$M", tone: a.indAnalytics.pollutionIntensity > 250 ? "bad" : "good" },
        { k: "پروژه‌های جاری", v: a.projects.length ? a.projects.map(p => p.name + " (" + p.monthsLeft + "م)").join("، ") : "—", tone: "neutral" },
      ],
    },
  ];
}
