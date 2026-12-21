// ─── ELE: شبیه‌سازی عمیق انتخابات، احزاب و پارلمان — ۱۳ ویژگی WBS (ELE-FE01..FE13) ───
// مستقل و خودبسنده: فقط types/economy/rng/sim-types را وارد می‌کند؛ با موتور از طریق Country هم‌نوا می‌شود.
import type { Country, GameState, Party } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";

const dev = (c: Country) => clamp(c.gdpPc / 60, 0.04, 1);
const FA_D = "۰۱۲۳۴۵۶۷۸۹";
const fa = (x: string | number) => String(x).replace(/[0-9]/g, d => FA_D[+d]);
const pct = (x: number) => fa(x.toFixed(0)) + "٪";

// نام‌های وزیران و لایحه‌ها (استخر ثابت فارسی)
const MINISTERS = ["م. رضایی", "ا. کاظمی", "س. مرادی", "ن. احمدی", "ح. توکلی", "ف. شریفی", "ب. قاسمی", "ل. نوری", "ک. صادقی", "ج. فرهادی", "ز. موسوی", "ر. حسینی"];
const PORTFOLIOS: { key: string; fa: string }[] = [
  { key: "economy", fa: "وزارت مالیه" }, { key: "defense", fa: "وزارت دفاع" },
  { key: "foreign", fa: "وزارت خارجه" }, { key: "interior", fa: "وزارت کشور" },
];
const BILL_NAMES = [
  "لایحهٔ بودجهٔ توسعه", "اصلاحیهٔ قانون کار", "قانون شفافیت رأی‌گیری", "لایحهٔ امنیت اجتماعی",
  "قانون حمایت از تولید داخلی", "لایحهٔ آب و محیط‌زیست", "قانون مبارزه با فساد اداری",
  "لایحهٔ آموزش و پرورش", "قانون خدمات شهری", "اصلاحیهٔ مالیات بر ارزش‌افزوده",
];
// شناسه‌های سیاست معتبر (آینهٔ POLICIES در data2) — برای فعال‌سازی سیاستِ لایحه‌های تقدیم‌شده توسط بازیکن
const KNOWN_POLICY_IDS = new Set(["subsidy_food", "min_wage", "uhc", "free_edu", "flat_tax", "wealth_tax", "anti_corr", "press_free", "censor", "nat_service", "green_new", "carbon_tax", "baby_boost", "pension_up", "tech_park", "import_sub", "open_door", "sme_credit", "housing", "urban_rail", "e_visa", "skill_visa", "dig_gov", "state_cap"]);

// ═══ وضعیت ماژول — همهٔ فیلدها عدد/رشته و متناهی ═══
export interface ElectionsState {
  // FE01: حق رأی، ثبت‌نام و مشارکت
  regAccuracy: number;      // دقت ثبت‌نام رأی‌دهندگان ۰..۱۰۰
  compulsory: number;       // رأی‌گیری اجباری (۰=اختیاری ۱=اجباری)
  apathy: number;           // بی‌اعتنایی سیاسی ۰..۱۰۰
  turnout: number;          // مشارکت آخرین رأی‌گیری ۰..۱۰۰
  turnoutYoung: number;     // مشارکت جوانان ۰..۱۰۰
  turnoutOld: number;       // مشارکت سالمندان ۰..۱۰۰
  turnoutUrban: number;     // مشارکت شهری ۰..۱۰۰
  turnoutRural: number;     // مشارکت روستایی ۰..۱۰۰
  // FE02/03: نظام انتخاباتی و حوزه‌بندی
  threshold: number;        // آستانهٔ ورود به مجلس ٪
  districtMagnitude: number;// میانگین بزرگی حوزه (کرسی بر حوزه)
  malapportionment: number; // شاخص بدنمایی حوزه‌ها ۰..۳۰
  gerrymander: number;      // اهرم نقشه‌کشی سوگیرانه ۰..۳۰
  formula: string;          // فرمول تبدیل رأی به کرسی (فارسی)
  // FE04: ناهم‌تناسی
  gallagher: number;        // شاخص گلچر ۰..۳۰
  // FE05: اهمیت مسائل (جمع ≈ ۱۰۰)
  salEcon: number; salSecurity: number; salCorruption: number; salForeign: number;
  // FE06: ارزیابی عملکرد دولت
  perfEcon: number;         // ارزیابی اقتصادی ۰..۱۰۰
  govPerformance: number;   // عملکرد کل ۰..۱۰۰
  // FE07: میانهٔ رأی‌دهندگان (−۱ چپ … +۱ راست)
  medianVoter: number;
  // FE08: کمپین
  campaignIntensity: number;// شدت کمپین ۰..۱۰۰
  adEffectiveness: number;  // اثرگذاری تبلیغات ۰..۱۰۰
  scandalRisk: number;      // ریسک رسوایی دولت ۰..۱۰۰
  // FE09/10: ائتلاف و کابینه
  coalitionSeats: number;   // کرسی‌های ائتلاف حاکم
  coalitionRange: number;   // گسترهٔ ایدئولوژیک ائتلاف ۰..۲
  coalitionCohesion: number;// انسجام رأی ائتلاف ۰..۱۰۰
  cabinetAvgComp: number;   // میانگین شایستگی کابینه ۰..۱۰۰
  // FE11/12: مجلس و لایحه‌ها
  billsPassed: number; billsRejected: number; // شمار تصویب/رد
  obstructionLevel: number; // سطح اختلال (فیلیباستر) ۰..۱۰۰
  vetoUses: number;         // شمار وتو
  confidenceMotions: number;// طرح‌های عدم اعتماد
  // FE13: مشروعیت رأی‌گیری
  fraudLevel: number;       // تقلب ۰..۱۰۰
  boycottLevel: number;     // تحریم ۰..۱۰۰
  legitimacyElectoral: number; // مشروعیت انتخاباتی ۰..۱۰۰
  observerVerdict: string;  // حکم ناظران (فارسی)
  // ساعت و گزارش
  elecIn: number;           // ماه تا رأی‌گیری بعدی
  electionsHeld: number;    // شمار رأی‌گیری‌های برگزارشده
  seatSum: number;          // مجموع کرسی‌های تخصیص‌یافته
  rulingShare: number;      // سهم آرای جریان حاکم ٪
  lastElection: string;     // گزارش فارسی آخرین رأی‌گیری
}

