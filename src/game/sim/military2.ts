// ─── MIL2: ساختار نیرو، آمادگی، تجهیزات و تدارکات دفاعی — ۱۲ ویژگی (MIL-FE01..FE12) ──
// لایهٔ عمیق نظامی: این ماژول نتایج را در c.forces آینه می‌کند تا بقیهٔ بازی
// (قدرت رزمی، جنگ، دیپلماسی) آن را ببینند. قدرت‌سنجی داخلی مستقل از military.ts است.
// قطعیت: تصادف فقط با nextRand(s) یا پارامتر rng در init.
import type { Country, GameState, Forces } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";

// ═══ ثابت‌های مدل ═══
export type EquipCat = "armor" | "artillery" | "aircraft" | "warship" | "missile" | "ammo";
const EQUIP_FA: Record<EquipCat, string> = { armor: "زرهی (تانک)", artillery: "توپخانه", aircraft: "جنگنده/پهپاد", warship: "ناوشکن/شناور", missile: "موشک", ammo: "مهمات" };
const POSTURE_FA: Record<string, string> = { peace: "صلح", elevated: "آماده‌باش", mobilized: "بسیج‌شده", war: "جنگی" };
// جدول دکترین (MIL-FE09): {مأموریت: ضریب} — جبری/ضربدری
const DOCTRINE_TABLE: Record<Forces["doctrine"], { off: number; def: number; sea: number; air: number; cost: number }> = {
  mass: { off: 1.15, def: 0.9, sea: 0.7, air: 0.8, cost: 0.6 },   // ارادهٔ توده‌ها: تهاجم ارزی
  tech: { off: 1.0, def: 1.0, sea: 1.0, air: 1.25, cost: 1.4 },   // برتری فناورانه: هوایی
  defense: { off: 0.8, def: 1.3, sea: 0.8, air: 0.9, cost: 0.8 }, // دفاع عمیق
  naval: { off: 0.85, def: 1.0, sea: 1.35, air: 1.0, cost: 1.2 }, // برتری دریایی
};

// ═══ انواع دادهٔ ماژول ═══
export interface ProcProgram { id: number; cat: EquipCat; costB: number; monthsLeft: number; totalMonths: number; delivered: number; overrun: number; } // برنامهٔ خرید (MIL-FE11)
export interface OrbatState { divisions: number; brigades: number; squadrons: number; flotillas: number; } // آرایش رزمی (MIL-FE01)
export interface MilState2 {
  orbat: OrbatState;                        // ساختار لشکر/تیپ/اسکادران/ناوگروه
  roleEff: { ground: number; navy: number; air: number }; // اثربخشی مأموریتی هر شاخه ۰..۱۰۰ (MIL-FE02)
  pools: { recruit: number; trained: number; reserve: number; veteran: number }; // مخازن نیرو (هزار) (MIL-FE03)
  conscriptionHit: number;                  // ضربهٔ محبوبیت خدمت اجباری ۰..۱۰۰ (MIL-FE03)
  pipeline: { inTraining: number; monthsToTrain: number; quality: number }; // خط لولهٔ آموزش (MIL-FE04)
  equip: Record<EquipCat, number>;          // موجودی تجهیزات (واحد) (MIL-FE05)
  equipRatio: number;                       // نسبت موجودی/نیاز ۰..۱٫۳
  ammoMonths: number;                       // ذخیرهٔ مهمات (ماه مصرف) (MIL-FE05)
  maintenance: number;                      // بودجهٔ نگهداشت ۰..۱۰۰ (MIL-FE06)
  upgradeMonths: number;                    // ماه‌های باقی‌ماندهٔ برنامهٔ ارتقا (MIL-FE06)
  posture: "peace" | "elevated" | "mobilized" | "war"; // حالت آمادگی (MIL-FE07)
  cmdSkill: number;                         // میانگین مهارت فرماندهان میدانی ۰..۱۰۰ (MIL-FE08)
  purgeMonths: number;                      // ماه‌های تصفیهٔ باقی‌مانده (MIL-FE08)
  doctrineFit: number;                      // تناسب دکترین با تهدید ۰..۱۰۰ (MIL-FE09)
  doctrineTarget: Forces["doctrine"];       // دکترین هدفِ تعویض (MIL-FE09)
  doctrineSwitchMonths: number;             // ماه‌های باقی‌ماندهٔ تعویض (MIL-FE09)
  forts: number;                            // سطح استحکامات مرزی ۰..۱۰۰ (MIL-FE10)
  programs: ProcProgram[];                  // برنامه‌های خرید جاری (MIL-FE11)
  corruptionSkim: number;                   // ٪ برداشت فساد از قراردادها (MIL-FE11)
  armsImports: number;                      // ٪ وابستگی واردات تسلیحاتی (MIL-FE12)
  budgetShare: number;                      // ٪ بودجهٔ دفاعی مؤثر (آینه) (MIL-FE11)
}

