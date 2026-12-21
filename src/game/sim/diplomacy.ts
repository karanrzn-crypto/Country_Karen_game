// ─── DIP: دیپلماسی عمیق — ۱۱ ویژگی WBS خانوادهٔ DIP (لایهٔ عمیق) ────────────
// قرارداد ماژول: initDip / dipMonthly / dipEdgeGuards / dipAiDecide / dipFeed / dipTests
// الگوبرداری‌شده از sim/pop.ts و sim/agriculture.ts (TK002..TK006)
// این ماژول سیاست‌های politics.ts/casusBelli و trade.ts را مکمل می‌کند (نه جایگزین):
// لایه‌بندی رابطه، چرخهٔ عمر معاهده، اعتبار، بسته‌های تحریم و بهانهٔ جنگ را عمیق می‌کند.
// قطعیت: تصادف فقط از nextRand(s) در Monthly/AiDecide یا rng در init.

import type { Country, GameState, TreatyKind } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";

// ═══ DIP-FE01: مدل لایه‌ای رابطه — ۶ لایه با آستانه و اثر رفتاری ═══
export type DipTierId = "hostile" | "cool" | "neutral" | "cordial" | "friendly" | "allied";
export interface DipTier {
  id: DipTierId; min: number; max: number; fa: string;
  envoyGain: number;      // اثر فرستاده در این لایه
  treatyWill: number;     // تمایل به پیمان (۰..۱)
  sanctionWilling: number; // تمایل به تحریم (۰..۱)
}
export const DIP_TIERS: DipTier[] = [
  { id: "hostile", min: -100, max: -50, fa: "خصمانه", envoyGain: 1, treatyWill: 0.05, sanctionWilling: 0.9 },
  { id: "cool", min: -50, max: -25, fa: "سرد", envoyGain: 3, treatyWill: 0.3, sanctionWilling: 0.5 },
  { id: "neutral", min: -25, max: 25, fa: "بی‌طرف", envoyGain: 5, treatyWill: 0.55, sanctionWilling: 0.15 },
  { id: "cordial", min: 25, max: 50, fa: "صمیمی", envoyGain: 6, treatyWill: 0.75, sanctionWilling: 0.05 },
  { id: "friendly", min: 50, max: 70, fa: "دوستانه", envoyGain: 7, treatyWill: 0.9, sanctionWilling: 0.02 },
  { id: "allied", min: 70, max: 100, fa: "متحدانه", envoyGain: 8, treatyWill: 1, sanctionWilling: 0 },
];
export function dipTierOf(rel: number): DipTier {
  const r = clamp(isFinite(rel) ? rel : 0, -100, 100);
  for (const t of DIP_TIERS) if (r >= t.min && r < t.max) return t;
  return r >= 100 ? DIP_TIERS[5] : DIP_TIERS[0];
}

// ═══ DIP-FE04: کاتالوگ معاهدات — شرایط استاندارد هر نوع (قرینهٔ نوع Treaty موتور) ═══
export interface TreatyTerms {
  kind: TreatyKind; nameFa: string; stdTariff: number; stdDuration: number; clausesFa: string[];
}
export const TREATY_CATALOG: Record<TreatyKind, TreatyTerms> = {
  trade: { kind: "trade", nameFa: "معاهدهٔ تجارت آزاد", stdTariff: 4, stdDuration: 60, clausesFa: ["کاهش تعرفهٔ متقابل", "بند فسخ در جنگ", "ساز و کار حل اختلاف"] },
  alliance: { kind: "alliance", nameFa: "پیمان اتحاد", stdTariff: 0, stdDuration: 0, clausesFa: ["دفاع مشترک", "مشورت امنیتی", "بند عدم جدا‌شدن یک‌جانبه"] },
  defense: { kind: "defense", nameFa: "پیمان دفاع متقابل", stdTariff: 0, stdDuration: 120, clausesFa: ["تحرک در صورت حملهٔ ثالث", "مانور مشترک", "خط ارتباطی دائم"] },
  nonaggression: { kind: "nonaggression", nameFa: "پیمان عدم تعرض", stdTariff: 6, stdDuration: 84, clausesFa: ["عدم تعرض", "داوری اختلافات مرزی", "پرهیز از تبلیحات دشمنانه"] },
  accession: { kind: "accession", nameFa: "پیمان الحاق", stdTariff: 2, stdDuration: 48, clausesFa: ["هم‌راستایی مقرراتی", "پذیرش استانداردها", "بند خروج با اطلاع قبلی"] },
  arms: { kind: "arms", nameFa: "معاهدهٔ کنترل تسلیحات", stdTariff: 0, stdDuration: 48, clausesFa: ["سقف خرید", "بازرسی متقابل", "اطلاع‌رسانی مانور"] },
  scientific: { kind: "scientific", nameFa: "پیمان علمی", stdTariff: 0, stdDuration: 36, clausesFa: ["تبادل پژوهشگر", "پروژهٔ مشترک", "سهم‌گذاری داده"] },
};

// ═══ DIP-FE09: بسته‌های تحریم بخشی با شدت، خستگی و مسیر رفع ═══
export type SanctionSector = "oil" | "finance" | "arms";
export const SANCTION_SECTOR_FA: Record<SanctionSector, string> = { oil: "انرژی", finance: "مالی", arms: "تسلیحانی" };
export interface SanctionPackage {
  targetIso: string;
  sectors: SanctionSector[];  // بخش‌های تحت تحریم
  severity: 1 | 2 | 3;        // ۱=سبک ۲=متوسط ۳=سنگین
  sinceMonth: number;
  fatigue: number;            // ۰..۱۰۰ خستگی تحریم
  gdpHitPct: number;          // آسیب سالانهٔ هدف (٪ تولید) — متناهی
  senderCostB: number;        // هزینهٔ سالانهٔ ما (میلیارد $)
  reliefTried: number;        // تلاش‌های رفع
}

