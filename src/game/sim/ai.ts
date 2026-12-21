// ─── AI: هوش مصنوعی خودران کشورها — ۱۴ ویژگی WBS خانوادهٔ AIF (لایهٔ عمیق) ────
// قرارداد ماژول: initAi / aiMonthly / aiEdgeGuards / aiAiDecide / aiFeed / aiTests
// الگوبرداری‌شده از sim/pop.ts و sim/agriculture.ts (TK002..TK006)
// قطعیت: تصادف فقط از nextRand(s) در Monthly/AiDecide یا پارامتر rng در init.
// این ماژول نقش aiMonthly در systems.ts را در سطح عمیق هماهنگ می‌کند (نه جایگزین):
// systems.ts تصمیم‌های سطح‌کلان می‌ماند؛ اینجا هدف‌گذاری/حافظه/برنامه‌ریزی اضافه می‌شود.

import type { Country, GameState } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";

// ═══ AIF-FE01: سلسله‌مراتب و انتخاب هدف ═══
export type AiGoal =
  | "secure_regime"      // تأمین بقا
  | "grow_economy"       // رشد اقتصادی
  | "military_parity"    // برابری نظامی
  | "regional_dominance" // سیطرهٔ منطقه‌ای
  | "internal_stability" // ثبات داخلی
  | "alliance_building"; // پیمان‌سازی
export const AI_GOALS: AiGoal[] = [
  "secure_regime", "grow_economy", "military_parity", "regional_dominance", "internal_stability", "alliance_building",
];
export const AI_GOAL_FA: Record<AiGoal, string> = {
  secure_regime: "تأمین بقا",
  grow_economy: "رشد اقتصادی",
  military_parity: "برابری نظامی",
  regional_dominance: "سیطرهٔ منطقه‌ای",
  internal_stability: "ثبات داخلی",
  alliance_building: "پیمان‌سازی",
};

// ═══ AIF-FE02: ابعاد شخصیت (برداشت عمیق از c.personality + رژیم) ═══
export interface AiTraits {
  caution: number;            // احتیاط ۰..۱
  vindictiveness: number;     // کینه‌جویی ۰..۱ (عامل غِلغِل در FE06)
  dealMindedness: number;     // معامله‌گرایی ۰..۱
  ideologyCommitment: number; // التزام ایدئولوژیک ۰..۱
}

// ═══ AIF-FE03: برنامهٔ راهبردی با زیر-هدف‌ها و پیشرفت مورد انتظار ═══
export interface AiSubObjective {
  id: string;        // شناسهٔ انگلیسی
  labelFa: string;   // برچسب فارسی برای UI
  expected: number;  // پیشرفت مورد انتظار ۰..۱۰۰
  actual: number;    // پیشرفت واقعی ۰..۱۰۰
  confidence: number; // اطمینان ۰..۱ (FE04 بر همین بازبینی می‌شود)
}
export interface AiPlan {
  goal: AiGoal;
  createdAt: number;   // ماهِ ایجاد
  subs: AiSubObjective[]; // ۲ تا ۴ زیر-هدف (FE03)
  revisions: number;   // تعداد بازنگری (FE04)
}

// ═══ AIF-FE05/06: حافظهٔ راهبردی رویدادها با وزن و زوال ═══
export type AiMemoryKind =
  | "war_started" | "war_won" | "war_lost" | "war_draw"
  | "treaty_kept" | "treaty_broken"
  | "aid_given" | "aid_received"
  | "sanction_on_us" | "sanction_lifted";
export interface AiMemoryEvent {
  iso: string;        // طرف مقابل (نسبت به ما)
  kind: AiMemoryKind;
  month: number;      // ماهِ وقوع
  weight: number;     // وزن فعلی (زوال‌یابنده) — متناهی و ≥ ۰
  noteFa: string;     // شرح فارسی
}

// ═══ AIF-FE09: پیشنهادهای دیپلماتیک که AI طرح می‌کند (در st می‌مانند و از فید دیده می‌شوند) ═══
export interface AiProposal {
  id: number;
  targetIso: string;
  kind: "treaty" | "alliance" | "sanction" | "aid" | "join_org";
  detailFa: string;
  month: number;
  urgency: number; // ۰..۱
}

export type AiPosture = "defensive" | "aggressive" | "mobilize";
export const AI_POSTURE_FA: Record<AiPosture, string> = {
  defensive: "دفاعی", aggressive: "تهاجمی", mobilize: "بسیج کامل",
};

export type AiCrisisMode = "war" | "sanctions" | "market_crash" | null;

// ═══ وضعیت کامل AI یک کشور (همهٔ اعداد متناهی؛ کامنت‌ها فارسی) ═══
export interface AiState {
  goal: AiGoal;                 // هدف فعال (FE01)
  goalSince: number;            // ماهِ تنظیم هدف
  goalHistory: { goal: AiGoal; from: number; to: number; noteFa: string }[]; // سجل تغییر هدف (سقف ۱۲)
  plan: AiPlan | null;          // برنامهٔ فعال (FE03)
  traits: AiTraits;             // (FE02)
  posture: AiPosture;           // وضعیت نیروها (FE10)
  memory: AiMemoryEvent[];      // حافظهٔ رویداد (سقف ۶۰) (FE05)
  grudge: Record<string, number>; // کینهٔ هر طرف ۰..۱۰۰ (FE06)
  proposals: AiProposal[];      // سقف ۱۰ (FE09)
  reasons: string[];            // دلایل قابل ارائه به بازیکن — سقف ۱۲ (FE13)
  lastEvents: string[];         // رویدادها برای انتشار توسط هاب — سقف ۱۶
  budgetNudges: { tax: number; wel: number; inf: number; month: number }; // آخرین فشار بودجه‌ای (FE07)
  repression: number;           // ۰..۱۰۰ سرکوب در برابر اصلاح (FE08)
  crisis: { mode: AiCrisisMode; monthsLeft: number; causeFa: string };
  tickCounter: number;          // شمارندهٔ فراخوانی (FE12)
  lastDecideMonth: number;      // آخرین ماهِ اجرای کامل تصمیم (FE12)
  autopilot: boolean;           // خلبان خودکار بازیکن (پیش‌فرض خاموش — قرارداد عدالت FE14)
  fairnessBook: { rule: string; ok: boolean; noteFa: string }[]; // سقف ۲۴ (FE14)
  // — آینه‌های مشاهده‌ای برای تشخیص رویداد (FE05) —
  knownWars: Record<string, { side: "a" | "b"; lastScore: number; months: number }>;
  knownTreaties: Record<string, { parties: string[]; months: number; compliance: number }>;
  knownSanctionedBy: string[];
  nextLocalId: number; // شناسهٔ محلی پیشنهادها
}

// ─── صندوق ورودی رویدادهای بین-کشوری (کمک/تحریم) — ضعیف‌نقش‌شده روی GameState تا بین بازی‌ها نشت نکند ───
const INBOX: WeakMap<GameState, Record<string, AiMemoryEvent[]>> = new WeakMap();
function inboxPush(s: GameState, toIso: string, ev: AiMemoryEvent): void {
  const box = INBOX.get(s) ?? {};
  (box[toIso] ?? (box[toIso] = [])).push(ev);
  if (box[toIso].length > 24) box[toIso].shift();
  INBOX.set(s, box);
}
function inboxDrain(s: GameState, iso: string): AiMemoryEvent[] {
  const box = INBOX.get(s);
  if (!box || !box[iso] || box[iso].length === 0) return [];
  const out = box[iso];
  box[iso] = [];
  return out;
}

