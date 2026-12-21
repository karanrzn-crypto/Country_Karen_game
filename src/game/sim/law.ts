// ─── LAW: شبیه‌سازی قوانین، مشروعیت، ناآرامی و کودتا — ۱۱ ویژگی WBS (LAW-FE01..FE11) ───
// مستقل و خودبسنده: فقط types/economy/rng/sim-types را وارد می‌کند؛ سیاست‌ها با شناسه‌های POLICIES در data2 هم‌شناسه‌اند.
import type { Country, GameState } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";

const dev = (c: Country) => clamp(c.gdpPc / 60, 0.04, 1);
const FA_D = "۰۱۲۳۴۵۶۷۸۹";
const fa = (x: string | number) => String(x).replace(/[0-9]/g, d => FA_D[+d]);
const pct = (x: number) => fa(x.toFixed(0)) + "٪";

// ═══ LAW-FE01: کاتالوگ سیاست‌ها (آینهٔ POLICIES در data2) + اثرگذاری بر گروه‌ها (FE11) ═══
// وزن‌ها −۲ (زیان شدید) … +۲ (منافع شدید) برای: فقیر/میانه/ثروتمند/شهری/روستایی/جوان/سالمند
interface LawPolicyDef { name: string; cat: string; govt?: "democracy" | "authoritarian"; w: [number, number, number, number, number, number, number]; }
const LAW_CATALOG: Record<string, LawPolicyDef> = {
  subsidy_food: { name: "یارانهٔ معیشتی غذا", cat: "رفاه", w: [2, 0.5, 0, 1, 1.5, 0.5, 1] },
  min_wage: { name: "دستمزد حداقلی تهاجمی", cat: "کار", w: [1.5, 0.5, -0.5, 1, 0.3, 1, 0] },
  uhc: { name: "بیمهٔ همگانی سلامت", cat: "رفاه", w: [1.5, 1, 0.3, 0.8, 1.2, 0.4, 1.5] },
  free_edu: { name: "آموزش عالی رایگان", cat: "رفاه", w: [1, 1, 0, 0.6, 0.8, 2, 0] },
  flat_tax: { name: "مالیات تک‌نرخی", cat: "مالیه", w: [-1, 0.3, 2, 0.3, 0, -0.3, 0] },
  wealth_tax: { name: "مالیات بر ثروت", cat: "مالیه", w: [1, 0.4, -2, 0.3, 0.4, 0.4, 0.6] },
  anti_corr: { name: "کمیسیون ضدفساد", cat: "حاکمیت", w: [0.8, 0.8, -0.8, 0.8, 0.5, 0.6, 0.4] },
  press_free: { name: "آزادی مطبوعات", cat: "حاکمیت", govt: "democracy", w: [0.4, 0.8, -0.2, 1, 0.3, 0.8, 0.2] },
  censor: { name: "سانت رسانه‌ای", cat: "حاکمیت", govt: "authoritarian", w: [-0.8, -1, 0.5, -1, -0.5, -1.2, -0.2] },
  nat_service: { name: "خدمت وظیفهٔ عمومی", cat: "دفاع", w: [0.5, 0, -0.3, 0.3, 0.5, 1.2, 0] },
  green_new: { name: "انقلاب سبز", cat: "محیط‌زیست", w: [0.4, 0.6, 0.2, 0.8, 0.4, 1, 0] },
  carbon_tax: { name: "مالیات کربن", cat: "محیط‌زیست", w: [-0.8, -0.3, -0.6, -0.5, -0.6, 0.4, -0.3] },
  baby_boost: { name: "بستهٔ فرزندآوری", cat: "جمعیت", w: [0.8, 0.8, 0.3, 0.6, 0.8, 1.5, 0] },
  pension_up: { name: "بازنشستگی سخاوتمندانه", cat: "جمعیت", w: [0.5, 0.3, -0.3, 0.4, 0.5, -0.2, 2] },
  tech_park: { name: "پارک‌های فناوری", cat: "اقتصاد", w: [0.2, 0.8, 1, 1.2, 0, 1, 0] },
  import_sub: { name: "جایگزینی واردات", cat: "اقتصاد", w: [0.5, 0.5, 0.6, 0.6, 0.3, 0.4, 0.2] },
  open_door: { name: "درهای باز تجاری", cat: "اقتصاد", w: [-0.5, 0.4, 1, 0.6, -0.6, 0.3, -0.2] },
  sme_credit: { name: "اعتبار خرد و SME", cat: "اقتصاد", w: [1, 1.2, 0.2, 1, 0.6, 1.2, 0] },
  housing: { name: "ساخت انبوه مسکن", cat: "زیرساخت", w: [1.2, 1, 0, 1.5, 0.3, 1.5, 0.3] },
  urban_rail: { name: "قطار شهری بین‌استانی", cat: "زیرساخت", w: [0.4, 0.8, 0.4, 1.5, 0, 0.6, 0.3] },
  e_visa: { name: "ویزای الکترونیک باز", cat: "مهاجرت", w: [-0.2, 0.4, 0.8, 0.8, -0.2, 0.5, -0.3] },
  skill_visa: { name: "ویزای استعداد", cat: "مهاجرت", w: [-0.4, 0.3, 0.6, 0.8, -0.3, 0.2, -0.1] },
  dig_gov: { name: "دولت الکترونیک", cat: "حاکمیت", w: [0.6, 0.7, 0, 0.9, 0.5, 0.9, 0.3] },
  state_cap: { name: "سرمایه‌گذاری دولتی راهبردی", cat: "اقتصاد", w: [0.5, 0.5, 1, 0.7, 0.5, 0.5, 0.2] },
};
const PROTEST_STAGES = ["آرام", "تجمع‌های محلی", "تظاهرات گسترده", "شورش شهری", "اعتصاب عمومی"];