// ═══ مقداردهی اولیه بر اساس رژیم (TK002) ═══
export function initElections(c: Country, rng: () => number): ElectionsState {
  const P = c.pol;
  const auth = c.govt === "authoritarian" || c.govt === "monarchy";
  const dem = c.govt === "democracy";
  const d = dev(c);
  const sys = P.constitution?.electoralSystem ?? "prorata";
  // ساعت اولیه: سقف ۳۰ ماه تا در هر پنجرهٔ ۳۶ماهه دست‌کم یک رأی‌گیری شبیه‌سازی شود
  const elecIn = auth ? 18 + Math.floor(rng() * 12) : clamp(c.elec > 0 ? c.elec : 24, 9, 30);
  return {
    regAccuracy: clamp((dem ? 86 : auth ? 72 : 78) + rng() * 10 - c.pol.corruption * 0.15, 40, 99),
    compulsory: !auth && rng() < 0.18 ? 1 : 0,
    apathy: clamp(38 - d * 14 + (auth ? 8 : 0) + c.pol.corruption * 0.18 + rng() * 10, 5, 80),
    turnout: 0, turnoutYoung: 0, turnoutOld: 0, turnoutUrban: 0, turnoutRural: 0,
    threshold: sys === "prorata" ? (dem ? 5 : 7) : 0,
    districtMagnitude: clamp(P.parliamentSeats / Math.max(4, 6 + rng() * 8), 1, 25),
    malapportionment: clamp((auth ? 8 : 3) + rng() * 5, 0, 30),
    gerrymander: clamp(sys === "majoritarian" ? (auth ? 14 : 6) + rng() * 6 : (auth ? 8 : 2) + rng() * 4, 0, 30),
    formula: sys === "majoritarian" ? "بردارِ نخستِ حوزه‌ای (FPTP بلوکی)" : sys === "mixed" ? "مختلط: نصف فهرستی + نصف حوزه‌ای" : (rng() < 0.3 ? "سانت-لاگوه (تقسیم‌گر فرد)" : "دوهوندت"),
    gallagher: 0,
    salEcon: 40, salSecurity: c.atWar.length ? 30 : 14, salCorruption: 22, salForeign: c.sanctionedBy.length > 2 ? 18 : 10,
    perfEcon: clamp(50 + (c.approval - 50) * 0.5, 0, 100),
    govPerformance: clamp(c.approval, 0, 100),
    medianVoter: clamp((c.personality?.ideology ?? 0) * 0.3 + (c.popS.urbanShare - 50) / 120 + (c.popS.literacy - 55) / 150 - (c.popS.gini - 0.4) * 1.2, -0.9, 0.9),
    campaignIntensity: 0,
    adEffectiveness: clamp(45 + c.pol.pressFreedom * 0.25 + d * 15, 10, 95),
    scandalRisk: clamp(c.pol.corruption * 0.4 + rng() * 12, 0, 60),
    coalitionSeats: 0, coalitionRange: 0, coalitionCohesion: 88, cabinetAvgComp: 50,
    billsPassed: 0, billsRejected: 0, obstructionLevel: 20, vetoUses: 0, confidenceMotions: 0,
    fraudLevel: auth ? 45 + rng() * 25 : c.govt === "hybrid" ? 18 + rng() * 18 : rng() * 8,
    boycottLevel: 0,
    legitimacyElectoral: dem ? 72 : auth ? 30 : 48,
    observerVerdict: "رأی‌گیری بعدی هنوز برگزار نشده است.",
    elecIn, electionsHeld: 0, seatSum: 0, rulingShare: 0,
    lastElection: "—",
  };
}

// ═══ تبدیل رأی به کرسی: بزرگ‌ترین میانگین‌ها (دوهوندت/سانت-لاگوه) — FE04 ═══
function highestAverages(votes: number[], seats: number, thresholdPct: number, sainte: boolean): number[] {
  const out = new Array(votes.length).fill(0);
  if (seats <= 0 || votes.length === 0) return out;
  const tot = votes.reduce((a, b) => a + Math.max(0.001, b), 0);
  const elig = votes.map(v => (Math.max(0.001, v) / tot) * 100 >= thresholdPct);
  const anyElig = elig.some(Boolean);
  for (let s = 0; s < seats; s++) {
    let best = -1, bq = -1;
    for (let i = 0; i < votes.length; i++) {
      if (anyElig && !elig[i]) continue;
      const div = sainte ? 2 * out[i] + 1 : out[i] + 1;
      const q = Math.max(0.001, votes[i]) / div;
      if (q > bq) { bq = q; best = i; }
    }
    if (best >= 0) out[best]++;
  }
  return out;
}

// سهم کرسی هر استان با روش بزرگ‌ترین باقیمانده — FE03
function districtSeats(provPops: number[], total: number): number[] {
  const n = provPops.length;
  const out = new Array(n).fill(1);
  if (n === 0 || total < n) { return out.map(() => 0); }
  let left = total - n;
  const totP = provPops.reduce((a, b) => a + Math.max(0.001, b), 0);
  const exact = provPops.map(p => (Math.max(0.001, p) / totP) * (total - n));
  const rem = exact.map((e, i) => ({ i, e, r: e - Math.floor(e), f: Math.floor(e) }));
  for (const x of rem) { const add = Math.min(left, x.f); out[x.i] += add; left -= add; }
  rem.sort((a, b) => b.r - a.r);
  for (const x of rem) { if (left <= 0) break; out[x.i] += 1; left -= 1; }
  return out;
}