// ─── ابزارهای مشترک ───
const capArr = <T,>(a: T[], n: number): T[] => (a.length > n ? a.slice(a.length - n) : a);
export function aiPower(c: Country): number {
  // توان خام نظامی-اقتصادی (بدون وابستگی به military.ts — قرارداد import اجازه نمی‌دهد)
  const f = c.forces;
  return gdpB(c) * 0.5 + c.army * 0.35 + (f.ground + f.navy * 2.5 + f.air * 3) * 1.6
    + c.tech * 6 + (c.nuclearArmed ? 2500 : 0) + c.pop * 2;
}
function relOf(c: Country, iso: string): number { return c.rel[iso] ?? 0; }
// نام فارسی انواع معاهده برای رشته‌های کاربر
const TREATY_KIND_FA: Record<string, string> = {
  trade: "معاهدهٔ تجاری", alliance: "پیمان اتحاد", defense: "پیمان دفاعی", nonaggression: "عدم تعرض",
  accession: "الحاق", arms: "کنترل تسلیحات", scientific: "پیمان علمی",
};
function noteEvent(st: AiState, fa: string): void { st.lastEvents.unshift(fa); st.lastEvents = capArr(st.lastEvents, 16); }
function noteReason(st: AiState, fa: string): void { st.reasons.unshift(fa); st.reasons = capArr(st.reasons, 12); }

// ═══ مقداردهی اولیه — فقط rng پارامتر (بدون nextRand) ═══
export function initAi(c: Country, rng: () => number): AiState {
  const p = c.personality;
  const auth = c.govt === "authoritarian";
  // FE02: ویژگی‌ها از شخصیت پایه + همبستگی با نوع رژیم + نویز کوچک قطعی
  const traits: AiTraits = {
    caution: clamp(0.35 + (1 - clamp(p.risk, 0, 1)) * 0.45 + (auth ? 0.08 : 0) + (rng() - 0.5) * 0.2, 0.05, 0.95),
    vindictiveness: clamp(0.25 + clamp(p.aggression, 0, 1) * 0.45 + (auth ? 0.1 : 0) + (rng() - 0.5) * 0.25, 0.05, 0.95),
    dealMindedness: clamp(0.4 + (1 - Math.abs(clamp(p.ideology, -1, 1))) * 0.3 + (c.govt === "democracy" ? 0.1 : 0) + (rng() - 0.5) * 0.2, 0.05, 0.95),
    ideologyCommitment: clamp(Math.abs(clamp(p.ideology, -1, 1)) * (c.govt === "hybrid" ? 0.7 : 1) + (rng() - 0.5) * 0.2, 0.05, 0.95),
  };
  // هدف اولیه از وضعیت روز صفر
  const goal: AiGoal = c.stability < 45 || c.pol.protestLevel > 55 ? "internal_stability"
    : c.sanctionedBy.length >= 2 && traits.dealMindedness > 0.5 ? "alliance_building"
    : c.atWar.length ? "military_parity" : "grow_economy";
  const st: AiState = {
    goal, goalSince: 0, goalHistory: [],
    plan: null, traits, posture: "defensive",
    memory: [], grudge: {}, proposals: [], reasons: [], lastEvents: [],
    budgetNudges: { tax: 0, wel: 0, inf: 0, month: -1 },
    repression: c.govt === "authoritarian" ? 55 : 30,
    crisis: { mode: null, monthsLeft: 0, causeFa: "—" },
    tickCounter: 0, lastDecideMonth: -1, autopilot: false, fairnessBook: [],
    knownWars: {}, knownTreaties: {}, knownSanctionedBy: [...c.sanctionedBy],
    nextLocalId: 1,
  };
  st.plan = buildPlan(c, goal, 0);
  return st;
}

// ═══ AIF-FE12: زمان‌بندی چندعاملی — بزرگ‌ها (تقریب ۲۰ کشورِ برتر: تولید > ۳۰۰ میلیارد یا هسته‌ای) هر ماه؛
// بقیه هر سومین ماه. تابع خالص و قطعی — هاب و تست‌ها هر دو از همین استفاده می‌کنند.
export function aiShouldRun(c: Country, monthCount: number): boolean {
  if (gdpB(c) > 300 || c.nuclearArmed) return true;
  return monthCount % 3 === 0;
}

// ═══ AIF-FE01: امتیازدهی مطلوبیت هر هدف (خالص — بدون تصادف) ═══
export function aiGoalUtilities(s: GameState, c: Country, st: AiState): Record<AiGoal, number> {
  const gdp = Math.max(0.05, gdpB(c));
  const p = c.personality;
  // رقبای اصلی: روابط منفی، مرتب‌شده بر پایهٔ دشمنی
  const foes = Object.keys(c.rel)
    .filter(iso => iso !== c.iso3 && (c.rel[iso] ?? 0) < -50 && s.countries[iso])
    .map(iso => ({ iso, r: c.rel[iso] ?? 0, pow: aiPower(s.countries[iso]) }))
    .sort((a, b) => a.r - b.r);
  const rivalPow = foes.length ? Math.max(...foes.map(f => f.pow)) : 0;
  const ratio = rivalPow > 0 ? aiPower(c) / rivalPow : 2;
  const sanctionN = c.sanctionedBy.length;
  return {
    internal_stability: 20 + Math.max(0, 55 - c.stability) * 1.1 + Math.max(0, c.pol.protestLevel - 45) * 0.8 + (c.approval < 35 ? 15 : 0),
    secure_regime: 15 + (c.govt !== "democracy" ? Math.max(0, 60 - c.pol.legitimacy) * 0.8 : 0) + (c.pol.militaryLoyalty < 50 ? 14 : 0) + (c.pol.corruption > 60 ? 8 : 0),
    grow_economy: 30 + clamp(c.macro.unemployment * 1.5, 0, 25) + (c.treasury > gdp * 0.03 ? 8 : 0) + (c.macro.inflation < 12 ? 6 : 0) + st.traits.dealMindedness * 10,
    military_parity: 10 + (ratio < 0.85 ? (0.85 - ratio) * 90 : 0) + (c.atWar.length ? 18 : 0) + clamp(p.aggression, 0, 1) * 14 + (sanctionN >= 3 ? 10 : 0),
    regional_dominance: 8 + (ratio > 1.25 ? (ratio - 1.25) * 55 : 0) + clamp(p.aggression, 0, 1) * 22 + (c.nuclearArmed ? 8 : 0) - st.traits.caution * 12,
    alliance_building: 12 + (c.allies.length === 0 ? 16 : 0) + (sanctionN >= 2 ? 14 : 0) + st.traits.dealMindedness * 16 - c.allies.length * 3,
  };
}