// ═══ DIP-FE10: بهانهٔ جنگ نوع‌دار — ساختگی/واقعی با ریسک لو رفتن ═══
export type CasusType = "border" | "protection" | "retaking_core" | "preventive" | "humanitarian";
export const CASUS_FA: Record<CasusType, string> = {
  border: "تنش مرزی", protection: "حمایت از متحد", retaking_core: "بازپس‌گیری سرزمین اصلی",
  preventive: "جنگ پیشدستانه", humanitarian: "مداخلهٔ انسانی",
};
export interface CasusCase {
  targetIso: string;
  type: CasusType;
  justification: number;   // ۰..۱۰۰ مشروعیت بهانه
  fabricated: boolean;     // آیا بهانه ساخته‌شده است
  exposed: boolean;        // آیا لو رفته است
  applied: boolean;        // آیا اثر کاهش ضربهٔ ثبات اعمال شده
  createdMonth: number;
  stabilityHitMod: number; // ضریب کاهش ضربهٔ ثبات جنگ (۰..۱)
}

// ═══ DIP-FE06: چارچوب مذاکره — مدل مطلوبیت مسئله‌به‌مسئله ═══
export interface DipIssues {
  theirTariffCut: number;  // کاهش تعرفهٔ طرف مقابل (نقطه)
  ourTariffCut: number;    // کاهش تعرفهٔ ما
  theirVolume: number;     // تجارت هدف سهم آنها (میلیارد $)
  ourVolume: number;       // تجارت هدف سهم ما
  loan: number;            // وام ما به آنها (میلیارد $)
  techAccess: boolean;     // دسترسی فناورانه
}
export function dipNetUtility(x: DipIssues): number {
  // خالص سود ما از بستهٔ پیشنهادی — خالص و قطعی
  const their = x.theirTariffCut * 0.9 + x.theirVolume * 0.25 + x.loan * 0.06 + (x.techAccess ? 8 : 0);
  const ours = x.ourTariffCut * 1.15 + x.ourVolume * 0.18;
  return their - ours;
}
export function dipWouldAccept(netUtil: number, toughness: number, rel: number): boolean {
  // پذیرش وقتی مطلوبیت خالص مثبت و بالای قیمتی که سرسختی می‌گذارد
  const threshold = 18 * clamp(toughness, 0, 1) - clamp(rel, -100, 100) * 0.2;
  return netUtil >= threshold;
}
export interface DipStance {
  toughness: number;       // سرسختی مذاکره ۰..۱
  redLines: string[];      // خطوط قرمز فارسی
  lastNetUtility: number;
}

// ═══ DIP-FE08: پیشنهاد معاهده با قیمت‌گذاری اعتبار ═══
export interface DipTreatyOffer {
  id: number; targetIso: string; kind: TreatyKind;
  tariff: number; duration: number; upfrontB: number; durationPremium: number;
  month: number; noteFa: string;
}

// ═══ DIP-FE03: اقدامات دیپلماتیک — فرستاده/فراخواندن/اخراج/کانال پنهان ═══
export type DipActionKind = "envoy" | "recall" | "expel" | "backchannel";
export const DIP_ACTION_FA: Record<DipActionKind, string> = {
  envoy: "اعزام فرستاده", recall: "فراخواندن فرستاده", expel: "اخراج دیپلمات‌ها", backchannel: "کانال پنهان",
};
export interface DipActionLog { iso: string; kind: DipActionKind; month: number; costB: number; resultFa: string; }

// ═══ آینهٔ معاهده برای فید و مرورگر (DIP-FE11) ═══
export interface DipMirrorTreaty {
  id: number; kindFa: string; otherIso: string; otherNameFa: string;
  tariff: number; compliance: number; months: number; duration: number; broken: boolean;
}

// ═══ وضعیت دیپلماسی یک کشور (اعداد متناهی؛ کامنت فارسی) ═══
export interface DipState {
  credibility: number;      // ۰..۱۰۰ اعتبار (FE07)
  proneness: number;        // تمایل به اختلاف ارضی ۰..۱
  baselines: Record<string, number>;   // iso → پایهٔ رابطه (FE02)
  disputes: Record<string, boolean>;   // iso → اختلاف ارضی ادراک‌شده (FE02)
  cooldowns: Record<string, number>;   // iso → ماه مانده تا فرستادهٔ بعدی (FE03)
  actions: DipActionLog[];             // سقف ۱۶ (FE03)
  sanctionOut: Record<string, SanctionPackage>; // بسته‌های تحریم اعمالی ما (FE09)
  stances: Record<string, DipStance>;  // موضع مذاکره (FE06)
  offers: DipTreatyOffer[];            // سقف ۱۰ (FE08)
  casus: CasusCase[];                  // سقف ۶ (FE10)
  treatiesMirror: DipMirrorTreaty[];   // (FE11)
  lastViolations: { iso: string; month: number; compliance: number }[]; // سقف ۱۰ (FE05)
  threatFollowed: string[];            // isoهایی که تهدیدمان را عملی کردیم (FE07)
  credBook: { kind: string; month: number; delta: number }[]; // سقف ۲۴ (FE07)
  lastEvents: string[];                // سقف ۱۶ — برای انتشار توسط هاب
  nextLocalId: number;
}

// ─── ابزار مشترک ───
const capArr = <T,>(a: T[], n: number): T[] => (a.length > n ? a.slice(a.length - n) : a);
const relOf = (c: Country, iso: string): number => (isFinite(c.rel[iso]) ? (c.rel[iso] ?? 0) : 0);
function noteEvent(st: DipState, fa: string): void { st.lastEvents.unshift(fa); st.lastEvents = capArr(st.lastEvents, 16); }
function powDip(c: Country): number { return gdpB(c) * 0.001 + c.army * 0.5 + c.tech * 8; } // توان دیده‌شده در دیپلماسی