// ═══ حلقهٔ ماهانه (TK002) — پیشرفت کمپین، رأی‌گیری کامل، مجلس ═══
export function electionsMonthly(s: GameState, c: Country, st: ElectionsState): void {
  const P = c.pol;
  const auth = c.govt === "authoritarian" || c.govt === "monarchy";
  const dem = c.govt === "democracy";
  const d = dev(c);
  const parties: Party[] = Array.isArray(P.parties) ? P.parties : [];
  const N = P.parliamentSeats > 0 ? P.parliamentSeats : 0;

  // ── FE05: رانش اهمیت مسائل (اقتصاد/امنیت/فساد/خارجی) — جمع ۱۰۰
  const infl = Math.max(0, c.macro.inflation - 8), unemp = Math.max(0, c.macro.unemployment - 9);
  const targets = [
    clamp(st.salEcon + (infl + unemp) * 0.5 - (c.atWar.length ? 4 : 0), 18, 55),
    clamp(st.salSecurity + (c.atWar.length ? 9 : -1.5) + (P.protestLevel > 60 ? 3 : 0), 5, 45),
    clamp(st.salCorruption + (P.corruption > 55 ? 3.5 : -1) - (P.courtIndependence > 70 ? 1 : 0), 5, 42),
    clamp(st.salForeign + (c.sanctionedBy.length > 2 ? 2.5 : -1), 4, 35),
  ];
  const tSum = targets.reduce((a, b) => a + b, 0) || 1;
  st.salEcon = clamp(st.salEcon + (targets[0] / tSum * 100 - st.salEcon) * 0.12, 5, 60);
  st.salSecurity = clamp(st.salSecurity + (targets[1] / tSum * 100 - st.salSecurity) * 0.12, 4, 45);
  st.salCorruption = clamp(st.salCorruption + (targets[2] / tSum * 100 - st.salCorruption) * 0.12, 4, 42);
  st.salForeign = clamp(st.salForeign + (targets[3] / tSum * 100 - st.salForeign) * 0.12, 3, 35);
  const salT = st.salEcon + st.salSecurity + st.salCorruption + st.salForeign;
  if (salT > 0) { st.salEcon *= 100 / salT; st.salSecurity *= 100 / salT; st.salCorruption *= 100 / salT; st.salForeign *= 100 / salT; }

  // ── FE06: ارزیابی عملکرد — رشد/تورم/بیکاری + سطح زندگی (اتصال به POP)
  const living = c.sim?.living?.lifeQuality ?? clamp(45 + d * 30, 10, 90);
  st.perfEcon = clamp(46 + c.macro.cycle * 22 - Math.max(0, c.macro.inflation - 6) * 1.3 - Math.max(0, c.macro.unemployment - 8) * 1.8 + (living - 55) * 0.25 - c.atWar.length * 5 + (c.sanctionedBy.length > 3 ? -5 : 0), 0, 100);
  st.govPerformance = clamp(st.perfEcon * 0.5 + c.approval * 0.32 + (100 - P.corruption) * 0.18, 0, 100);

  // ── FE07: میانهٔ رأی‌دهندگان و رانش سکوهای حزبی به سمت میانه
  st.medianVoter = clamp(st.medianVoter + ((clamp((c.popS.urbanShare - 50) / 130 + (c.popS.literacy - 55) / 160 - (c.popS.gini - 0.4) * 1.1 - (c.popS.poverty - 25) / 90 + (c.personality?.ideology ?? 0) * 0.25, -0.85, 0.85)) - st.medianVoter) * 0.05, -0.95, 0.95);
  for (const p of parties) {
    const drift = (st.medianVoter - p.ideo) * 0.03 * (st.salEcon / 100 + 0.35);
    p.ideo = clamp(p.ideo + drift, -1, 1);
    p.pop = clamp(p.pop + (st.medianVoter - p.ideo) * 1.2 - p.pop * 0.01, 1, 85);
  }

  // ── FE01: ثبت‌نام و بی‌اعتنایی
  st.regAccuracy = clamp(st.regAccuracy + (clamp(78 + d * 16 - P.corruption * 0.2, 45, 99) - st.regAccuracy) * 0.02, 30, 99);
  st.apathy = clamp(st.apathy + (clamp(40 - d * 14 - (P.pressFreedom - 40) * 0.18 + P.corruption * 0.15 - (P.protestLevel > 50 ? -8 : 0), 5, 82) - st.apathy) * 0.04, 2, 85);

  // ── FE03: جغرافیای حوزه‌ها — استان‌ها به‌عنوان حوزه، بدنمایی واقعی از پراکندگی جمعیت
  const provs = s.provinces[c.iso3];
  if (provs && provs.length > 1) {
    const totPop = provs.reduce((a, p) => a + Math.max(0.01, p.pop), 0) || 1;
    const equal = 1 / provs.length;
    st.malapportionment = clamp(provs.reduce((a, p) => a + Math.abs(Math.max(0.01, p.pop) / totPop - equal), 0) * 50 + st.gerrymander * 0.4, 0, 30);
    st.districtMagnitude = clamp(N / provs.length, 1, 40);
  } else {
    st.districtMagnitude = clamp(N / 8, 1, 30);
  }

  // ── FE08: کمپین — شدت، تبلیغات، رسوایی
  const near = st.elecIn <= 6;
  st.campaignIntensity = clamp(st.campaignIntensity + (near ? 14 : -10), 0, 100);
  st.adEffectiveness = clamp(st.adEffectiveness + (clamp(42 + P.pressFreedom * 0.28 + d * 16 - st.fraudLevel * 0.15, 8, 95) - st.adEffectiveness) * 0.08, 5, 95);
  if (near) P.campaignFund = Math.max(0, P.campaignFund) + gdpB(c) * 0.00018; // جذب سرمایهٔ تبلیغاتی خودکار
  if (nextRand(s) < 0.025 + P.corruption / 900 + (near ? 0.02 : 0)) {
    st.scandalRisk = clamp(st.scandalRisk + 12 + nextRand(s) * 12, 0, 100); // رسوایی رسانه‌ای
    if (P.rulingCoalition.length && parties.length) {
      const rul = parties.find(p => p.id === P.rulingCoalition[0]);
      if (rul) rul.pop = clamp(rul.pop - 2.5, 1, 85);
    }
  } else st.scandalRisk = clamp(st.scandalRisk - 1.2, 0, 100);

  // ── FE12: اختلال پارلمانی و طرح عدم اعتماد (ماه‌های غیرانتخابی)
  const govSeatsNow = parties.filter(p => P.rulingCoalition.includes(p.id)).reduce((a, p) => a + p.seats, 0);
  const govShare = N > 0 ? govSeatsNow / N : 0;
  const oppRadical = parties.filter(p => !P.rulingCoalition.includes(p.id)).reduce((a, p) => a + Math.abs(p.ideo), 0) / Math.max(1, parties.length - P.rulingCoalition.length);
  st.obstructionLevel = clamp((1 - govShare) * 90 * (0.5 + oppRadical) + (P.protestLevel - 40) * 0.25, 0, 100);
  if (parties.length > 1 && govShare > 0 && govShare < 0.5 && st.govPerformance < 42 && nextRand(s) < 0.07) {
    st.confidenceMotions++;
    if (govShare < 0.45 && P.legitimacy < 45) {
      // دولت سقوط می‌کند: ائتلاف جایگزین یا انتخابات زودهنگام
      const sorted = [...parties].sort((a, b) => b.seats - a.seats);
      if (sorted[0] && !P.rulingCoalition.includes(sorted[0].id)) {
        P.rulingCoalition = [sorted[0].id];
        for (const p of sorted.slice(1)) { if (P.rulingCoalition.length < 2 && Math.abs(p.ideo - sorted[0].ideo) < 0.6) P.rulingCoalition.push(p.id); }
        st.lastElection = "طرح عدم اعتماد گذشت — دولت جایگزین با رهبری «" + (sorted[0].name) + "» تشکیل شد.";
      }
      st.elecIn = Math.min(st.elecIn, 5); // انتخابات زودهنگام
      P.legitimacy = clamp(P.legitimacy - 4, 0, 100);
    } else {
      st.obstructionLevel = clamp(st.obstructionLevel + 8, 0, 100); // فیلیباستر و بن‌بست
    }
  }

  // ── FE11: چرخهٔ لایحه‌ها — طرح → کمیسیون → صحن → تصویب/رد
  const cohesion = clamp(96 - st.coalitionRange * 40 - (Math.max(1, P.rulingCoalition.length) - 1) * 8, 25, 100);
  st.coalitionCohesion = cohesion;
  const bills = Array.isArray(P.bills) ? P.bills : [];
  for (let i = bills.length - 1; i >= 0; i--) {
    const b = bills[i];
    b.months += 1;
    if (b.months >= 2) {
      const threshold = 52 + (st.obstructionLevel > 60 ? 5 : 0);
      const support = clamp(govShare * 100 * (cohesion / 100) + b.support * 0.25 + (c.approval - 50) * 0.15 + (st.obstructionLevel > 60 ? -6 : 0), 0, 100);
      b.status = support >= threshold ? "passed" : "rejected";
      if (b.status === "passed") {
        // وتوی رئیس‌جمهور/شاه با امکان بازگردانی فرامجلسی (FE12)
        const leaderMismatch = Math.abs((parties[0]?.ideo ?? 0) - (parties.find(p => p.id === P.rulingCoalition[0])?.ideo ?? 0)) > 0.7;
        if ((auth || leaderMismatch) && support < P.constitution?.amendmentThreshold && nextRand(s) < 0.5) {
          b.status = "rejected"; st.vetoUses++;
        } else if (b.effect && KNOWN_POLICY_IDS.has(b.effect)) {
          P.policies[b.effect] = 1; // فعال‌سازی سیاستِ لایحهٔ بازیکن (اتصال به LAW)
        }
      }
      if (b.status === "passed") st.billsPassed++; else st.billsRejected++;
      if (b.effect && KNOWN_POLICY_IDS.has(b.effect) && b.status === "rejected") P.policyCooldown[b.effect] = Math.max(P.policyCooldown[b.effect] ?? 0, 9);
      bills.splice(i, 1);
    }
  }
  if (bills.length > 12) bills.splice(0, bills.length - 12);

  // ── رأی‌گیری کامل: ساعت خود ماژول یا ساعت موتور (c.elec=0 در رژیم‌های رقابتی)
  st.elecIn -= 1;
  const engineCall = c.elec === 0 && (dem || c.govt === "hybrid");
  if (st.elecIn <= 0 || engineCall) runElectionDeep(s, c, st);
}

