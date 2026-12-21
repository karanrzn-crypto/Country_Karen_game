// ─── هاب لایهٔ عمیق M3/M4 — اتصال ۱۰ دامنهٔ جدید به موتور (WBS: ELE/LAW/WAR/MIL/LOG/AIF/DIP/ORG/ENV/URB) ───
// هر کشور یک DeepState اختیاری دارد که همهٔ وضعیت‌های دامنه‌های جدید را نگه می‌دارد.
// ترتیب ماهانه (ARC-004): دیپلماسی → سازمان‌ها → AI راهبردی → بقیه؛ تصمیم‌های AI فقط برای کشورهای غیربازیکن.
import type { Country, GameState, NewsItem } from "../types";
import { clamp } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";
import { initElections, electionsMonthly, electionsEdgeGuards, electionsAiDecide, electionsFeed, electionsTests, type ElectionsState } from "./elections";
import { initLaw, lawMonthly, lawEdgeGuards, lawAiDecide, lawFeed, lawTests, type LawState } from "./law";
import { initMil2, mil2Monthly, mil2EdgeGuards, mil2AiDecide, mil2Feed, mil2Tests, type MilState2 } from "./military2";
import { initWar2, war2Monthly, war2EdgeGuards, war2AiDecide, war2Feed, war2Tests, type War2State } from "./war2";
import { initLog, logMonthly, logEdgeGuards, logAiDecide, logFeed, logTests, type LogState } from "./logistics";
import { initAi, aiMonthly, aiEdgeGuards, aiAiDecide, aiFeed, aiTests, aiShouldRun, type AiState } from "./ai";
import { initDip, dipMonthly, dipEdgeGuards, dipAiDecide, dipFeed, dipTests, type DipState } from "./diplomacy";
import { initOrg, orgMonthly, orgEdgeGuards, orgAiDecide, orgFeed, orgTests, type OrgState } from "./orgs";
import { initEnv2, env2Monthly, env2EdgeGuards, env2AiDecide, env2Feed, env2Tests, type EnvState2 } from "./climate";
import { initUrb2, urb2Monthly, urb2EdgeGuards, urb2AiDecide, urb2Feed, urb2Tests, type UrbState2 } from "./urban2";

export interface DeepState {
  ele?: ElectionsState;  // انتخابات، احزاب، پارلمان (ELE)
  law?: LawState;        // قوانین، مشروعیت، آشوب (LAW)
  war?: War2State;       // جنگ دوبعدی عمیق (WAR)
  mil?: MilState2;       // ساختار نظامی (MIL)
  log?: LogState;        // لجستیک و حمل‌ونقل (LOG)
  ai?: AiState;          // هوش مصنوعی راهبردی (AIF)
  dip?: DipState;        // دیپلماسی و معاهدات (DIP)
  org?: OrgState;        // سازمان‌های بین‌المللی (ORG)
  env2?: EnvState2;      // اقلیم، آب، بلایا (ENV)
  urb2?: UrbState2;      // زیرساخت و شهرسازی (URB)
}

// ═══ ثبت دامنه‌ها برای پنل‌ها و ردیابی (رجیستری — قرارداد یکسان با SIM_DOMAINS) ═══
export const DEEP_DOMAINS: { id: keyof DeepState; nameFa: string; features: number; color: string; icon: string }[] = [
  { id: "ele", nameFa: "انتخابات و پارلمان", features: 13, color: "#f472b6", icon: "🗳" },
  { id: "law", nameFa: "قوانین و مشروعیت", features: 11, color: "#fb923c", icon: "⚖" },
  { id: "war", nameFa: "جنگ و اشغال", features: 17, color: "#ef4444", icon: "⚔" },
  { id: "mil", nameFa: "ساختار نظامی", features: 12, color: "#94a3b8", icon: "🎖" },
  { id: "log", nameFa: "لجستیک و حمل‌ونقل", features: 11, color: "#a3e635", icon: "🚚" },
  { id: "ai", nameFa: "هوش مصنوعی کشورها", features: 14, color: "#22d3ee", icon: "🧠" },
  { id: "dip", nameFa: "دیپلماسی و اعتبار", features: 11, color: "#60a5fa", icon: "🤝" },
  { id: "org", nameFa: "سازمان‌های بین‌المللی", features: 9, color: "#c084fc", icon: "🌐" },
  { id: "env2", nameFa: "اقلیم و آب", features: 11, color: "#34d399", icon: "🌪" },
  { id: "urb2", nameFa: "زیرساخت و شهرسازی", features: 10, color: "#fbbf24", icon: "🏗" },
];