// ═══ AIF-FE03: قالب برنامهٔ هر هدف — ۲ تا ۴ زیر-هدف با پیشرفت مورد انتظار ═══
function buildPlan(c: Country, goal: AiGoal, month: number): AiPlan {
  const T: Record<AiGoal, AiSubObjective[]> = {
    internal_stability: [
      { id: "welfare_expand", labelFa: "گسترش شبکهٔ رفاهی", expected: 55, actual: 0, confidence: 0.6 },
      { id: "price_control", labelFa: "مهار تورم و قیمت‌ها", expected: 60, actual: 0, confidence: 0.5 },
      { id: "order_keep", labelFa: "حفظ نظم شهری", expected: 70, actual: 0, confidence: 0.55 },
    ],
    secure_regime: [
      { id: "army_loyalty", labelFa: "وفاداری ارتش", expected: 70, actual: 0, confidence: 0.6 },
      { id: "elite_purge", labelFa: "مهار فساد نخبگان", expected: 55, actual: 0, confidence: 0.45 },
      { id: "legit_story", labelFa: "بازسازی مشروعیت", expected: 60, actual: 0, confidence: 0.5 },
    ],
    grow_economy: [
      { id: "infra_build", labelFa: "توسعهٔ زیرساخت", expected: 50, actual: 0, confidence: 0.65 },
      { id: "tech_invest", labelFa: "افزایش بودجهٔ پژوهش", expected: 45, actual: 0, confidence: 0.6 },
      { id: "trade_web", labelFa: "تنوع شرکای تجاری", expected: 60, actual: 0, confidence: 0.55 },
    ],
    military_parity: [
      { id: "force_modern", labelFa: "نوسازی تجهیزات", expected: 65, actual: 0, confidence: 0.5 },
      { id: "readiness_up", labelFa: "ارتقای آمادگی", expected: 70, actual: 0, confidence: 0.55 },
      { id: "procure_raise", labelFa: "بودجهٔ خرید تسلیحات", expected: 50, actual: 0, confidence: 0.5 },
    ],
    regional_dominance: [
      { id: "power_project", labelFa: "توان پروژکشن نیرو", expected: 60, actual: 0, confidence: 0.45 },
      { id: "org_leverage", labelFa: "نفوذ در سازمان‌ها", expected: 55, actual: 0, confidence: 0.5 },
      { id: "rival_contain", labelFa: "مهار رقیب منطقه‌ای", expected: 50, actual: 0, confidence: 0.4 },
    ],
    alliance_building: [
      { id: "treaty_web", labelFa: "تار معاهدات", expected: 55, actual: 0, confidence: 0.55 },
      { id: "partner_rel", labelFa: "گرم کردن روابط کلیدی", expected: 65, actual: 0, confidence: 0.6 },
      { id: "inst_join", labelFa: "الحاق نهادی", expected: 45, actual: 0, confidence: 0.5 },
    ],
  };
  return { goal, createdAt: month, subs: T[goal].slice(0, 2 + (c.govt === "democracy" ? 1 : 0) + 1), revisions: 0 };
}

// ═══ سنجش پیشرفت واقعی هر زیر-هدف از وضعیت کشور (خالص) ═══
function measureSub(s: GameState, c: Country, id: string): number {
  switch (id) {
    case "welfare_expand": return clamp(c.wel / 16 * 100, 0, 100);
    case "price_control": return clamp(100 - c.macro.inflation * 3, 0, 100);
    case "order_keep": return clamp(100 - c.pol.protestLevel, 0, 100);
    case "army_loyalty": return clamp(c.pol.militaryLoyalty, 0, 100);
    case "elite_purge": return clamp(100 - c.pol.corruption, 0, 100);
    case "legit_story": return clamp(c.pol.legitimacy, 0, 100);
    case "infra_build": return clamp(c.inf / 14 * 100, 0, 100);
    case "tech_invest": return clamp(c.tec.funding / 9 * 100, 0, 100);
    case "trade_web": return clamp(c.trade.length * 4, 0, 100);
    case "force_modern": return clamp(c.forces.equipment, 0, 100);
    case "readiness_up": return clamp(c.forces.readiness, 0, 100);
    case "procure_raise": return clamp(c.forces.procurement / 30 * 100, 0, 100);
    case "power_project": return clamp(c.army / 3000 * 100, 0, 100);
    case "org_leverage": return clamp(s.orgs.filter(o => o.members.includes(c.iso3)).length * 14, 0, 100);
    case "rival_contain": {
      const foes = Object.keys(c.rel).filter(iso => (c.rel[iso] ?? 0) < -50);
      return clamp(100 - foes.length * 9, 0, 100);
    }
    case "treaty_web": return clamp(s.treaties.filter(t => t.parties.includes(c.iso3) && !t.broken).length * 14, 0, 100);
    case "partner_rel": {
      const rels = Object.values(c.rel).filter(x => isFinite(x));
      if (!rels.length) return 0;
      return clamp(rels.reduce((a, b) => a + b, 0) / rels.length + 50, 0, 100);
    }
    case "inst_join": return clamp(s.orgs.filter(o => o.members.includes(c.iso3)).length * 14, 0, 100);
    default: return 0;
  }
}

// ═══ AIF-FE05: مشاهده‌گر جنگ‌ها — تشخیص شروع/پایان/پیروزی/شکست ═══
function observeWars(s: GameState, c: Country, st: AiState): void {
  const liveKeys = new Set<string>();
  for (const w of s.wars) {
    if (w.a !== c.iso3 && w.b !== c.iso3) continue;
    const key = w.a < w.b ? w.a + "|" + w.b : w.b + "|" + w.a;
    liveKeys.add(key);
    const side: "a" | "b" = w.a === c.iso3 ? "a" : "b";
    if (!st.knownWars[key]) {
      // جنگ تازه شروع شده — رویداد منفی نسبت به مقابل
      const foe = side === "a" ? w.b : w.a;
      st.memory.push({ iso: foe, kind: "war_started", month: s.monthCount, weight: 30, noteFa: "جنگ با " + (s.countries[foe]?.name ?? foe) + " آغاز شد" });
      st.grudge[foe] = clamp((st.grudge[foe] ?? 0) + 18, 0, 100);
      noteEvent(st, "شروع جنگ با " + (s.countries[foe]?.name ?? foe) + " در حافظهٔ راهبردی ثبت شد");
      st.memory = capArr(st.memory, 60);
    }
    st.knownWars[key] = { side, lastScore: w.score, months: w.months };
  }
  // جنگ‌های ناپدیدشده = پایان‌یافته
  for (const key of Object.keys(st.knownWars)) {
    if (liveKeys.has(key)) continue;
    const rec = st.knownWars[key];
    delete st.knownWars[key];
    const other = key.split("|").find(x => x !== c.iso3) ?? key;
    const mine = rec.side === "a" ? rec.lastScore : -rec.lastScore;
    const won = mine > 8, lost = mine < -8;
    st.memory.push({
      iso: other, kind: won ? "war_won" : lost ? "war_lost" : "war_draw",
      month: s.monthCount, weight: won ? 25 : lost ? 35 : 15,
      noteFa: won ? "پیروزی در جنگ با " + (s.countries[other]?.name ?? other)
        : lost ? "شکست در جنگ با " + (s.countries[other]?.name ?? other) : "جنگ با " + (s.countries[other]?.name ?? other) + " بدون نتیژه پایان یافت",
    });
    st.memory = capArr(st.memory, 60);
    noteEvent(st, (won ? "پیروزی: " : lost ? "شکست: " : "پایان: ") + "جنگ " + (s.countries[other]?.name ?? other) + " بسته شد");
    if (st.plan) for (const sub of st.plan.subs) sub.confidence = clamp(sub.confidence - (lost ? 0.25 : won ? 0.05 : 0.1), 0, 1); // FE04: تناقض رویداد
  }
}

// ═══ AIF-FE05: مشاهده‌گر معاهدات — پایبندی/شکست از دید ما ═══
function observeTreaties(s: GameState, c: Country, st: AiState): void {
  const live = new Set<number>();
  for (const t of s.treaties) {
    if (!t.parties.includes(c.iso3)) continue;
    live.add(t.id);
    const prev = st.knownTreaties[t.id];
    if (prev && t.months - prev.months >= 12 && t.compliance >= 55 && !t.broken) {
      // هر سالِ پایبندی، یک رویداد مثبت کوچک
      const other = t.parties.find(x => x !== c.iso3) ?? "?";
      st.memory.push({ iso: other, kind: "treaty_kept", month: s.monthCount, weight: 8, noteFa: "طرف مقابل به " + (TREATY_KIND_FA[t.kind] ?? t.kind) + " پایبند ماند" });
      st.memory = capArr(st.memory, 60);
    }
    st.knownTreaties[t.id] = { parties: [...t.parties], months: t.months, compliance: t.compliance };
  }
  for (const idStr of Object.keys(st.knownTreaties)) {
    const id = Number(idStr);
    if (live.has(id)) continue;
    const rec = st.knownTreaties[id];
    delete st.knownTreaties[id];
    const other = rec.parties.find(x => x !== c.iso3);
    if (!other || !s.countries[other]) continue;
    if (c.atWar.includes(other)) continue; // شکستِ ناشی از جنگ — موتور آن را حذف کرده
    // بدون جنگ و ناگهان حذف شده = از سوی مقابل فسخ/شکست شده
    st.memory.push({ iso: other, kind: "treaty_broken", month: s.monthCount, weight: 28, noteFa: (s.countries[other]?.name ?? other) + " معاهده را رعایت نکرد" });
    st.grudge[other] = clamp((st.grudge[other] ?? 0) + 12 + st.traits.vindictiveness * 25, 0, 100); // FE06: غِلغِل
    st.memory = capArr(st.memory, 60);
    noteEvent(st, "شکست معاهده از سوی " + (s.countries[other]?.name ?? other) + " — کینه ثبت شد");
    if (st.plan) for (const sub of st.plan.subs) if (sub.id === "treaty_web" || sub.id === "partner_rel") sub.confidence = clamp(sub.confidence - 0.3, 0, 1);
  }
}

