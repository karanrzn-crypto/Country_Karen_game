// ─── WAR2: جنگ دوبعدی عمیق — ۱۷ ویژگی WBS (WAR-FE01..FE17) ──────────────────
// این ماژول مکمل حلقهٔ کم‌عمق military.ts است: رزولوشن نبرد، محاصره، اشغال،
// چریکی و سیگنال‌های صلح اینجا عمیق می‌شوند. حذف/تسویهٔ جنگ ONLY با settleWar
// موتور انجام می‌شود؛ ما فقط peaceOffer و فیلدهای سند را مقداردهی می‌کنیم.
// قطعیت: تصادف فقط با nextRand(s) (در زنجیرهٔ Monthly/AiDecide) یا rng در init.
import type { Country, GameState, War, Front, Province } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";

// ═══ ثابت‌های مدل (WAR-FE03/FE06) ═══
const TERRAIN_COST: Record<Province["terrain"], number> = { mountain: 2.4, forest: 1.6, desert: 1.4, plain: 1.0, coast: 1.2 };
const TERRAIN_FA: Record<Province["terrain"], string> = { mountain: "کوهستانی", forest: "جنگلی", desert: "بیابانی", plain: "جلگه‌ای", coast: "ساحلی" };
const DOCTRINE_OFF: Record<Country["forces"]["doctrine"], number> = { mass: 1.1, tech: 1.0, defense: 0.85, naval: 0.9 };
const DOCTRINE_DEF: Record<Country["forces"]["doctrine"], number> = { mass: 0.95, tech: 1.0, defense: 1.25, naval: 0.95 };
const POSTURE_FA: Record<string, string> = { offensive: "تهاجمی", defend: "دفاعی", withdraw: "عقب‌نشینی", hold: "نگهداری خط", reallocate: "بازآرایی" };
const PHASE_FA: Record<string, string> = { cold: "سرد", crisis: "بحران", limited: "محدود", total: "فراگیر", ceasefire: "آتش‌بس", settlement: "توافق" };

// ═══ انواع دادهٔ ماژول ═══
export interface WarOrder { kind: "offensive" | "defend" | "withdraw" | "reallocate" | "blockade"; monthsLeft: number; fidelity: number; } // صف فرمان عمیق (WAR-FE04)
export interface WarBook {
  aIso: string; bIso: string; nameA: string; nameB: string; // طرفین برای فید
  phase: "cold" | "crisis" | "limited" | "total" | "ceasefire" | "settlement"; // چرخهٔ حیات (WAR-FE01)
  phaseMonths: number;         // ماه‌های سپری‌شده در فاز فعلی
  posture: "offensive" | "defend" | "withdraw" | "hold" | "reallocate"; // فرمان اجراشده (WAR-FE04)
  powA: number; powB: number;  // اسرای جنگی هر طرف (هزار نفر) — تبادل پس از صلح (WAR-FE08)
  collab: Record<string, number>; // سطح همکاری استان اشغالی ۰..۱۰۰ (WAR-FE10)
  damage: Record<string, number>; // خسارت انباشتهٔ استان (میلیارد $) — (WAR-FE12)
  airSup: number;              // برتری هوایی مهاجم −۱۰۰..۱۰۰ (WAR-FE15/17)
  seaSup: number;              // برتری دریایی مهاجم −۱۰۰..۱۰۰ (WAR-FE15/17)
  supA: number; supB: number;  // نسبت تدارکات هر طرف ۰..۱ (WAR-FE06)
  peaceProb: number;           // احتمال پذیرش صلح ۰..۱۰۰ (WAR-FE01/13)
  intensity: number;           // شدت نبرد ماه جاری ۰..۱٫۵ (WAR-FE07)
  orders: WarOrder[];          // صف فرمان با تأخیر ۱..۳ ماهه (WAR-FE04/16)
  pockets: string[];           // استان‌های محاصره‌شده (WAR-FE09)
  lastTick: number;            // قفل ضد پردازش دوباره در همان ماه
  months: number;              // آینهٔ عمر جنگ برای فید
}

export interface War2State {
  wars: Record<string, WarBook>; // کلید «a-b» → دفتر جنگ
  tick: number;                 // شمارش فراخوانی ماهانه (قفل idempotent)
  protestRisk: number;          // ریسک اعتراض ضدجنگ در خانه ۰..۱۰۰ (WAR-FE14)
  vetCost: number;              // هزینهٔ سالانهٔ جانبازان معلول (میلیارد $) (WAR-FE08)
  coupRisk: number;             // ریسک کودتا ۰..۱۰۰ (WAR-FE16)
  orderDelay: number;           // تأخیر متوسط فرماندهی (ماه) (WAR-FE16)
  unitMoves: number;            // جابه‌جایی تیپ‌ها در ماه (آمار WAR-FE02)
  encirclements: number;        // شمار محاصره‌های رخ‌داده (WAR-FE09)
  reconCost: number;            // هزینهٔ بازسازی باقی‌مانده (میلیارد $) (WAR-FE12)
  ownCas: number;               // تلفات تجمعی کشور (هزار) (WAR-FE08)
  occCount: number;             // شمار استان‌های تحت اشغالِ این کشور (WAR-FE10)
  insAvg: number;               // میانگین چریکی استان‌های اشغالی ۰..۱۰۰ (WAR-FE11)
}

// ═══ مقداردهی اولیه (TK001) ═══
export function initWar2(c: Country, rng: () => number): War2State {
  return {
    wars: {},
    tick: 0,
    protestRisk: clamp(8 + rng() * 12, 0, 100),
    vetCost: 0,
    coupRisk: clamp(55 - c.pol.militaryLoyalty * 0.4 + rng() * 10, 0, 100),
    orderDelay: clamp(3 - c.forces.commanders / 50, 1, 3),
    unitMoves: 0,
    encirclements: 0,
    reconCost: 0,
    ownCas: 0,
    occCount: 0,
    insAvg: 0,
  };
}