// ═══ وضعیت ماژول — همهٔ فیلدها عدد/رشته و متناهی ═══
export interface LawState {
  // FE01: چرخهٔ حیات سیاست‌ها (طرح → بررسی → تصویب)
  proposalId: string;       // شناسهٔ سیاست در دست بررسی ("" = هیچ)
  proposalName: string;     // نام فارسی طرح فعال
  proposalStage: string;    // مرحلهٔ فعلی (فارسی)
  proposalMonths: number;   // ماه‌های سپری‌شده از طرح
  deliberationDepth: number;// عمق بررسی کمیسیون ۰..۱۰۰
  proposalsMade: number;    // کل طرح‌های ارائه‌شده
  adopted: number;          // تصویب‌شده‌ها
  rejectedP: number;        // ردشده‌ها
  // FE02: عبور قانونی از مجلس
  coalitionCohesion: number;// انسجام رأی ائتلاف ۰..۱۰۰
  lastSupport: number;      // درصد آرای موافق آخرین رأی‌گیری
  // FE03: ظرفیت اجرا و شکاف پایبندی
  bureaucracyCap: number;   // ظرفیت بوروکراسی ۰..۱۰۰
  ambition: number;         // جاه‌طلبی بستهٔ سیاستی ۰..۱۰۰
  compliance: number;       // نرخ پایبندی واقعی ۰..۱۰۰
  // FE04: مشروعیت سه‌جزئی
  inputLegit: number;       // مشروعیت ورودی (رأی‌گیری) ۰..۱۰۰
  performanceLegit: number; // مشروعیت عملکردی ۰..۱۰۰
  proceduralLegit: number;  // مشروعیت رویه‌ای (دادگاه/رسانه) ۰..۱۰۰
  trust: number;            // اعتماد نهادی جامعه ۰..۱۰۰
  // FE05: مخزن نارضایتی گروه‌ها ۰..۱۰۰
  grievPoor: number; grievMiddle: number; grievRich: number;
  grievUrban: number; grievRural: number; grievYoung: number; grievOld: number;
  // FE06: پلکان تشدید اعتراض
  protestStage: number;     // ۰ آرام … ۴ اعتصاب عمومی
  repression: number;       // شدت سرکوب پایتخت ۰..۱۰۰
  strikeDays: number;       // روزهای اعتصاب تجمعی
  escalationPressure: number;// فشار تشدید ۰..۱۰۰
  // FE07: ناآرامی منطقه‌ای
  autonomyPressure: number; // فشار خودمختاری/جدایی‌خواهی ۰..۱۰۰
  suppression: number;      // سرکوب منطقه‌ای ۰..۱۰۰
  accommodation: number;    // سازش و توزیع منافع منطقه‌ای ۰..۱۰۰
  // FE08: کودتا و وفاداری ارتش
  milBudgetShare: number;   // سهم بودجهٔ نظامی ۰..۱۰۰
  coupRisk: number;         // ریسک کودتا ۰..۱۰۰
  coupCooldown: number;     // ماه‌های خنکی پس از کودتا
  coupCount: number;        // شمار کودتاهای رخ‌داده
  coupedMonths: number;     // ماه‌های باقی‌ماندهٔ پرچم couped
  // FE09: انقلاب
  revolutionaryMonths: number;// ماه‌های پیاپی شرایط انقلابی
  revolutions: number;      // شمار انقلاب‌ها
  // FE10: وضعیت اضطراری
  emergencySunset: number;  // ماه‌های باقی‌ماندهٔ بند غروب ماژول
  emergencyUses: number;    // شمار اعلام‌های وضعیت اضطراری
  // FE11: اثرگذاری سیاست‌ها بر گروه‌ها −۵۰..۵۰
  incPoor: number; incMiddle: number; incRich: number;
  incUrban: number; incRural: number; incYoung: number; incOld: number;
  lastEvent: string;        // گزارش فارسی آخرین رویداد
}

// ═══ مقداردهی اولیه بر اساس رژیم (TK002) ═══
export function initLaw(c: Country, rng: () => number): LawState {
  const P = c.pol;
  const auth = c.govt === "authoritarian" || c.govt === "monarchy";
  const dem = c.govt === "democracy";
  const d = dev(c);
  return {
    proposalId: "", proposalName: "", proposalStage: "بدون طرح فعال", proposalMonths: 0,
    deliberationDepth: 0, proposalsMade: 0, adopted: 0, rejectedP: 0,
    coalitionCohesion: 82,
    lastSupport: 0,
    bureaucracyCap: clamp(34 + d * 44 + (P.corruption < 35 ? 10 : -6) + rng() * 10, 12, 95),
    ambition: clamp(20 + Object.keys(P.policies ?? {}).length * 8, 5, 100),
    compliance: clamp(45 + d * 30 - P.corruption * 0.25, 10, 95),
    inputLegit: clamp((dem ? 68 : auth ? 30 : 46) + (P.legitimacy - 50) * 0.25, 0, 100),
    performanceLegit: clamp(40 + c.approval * 0.4, 0, 100),
    proceduralLegit: clamp(P.courtIndependence * 0.45 + P.pressFreedom * 0.35 + (100 - P.corruption) * 0.2, 0, 100),
    trust: clamp(38 + d * 20 + (dem ? 12 : 0) - P.corruption * 0.3, 5, 92),
    grievPoor: clamp(28 + c.popS.poverty * 0.55 - c.wel * 1.6 + rng() * 8, 0, 100),
    grievMiddle: clamp(24 + (c.macro.inflation - 6) * 0.8 - (c.approval - 50) * 0.3 + rng() * 8, 0, 100),
    grievRich: clamp(18 + Math.max(0, c.tax - 32) * 0.8 + rng() * 10, 0, 100),
    grievUrban: clamp(22 + Math.max(0, c.macro.inflation - 10) * 0.9 + rng() * 8, 0, 100),
    grievRural: clamp(26 + Math.max(0, c.env.water - 45) * 0.5 + rng() * 8, 0, 100),
    grievYoung: clamp(24 + c.macro.unemployment * 1.9 + rng() * 8, 0, 100),
    grievOld: clamp(20 + rng() * 12 - (P.policies["pension_up"] ? 8 : 0), 0, 100),
    protestStage: 0, repression: auth ? 45 : 15, strikeDays: 0, escalationPressure: clamp(P.protestLevel * 0.5, 0, 100),
    autonomyPressure: 10 + rng() * 12, suppression: auth ? 35 : 10, accommodation: auth ? 5 : 18,
    milBudgetShare: clamp(c.macro.budgetPlan?.milS ?? 8, 1, 45),
    coupRisk: clamp(58 - P.militaryLoyalty * 0.6, 0, 100),
    coupCooldown: 0, coupCount: 0, coupedMonths: 0,
    revolutionaryMonths: 0, revolutions: 0,
    emergencySunset: 0, emergencyUses: 0,
    incPoor: 0, incMiddle: 0, incRich: 0, incUrban: 0, incRural: 0, incYoung: 0, incOld: 0,
    lastEvent: "—",
  };
}