// ═══ AIF-FE05: مشاهده‌گر تحریم‌ها ═══
function observeSanctions(s: GameState, c: Country, st: AiState): void {
  const now = c.sanctionedBy.filter(x => s.countries[x]);
  for (const iso of now) {
    if (st.knownSanctionedBy.includes(iso)) continue;
    st.memory.push({ iso, kind: "sanction_on_us", month: s.monthCount, weight: 34, noteFa: (s.countries[iso]?.name ?? iso) + " ما را تحریم کرد" });
    st.grudge[iso] = clamp((st.grudge[iso] ?? 0) + 30, 0, 100);
    noteEvent(st, "تحریم تازه از " + (s.countries[iso]?.name ?? iso));
    st.memory = capArr(st.memory, 60);
  }
  for (const iso of [...st.knownSanctionedBy]) {
    if (now.includes(iso)) continue;
    st.memory.push({ iso, kind: "sanction_lifted", month: s.monthCount, weight: 12, noteFa: "تحریم " + (s.countries[iso]?.name ?? iso) + " برداشته شد" });
    st.grudge[iso] = clamp((st.grudge[iso] ?? 0) - 12, 0, 100);
    st.memory = capArr(st.memory, 60);
  }
  st.knownSanctionedBy = now;
}

// ═══ روند ماهانهٔ AI — دفترچه‌نگاری + زوال حافظه + ارزیابی هدف/برنامه ═══
export function aiMonthly(s: GameState, c: Country, st: AiState): void {
  st.tickCounter += 1;
  // ۱) صندوق ورودی: رویدادهایی که دیگران برای ما ثبت کرده‌اند (مثل دریافت کمک)
  for (const ev of inboxDrain(s, c.iso3)) {
    st.memory.push(ev);
    st.memory = capArr(st.memory, 60);
    noteEvent(st, ev.noteFa);
  }
  // ۲) مشاهدهٔ جهان (FE05)
  observeWars(s, c, st);
  observeTreaties(s, c, st);
  observeSanctions(s, c, st);
  // ۳) زوال حافظه و کینه (FE06): رویدادهای اخیر سنگین‌ترند؛ نصف‌عمر ۲۴..۶۰ ماه بسته به کینه‌جویی
  const decay = 0.965 - st.traits.vindictiveness * 0.012; // کینه‌جوتر → زوال کندتر
  for (const ev of st.memory) ev.weight = clamp(ev.weight * decay, 0, 100);
  st.memory = st.memory.filter(ev => ev.weight >= 0.5 && isFinite(ev.weight));
  for (const iso of Object.keys(st.grudge)) {
    st.grudge[iso] = clamp((st.grudge[iso] ?? 0) * (0.993 - st.traits.vindictiveness * 0.006), 0, 100);
    if ((st.grudge[iso] ?? 0) < 1) delete st.grudge[iso];
  }
  // ۴) گام تصادفی ریز ویژگی‌ها (FE02) — قطعی از nextRand
  st.traits.caution = clamp(st.traits.caution + (nextRand(s) - 0.5) * 0.02, 0.05, 0.95);
  st.traits.vindictiveness = clamp(st.traits.vindictiveness + (nextRand(s) - 0.5) * 0.015, 0.05, 0.95);
  st.traits.dealMindedness = clamp(st.traits.dealMindedness + (nextRand(s) - 0.5) * 0.02, 0.05, 0.95);
  st.traits.ideologyCommitment = clamp(st.traits.ideologyCommitment + (nextRand(s) - 0.5) * 0.012, 0.05, 0.95);
  // ۵) تشخیص بحران (FE11)
  const prevMode = st.crisis.mode;
  if (c.atWar.length) st.crisis = { mode: "war", monthsLeft: 6, causeFa: "جنگ فعال" };
  else if (c.sanctionedBy.length >= 3) st.crisis = { mode: "sanctions", monthsLeft: 9, causeFa: "تحریم گسترده" };
  else if (c.macro.inflation > 30 || s.market.oil < 42) st.crisis = { mode: "market_crash", monthsLeft: 8, causeFa: "آشوب اقتصادی/بازار" };
  else if (st.crisis.monthsLeft > 0) {
    st.crisis.monthsLeft -= 1;
    if (st.crisis.monthsLeft === 0) st.crisis = { mode: null, monthsLeft: 0, causeFa: "—" };
  } else st.crisis = { mode: null, monthsLeft: 0, causeFa: "—" };
  if (prevMode !== st.crisis.mode && st.crisis.mode) noteEvent(st, "حالت بحران: " + st.crisis.causeFa);
  // ۶) ارزیابی مجدد هدف هر ۶ ماه (FE01) — با هیسترزیس برای پایداری
  const age = s.monthCount - st.goalSince;
  const crisisGate = st.crisis.mode ? 4 : 6;
  if (age >= crisisGate) {
    const u = aiGoalUtilities(s, c, st);
    const cur = u[st.goal] ?? 0;
    let best: AiGoal = st.goal, bestV = cur * 1.15 + 5; // فقط با برتری معنادار عوض می‌شود
    for (const g of AI_GOALS) if ((u[g] ?? 0) > bestV) { best = g; bestV = u[g] ?? 0; }
    if (best !== st.goal) {
      st.goalHistory.push({ goal: st.goal, from: st.goalSince, to: s.monthCount, noteFa: AI_GOAL_FA[st.goal] + " ← " + AI_GOAL_FA[best] });
      st.goalHistory = capArr(st.goalHistory, 12);
      noteEvent(st, "هدف راهبردی از «" + AI_GOAL_FA[st.goal] + "» به «" + AI_GOAL_FA[best] + "» تغییر کرد");
      noteReason(st, "[ماه " + s.monthCount + "] مطلوبیت هدف «" + AI_GOAL_FA[best] + "» (" + bestV.toFixed(0) + ") از هدف فعلی بالاتر رفت؛ اولویت عوض شد.");
      st.goal = best; st.goalSince = s.monthCount;
      st.plan = buildPlan(c, best, s.monthCount); // FE04: برنامهٔ نو
    }
  }
  // ۷) پیشرفت و اطمینان برنامه (FE03/FE04)
  if (st.plan) {
    for (const sub of st.plan.subs) {
      sub.actual = measureSub(s, c, sub.id);
      const gap = sub.actual - sub.expected;
      sub.confidence = clamp(sub.confidence + (gap >= -5 ? 0.04 : -0.05), 0, 1);
    }
    const avgConf = st.plan.subs.reduce((a, x) => a + x.confidence, 0) / Math.max(1, st.plan.subs.length);
    if (avgConf < 0.35 && s.monthCount - st.plan.createdAt >= 3) {
      // FE04: کنارگذاشتن برنامهٔ بی‌اعتماد
      st.plan = buildPlan(c, st.goal, s.monthCount);
      st.plan.revisions = 1;
      noteEvent(st, "برنامهٔ راهبردی به دلیل اطمینان پایین بازنویسی شد");
      noteReason(st, "[ماه " + s.monthCount + "] اطمینان میانگین برنامه به " + avgConf.toFixed(2) + " رسید؛ کل برنامه را بازنویسی کردم.");
    }
  } else st.plan = buildPlan(c, st.goal, s.monthCount);
}