// ═══ مقداردهی اولیه — فقط rng پارامتر ═══
export function initDip(c: Country, rng: () => number): DipState {
  const baseCred = c.govt === "democracy" ? 68 : c.govt === "hybrid" ? 55 : c.govt === "monarchy" ? 58 : 45;
  return {
    credibility: clamp(baseCred + (rng() - 0.5) * 12, 10, 95),
    proneness: clamp(rng() * (c.govt === "authoritarian" ? 1 : 0.6), 0.05, 1),
    baselines: {}, disputes: {}, cooldowns: {}, actions: [],
    sanctionOut: {}, stances: {}, offers: [], casus: [],
    treatiesMirror: [], lastViolations: [], threatFollowed: [],
    credBook: [], lastEvents: [], nextLocalId: 1,
  };
}

// ═══ DIP-FE02: ثبت تناظرها (تنها بار) و پایهٔ رابطه ═══
function registerCounterparts(s: GameState, c: Country, st: DipState): void {
  for (const o of Object.values(s.countries)) {
    if (o.iso3 === c.iso3) continue;
    if (st.baselines[o.iso3] !== undefined) continue;
    const regimeDist = (c.govt === "democracy" && o.govt === "authoritarian") || (c.govt === "authoritarian" && o.govt === "democracy") ? 1
      : c.govt !== o.govt ? 0.5 : 0;
    const ideoDist = Math.abs(clamp(c.personality.ideology, -1, 1) - clamp(o.personality.ideology, -1, 1));
    // اختلاف ارضی: احتمال بالا وقتی رابطه منفی و کشش ارضی خودمان زیاد است — قطعی بدون تصادف
    const dispute = st.proneness > 0.5 && relOf(c, o.iso3) < -20 && o.region === c.region;
    st.disputes[o.iso3] = dispute;
    st.baselines[o.iso3] = clamp(8 - ideoDist * 25 - regimeDist * 12 - (dispute ? 30 : 0) + (c.allies.includes(o.iso3) ? 20 : 0), -60, 60);
  }
}

// ═══ روند ماهانه — ثبت لایه، زوال به پایه، عمر معاهده، تحریم، اعتبار ═══
export function dipMonthly(s: GameState, c: Country, st: DipState): void {
  registerCounterparts(s, c, st);
  // ── FE02: زوال رابطه به سمت پایه (حداکثر ~۰٫۴۵ در ماه) — در جنگ زوال نمی‌کنیم
  if (!c.atWar.length) {
    for (const iso of Object.keys(c.rel)) {
      const base = st.baselines[iso] ?? 0;
      const cur = c.rel[iso] ?? 0;
      if (!isFinite(cur)) { c.rel[iso] = 0; continue; }
      c.rel[iso] = clamp(cur + clamp((base - cur) * 0.06, -0.45, 0.45), -100, 100);
    }
  }
  // ── FE05: چرخهٔ عمر معاهدات — فقط parties[0] اعمال می‌کند تا دوبار اجرا نشود
  const mine = s.treaties.filter(t => t.parties.includes(c.iso3));
  st.treatiesMirror = mine.map(t => {
    const other = t.parties.find(x => x !== c.iso3) ?? "?";
    return {
      id: t.id, kindFa: TREATY_CATALOG[t.kind]?.nameFa ?? t.kind, otherIso: other,
      otherNameFa: s.countries[other]?.name ?? other, tariff: t.tariff,
      compliance: t.compliance, months: t.months, duration: t.duration, broken: !!t.broken,
    };
  });
  for (const t of mine) {
    if (t.parties[0] !== c.iso3) continue;
    const other = t.parties.find(x => x !== c.iso3) ?? "?";
    const O = s.countries[other];
    if (!O || t.broken) continue;
    // رانش پایبندی: رابطه و اعتبار و تحریم و جنگ مؤثرند
    const drift = clamp(relOf(c, other) / 14 + (st.credibility - 50) / 25 + (O ? (O.pol.corruption > 60 ? -1 : 0) : 0)
      - (c.sanctionedBy.includes(other) ? 1.5 : 0) - (c.atWar.includes(other) ? 4 : 0) - (t.kind === "arms" ? 0.3 : 0), -8, 4);
    t.compliance = clamp(t.compliance + drift, 0, 100);
    // رویداد تخلف: عبور به زیر ۴۰
    if (t.compliance < 40) {
      if (!st.lastViolations.some(v => v.iso === other && s.monthCount - v.month < 6)) {
        st.lastViolations.push({ iso: other, month: s.monthCount, compliance: t.compliance });
        st.lastViolations = capArr(st.lastViolations, 10);
        c.rel[other] = clamp(relOf(c, other) - 8, -100, 100);
        O.rel[c.iso3] = clamp(relOf(O, c.iso3) - 5, -100, 100);
        st.credBook.push({ kind: "violation", month: s.monthCount, delta: -6 });
        st.credBook = capArr(st.credBook, 24);
        noteEvent(st, "تخلف در پایبندی معاهده با " + (O.name) + " — رابطه و اعتبار آسیب دید");
      }
      // پیشنهاد پرچم شکست: زیر ۲۰ معاهده عملاً شکسته می‌شود
      if (t.compliance < 20) {
        t.broken = true;
        noteEvent(st, "معاهده با " + O.name + " به دلیل پایبندی زیر ۲۰٪ شکسته اعلام شد");
      }
    }
    // تمدید نزدیک انقضا (FE05): رابطهٔ خوب + ۶ ماه مانده → تمدید
    if (t.duration > 0 && t.duration - t.months <= 6 && t.duration - t.months > 0 && relOf(c, other) > 40 && t.compliance > 50) {
      t.months = 0;
      noteEvent(st, "معاهدهٔ " + (TREATY_CATALOG[t.kind]?.nameFa ?? t.kind) + " با " + O.name + " نزدیک انقضا تمدید شد");
    }
  }
  // ── FE07: تهدیدِ عملی‌شده — وقتی جنگ با کسی که رابطهٔ ما با او خیلی منفی بود شروع شده
  for (const foe of c.atWar) {
    if (st.threatFollowed.includes(foe)) continue;
    if (relOf(c, foe) < -80) {
      st.threatFollowed.push(foe);
      st.credBook.push({ kind: "threat_followed", month: s.monthCount, delta: 8 });
      st.credBook = capArr(st.credBook, 24);
      noteEvent(st, "تهدید ما علیه " + (s.countries[foe]?.name ?? foe) + " عملی شد — اعتبار رفتاری بالا رفت");
    }
  }
  // ── FE09: خستگی/آسیب/رفع بسته‌های تحریم ما
  for (const tgt of Object.keys(st.sanctionOut)) {
    const pkg = st.sanctionOut[tgt];
    const T = s.countries[tgt];
    pkg.fatigue = clamp(pkg.fatigue + 0.5 + pkg.severity * 0.2, 0, 100);
    if (T) {
      // آسیب متناهی به هدف و هزینهٔ متناهی به خودمان (ماهانه)
      const dmg = Math.max(0, gdpB(T)) * clamp(pkg.gdpHitPct, 0, 30) / 100 / 12;
      T.treasury = Math.max(0, T.treasury - dmg);
      c.treasury = Math.max(0, c.treasury - Math.max(0, pkg.senderCostB) / 12);
      T.rel[c.iso3] = clamp(relOf(T, c.iso3) - 0.2, -100, 100);
    }
    if (pkg.fatigue > 80) {
      if (T && relOf(c, tgt) > -20) {
        // مسیر رفع: رابطه بهبود یافته — تحریم برداشته می‌شود
        if (T.sanctionedBy.includes(c.iso3)) T.sanctionedBy = T.sanctionedBy.filter(x => x !== c.iso3);
        delete st.sanctionOut[tgt];
        if (T) T.rel[c.iso3] = clamp(relOf(T, c.iso3) + 10, -100, 100);
        noteEvent(st, "تحریم علیه " + (T?.name ?? tgt) + " به دلیل خستگی و بهبود رابطه رفع شد");
      } else pkg.fatigue = 95; // بن‌بست: خستگی سقف می‌خورد اما رفع نمی‌شود
    }
  }
  // ── FE07: به‌روزرسانی اعتبار — میانگین پایبندی + دفتر وعده‌ها
  const comps = st.treatiesMirror.map(t => t.compliance).filter(x => isFinite(x));
  const avgComp = comps.length ? comps.reduce((a, b) => a + b, 0) / comps.length : 60;
  const target = clamp(avgComp * 0.6 + 40, 5, 100);
  st.credibility = clamp(st.credibility + (target - st.credibility) * 0.08, 0, 100);
  // ── FE03: تیک پایانی cooldownها
  for (const iso of Object.keys(st.cooldowns)) {
    st.cooldowns[iso] = Math.max(0, (st.cooldowns[iso] ?? 0) - 1);
    if ((st.cooldowns[iso] ?? 0) === 0) delete st.cooldowns[iso];
  }
}