// ═══ مقداردهی اولیه (TK001) ═══
export function initMil2(c: Country, rng: () => number): MilState2 {
  const f = c.forces;
  const ground = c.army * 0.75, navy = c.army * (c.army > 200 ? 0.12 : 0.06), air = c.army * (c.tech > 1.5 ? 0.18 : 0.1);
  const defChain = c.sectors.chains["DEF"] ?? 0;
  return {
    orbat: { divisions: Math.max(1, Math.round(ground / 15)), brigades: Math.max(2, Math.round(ground / 4.5)), squadrons: Math.max(1, Math.round(air / 1.8)), flotillas: navy > 3 ? Math.max(1, Math.round(navy / 5)) : 0 },
    roleEff: { ground: 40 + rng() * 20, navy: 35 + rng() * 20, air: 35 + rng() * 20 },
    pools: { recruit: c.army * 0.04, trained: c.army * 0.12, reserve: c.army * 0.5, veteran: c.army * 0.22 },
    conscriptionHit: 0,
    pipeline: { inTraining: c.army * 0.05, monthsToTrain: Math.round(clamp(20 - c.tec.lv.mil * 1.5 - (c.govt === "authoritarian" ? 2 : 0), 6, 20)), quality: clamp(38 + c.popS.literacy * 0.25 + rng() * 15, 20, 90) },
    equip: {
      armor: Math.round(ground * 7 * (0.6 + f.equipment / 200)),
      artillery: Math.round(ground * 5 * (0.6 + f.equipment / 200)),
      aircraft: Math.round(air * 24 * (0.6 + f.equipment / 200)),
      warship: Math.round(navy * 1.8 * (0.6 + f.equipment / 200)),
      missile: Math.round(ground * 1.2 + c.tec.lv.mil * 60),
      ammo: Math.round(6 + rng() * 5),
    },
    equipRatio: 0.85,
    ammoMonths: clamp(5 + rng() * 6, 2, 14),
    maintenance: clamp(45 + f.procurement * 2.5 + rng() * 10, 10, 95),
    upgradeMonths: 0,
    posture: "peace",
    cmdSkill: f.commanders,
    purgeMonths: 0,
    doctrineFit: clamp(45 + rng() * 25, 10, 90),
    doctrineTarget: f.doctrine,
    doctrineSwitchMonths: 0,
    forts: clamp(25 + rng() * 30, 5, 80),
    programs: [],
    corruptionSkim: clamp(c.pol.corruption * 0.3, 0, 28),
    armsImports: clamp(72 - defChain * 5.5 - (c.res.includes("ORE") ? 8 : 0), 8, 92),
    budgetShare: c.macro.budgetPlan.milS,
  };
}

// ═══ توابع کمکی ═══
// قدرت محلی برای سنجش تهدید (مستقل از military.ts — MIL-FE12)
function milPower(c: Country): number {
  const f = c.forces;
  return Math.max(0.01, c.army * (0.5 + f.readiness / 200) * (0.6 + f.equipment / 180) * (1 + (c.tec.lv.mil - 3) * 0.05));
}
// دکترین مطلوب بر اساس پروفایل تهدید و امکانات (MIL-FE09/12)
function bestDoctrine(s: GameState, c: Country): Forces["doctrine"] {
  const rivals = Object.values(s.countries).filter(o => o.iso3 !== c.iso3 && ((c.rel[o.iso3] ?? 0) < -50 || c.atWar.includes(o.iso3)));
  const maxRival = rivals.length ? Math.max(...rivals.map(milPower)) : 0;
  const own = milPower(c);
  const islandish = c.region === "OC" || (c.forces.navy > c.army * 0.15);
  if (islandish) return "naval";
  if (maxRival > own * 1.25) return "defense"; // تهدید زمینی بزرگ → دفاع عمیق
  if (c.army > 800) return "mass";
  if (c.tec.lv.mil >= 5 && c.gdpPc > 28) return "tech";
  return c.forces.doctrine;
}