// ═══ AIF-FE07/08/09/10/11: هستهٔ تصمیم — برای همهٔ کشورها یکسان (FE14)؛ بازیکن فقط با خلبان خودکار ═══
export function aiAiDecide(s: GameState, c: Country, st: AiState): void {
  // قرارداد عدالت: بازیکن از تصمیم‌گیری خودکار مستثناست مگر autopilot روشن باشد
  if (c.iso3 === s.playerIso && !st.autopilot) {
    st.fairnessBook.push({ rule: "player-excluded-by-contract", ok: true, noteFa: "بازیکن طبق قرارداد از AI مستثناست" });
    st.fairnessBook = capArr(st.fairnessBook, 24);
    return;
  }
  if (!aiShouldRun(c, s.monthCount)) return; // FE12: درجه‌بندی داخل ماژول هم رعایت می‌شود
  st.lastDecideMonth = s.monthCount;
  st.fairnessBook.push({ rule: "same-core-all-countries", ok: true, noteFa: "همان هستهٔ تصمیم برای همهٔ کشورها اجرا شد" });
  st.fairnessBook = capArr(st.fairnessBook, 24);
  decideEcon(s, c, st);
  decidePolitical(s, c, st);
  decideDiplomatic(s, c, st);
  decideMilitary(s, c, st);
  decideCrisis(s, c, st);
}

// ─── AIF-FE07: ماژول اقتصادی — فشارهای مالی فقط در بازهٔ ±۰٫۳ در ماه ───
function decideEcon(s: GameState, c: Country, st: AiState): void {
  const gdp = Math.max(0.05, gdpB(c));
  let dTax = 0, dWel = 0, dInf = 0;
  switch (st.goal) {
    case "internal_stability":
      dWel = +0.3; dTax = -0.2; break;                  // رفاه بیشتر، مالیات سبک‌تر
    case "grow_economy":
      dInf = +0.3; dTax = c.treasury > gdp * 0.05 ? -0.15 : +0.1; break; // زیرساخت و سرمایه
    case "military_parity": case "regional_dominance":
      dInf = -0.1; break;                               // زیرساخت را فدای نظامی نمی‌کنیم اما اضافه هم نمی‌دهیم
    case "secure_regime":
      dWel = c.govt === "authoritarian" ? -0.1 : +0.2; break; // اقتدارگرا: کوپن‌ها نه، امنیت بله
    case "alliance_building":
      dTax = -0.1; dInf = +0.1; break;                  // جذب شریک با اقتصاد بازتر
  }
  if (c.treasury < gdp * 0.008) dTax += 0.3;            // قیود خزانه‌ای بر همهٔ هدف‌ها حاکم است
  if (c.macro.inflation > 18) dWel -= 0.2;
  // اعمال در محدودهٔ مجاز موتور
  const before = { tax: c.tax, wel: c.wel, inf: c.inf };
  c.tax = clamp(c.tax + clamp(dTax, -0.3, 0.3), 5, 60);
  c.wel = clamp(c.wel + clamp(dWel, -0.3, 0.3), 1, 16);
  c.inf = clamp(c.inf + clamp(dInf, -0.3, 0.3), 0, 14);
  st.budgetNudges = { tax: c.tax - before.tax, wel: c.wel - before.wel, inf: c.inf - before.inf, month: s.monthCount };
  noteReason(st, "[ماه " + s.monthCount + "] با هدف «" + AI_GOAL_FA[st.goal] + "» بودجه را جابه‌جا کردم: مالیات " + (c.tax - before.tax).toFixed(2) + "، رفاه " + (c.wel - before.wel).toFixed(2) + "، زیرساخت " + (c.inf - before.inf).toFixed(2) + ".");
}

// ─── AIF-FE08: ماژول سیاسی — سرکوب در برابر اصلاح تحت اعتراض ───
function decidePolitical(s: GameState, c: Country, st: AiState): void {
  const P = c.pol;
  if (P.protestLevel > 55) {
    if (c.govt === "authoritarian" || (c.govt === "hybrid" && st.traits.caution > 0.55)) {
      // سرکوب: ثبات بالا، محبوبیت و آزادی پایین
      st.repression = clamp(st.repression + 6, 0, 100);
      c.stability = clamp(c.stability + 0.5, 0, 100);
      c.approval = clamp(c.approval - 0.8, 0, 100);
      P.pressFreedom = clamp(P.pressFreedom - 1, 2, 95);
      noteReason(st, "[ماه " + s.monthCount + "] اعتراض بالاست؛ با سرکوب مهارش کردم (ثبات +، محبوبیت −).");
    } else {
      // اصلاح: آزادی و مشروعیت بیشتر، اعتراض فروکش
      st.repression = clamp(st.repression - 6, 0, 100);
      P.pressFreedom = clamp(P.pressFreedom + 1.5, 2, 95);
      P.legitimacy = clamp(P.legitimacy + 1, 0, 100);
      P.protestLevel = clamp(P.protestLevel - 2, 0, 100);
      c.approval = clamp(c.approval + 0.5, 0, 100);
      noteReason(st, "[ماه " + s.monthCount + "] به جای سرکوب، اصلاح کردم: آزادی مطبوعات و مشروعیت بالا رفت.");
    }
    noteEvent(st, "مدیریت اعتراض: " + (st.repression > 60 ? "سرکوب" : "اصلاح"));
  }
  // انصاف انتخاباتی رژیم‌های ترکیبی (FE08): وقتی مشروعیت بالا، اجازه نظارت انتخاباتی
  if (c.govt === "hybrid" && P.legitimacy > 55 && nextRand(s) < 0.05) {
    P.pressFreedom = clamp(P.pressFreedom + 2, 2, 95);
    noteEvent(st, "گشایش سیاسی محدود در رژیم ترکیبی");
  }
}