// ═══ رأی‌گیری کامل — FE01/02/03/04/05/06/08/09/10/13 ═══
function runElectionDeep(s: GameState, c: Country, st: ElectionsState): void {
  const P = c.pol;
  const auth = c.govt === "authoritarian" || c.govt === "monarchy";
  const dem = c.govt === "democracy";
  const parties: Party[] = Array.isArray(P.parties) ? P.parties : [];
  const N = P.parliamentSeats;
  const r = () => nextRand(s);
  if (parties.length === 0 || N <= 0) {
    st.lastElection = "فهرست احزاب خالی یا مجلس بدون کرسی — رأی‌گیری برگزار نشد.";
    st.elecIn = 24; c.elec = 24; st.seatSum = 0; st.turnout = clamp(st.turnout, 0, 100);
    return;
  }
  st.electionsHeld++;

  // ۱) مشارکت (FE01): ثبت‌نام + تحصیل + اجبار + بی‌اعتنایی + تحریم
  const lit = c.popS.literacy;
  let turnout = 26 + st.regAccuracy * 0.26 + (lit - 45) * 0.14 + c.approval * 0.1 - st.apathy * 0.28 + st.compulsory * 14 + (P.protestLevel > 55 ? 5 : 0) - st.boycottLevel * 0.25 + (r() - 0.5) * 5;
  if (auth) turnout = 74 + r() * 20; // مشارکت متورم نمایشی
  turnout = clamp(turnout, 25, 95);
  st.turnout = turnout;
  st.turnoutYoung = clamp(turnout - 13 - st.apathy * 0.08, 8, 92);
  st.turnoutOld = clamp(turnout + 11, 15, 96);
  st.turnoutUrban = clamp(turnout + (lit - 50) * 0.08, 10, 95);
  st.turnoutRural = clamp(turnout - 4 + (auth ? 6 : 0), 10, 95);

  // ۲) آراء احزاب (FE05/06/07/08): پایه + فاصله از میانه + عملکرد + اعتراض + کمپین
  const salPull = 0.3 + st.salEcon / 220;
  const inGov = (p: Party) => P.rulingCoalition.includes(p.id);
  const fundEff = clamp(Math.min(P.campaignFund, gdpB(c) * 0.02) / Math.max(0.001, gdpB(c) * 0.02) * st.adEffectiveness * 0.14, 0, 14);
  const raw = parties.map(p => {
    let v = Math.max(1.5, p.pop);
    v *= 1 - clamp(Math.abs(p.ideo - st.medianVoter), 0, 1.2) * salPull; // تناسب سکو با مسئلهٔ غالب
    if (inGov(p)) v += (st.govPerformance - 50) * 0.28 + 5 + fundEff - st.scandalRisk * 0.14; // مزیت نامزد حاکم + رسوایی
    else if (P.protestLevel > 45) v += (P.protestLevel - 45) * 0.28; // رأی اعتراضی
    if (inGov(p) && !dem) v += (c.govt === "hybrid" ? 9 : 24) * (1 - P.pressFreedom / 160); // سوگیری رسانه‌ای
    v *= 1 + (r() - 0.5) * (dem ? 0.16 : c.govt === "hybrid" ? 0.1 : 0.045); // نویز رقابتی
    return Math.max(0.3, v);
  });

  // ۳) تحریم مخالفان (FE13): مشروعیت کم + اعتراض بالا → کناره‌گیری
  st.boycottLevel = clamp((P.legitimacy < 35 ? (35 - P.legitimacy) * 0.9 : 0) + (P.protestLevel > 60 ? (P.protestLevel - 60) * 0.5 : 0) + (auth ? 12 : 0) - (dem ? 15 : 0), 0, 70);
  const rul0 = parties.find(p => P.rulingCoalition.includes(p.id));
  for (let i = 0; i < parties.length; i++) {
    if (!inGov(parties[i]) && rul0 && Math.abs(parties[i].ideo - rul0.ideo) > 0.75 && st.boycottLevel > 30 && r() < st.boycottLevel / 130) raw[i] *= 0.18; // عقب‌نشینی از صحنه
  }

  // ۴) صحنه‌آرایی اقتدارگرا (FE13): سهم جریان حاکم ۷۰..۹۰٪ و تقلب بالا
  if (auth && rul0) {
    const idx = parties.indexOf(rul0);
    const targetShare = 0.7 + r() * 0.2;
    const curTot = raw.reduce((a, b) => a + b, 0) || 1;
    const curShare = raw[idx] / curTot;
    if (curShare < targetShare) {
      const need = curTot * targetShare - raw[idx];
      const others = curTot - raw[idx];
      for (let i = 0; i < raw.length; i++) if (i !== idx) raw[i] *= Math.max(0.05, (others - need) / Math.max(0.01, others));
      raw[idx] += need;
    }
    st.fraudLevel = clamp(52 + r() * 32 - P.courtIndependence * 0.2, 20, 95);
  } else if (c.govt === "hybrid") {
    st.fraudLevel = clamp(st.fraudLevel * 0.7 + (16 + r() * 22 + (P.legitimacy < 40 ? 10 : 0)), 5, 70);
  } else {
    st.fraudLevel = clamp(st.fraudLevel * 0.6 + r() * 7, 0, 25);
  }

  // ۵) تبدیل رأی به کرسی (FE02/03/04) بر اساس نظام قانون اساسی
  const votes = raw.slice();
  const vTot = votes.reduce((a, b) => a + b, 0) || 1;
  let seats: number[] = votes.map(() => 0);
  const sys = P.constitution?.electoralSystem ?? "prorata";
  const provs = s.provinces[c.iso3];
  if (sys === "majoritarian" && provs && provs.length > 0) {
    // حوزه‌ای استان‌محور: قدرت محلی هر حزب (رانش روستایی/شهری + اهرم جریماخر) و دوهوندتِ درون‌حوزه‌ای
    // بزرگی کوچک حوزه → پاداش برنده (ناهم‌تناسی طبیعی نظام اکثریتی) بدون تقلب صفر و یکی
    const dSeats = districtSeats(provs.map(p => p.pop), N);
    const totPop = provs.reduce((a, p) => a + Math.max(0.01, p.pop), 0) || 1;
    for (let di = 0; di < provs.length; di++) {
      if (dSeats[di] <= 0) continue;
      const ruralW = 0.5 - provs[di].pop / totPop * provs.length * 0.5; // استان کوچک‌تر = روستایی‌تر
      const loc = parties.map((p, i) => {
        const lean = (0.5 - c.popS.urbanShare / 100) * p.ideo * 0.5 + ruralW * p.ideo * 0.3 + (inGov(p) ? st.gerrymander / 60 : 0);
        return Math.max(0.01, (votes[i] / vTot) * (1 + clamp(lean, -0.4, 0.55) + (r() - 0.5) * 0.08));
      });
      const ds = highestAverages(loc, dSeats[di], 0, false);
      for (let i = 0; i < ds.length; i++) seats[i] += ds[i];
    }
  } else if (sys === "mixed" && provs && provs.length > 0) {
    const prSeats = Math.floor(N / 2);
    const fptpSeats = N - prSeats;
    const pr = highestAverages(votes, prSeats, st.threshold, st.formula.includes("سانت"));
    const dSeats = districtSeats(provs.map(p => p.pop), fptpSeats);
    for (let di = 0; di < provs.length; di++) {
      if (dSeats[di] <= 0) continue;
      const loc = parties.map((p, i) => {
        const lean = (0.5 - c.popS.urbanShare / 100) * p.ideo * 0.4 + (inGov(p) ? st.gerrymander / 80 : 0);
        return Math.max(0.01, (votes[i] / vTot) * (1 + clamp(lean, -0.35, 0.5)));
      });
      const ds = highestAverages(loc, dSeats[di], 0, false);
      for (let i = 0; i < ds.length; i++) seats[i] += ds[i];
    }
    for (let i = 0; i < pr.length; i++) seats[i] += pr[i];
  } else {
    seats = highestAverages(votes, N, st.threshold, st.formula.includes("سانت"));
  }
  // تصحیح جمع دقیق: کرسی‌ها باید دقیقاً برابر N شوند (بزرگ‌ترین خطا به بزرگ‌ترین حزب)
  let sSum = seats.reduce((a, b) => a + b, 0);
  while (sSum !== N) {
    let fixer = 0;
    for (let i = 1; i < seats.length; i++) if (votes[i] > votes[fixer]) fixer = i;
    seats[fixer] += sSum < N ? 1 : -1;
    sSum += sSum < N ? 1 : -1;
    if (seats[fixer] <= 0 && sSum > N) { seats[fixer] = 0; break; }
  }

  // ۶) ثبت کرسی‌ها و شاخص گلچر (FE04)
  parties.forEach((p, i) => { p.seats = clamp(Math.round(seats[i]), 0, N); p.pop = clamp(votes[i] / vTot * 100, 1, 92); });
  const seatTot = parties.reduce((a, p) => a + p.seats, 0) || 1;
  let gal = 0;
  for (let i = 0; i < parties.length; i++) { const vs = votes[i] / vTot * 100, ss = parties[i].seats / seatTot * 100; gal += (vs - ss) * (vs - ss); }
  st.gallagher = clamp(Math.sqrt(gal / 2) + st.malapportionment * 0.08, 0, 30);
  st.seatSum = seatTot;
  st.rulingShare = rul0 ? clamp(rul0.pop, 0, 100) : 0;

  // ۷) تشکیل ائتلاف (FE09): بزرگ‌ترین حزب + کوچک‌ترین شرکای کافیِ ایدئولوژیک
  const sorted = [...parties].sort((a, b) => b.seats - a.seats);
  const gov: Party[] = [sorted[0]];
  let govS = sorted[0].seats;
  const maj = N / 2;
  if (!auth) {
    for (const maxDist of [0.5, 0.75, 1.05, 9]) {
      const rest = sorted.slice(1).filter(p => !gov.includes(p)).sort((a, b) => a.seats - b.seats); // کوچک‌ترین اول
      for (const p of rest) {
        if (govS > maj) break;
        const mean = gov.reduce((a, q) => a + q.ideo, 0) / gov.length;
        if (Math.abs(p.ideo - mean) <= maxDist) { gov.push(p); govS += p.seats; }
      }
      if (govS > maj) break;
    }
  }
  P.rulingCoalition = gov.map(p => p.id);
  st.coalitionSeats = gov.reduce((a, p) => a + p.seats, 0);
  st.coalitionRange = clamp(Math.max(...gov.map(p => p.ideo)) - Math.min(...gov.map(p => p.ideo)), 0, 2);

  // ۸) کابینه (FE10): توزین وزارتخانه‌ها با سهم ائتلاف و شایستگی وزن‌دار
  const cabinet: Record<string, { name: string; comp: number }> = {};
  let compSum = 0;
  const govSeatTot = Math.max(1, st.coalitionSeats);
  for (const pf of PORTFOLIOS) {
    let pick = gov[0], acc = 0, roll = r() * govSeatTot;
    for (const p of gov) { acc += p.seats; if (roll <= acc) { pick = p; break; } }
    const comp = clamp(28 + dev(c) * 26 + pick.pop * 0.18 + r() * 34, 10, 97);
    cabinet[pf.key] = { name: MINISTERS[Math.floor(r() * MINISTERS.length)], comp: Math.round(comp) };
    compSum += comp;
  }
  P.cabinet = cabinet;
  st.cabinetAvgComp = clamp(compSum / PORTFOLIOS.length, 0, 100);

  // ۹) مشروعیت انتخاباتی، ناظران و مناقشات (FE13)
  st.legitimacyElectoral = clamp(100 - st.fraudLevel * 0.75 - st.gallagher * 1.1 - st.boycottLevel * 0.35 + P.courtIndependence * 0.15 + (dem ? 10 : 0), 0, 100);
  st.observerVerdict = st.fraudLevel > 60 ? "ناظران مستقل: تخلفات گسترده — نتیجه قابل تأیید نیست."
    : st.fraudLevel > 35 ? "ناظران: رأی‌گیری نامتوازن؛ سوگیری رسانه‌ای و نقص گزارش‌دهی."
    : st.fraudLevel > 15 ? "ناظران: روند کلی رقابتی با ایرادهای اداری محدود."
    : "ناظران بین‌المللی: رأی‌گیری رقابتی و شفاف ارزیابی شد.";
  P.legitimacy = clamp(P.legitimacy + (st.legitimacyElectoral - P.legitimacy) * 0.22, 0, 100);
  if (st.fraudLevel > 50 && P.protestLevel > 45 && !auth) {
    P.protestLevel = clamp(P.protestLevel + 9, 0, 100);
    st.boycottLevel = clamp(st.boycottLevel + 8, 0, 80);
  } else if (st.legitimacyElectoral > 70) {
    P.protestLevel = clamp(P.protestLevel - 5, 0, 100);
  }

  // ۱۰) بازنشانی ساعت رأی‌گیری بر اساس رژیم و قانون اساسی (ELE)
  const term = dem ? clamp(P.constitution?.term ?? 48, 30, 60) : c.govt === "hybrid" ? 30 + Math.floor(r() * 18) : auth ? 24 + Math.floor(r() * 18) : 36 + Math.floor(r() * 24);
  st.elecIn = term;
  c.elec = term;
  P.termCount += 1;
  P.campaignFund = 0;
  st.campaignIntensity = 0;
  const winner = sorted[0];
  const govNames = gov.map(p => p.name).join(" + ");
  st.lastElection = `رأی‌گیری ${st.electionsHeld} برگزار شد: مشارکت ${pct(turnout)} — «${winner.name}» با ${fa(winner.seats)} کرسیِ از ${fa(N)}؛ ائتلاف «${govNames}» با ${fa(st.coalitionSeats)} کرسی (${pct(st.coalitionSeats / N * 100)})؛ گلچر ${fa(st.gallagher.toFixed(1))}${st.boycottLevel > 30 ? "؛ مخالفان تحریم کردند" : ""}${st.fraudLevel > 50 ? "؛ گزارش تقلب جدی" : ""}.`;
}