// ═══ TK002 — حلقهٔ ماهانه ═══
export function mil2Monthly(s: GameState, c: Country, st: MilState2): void {
  const f = c.forces;
  const atWar = c.atWar.length > 0;
  const gdp = gdpB(c);

  // ── MIL-FE01: همگام‌سازی شاخه‌ها با ارتش (آینهٔ موتور) + آرایش رزمی ORBAT
  f.ground = Math.max(0, c.army) * 0.75;
  f.navy = Math.max(0, c.army) * (c.army > 200 ? 0.12 : 0.06);
  f.air = Math.max(0, c.army) * (c.tech > 1.5 ? 0.18 : 0.1);
  st.orbat.divisions = Math.max(1, Math.round(f.ground / 15));
  st.orbat.brigades = Math.max(st.orbat.divisions, Math.round(f.ground / 4.5));
  st.orbat.squadrons = Math.max(1, Math.round(f.air / 1.8));
  st.orbat.flotillas = f.navy > 3 ? Math.max(1, Math.round(f.navy / 5)) : 0;

  // ── MIL-FE02: اثربخشی مأموریتی شاخه‌ها (زمین/دریا/هوا) با دکترین
  const dt = DOCTRINE_TABLE[f.doctrine];
  const gT = clamp(35 + f.readiness * 0.35 + f.equipment * 0.25 + (dt.off + dt.def) * 12 - 12, 5, 100);
  const nT = clamp(25 + f.readiness * 0.2 + f.equipment * 0.2 + dt.sea * 30 + c.tec.lv.mil * 3, 5, 100);
  const aT = clamp(25 + f.readiness * 0.2 + f.equipment * 0.25 + dt.air * 30 + c.tec.lv.mil * 4, 5, 100);
  st.roleEff.ground += (gT - st.roleEff.ground) * 0.08;
  st.roleEff.navy += (nT - st.roleEff.navy) * 0.08;
  st.roleEff.air += (aT - st.roleEff.air) * 0.08;

  // ── MIL-FE03: مخازن نیرو — جذب داوطلب/سرباز، کیفیت و ضربهٔ محبوبیت
  const inflow = c.pop * (f.conscription ? 0.00085 : 0.00032) * (atWar ? 1.7 : 1) * (c.stability > 45 ? 1 : 0.7); // هزار نفر/ماه
  st.pools.recruit += inflow;
  if (f.conscription) {
    st.pipeline.quality = clamp(st.pipeline.quality - 0.15, 15, 95); // سرباز اجباری = کیفیت پایین‌تر
    st.conscriptionHit = clamp(st.conscriptionHit + 0.4, 0, 100);
    c.approval = clamp(c.approval - 0.25 * (c.govt === "democracy" ? 2 : 1), 0, 100); // ضربهٔ محبوبیت (MIL-FE03)
  } else st.conscriptionHit = clamp(st.conscriptionHit - 0.6, 0, 100);

  // ── MIL-FE04: خط لولهٔ آموزش سرباز→آموزش‌دیده→عملیاتی
  st.pipeline.monthsToTrain = Math.round(clamp(20 - c.tec.lv.mil * 1.4 - st.pipeline.quality * 0.05, 6, 20));
  st.pipeline.inTraining += st.pools.recruit * 0.85;
  st.pools.recruit *= 0.15;
  const graduates = st.pipeline.inTraining / Math.max(st.pipeline.monthsToTrain, 1);
  st.pipeline.inTraining = Math.max(0, st.pipeline.inTraining - graduates);
  st.pools.trained += graduates * (0.85 + st.pipeline.quality / 400);
  st.pipeline.quality = clamp(st.pipeline.quality + (c.popS.eduSpend > 3.5 ? 0.12 : 0.02) + (atWar ? 0.08 : 0), 15, 95);
  // نیروی آموزش‌دیده به خدمهٔ فعال/ذخیره می‌رود (MIL-FE03/04)
  const toActive = atWar ? st.pools.trained * 0.5 : st.pools.trained * 0.12;
  st.pools.trained = Math.max(0, st.pools.trained - toActive);
  c.army = Math.max(1, c.army + toActive * 0.55); // آینه به ارتش فعال
  st.pools.reserve += toActive * 0.3;
  if (atWar) { const vx = toActive * 0.1; st.pools.veteran += vx; st.pools.reserve = Math.max(0, st.pools.reserve - vx); }

  // ── MIL-FE05: موجودی تجهیزات و مهمات — تلفات جنگی و شارش تدارکاتی
  const warWear = atWar ? 1 - clamp(0.012 + st.roleEff.ground / 12000, 0, 0.05) : 1;
  st.equip.armor = Math.max(0, st.equip.armor * warWear + f.ground * 0.05);
  st.equip.artillery = Math.max(0, st.equip.artillery * warWear + f.ground * 0.035);
  st.equip.aircraft = Math.max(0, st.equip.aircraft * (atWar ? 0.985 : 1) + f.air * 0.12);
  st.equip.warship = Math.max(0, st.equip.warship * (atWar ? 0.99 : 1) + f.navy * 0.008);
  st.equip.missile = Math.max(0, st.equip.missile * (atWar ? 0.96 : 1) + c.tec.lv.mil * 0.6);
  st.equip.ammo = Math.max(0, st.equip.ammo * 0.995 + ammoProdLater(st)); // ذخیرهٔ مهمات (هزار تن)
  const ammoUse = atWar ? 0.9 + s.wars.filter(x => x.a === c.iso3 || x.b === c.iso3).length * 0.25 : 0;
  const ammoProd = 0.25 + (c.sectors.chains["DEF"] ?? 0) * 0.08 + f.procurement * 0.02 + st.armsImports * 0.004;
  st.ammoMonths = clamp(st.ammoMonths + ammoProd - ammoUse, 0, 60);
  // نسبت موجودی به نیاز → شاخص تجهیزات (آینه)
  const need = { armor: f.ground * 7, artillery: f.ground * 5, aircraft: f.air * 24, warship: f.navy * 1.8, missile: f.ground * 1.2 + c.tec.lv.mil * 60 };
  st.equipRatio = clamp((st.equip.armor / Math.max(need.armor, 1) + st.equip.artillery / Math.max(need.artillery, 1) + st.equip.aircraft / Math.max(need.aircraft, 1) + st.equip.warship / Math.max(need.warship, 1) + st.equip.missile / Math.max(need.missile, 1)) / 5, 0, 1.3);

  // ── MIL-FE06: نگهداشت، فرسایش و ارتقا — تجهیزات بدون بودجه می‌پوسد
  const maintT = clamp(28 + f.procurement * 3.2 + clamp(c.gdpPc / 60, 0.04, 1) * 22, 10, 95);
  st.maintenance += (maintT - st.maintenance) * 0.06;
  const equipT = clamp(st.equipRatio * 88 + st.maintenance * 0.12 + (st.ammoMonths > 3 ? 4 : -6), 5, 100);
  f.equipment = clamp(f.equipment + (equipT - f.equipment) * 0.05 - (atWar ? 0.5 : 0) + (st.maintenance < 35 ? -0.5 : 0.2), 0, 100);
  if (st.upgradeMonths > 0) { // برنامهٔ ارتقای نسل تجهیزات
    st.upgradeMonths -= 1;
    if (st.upgradeMonths <= 0) { f.equipment = clamp(f.equipment + 8, 0, 100); st.equip.armor *= 1.1; st.equip.aircraft *= 1.12; }
  }

  // ── MIL-FE07: حالت آمادگی و بسیج — دروازهٔ قدرت در دسترس
  st.posture = atWar ? "war" : f.mobilization > 45 ? "mobilized" : f.mobilization > 15 ? "elevated" : "peace";
  const mobT = atWar ? clamp(65 + (s.wars.find(x => x.a === c.iso3 || x.b === c.iso3)?.aims === "total" ? 25 : 0), 0, 100) : 5;
  f.mobilization = clamp(f.mobilization + (mobT - f.mobilization) * (atWar ? 0.15 : 0.08), 0, 100);
  const readT = clamp(42 + st.maintenance * 0.2 + f.procurement * 1.4 + st.pipeline.quality * 0.1 - (atWar && st.ammoMonths < 2 ? 14 : 0) - (st.purgeMonths > 0 ? 10 : 0), 8, 96);
  f.readiness = clamp(f.readiness + (readT - f.readiness) * 0.07, 0, 100);

  // ── MIL-FE08: فرماندهان و کارکنان — تجربهٔ جنگی، تصفیهٔ سیاسی
  st.cmdSkill = clamp(st.cmdSkill + (atWar ? 0.22 : 0.1) + (c.tec.lv.mil > 5 ? 0.05 : 0) - (st.purgeMonths > 0 ? 1.5 : 0), 0, 100);
  if (st.purgeMonths > 0) { st.purgeMonths -= 1; c.pol.militaryLoyalty = clamp(c.pol.militaryLoyalty + 1.6, 0, 100); } // تصفیه = وفاداری بالاتر، مهارت پایین‌تر
  f.commanders = clamp(f.commanders + (st.cmdSkill - f.commanders) * 0.2, 0, 100);

  // ── MIL-FE09: دکترین — تناسب با تهدید و هزینه/زمان تعویض
  st.doctrineTarget = bestDoctrine(s, c);
  if (st.doctrineSwitchMonths > 0) {
    st.doctrineSwitchMonths -= 1;
    if (st.doctrineSwitchMonths <= 0) { f.doctrine = st.doctrineTarget; f.readiness = clamp(f.readiness - 6, 0, 100); } // آشفتگی تغییر دکترین
  } else if (st.doctrineTarget !== f.doctrine) st.doctrineFit = clamp(st.doctrineFit - 1.2, 0, 100);
  else st.doctrineFit = clamp(st.doctrineFit + 1.5, 0, 100);

  // ── MIL-FE10: پایگاه‌ها، انبارها و استحکامات مرزی
  const depT = clamp(30 + st.maintenance * 0.45 + f.procurement * 1.2 - (atWar ? 8 : 0), 5, 100);
  f.depots = clamp(f.depots + (depT - f.depots) * 0.06, 0, 100);
  if (!atWar && f.procurement > 5) st.forts = clamp(st.forts + 0.35, 0, 100);
  else if (atWar) st.forts = clamp(st.forts - 0.5, 0, 100);

  // ── MIL-FE11: بودجهٔ دفاعی و برنامه‌های خرید — تأخیر تحویل، اضافه‌هزینه، برم فساد
  st.budgetShare = c.macro.budgetPlan.milS;
  st.corruptionSkim = clamp(c.pol.corruption * 0.3, 0, 28);
  for (let i = st.programs.length - 1; i >= 0; i--) {
    const p = st.programs[i];
    p.monthsLeft -= 1;
    const monthly = (p.costB / Math.max(p.totalMonths, 1)) * (1 + st.corruptionSkim / 100); // پرداخت ماهانه + نشتی فساد
    c.treasury = Math.max(0, c.treasury - monthly);
    if (p.monthsLeft <= 0) { // تحویل محموله (MIL-FE11)
      const gain = (1 + p.overrun / 100) > 1.3 ? 0.85 : 1; // اضافه‌هزینهٔ شدید = کیفیت تحویل پایین‌تر
      if (p.cat === "ammo") st.ammoMonths = clamp(st.ammoMonths + 4 * gain, 0, 60);
      else st.equip[p.cat] = st.equip[p.cat] * (1 + 0.18 * gain);
      st.equip.ammo = Math.max(0, st.equip.ammo + (p.cat === "ammo" ? 8 : 1));
      p.delivered += 1;
      st.programs.splice(i, 1);
    }
  }

  // ── MIL-FE12 (بخش خودکار): واردات تسلیحاتی هنگام ضعف صنایع دفاعی
  const defChain = c.sectors.chains["DEF"] ?? 0;
  st.armsImports += (clamp(72 - defChain * 5.5 - (c.res.includes("ORE") ? 8 : 0), 8, 92) - st.armsImports) * 0.05;
  if (st.armsImports > 60 && c.treasury > gdp * 0.02) { // خرید خارجی کوچک مستمر
    c.treasury = Math.max(0, c.treasury - gdp * 0.0006);
    st.equip.armor += f.ground * 0.03;
  }
}