// ─── AIF-FE09: ماژول دیپلماتیک — بهبود رابطه، پیشنهاد پیمان، الحاق سازمان، کمک ───
function decideDiplomatic(s: GameState, c: Country, st: AiState): void {
  const others = Object.values(s.countries).filter(o => o.iso3 !== c.iso3);
  if (!others.length) return;
  // شرکای مهم = رابطه × اندازهٔ اقتصادی
  const partners = others
    .filter(o => !c.atWar.includes(o.iso3))
    .map(o => ({ o, score: relOf(c, o.iso3) + Math.log10(Math.max(1, gdpB(o))) * 6 - (st.grudge[o.iso3] ?? 0) * 0.2 }))
    .sort((a, b) => b.score - a.score);
  // ۱) گرم کردن رابطه با مهم‌ترین‌ها
  let nudged = 0;
  for (const { o } of partners) {
    if (nudged >= 2) break;
    if (relOf(c, o.iso3) > 78) continue;
    if (nextRand(s) < 0.35) {
      c.rel[o.iso3] = clamp(relOf(c, o.iso3) + 1.5, -100, 100);
      o.rel[c.iso3] = clamp(relOf(o, c.iso3) + 1, -100, 100);
      nudged++;
      noteReason(st, "[ماه " + s.monthCount + "] رابطه با " + o.name + " را فعالانه بهبود دادم (اولویت: " + AI_GOAL_FA[st.goal] + ").");
    }
  }
  // ۲) پیشنهاد پیمان/اتحاد وقتی رابطه بالا و پیمانی نیست
  const hasTreatyWith = (iso: string) => s.treaties.some(t => !t.broken && t.parties.includes(c.iso3) && t.parties.includes(iso));
  const cand = partners.find(({ o }) => relOf(c, o.iso3) > 60 && !hasTreatyWith(o.iso3) && st.traits.dealMindedness > 0.35);
  if (cand && nextRand(s) < 0.3 && st.proposals.length < 10) {
    const kind = relOf(c, cand.o.iso3) > 78 ? "alliance" : "treaty";
    st.proposals.push({
      id: st.nextLocalId++, targetIso: cand.o.iso3, kind,
      detailFa: kind === "alliance" ? "پیشنهاد پیمان اتحاد با " + cand.o.name : "پیشنهاد معاهدهٔ تجاری با " + cand.o.name,
      month: s.monthCount, urgency: clamp(relOf(c, cand.o.iso3) / 100, 0, 1),
    });
    noteReason(st, "[ماه " + s.monthCount + "] چون رابطه با " + cand.o.name + " گرم است و پیمانی نداریم، پیشنهاد " + (kind === "alliance" ? "اتحاد" : "تجاری") + " روی میز گذاشتم.");
  }
  // ۳) الحاق به سازمان‌ها (رابطهٔ میانگین اعضا مثبت)
  if (nextRand(s) < 0.15) {
    for (const org of s.orgs) {
      if (org.members.includes(c.iso3) || org.members.length >= 30) continue;
      if (org.kind !== "economic" && org.kind !== "political") continue;
      const mates = org.members.filter(m => s.countries[m] && m !== c.iso3);
      if (mates.length < 3) continue;
      const avg = mates.reduce((a, m) => a + relOf(c, m), 0) / mates.length;
      if (avg > 25 && !mates.some(m => c.sanctionedBy.includes(m))) {
        org.members.push(c.iso3);
        noteEvent(st, "الحاق به " + org.fa);
        noteReason(st, "[ماه " + s.monthCount + "] میانگین رابطه با اعضای " + org.fa + " مثبت بود؛ عضو شدم.");
        break;
      }
    }
  }
  // ۴) کمک به شریکِ در بحران (خزانه سالم)
  const gdp = Math.max(0.05, gdpB(c));
  if (c.treasury > gdp * 0.03 && nextRand(s) < 0.2) {
    const needy = partners.find(({ o }) => o.stability < 38 && relOf(c, o.iso3) > 20);
    if (needy && needy.o.stability < 38) {
      const x = gdp * 0.0006; // ۰٫۰۶٪ تولید — متناهی و کوچک
      c.treasury -= x;
      needy.o.treasury += x;
      needy.o.rel[c.iso3] = clamp(relOf(needy.o, c.iso3) + 5, -100, 100);
      c.rel[needy.o.iso3] = clamp(relOf(c, needy.o.iso3) + 4, -100, 100);
      st.memory.push({ iso: needy.o.iso3, kind: "aid_given", month: s.monthCount, weight: 14, noteFa: "کمک اضطراری به " + needy.o.name });
      inboxPush(s, needy.o.iso3, { iso: c.iso3, kind: "aid_received", month: s.monthCount, weight: 14, noteFa: "دریافت کمک اضطراری از " + c.name });
      noteEvent(st, "ارسال کمک به " + needy.o.name);
      noteReason(st, "[ماه " + s.monthCount + "] ثبات " + needy.o.name + " بحرانی است و رابطه‌مان خوب؛ بستهٔ کمکی فرستادم.");
    }
  }
  // ۵) تحریم هدفمند علیه دشمن کینه‌دار (فقط با چنگزدن به مطلوبیت)
  if (nextRand(s) < 0.04 && st.traits.vindictiveness > 0.5) {
    const foe = others.find(o => relOf(c, o.iso3) < -80 && !(o.sanctionedBy.includes(c.iso3)) && (st.grudge[o.iso3] ?? 0) > 40);
    if (foe && !foe.sanctionedBy.includes(c.iso3)) {
      foe.sanctionedBy.push(c.iso3);
      noteEvent(st, "تحریم یک‌جانبه علیه " + foe.name);
      noteReason(st, "[ماه " + s.monthCount + "] کینهٔ فعال از " + foe.name + " بالا است؛ تحریم اعمال کردم.");
    }
  }
}

// ─── AIF-FE10: ماژول نظامی — وضعیت نیرو و آستانهٔ مداخله ───
function decideMilitary(s: GameState, c: Country, st: AiState): void {
  const foes = Object.values(s.countries).filter(o => o.iso3 !== c.iso3 && relOf(c, o.iso3) < -50);
  const myPow = aiPower(c);
  const topFoe = foes.sort((a, b) => aiPower(b) - aiPower(a))[0];
  const ratio = topFoe ? myPow / Math.max(1, aiPower(topFoe)) : 2;
  const agg = clamp(c.personality.aggression, 0, 1);
  if (c.atWar.length) {
    st.posture = "mobilize";
    c.forces.mobilization = clamp(c.forces.mobilization + 1.5, 0, 100);
    noteReason(st, "[ماه " + s.monthCount + "] در جنگیم؛ بسیج را بالا بردم (آمادگی در حال افزایش).");
  } else if (ratio > 1.2 && agg > 0.55 && st.traits.caution < 0.6) {
    st.posture = "aggressive";
  } else if (ratio < 0.8 || st.traits.caution > 0.7) {
    st.posture = "defensive";
  } else st.posture = "defensive";
  if (st.posture === "aggressive" && nextRand(s) < 0.12) {
    c.forces.readiness = clamp(c.forces.readiness + 1, 0, 100);
    noteReason(st, "[ماه " + s.monthCount + "] نسبت نیرویی با دشمن اصلی " + ratio.toFixed(2) + " است؛ وضعیت تهاجمی گرفتم و آمادگی را بالا بردم.");
  }
  if (st.posture === "defensive" && nextRand(s) < 0.08) {
    c.forces.readiness = clamp(c.forces.readiness + 0.5, 0, 100);
  }
}

// ─── AIF-FE11: پاسخ بحران با مدل علّی ───
function decideCrisis(s: GameState, c: Country, st: AiState): void {
  if (!st.crisis.mode) return;
  if (st.crisis.mode === "war") {
    st.posture = "mobilize";
    c.forces.readiness = clamp(c.forces.readiness + 0.5, 0, 100);
    noteReason(st, "[ماه " + s.monthCount + "] علت بحران جنگ است؛ پاسخ: بسیج و افزایش آمادگی.");
  } else if (st.crisis.mode === "sanctions") {
    // تحریم → جایگزینی واردات + شرکای جایگزین (مدل علّی)
    if (!c.pol.policies["import_sub"] && nextRand(s) < 0.3) c.pol.policies["import_sub"] = 1;
    const others = Object.values(s.countries).filter(o => o.iso3 !== c.iso3 && !c.sanctionedBy.includes(o.iso3) && o.govt !== "democracy");
    const alt = others.sort((a, b) => relOf(c, b.iso3) - relOf(c, a.iso3))[0];
    if (alt && relOf(c, alt.iso3) < 60) {
      c.rel[alt.iso3] = clamp(relOf(c, alt.iso3) + 3, -100, 100);
      noteReason(st, "[ماه " + s.monthCount + "] علت بحران تحریم است؛ پاسخ: فعال‌سازی جایگزینی واردات و نزدیک‌شدن به " + alt.name + " به‌عنوان شرکای جایگزین.");
    } else {
      noteReason(st, "[ماه " + s.monthCount + "] علت بحران تحریم است؛ پاسخ: جایگزینی واردات فعال شد.");
    }
  } else if (st.crisis.mode === "market_crash") {
    c.inf = clamp(c.inf - 0.2, 0, 14); // ریاضت زیرساختی کوتاه‌مدت (در بازهٔ مجاز)
    noteReason(st, "[ماه " + s.monthCount + "] علت بحران آشوب بازار/تورم است؛ پاسخ: انقباض کوتاه‌مدت هزینه‌ها.");
  }
}