// ═══ گاردهای مرزی (TK003) — هر ماه پس از حلقه ═══
export function electionsEdgeGuards(st: ElectionsState): void {
  const f = (v: number, d: number, a = 0, b = 100) => clamp(isFinite(v) ? v : d, a, b);
  st.regAccuracy = f(st.regAccuracy, 85, 30, 99.5); st.compulsory = st.compulsory > 0.5 ? 1 : 0; st.apathy = f(st.apathy, 30, 2, 85);
  st.turnout = f(st.turnout, 0, 0, 100); st.turnoutYoung = f(st.turnoutYoung, 0, 0, 100); st.turnoutOld = f(st.turnoutOld, 0, 0, 100);
  st.turnoutUrban = f(st.turnoutUrban, 0, 0, 100); st.turnoutRural = f(st.turnoutRural, 0, 0, 100);
  st.threshold = f(st.threshold, 5, 0, 20); st.districtMagnitude = f(st.districtMagnitude, 5, 1, 60);
  st.malapportionment = f(st.malapportionment, 3, 0, 30); st.gerrymander = f(st.gerrymander, 3, 0, 30); st.gallagher = f(st.gallagher, 0, 0, 30);
  st.salEcon = f(st.salEcon, 40, 3, 60); st.salSecurity = f(st.salSecurity, 15, 2, 45);
  st.salCorruption = f(st.salCorruption, 22, 2, 42); st.salForeign = f(st.salForeign, 10, 1, 35);
  const sT = st.salEcon + st.salSecurity + st.salCorruption + st.salForeign;
  if (isFinite(sT) && sT > 0) { st.salEcon = st.salEcon / sT * 100; st.salSecurity = st.salSecurity / sT * 100; st.salCorruption = st.salCorruption / sT * 100; st.salForeign = st.salForeign / sT * 100; }
  else { st.salEcon = 40; st.salSecurity = 15; st.salCorruption = 25; st.salForeign = 20; }
  st.perfEcon = f(st.perfEcon, 50); st.govPerformance = f(st.govPerformance, 50); st.medianVoter = f(st.medianVoter, 0, -1, 1);
  st.campaignIntensity = f(st.campaignIntensity, 0); st.adEffectiveness = f(st.adEffectiveness, 50, 5, 95); st.scandalRisk = f(st.scandalRisk, 0, 0, 100);
  st.coalitionSeats = f(st.coalitionSeats, 0, 0, 1e6); st.coalitionRange = f(st.coalitionRange, 0, 0, 2);
  st.coalitionCohesion = f(st.coalitionCohesion, 80, 5, 100); st.cabinetAvgComp = f(st.cabinetAvgComp, 50, 0, 100);
  st.billsPassed = f(st.billsPassed, 0, 0, 1e6); st.billsRejected = f(st.billsRejected, 0, 0, 1e6);
  st.obstructionLevel = f(st.obstructionLevel, 20); st.vetoUses = f(st.vetoUses, 0, 0, 1e6); st.confidenceMotions = f(st.confidenceMotions, 0, 0, 1e6);
  st.fraudLevel = f(st.fraudLevel, 5, 0, 100); st.boycottLevel = f(st.boycottLevel, 0, 0, 100); st.legitimacyElectoral = f(st.legitimacyElectoral, 50);
  st.elecIn = f(st.elecIn, 24, 0, 120); st.electionsHeld = f(st.electionsHeld, 0, 0, 1e6);
  st.seatSum = f(st.seatSum, 0, 0, 1e6); st.rulingShare = f(st.rulingShare, 0, 0, 100);
  if (typeof st.observerVerdict !== "string" || !st.observerVerdict.length) st.observerVerdict = "گزارشی ثبت نشده است.";
  if (typeof st.lastElection !== "string" || !st.lastElection.length) st.lastElection = "—";
  if (typeof st.formula !== "string" || !st.formula.length) st.formula = "دوهوندت";
}