// ═══ حلقهٔ ماهانه (TK002) ═══
export function lawMonthly(s: GameState, c: Country, st: LawState): void {
  const P = c.pol;
  const auth = c.govt === "authoritarian" || c.govt === "monarchy";
  const dem = c.govt === "democracy";
  const d = dev(c);
  const pol = P.policies ?? {};

  // ── FE03: ظرفیت بوروکراسی و شکاف پایبندی
  const provs = s.provinces[c.iso3];
  const govComp = provs && provs.length ? provs.reduce((a, p) => a + p.govComp, 0) / provs.length : 50;
  const capT = clamp(30 + d * 42 + govComp * 0.22 + (c.popS.eduSpend - 3) * 3 - P.corruption * 0.22 + (pol["dig_gov"] ? 7 : 0), 10, 96);
  st.bureaucracyCap = clamp(st.bureaucracyCap + (capT - st.bureaucracyCap) * 0.03, 8, 97);
  st.ambition = clamp(18 + Object.keys(pol).length * 8 + (auth ? 6 : 0), 5, 100);
  st.compliance = clamp(st.bureaucracyCap * 0.7 - st.ambition * 0.28 + c.stability * 0.18 + (100 - P.corruption) * 0.12, 5, 98);

  // ── FE02: انسجام ائتلاف (مبنای ریاضیات عبور قانون)
  const parties = Array.isArray(P.parties) ? P.parties : [];
  const govParties = parties.filter(p => P.rulingCoalition.includes(p.id));
  if (govParties.length > 0) {
    const mean = govParties.reduce((a, p) => a + p.ideo, 0) / govParties.length;
    const spread = govParties.reduce((a, p) => a + Math.abs(p.ideo - mean), 0) / govParties.length;
    st.coalitionCohesion = clamp(96 - spread * 55 - (govParties.length - 1) * 9 + (auth ? 8 : 0), 15, 100);
  } else st.coalitionCohesion = clamp(st.coalitionCohesion, 15, 100);

  // ── FE01: چرخهٔ طرح سیاستی — بررسی کمیسیون سپس رأیِ مجلس
  if (st.proposalId) {
    st.proposalMonths += 1;
    st.deliberationDepth = clamp(st.deliberationDepth + st.bureaucracyCap * 0.07 + P.courtIndependence * 0.025, 0, 100);
    st.proposalStage = st.proposalMonths < 2 ? "در کمیسیون تخصصی" : "در صحن علنی مجلس";
    if (st.proposalMonths >= 3) {
      const N = P.parliamentSeats > 0 ? P.parliamentSeats : 0;
      const govSeats = govParties.reduce((a, p) => a + p.seats, 0);
      const govShare = N > 0 ? govSeats / N : auth ? 0.7 : 0.45;
      // آرای عرضی: فشار افکار عمومی و نارضایتی طبقهٔ میانه مخالفان را جذب می‌کند
      const cross = (st.grievMiddle - 30) * 0.12 + (c.approval - 50) * 0.16 + st.deliberationDepth * 0.06;
      const supp = clamp(govShare * 100 * (st.coalitionCohesion / 100) + cross + (auth ? 14 : 0) + (P.parliamentSeats > 0 && (1 - govShare) > 0.45 ? -4 : 0), 0, 100);
      st.lastSupport = supp;
      const oppShare = N > 0 ? 1 - govShare : 0.3;
      const need = auth ? 45 : 52 + (oppShare > 0.45 ? 4 : 0) + (P.protestLevel > 65 ? 3 : 0);
      const pid = st.proposalId;
      if (supp >= need && st.compliance > 18) {
        P.policies[pid] = 1;                      // فعال‌سازی — اثرها توسط موتور (politics/economy) اعمال می‌شود
        P.policyCooldown[pid] = 0;
        st.adopted += 1;
        st.proposalStage = "تصویب و ابلاغ شد";
        st.lastEvent = "مجلس «" + st.proposalName + "» را با " + pct(supp) + " آرای موافق تصویب کرد.";
        c.approval = clamp(c.approval + 0.8, 0, 100);
      } else {
        P.policyCooldown[pid] = Math.max(P.policyCooldown[pid] ?? 0, 12);
        st.rejectedP += 1;
        st.proposalStage = "رد شد";
        st.lastEvent = "مجلس «" + st.proposalName + "» را رد کرد (" + pct(supp) + " موافق، لازم: " + pct(need) + ").";
      }
      st.proposalId = ""; st.proposalName = ""; st.proposalMonths = 0; st.deliberationDepth = 0;
    }
  }
  // سرد کردن دوره‌های انتظار سیاست‌ها (موتور این شمارنده را کاهش نمی‌دهد — اینجا انجام می‌شود)
  for (const k in P.policyCooldown) if (P.policyCooldown[k] > 0) P.policyCooldown[k] -= 1;

  // ── FE04: مشروعیت سه‌جزئی و اعتماد نهادی
  const living = c.sim?.living?.lifeQuality ?? clamp(45 + d * 30, 10, 90);
  st.inputLegit = clamp((dem ? 68 : auth ? 30 : 46) + (P.legitimacy - 50) * 0.25 - (c.couped ? 12 : 0), 0, 100);
  st.performanceLegit = clamp(34 + c.approval * 0.38 + (living - 55) * 0.22 - Math.max(0, c.macro.inflation - 12) * 0.5 - c.atWar.length * 4 + (c.sanctionedBy.length > 3 ? -5 : 0), 0, 100);
  st.proceduralLegit = clamp(P.courtIndependence * 0.45 + P.pressFreedom * 0.35 + (100 - P.corruption) * 0.2 - st.repression * 0.15, 0, 100);
  const blend = st.inputLegit * 0.34 + st.performanceLegit * 0.4 + st.proceduralLegit * 0.26;
  P.legitimacy = clamp(P.legitimacy + (blend - P.legitimacy) * 0.1, 0, 100);
  st.trust = clamp(st.trust + (clamp(blend * 0.75 + P.courtIndependence * 0.25, 0, 100) - st.trust) * 0.06, 0, 100);

  // ── FE05: مخازن نارضایتی گروه‌ها (هدف‌های ساختاری + رانش)
  const housing = c.sim?.housing?.priceToIncome ?? 8;
  const pension = c.sim?.pensions?.replacementRate ?? 40;
  const gTargets: [number, number, number, number, number, number, number] = [
    clamp(26 + c.popS.poverty * 0.55 - c.wel * 1.7 - (pol["subsidy_food"] ? 9 : 0) - (pol["uhc"] ? 7 : 0) + (c.popS.gini - 0.4) * 40, 0, 100),
    clamp(22 + (housing - 6) * 5 + Math.max(0, c.macro.inflation - 9) * 0.7 - (c.approval - 50) * 0.25 + (pol["flat_tax"] ? 6 : 0), 0, 100),
    clamp(16 + (pol["wealth_tax"] ? 16 : 0) + Math.max(0, c.tax - 34) * 0.8 + (pol["state_cap"] ? -4 : 0) - (c.macro.cycle > 0.3 ? 4 : 0), 0, 100),
    clamp(20 + Math.max(0, c.macro.inflation - 10) * 0.85 + (c.sim?.housing?.rentBurden ?? 30) * 0.15 - (pol["urban_rail"] ? 5 : 0) - (pol["housing"] ? 6 : 0), 0, 100),
    clamp(24 + Math.max(0, c.env.water - 45) * 0.55 + (100 - c.popS.urbanShare) * 0.06 - (pol["import_sub"] ? 4 : 0) - c.inf * 0.5 + st.autonomyPressure * 0.2, 0, 100),
    clamp(20 + c.macro.unemployment * 1.8 + (housing - 7) * 3 - (pol["free_edu"] ? 8 : 0) - (pol["sme_credit"] ? 6 : 0) - (pol["housing"] ? 6 : 0), 0, 100),
    clamp(18 + (42 - pension) * 0.6 - (pol["pension_up"] ? 12 : 0) + (pol["uhc"] ? -5 : 0) + c.popS.old * 40, 0, 100),
  ];
  const gKeys: (keyof LawState)[] = ["grievPoor", "grievMiddle", "grievRich", "grievUrban", "grievRural", "grievYoung", "grievOld"];
  gKeys.forEach((k, i) => { (st[k] as number) = clamp((st[k] as number) + (gTargets[i] - (st[k] as number)) * 0.07, 0, 100); });

  // ── FE11: اثرگذاری سیاست‌های فعال بر گروه‌ها (توضیح عینی توزیع منافع)
  const eff = st.compliance / 100;
  let dInc: [number, number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0, 0];
  for (const pid in pol) {
    const def = LAW_CATALOG[pid];
    if (!def) continue;
    for (let i = 0; i < 7; i++) {
      dInc[i] += def.w[i] * eff;
      // اثر مستقیم بر نارضایتی: منفعت → کاهش نارضایتی گروه هدف
      const gk = gKeys[i];
      (st[gk] as number) = clamp((st[gk] as number) - def.w[i] * 0.3, 0, 100);
    }
  }
  const iKeys: (keyof LawState)[] = ["incPoor", "incMiddle", "incRich", "incUrban", "incRural", "incYoung", "incOld"];
  iKeys.forEach((k, i) => { (st[k] as number) = clamp((st[k] as number) * 0.93 + dInc[i] * 1.4, -50, 50); });

  // ── FE06: پلکان تشدید اعتراض — فشار، مرحله، سرکوب، اعتصاب
  const gAvg = st.grievPoor * 0.24 + st.grievMiddle * 0.18 + st.grievRich * 0.08 + st.grievUrban * 0.14 + st.grievRural * 0.1 + st.grievYoung * 0.16 + st.grievOld * 0.1;
  st.escalationPressure = clamp(st.escalationPressure * 0.86 + (gAvg - 42) * 0.4 + (P.protestLevel - 42) * 0.3 + (P.legitimacy < 30 ? 7 : 0) + st.autonomyPressure * 0.08 - st.repression * 0.18, 0, 100);
  if (st.escalationPressure > 52 + st.protestStage * 11 && nextRand(s) < 0.16 + st.escalationPressure / 420) {
    st.protestStage = Math.min(4, st.protestStage + 1);
    if (st.protestStage >= 3) st.lastEvent = "اعتراض‌ها به مرحلهٔ «" + PROTEST_STAGES[st.protestStage] + "» رسید.";
  } else if (st.escalationPressure < 24 && st.protestStage > 0 && nextRand(s) < 0.18) {
    st.protestStage -= 1;
  }
  if (st.protestStage >= 2) {
    c.approval = clamp(c.approval - (st.protestStage >= 3 ? 1.6 : 0.7), 0, 100);
    P.protestLevel = clamp(P.protestLevel + (st.protestStage >= 3 ? 5 : 2), 0, 100);
  }
  if (st.protestStage >= 3) {
    c.stability = clamp(c.stability - (st.protestStage === 4 ? 2.2 : 1.2), 0, 100);
    c.gdpPc = Math.max(0.1, c.gdpPc * (st.protestStage === 4 ? 0.997 : 0.9987)); // خسارت تولید
    if (st.protestStage === 4) st.strikeDays += 2 + Math.floor(nextRand(s) * 4);
  }
  if (st.repression > 60) {
    // سرکوب سنگین: آرامش موقت، خشم پایدار، فرسایش آزادی
    if (st.protestStage > 0 && nextRand(s) < 0.25) st.protestStage -= 1;
    for (const k of gKeys) (st[k] as number) = clamp((st[k] as number) + 0.5, 0, 100);
    P.legitimacy = clamp(P.legitimacy - 0.5, 0, 100);
    P.pressFreedom = clamp(P.pressFreedom - 0.45, 2, 95);
  }
  P.protestLevel = clamp(P.protestLevel + (st.protestStage * 16 + gAvg * 0.3 - P.protestLevel) * 0.25, 0, 100);

  // ── FE07: ناآرامی منطقه‌ای — تجمیع استان‌ها، سرکوب/سازش
  if (provs && provs.length > 0) {
    const totPop = provs.reduce((a, p) => a + Math.max(0.01, p.pop), 0) || 1;
    const avgU = provs.reduce((a, p) => a + p.unrest, 0) / provs.length;
    const maxU = Math.max(...provs.map(p => p.unrest));
    const avgIns = provs.reduce((a, p) => a + p.insurgency, 0) / provs.length;
    st.autonomyPressure = clamp(avgU * 0.55 + maxU * 0.35 + avgIns * 0.7 + st.suppression * 0.12 - st.accommodation * 0.3 + (c.popS.urbanShare < 55 ? 4 : 0), 0, 100);
    if (st.suppression > 50) {
      const worst = [...provs].sort((a, b) => b.unrest - a.unrest)[0];
      worst.insurgency = clamp(worst.insurgency + 0.7, 0, 100); // سرکوب → چرخهٔ خشونت
      worst.unrest = clamp(worst.unrest + 0.3, 0, 100);
    }
    if (st.accommodation > 50) {
      const t2 = [...provs].sort((a, b) => b.unrest - a.unrest).slice(0, 2);
      for (const pr of t2) { pr.unrest = clamp(pr.unrest - 0.6, 0, 100); pr.insurgency = clamp(pr.insurgency - 0.3, 0, 100); }
      st.grievRural = clamp(st.grievRural - 0.4, 0, 100);
    }
    if (st.autonomyPressure > 65 && nextRand(s) < 0.12) {
      const hot = [...provs].sort((a, b) => b.unrest - a.unrest)[0];
      hot.unrest = clamp(hot.unrest + 4, 0, 100);
      st.lastEvent = "تنش منطقه‌ای در " + hot.name + " بالا گرفت (فشار خودمختاری " + pct(st.autonomyPressure) + ").";
    }
    void totPop;
  }

  // ── FE08: وفاداری نظامی، ریسک کودتا و اجرای کودتا
  st.milBudgetShare = clamp(c.macro.budgetPlan?.milS ?? (c.army * 0.045 * 12 / Math.max(0.05, gdpB(c)) * 100), 1, 45);
  const loyT = clamp(38 + st.milBudgetShare * 1.15 + c.forces.procurement * 0.55 - P.corruption * 0.22 + (auth ? 8 : 0) + (pol["nat_service"] ? 4 : 0) + (c.pol.policies["censor"] ? 2 : 0), 5, 96);
  P.militaryLoyalty = clamp(P.militaryLoyalty + (loyT - P.militaryLoyalty) * 0.07, 0, 100);
  const officerAnger = (60 - P.militaryLoyalty) * 0.9 + (50 - c.stability) * 0.5 + gAvg * 0.3 + (dem && c.approval < 30 ? 10 : 0) - (c.atWar.length ? 12 : 0); // جنگ 외ی وفاداری می‌سازد
  st.coupRisk = clamp(officerAnger - st.coupCooldown * 4 - P.courtIndependence * 0.12, 0, 100);
  if (st.coupCooldown > 0) st.coupCooldown -= 1;
  if (st.coupedMonths > 0) { st.coupedMonths -= 1; if (st.coupedMonths === 0) c.couped = false; }
  if (st.coupRisk > 55 && st.coupCooldown === 0 && nextRand(s) < 0.028 + st.coupRisk / 900) {
    // کودتا! (LAW-FE08)
    c.couped = true; st.coupedMonths = 3; st.coupCount += 1; st.coupCooldown = 36;
    c.govt = nextRand(s) < 0.75 ? "authoritarian" : "hybrid";
    c.approval = clamp(c.approval - 14, 0, 100);
    P.legitimacy = clamp(P.legitimacy - 28, 0, 100);
    c.stability = clamp(c.stability * 0.5 + 24, 0, 100);
    P.emergency = Math.max(P.emergency, 12);
    st.emergencySunset = Math.max(st.emergencySunset, 12);
    st.repression = clamp(st.repression + 30, 0, 100);
    P.militaryLoyalty = clamp(P.militaryLoyalty + 18, 0, 100); // خریج حاکم وفاداری می‌خرد
    st.protestStage = Math.min(st.protestStage, 1);
    st.lastEvent = "کودتا! ارتش قدرت را گرفت — حکومت نظامی اعلام شد و مشروعیت فروریخت.";
  }

  // ── FE09: انقلاب — شرایط انقلابی پیاپی، سپس یکی از سه خروجی
  const revolCond = P.protestLevel > 85 && P.legitimacy < 25 && st.protestStage >= 3;
  if (revolCond) st.revolutionaryMonths += 1;
  else st.revolutionaryMonths = Math.max(0, st.revolutionaryMonths - 1);
  if (st.revolutionaryMonths >= 4 && nextRand(s) < 0.12 + st.revolutionaryMonths * 0.012) {
    const roll = nextRand(s);
    st.revolutions += 1;
    st.revolutionaryMonths = 0;
    if (roll < 0.45) {
      // گذار دموکراتیک
      c.govt = "democracy"; c.elec = 6; c.approval = 58; c.stability = 34;
      P.legitimacy = 55; P.protestLevel = 30; P.pressFreedom = clamp(P.pressFreedom + 25, 2, 95);
      st.protestStage = 1; st.repression = 20;
      st.lastEvent = "انقلاب مردامی — رژیم سرنگون و گذار دموکراتیک آغاز شد.";
    } else if (roll < 0.75) {
      // خیزش سرکوب‌شده با خطر درگیری داخلی
      c.stability = clamp(c.stability - 18, 0, 100);
      const provs2 = s.provinces[c.iso3] ?? [];
      const worst2 = [...provs2].sort((a, b) => b.unrest - a.unrest).slice(0, 2);
      for (const pr of worst2) { pr.insurgency = clamp(pr.insurgency + 25, 0, 100); pr.unrest = clamp(pr.unrest + 15, 0, 100); }
      st.repression = clamp(st.repression + 25, 0, 100);
      st.lastEvent = "خیزش انقلابی سرکوب خونین شد — خطر درگیری مسلحانه در استان‌ها.";
    } else {
      // اقتدارگرای جدید (نجات‌دهندهٔ نظامی/بنیادگرا)
      c.govt = "authoritarian"; c.approval = 42; c.stability = 48;
      P.legitimacy = 28; P.protestLevel = 25; st.protestStage = 0; st.repression = 80;
      st.lastEvent = "انقلاب به قدرت‌گرفتن یک اقتدارگرای جدید انجامید.";
    }
    st.coupCooldown = Math.max(st.coupCooldown, 24);
    c.couped = false; st.coupedMonths = 0;
  }

  // ── FE10: وضعیت اضطراری — تثبیت موقت، فرسایش آزادی، بند غروب
  const emActive = P.emergency > 0 || st.emergencySunset > 0;
  if (st.emergencySunset > 0) st.emergencySunset -= 1;
  if (emActive) {
    c.stability = clamp(c.stability + 0.8, 0, 100);
    P.legitimacy = clamp(P.legitimacy - 0.45, 0, 100);
    P.pressFreedom = clamp(P.pressFreedom - 0.5, 2, 95);
    st.escalationPressure = clamp(st.escalationPressure - 4, 0, 100);
    if (st.emergencySunset === 0 && P.emergency <= 1) {
      P.legitimacy = clamp(P.legitimacy + 1.5, 0, 100);
      st.lastEvent = "وضعیت اضطراری قانوناً پایان یافت (بند غروب) — مشروعیت اندکی بازگشت.";
    }
  }

  // ── بازخورد نهایی: نارضایتی → محبوبیت
  c.approval = clamp(c.approval + (50 - gAvg) * 0.02, 0, 100);
  void dem;
}