/** انتشار رویدادهای ماژول‌ها به جریان خبر — حداکثر ۲ خبر در ماه برای هر کشور (EVT-FE01) */
function publishEvents(s: GameState, c: Country, events: string[] | undefined, cat: NewsItem["cat"]): void {
  if (!events || events.length === 0 || s.news.length > 140) return;
  const take = events.slice(-2); // دو رویداد آخر این ماه
  for (const text of take) {
    if (typeof text !== "string" || text.length < 4) continue;
    s.news.unshift({ id: s.nextId++, day: s.day, cat, text, iso: c.iso3 });
  }
  if (s.news.length > 150) s.news.splice(150);
}

// ═══ حلقهٔ ماهانهٔ لایهٔ عمیق M3/M4 — با مقداردهی تنبل (ARC-004) ═══
export function deepMonthly(s: GameState, c: Country): void {
  if (!c.deep) c.deep = {};
  const d = c.deep;
  const rng = () => nextRand(s);
  const isPlayer = s.playerIso === c.iso3;

  // مقداردهی تنبل
  if (!d.dip) d.dip = initDip(c, rng);
  if (!d.org) d.org = initOrg(c, rng);
  if (!d.ai) d.ai = initAi(c, rng);
  if (!d.ele) d.ele = initElections(c, rng);
  if (!d.law) d.law = initLaw(c, rng);
  if (!d.war) d.war = initWar2(c, rng);
  if (!d.mil) d.mil = initMil2(c, rng);
  if (!d.log) d.log = initLog(c, rng);
  if (!d.env2) d.env2 = initEnv2(c, rng, s.provinces?.[c.iso3]); // GEO-003: تجمیع جمعیت‌وزنی رستِر استان‌ها
  if (!d.urb2) d.urb2 = initUrb2(c, rng);

  // ۱) دیپلماسی و سازمان‌ها (قبل از AI تا زمینهٔ تصمیم آماده باشد)
  dipMonthly(s, c, d.dip);
  orgMonthly(s, c, d.org);
  // ۲) AI راهبردی — درجه‌بندی چندعاملی (AIF-FE12): کشورهای بزرگ هر ماه، بقیه هر ۳ ماه
  aiMonthly(s, c, d.ai);
  // ۳) دامنه‌های داخلی
  electionsMonthly(s, c, d.ele);
  lawMonthly(s, c, d.law);
  mil2Monthly(s, c, d.mil);
  logMonthly(s, c, d.log);
  env2Monthly(s, c, d.env2);
  urb2Monthly(s, c, d.urb2);
  war2Monthly(s, c, d.war); // بعد از mil/log تا تدارکات و آینه‌های نیرو به‌روز باشند

  // ۴) گاردهای مرزی هر دامنه (TK003)
  dipEdgeGuards(d.dip); orgEdgeGuards(d.org); aiEdgeGuards(d.ai);
  electionsEdgeGuards(d.ele); lawEdgeGuards(d.law); mil2EdgeGuards(d.mil);
  logEdgeGuards(d.log); env2EdgeGuards(d.env2); urb2EdgeGuards(d.urb2); war2EdgeGuards(d.war);

  // ۵) تصمیم‌های AI — فقط کشورهای غیربازیکن (قراردان انصاف AIF-FE14)
  if (!isPlayer) {
    dipAiDecide(s, c, d.dip);
    orgAiDecide(s, c, d.org);
    if (aiShouldRun(c, s.monthCount)) aiAiDecide(s, c, d.ai);
    electionsAiDecide(s, c, d.ele);
    lawAiDecide(s, c, d.law);
    mil2AiDecide(s, c, d.mil);
    logAiDecide(s, c, d.log);
    env2AiDecide(s, c, d.env2);
    urb2AiDecide(s, c, d.urb2);
    war2AiDecide(s, c, d.war);
  }

  // ۶) اتصال‌های بین‌ماژولی (Integrate tasks)
  applyCrossEffects(s, c, d);
}