// ═══ گاردهای مرزی — همهٔ اعداد متناهی و در کران (TK003) ═══
export function aiEdgeGuards(st: AiState): void {
  if (!AI_GOALS.includes(st.goal)) st.goal = "internal_stability";
  st.traits.caution = clamp(isFinite(st.traits.caution) ? st.traits.caution : 0.5, 0.05, 0.95);
  st.traits.vindictiveness = clamp(isFinite(st.traits.vindictiveness) ? st.traits.vindictiveness : 0.4, 0.05, 0.95);
  st.traits.dealMindedness = clamp(isFinite(st.traits.dealMindedness) ? st.traits.dealMindedness : 0.5, 0.05, 0.95);
  st.traits.ideologyCommitment = clamp(isFinite(st.traits.ideologyCommitment) ? st.traits.ideologyCommitment : 0.4, 0.05, 0.95);
  for (const ev of st.memory) {
    ev.weight = clamp(isFinite(ev.weight) ? ev.weight : 0, 0, 100);
    if (!isFinite(ev.month)) ev.month = 0;
  }
  st.memory = capArr(st.memory.filter(ev => ev.weight >= 0.5), 60);
  for (const iso of Object.keys(st.grudge)) {
    st.grudge[iso] = clamp(isFinite(st.grudge[iso]) ? st.grudge[iso] : 0, 0, 100);
    if ((st.grudge[iso] ?? 0) < 0.5) delete st.grudge[iso];
  }
  for (const pr of st.proposals) pr.urgency = clamp(isFinite(pr.urgency) ? pr.urgency : 0, 0, 1);
  st.proposals = capArr(st.proposals, 10);
  st.reasons = capArr(st.reasons, 12);
  st.lastEvents = capArr(st.lastEvents, 16);
  st.goalHistory = capArr(st.goalHistory, 12);
  st.fairnessBook = capArr(st.fairnessBook, 24);
  st.repression = clamp(isFinite(st.repression) ? st.repression : 30, 0, 100);
  if (st.crisis.monthsLeft < 0 || !isFinite(st.crisis.monthsLeft)) st.crisis = { mode: null, monthsLeft: 0, causeFa: "—" };
  if (st.posture !== "defensive" && st.posture !== "aggressive" && st.posture !== "mobilize") st.posture = "defensive";
  if (st.plan) {
    for (const sub of st.plan.subs) {
      sub.expected = clamp(isFinite(sub.expected) ? sub.expected : 50, 0, 100);
      sub.actual = clamp(isFinite(sub.actual) ? sub.actual : 0, 0, 100);
      sub.confidence = clamp(isFinite(sub.confidence) ? sub.confidence : 0.5, 0, 1);
    }
    if (st.plan.subs.length < 2) st.plan = null;
  }
  st.tickCounter = isFinite(st.tickCounter) && st.tickCounter >= 0 ? Math.floor(st.tickCounter) : 0;
  st.lastDecideMonth = isFinite(st.lastDecideMonth) ? st.lastDecideMonth : -1;
  for (const k of Object.keys(st.knownTreaties)) {
    const r = st.knownTreaties[k];
    r.months = isFinite(r.months) ? r.months : 0;
    r.compliance = clamp(isFinite(r.compliance) ? r.compliance : 80, 0, 100);
  }
}

// ═══ AIF-FE14: قرارداد انصاف — بررسی تقارنِ اعمال قواعد ═══
export function aiFairnessCheck(st: AiState): { ok: boolean; detail: string } {
  const bad = st.fairnessBook.filter(f => !f.ok);
  const capsOk = st.reasons.length <= 12 && st.lastEvents.length <= 16 && st.proposals.length <= 10;
  const ok = bad.length === 0 && capsOk && st.fairnessBook.length > 0;
  return { ok, detail: ok ? "قواعد برای همهٔ کشورها یکسان اعمال شده است" : "نقض قاعدهٔ انصاف: " + (bad[0]?.rule ?? "سقف‌ها") };
}

// ═══ فید UI (TK005) — رشته‌های فارسی، لحن‌ها good/bad/warn/neutral ═══
export function aiFeed(c: Country, st: AiState): FeedSection[] {
  const f0 = (x: number) => (isFinite(x) ? x.toFixed(0) : "—");
  const secs: FeedSection[] = [];
  secs.push({
    title: "هدف و برنامهٔ راهبردی",
    rows: [
      { k: "هدف فعال", v: AI_GOAL_FA[st.goal], tone: st.goal === "internal_stability" || st.goal === "secure_regime" ? "warn" : "good" },
      { k: "وضعیت نیروها", v: AI_POSTURE_FA[st.posture], tone: st.posture === "mobilize" ? "bad" : st.posture === "aggressive" ? "warn" : "good" },
      { k: "بحران فعال", v: st.crisis.mode ? st.crisis.causeFa + " (" + f0(st.crisis.monthsLeft) + " ماه)" : "—", tone: st.crisis.mode ? "bad" : "good" },
      ...(st.plan ? st.plan.subs.map((sub): { k: string; v: string; tone: "good" | "bad" | "warn" } => ({
        k: "زیر-هدف: " + sub.labelFa,
        v: f0(sub.actual) + "٪ (انتظار " + f0(sub.expected) + "٪) — اطمینان " + f0(sub.confidence * 100) + "٪",
        tone: sub.confidence < 0.35 ? "bad" : sub.actual >= sub.expected - 5 ? "good" : "warn",
      })) : []),
    ],
  });
  secs.push({
    title: "شخصیت و سبک رهبری",
    rows: [
      { k: "احتیاط", v: f0(st.traits.caution * 100) + "٪", tone: "neutral" },
      { k: "کینه‌جویی", v: f0(st.traits.vindictiveness * 100) + "٪", tone: st.traits.vindictiveness > 0.7 ? "bad" : "neutral" },
      { k: "معامله‌گرایی", v: f0(st.traits.dealMindedness * 100) + "٪", tone: "neutral" },
      { k: "التزام ایدئولوژیک", v: f0(st.traits.ideologyCommitment * 100) + "٪", tone: "neutral" },
      { k: "سرکوب در برابر اصلاح", v: f0(st.repression) + "٪", tone: st.repression > 70 ? "bad" : st.repression < 30 ? "good" : "warn" },
    ],
  });
  // حافظه: ۶ رویداد اخیر و بیشترین کینه‌ها
  const grudges = Object.entries(st.grudge).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).slice(0, 4);
  secs.push({
    title: "حافظهٔ راهبردی",
    rows: [
      ...st.memory.slice(-4).reverse().map((ev): { k: string; v: string; tone: "good" | "bad" } => ({ k: ev.noteFa, v: "وزن " + f0(ev.weight), tone: ev.kind === "war_won" || ev.kind === "treaty_kept" || ev.kind === "sanction_lifted" || ev.kind === "aid_received" ? "good" : "bad" })),
      ...grudges.map(([iso, g]): { k: string; v: string; tone: "bad" | "warn" } => ({ k: "کینه از " + iso, v: f0(g) + "٪", tone: (g ?? 0) > 60 ? "bad" : "warn" })),
      { k: "تعداد رویدادهای در حافظه", v: f0(st.memory.length), tone: "neutral" as const },
    ],
  });
  secs.push({
    title: "چرا این کار را کرد؟",
    rows: st.reasons.slice(0, 8).map(r => ({ k: r.slice(0, 60), v: "", tone: "neutral" as const })),
  });
  return secs;
}

// ═══ تست‌ها (TK006) — حداقل ۸ مورد، همهٔ اعداد متناهی ═══
function scanFinite(x: unknown, path: string, errs: string[], depth = 0): void {
  if (depth > 6) return;
  if (typeof x === "number") { if (!isFinite(x)) errs.push(path + "=NaN/Inf"); return; }
  if (x === null || x === undefined) return;
  if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 50); i++) scanFinite(x[i], path + "[" + i + "]", errs, depth + 1); return; }
  if (typeof x === "object") { for (const k of Object.keys(x as object)) scanFinite((x as Record<string, unknown>)[k], path + "." + k, errs, depth + 1); }
}