// ═══ گاردهای مرزی (TK003) ═══
export function lawEdgeGuards(st: LawState): void {
  const f = (v: number, d: number, a = 0, b = 100) => clamp(isFinite(v) ? v : d, a, b);
  st.proposalMonths = f(st.proposalMonths, 0, 0, 24); st.deliberationDepth = f(st.deliberationDepth, 0, 0, 100);
  st.proposalsMade = f(st.proposalsMade, 0, 0, 1e6); st.adopted = f(st.adopted, 0, 0, 1e6); st.rejectedP = f(st.rejectedP, 0, 0, 1e6);
  st.coalitionCohesion = f(st.coalitionCohesion, 80, 5, 100); st.lastSupport = f(st.lastSupport, 0, 0, 100);
  st.bureaucracyCap = f(st.bureaucracyCap, 50, 8, 97); st.ambition = f(st.ambition, 20, 5, 100); st.compliance = f(st.compliance, 50, 5, 98);
  st.inputLegit = f(st.inputLegit, 50); st.performanceLegit = f(st.performanceLegit, 50);
  st.proceduralLegit = f(st.proceduralLegit, 50); st.trust = f(st.trust, 50, 0, 100);
  st.grievPoor = f(st.grievPoor, 30); st.grievMiddle = f(st.grievMiddle, 25); st.grievRich = f(st.grievRich, 20);
  st.grievUrban = f(st.grievUrban, 25); st.grievRural = f(st.grievRural, 28); st.grievYoung = f(st.grievYoung, 30); st.grievOld = f(st.grievOld, 22);
  st.protestStage = Math.round(f(st.protestStage, 0, 0, 4)); st.repression = f(st.repression, 25, 0, 100); st.strikeDays = f(st.strikeDays, 0, 0, 1e6);
  st.escalationPressure = f(st.escalationPressure, 20); st.autonomyPressure = f(st.autonomyPressure, 15);
  st.suppression = f(st.suppression, 15); st.accommodation = f(st.accommodation, 15); st.milBudgetShare = f(st.milBudgetShare, 8, 1, 45);
  st.coupRisk = f(st.coupRisk, 10); st.coupCooldown = f(st.coupCooldown, 0, 0, 60); st.coupCount = f(st.coupCount, 0, 0, 1e6); st.coupedMonths = f(st.coupedMonths, 0, 0, 12);
  st.revolutionaryMonths = f(st.revolutionaryMonths, 0, 0, 60); st.revolutions = f(st.revolutions, 0, 0, 1e6);
  st.emergencySunset = f(st.emergencySunset, 0, 0, 24); st.emergencyUses = f(st.emergencyUses, 0, 0, 1e6);
  st.incPoor = f(st.incPoor, 0, -50, 50); st.incMiddle = f(st.incMiddle, 0, -50, 50); st.incRich = f(st.incRich, 0, -50, 50);
  st.incUrban = f(st.incUrban, 0, -50, 50); st.incRural = f(st.incRural, 0, -50, 50);
  st.incYoung = f(st.incYoung, 0, -50, 50); st.incOld = f(st.incOld, 0, -50, 50);
  if (st.proposalId && !LAW_CATALOG[st.proposalId]) { st.proposalId = ""; st.proposalMonths = 0; st.proposalStage = "بدون طرح فعال"; }
  if (typeof st.proposalName !== "string" || !st.proposalName.length) st.proposalName = "";
  if (typeof st.proposalStage !== "string" || !st.proposalStage.length) st.proposalStage = "بدون طرح فعال";
  if (typeof st.lastEvent !== "string" || !st.lastEvent.length) st.lastEvent = "—";
}