// ═══ تصمیم‌های AI دیپلماتیک (TK004) — بازیکن مستثنا طبق قرارداد ═══
export function dipAiDecide(s: GameState, c: Country, st: DipState): void {
  if (c.iso3 === s.playerIso) return; // قرارداد عدالت: بازیکن خودش تصمیم می‌گیرد
  const gdp = Math.max(0.05, gdpB(c));
  const others = Object.values(s.countries).filter(o => o.iso3 !== c.iso3 && !c.atWar.includes(o.iso3));
  if (!others.length) return;
  // ── FE03: اعزام فرستاده به شرکای مهم (سرد تا دوستانه، بدون cooldown، خزانه سالم)
  if (nextRand(s) < 0.3) {
    const cand = others
      .filter(o => { const r = relOf(c, o.iso3); return r > -60 && r < 78 && (st.cooldowns[o.iso3] ?? 0) === 0; })
      .sort((a, b) => (relOf(c, b.iso3) + gdpB(b) * 0.01) - (relOf(c, a.iso3) + gdpB(a) * 0.01))[0];
    if (cand && c.treasury > gdp * 0.01) {
      const cost = gdp * 0.0002; // هزینهٔ فرستاده — متناهی و کوچک
      c.treasury -= cost;
      const tier = dipTierOf(relOf(c, cand.iso3));
      c.rel[cand.iso3] = clamp(relOf(c, cand.iso3) + tier.envoyGain, -100, 100);
      cand.rel[c.iso3] = clamp(relOf(cand, c.iso3) + Math.round(tier.envoyGain / 2), -100, 100);
      st.cooldowns[cand.iso3] = 6;
      st.actions.push({ iso: cand.iso3, kind: "envoy", month: s.monthCount, costB: cost, resultFa: "رابطه +" + tier.envoyGain });
      st.actions = capArr(st.actions, 16);
      noteEvent(st, "فرستاده به " + cand.name + " اعزام شد (لایهٔ " + dipTierOf(relOf(c, cand.iso3)).fa + ")");
    }
  }
  // ── FE03: کانال پنهان با دشمنِ نه‌چندان بد (احتیاط بالا لازم است)
  if (nextRand(s) < 0.12) {
    const foe = others.find(o => { const r = relOf(c, o.iso3); return r < -60 && r > -85; });
    if (foe) {
      if (nextRand(s) < 0.85) {
        c.rel[foe.iso3] = clamp(relOf(c, foe.iso3) + 3, -100, 100);
        st.actions.push({ iso: foe.iso3, kind: "backchannel", month: s.monthCount, costB: 0, resultFa: "کانال پنهان مثبت" });
      } else {
        // لو رفتن کانال: نتیجهٔ منفی
        c.rel[foe.iso3] = clamp(relOf(c, foe.iso3) - 6, -100, 100);
        st.actions.push({ iso: foe.iso3, kind: "backchannel", month: s.monthCount, costB: 0, resultFa: "کانال پنهان لو رفت" });
        noteEvent(st, "کانال پنهان با " + foe.name + " لو رفت — رابطه سردتر شد");
      }
      st.actions = capArr(st.actions, 16);
    }
  }
  // ── FE03: اخراج دیپلمات‌ها در خصومانگی شدید (اعتبار لازم داریم)
  if (nextRand(s) < 0.06 && st.credibility > 55) {
    const foe = others.find(o => relOf(c, o.iso3) < -85);
    if (foe) {
      c.rel[foe.iso3] = clamp(relOf(c, foe.iso3) - 10, -100, 100);
      foe.rel[c.iso3] = clamp(relOf(foe, c.iso3) - 10, -100, 100);
      st.actions.push({ iso: foe.iso3, kind: "expel", month: s.monthCount, costB: 0, resultFa: "اخراج دیپلمات‌ها" });
      st.actions = capArr(st.actions, 16);
      noteEvent(st, "دیپلمات‌های " + foe.name + " اخراج شدند");
    }
  }
  // ── FE08: پیشنهاد معاهده با قیمت‌گذاری اعتبارِ دیدنیِ طرف مقابل
  if (nextRand(s) < 0.25 && st.offers.length < 10) {
    const cand = others.find(o => relOf(c, o.iso3) > 55 && !s.treaties.some(t => !t.broken && t.parties.includes(c.iso3) && t.parties.includes(o.iso3)));
    if (cand) {
      // اعتبار عمومی طرف: میانگین پایبندی معاهدات او — دیده‌شونده از بیرون
      const theirTreaties = s.treaties.filter(t => t.parties.includes(cand.iso3) && !t.broken);
      const theirCred = theirTreaties.length ? theirTreaties.reduce((a, t) => a + t.compliance, 0) / theirTreaties.length : 60;
      const terms = TREATY_CATALOG.trade;
      let tariff = terms.stdTariff, duration = terms.stdDuration, upfrontB = 0, premium = 0;
      if (theirCred < 45) {
        // اعتبار پایین → پیش‌پرداخت می‌خواهیم و مدت را بلند‌تر قفل می‌کنیم
        upfrontB = gdp * 0.001;
        premium = 24;
        tariff += 2;
        duration += premium;
      }
      st.offers.push({
        id: st.nextLocalId++, targetIso: cand.iso3, kind: "trade",
        tariff, duration, upfrontB, durationPremium: premium, month: s.monthCount,
        noteFa: "پیشنهاد تجاری به " + cand.name + (theirCred < 45 ? " (با پیش‌پرداخت به دلیل اعتبار پایین او)" : ""),
      });
      noteEvent(st, st.offers[st.offers.length - 1].noteFa);
    }
  }
  // ── FE06: به‌روزرسانی موضع مذاکره برای ۳ طرف پرارتباط
  const key = others.map(o => ({ o, w: Math.abs(relOf(c, o.iso3)) })).sort((a, b) => b.w - a.w).slice(0, 3);
  for (const { o } of key) {
    st.stances[o.iso3] = {
      toughness: clamp(0.3 + Math.abs(relOf(c, o.iso3)) / 200 + (st.disputes[o.iso3] ? 0.2 : 0), 0, 1),
      redLines: st.disputes[o.iso3] ? ["سرزمین", "حاکمیت"] : ["تعرفهٔ زیر ۲"],
      lastNetUtility: 0,
    };
  }
  // ── FE10: ساخت پروندهٔ بهانهٔ جنگ علیه دشمن قوی‌تر یا ضعیف‌ترِ کینه‌دار
  if (nextRand(s) < 0.2 && st.casus.length < 6) {
    const foe = others.find(o => relOf(c, o.iso3) < -75 && !st.casus.some(k => k.targetIso === o.iso3));
    if (foe && powDip(c) > powDip(foe) * 1.1) {
      let type: CasusType = "preventive";
      let fabricated = false, justification = 55;
      if (st.disputes[foe.iso3]) { type = "border"; justification = 70; }
      else if (foe.atWar.some(x => c.allies.includes(x))) { type = "protection"; justification = 75; }
      else if (relOf(c, foe.iso3) < -90) { type = "retaking_core"; justification = 65; }
      else if (foe.stability < 30 && c.govt === "democracy") { type = "humanitarian"; justification = 60; }
      else if (clamp(c.personality.aggression, 0, 1) > 0.6) { type = "preventive"; justification = 50; }
      else { fabricated = true; justification = 40; } // ساخت بهانه — هزینهٔ سیاسی و ریسک لو رفتن
      st.casus.push({
        targetIso: foe.iso3, type, justification, fabricated, exposed: false, applied: false,
        createdMonth: s.monthCount, stabilityHitMod: justification / 100,
      });
      noteEvent(st, "پروندهٔ بهانهٔ جنگ («" + CASUS_FA[type] + "») علیه " + foe.name + (fabricated ? " — ساختگی" : "") + " باز شد");
    }
  }
  // لو رفتن بهانهٔ ساختگی و اعمال اثر کاهش ضربهٔ ثبات
  for (const k of st.casus) {
    if (k.fabricated && !k.exposed && nextRand(s) < 0.12) {
      k.exposed = true;
      k.justification = clamp(k.justification - 35, 0, 100);
      k.stabilityHitMod = k.justification / 100;
      const T = s.countries[k.targetIso];
      if (T) { c.rel[k.targetIso] = clamp(relOf(c, k.targetIso) - 8, -100, 100); T.rel[c.iso3] = clamp(relOf(T, c.iso3) - 8, -100, 100); }
      noteEvent(st, "بهانهٔ ساختگی علیه " + (T?.name ?? k.targetIso) + " لو رفت — مشروعیت صفر شد");
    }
    if (!k.applied && c.atWar.includes(k.targetIso) && k.justification >= 60) {
      k.applied = true;
      // جنگِ موجه: نصف ضربهٔ ثبات — جبران پیشینی
      c.stability = clamp(c.stability + 4, 0, 100);
      noteEvent(st, "جنگ با " + (s.countries[k.targetIso]?.name ?? k.targetIso) + " با بهانهٔ موجه آغاز شد — ضربهٔ ثبات کمتر");
    }
  }
  // حذف پرونده‌های کهنه (بالای ۲۴ ماه)
  st.casus = st.casus.filter(k => s.monthCount - k.createdMonth < 24);
}