// ═══ توابع کمکی ═══
const warKey = (w: War) => w.a + "-" + w.b;
const distKm = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => {
  const dx = (a.lon - b.lon) * 111 * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  const dy = (a.lat - b.lat) * 111;
  return Math.hypot(dx, dy);
};
function freshBook(s: GameState, w: War): WarBook {
  const A = s.countries[w.a], B = s.countries[w.b];
  return {
    aIso: w.a, bIso: w.b, nameA: A?.name ?? w.a, nameB: B?.name ?? w.b,
    phase: w.months < 2 ? "crisis" : "limited", phaseMonths: 0,
    posture: "hold", powA: 0, powB: 0, collab: {}, damage: {},
    airSup: 0, seaSup: 0, supA: 0.8, supB: 0.8, peaceProb: 0, intensity: 1,
    orders: [], pockets: [], lastTick: -1, months: w.months,
  };
}
function bookFor(s: GameState, st: War2State, w: War): WarBook {
  const k = warKey(w);
  let bk = st.wars[k];
  if (!bk || typeof bk !== "object") { bk = freshBook(s, w); st.wars[k] = bk; }
  return bk;
}
function avgInfra(s: GameState, c: Country): number {
  const provs = s.provinces[c.iso3];
  if (!provs || !provs.length) return clamp(c.inf * 6, 8, 92);
  return provs.reduce((a, p) => a + p.infra, 0) / provs.length;
}
// قدرت رزمی مؤثر (WAR-FE06): نیرو × آمادگی × تجهیزات × دکترین × زمین × تدارکات × فناوری
function combatPower(c: Country, committedPct: number, role: "off" | "def", terr: number, sup: number, mul: number): number {
  const f = c.forces;
  const committed = Math.max(0, c.army) * clamp(committedPct, 0, 100) / 100; // هزار نفر
  const base = committed * (0.45 + f.readiness / 180) * (0.55 + f.equipment / 160);
  const doctrine = role === "off" ? DOCTRINE_OFF[f.doctrine] : DOCTRINE_DEF[f.doctrine];
  const terrMul = role === "off" ? 1 / terr : 0.6 + 0.5 / terr; // مدافع از زمین سود می‌برد
  const techMul = 1 + (c.tec.lv.mil - 3) * 0.05;
  return Math.max(0.01, base * doctrine * terrMul * (0.35 + 0.65 * clamp(sup, 0, 1)) * techMul * mul);
}
function localPower(c: Country): number {
  const f = c.forces;
  return Math.max(0.01, c.army * (0.5 + f.readiness / 200) * (0.6 + f.equipment / 180) * (1 + (c.tec.lv.mil - 3) * 0.05) * (f.doctrine === "mass" ? 1.1 : 1));
}

// ═══ TK002 — حلقهٔ ماهانه ═══
export function war2Monthly(s: GameState, c: Country, st: War2State): void {
  st.tick += 1;
  // ── الف) پاک‌سازی جنگ‌های ناپدیدشده (تسویه توسط موتور): تبادل اسرا + جمع‌بندی خسارت (WAR-FE01/08/12)
  for (const key of Object.keys(st.wars)) {
    const alive = s.wars.some(w => warKey(w) === key);
    if (alive) continue;
    const bk = st.wars[key];
    const A = s.countries[bk.aIso], B = s.countries[bk.bIso];
    if (A) A.army = Math.max(1, A.army + bk.powA * 0.55); // بازگشت اسرا به خدمت (WAR-FE08)
    if (B) B.army = Math.max(1, B.army + bk.powB * 0.55);
    st.vetCost += (bk.powA + bk.powB) * 0.01; // جانبازان معلول → هزینهٔ اجتماعی پایدار (WAR-FE08)
    const dmgTotal = Object.values(bk.damage).reduce((a, b) => a + (isFinite(b) ? b : 0), 0);
    st.reconCost += dmgTotal * 0.25; // سهم اشغالگر از بازسازی (WAR-FE12)
    delete st.wars[key];
  }
  // ── ب) گذر عمیق جهانی: هر جنگ فقط یک‌بار در ماه، از دید مهاجم (idempotent با قفل تیک)
  for (const w of s.wars) {
    const iAmA = w.a === c.iso3;
    const iAmB = w.b === c.iso3;
    if (!iAmA && !(iAmB && !s.countries[w.a])) continue; // معمولاً مهاجم؛ مدافع فقط اگر مهاجم حذف شده
    const bk = bookFor(s, st, w);
    if (bk.lastTick === st.tick) continue;
    bk.lastTick = st.tick;
    deepResolve(s, w, st, bk);
  }
  // ── ج) گذر داخلی کشور: اشغال، چریکی، خستگی، بازسازی (WAR-FE10/11/12/14/16)
  domesticFront(s, c, st);
}