// ═══ تصمیم‌های AI (TK004) — سیاست‌گذاری، سرکوب/سازش، اعلام اضطراری، ضدکودتا ═══
export function lawAiDecide(s: GameState, c: Country, st: LawState): void {
  const P = c.pol;
  const auth = c.govt === "authoritarian" || c.govt === "monarchy";
  const dem = c.govt === "democracy";
  const pol = P.policies ?? {};
  const cd = P.policyCooldown ?? {};

  // FE01: انتخاب طرح جدید بر اساس نیاز کشور — امتیازدهی به کاتالوگ
  if (!st.proposalId && nextRand(s) < 0.3) {
    let bestId = "", bestScore = -1;
    for (const pid in LAW_CATALOG) {
      const def = LAW_CATALOG[pid];
      if (pol[pid] || (cd[pid] ?? 0) > 0) continue;
      if (def.govt === "democracy" && c.govt !== "democracy" && c.govt !== "hybrid") continue;   // آزادی مطبوعات: دموکراتیک/نیمه
      if (def.govt === "authoritarian" && c.govt === "democracy") continue;                       // سانسور: غیردموکراتیک
      let sc = 1 + nextRand(s) * 2;
      if (c.popS.poverty > 30 && (def.cat === "رفاه" || pid === "housing")) sc += 4;
      if (c.macro.unemployment > 13 && (pid === "sme_credit" || pid === "nat_service" || pid === "housing")) sc += 3.5;
      if (P.corruption > 50 && (pid === "anti_corr" || pid === "dig_gov")) sc += 3.5;
      if (st.grievYoung > 55 && (pid === "free_edu" || pid === "housing" || pid === "sme_credit")) sc += 3;
      if (st.grievOld > 55 && pid === "pension_up") sc += 3;
      if (st.grievRural > 55 && (pid === "subsidy_food" || pid === "import_sub")) sc += 2.5;
      if (c.macro.cycle < -0.35 && (pid === "tech_park" || pid === "state_cap" || pid === "open_door")) sc += 2.5;
      if (c.env.pollution > 60 && (pid === "green_new" || pid === "carbon_tax")) sc += 2;
      if (auth && pid === "censor") sc += 3;
      if (dem && pid === "press_free") sc += 2;
      if (c.treasury < gdpB(c) * 0.01 && def.w[0] > 0.9) sc -= 2; // سیاست گران در خزانهٔ خالی
      if (sc > bestScore) { bestScore = sc; bestId = pid; }
    }
    if (bestId) {
      st.proposalId = bestId; st.proposalName = LAW_CATALOG[bestId].name; st.proposalStage = "طرح تقدیم مجلس شد";
      st.proposalMonths = 0; st.deliberationDepth = 8 + st.bureaucracyCap * 0.1; st.proposalsMade += 1;
    }
  }

  // FE06: انتخاب سطح سرکوب (پلکان اعتراض)
  const repT = st.protestStage >= 2 ? (auth ? 78 : c.govt === "hybrid" ? 52 : 26) : auth ? 42 : 15;
  st.repression = clamp(st.repression + (repT - st.repression) * 0.22, 0, 100);
  // سازش دموکراتیک: رفاه بیشتر به‌جای سرکوب
  if (st.protestStage >= 2 && !auth && c.treasury > gdpB(c) * 0.02) {
    c.wel = clamp(c.wel + 0.25, 1, 16);
    st.escalationPressure = clamp(st.escalationPressure - 3, 0, 100);
  }

  // FE07: سرکوب یا سازش منطقه‌ای
  if (st.autonomyPressure > 55) {
    if (auth) {
      st.suppression = clamp(st.suppression + 6, 0, 100);
      st.accommodation = clamp(st.accommodation - 3, 0, 100);
    } else {
      st.accommodation = clamp(st.accommodation + 6, 0, 100);
      c.treasury -= gdpB(c) * 0.0003; // سرمایه‌گذاری در منطقه‌های ناآرام
    }
  } else {
    st.suppression = clamp(st.suppression - 2, 0, 100);
    st.accommodation = clamp(st.accommodation - 1, 0, 100);
  }

  // FE10: اعلام وضعیت اضطراری در بحران
  if (st.protestStage >= 3 && c.stability < 45 && P.emergency === 0 && st.emergencySunset === 0 && nextRand(s) < 0.25) {
    P.emergency = 12;
    st.emergencySunset = 12;
    st.emergencyUses += 1;
    c.stability = clamp(c.stability + 6, 0, 100);
    P.legitimacy = clamp(P.legitimacy - 8, 0, 100);
    st.lastEvent = "دولت وضعیت اضطراری ۱۲ماهه با بند غروب اعلام کرد.";
  }

  // FE08: ضدکودتا — خرید وفاداری ارتش
  if (st.coupRisk > 45 && c.treasury > gdpB(c) * 0.012) {
    c.forces.procurement = clamp(c.forces.procurement + 1.5, 0, 25);
    c.treasury -= gdpB(c) * 0.0015;
    P.militaryLoyalty = clamp(P.militaryLoyalty + 2, 0, 100);
    if (st.coupRisk > 65 && auth && nextRand(s) < 0.3) {
      // تصفیهٔ افسران ناراضی: وفاداری بالا، فساد و محبوبیت پایین
      P.militaryLoyalty = clamp(P.militaryLoyalty + 4, 0, 100);
      P.corruption = clamp(P.corruption + 2, 0, 100);
      c.approval = clamp(c.approval - 3, 0, 100);
      st.lastEvent = "دولت افسران ناراضی را تصفیه کرد — وفاداری ارتش بالا ولی فساد بیشتر شد.";
    }
  }

  // FE04: سرمایه‌گذاری در اعتماد نهادی دموکراسی‌ها
  if (st.trust < 35 && dem && nextRand(s) < 0.12) {
    P.pressFreedom = clamp(P.pressFreedom + 1.5, 2, 95);
    P.courtIndependence = clamp(P.courtIndependence + 1, 0, 100);
  }
  // لغو سیاست نامحبوب در فشار شدید
  if (st.protestStage >= 3 && Object.keys(pol).length > 2 && nextRand(s) < 0.15) {
    const bad = Object.keys(pol).sort((a, b) => {
      const wa = LAW_CATALOG[a] ? LAW_CATALOG[a].w[0] + LAW_CATALOG[a].w[5] : 0;
      const wb = LAW_CATALOG[b] ? LAW_CATALOG[b].w[0] + LAW_CATALOG[b].w[5] : 0;
      return wa - wb;
    })[0];
    if (bad && LAW_CATALOG[bad] && LAW_CATALOG[bad].w[0] < 0) {
      delete P.policies[bad];
      P.policyCooldown[bad] = 10;
      st.lastEvent = "تحت فشار خیابان، سیاست «" + LAW_CATALOG[bad].name + "» لغو شد.";
    }
  }
}