// ═══ تصمیم‌های AI (TK004) — راهبرد انتخاباتی کشورها ═══
export function electionsAiDecide(s: GameState, c: Country, st: ElectionsState): void {
  const P = c.pol;
  const auth = c.govt === "authoritarian" || c.govt === "monarchy";
  const dem = c.govt === "democracy";
  // پیشنهاد لایحهٔ جدید به مجلس (FE11)
  if ((P.bills?.length ?? 0) < 3 && nextRand(s) < 0.12 && P.parliamentSeats > 0) {
    P.bills.push({ id: s.nextId++, name: BILL_NAMES[Math.floor(nextRand(s) * BILL_NAMES.length)], status: "vote", months: 0, support: 38 + nextRand(s) * 22 });
  }
  // تزریق سرمایهٔ تبلیغاتی در ماه‌های پایانی (FE08)
  if (st.elecIn <= 8 && c.treasury > gdpB(c) * 0.012) {
    const spend = gdpB(c) * 0.0005;
    c.treasury -= spend; P.campaignFund += spend;
  }
  // اصلاح ثبت‌نام در دموکراسی‌های کم‌مشارکت (FE01)
  if (dem && st.turnout > 0 && st.turnout < 55 && nextRand(s) < 0.07) st.regAccuracy = clamp(st.regAccuracy + 4, 30, 99);
  // مهندسی انتخاباتی اقتدارگرا: بالا بردن آستانه برای قفل رقابت (FE02/13)
  if (auth && st.rulingShare > 72 && nextRand(s) < 0.05) st.threshold = clamp(st.threshold + 1, 0, 15);
  // مدیریت رسوایی: تعویض ضعیف‌ترین وزیر (FE10)
  if (st.scandalRisk > 55) {
    let worst = ""; let wComp = 101;
    for (const k in P.cabinet) if (P.cabinet[k].comp < wComp) { wComp = P.cabinet[k].comp; worst = k; }
    if (worst) { P.cabinet[worst] = { name: MINISTERS[Math.floor(nextRand(s) * MINISTERS.length)], comp: Math.round(clamp(45 + nextRand(s) * 28, 10, 96)) }; st.scandalRisk = clamp(st.scandalRisk - 18, 0, 100); }
  }
  // عقب‌نشینی و امتیاز به مخالفان تحریم‌کننده در رژیم ترکیبی (FE13)
  if (st.boycottLevel > 35 && c.govt === "hybrid" && nextRand(s) < 0.1) {
    P.pressFreedom = clamp(P.pressFreedom + 2, 2, 95);
    P.legitimacy = clamp(P.legitimacy + 1, 0, 100);
    st.boycottLevel = clamp(st.boycottLevel - 6, 0, 80);
  }
  // مومنتوم خیابانی بزرگ‌ترین حزب مخالف (FE05)
  const opp = (P.parties ?? []).filter(p => !P.rulingCoalition.includes(p.id)).sort((a, b) => b.pop - a.pop)[0];
  if (opp && P.protestLevel > 55) opp.pop = clamp(opp.pop + 1.6, 1, 85);
}