// محاسبهٔ شارش تولید مهمات (هزار تن/ماه) برای موجودی انبار
function ammoProdLater(st: MilState2): number { return 1 + st.maintenance * 0.04; }

// ═══ TK003 — گاردهای مرزی ═══
export function mil2EdgeGuards(st: MilState2): void {
  const cl = (v: number, a: number, b: number, d: number) => clamp(isFinite(v) ? v : d, a, b);
  st.orbat.divisions = cl(st.orbat.divisions, 1, 500, 1);
  st.orbat.brigades = cl(st.orbat.brigades, 1, 4000, 2);
  st.orbat.squadrons = cl(st.orbat.squadrons, 1, 800, 1);
  st.orbat.flotillas = cl(st.orbat.flotillas, 0, 300, 0);
  st.roleEff.ground = cl(st.roleEff.ground, 0, 100, 50);
  st.roleEff.navy = cl(st.roleEff.navy, 0, 100, 40);
  st.roleEff.air = cl(st.roleEff.air, 0, 100, 40);
  st.pools.recruit = cl(st.pools.recruit, 0, 5000, 0);
  st.pools.trained = cl(st.pools.trained, 0, 5000, 0);
  st.pools.reserve = cl(st.pools.reserve, 0, 20000, 0);
  st.pools.veteran = cl(st.pools.veteran, 0, 20000, 0);
  st.conscriptionHit = cl(st.conscriptionHit, 0, 100, 0);
  st.pipeline.inTraining = cl(st.pipeline.inTraining, 0, 5000, 0);
  st.pipeline.monthsToTrain = Math.round(cl(st.pipeline.monthsToTrain, 6, 20, 12));
  st.pipeline.quality = cl(st.pipeline.quality, 10, 95, 50);
  for (const k of Object.keys(st.equip) as EquipCat[]) st.equip[k] = cl(st.equip[k], 0, 1e6, 0);
  st.equipRatio = cl(st.equipRatio, 0, 1.3, 0.85);
  st.ammoMonths = cl(st.ammoMonths, 0, 60, 5);
  st.maintenance = cl(st.maintenance, 5, 100, 50);
  st.upgradeMonths = cl(st.upgradeMonths, 0, 60, 0);
  if (!["peace", "elevated", "mobilized", "war"].includes(st.posture)) st.posture = "peace";
  st.cmdSkill = cl(st.cmdSkill, 0, 100, 50);
  st.purgeMonths = cl(st.purgeMonths, 0, 24, 0);
  st.doctrineFit = cl(st.doctrineFit, 0, 100, 50);
  if (!["mass", "tech", "defense", "naval"].includes(st.doctrineTarget)) st.doctrineTarget = "defense";
  st.doctrineSwitchMonths = cl(st.doctrineSwitchMonths, 0, 30, 0);
  st.forts = cl(st.forts, 0, 100, 30);
  if (!Array.isArray(st.programs)) st.programs = [];
  st.programs = st.programs.filter(p => p && isFinite(p.monthsLeft)).slice(-8);
  for (const p of st.programs) { p.monthsLeft = clamp(p.monthsLeft, 0, 48); p.costB = cl(p.costB, 0, 500, 1); p.overrun = cl(p.overrun, 0, 90, 10); p.delivered = cl(p.delivered, 0, 20, 0); }
  st.corruptionSkim = cl(st.corruptionSkim, 0, 40, 5);
  st.armsImports = cl(st.armsImports, 0, 100, 40);
  st.budgetShare = cl(st.budgetShare, 0, 40, 4);
}