// ═══ رزولوشن عمیق هر جنگ (از دید مهاجم a) ═══
function deepResolve(s: GameState, w: War, st: War2State, bk: WarBook): void {
  const A = s.countries[w.a], B = s.countries[w.b];
  if (!A || !B) return;
  const provsB = s.provinces[w.b] ?? [];
  const provsA = s.provinces[w.a] ?? [];
  bk.phaseMonths += 1; bk.months = w.months;

  // ── WAR-FE01: ماشین حالت چرخهٔ حیات conflict: crisis→limited→total→ceasefire→settlement
  if (bk.phase === "cold") { bk.phase = "crisis"; bk.phaseMonths = 0; }
  if (bk.phase === "crisis" && bk.phaseMonths > 2) { bk.phase = "limited"; bk.phaseMonths = 0; }
  if ((bk.phase === "limited" || bk.phase === "crisis") && w.aims === "total" && bk.phaseMonths > 3) { bk.phase = "total"; bk.phaseMonths = 0; }
  if (bk.phase === "total" && w.aims !== "total") { bk.phase = "limited"; bk.phaseMonths = 0; }
  if (bk.phase === "ceasefire" && bk.phaseMonths > 6) { bk.phase = "settlement"; bk.phaseMonths = 0; }
  if (bk.phase === "settlement") { w.peaceOffer = w.peaceOffer ?? { from: w.score >= 0 ? "b" : "a", reparations: 0 }; }

  // ── WAR-FE03: فصل و زمین — هزینهٔ حرکت و ضریب عملیات
  const m = s.monthCount % 12;
  const north = A.region !== "SA" && A.region !== "OC";
  const winter = north ? (m === 11 || m <= 1) : (m >= 5 && m <= 7);
  const mud = north ? (m === 2 || m === 3) : (m === 9 || m === 10);
  const seasonOf = (p: Province) => 1 + (winter ? (p.terrain === "mountain" ? 0.5 : 0.3) : 0) + (mud && (p.terrain === "plain" || p.terrain === "forest") ? 0.25 : 0);

  // ── WAR-FE04/16: صف فرمان عمیق با تأخیر ۱..۳ ماهه و صداقت اجرا (کیفیت فرماندهی)
  st.orderDelay = clamp(3 - A.forces.commanders / 50, 1, 3);
  for (let i = bk.orders.length - 1; i >= 0; i--) {
    const o = bk.orders[i];
    o.monthsLeft -= 1;
    if (o.monthsLeft <= 0) {
      const fid = clamp(o.fidelity, 0.3, 1); // صداقت اجرای فرماندهان محلی (WAR-FE16)
      if (o.kind === "blockade") {
        if (bk.seaSup > 20 && !w.orderQueue.some(q => q.kind === "blockade")) w.orderQueue.push({ kind: "blockade", arg: bk.seaSup > 60 ? 2 : 1, monthsLeft: 1 });
      } else if (nextRand(s) < 0.25 + fid * 0.7) {
        bk.posture = o.kind === "reallocate" ? "reallocate" : o.kind; // اجرای موفق فرمان
      }
      bk.orders.splice(i, 1);
    }
  }

  // ── WAR-FE15/17: جبهه‌های چندگانه + عملیات ترکیبی هوایی/دریایی
  const airPow = (x: Country) => x.forces.air * (0.5 + x.forces.readiness / 200) * (0.6 + x.forces.equipment / 180) * (x.forces.doctrine === "tech" ? 1.15 : 1);
  const seaPow = (x: Country) => x.forces.navy * (0.5 + x.forces.readiness / 220) * (0.6 + x.forces.equipment / 190) * (x.forces.doctrine === "naval" ? 1.3 : 1);
  const apA = airPow(A), apB = airPow(B);
  bk.airSup = clamp((apA - apB) / Math.max(apA + apB, 0.01) * 130, -100, 100);
  const spA = seaPow(A), spB = seaPow(B);
  bk.seaSup = clamp((spA - spB) / Math.max(spA + spB, 0.01) * 130, -100, 100);
  const airMulA = clamp(1.05 + bk.airSup / 500, 0.85, 1.25); // برتری هوایی ۰٫۸۵..۱٫۲۵ (WAR-FE17)
  const airMulB = clamp(1.05 - bk.airSup / 500, 0.85, 1.25);
  // شمار جبهه‌های جغرافیایی مجزا (خوشه‌های مجاورت) → theaters (WAR-FE15)
  if (w.fronts.length > 0) {
    const fp = w.fronts.map(f => provsB.find(p => p.id === f.prov)).filter((p): p is Province => !!p);
    const clusters: Province[][] = [];
    for (const p of fp) {
      const hit = clusters.find(cl => cl.some(q => distKm(q, p) < 700));
      if (hit) hit.push(p); else clusters.push([p]);
    }
    w.theaters = clamp(clusters.length, 1, 4);
  }
  const theaterPenalty = 1 - Math.min(0.25, (w.theaters - 1) * 0.11); // پراکندگی نیرو (WAR-FE15)

  // ── WAR-FE06: نسبت تدارکات هر طرف (بلوکاژ دریایی تدارکات مدافع را می‌بُرد)
  bk.supA = clamp(0.45 + A.forces.depots / 220 + avgInfra(s, A) / 500 - (w.theaters - 1) * 0.05, 0.05, 1);
  bk.supB = clamp(0.5 + B.forces.depots / 220 + avgInfra(s, B) / 500 - w.blockade * 0.13, 0.05, 1);

  // ── شدت نبرد: فاز + اهداف + فرمان (WAR-FE07)
  bk.intensity = clamp(
    (bk.phase === "ceasefire" || bk.phase === "settlement" ? 0.25 : 1) *
    (w.aims === "total" ? 1.25 : 1) *
    (bk.posture === "offensive" ? 1.2 : bk.posture === "withdraw" ? 0.5 : 1) *
    (w.blockade === 2 ? 1.1 : 1), 0.1, 1.5);

  // ── WAR-FE05/06/07: حل نبرد برای هر جبهه (لانچستر + نویز تصادفی قطعی)
  for (const f of w.fronts) {
    const prov = provsB.find(p => p.id === f.prov);
    if (!prov) continue;
    if (prov.occupiedBy === w.a) { f.prog = clamp(f.prog, 75, 100); continue; }
    const terr = TERRAIN_COST[prov.terrain];
    const season = seasonOf(prov);
    const pA = combatPower(A, f.committedA, "off", terr, bk.supA, airMulA * theaterPenalty);
    const pB = combatPower(B, f.committedB, "def", terr, bk.supB, airMulB) * (0.7 + prov.infra / 180); // استحکامات (WAR-FE06)
    const noise = 0.78 + nextRand(s) * 0.44; // نویز عملیاتی (WAR-FE07)
    const push = ((pA - pB) / Math.max(pA + pB, 0.02)) * 15 * bk.intensity * noise / season;
    f.prog = clamp(f.prog + push, -100, 100);
    // تلفات لانچستری: نرخ تلفات هر طرف ∝ قدرت طرف مقابل (WAR-FE07)
    const engagedA = Math.max(0, A.army) * clamp(f.committedA, 0, 100) / 100;
    const engagedB = Math.max(0, B.army) * clamp(f.committedB, 0, 100) / 100;
    const casA = clamp((pB / Math.max(pA + pB, 0.02)) * engagedA * 0.026 * bk.intensity * noise, 0, engagedA * 0.25);
    const casB = clamp((pA / Math.max(pA + pB, 0.02)) * engagedB * 0.03 * bk.intensity * (0.78 + nextRand(s) * 0.44), 0, engagedB * 0.3);
    w.casA += casA; w.casB += casB; // تلفات تجمعی — فقط نافزایشی (WAR-FE08)
    A.army = Math.max(1, A.army - casA * 0.85); B.army = Math.max(1, B.army - casB * 0.85);
    bk.powA += casA * 0.16; bk.powB += casB * 0.18; // سهم اسارت (WAR-FE08)
    // خسارت زیرساخت و اقتصاد استان (WAR-FE12)
    const dmg = bk.intensity * (0.4 + Math.abs(push) / 14) * 0.9;
    prov.infra = clamp(prov.infra - dmg * 0.35, 0, 100);
    bk.damage[prov.id] = (bk.damage[prov.id] ?? 0) + dmg * prov.gdpShare * gdpB(B) * 0.004;
    // پیشروی/پس‌روی استانی (WAR-FE05)
    if (f.prog > 75) {
      prov.occupiedBy = w.a; prov.unrest = clamp(prov.unrest + 25, 0, 100); prov.insurgency = Math.max(prov.insurgency, 10);
      bk.collab[prov.id] = 15; w.score = clamp(w.score + 12, -100, 100);
    } else if (f.prog < -75 && prov.occupiedBy === w.a) {
      prov.occupiedBy = undefined; bk.collab[prov.id] = 0; w.score = clamp(w.score - 10, -100, 100);
    }
    w.score = clamp(w.score + push * 0.12, -100, 100);
  }

  // ── WAR-FE02: جابه‌جایی تیپ‌ها بین جبهه‌های مجاور (امتیاز حرکت ماهانه بر اساس زمین/فصل)
  if (w.fronts.length > 1) {
    const best = w.fronts.reduce((x, y) => (y.prog > x.prog ? y : x));
    const worst = w.fronts.reduce((x, y) => (y.prog < x.prog ? y : x));
    const pb = provsB.find(p => p.id === best.prov);
    const mp = pb ? 55 / (TERRAIN_COST[pb.terrain] * seasonOf(pb)) : 30; // امتیاز حرکت (WAR-FE02/03)
    const shift = clamp(mp * 0.16, 0.5, 8) * (bk.posture === "reallocate" ? 1.6 : 1);
    if (worst.committedA > 15 && best !== worst) {
      worst.committedA = clamp(worst.committedA - shift, 4, 100);
      best.committedA = clamp(best.committedA + shift, 4, 100);
      st.unitMoves += shift;
    }
    // مدافع نیز نیرو را به نقطهٔ فروپاشی می‌فرستد (بازتوزیع خودکار + فرمان realloc موتور)
    const hot = w.fronts.reduce((x, y) => (y.prog > x.prog ? y : x));
    const cold2 = w.fronts.reduce((x, y) => (y.prog < x.prog ? y : x));
    if (hot !== cold2 && cold2.committedB > 18) {
      const dshift = clamp(4 + mp * 0.08, 1, 7);
      cold2.committedB = clamp(cold2.committedB - dshift, 4, 100);
      hot.committedB = clamp(hot.committedB + dshift, 4, 100);
      st.unitMoves += dshift;
    }
  }
  if (bk.posture === "withdraw") for (const f of w.fronts) f.committedA = clamp(f.committedA * 0.9, 4, 100); // عقب‌نشینی (WAR-FE04)

  // ── WAR-FE09: محاصره و تسلیم نیروهای در گلوگاه (pocket) — قطع تدارکات
  for (const f of w.fronts) {
    const prov = provsB.find(p => p.id === f.prov);
    if (!prov || prov.occupiedBy === w.a || f.prog < 30) continue;
    if (bk.pockets.includes(prov.id)) continue;
    const nbrs = provsB.filter(q => q.id !== prov.id && distKm(q, prov) < 620);
    if (nbrs.length === 0) continue;
    if (nbrs.every(q => q.occupiedBy === w.a)) {
      bk.pockets.push(prov.id);
      const encircled = Math.max(0, B.army) * clamp(f.committedB, 0, 100) / 100;
      w.casB += encircled * 0.2; bk.powB += encircled * 0.55; // تسلیم بخش عمده (WAR-FE09)
      B.army = Math.max(1, B.army - encircled * 0.8);
      f.prog = clamp(f.prog + 25, -100, 100);
      w.score = clamp(w.score + 8, -100, 100);
      st.encirclements += 1;
    }
  }

  // ── WAR-FE14: خستگی جنگی — تلفات و فشار اقتصادی (مکمل موتور)
  const exUpA = clamp(0.25 + (w.casA / Math.max(A.army * 36, 50)) * 40 + (w.aims === "total" ? 0.25 : 0), 0.05, 2.2);
  const exUpB = clamp(0.3 + (w.casB / Math.max(B.army * 36, 50)) * 40 + (w.aims === "total" ? 0.2 : 0) + w.blockade * 0.15, 0.05, 2.4);
  w.exA = clamp(w.exA + exUpA * (bk.phase === "ceasefire" ? 0.3 : 1), 0, 100);
  w.exB = clamp(w.exB + exUpB * (bk.phase === "ceasefire" ? 0.3 : 1), 0, 100);
  A.treasury = Math.max(0, A.treasury - gdpB(A) * 0.0016); // هزینهٔ عمیق جنگ (مکمل موتور)
  B.treasury = Math.max(0, B.treasury - gdpB(B) * 0.0012);

  // ── WAR-FE13: احتمال صلح و پیشنهاد صلح (سیگنال برای settleWar موتور)
  bk.peaceProb = clamp(
    12 + Math.abs(w.score) * 0.42 + (w.exA + w.exB) * 0.36
    - (w.aims === "total" ? 16 : 0)
    - (A.nuclearArmed && B.nuclearArmed ? 8 : 0) // بازدارندگی هسته‌ای صلح را دشوارتر می‌کند
    + (bk.phase === "ceasefire" ? 15 : 0), 0, 95);
  if (!w.peaceOffer) {
    if (w.score > 40 && w.exB > 45) w.peaceOffer = { from: "b", reparations: gdpB(B) * 0.02 }; // بازندهٔ خسته غرامت می‌دهد
    else if (w.score < -40 && w.exA > 45) w.peaceOffer = { from: "a", reparations: gdpB(A) * 0.02 };
  }
  if (bk.peaceProb > 72 && Math.abs(w.score) < 70 && (w.exA > 45 || w.exB > 45) && bk.phase !== "ceasefire") { bk.phase = "ceasefire"; bk.phaseMonths = 0; }
}