// ═══ گاردهای مرزی (TK003) ═══
export function dipEdgeGuards(st: DipState): void {
  st.credibility = clamp(isFinite(st.credibility) ? st.credibility : 55, 0, 100);
  st.proneness = clamp(isFinite(st.proneness) ? st.proneness : 0.5, 0.05, 1);
  for (const iso of Object.keys(st.baselines)) st.baselines[iso] = clamp(isFinite(st.baselines[iso]) ? st.baselines[iso] : 0, -60, 60);
  for (const iso of Object.keys(st.cooldowns)) { st.cooldowns[iso] = Math.max(0, Math.floor(isFinite(st.cooldowns[iso]) ? st.cooldowns[iso] : 0)); if (!st.cooldowns[iso]) delete st.cooldowns[iso]; }
  st.actions = capArr(st.actions, 16);
  for (const a of st.actions) a.costB = Math.max(0, isFinite(a.costB) ? a.costB : 0);
  for (const tgt of Object.keys(st.sanctionOut)) {
    const p = st.sanctionOut[tgt];
    p.severity = (clamp(p.severity, 1, 3) | 0) as 1 | 2 | 3;
    p.fatigue = clamp(isFinite(p.fatigue) ? p.fatigue : 0, 0, 100);
    p.gdpHitPct = clamp(isFinite(p.gdpHitPct) ? p.gdpHitPct : 1, 0, 30);
    p.senderCostB = Math.max(0, isFinite(p.senderCostB) ? p.senderCostB : 0);
    p.reliefTried = Math.max(0, isFinite(p.reliefTried) ? p.reliefTried : 0);
    if (!Array.isArray(p.sectors) || p.sectors.length === 0) p.sectors = ["finance"];
  }
  for (const iso of Object.keys(st.stances)) {
    const s0 = st.stances[iso];
    s0.toughness = clamp(isFinite(s0.toughness) ? s0.toughness : 0.5, 0, 1);
    s0.lastNetUtility = isFinite(s0.lastNetUtility) ? s0.lastNetUtility : 0;
    if (!Array.isArray(s0.redLines)) s0.redLines = [];
  }
  st.offers = capArr(st.offers, 10);
  for (const o of st.offers) {
    o.tariff = clamp(isFinite(o.tariff) ? o.tariff : 4, 0, 60);
    o.duration = Math.max(0, isFinite(o.duration) ? o.duration : 60);
    o.upfrontB = Math.max(0, isFinite(o.upfrontB) ? o.upfrontB : 0);
    o.durationPremium = Math.max(0, isFinite(o.durationPremium) ? o.durationPremium : 0);
  }
  st.casus = capArr(st.casus, 6);
  for (const k of st.casus) {
    k.justification = clamp(isFinite(k.justification) ? k.justification : 50, 0, 100);
    k.stabilityHitMod = clamp(k.stabilityHitMod, 0, 1);
  }
  st.treatiesMirror = capArr(st.treatiesMirror, 14);
  for (const t of st.treatiesMirror) {
    t.compliance = clamp(isFinite(t.compliance) ? t.compliance : 80, 0, 100);
    t.tariff = clamp(isFinite(t.tariff) ? t.tariff : 4, 0, 60);
    t.months = Math.max(0, isFinite(t.months) ? t.months : 0);
  }
  st.lastViolations = capArr(st.lastViolations, 10);
  st.credBook = capArr(st.credBook, 24);
  st.threatFollowed = capArr(st.threatFollowed, 12);
  st.lastEvents = capArr(st.lastEvents, 16);
}