// ═══ فید UI (TK005) ═══
export function lawFeed(c: Country, st: LawState): FeedSection[] {
  const P = c.pol;
  const tone = (x: number, bad: number, good: number) => (x <= bad ? "bad" : x >= good ? "good" : "warn") as "bad" | "good" | "warn";
  const active = Object.keys(P.policies ?? {}).length;
  const stageFa = PROTEST_STAGES[Math.round(clamp(st.protestStage, 0, 4))];
  return [
    {
      title: "قانون‌گذاری و ظرفیت اجرا",
      rows: [
        { k: "سیاست‌های فعال", v: fa(active) + " سیاست", tone: active > 8 ? "warn" : "neutral" },
        { k: "طرح در جریان", v: st.proposalId ? st.proposalName + " — " + st.proposalStage : "—", tone: "neutral" },
        { k: "طرح‌های ارائه‌شده", v: fa(st.proposalsMade) + " (تصویب " + fa(st.adopted) + " / رد " + fa(st.rejectedP) + ")", tone: st.rejectedP > st.adopted + 2 ? "warn" : "neutral" },
        { k: "آرای موافق آخرین رأی", v: st.lastSupport > 0 ? pct(st.lastSupport) : "—", tone: "neutral" },
        { k: "انسجام ائتلاف", v: pct(st.coalitionCohesion), tone: tone(st.coalitionCohesion, 55, 75) },
        { k: "ظرفیت بوروکراسی", v: pct(st.bureaucracyCap), tone: tone(st.bureaucracyCap, 45, 70) },
        { k: "پایبندی واقعی (Compliance)", v: pct(st.compliance), tone: tone(st.compliance, 45, 70) },
        { k: "جاه‌طلبی بستهٔ سیاستی", v: pct(st.ambition), tone: st.ambition > st.bureaucracyCap ? "bad" : "good" },
      ],
    },
    {
      title: "مشروعیت و اعتماد نهادی",
      rows: [
        { k: "مشروعیت نهادی (کل)", v: pct(P.legitimacy), tone: tone(P.legitimacy, 40, 65) },
        { k: "مشروعیت ورودی (رأی)", v: pct(st.inputLegit), tone: tone(st.inputLegit, 40, 65) },
        { k: "مشروعیت عملکردی", v: pct(st.performanceLegit), tone: tone(st.performanceLegit, 40, 65) },
        { k: "مشروعیت رویه‌ای", v: pct(st.proceduralLegit), tone: tone(st.proceduralLegit, 40, 65) },
        { k: "اعتماد نهادی جامعه", v: pct(st.trust), tone: tone(st.trust, 40, 65) },
        { k: "استقلال دادگاه‌ها", v: pct(P.courtIndependence), tone: tone(P.courtIndependence, 40, 65) },
        { k: "آزادی مطبوعات", v: pct(P.pressFreedom), tone: tone(P.pressFreedom, 35, 60) },
      ],
    },
    {
      title: "نارضایتی و پلکان اعتراض",
      rows: [
        { k: "مرحلهٔ اعتراض", v: stageFa, tone: st.protestStage >= 3 ? "bad" : st.protestStage >= 2 ? "warn" : "good" },
        { k: "سطح اعتراض کشور", v: pct(P.protestLevel), tone: tone(100 - P.protestLevel, 45, 65) },
        { k: "نارضایتی فقیران", v: pct(st.grievPoor), tone: tone(100 - st.grievPoor, 45, 65) },
        { k: "نارضایتی طبقهٔ میانه", v: pct(st.grievMiddle), tone: tone(100 - st.grievMiddle, 45, 65) },
        { k: "نارضایتی جوانان", v: pct(st.grievYoung), tone: tone(100 - st.grievYoung, 45, 65) },
        { k: "نارضایتی سالمندان", v: pct(st.grievOld), tone: tone(100 - st.grievOld, 45, 65) },
        { k: "شدت سرکوب", v: pct(st.repression), tone: st.repression > 65 ? "bad" : st.repression > 40 ? "warn" : "good" },
        { k: "روزهای اعتصاب (تجمعی)", v: fa(st.strikeDays) + " روز", tone: st.strikeDays > 30 ? "bad" : "neutral" },
      ],
    },
    {
      title: "امنیت داخلی، منطقه و اثرگذاری",
      rows: [
        { k: "فشار خودمختاری منطقه‌ای", v: pct(st.autonomyPressure), tone: tone(100 - st.autonomyPressure, 45, 70) },
        { k: "سرکوب / سازش منطقه‌ای", v: pct(st.suppression) + " / " + pct(st.accommodation), tone: st.suppression > st.accommodation + 25 ? "warn" : "neutral" },
        { k: "وفاداری ارتش", v: pct(P.militaryLoyalty), tone: tone(P.militaryLoyalty, 45, 65) },
        { k: "ریسک کودتا", v: pct(st.coupRisk), tone: st.coupRisk > 55 ? "bad" : st.coupRisk > 30 ? "warn" : "good" },
        { k: "کودتاها / انقلاب‌ها", v: fa(st.coupCount) + " / " + fa(st.revolutions), tone: st.coupCount + st.revolutions > 0 ? "bad" : "good" },
        { k: "وضعیت اضطراری", v: (P.emergency > 0 || st.emergencySunset > 0) ? "فعال — " + fa(Math.max(P.emergency, st.emergencySunset)) + " ماه مانده تا غروب" : "غیرفعال", tone: P.emergency > 0 || st.emergencySunset > 0 ? "warn" : "good" },
        { k: "اثر سیاست‌ها بر فقیران", v: (st.incPoor >= 0 ? "+" : "") + fa(st.incPoor.toFixed(1)), tone: st.incPoor > 3 ? "good" : st.incPoor < -3 ? "bad" : "neutral" },
        { k: "اثر سیاست‌ها بر جوانان", v: (st.incYoung >= 0 ? "+" : "") + fa(st.incYoung.toFixed(1)), tone: st.incYoung > 3 ? "good" : st.incYoung < -3 ? "bad" : "neutral" },
        { k: "آخرین رویداد", v: st.lastEvent, tone: "neutral" },
      ],
    },
  ];
}