// ═══ گذر داخلی کشور c: اشغال/چریکی/خانهٔ جبهه (WAR-FE08/10/11/12/14/16) ═══
function domesticFront(s: GameState, c: Country, st: War2State): void {
  const atWar = c.atWar.length > 0;
  let occByMe = 0, insSum = 0, insCnt = 0;

  // ── WAR-FE10/11: استان‌های c — اشغال‌شده: چریکی و خرابکاری / آزاد: آرامش
  const provs = s.provinces[c.iso3];
  if (provs) for (const p of provs) {
    if (p.occupiedBy && p.occupiedBy !== c.iso3) {
      const refuge = TERRAIN_COST[p.terrain] >= 1.6 ? 1.35 : 1; // کوه/جنگل پناهگاه چریک (WAR-FE03/11)
      p.insurgency = clamp(p.insurgency + (1.1 + p.unrest / 45) * refuge - 0.4, 0, 100);
      p.unrest = clamp(p.unrest + 1.4, 0, 100);
      p.infra = clamp(p.infra - p.insurgency * 0.018, 0, 100); // خرابکاری زیرساخت (WAR-FE11/12)
      const occ = s.countries[p.occupiedBy];
      if (occ) { // فرسایش اشغالگر (WAR-FE11)
        occ.army = Math.max(1, occ.army - p.insurgency * 0.007);
        occ.forces.readiness = clamp(occ.forces.readiness - p.insurgency * 0.004, 0, 100);
      }
      insSum += p.insurgency; insCnt += 1;
    } else if (p.insurgency > 0) {
      p.insurgency = clamp(p.insurgency - (atWar ? 0.8 : 2.0), 0, 100);
    }
  }

  // ── WAR-FE10: حکمرانی اشغالگری — پادگان، همکاری، بهره‌کشی (استان‌های اشغال‌شده توسط c)
  for (const foeIso of c.atWar) {
    const eps = s.provinces[foeIso];
    const war = s.wars.find(x => (x.a === c.iso3 && x.b === foeIso) || (x.b === c.iso3 && x.a === foeIso));
    if (!eps || !war) continue;
    const bk = bookFor(s, st, war);
    for (const p of eps) {
      if (p.occupiedBy !== c.iso3) continue;
      occByMe += 1;
      const need = Math.max(0.1, p.pop * 12); // نیاز پادگان: ۱۲هزار نفر به ازای هر میلیون جمعیت (WAR-FE10)
      const avail = Math.max(0, c.army) * 0.25;
      const deficit = clamp(1 - avail / need, 0, 1);
      const collab = bk.collab[p.id] ?? 15;
      p.unrest = clamp(p.unrest + deficit * 2.2 - collab * 0.02, 0, 100);
      bk.collab[p.id] = clamp(collab + (p.unrest < 40 ? 1.3 : -0.7), 0, 100);
      const foe = s.countries[foeIso];
      if (foe) c.treasury += p.gdpShare * gdpB(foe) * 0.0012 * (bk.collab[p.id] / 100); // غنیمت/بهره‌کشی جنگی
      insSum += p.insurgency; insCnt += 1;
    }
  }
  st.occCount = occByMe;
  st.insAvg = insCnt > 0 ? insSum / insCnt : 0;

  // ── WAR-FE14: خستگی داخلی، حمایت مردمی و ریسک اعتراض ضدجنگ
  const myWars = s.wars.filter(x => x.a === c.iso3 || x.b === c.iso3);
  const avgEx = myWars.length ? myWars.reduce((a, w) => a + (w.a === c.iso3 ? w.exA : w.exB), 0) / myWars.length : 0;
  const casDelta = myWars.reduce((a, w) => a + (w.a === c.iso3 ? w.casA : w.casB), 0) - st.ownCas;
  st.ownCas += Math.max(0, casDelta);
  st.vetCost += Math.max(0, casDelta) * 0.02; // جانبازان معلول → هزینهٔ اجتماعی پایدار (WAR-FE08)
  c.treasury = Math.max(0, c.treasury - st.vetCost * 0.003);
  const protT = atWar ? clamp(10 + avgEx * 0.8 + st.ownCas / Math.max(c.army, 20) * 22 - c.approval * 0.15, 0, 100) : clamp(st.protestRisk - 3, 0, 100);
  st.protestRisk += (protT - st.protestRisk) * 0.12;
  if (st.protestRisk > 70) { // اعتراض ضدجنگ در خانه (WAR-FE14)
    c.pol.protestLevel = clamp(c.pol.protestLevel + 2, 0, 100);
    c.approval = clamp(c.approval - 0.8, 0, 100);
  }

  // ── WAR-FE16: اصطکاک فرماندهی و ریسک کودتا (ارتش تصفیه‌شده/ناراضی)
  st.coupRisk = clamp((55 - c.pol.militaryLoyalty) * 0.7 + (avgEx - 40) * 0.45 + (c.stability < 40 ? 10 : 0) - c.forces.commanders * 0.15, 0, 100);
  if (st.coupRisk > 75 && nextRand(s) < 0.02) { // تلاش کودتا: بی‌ثباتی (سرنگونی واقعی با موتور سیاسی)
    c.stability = clamp(c.stability - 5, 0, 100);
    c.pol.protestLevel = clamp(c.pol.protestLevel + 8, 0, 100);
  }

  // ── WAR-FE12: بازسازی پس از جنگ — زیرساخت و کاهش هزینهٔ باقی‌مانده
  if (!atWar && provs) {
    let repaired = 0;
    for (const p of provs) {
      if (p.insurgency > 4 || (p.infra < 60 && st.reconCost > 0)) {
        p.infra = clamp(p.infra + 0.65, 0, 100); // مرمت ماهانه
        p.insurgency = clamp(p.insurgency - 2, 0, 100);
        repaired += 0.02;
      }
    }
    st.reconCost = Math.max(0, st.reconCost - repaired - (atWar ? 0 : 0.01));
  }
}