// ═══ فید UI (TK005) — مرورگر معاهده و لایه‌های رابطه (DIP-FE11) ═══
export function dipFeed(c: Country, st: DipState): FeedSection[] {
  const f0 = (x: number) => (isFinite(x) ? x.toFixed(0) : "—");
  const rels = Object.entries(c.rel).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0));
  const top = rels.slice(0, 6), bottom = rels.slice(-3).reverse();
  const tierRow = (iso: string, r: number): { k: string; v: string; tone: "good" | "bad" | "warn" | "neutral" } => {
    const t = dipTierOf(r);
    return { k: iso + " (" + t.fa + ")", v: f0(r), tone: t.id === "hostile" ? "bad" : t.id === "cool" ? "warn" : t.id === "allied" ? "good" : "neutral" };
  };
  const secs: FeedSection[] = [];
  secs.push({
    title: "لایه‌های رابطه",
    rows: [
      ...top.map(([iso, r]) => tierRow(iso, r ?? 0)),
      ...bottom.map(([iso, r]) => tierRow(iso, r ?? 0)),
      { k: "اختلافات ارضی ادراک‌شده", v: f0(Object.values(st.disputes).filter(Boolean).length), tone: Object.values(st.disputes).filter(Boolean).length > 2 ? "bad" : "good" },
    ],
  });
  secs.push({
    title: "معاهدات فعال",
    rows: st.treatiesMirror.length
      ? st.treatiesMirror.slice(0, 7).map(t => ({
        k: t.kindFa + " با " + t.otherNameFa,
        v: "پایبندی " + f0(t.compliance) + "٪ · تعرفهٔ " + f0(t.tariff) + "٪ · " + (t.duration > 0 ? f0(Math.max(0, t.duration - t.months)) + " ماه مانده" : "نامحدود"),
        tone: t.broken ? "bad" : t.compliance < 40 ? "bad" : t.compliance < 60 ? "warn" : "good",
      }))
      : [{ k: "معاهدهٔ فعالی ندارد", v: "—", tone: "warn" as const }],
  });
  secs.push({
    title: "اعتبار و حافظهٔ دیپلماتیک",
    rows: [
      { k: "اعتبار (۰..۱۰۰)", v: f0(st.credibility), tone: st.credibility < 40 ? "bad" : st.credibility > 65 ? "good" : "warn" },
      { k: "تخلف‌های اخیر", v: f0(st.lastViolations.length), tone: st.lastViolations.length ? "bad" : "good" },
      { k: "تهدیدهای عملی‌شده", v: f0(st.threatFollowed.length), tone: "neutral" },
      ...st.credBook.slice(-3).reverse().map(b => ({ k: "دفتر اعتبار: " + b.kind, v: (b.delta > 0 ? "+" : "") + b.delta, tone: b.delta > 0 ? "good" as const : "bad" as const })),
    ],
  });
  secs.push({
    title: "تحریم‌ها و بهانهٔ جنگ",
    rows: [
      { k: "بسته‌های تحریم اعمالی", v: f0(Object.keys(st.sanctionOut).length), tone: Object.keys(st.sanctionOut).length ? "warn" : "good" },
      ...Object.values(st.sanctionOut).slice(0, 3).map((p): { k: string; v: string; tone: "warn" | "neutral" } => ({
        k: "تحریم " + (p.targetIso) + " (" + p.sectors.map(x => SANCTION_SECTOR_FA[x]).join("+") + ")",
        v: "شدت " + p.severity + " · خستگی " + f0(p.fatigue) + "٪",
        tone: p.fatigue > 70 ? "warn" : "neutral",
      })),
      ...st.casus.slice(0, 3).map((k): { k: string; v: string; tone: "bad" | "warn" | "neutral" } => ({
        k: "بهانهٔ " + CASUS_FA[k.type] + " علیه " + k.targetIso,
        v: "مشروعیت " + f0(k.justification) + "٪" + (k.fabricated ? " · ساختگی" : "") + (k.exposed ? " · لو رفته" : ""),
        tone: k.exposed ? "bad" : k.fabricated ? "warn" : "neutral",
      })),
    ],
  });
  secs.push({
    title: "رویدادهای دیپلماتیک اخیر",
    rows: [
      ...st.actions.slice(-5).reverse().map(a => ({ k: DIP_ACTION_FA[a.kind] + " — " + (a.iso), v: a.resultFa, tone: "neutral" as const })),
      ...st.lastEvents.slice(0, 4).map(e => ({ k: e.slice(0, 64), v: "", tone: "neutral" as const })),
    ],
  });
  return secs;
}