// ═══ تست‌های خودکار (TK006) — قطعی، بدون وابستگی به موتور ═══
function deepScan(x: unknown, path: string, errs: string[], depth = 0): void {
  if (depth > 6) return;
  if (typeof x === "number") { if (!isFinite(x)) errs.push(path + "=NaN/Inf"); return; }
  if (x === null || x === undefined) return;
  if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 40); i++) deepScan(x[i], path + "[" + i + "]", errs, depth + 1); return; }
  if (typeof x === "object") { for (const k of Object.keys(x as object)) deepScan((x as Record<string, unknown>)[k], path + "." + k, errs, depth + 1); }
}

export function lawTests(s: GameState): { name: string; ok: boolean; detail?: string }[] {
  const out: { name: string; ok: boolean; detail?: string }[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  const isos = ["IRN", "USA", "DEU"].filter(i => s.countries[i]).slice(0, 3);
  if (isos.length === 0) isos.push(...Object.keys(s.countries).slice(0, 2));
  try {
    for (const iso of isos) {
      const c = s.countries[iso];
      const st = initLaw(c, () => nextRand(s));
      (c as Country & { lawSt?: LawState }).lawSt = st;
    }
    for (let m = 0; m < 36; m++) for (const iso of isos) {
      const c = s.countries[iso];
      const st = (c as Country & { lawSt?: LawState }).lawSt!;
      lawMonthly(s, c, st); lawEdgeGuards(st); lawAiDecide(s, c, st);
    }
    const stOf = (iso: string) => (s.countries[iso] as Country & { lawSt?: LawState }).lawSt!;
    const det = isos.map(iso => iso + ": طرح=" + stOf(iso).proposalsMade + " تصویب=" + stOf(iso).adopted + " کودتا‌ریسک=" + stOf(iso).coupRisk.toFixed(0) + " مرحله=" + stOf(iso).protestStage).join(" | ");
    // ۱) مشروعیت و اعتماد در کران
    T("LAW: مشروعیت/اعتماد/مشروعیت‌های سه‌گانه در [۰، ۱۰۰]",
      isos.every(iso => { const st = stOf(iso); return [st.inputLegit, st.performanceLegit, st.proceduralLegit, st.trust, s.countries[iso].pol.legitimacy].every(x => x >= 0 && x <= 100 && isFinite(x)); }), det);
    // ۲) ریسک کودتا سالم و در کران
    T("LAW: ریسک کودتا در [۰، ۱۰۰] و منطقی",
      isos.every(iso => { const st = stOf(iso); return st.coupRisk >= 0 && st.coupRisk <= 100 && st.coupCount >= 0 && st.coupCount <= 12 && st.coupCooldown >= 0 && st.coupCooldown <= 60; }),
      isos.map(iso => iso + "=" + stOf(iso).coupRisk.toFixed(0)).join(","));
    // ۳) بدون NaN/Inf
    const errs: string[] = [];
    for (const iso of isos) deepScan(stOf(iso), iso, errs);
    T("LAW: بدون NaN/Inf در کل شِما", errs.length === 0, errs.slice(0, 3).join(","));
    // ۴) پلکان اعتراض
    T("LAW: مرحلهٔ اعتراض عددی صحیح در [۰، ۴]",
      isos.every(iso => { const p = stOf(iso).protestStage; return Number.isInteger(p) && p >= 0 && p <= 4; }));
    // ۵) نارضایتی گروه‌ها در کران
    T("LAW: نارضایتی همهٔ گروه‌ها در [۰، ۱۰۰]",
      isos.every(iso => { const st = stOf(iso); return [st.grievPoor, st.grievMiddle, st.grievRich, st.grievUrban, st.grievRural, st.grievYoung, st.grievOld].every(x => x >= 0 && x <= 100); }));
    // ۶) پایپ‌لاین سیاست پیش می‌رود
    T("LAW: چرخهٔ طرح سیاستی فعال شد (حداقل یک طرح در ۳۶ ماه)",
      isos.every(iso => stOf(iso).proposalsMade >= 1), isos.map(iso => iso + "=" + stOf(iso).proposalsMade).join(","));
    // ۷) سازگاری شمارنده‌ها
    T("LAW: سازگاری چرخهٔ حیات (تصویب+رد ≤ طرح‌ها)",
      isos.every(iso => stOf(iso).adopted + stOf(iso).rejectedP <= stOf(iso).proposalsMade), isos.map(iso => iso + ":" + stOf(iso).adopted + "+" + stOf(iso).rejectedP + "≤" + stOf(iso).proposalsMade).join(" "));
    // ۸) سیاست تصویب‌شده واقعاً در c.pol.policies ثبت و ردشده‌ها در انتظارند
    const adoptedOk = isos.every(iso => {
      const st = stOf(iso);
      const active = Object.keys(s.countries[iso].pol.policies ?? {});
      return st.adopted <= active.length + 1 && Object.keys(s.countries[iso].pol.policyCooldown ?? {}).every(k => (s.countries[iso].pol.policyCooldown[k] ?? 0) <= 12);
    });
    T("LAW: سیاست‌های پارلمان در policies/policyCooldown ثبت می‌شوند", adoptedOk);
    // ۹) اثرگذاری در کران
    T("LAW: اثرگذاری سیاست‌ها بر گروه‌ها در [−۵۰، ۵۰]",
      isos.every(iso => { const st = stOf(iso); return [st.incPoor, st.incMiddle, st.incRich, st.incUrban, st.incRural, st.incYoung, st.incOld].every(x => x >= -50 && x <= 50); }));
    // ۱۰) بند غروب وضعیت اضطراری
    T("LAW: بند غروب اضطراری هرگز بیش از ۲۴ ماه نیست",
      isos.every(iso => stOf(iso).emergencySunset >= 0 && stOf(iso).emergencySunset <= 24 && (s.countries[iso].pol.emergency ?? 0) <= 24));
    // ۱۱) پایبندی/ظرفیت در کران
    T("LAW: ظرفیت بوروکراسی و پایبندی در [۵، ۹۸]",
      isos.every(iso => { const st = stOf(iso); return st.bureaucracyCap >= 8 && st.bureaucracyCap <= 97 && st.compliance >= 5 && st.compliance <= 98; }));
    // ۱۲) حالت مرزی: مشروعیت صفر + وفاداری صفر + اعتراض ۹۹
    const ex = s.countries[isos[0]];
    const bak = { leg: ex.pol.legitimacy, loy: ex.pol.militaryLoyalty, prot: ex.pol.protestLevel, stab: ex.stability, govt: ex.govt, couped: ex.couped, emergency: ex.pol.emergency };
    try {
      ex.pol.legitimacy = 0; ex.pol.militaryLoyalty = 0; ex.pol.protestLevel = 99; ex.stability = 5;
      const stx = initLaw(ex, () => nextRand(s));
      stx.coupCooldown = 0; stx.coupRisk = 0;
      for (let m = 0; m < 24; m++) {
        ex.pol.legitimacy = Math.min(ex.pol.legitimacy, 3); ex.pol.militaryLoyalty = Math.min(ex.pol.militaryLoyalty, 6);
        lawMonthly(s, ex, stx); lawEdgeGuards(stx); lawAiDecide(s, ex, stx);
      }
      const e2: string[] = []; deepScan(stx, "ex", e2);
      T("LAW: حالت مرزی (مشروعیت ۰/وفاداری ۰/اعتراض ۹۹) بدون کرش و متناهی",
        e2.length === 0 && stx.coupCount + stx.revolutions >= 0 && stx.coupCount <= 24,
        "کودتا=" + stx.coupCount + " انقلاب=" + stx.revolutions + " خطا=" + e2.length);
    } catch (e) {
      T("LAW: حالت مرزی (مشروعیت ۰/وفاداری ۰/اعتراض ۹۹) بدون کرش و متناهی", false, String(e));
    } finally {
      ex.pol.legitimacy = bak.leg; ex.pol.militaryLoyalty = bak.loy; ex.pol.protestLevel = bak.prot;
      ex.stability = bak.stab; ex.govt = bak.govt; ex.couped = bak.couped; ex.pol.emergency = bak.emergency;
    }
  } catch (e) {
    T("LAW: اجرای بی‌خطای کل تست", false, String(e));
  }
  return out;
}