// ═══ TK003 — گاردهای مرزی ═══
export function war2EdgeGuards(st: War2State): void {
  st.tick = isFinite(st.tick) ? st.tick : 0;
  st.protestRisk = clamp(isFinite(st.protestRisk) ? st.protestRisk : 10, 0, 100);
  st.vetCost = clamp(isFinite(st.vetCost) ? st.vetCost : 0, 0, 500);
  st.coupRisk = clamp(isFinite(st.coupRisk) ? st.coupRisk : 10, 0, 100);
  st.orderDelay = clamp(isFinite(st.orderDelay) ? st.orderDelay : 2, 1, 3);
  st.unitMoves = isFinite(st.unitMoves) ? Math.max(0, st.unitMoves) : 0;
  st.encirclements = isFinite(st.encirclements) ? Math.max(0, st.encirclements) : 0;
  st.reconCost = clamp(isFinite(st.reconCost) ? st.reconCost : 0, 0, 2000);
  st.ownCas = isFinite(st.ownCas) ? Math.max(0, st.ownCas) : 0;
  st.occCount = isFinite(st.occCount) ? Math.max(0, st.occCount) : 0;
  st.insAvg = clamp(isFinite(st.insAvg) ? st.insAvg : 0, 0, 100);
  const keys = Object.keys(st.wars);
  if (keys.length > 8) for (const k of keys.slice(0, keys.length - 8)) delete st.wars[k]; // سقف دفاتر
  for (const k of Object.keys(st.wars)) {
    const bk = st.wars[k];
    if (!bk || typeof bk !== "object") { delete st.wars[k]; continue; }
    bk.phaseMonths = clamp(isFinite(bk.phaseMonths) ? bk.phaseMonths : 0, 0, 600);
    bk.powA = clamp(isFinite(bk.powA) ? bk.powA : 0, 0, 5000);
    bk.powB = clamp(isFinite(bk.powB) ? bk.powB : 0, 0, 5000);
    bk.airSup = clamp(isFinite(bk.airSup) ? bk.airSup : 0, -100, 100);
    bk.seaSup = clamp(isFinite(bk.seaSup) ? bk.seaSup : 0, -100, 100);
    bk.supA = clamp(isFinite(bk.supA) ? bk.supA : 0.8, 0, 1);
    bk.supB = clamp(isFinite(bk.supB) ? bk.supB : 0.8, 0, 1);
    bk.peaceProb = clamp(isFinite(bk.peaceProb) ? bk.peaceProb : 0, 0, 100);
    bk.intensity = clamp(isFinite(bk.intensity) ? bk.intensity : 1, 0, 1.5);
    if (!Array.isArray(bk.orders)) bk.orders = [];
    if (bk.orders.length > 6) bk.orders = bk.orders.slice(-6);
    for (const o of bk.orders) { o.monthsLeft = clamp(isFinite(o.monthsLeft) ? o.monthsLeft : 1, 0, 6); o.fidelity = clamp(isFinite(o.fidelity) ? o.fidelity : 0.6, 0.2, 1); }
    if (!Array.isArray(bk.pockets)) bk.pockets = [];
    if (!["cold", "crisis", "limited", "total", "ceasefire", "settlement"].includes(bk.phase)) bk.phase = "limited";
    if (!["offensive", "defend", "withdraw", "hold", "reallocate"].includes(bk.posture)) bk.posture = "hold";
    for (const pk of Object.keys(bk.collab)) bk.collab[pk] = clamp(isFinite(bk.collab[pk]) ? bk.collab[pk] : 15, 0, 100);
    for (const dk of Object.keys(bk.damage)) bk.damage[dk] = clamp(isFinite(bk.damage[dk]) ? bk.damage[dk] : 0, 0, 500);
    bk.months = clamp(isFinite(bk.months) ? bk.months : 0, 0, 600);
  }
}