// ═══ تست‌ها (TK006) — حداقل ۸؛ همهٔ اعداد متناهی ═══
function scanFinite(x: unknown, path: string, errs: string[], depth = 0): void {
  if (depth > 6) return;
  if (typeof x === "number") { if (!isFinite(x)) errs.push(path + "=NaN/Inf"); return; }
  if (x === null || x === undefined) return;
  if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 50); i++) scanFinite(x[i], path + "[" + i + "]", errs, depth + 1); return; }
  if (typeof x === "object") { for (const k of Object.keys(x as object)) scanFinite((x as Record<string, unknown>)[k], path + "." + k, errs, depth + 1); }
}

export function dipTests(s: GameState): { name: string; ok: boolean; detail?: string }[] {
  const out: { name: string; ok: boolean; detail?: string }[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  const faRe = /[\u0600-\u06FF]/;
  const isos = ["USA", "IRN", "DEU", "PRK", "TUR"].filter(x => s.countries[x]);
  const states: Record<string, DipState> = {};
  for (const iso of isos) states[iso] = initDip(s.countries[iso], () => 0.37);
  try {
    for (let m = 0; m < 36; m++) {
      for (const iso of isos) {
        const c = s.countries[iso], st = states[iso];
        dipMonthly(s, c, st);
        dipEdgeGuards(st);
        dipAiDecide(s, c, st);
      }
      s.monthCount += 1;
    }
    // ۱) روابط در کران
    const relOk = Object.values(s.countries).every(c => Object.values(c.rel).every(v => isFinite(v) && v >= -100 && v <= 100));
    T("DIP: روابط همهٔ کشورها در [−۱۰۰، ۱۰۰]", relOk);
    // ۲) اعتبار در کران و متناهی
    const credOk = isos.every(iso => isFinite(states[iso].credibility) && states[iso].credibility >= 0 && states[iso].credibility <= 100);
    T("DIP: اعتبار در [۰، ۱۰۰] برای همه", credOk, isos.map(i => states[i].credibility.toFixed(0)).join("/"));
    // ۳) پایبندی معاهدات در کران
    const compOk = s.treaties.every(t => isFinite(t.compliance) && t.compliance >= 0 && t.compliance <= 100);
    T("DIP: پایبندی همهٔ معاهدات در [۰، ۱۰۰]", compOk, "تعداد: " + s.treaties.length);
    // ۴) آسیب تحریم متناهی — بسته‌های ما و خزانهٔ اهداف
    const pkgs = isos.flatMap(iso => Object.values(states[iso].sanctionOut));
    const dmgOk = pkgs.every(p => isFinite(p.gdpHitPct) && p.gdpHitPct >= 0 && p.gdpHitPct <= 30 && isFinite(p.senderCostB))
      && Object.values(s.countries).every(c => isFinite(c.treasury) && c.treasury >= 0);
    T("DIP: آسیب تحریم و خزانه‌ها متناهی", dmgOk, "بسته‌ها: " + pkgs.length);
    // ۵) رویداد تخلف ثبت می‌شود (معاهدهٔ کاشته‌شده با پایبندی ۳۸)
    const idV = s.nextId++;
    s.treaties.push({ id: idV, kind: "trade", parties: ["IRN", "USA"], months: 0, duration: 60, tariff: 4, compliance: 38 });
    s.countries.IRN.rel.USA = -90; s.countries.USA.rel.IRN = -90;
    for (let k = 0; k < 3; k++) { dipMonthly(s, s.countries.IRN, states.IRN); dipEdgeGuards(states.IRN); dipMonthly(s, s.countries.USA, states.USA); dipEdgeGuards(states.USA); }
    T("DIP: تخلف پایبندی ثبت و رابطه جریمه شد", states.IRN.lastViolations.length > 0, "تخلف‌ها: " + states.IRN.lastViolations.length);
    // ۶) تمدید نزدیک انقضا
    const idR = s.nextId++;
    s.treaties.push({ id: idR, kind: "trade", parties: ["DEU", "FRA"], months: 56, duration: 60, tariff: 4, compliance: 85 });
    if (s.countries.FRA) { s.countries.DEU.rel.FRA = 55; s.countries.FRA.rel.DEU = 55; }
    dipMonthly(s, s.countries.DEU, states.DEU); dipEdgeGuards(states.DEU);
    const tr = s.treaties.find(t => t.id === idR);
    T("DIP: تمدید معاهدهٔ نزدیک انقضا با رابطهٔ خوب", !!tr && tr.months < 10, tr ? "months=" + tr.months : "حذف شد");
    // ۶.ب) پس از کاشت‌ها: همهٔ معاهدات (شامل تخلف‌دار) در کرانِ پایبندی
    const compOk2 = s.treaties.every(t => isFinite(t.compliance) && t.compliance >= 0 && t.compliance <= 100 && isFinite(t.months) && isFinite(t.tariff));
    T("DIP: پایبندی معاهدات پس از کاشت هم در [۰، ۱۰۰]", compOk2, "تعداد: " + s.treaties.length);
    // ۷) احترام به cooldown فرستاده
    const envoys = states.IRN.actions.filter(a => a.kind === "envoy");
    let cdOk = true;
    for (let i = 0; i + 1 < envoys.length; i++) if (envoys[i + 1].month - envoys[i].month < 0) cdOk = false;
    const perIso = new Map<string, number[]>();
    for (const a of envoys) { const arr = perIso.get(a.iso) ?? (perIso.set(a.iso, []), perIso.get(a.iso)!); arr.push(a.month); }
    for (const [iso, ms] of perIso) for (let i = 0; i + 1 < ms.length; i++) if (ms[i + 1] - ms[i] < 6) cdOk = false;
    T("DIP: فاصلهٔ زمانی فرستاده‌ها ≥ ۶ ماه (cooldown)", cdOk, "اعزام‌ها: " + envoys.length);
    // ۸) فید غیرخالی و فارسی
    const feed = dipFeed(s.countries.IRN, states.IRN);
    const feedOk = feed.length >= 4 && feed.every(sec => sec.rows.length > 0 && faRe.test(sec.title));
    T("DIP: فید دیپلماسی غیرخالی و فارسی", feedOk, "بخش‌ها: " + feed.length);
    // ۹) مدل مذاکره: پذیرش با مطلوبیت مثبتِ بزرگ
    const acc1 = dipWouldAccept(40, 0.5, 20), acc0 = dipWouldAccept(-10, 0.9, -80);
    T("DIP: مدل مذاکره — پذیرش/رد منطقی", acc1 === true && acc0 === false, "acc(+)=" + acc1 + " acc(−)=" + acc0);
    // ۱۰) لایه‌بندی صحیح
    const tierOk = dipTierOf(-60).id === "hostile" && dipTierOf(0).id === "neutral" && dipTierOf(75).id === "allied" && dipTierOf(30).id === "cordial";
    T("DIP: لایه‌های رابطه با آستانه‌های درست", tierOk);
    // ۱۱) NaN عمیق
    const errs: string[] = [];
    for (const iso of isos) scanFinite(states[iso], "dip." + iso, errs);
    T("DIP: بدون NaN/Inf در کل DipState", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) {
    T("DIP: بدون خطای اجرا", false, String(e));
  }
  // ۱۲) حالت حدی: منزوی کامل
  try {
    const X = s.countries.PRK ?? s.countries[isos[0]];
    for (const o of Object.values(s.countries)) { if (o.iso3 !== X.iso3) { X.rel[o.iso3] = -100; o.rel[X.iso3] = -100; if (!X.sanctionedBy.includes(o.iso3)) X.sanctionedBy.push(o.iso3); } }
    X.allies = []; X.trade = [];
    const xst = initDip(X, () => 0.5);
    for (let m = 0; m < 12; m++) { dipMonthly(s, X, xst); dipEdgeGuards(xst); dipAiDecide(s, X, xst); s.monthCount += 1; }
    const errs: string[] = [];
    scanFinite(xst, "dip.extreme", errs);
    T("DIP: حالت حدی (منزوی کامل) بدون NaN و کارا", errs.length === 0 && xst.baselines && Object.keys(xst.baselines).length > 0, errs.slice(0, 3).join(","));
  } catch (e) {
    T("DIP: حالت حدی بدون خطا", false, String(e));
  }
  return out;
}