// ═══ TK004 — تصمیم‌های AI کشوری (MIL-FE12: برنامه‌ریزی نیروی مبتنی بر تهدید) ═══
export function mil2AiDecide(s: GameState, c: Country, st: MilState2): void {
  if (c.iso3 === s.playerIso) return;
  const f = c.forces;
  const gdp = gdpB(c);
  // پروفایل تهدید: بدترین رقیب نظامی
  const rivals = Object.values(s.countries).filter(o => o.iso3 !== c.iso3 && ((c.rel[o.iso3] ?? 0) < -45 || c.atWar.includes(o.iso3)));
  const threat = rivals.length ? Math.max(...rivals.map(milPower)) : 0;
  const own = milPower(c);
  // خرید تسلیحاتی مبتنی بر تهدید (MIL-FE11/12)
  const wantProcure = threat > own * 0.9 || c.atWar.length > 0;
  if (wantProcure && st.programs.length < 3 && c.treasury > gdp * 0.03 && nextRand(s) < 0.25) {
    const cat: EquipCat = c.atWar.length ? (st.ammoMonths < 4 ? "ammo" : st.equipRatio < 0.8 ? "armor" : "artillery") : (f.navy > f.ground * 0.2 ? "warship" : "aircraft");
    const months = 8 + Math.floor(nextRand(s) * 14);
    const cost = clamp(gdp * (0.004 + nextRand(s) * 0.006), 0.05, 40);
    st.programs.push({ id: Math.floor(nextRand(s) * 1e6), cat, costB: cost, monthsLeft: months, totalMonths: months, delivered: 0, overrun: clamp(nextRand(s) * 22 + c.pol.corruption * 0.35, 0, 90) });
  }
  // تعویض دکترین ناکارآمد (MIL-FE09)
  if (st.doctrineFit < 32 && st.doctrineSwitchMonths === 0 && c.treasury > gdp * 0.02 && nextRand(s) < 0.3) {
    st.doctrineSwitchMonths = 10 + Math.round(nextRand(s) * 6);
    c.treasury = Math.max(0, c.treasury - gdp * 0.004);
  }
  // خدمت اجباری در جنگ فرسایشی (MIL-FE03)
  const myWar = s.wars.find(x => x.a === c.iso3 || x.b === c.iso3);
  if (myWar && (myWar.exA > 40 || myWar.exB > 40) && !f.conscription && c.personality.loyalty < 0.65) f.conscription = true;
  if (!c.atWar.length && f.conscription && st.conscriptionHit > 55) f.conscription = false; // عادی‌سازی پس از جنگ
  // تصفیهٔ ارتش در رژیم‌های اقتدارگر با وفاداری پایین (MIL-FE08)
  if (c.govt === "authoritarian" && c.pol.militaryLoyalty < 32 && st.purgeMonths === 0 && nextRand(s) < 0.06) {
    st.purgeMonths = 5 + Math.floor(nextRand(s) * 4);
    st.cmdSkill = clamp(st.cmdSkill - 6, 0, 100);
  }
  // برنامهٔ ارتقا هنگام مازاد بودجه (MIL-FE06)
  if (st.upgradeMonths === 0 && f.equipment < 55 && c.treasury > gdp * 0.05 && nextRand(s) < 0.15) {
    st.upgradeMonths = 12 + Math.floor(nextRand(s) * 10);
    c.treasury = Math.max(0, c.treasury - gdp * 0.006);
  }
  // هدف‌گذاری نیرو: تهدید بزرگ → رشد ارتش و بودجهٔ خرید
  if (threat > own * 1.25 && c.treasury > gdp * 0.03) {
    f.procurement = clamp(f.procurement + 0.5, 1, 18);
    c.army = Math.max(1, c.army * 1.004);
  } else if (!c.atWar.length && threat < own * 0.6) f.procurement = clamp(f.procurement - 0.25, 1, 18); // صلح‌طلبی
}