// ═══ TK004 — تصمیم‌های AI کشوری ═══
export function war2AiDecide(s: GameState, c: Country, st: War2State): void {
  if (c.iso3 === s.playerIso) return;
  const pushOrder = (bk: WarBook, kind: WarOrder["kind"]) => {
    if (bk.orders.length >= 3 || bk.orders.some(o => o.kind === kind)) return;
    bk.orders.push({ kind, monthsLeft: Math.round(clamp(3 - c.forces.commanders / 50, 1, 3)), fidelity: clamp(c.forces.commanders / 100, 0.3, 1) });
  };
  for (const w of s.wars) {
    const isA = w.a === c.iso3, isB = w.b === c.iso3;
    if (!isA && !isB) continue;
    const bk = bookFor(s, st, w);
    const foe = s.countries[isA ? w.b : w.a];
    if (!foe) continue;
    const myP = localPower(c), foeP = localPower(foe);
    if (isA) {
      // انتخاب فرمان عملیاتی بر اساس نسبت قدرت و شخصیت (WAR-FE04/13)
      if (myP > foeP * 1.15 && c.personality.aggression > 0.45 && bk.phase !== "ceasefire") pushOrder(bk, "offensive");
      else if (foeP > myP * 1.3 && bk.phaseMonths > 3) pushOrder(bk, "defend");
      if (w.exA > 55 && w.score < 12) pushOrder(bk, "withdraw");
      if (w.fronts.length > 2) pushOrder(bk, "reallocate");
      // بلوکاژ دریایی با برتری دریایی (WAR-FE15/17) — از صف رسمی موتور
      if (bk.seaSup > 30 && w.blockade === 0 && !w.orderQueue.some(o => o.kind === "blockade") && nextRand(s) < 0.15)
        w.orderQueue.push({ kind: "blockade", arg: bk.seaSup > 60 ? 2 : 1, monthsLeft: 2 });
      // تشدید اهداف جنگی محدود → فراگیر (WAR-FE13)
      if (w.score > 55 && w.aims === "limited" && c.personality.aggression > 0.7 && nextRand(s) < 0.08)
        w.orderQueue.push({ kind: "total", monthsLeft: 2 });
    } else if (w.fronts.length > 1 && !w.orderQueue.some(o => o.kind === "realloc") && nextRand(s) < 0.2) {
      w.orderQueue.push({ kind: "realloc", arg: 1, monthsLeft: 1 }); // بازآرایی دفاعی مدافع
    }
    // بسیج و خدمت اجباری در جنگ طولانی (MIL هم‌راستا)
    if (c.atWar.length && c.forces.mobilization < 70) c.forces.mobilization = clamp(c.forces.mobilization + 4, 0, 100);
    if (c.atWar.length && w.months > 8 && !c.forces.conscription) c.forces.conscription = true;
    // فشار برای صلح: طرف بازندهٔ خسته خستگی را تشدید می‌کند تا موتور تسویه کند (WAR-FE01/13)
    if (bk.peaceProb > 68 && ((isA && w.score < -25) || (isB && w.score > 25))) {
      if (isA) w.exA = clamp(w.exA + 1.5, 0, 100);
      else w.exB = clamp(w.exB + 1.5, 0, 100);
    }
  }
  // کتاب «سرد» برای رقابت‌های شدید بی‌جنگ (WAR-FE01)
  if (Object.keys(st.wars).length < 6 && nextRand(s) < 0.04) {
    for (const o of Object.values(s.countries)) {
      if (o.iso3 === c.iso3) continue;
      const rel = c.rel[o.iso3] ?? 0;
      if (rel < -75 && !s.wars.some(x => (x.a === c.iso3 && x.b === o.iso3) || (x.b === c.iso3 && x.a === o.iso3))) {
        const k = c.iso3 + "-" + o.iso3;
        if (!st.wars[k]) {
          const bk = freshBook(s, { a: c.iso3, b: o.iso3 } as War);
          bk.phase = "cold"; st.wars[k] = bk;
        }
        break;
      }
    }
  }
}

// ═══ TK005 — فید UI ═══
export function war2Feed(c: Country, st: War2State): FeedSection[] {
  const f1 = (x: number) => x.toFixed(1);
  const wars: FeedSection["rows"] = [];
  for (const k of Object.keys(st.wars)) {
    const bk = st.wars[k];
    if (bk.aIso !== c.iso3 && bk.bIso !== c.iso3) continue;
    wars.push({
      k: `${bk.nameA} – ${bk.nameB}`,
      v: `فاز ${PHASE_FA[bk.phase]} · ${bk.months} ماه · احتمال صلح ${bk.peaceProb.toFixed(0)}٪`,
      tone: bk.phase === "ceasefire" || bk.phase === "settlement" ? "good" : bk.phase === "total" ? "bad" : "warn",
      hint: `برتری هوایی ${bk.airSup.toFixed(0)} · دریایی ${bk.seaSup.toFixed(0)} · تدارکات ${f1(bk.supA)}/${f1(bk.supB)}`,
    });
  }
  if (wars.length === 0) wars.push({ k: "جنگ فعال", v: "در حالت صلح", tone: "good" });
  return [
    { title: "جنگ‌های فعال", rows: wars },
    {
      title: "فرماندهی و عملیات",
      rows: [
        { k: "وضعیت عملیاتی", v: POSTURE_FA[st.wars[Object.keys(st.wars).find(k => st.wars[k].aIso === c.iso3) ?? ""]?.posture ?? "hold"], tone: "neutral" },
        { k: "تأخیر فرمان", v: f1(st.orderDelay) + " ماه", tone: st.orderDelay > 2 ? "bad" : "good" },
        { k: "جابه‌جایی تیپ‌ها (ماه)", v: st.unitMoves.toFixed(0) + " یونیت", tone: "neutral" },
        { k: "محاصره‌های انجام‌شده", v: st.encirclements.toFixed(0), tone: st.encirclements > 0 ? "warn" : "neutral" },
        { k: "ریسک کودتا", v: st.coupRisk.toFixed(0) + "/۱۰۰", tone: st.coupRisk > 60 ? "bad" : st.coupRisk > 35 ? "warn" : "good" },
      ],
    },
    {
      title: "اشغال و مقاومت",
      rows: [
        { k: "استان‌های تحت اشغال ما", v: st.occCount.toFixed(0), tone: st.occCount > 0 ? "warn" : "neutral" },
        { k: "میانگین چریکی مناطق اشغالی", v: st.insAvg.toFixed(0) + "/۱۰۰", tone: st.insAvg > 50 ? "bad" : st.insAvg > 20 ? "warn" : "good" },
        { k: "اسرای در اختیار", v: f1(Object.values(st.wars).filter(b => b.aIso === c.iso3).reduce((a, b) => a + b.powB, 0)) + " هزار", tone: "neutral" },
        { k: "اسرای ما نزد دشمن", v: f1(Object.values(st.wars).filter(b => b.bIso === c.iso3).reduce((a, b) => a + b.powA, 0)) + " هزار", tone: "warn" },
      ],
    },
    {
      title: "خانه و جبههٔ داخلی",
      rows: [
        { k: "ریسک اعتراض ضدجنگ", v: st.protestRisk.toFixed(0) + "/۱۰۰", tone: st.protestRisk > 60 ? "bad" : st.protestRisk > 35 ? "warn" : "good" },
        { k: "تلفات تجمعی", v: st.ownCas.toFixed(0) + " هزار", tone: st.ownCas > 50 ? "bad" : "neutral" },
        { k: "هزینهٔ سالانهٔ جانبازان", v: st.vetCost.toFixed(2) + " میلیارد $", tone: st.vetCost > 2 ? "warn" : "neutral" },
        { k: "بدهی بازسازی", v: st.reconCost.toFixed(1) + " میلیارد $", tone: st.reconCost > 10 ? "bad" : "neutral" },
      ],
    },
  ];
}