// ═══ اتصال‌های بین‌ماژولی محدود و کراندار (Integrate-های WBS) ═══
function applyCrossEffects(s: GameState, c: Country, d: DeepState): void {
  const sim = c.sim;
  // ENV-FE04: هوا ← کشاورزی — ضریب محصول به روند عملکرد هر کشت اضافه می‌شود
  if (sim && d.env2 && typeof d.env2.cropWeatherFactor === "number" && isFinite(d.env2.cropWeatherFactor)) {
    const f = clamp(d.env2.cropWeatherFactor, 0.6, 1.15);
    for (const cr of sim.crops) cr.trend = clamp(cr.trend + (f - 1) * 0.4, -8, 8);
    // ENV-FE04: هوا ← انرژی — افت برق‌آبی و جهش تلفات شبکه
    if (typeof d.env2.gridLossSpike === "number" && isFinite(d.env2.gridLossSpike)) {
      sim.energy.gridLoss = clamp(sim.energy.gridLoss + clamp(d.env2.gridLossSpike, 0, 3), 2.5, 22);
    }
  }
  // LOG-FE02: کرایهٔ حمل‌ونقل ← تورم (اثر ریز، کراندار)
  // (logMonthly خودش اثر تورمی را اعمال می‌کند — اینجا فقط خبررسانی)
  // AIF-FE13 + DIP: انتشار دلایل و رویدادها به جریان خبر (EVT)
  if (d.ai) publishEvents(s, c, d.ai.lastEvents, "pol");
  if (d.dip) publishEvents(s, c, d.dip.lastEvents, "dip");
  if (d.env2) publishEvents(s, c, (d.env2 as unknown as { lastEvents?: string[] }).lastEvents, "env");
  if (d.war) publishEvents(s, c, (d.war as unknown as { lastEvents?: string[] }).lastEvents, "war");
  if (d.ele) publishEvents(s, c, (d.ele as unknown as { lastEvents?: string[] }).lastEvents, "pol");
}

// ═══ فیدهای UI همهٔ دامنه‌های جدید (قرارداد مشابه simFeeds) ═══
export function deepFeeds(s: GameState, c: Country): Record<string, FeedSection[]> {
  if (!c.deep) deepMonthly(s, c); // مقداردهی تنبل در اولین نمایش
  const d = c.deep ?? ({} as DeepState);
  const out: Record<string, FeedSection[]> = {};
  if (d.ele) out.ele = electionsFeed(c, d.ele);
  if (d.law) out.law = lawFeed(c, d.law);
  if (d.war) out.war = war2Feed(c, d.war);
  if (d.mil) out.mil = mil2Feed(c, d.mil);
  if (d.log) out.log = logFeed(c, d.log);
  if (d.ai) out.ai = aiFeed(c, d.ai);
  if (d.dip) out.dip = dipFeed(c, d.dip);
  if (d.org) out.org = orgFeed(c, d.org);
  if (d.env2) out.env2 = env2Feed(c, d.env2);
  if (d.urb2) out.urb2 = urb2Feed(c, d.urb2);
  return out;
}

// ═══ اجرای همهٔ تست‌های دامنه‌های جدید (TK006) ═══
export function deepTests(s: GameState): { name: string; ok: boolean; detail?: string }[] {
  const out: { name: string; ok: boolean; detail?: string }[] = [];
  const run = (name: string, fn: () => { name: string; ok: boolean; detail?: string }[]) => {
    try { out.push(...fn()); } catch (e) { out.push({ name: `${name}: اجرای مجموعه تست`, ok: false, detail: String(e) }); }
  };
  run("ELE", () => electionsTests(s));
  run("LAW", () => lawTests(s));
  run("WAR", () => war2Tests(s));
  run("MIL", () => mil2Tests(s));
  run("LOG", () => logTests(s));
  run("AIF", () => aiTests(s));
  run("DIP", () => dipTests(s));
  run("ORG", () => orgTests(s));
  run("ENV", () => env2Tests(s));
  run("URB", () => urb2Tests(s));
  return out;
}

/** تأیید یکپارچگی پس از بارگذاری ذخیره (SAV): همهٔ وضعیت‌ها متناهی یا بازسازی‌شده */
export function deepRepair(s: GameState, c: Country): void {
  if (c.deep === undefined || c.deep === null) return; // مقداردهی تنبل در اولین تیک انجام می‌شود
  // هر وضعیت موجود باید آبجکت باشد؛ اگر خراب شده حذف تا دوباره ساخته شود
  for (const k of Object.keys(c.deep) as (keyof DeepState)[]) {
    const v = c.deep[k];
    if (v === null || typeof v !== "object") delete c.deep[k];
  }
}