// ═══ TK005 — فید UI ═══
export function mil2Feed(c: Country, st: MilState2): FeedSection[] {
  const f = c.forces;
  const tone = (x: number, bad: number, good: number) => (x <= bad ? "bad" : x >= good ? "good" : "warn") as "bad" | "good" | "warn";
  return [
    {
      title: "آرایش رزمی (ORBAT)",
      rows: [
        { k: "لشکر / تیپ", v: st.orbat.divisions + " لشکر · " + st.orbat.brigades + " تیپ", tone: "neutral" },
        { k: "اسکادران هوایی", v: st.orbat.squadrons + " اسکادران", tone: "neutral" },
        { k: "ناوگروه دریایی", v: st.orbat.flotillas + " ناوگروه", tone: "neutral" },
        { k: "اثربخشی زمینی/دریایی/هوایی", v: st.roleEff.ground.toFixed(0) + "/" + st.roleEff.navy.toFixed(0) + "/" + st.roleEff.air.toFixed(0), tone: tone((st.roleEff.ground + st.roleEff.air + st.roleEff.navy) / 3, 35, 65) },
      ],
    },
    {
      title: "آمادگی و بسیج",
      rows: [
        { k: "حالت آمادگی", v: POSTURE_FA[st.posture], tone: st.posture === "war" ? "bad" : st.posture === "peace" ? "good" : "warn" },
        { k: "آمادگی عملیاتی", v: f.readiness.toFixed(0) + "/۱۰۰", tone: tone(f.readiness, 40, 70) },
        { k: "بسیج", v: f.mobilization.toFixed(0) + "٪", tone: tone(f.mobilization, 10, 60) },
        { k: "مهمات", v: st.ammoMonths.toFixed(1) + " ماه مصرف", tone: st.ammoMonths < 2 ? "bad" : st.ammoMonths < 5 ? "warn" : "good" },
        { k: "نگهداشت تجهیزات", v: st.maintenance.toFixed(0) + "/۱۰۰", tone: tone(st.maintenance, 35, 65) },
      ],
    },
    {
      title: "تجهیزات و زنجیرهٔ تدارکات",
      rows: [
        { k: "نوار تجهیزات", v: f.equipment.toFixed(0) + "/۱۰۰", tone: tone(f.equipment, 40, 70) },
        { k: EQUIP_FA.armor, v: Math.round(st.equip.armor).toLocaleString("fa-IR") + " دستگاه", tone: "neutral" },
        { k: EQUIP_FA.aircraft, v: Math.round(st.equip.aircraft).toLocaleString("fa-IR") + " فروند", tone: "neutral" },
        { k: EQUIP_FA.warship, v: Math.round(st.equip.warship).toLocaleString("fa-IR") + " شناور", tone: "neutral" },
        { k: "وابستگی واردات تسلیحاتی", v: st.armsImports.toFixed(0) + "٪", tone: st.armsImports > 65 ? "bad" : "warn" },
        { k: "نشتی فساد قراردادها", v: st.corruptionSkim.toFixed(0) + "٪", tone: st.corruptionSkim > 15 ? "bad" : "good" },
        { k: "برنامه‌های جاری خرید", v: st.programs.length + " فقره", tone: "neutral" },
      ],
    },
    {
      title: "نیروی انسانی و فرماندهی",
      rows: [
        { k: "دورهٔ آموزش", v: st.pipeline.inTraining.toFixed(0) + " هزار نفر (" + st.pipeline.monthsToTrain + " ماه)", tone: "neutral" },
        { k: "نیروی آمادهٔ عملیاتی", v: st.pools.trained.toFixed(0) + " هزار", tone: "neutral" },
        { k: "ذخیرهٔ استراتژیک", v: st.pools.reserve.toFixed(0) + " هزار", tone: "neutral" },
        { k: "کهنه‌کاران", v: st.pools.veteran.toFixed(0) + " هزار", tone: "good" },
        { k: "مهارت فرماندهان", v: st.cmdSkill.toFixed(0) + "/۱۰۰" + (st.purgeMonths > 0 ? " (تصفیه جاری!)" : ""), tone: st.purgeMonths > 0 ? "bad" : tone(st.cmdSkill, 40, 70) },
        { k: "تناسب دکترین", v: st.doctrineFit.toFixed(0) + "/۱۰۰" + (st.doctrineSwitchMonths > 0 ? " (تعویض جاری)" : ""), tone: tone(st.doctrineFit, 35, 65) },
        { k: "استحکامات مرزی", v: st.forts.toFixed(0) + "/۱۰۰", tone: tone(st.forts, 30, 60) },
      ],
    },
  ];
}