// ═══ TK006 — تست‌های خودکار (بر روی نسخهٔ کلون‌شدهٔ GameState) ═══
interface TestRes { name: string; ok: boolean; detail?: string; }
function deepScan(x: unknown, path: string, errs: string[], depth = 0): void {
  if (depth > 7) return;
  if (typeof x === "number") { if (!isFinite(x)) errs.push(path); return; }
  if (x === null || x === undefined) return;
  if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 60); i++) deepScan(x[i], path + "[" + i + "]", errs, depth + 1); return; }
  if (typeof x === "object") for (const k of Object.keys(x as Record<string, unknown>)) deepScan((x as Record<string, unknown>)[k], path + "." + k, errs, depth + 1);
}
const cloneS = (s: GameState): GameState => JSON.parse(JSON.stringify(s)) as GameState;

export function war2Tests(s: GameState): TestRes[] {
  const out: TestRes[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  // صحنهٔ تست: کلون + جنگ اجباری IRQ→IRN روی استان واقعی مرزی جلگه‌ای (خوزستان‌مانند)
  const g = cloneS(s);
  for (let i = g.wars.length - 1; i >= 0; i--) if ((g.wars[i].a === "IRQ" && g.wars[i].b === "IRN") || (g.wars[i].a === "IRN" && g.wars[i].b === "IRQ")) g.wars.splice(i, 1);
  const irnP = (g.provinces.IRN ?? []).find(p => p.terrain === "plain") ?? (g.provinces.IRN ?? [])[0];
  g.wars.push({
    a: "IRQ", b: "IRN", score: 10, months: 0, casA: 0, casB: 0,
    fronts: [{ prov: irnP ? irnP.id : "IRN-THR", side: "a", prog: 5, committedA: 40, committedB: 35 }],
    exA: 0, exB: 0, aims: "limited", blockade: 0, orderQueue: [], theaters: 1,
  });
  if (!g.countries.IRQ.atWar.includes("IRN")) g.countries.IRQ.atWar.push("IRN");
  if (!g.countries.IRN.atWar.includes("IRQ")) g.countries.IRN.atWar.push("IRQ");
  // تقویت عراق برای سناریوی تهاجم تمام‌عیار (برتری قاطع زمینی/هوایی؛ تا مسیر اشغال/محاصره فعال شود)
  if (g.countries.IRQ) {
    g.countries.IRQ.army = Math.max(g.countries.IRQ.army, 1800);
    g.countries.IRQ.forces.doctrine = "mass";
    g.countries.IRQ.forces.readiness = 85;
    g.countries.IRQ.forces.equipment = 80;
    g.countries.IRQ.forces.air = 200;
    g.countries.IRQ.forces.navy = 100;
    g.countries.IRQ.tec.lv.mil = 8;
  }
  const states: Record<string, War2State> = {};
  for (const iso in g.countries) states[iso] = initWar2(g.countries[iso], () => nextRand(g));
  const casHist: { a: number; b: number }[] = [];
  const occSnap: { iso: string; occ: string; score: number }[] = [];
  for (let m = 0; m < 36; m++) {
    g.monthCount += 1;
    for (const iso in g.countries) {
      const c = g.countries[iso];
      war2Monthly(g, c, states[iso]); war2EdgeGuards(states[iso]);
      if (iso !== g.playerIso) war2AiDecide(g, c, states[iso]);
    }
    const w = g.wars.find(x => x.a === "IRQ" && x.b === "IRN");
    if (w) { casHist.push({ a: w.casA, b: w.casB }); for (const p of g.provinces.IRN ?? []) if (p.occupiedBy) occSnap.push({ iso: p.iso, occ: p.occupiedBy, score: w.score }); }
  }
  const w = g.wars.find(x => x.a === "IRQ" && x.b === "IRN");

  // ۱) فیلدهای سند جنگ در محدودهٔ مجاز
  try {
    let ok = true, det = "";
    if (w) {
      ok = w.score >= -100 && w.score <= 100 && w.exA >= 0 && w.exA <= 100 && w.exB >= 0 && w.exB <= 100
        && w.casA >= 0 && w.casB >= 0 && [0, 1, 2].includes(w.blockade) && w.theaters >= 1 && w.theaters <= 4
        && w.fronts.every((f: Front) => f.prog >= -100 && f.prog <= 100 && f.committedA >= 0 && f.committedA <= 100 && f.committedB >= 0 && f.committedB <= 100);
      det = `score=${w.score.toFixed(1)} exA=${w.exA.toFixed(0)} exB=${w.exB.toFixed(0)} fronts=${w.fronts.length}`;
    } else det = "جنگ پیش از پایان توسط موتور تسویه شد (مجاز)";
    T("WAR: فیلدهای جنگ در محدودهٔ سند", ok, det);
  } catch (e) { T("WAR: فیلدهای جنگ در محدودهٔ سند", false, String(e)); }

  // ۲) تلفات یکنوا غیرنزولی
  try {
    let mono = true;
    for (let i = 1; i < casHist.length; i++) if (casHist[i].a < casHist[i - 1].a - 1e-9 || casHist[i].b < casHist[i - 1].b - 1e-9) mono = false;
    T("WAR: تلفات تجمعی غیرنزولی", mono && casHist.length > 0, `${casHist.length} ماه ثبت شد`);
  } catch (e) { T("WAR: تلفات تجمعی غیرنزولی", false, String(e)); }

  // ۳) اشغال فقط برای استان‌های طرف بازنده و توسط دشمنِ در حال جنگ
  try {
    let ok = true, det = "";
    for (const sn of occSnap) if (sn.occ !== "IRQ" || sn.iso !== "IRN" || sn.score <= 0) { ok = false; det = `iso=${sn.iso} occ=${sn.occ} score=${sn.score.toFixed(0)}`; }
    for (const iso in g.provinces) for (const p of g.provinces[iso]) {
      if (p.occupiedBy && (p.occupiedBy === p.iso || !g.countries[p.occupiedBy])) { ok = false; det = `استان ${p.id} اشغالگر نامعتبر ${p.occupiedBy}`; }
    }
    T("WAR: اشغال فقط توسط طرف برندهٔ در حال جنگ", ok, det || `${occSnap.length} رکورد اشغال بررسی شد`);
  } catch (e) { T("WAR: اشغال فقط توسط طرف برندهٔ در حال جنگ", false, String(e)); }

  // ۴) نسبت تدارکات و احتمال صلح در بازه
  try {
    let ok = true, det = "";
    for (const iso in states) for (const k in states[iso].wars) {
      const bk = states[iso].wars[k];
      if (bk.supA < 0 || bk.supA > 1 || bk.supB < 0 || bk.supB > 1 || bk.peaceProb < 0 || bk.peaceProb > 100) { ok = false; det = `${k}: supA=${bk.supA} peace=${bk.peaceProb}`; }
    }
    T("WAR: تدارکات در [۰،۱] و صلح در [۰،۱۰۰]", ok, det);
  } catch (e) { T("WAR: تدارکات در [۰،۱] و صلح در [۰،۱۰۰]", false, String(e)); }

  // ۵) پویانمایی عمیق بدون NaN/Inf
  try {
    const errs: string[] = [];
    for (const iso in states) deepScan(states[iso], "war2." + iso, errs);
    T("WAR: بدون NaN/Inf در کل وضعیت", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) { T("WAR: بدون NaN/Inf در کل وضعیت", false, String(e)); }

  // ۶) استان‌های ایران: ناآرامی/چریکی/زیرساخت در کران
  try {
    let ok = true, det = "";
    for (const p of g.provinces.IRN ?? []) {
      if (p.unrest < 0 || p.unrest > 100 || p.insurgency < 0 || p.insurgency > 100 || p.infra < 0 || p.infra > 100) { ok = false; det = `${p.id}: unrest=${p.unrest} ins=${p.insurgency} infra=${p.infra}`; }
    }
    T("WAR: کران‌های استانی (ناآرامی/چریکی/زیرساخت)", ok, det);
  } catch (e) { T("WAR: کران‌های استانی (ناآرامی/چریکی/زیرساخت)", false, String(e)); }

  // ۷) پیشنهاد صلح معتبر (اگر موجود)
  try {
    let ok = true, det = "پیشنهادی ثبت نشد";
    const po = w?.peaceOffer;
    if (po) { ok = (po.from === "a" || po.from === "b") && isFinite(po.reparations) && po.reparations >= 0; det = `from=${po.from} rep=${po.reparations.toFixed(2)}`; }
    T("WAR: قالب پیشنهاد صلح معتبر", ok, det);
  } catch (e) { T("WAR: قالب پیشنهاد صلح معتبر", false, String(e)); }

  // ۸) فاز و اسرا: مقادیر معتبر
  try {
    let ok = true, det = "";
    for (const iso in states) for (const k in states[iso].wars) {
      const bk = states[iso].wars[k];
      if (!["cold", "crisis", "limited", "total", "ceasefire", "settlement"].includes(bk.phase)) { ok = false; det = "فاز نامعتبر " + bk.phase; }
      if (bk.powA < 0 || bk.powB < 0) { ok = false; det = "اسرای منفی"; }
      for (const ck in bk.collab) if (bk.collab[ck] < 0 || bk.collab[ck] > 100) { ok = false; det = "همکاری خارج از کران"; }
    }
    T("WAR: فاز جنگ و اسرا/همکاری معتبر", ok, det);
  } catch (e) { T("WAR: فاز جنگ و اسرا/همکاری معتبر", false, String(e)); }

  // ۹) حالت مرزی: جنگ بدون جبهه و بدون نیرو
  try {
    const g2 = cloneS(s);
    if (g2.countries.CRI && g2.countries.BLZ) {
      g2.countries.CRI.army = 0; g2.countries.BLZ.army = 0;
      g2.countries.CRI.forces.readiness = 0; g2.countries.CRI.forces.equipment = 0;
      g2.wars.push({ a: "CRI", b: "BLZ", score: 0, months: 0, casA: 0, casB: 0, fronts: [], exA: 0, exB: 0, aims: "limited", blockade: 2, orderQueue: [], theaters: 0 });
      const st2: Record<string, War2State> = {};
      for (const iso in g2.countries) st2[iso] = initWar2(g2.countries[iso], () => nextRand(g2));
      for (let m = 0; m < 6; m++) { g2.monthCount += 1; for (const iso in g2.countries) { const c = g2.countries[iso]; war2Monthly(g2, c, st2[iso]); war2EdgeGuards(st2[iso]); if (iso !== g2.playerIso) war2AiDecide(g2, c, st2[iso]); } }
      const w2 = g2.wars.find(x => x.a === "CRI");
      T("WAR: جنگ بی‌جبهه/بی‌نیرو بدون کرش", !!w2 && isFinite(w2.casA) && isFinite(w2.casB) && w2.casA >= 0 && w2.casB >= 0, `casA=${w2?.casA ?? -1} casB=${w2?.casB ?? -1}`);
    } else T("WAR: جنگ بی‌جبهه/بی‌نیرو بدون کرش", true, "کشورهای تست موجود نبودند؛ نادیده گرفته شد");
  } catch (e) { T("WAR: جنگ بی‌جبهه/بی‌نیرو بدون کرش", false, String(e)); }

  // ۱۰) قطعیت: دو اجرای هم‌seed → نتیجهٔ یکسان
  try {
    const gA = cloneS(g), gB = cloneS(g);
    gA.rngState = 42; gB.rngState = 42;
    const run = (gg: GameState) => {
      const stX: Record<string, War2State> = {};
      for (const iso in gg.countries) stX[iso] = initWar2(gg.countries[iso], () => nextRand(gg));
      for (let m = 0; m < 6; m++) { gg.monthCount += 1; for (const iso in gg.countries) { const c = gg.countries[iso]; war2Monthly(gg, c, stX[iso]); war2EdgeGuards(stX[iso]); if (iso !== gg.playerIso) war2AiDecide(gg, c, stX[iso]); } }
      return stX;
    };
    const ra = run(gA), rb = run(gB);
    const ka = Object.keys(ra).map(k => k + ":" + ra[k].ownCas.toFixed(4)).join("|");
    const kb = Object.keys(rb).map(k => k + ":" + rb[k].ownCas.toFixed(4)).join("|");
    T("WAR: قطعیت (اجرای هم‌رنگ یکسان)", ka === kb);
  } catch (e) { T("WAR: قطعیت (اجرای هم‌رنگ یکسان)", false, String(e)); }

  return out;
}