// ═══ فید UI (TK005) ═══
export function electionsFeed(c: Country, st: ElectionsState): FeedSection[] {
  const P = c.pol;
  const sysFa = P.constitution?.electoralSystem === "majoritarian" ? "اکثریتی (بلوکی حوزه‌ای)" : P.constitution?.electoralSystem === "mixed" ? "مختلط ۵۰-۵۰" : "نسبی فهرستی";
  const coalitionNames = (P.parties ?? []).filter(p => P.rulingCoalition.includes(p.id)).map(p => p.name).join("، ") || "—";
  const tone = (x: number, bad: number, good: number) => (x <= bad ? "bad" : x >= good ? "good" : "warn") as "bad" | "good" | "warn";
  const top = [...(P.parties ?? [])].sort((a, b) => b.seats - a.seats).slice(0, 3);
  return [
    {
      title: "انتخابات و پارلمان",
      rows: [
        { k: "نظام انتخاباتی", v: sysFa + " — " + st.formula, tone: "neutral" },
        { k: "مشارکت رأی‌دهندگان", v: st.turnout > 0 ? pct(st.turnout) : "—", tone: tone(st.turnout, 45, 65) },
        { k: "ماه تا رأی‌گیری بعدی", v: fa(Math.round(st.elecIn)) + " ماه", tone: st.elecIn < 6 ? "warn" : "neutral" },
        { k: "آستانهٔ مجلس", v: st.threshold > 0 ? pct(st.threshold) : "بدون آستانه", tone: st.threshold > 10 ? "warn" : "neutral" },
        { k: "شاخص بدنمایی حوزه‌ها", v: fa(st.malapportionment.toFixed(1)), tone: tone(30 - st.malapportionment, 10, 20) },
        { k: "ناهم‌تناسی گلچر", v: fa(st.gallagher.toFixed(1)), tone: st.gallagher > 15 ? "bad" : st.gallagher > 8 ? "warn" : "good" },
        { k: "دقت ثبت‌نام", v: pct(st.regAccuracy), tone: tone(st.regAccuracy, 65, 85) },
        { k: "رأی‌گیری اجباری", v: st.compulsory ? "بله" : "خیر", tone: "neutral" },
      ],
    },
    {
      title: "احزاب و ائتلاف حاکم",
      rows: [
        ...top.map(p => ({ k: p.name, v: fa(p.seats) + " کرسی — " + pct(p.pop) + " آراء", tone: (P.rulingCoalition.includes(p.id) ? "good" : "neutral") as "good" | "neutral" })),
        { k: "کرسی‌های ائتلاف", v: fa(st.coalitionSeats) + " از " + fa(P.parliamentSeats) + " (" + pct(P.parliamentSeats > 0 ? st.coalitionSeats / P.parliamentSeats * 100 : 0) + ")", tone: P.parliamentSeats > 0 && st.coalitionSeats / P.parliamentSeats > 0.5 ? "good" : "bad" },
        { k: "گسترهٔ ایدئولوژیک ائتلاف", v: fa(st.coalitionRange.toFixed(2)), tone: st.coalitionRange > 1.1 ? "warn" : "good" },
        { k: "انسجام رأی ائتلاف", v: pct(st.coalitionCohesion), tone: tone(st.coalitionCohesion, 55, 75) },
        { k: "شایستگی کابینه", v: pct(st.cabinetAvgComp), tone: tone(st.cabinetAvgComp, 45, 65) },
        { k: "وزارت مالیه", v: (P.cabinet?.economy?.name ?? "—") + " (" + pct(P.cabinet?.economy?.comp ?? 0) + ")", tone: tone(P.cabinet?.economy?.comp ?? 50, 40, 65) },
        { k: "وزارت دفاع", v: (P.cabinet?.defense?.name ?? "—") + " (" + pct(P.cabinet?.defense?.comp ?? 0) + ")", tone: tone(P.cabinet?.defense?.comp ?? 50, 40, 65) },
      ],
    },
    {
      title: "کمپین، مشروعیت و ناظران",
      rows: [
        { k: "ارزیابی عملکرد دولت", v: pct(st.govPerformance), tone: tone(st.govPerformance, 40, 60) },
        { k: "ارزیابی اقتصادی", v: pct(st.perfEcon), tone: tone(st.perfEcon, 40, 60) },
        { k: "مسئلهٔ غالب رأی‌دهندگان", v: st.salEcon >= st.salSecurity && st.salEcon >= st.salCorruption ? "اقتصاد و معیشت" : st.salSecurity >= st.salCorruption ? "امنیت" : "فساد", tone: "neutral" },
        { k: "شدت کمپین", v: pct(st.campaignIntensity), tone: st.campaignIntensity > 80 ? "warn" : "neutral" },
        { k: "سرمایهٔ تبلیغاتی", v: fa((P.campaignFund ?? 0).toFixed(2)) + " میلیارد $", tone: "neutral" },
        { k: "ریسک رسوایی", v: pct(st.scandalRisk), tone: tone(100 - st.scandalRisk, 40, 70) },
        { k: "سطح تقلب", v: pct(st.fraudLevel), tone: st.fraudLevel > 45 ? "bad" : st.fraudLevel > 20 ? "warn" : "good" },
        { k: "تحریم مخالفان", v: pct(st.boycottLevel), tone: st.boycottLevel > 30 ? "bad" : "good" },
        { k: "مشروعیت انتخاباتی", v: pct(st.legitimacyElectoral), tone: tone(st.legitimacyElectoral, 45, 65) },
        { k: "حکم ناظران", v: st.observerVerdict, tone: st.fraudLevel > 35 ? "bad" : "good" },
      ],
    },
    {
      title: "مجلس: لایحه‌ها و کشمکش",
      rows: [
        { k: "لایحه‌های تصویب‌شده", v: fa(st.billsPassed), tone: "good" },
        { k: "لایحه‌های ردشده", v: fa(st.billsRejected), tone: st.billsRejected > st.billsPassed ? "warn" : "neutral" },
        { k: "در دست بررسی", v: fa((c.pol.bills ?? []).length), tone: "neutral" },
        { k: "اختلال و فیلیباستر", v: pct(st.obstructionLevel), tone: st.obstructionLevel > 60 ? "bad" : st.obstructionLevel > 35 ? "warn" : "good" },
        { k: "وتوهای نهاد ریاست", v: fa(st.vetoUses), tone: st.vetoUses > 3 ? "warn" : "neutral" },
        { k: "طرح‌های عدم اعتماد", v: fa(st.confidenceMotions), tone: st.confidenceMotions > 0 ? "warn" : "good" },
        { k: "گزارش آخرین رأی‌گیری", v: st.lastElection, tone: st.legitimacyElectoral > 55 ? "good" : "warn" },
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

export function electionsTests(s: GameState): { name: string; ok: boolean; detail?: string }[] {
  const out: { name: string; ok: boolean; detail?: string }[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  const isos = ["IRN", "USA", "DEU"].filter(i => s.countries[i]).slice(0, 3);
  if (isos.length === 0) isos.push(...Object.keys(s.countries).slice(0, 2));
  type CE = Country & { eleSt?: ElectionsState };
  const stOf = (iso: string) => (s.countries[iso] as CE).eleSt!;
  try {
    // اجرای ۳۶ ماه برای هر کشور با حالت اختصاصی ماژول (تضمین وقوع رأی‌گیری با سقف ساعت)
    for (const iso of isos) { const c = s.countries[iso] as CE; c.eleSt = initElections(c, () => nextRand(s)); if (c.eleSt.elecIn > 26) c.eleSt.elecIn = 20; }
    for (let m = 0; m < 36; m++) for (const iso of isos) { const c = s.countries[iso] as CE; electionsMonthly(s, c, c.eleSt!); electionsEdgeGuards(c.eleSt!); electionsAiDecide(s, c, c.eleSt!); }
    const det = isos.map(iso => { const c = s.countries[iso] as CE; return iso + ": کرسی=" + (c.pol.parties ?? []).reduce((a, p) => a + p.seats, 0) + "/" + c.pol.parliamentSeats + " مشارکت=" + stOf(iso).turnout.toFixed(0) + " گلچر=" + stOf(iso).gallagher.toFixed(1) + " رأی‌گیری=" + stOf(iso).electionsHeld; }).join(" | ");
    // ۱) مجموع کرسی‌ها دقیقاً برابر مجلس
    T("ELE: مجموع کرسی‌ها = کل مجلس پس از رأی‌گیری", isos.every(iso => { const c = s.countries[iso] as CE; return c.pol.parliamentSeats <= 0 ? stOf(iso).seatSum === 0 : (c.pol.parties ?? []).reduce((a, p) => a + p.seats, 0) === c.pol.parliamentSeats; }), det);
    // ۲) کرسی‌های ائتلاف اکثریت
    T("ELE: ائتلاف حاکم بیش از ۵۰٪ کرسی", isos.every(iso => s.countries[iso].pol.parliamentSeats <= 0 || stOf(iso).coalitionSeats > s.countries[iso].pol.parliamentSeats / 2), isos.map(iso => iso + "=" + stOf(iso).coalitionSeats).join(","));
    // ۳) مشارکت در کران
    T("ELE: مشارکت در [۲۵، ۹۵]", isos.every(iso => stOf(iso).turnout >= 25 && stOf(iso).turnout <= 95), isos.map(iso => iso + "=" + stOf(iso).turnout.toFixed(0)).join(","));
    // ۴) شاخص گلچر
    T("ELE: شاخص گلچر در [۰، ۳۰]", isos.every(iso => stOf(iso).gallagher >= 0 && stOf(iso).gallagher <= 30), isos.map(iso => iso + "=" + stOf(iso).gallagher.toFixed(1)).join(","));
    // ۵) حداقل یک رأی‌گیری
    T("ELE: دست‌کم یک رأی‌گیری در ۳۶ ماه", isos.every(iso => stOf(iso).electionsHeld >= 1), isos.map(iso => iso + "=" + stOf(iso).electionsHeld).join(","));
    // ۶) رژیم اقتدارگرا: سهم بالا و تقلب صحنه‌آرایی‌شده
    const authIso = isos.find(iso => { const g = s.countries[iso].govt; return g === "authoritarian" || g === "monarchy"; });
    if (authIso) { const st = stOf(authIso); T("ELE: اقتدارگرا — سهم جریان حاکم ≥ ۶۵٪ و تقلب بالا", st.rulingShare >= 65 && st.fraudLevel >= 45, "سهم=" + st.rulingShare.toFixed(0) + "٪ تقلب=" + st.fraudLevel.toFixed(0)); }
    else T("ELE: اقتدارگرا — سهم جریان حاکم (بدون نمونه)", true, "کشور اقتدارگرا در نمونه نبود");
    // ۷) کابینه چهار وزارتخانه‌ای متناهی
    T("ELE: کابینه چهار وزارتخانه با شایستگی متناهی", isos.every(iso => { const cab = s.countries[iso].pol.cabinet ?? {}; return ["economy", "defense", "foreign", "interior"].every(k => cab[k] && isFinite(cab[k].comp) && typeof cab[k].name === "string" && cab[k].name.length > 0); }));
    // ۸) مشروعیت انتخاباتی و نهادی
    T("ELE: مشروعیت انتخاباتی و نهادی در [۰، ۱۰۰]", isos.every(iso => stOf(iso).legitimacyElectoral >= 0 && stOf(iso).legitimacyElectoral <= 100 && s.countries[iso].pol.legitimacy >= 0 && s.countries[iso].pol.legitimacy <= 100));
    // ۹) سالیانس موضوعات جمع ۱۰۰
    T("ELE: اهمیت مسائل نرمال‌شده (جمع ≈ ۱۰۰)", isos.every(iso => Math.abs(stOf(iso).salEcon + stOf(iso).salSecurity + stOf(iso).salCorruption + stOf(iso).salForeign - 100) < 2.5));
    // ۱۰) بدون NaN/Inf
    const errs: string[] = [];
    for (const iso of isos) deepScan(stOf(iso), iso, errs);
    T("ELE: بدون NaN/Inf در کل شِما", errs.length === 0, errs.slice(0, 3).join(","));
    // ۱۱) حالت مرزی: مجلس صفر + احزاب خالی + elec=0 اجباری
    const ex = s.countries[isos[0]] as CE;
    const bak = { n: ex.pol.parliamentSeats, p: ex.pol.parties.map(q => ({ ...q })), e: ex.elec, co: [...ex.pol.rulingCoalition] };
    try {
      ex.pol.parliamentSeats = 0; ex.pol.parties = []; ex.elec = 0;
      const stx = initElections(ex, () => nextRand(s)); stx.elecIn = 0;
      for (let m = 0; m < 12; m++) { ex.elec = 0; electionsMonthly(s, ex, stx); electionsEdgeGuards(stx); electionsAiDecide(s, ex, stx); }
      const e2: string[] = []; deepScan(stx, "ex", e2);
      T("ELE: حالت مرزی (مجلس صفر/حزب خالی/elec=0 اجباری) بدون کرش", e2.length === 0 && stx.seatSum === 0, "کرسی=" + stx.seatSum + " خطاها=" + e2.length);
    } catch (e) {
      T("ELE: حالت مرزی (مجلس صفر/حزب خالی/elec=0 اجباری) بدون کرش", false, String(e));
    } finally {
      ex.pol.parliamentSeats = bak.n; ex.pol.parties = bak.p; ex.elec = bak.e; ex.pol.rulingCoalition = bak.co;
    }
    // ۱۲) قطعیت init با rng یکسان
    const c0 = s.countries[isos[0]];
    const stA = initElections(c0, () => 0.42), stB = initElections(c0, () => 0.42);
    T("ELE: قطعیت init با rng یکسان", stA.elecIn === stB.elecIn && stA.threshold === stB.threshold && stA.formula === stB.formula, "elecIn=" + stA.elecIn);
  } catch (e) {
    T("ELE: اجرای بی‌خطای کل تست", false, String(e));
  }
  return out;
}