export function aiTests(s: GameState): { name: string; ok: boolean; detail?: string }[] {
  const out: { name: string; ok: boolean; detail?: string }[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  const faRe = /[\u0600-\u06FF]/;
  const isos = ["USA", "IRN", "DEU", "PRK", "TUR"].filter(x => s.countries[x] && x !== s.playerIso);
  const states: Record<string, AiState> = {};
  for (const iso of isos) states[iso] = initAi(s.countries[iso], () => 0.42);
  const goalSamples: Record<string, AiGoal[]> = {};
  let maxNudge = 0;
  const allRelOk = () => Object.values(s.countries).every(c => Object.values(c.rel).every(v => isFinite(v) && v >= -100 && v <= 100));
  // کاشت رویدادهای قطعی برای حافظهٔ راهبردی (FE05): تحریم تازه + جنگی که در میانه با پیروزی بسته می‌شود
  if (!s.countries.IRN?.sanctionedBy.includes("PRK")) s.countries.IRN?.sanctionedBy.push("PRK");
  if (s.countries.KOR && s.countries.PRK) {
    s.wars.push({ a: "PRK", b: "KOR", score: 0, months: 3, casA: 0, casB: 0, fronts: [], exA: 10, exB: 12, aims: "limited", blockade: 0, peaceOffer: null, orderQueue: [], theaters: 1 });
    if (!s.countries.PRK.atWar.includes("KOR")) s.countries.PRK.atWar.push("KOR");
    if (!s.countries.KOR.atWar.includes("PRK")) s.countries.KOR.atWar.push("PRK");
  }
  try {
    for (let m = 0; m < 36; m++) {
      // بستن جنگ کاشته‌شده در ماه ۶ با برتری PRK (score>0 از دید a)
      if (m === 6) {
        const wi = s.wars.findIndex(x => x.a === "PRK" && x.b === "KOR");
        if (wi >= 0) { s.wars[wi].score = 40; s.wars.splice(wi, 1); }
        if (s.countries.PRK) s.countries.PRK.atWar = s.countries.PRK.atWar.filter(x => x !== "KOR");
        if (s.countries.KOR) s.countries.KOR.atWar = s.countries.KOR.atWar.filter(x => x !== "PRK");
      }
      for (const iso of isos) {
        const c = s.countries[iso], st = states[iso];
        const t0 = c.tax, w0 = c.wel, i0 = c.inf;
        aiMonthly(s, c, st);
        aiEdgeGuards(st);
        if (aiShouldRun(c, s.monthCount)) aiAiDecide(s, c, st);
        maxNudge = Math.max(maxNudge, Math.abs(c.tax - t0), Math.abs(c.wel - w0), Math.abs(c.inf - i0));
        (goalSamples[iso] ?? (goalSamples[iso] = [])).push(st.goal);
      }
      s.monthCount += 1; // پیشبرد دستی ماه برای درجه‌بندی FE12 (بدون موتور — تست ایزوله)
    }
    // ۱) هدف همیشه در مجموعهٔ مجاز
    const badGoal = isos.find(iso => goalSamples[iso].some(g => !AI_GOALS.includes(g)));
    T("AIF: هدف در مجموعهٔ مجاز در همهٔ ماه‌ها", !badGoal, badGoal ?? "—");
    // ۲) پایداری هدف: حداقل یک رشتهٔ ≥۳ ماه برای هر کشور
    const unstable = isos.filter(iso => {
      const seq = goalSamples[iso];
      let run = 1;
      for (let i = 1; i < seq.length; i++) { if (seq[i] === seq[i - 1]) run++; else run = 1; if (run >= 3) return false; }
      return run < 3;
    });
    T("AIF: هدف برای ≥۳ ماه پیوسته پایدار مانده", unstable.length === 0, unstable.join(",") || "همه پایدار");
    // ۳) حافظه: رویدادها با وزن متناهی
    const mem = isos.flatMap(iso => states[iso].memory);
    T("AIF: حافظهٔ رویداد ثبت شده با وزن متناهی", mem.length > 0 && mem.every(ev => isFinite(ev.weight) && ev.weight >= 0 && ev.weight <= 100), "رویداد: " + mem.length);
    // ۴) دلایل: غیرخالی و فارسی
    const badReason = isos.find(iso => states[iso].reasons.length === 0 || !states[iso].reasons.every(r => faRe.test(r)));
    T("AIF: دلایل فارسی و پر (چرا این کار را کرد؟)", !badReason, badReason ?? "—");
    // ۵) rel در کران
    T("AIF: روابط در [−۱۰۰، ۱۰۰]", allRelOk());
    // ۶) انصاف
    const unfair = isos.find(iso => !aiFairnessCheck(states[iso]).ok);
    T("AIF: قرارداد انصاف برقرار", !unfair, unfair ?? "—");
    // ۷) NaN عمیق
    const errs: string[] = [];
    for (const iso of isos) scanFinite(states[iso], "ai." + iso, errs);
    T("AIF: بدون NaN/Inf در کل AiState", errs.length === 0, errs.slice(0, 3).join(","));
    // ۸) فید غیرخالی و فارسی
    const feed = aiFeed(s.countries[isos[0]], states[isos[0]]); // isos[0] همیشه غیربازیکن است
    const feedOk = feed.length >= 3 && feed.every(sec => sec.rows.length > 0 && faRe.test(sec.title));
    T("AIF: بخش‌های فید غیرخالی و فارسی", feedOk, "بخش‌ها: " + feed.length);
    // ۹) درجه‌بندی FE12
    const minor = Object.values(s.countries).find(c => gdpB(c) <= 300 && !c.nuclearArmed);
    const major = isos[0];
    const tierOk = minor ? aiShouldRun(minor, 1) === false && aiShouldRun(minor, 3) === true && aiShouldRun(s.countries[major], 2) === true : false;
    T("AIF: درجه‌بندی چندعاملی (کوچک: هر ۳ ماه، بزرگ: هر ماه)", tierOk, minor ? minor.iso3 : "کشور کوچک نیست");
    // ۱۰) فشار بودجه‌ای در سقف ±۰٫۳
    T("AIF: فشار بودجه در بازهٔ ±۰٫۳ در ماه", maxNudge <= 0.3 + 1e-9, "بیشینه: " + maxNudge.toFixed(3));
  } catch (e) {
    T("AIF: بدون خطای اجرا", false, String(e));
  }
  // ۱۱) حالت حدی: بدون متحد، همهٔ rel −۱۰۰، تحریم از همه
  try {
    const X = s.countries.PRK ?? s.countries[isos[0]];
    for (const o of Object.values(s.countries)) { if (o.iso3 !== X.iso3) { X.rel[o.iso3] = -100; o.rel[X.iso3] = -100; if (!X.sanctionedBy.includes(o.iso3)) X.sanctionedBy.push(o.iso3); } }
    X.allies = []; X.trade = [];
    const xst = initAi(X, () => 0.5);
    for (let m = 0; m < 12; m++) { aiMonthly(s, X, xst); aiEdgeGuards(xst); aiAiDecide(s, X, xst); s.monthCount += 1; }
    const errs: string[] = [];
    scanFinite(xst, "ai.extreme", errs);
    const works = xst.reasons.length > 0 && AI_GOALS.includes(xst.goal);
    T("AIF: حالت حدی (منزوی کامل) بدون NaN و کارا", errs.length === 0 && works, errs.slice(0, 3).join(","));
  } catch (e) {
    T("AIF: حالت حدی بدون خطا", false, String(e));
  }
  return out;
}