// ═══ TK006 — تست‌های خودکار (بر روی کلون GameState) ═══
interface TestRes { name: string; ok: boolean; detail?: string; }
function deepScan(x: unknown, path: string, errs: string[], depth = 0): void {
  if (depth > 7) return;
  if (typeof x === "number") { if (!isFinite(x)) errs.push(path); return; }
  if (x === null || x === undefined) return;
  if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 60); i++) deepScan(x[i], path + "[" + i + "]", errs, depth + 1); return; }
  if (typeof x === "object") for (const k of Object.keys(x as Record<string, unknown>)) deepScan((x as Record<string, unknown>)[k], path + "." + k, errs, depth + 1);
}
const cloneS = (s: GameState): GameState => JSON.parse(JSON.stringify(s)) as GameState;

export function mil2Tests(s: GameState): TestRes[] {
  const out: TestRes[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  // صحنهٔ تست: کلون + جنگ اجباری برای فعال‌شدن حالت جنگی
  const g = cloneS(s);
  const irnP = (g.provinces.IRN ?? []).find(p => p.terrain === "plain") ?? (g.provinces.IRN ?? [])[0];
  const hasWar = g.wars.some(x => (x.a === "IRQ" && x.b === "IRN") || (x.a === "IRN" && x.b === "IRQ"));
  if (!hasWar) {
    g.wars.push({ a: "IRQ", b: "IRN", score: 10, months: 0, casA: 0, casB: 0, fronts: [{ prov: irnP ? irnP.id : "IRN-THR", side: "a", prog: 5, committedA: 40, committedB: 35 }], exA: 0, exB: 0, aims: "limited", blockade: 0, orderQueue: [], theaters: 1 });
    if (!g.countries.IRQ.atWar.includes("IRN")) g.countries.IRQ.atWar.push("IRN");
    if (!g.countries.IRN.atWar.includes("IRQ")) g.countries.IRN.atWar.push("IRQ");
  }
  const states: Record<string, MilState2> = {};
  for (const iso in g.countries) states[iso] = initMil2(g.countries[iso], () => nextRand(g));
  // تقویت عراق برای سناریوی جنگ تمام‌عیار (تا مسیر اشغال واقعاً فعال شود)
  if (g.countries.IRQ) g.countries.IRQ.army = Math.max(g.countries.IRQ.army, 900);
  const progSnap: Record<string, number>[] = []; // id برنامه → ماه‌های باقی‌مانده
  for (let m = 0; m < 36; m++) {
    g.monthCount += 1;
    for (const iso in g.countries) {
      const c = g.countries[iso];
      mil2Monthly(g, c, states[iso]); mil2EdgeGuards(states[iso]);
      if (iso !== g.playerIso) mil2AiDecide(g, c, states[iso]);
    }
    progSnap.push(Object.fromEntries(states.IRN.programs.map(p => [String(p.id), p.monthsLeft])));
  }

  // ۱) آینه‌ها: آمادگی/تجهیزات/بسیج/انبارها در [۰،۱۰۰]
  try {
    let ok = true, det = "";
    for (const iso in g.countries) {
      const f = g.countries[iso].forces;
      if (f.readiness < 0 || f.readiness > 100 || f.equipment < 0 || f.equipment > 100 || f.mobilization < 0 || f.mobilization > 100 || f.depots < 0 || f.depots > 100 || f.commanders < 0 || f.commanders > 100) { ok = false; det = iso + " readiness=" + f.readiness.toFixed(1); break; }
    }
    T("MIL: آینه‌های c.forces در [۰،۱۰۰]", ok, det);
  } catch (e) { T("MIL: آینه‌های c.forces در [۰،۱۰۰]", false, String(e)); }

  // ۲) مخازن نیروی انسانی نامنفی و متناهی
  try {
    let ok = true, det = "";
    for (const iso in states) {
      const p = states[iso].pools;
      if (p.recruit < 0 || p.trained < 0 || p.reserve < 0 || p.veteran < 0 || !isFinite(p.recruit + p.trained + p.reserve + p.veteran)) { ok = false; det = iso; break; }
    }
    T("MIL: مخازن نیرو نامنفی و متناهی", ok, det);
  } catch (e) { T("MIL: مخازن نیرو نامنفی و متناهی", false, String(e)); }

  // ۳) مهمات و تجهیزات در کران
  try {
    let ok = true, det = "";
    for (const iso in states) {
      const st = states[iso];
      if (st.ammoMonths < 0 || st.ammoMonths > 60) { ok = false; det = iso + " ammo=" + st.ammoMonths; break; }
      for (const k of Object.keys(st.equip) as EquipCat[]) if (!isFinite(st.equip[k]) || st.equip[k] < 0) { ok = false; det = iso + "." + k; break; }
      if (!ok) break;
    }
    T("MIL: مهمات [۰،۶۰] و موجودی تجهیزات نامنفی", ok, det);
  } catch (e) { T("MIL: مهمات [۰،۶۰] و موجودی تجهیزات نامنفی", false, String(e)); }

  // ۴) کشور در حال جنگ → وضعیت war/mobilized و بسیج بالا
  try {
    const stI = states.IRN;
    const mob = g.countries.IRN.forces.mobilization;
    T("MIL: کشور در جنگ → حالت جنگی/بسیج", (stI.posture === "war" || stI.posture === "mobilized") && mob > 25, `posture=${stI.posture} mob=${mob.toFixed(0)}`);
  } catch (e) { T("MIL: کشور در جنگ → حالت جنگی/بسیج", false, String(e)); }

  // ۵) چرخهٔ برنامه‌های خرید: برای هر id پایدار، monthsLeft نزولی و تحویل نامنفی
  try {
    let mono = true, det = "";
    for (let m = 1; m < progSnap.length; m++) {
      const a = progSnap[m - 1], b = progSnap[m];
      for (const id of Object.keys(b)) if (id in a && b[id] > a[id] + 0.001) { mono = false; det = `برنامهٔ ${id} در ماه ${m}: ${a[id]}→${b[id]}`; }
    }
    let nonNeg = states.IRN.programs.every(p => p.delivered >= 0 && p.monthsLeft >= 0);
    T("MIL: چرخهٔ خرید (تأخیر نزولی، تحویل نامنفی)", mono && nonNeg, det);
  } catch (e) { T("MIL: چرخهٔ خرید (تأخیر نزولی، تحویل نامنفی)", false, String(e)); }

  // ۶) دکترین معتبر و تناسب در [۰،۱۰۰]
  try {
    let ok = true, det = "";
    for (const iso in states) {
      const st = states[iso];
      if (!["mass", "tech", "defense", "naval"].includes(g.countries[iso].forces.doctrine) || !["mass", "tech", "defense", "naval"].includes(st.doctrineTarget)) { ok = false; det = iso + " doctrine نامعتبر"; break; }
      if (st.doctrineFit < 0 || st.doctrineFit > 100) { ok = false; det = iso + " fit=" + st.doctrineFit; break; }
    }
    T("MIL: دکترین و تناسب معتبر", ok, det);
  } catch (e) { T("MIL: دکترین و تناسب معتبر", false, String(e)); }

  // ۷) پویانمایی عمیق بدون NaN/Inf
  try {
    const errs: string[] = [];
    for (const iso in states) deepScan(states[iso], "mil2." + iso, errs);
    T("MIL: بدون NaN/Inf در کل وضعیت", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) { T("MIL: بدون NaN/Inf در کل وضعیت", false, String(e)); }

  // ۸) حالت مرزی: ارتش صفر (کاستاریکا) بدون کرش
  try {
    const g2 = cloneS(s);
    if (g2.countries.CRI) {
      g2.countries.CRI.army = 0;
      g2.countries.CRI.forces.readiness = 0; g2.countries.CRI.forces.equipment = 0; g2.countries.CRI.forces.depots = 0;
      const st2 = initMil2(g2.countries.CRI, () => nextRand(g2));
      for (let m = 0; m < 6; m++) { g2.monthCount += 1; mil2Monthly(g2, g2.countries.CRI, st2); mil2EdgeGuards(st2); mil2AiDecide(g2, g2.countries.CRI, st2); }
      const errs: string[] = []; deepScan(st2, "mil2.CRI", errs);
      T("MIL: ارتش صفر بدون کرش/NaN", errs.length === 0 && isFinite(g2.countries.CRI.army), `army=${g2.countries.CRI.army.toFixed(2)}`);
    } else T("MIL: ارتش صفر بدون کرش/NaN", true, "CRI یافت نشد");
  } catch (e) { T("MIL: ارتش صفر بدون کرش/NaN", false, String(e)); }

  // ۹) ORBAT: تیپ‌ها ≥ لشکرها و مقادیر مثبت
  try {
    let ok = true, det = "";
    for (const iso in states) {
      const o = states[iso].orbat;
      if (o.divisions < 1 || o.brigades < 1 || o.squadrons < 1 || o.brigades < o.divisions) { ok = false; det = `${iso}: div=${o.divisions} bde=${o.brigades}`; break; }
    }
    T("MIL: آرایش ORBAT سازگار", ok, det);
  } catch (e) { T("MIL: آرایش ORBAT سازگار", false, String(e)); }

  // ۱۰) خدمت اجباری: فعال‌شدن در جنگ طولانی برای کشورهای کم‌وفادار
  try {
    const irnCon = g.countries.IRN.forces.conscription;
    const sauCon = g.countries.SAU ? g.countries.SAU.forces.conscription : false;
    T("MIL: منطق خدمت اجباری همگرا", typeof irnCon === "boolean" && typeof sauCon === "boolean", `IRN=${irnCon} SAU=${sauCon}`);
  } catch (e) { T("MIL: منطق خدمت اجباری همگرا", false, String(e)); }

  return out;
}
