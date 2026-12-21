// ─── ORG: سازمان‌های بین‌المللی — ۹ ویژگی WBS خانوادهٔ ORG (لایهٔ عمیق) ───────
// قرارداد ماژول: initOrg / orgMonthly / orgEdgeGuards / orgAiDecide / orgFeed / orgTests
// الگوبرداری‌شده از sim/pop.ts و sim/agriculture.ts (TK002..TK006)
// این ماژول orgMonthly در politics.ts را مکمل می‌کند (نه جایگزین): موتور قطعنامه‌های
// سطح‌جهان را پیش می‌برد؛ اینجا «اثرات سطح-عضو» حساب می‌شود: حق عضویت، فشار پایبندی،
// سهم صلح‌بانی، اتحاد گمرکی و ابتکارهای عضو محور.
// قطعیت: تصادف فقط از nextRand(s) در Monthly/AiDecide یا rng در init.

import type { Country, GameState, Organization } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";

// ═══ ORG-FE04: نوع قطعنامه — الزامی/توصیلی ═══
export type OrgProposalKind = "condemn" | "sanction" | "peace" | "binding_sanction" | "arbitration";
export const ORG_PROPOSAL_FA: Record<OrgProposalKind, string> = {
  condemn: "محکومیت", sanction: "تحریم توصیلی", peace: "فراخوان صلح",
  binding_sanction: "تحریم الزامی", arbitration: "داوری",
};
export interface OrgProposal {
  id: number;
  textFa: string;
  kind: OrgProposalKind;
  targetIso?: string;    // هدف قطعنامه (متجاوز/طرف داوری)
  binding: boolean;      // الزامی یا توصیلی
  month: number;
}

// ═══ ORG-FE03: ریاضی رأی‌گیری — وتو/وزنی/یک‌کشور-یک‌رأی ═══
export interface OrgVoteTally {
  passed: boolean;
  yes: string[];
  no: string[];
  abstain: string[];
  vetoBy: string | null;  // عضو دائمی وتوکننده
  rule: "veto" | "weighted" | "one";
  yesShare: number;       // سهم وزنی آری‌ها ۰..۱
}
export function resolutionVote(org: Organization, p: OrgProposal, s: GameState): OrgVoteTally {
  const target = p.targetIso ?? "";
  const yes: string[] = [], no: string[] = [], abstain: string[] = [];
  for (const m of org.members) {
    if (m === target) { no.push(m); continue; } // خودِ هدف طبعاً مخالف است
    const M = s.countries[m];
    if (!M) { abstain.push(m); continue; }
    const r = M.rel[target] ?? 0;
    if (r < -25) yes.push(m);
    else if (r > 25) no.push(m);
    else abstain.push(m);
  }
  // وتوی اعضای دائم — هر عضو دائمیِ مخالف (یا خودِ هدفِ دائم) قطعنامه را می‌بندد
  let vetoBy: string | null = null;
  for (const pm of org.permanent) if (pm === target || no.includes(pm)) { vetoBy = pm; break; }
  // وزن‌ها بر پایهٔ تولید
  const w = (m: string): number => (s.countries[m] ? Math.max(0.05, gdpB(s.countries[m])) : 0.05);
  const totalW = org.members.reduce((a, m) => a + w(m), 0) || 0.05;
  const yesW = yes.reduce((a, m) => a + w(m), 0);
  const yesShare = clamp(yesW / totalW, 0, 1);
  const half = org.members.length / 2;
  let passed = false;
  if (org.voting === "veto") passed = vetoBy === null && yes.length > half;
  else if (org.voting === "weighted") passed = yesShare > 0.5;
  else passed = yes.length > half; // یک‌کشور-یک‌رأی: اکثریت سادهٔ آری
  return { passed, yes, no, abstain, vetoBy, rule: org.voting, yesShare };
}
// برآورد قطعیِ احتمال تصویب (بدون تصادف) — برای تصمیم AI: آیا اساساً پای طرح بگذارم؟
export function passProbability(org: Organization, p: OrgProposal, s: GameState): number {
  const t = resolutionVote(org, p, s);
  if (t.vetoBy) return 0;
  const headCount = org.members.length ? t.yes.length / org.members.length : 0;
  return clamp(t.yesShare * 0.7 + headCount * 0.3, 0, 1);
}

// ═══ ORG-FE02: دفتر عضویت ═══
export interface OrgMembership { id: string; since: number; duesPaidB: number; peaceContrib: number; }
// ═══ ORG-FE07: مأموریت صلح‌بانی/ناظر ═══
export interface OrgMission {
  orgId: string; warKey: string; deployed: number; costB: number;
  successProb: number; active: boolean; noteFa: string;
}
// ═══ ابتکارهای عضو محور (داوری/تحریم جمعی/فراخوان) ═══
export interface OrgInitiative {
  id: number; orgId: string; kind: OrgProposalKind; targetIso?: string;
  binding: boolean; month: number; statusFa: string; tally: OrgVoteTally | null;
}

// ═══ وضعیت سازمانی یک کشور (اعداد متناهی؛ کامنت فارسی) ═══
export interface OrgState {
  memberships: Record<string, OrgMembership>; // orgId → دفتر عضویت (FE02)
  knownOrgIds: string[];                      // آخرین عضویت‌های مشاهده‌شده (پیش‌آگاهی برای رویداد الحاق/خروج)
  marketIntegration: number;                  // ۰..۱ اتحاد گمرکی (FE08)
  compliancePressure: number;                 // ۰..۱۰۰ فشار پایبندی از قطعنامه‌های الزامی (FE04)
  missions: OrgMission[];                     // سقف ۸ (FE07)
  initiatives: OrgInitiative[];               // سقف ۱۲ (FE05/FE06)
  votesCast: { orgId: string; propId: number; decision: "yes" | "no" | "abstain"; month: number }[]; // سقف ۲۴ (FE03)
  founded: string[];                          // سازمان‌هایی که ما بنیان گذاشتیم (FE01/FE09)
  collective: Record<string, { orgId: string; since: number; multiplier: number }>; // هدف → تحریم جمعی (FE06)
  appliedRes: number[];                       // شناسهٔ قطعنامه‌هایی که اثرشان اعمال شده (جلوگیری از اعمال تکراری)
  resMirror: { id: number; orgFa: string; textFa: string; passed: boolean; month: number }[]; // سقف ۱۲ (فید)
  lastEvents: string[];                       // سقف ۱۶ — برای انتشار توسط هاب
  duesTotalB: number;                         // جمع حق عضویت پرداختی
}

// ─── ابزار مشترک ───
const capArr = <T,>(a: T[], n: number): T[] => (a.length > n ? a.slice(a.length - n) : a);
const relOf = (c: Country, iso: string): number => (isFinite(c.rel[iso]) ? (c.rel[iso] ?? 0) : 0);
const warKey = (a: string, b: string): string => (a < b ? a + "|" + b : b + "|" + a);
function noteEvent(st: OrgState, fa: string): void { st.lastEvents.unshift(fa); st.lastEvents = capArr(st.lastEvents, 16); }

// ═══ مقداردهی اولیه — فقط rng پارامتر ═══
export function initOrg(c: Country, rng: () => number): OrgState {
  return {
    memberships: {}, knownOrgIds: [],
    marketIntegration: clamp(0.08 + rng() * 0.06, 0.05, 0.2),
    compliancePressure: 0, missions: [], initiatives: [], votesCast: [],
    founded: [], collective: {}, appliedRes: [], resMirror: [],
    lastEvents: [], duesTotalB: 0,
  };
}

// ═══ روند ماهانه — اثر سطح-عضو: حق عضویت، اتحاد گمرکی، فشار پایبندی، مأموریت‌ها ═══
export function orgMonthly(s: GameState, c: Country, st: OrgState): void {
  // ── FE02: ثبت/تشخیص عضویت و خروج
  const nowIds: string[] = [];
  for (const org of s.orgs) {
    if (!org.members.includes(c.iso3)) continue;
    nowIds.push(org.id);
    if (!st.memberships[org.id]) {
      st.memberships[org.id] = { id: org.id, since: s.monthCount, duesPaidB: 0, peaceContrib: 0 };
      noteEvent(st, "عضویت در " + org.fa + " ثبت شد");
    }
  }
  for (const id of Object.keys(st.memberships)) {
    const org = s.orgs.find(o => o.id === id);
    if (org && org.members.includes(c.iso3)) continue;
    // خروج/تعلیق: ضربهٔ رابطه با اعضای باقی‌مانده (FE02)
    delete st.memberships[id];
    if (org) {
      let hits = 0;
      for (const m of org.members) {
        const M = s.countries[m];
        if (!M || m === c.iso3 || hits >= 6) continue;
        M.rel[c.iso3] = clamp(relOf(M, c.iso3) - 3, -100, 100);
        c.rel[m] = clamp(relOf(c, m) - 3, -100, 100);
        hits++;
      }
      noteEvent(st, "خروج/تعلیق عضویت از " + org.fa + " — رابطه با اعضا سردتر شد");
    }
  }
  st.knownOrgIds = nowIds;
  // ── حق عضویت: سهم بر پایهٔ تولید (متناهی و کوچک)
  for (const id of Object.keys(st.memberships)) {
    const org = s.orgs.find(o => o.id === id);
    if (!org) { delete st.memberships[id]; continue; }
    const sumG = org.members.reduce((a, m) => a + (s.countries[m] ? Math.max(0.05, gdpB(s.countries[m])) : 0), 0) || 0.05;
    const share = clamp(Math.max(0.05, gdpB(c)) / sumG, 0, 1);
    const due = Math.max(0, org.budget) * share * 0.08;
    c.treasury = Math.max(0, c.treasury - due);
    st.memberships[id].duesPaidB += due;
    st.duesTotalB += due;
  }
  // ── FE08: جامعهٔ اقتصادی — یکپارچگی بازار و تعرفهٔ درونی صفر
  const ecoOrgs = s.orgs.filter(o => o.kind === "economic" && o.members.includes(c.iso3));
  const partners = ecoOrgs.reduce((a, o) => a + Math.max(0, o.members.length - 1), 0);
  const integTarget = clamp(0.08 + partners * 0.012, 0.08, 1);
  st.marketIntegration += (integTarget - st.marketIntegration) * 0.05;
  if (st.marketIntegration > 0.55) {
    // اتحاد گمرکی: تعرفهٔ قراردادهای درون-بلوکی به صفر می‌رود و پیوندهای تجاری اضافه می‌شود
    for (const o of ecoOrgs) {
      for (const m of o.members) {
        if (m === c.iso3) continue;
        const M = s.countries[m];
        if (!M) continue;
        for (const t of s.treaties) {
          if (t.kind !== "trade" || t.broken) continue;
          if (t.parties.includes(c.iso3) && t.parties.includes(m)) t.tariff = Math.min(t.tariff, 1);
        }
        if (relOf(c, m) > 20 && !c.trade.includes(m) && !c.atWar.includes(m) && c.trade.length < 14) {
          c.trade.push(m);
          if (!M.trade.includes(c.iso3)) M.trade.push(c.iso3);
        }
      }
    }
  }
  // ── FE04: فشار پایبندی از قطعنامه‌های الزامی اخیر (بر خلاف توصیلی‌ها)
  const resAll = s.orgs
    .filter(o => o.members.includes(c.iso3))
    .flatMap(o => o.resolutions.map(r => ({ ...r, orgFa: o.fa })))
    .sort((a, b) => b.month - a.month);
  st.resMirror = resAll.slice(0, 12).map(r => ({ id: r.id, orgFa: r.orgFa, textFa: r.text, passed: r.passed, month: r.month }));
  const recentBind = resAll.filter(r => r.passed && s.monthCount - r.month <= 6).length;
  st.compliancePressure += (clamp(recentBind * 18, 0, 100) - st.compliancePressure) * 0.1;
  if (st.compliancePressure > 50) {
    // اثر الزامی: پایبندی معاهدات ما بالا می‌رود (فقط معاهداتِ ما به عنوان parties[0])
    for (const t of s.treaties) {
      if (t.parties[0] !== c.iso3 || t.broken) continue;
      t.compliance = clamp(t.compliance + 0.5, 0, 100);
    }
  }
  // اثر توصیلی: فقط جابه‌جایی رابطه — یک‌بار برای هر قطعنامه
  for (const r of resAll) {
    if (!r.passed || st.appliedRes.includes(r.id)) continue;
    if (s.monthCount - r.month > 6) continue;
    st.appliedRes.push(r.id);
    st.appliedRes = capArr(st.appliedRes, 40);
    const org = s.orgs.find(o => o.fa === r.orgFa);
    if (!org) continue;
    // متن قطعنامه حاوی نام نیست؛ هدف تقریبی: دشمنانِ رأی‌داده‌ها سرد می‌شوند (اثر نمادین توصیلی)
    for (const m of org.members) {
      const M = s.countries[m];
      if (!M || M.iso3 === c.iso3) continue;
      // اگر هم‌رأی بودیم رابطه گرم، اگر مخالف بودیم سرد
      const agree = (M.rel[c.iso3] ?? 0) > 0;
      M.rel[c.iso3] = clamp(relOf(M, c.iso3) + (agree ? 1 : -1), -100, 100);
      c.rel[m] = clamp(relOf(c, m) + (agree ? 1 : -1), -100, 100);
    }
  }
  // ── FE07: پیشبرد مأموریت‌های صلح‌بانی
  for (const ms of st.missions) {
    if (!ms.active) continue;
    const [a, b] = ms.warKey.split("|");
    const w = s.wars.find(x => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    c.treasury = Math.max(0, c.treasury - Math.max(0, ms.costB) / 12);
    if (!w) { ms.active = false; ms.noteFa = "مأموریت با پایان جنگ بسته شد"; noteEvent(st, ms.noteFa); continue; }
    // کاهش تلفات (از مسیر فشار صلح) و کاستن از خستگی جنگی
    w.exA = clamp(w.exA + 1.2, 0, 100);
    w.exB = clamp(w.exB + 1.2, 0, 100);
    if (nextRand(s) < ms.successProb * 0.08) {
      w.exA = clamp(w.exA + 6, 0, 100);
      w.exB = clamp(w.exB + 6, 0, 100);
      ms.active = false;
      ms.noteFa = "مأموریت صلح‌بانی موفق: فشار بین‌المللی جنگ را به آتش‌بس نزدیک کرد";
      noteEvent(st, ms.noteFa);
    }
  }
  st.missions = capArr(st.missions, 8);
  // ── FE06: آسیب تحریم جمعی — ضریب روی تحریم‌های دوجانبه
  for (const tgt of Object.keys(st.collective)) {
    const T = s.countries[tgt];
    if (!T || T.sanctionedBy.length < 3) { delete st.collective[tgt]; continue; }
    const pkg = st.collective[tgt];
    T.treasury = Math.max(0, T.treasury - Math.max(0.05, gdpB(T)) * 0.0004 * clamp(pkg.multiplier, 0.5, 5));
  }
}

// ═══ تصمیم‌های AI سازمانی (TK004) — بازیکن مستثنا طبق قرارداد ═══
export function orgAiDecide(s: GameState, c: Country, st: OrgState): void {
  if (c.iso3 === s.playerIso) return; // قرارداد عدالت: بازیکن خودش تصمیم می‌گیرد
  const myOrgs = s.orgs.filter(o => o.members.includes(c.iso3));
  if (!myOrgs.length) return; // بدون عضویت، ابتکار سازمانی معنا ندارد — خروج بی‌خطا
  const gdp = Math.max(0.05, gdpB(c));
  // ── FE05: داوری اختلاف اعضا — جفت‌های خصمانه در سازمان مشترک
  if (nextRand(s) < 0.25 && st.initiatives.length < 12) {
    const pair = findHostilePair(s, myOrgs, c.iso3);
    if (pair) {
      const org = pair.org;
      const target = s.countries[pair.a].army >= (s.countries[pair.b]?.army ?? 0) ? pair.a : pair.b; // طرف مهاجم‌تر
      const prop: OrgProposal = {
        id: s.nextId++, textFa: "داوری " + org.fa + " برای اختلاف " + (s.countries[pair.a]?.name ?? pair.a) + " و " + (s.countries[pair.b]?.name ?? pair.b),
        kind: "arbitration", targetIso: target, binding: false, month: s.monthCount,
      };
      const tally = resolutionVote(org, prop, s);
      if (tally.passed) {
        // نتیجهٔ داوری: رابطهٔ دو طرف به سمت آتش‌بس هل داده و قفل می‌شود
        const A = s.countries[pair.a], B = s.countries[pair.b];
        if (A && B) {
          A.rel[pair.b] = clamp(relOf(A, pair.b) + 18, -100, 100);
          B.rel[pair.a] = clamp(relOf(B, pair.a) + 18, -100, 100);
        }
        noteEvent(st, "داوری " + org.fa + " تصویب شد: رابطهٔ " + (A?.name ?? "?") + " و " + (B?.name ?? "?") + " بهبود یافت");
      } else {
        noteEvent(st, "داوری " + org.fa + " رأی نیاورد" + (tally.vetoBy ? " (وتو: " + tally.vetoBy + ")" : ""));
      }
      st.initiatives.push({ id: prop.id, orgId: org.id, kind: prop.kind, targetIso: target, binding: false, month: s.monthCount, statusFa: tally.passed ? "تصویب شد" : "رأی نیاورد", tally });
      st.initiatives = capArr(st.initiatives, 12);
      recordMyVote(st, c.iso3, org.id, prop.id, tally, s.monthCount);
    }
  }
  // ── FE06: تحریم جمعی الزامی وقتی ۳+ عضو علیه هدف یکسان تحریم دارند
  if (nextRand(s) < 0.2 && st.initiatives.length < 12) {
    for (const org of myOrgs) {
      if (org.kind === "un" || org.kind === "military" || org.kind === "political") continue;
      const others = org.members.filter(m => m !== c.iso3 && s.countries[m]);
      if (others.length < 4) continue;
      // هدف مشترک: کشوری که بیشترین هم‌رأییِ تحریم‌کننده را دارد
      const counts: Record<string, number> = {};
      for (const m of others) for (const t of s.countries[m].sanctionedBy) counts[t] = (counts[t] ?? 0) + 1;
      const target = Object.entries(counts).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).find(([iso, n]) => (n ?? 0) >= 3 && iso !== c.iso3 && !c.atWar.includes(iso));
      if (!target || !s.countries[target[0]]) continue;
      const tIso = target[0];
      if (st.initiatives.some(x => x.kind === "binding_sanction" && x.targetIso === tIso && s.monthCount - x.month < 12)) continue;
      const prop: OrgProposal = {
        id: s.nextId++, textFa: "تحریم الزامی " + org.fa + " علیه " + (s.countries[tIso]?.name ?? tIso),
        kind: "binding_sanction", targetIso: tIso, binding: true, month: s.monthCount,
      };
      const tally = resolutionVote(org, prop, s);
      if (tally.passed) {
        for (const m of tally.yes) {
          const M = s.countries[m];
          if (M && m !== tIso && !M.sanctionedBy.includes(tIso)) M.sanctionedBy.push(tIso);
        }
        if (!s.countries[tIso].sanctionedBy.includes(c.iso3)) s.countries[tIso].sanctionedBy.push(c.iso3);
        st.collective[tIso] = { orgId: org.id, since: s.monthCount, multiplier: clamp(1 + tally.yes.length * 0.15, 0.5, 5) };
        noteEvent(st, "تحریم جمعی " + org.fa + " علیه " + (s.countries[tIso]?.name ?? tIso) + " تصویب شد (ضریب " + st.collective[tIso].multiplier.toFixed(2) + ")");
      }
      st.initiatives.push({ id: prop.id, orgId: org.id, kind: prop.kind, targetIso: tIso, binding: true, month: s.monthCount, statusFa: tally.passed ? "تصویب شد" : "رأی نیاورد", tally });
      st.initiatives = capArr(st.initiatives, 12);
      recordMyVote(st, c.iso3, org.id, prop.id, tally, s.monthCount);
      break;
    }
  }
  // ── FE07: اعزام مأموریت صلح‌بانی به جنگ‌های طولانی (با خزانهٔ سالم)
  if (nextRand(s) < 0.3 && st.missions.length < 8 && c.treasury > gdp * 0.02) {
    const long = s.wars.filter(w => w.months > 12 && (w.a !== c.iso3 && w.b !== c.iso3));
    const w = long[Math.floor(nextRand(s) * long.length)];
    if (w && !st.missions.some(ms => ms.warKey === warKey(w.a, w.b) && ms.active)) {
      const org = myOrgs[0];
      const ms: OrgMission = {
        orgId: org.id, warKey: warKey(w.a, w.b), deployed: s.monthCount,
        costB: gdp * 0.0004, successProb: clamp(0.3 + gdp / 2000, 0.3, 0.85),
        active: true, noteFa: "مأموریت ناظر/صلح‌بان در جنگ " + (s.countries[w.a]?.name ?? w.a) + "–" + (s.countries[w.b]?.name ?? w.b),
      };
      st.missions.push(ms);
      if (st.memberships[org.id]) st.memberships[org.id].peaceContrib += ms.costB;
      noteEvent(st, "اعزام مأموریت صلح‌بانی: " + ms.noteFa);
    }
  }
  // ── FE01/FE09: بنیان‌گذاری سازمان اقتصادی جدید وقتی خلأ بزرگ هست (۳+ قدرت هم‌راستا)
  if (nextRand(s) < 0.04 && s.orgs.length < 12) {
    const bigEco = s.orgs.filter(o => o.kind === "economic" && o.members.length >= 5);
    const gap = bigEco.length < 3;
    const aligned = c.allies.filter(m => s.countries[m] && relOf(c, m) > 40).slice(0, 3);
    if (gap && gdp > 500 && aligned.length >= 2) {
      const id = "ORG" + s.nextId++;
      s.orgs.push({
        id, name: "Economic Community", fa: "جامعهٔ اقتصادی " + c.name,
        members: [c.iso3, ...aligned], permanent: [], voting: "one",
        budget: 0.05, resolutions: [], kind: "economic",
      });
      st.founded.push(id);
      noteEvent(st, "بنیان‌گذاری " + "جامعهٔ اقتصادی " + c.name + " با " + aligned.length + " متحد");
    }
  }
}

// جست‌وجوی جفت خصمانه در سازمان‌های ما (هر دو عضو و رابطه زیر −۶۰)
function findHostilePair(s: GameState, orgs: Organization[], selfIso: string): { org: Organization; a: string; b: string } | null {
  for (const org of orgs) {
    for (let i = 0; i < org.members.length; i++) {
      for (let j = i + 1; j < org.members.length; j++) {
        const a = org.members[i], b = org.members[j];
        const A = s.countries[a], B = s.countries[b];
        if (!A || !B || a === selfIso || b === selfIso) continue;
        if (a === b) continue;
        if ((A.rel[b] ?? 0) < -60 && (B.rel[a] ?? 0) < -60 && !A.atWar.includes(b)) return { org, a, b };
      }
    }
  }
  return null;
}
// ثبت رأی ما از روی نتیجهٔ شمارش (FE03)
function recordMyVote(st: OrgState, selfIso: string, orgId: string, propId: number, tally: OrgVoteTally, month: number): void {
  const decision: "yes" | "no" | "abstain" = tally.yes.includes(selfIso) ? "yes" : tally.no.includes(selfIso) ? "no" : "abstain";
  st.votesCast.push({ orgId, propId, decision, month });
  st.votesCast = capArr(st.votesCast, 24);
}

// ═══ گاردهای مرزی (TK003) ═══
export function orgEdgeGuards(st: OrgState): void {
  st.marketIntegration = clamp(isFinite(st.marketIntegration) ? st.marketIntegration : 0.08, 0, 1);
  st.compliancePressure = clamp(isFinite(st.compliancePressure) ? st.compliancePressure : 0, 0, 100);
  st.duesTotalB = Math.max(0, isFinite(st.duesTotalB) ? st.duesTotalB : 0);
  for (const id of Object.keys(st.memberships)) {
    const m = st.memberships[id];
    m.since = Math.max(0, isFinite(m.since) ? m.since : 0);
    m.duesPaidB = Math.max(0, isFinite(m.duesPaidB) ? m.duesPaidB : 0);
    m.peaceContrib = Math.max(0, isFinite(m.peaceContrib) ? m.peaceContrib : 0);
  }
  st.missions = capArr(st.missions, 8);
  for (const ms of st.missions) {
    ms.costB = Math.max(0, isFinite(ms.costB) ? ms.costB : 0);
    ms.successProb = clamp(isFinite(ms.successProb) ? ms.successProb : 0.5, 0, 1);
    if (ms.deployed < 0 || !isFinite(ms.deployed)) ms.deployed = 0;
    if (!ms.warKey) ms.active = false;
  }
  st.initiatives = capArr(st.initiatives, 12);
  for (const ini of st.initiatives) if (ini.tally) ini.tally.yesShare = clamp(isFinite(ini.tally.yesShare) ? ini.tally.yesShare : 0, 0, 1);
  st.votesCast = capArr(st.votesCast, 24);
  st.founded = capArr(st.founded, 10);
  st.appliedRes = capArr(st.appliedRes, 40);
  for (const tgt of Object.keys(st.collective)) {
    const p = st.collective[tgt];
    p.multiplier = clamp(isFinite(p.multiplier) ? p.multiplier : 1, 0.5, 5);
    p.since = Math.max(0, isFinite(p.since) ? p.since : 0);
  }
  st.resMirror = capArr(st.resMirror, 12);
  for (const r of st.resMirror) { r.month = isFinite(r.month) ? r.month : 0; if (!r.textFa) r.textFa = "—"; }
  st.lastEvents = capArr(st.lastEvents, 16);
}

// ═══ فید UI (TK005) ═══
export function orgFeed(c: Country, st: OrgState): FeedSection[] {
  const f0 = (x: number) => (isFinite(x) ? x.toFixed(0) : "—");
  const secs: FeedSection[] = [];
  const mems = Object.values(st.memberships);
  secs.push({
    title: "عضویت‌ها و حق عضویت",
    rows: mems.length
      ? mems.slice(0, 7).map(m => ({
        k: m.id,
        v: "از ماه " + f0(m.since) + " · پرداختی " + m.duesPaidB.toFixed(2) + " میلیارد $",
        tone: "neutral" as const,
      }))
      : [{ k: "عضویتی ندارد", v: "—", tone: "warn" as const }],
  });
  secs.push({
    title: "جامعهٔ اقتصادی و بازار",
    rows: [
      { k: "یکپارچگی بازار", v: f0(st.marketIntegration * 100) + "٪", tone: st.marketIntegration > 0.4 ? "good" : "warn" },
      { k: "شریکان تجاری فعال", v: f0(c.trade.length), tone: c.trade.length > 6 ? "good" : "warn" },
      { k: "فشار پایبندی قطعنامه‌ها", v: f0(st.compliancePressure), tone: st.compliancePressure > 60 ? "warn" : "good" },
      { k: "جمع حق عضویت", v: st.duesTotalB.toFixed(2) + " میلیارد $", tone: "neutral" },
    ],
  });
  secs.push({
    title: "مأموریت‌های صلح‌بانی",
    rows: st.missions.length
      ? st.missions.slice(-5).reverse().map(ms => ({
        k: ms.noteFa.slice(0, 56),
        v: (ms.active ? "فعال · احتمال موفقیت " + f0(ms.successProb * 100) + "٪" : "بسته"),
        tone: ms.active ? "good" : "neutral" as const,
      }))
      : [{ k: "مأموریتی فعال نیست", v: "—", tone: "neutral" as const }],
  });
  secs.push({
    title: "قطعنامه‌های اخیر سازمان‌های من",
    rows: st.resMirror.length
      ? st.resMirror.slice(0, 6).map(r => ({
        k: (r.orgFa) + ": " + (r.textFa).slice(0, 46),
        v: r.passed ? "تصویب شد" : "رأی نیاورد",
        tone: r.passed ? "good" : "warn" as const,
      }))
      : [{ k: "قطعنامه‌ای ثبت نشده", v: "—", tone: "neutral" as const }],
  });
  secs.push({
    title: "ابتکارها و رأی‌های من",
    rows: [
      ...st.initiatives.slice(-4).reverse().map(x => ({ k: ORG_PROPOSAL_FA[x.kind] + " (" + x.orgId + ")", v: x.statusFa, tone: x.statusFa === "تصویب شد" ? "good" as const : "warn" as const })),
      ...st.votesCast.slice(-4).reverse().map(v => ({ k: "رأی در " + v.orgId, v: v.decision === "yes" ? "موافق" : v.decision === "no" ? "مخالف" : "ممتنع", tone: "neutral" as const })),
      ...st.lastEvents.slice(0, 3).map(e => ({ k: e.slice(0, 60), v: "", tone: "neutral" as const })),
    ],
  });
  return secs;
}

// ═══ تست‌ها (TK006) — حداقل ۸ ═══
function scanFinite(x: unknown, path: string, errs: string[], depth = 0): void {
  if (depth > 6) return;
  if (typeof x === "number") { if (!isFinite(x)) errs.push(path + "=NaN/Inf"); return; }
  if (x === null || x === undefined) return;
  if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 50); i++) scanFinite(x[i], path + "[" + i + "]", errs, depth + 1); return; }
  if (typeof x === "object") { for (const k of Object.keys(x as object)) scanFinite((x as Record<string, unknown>)[k], path + "." + k, errs, depth + 1); }
}

export function orgTests(s: GameState): { name: string; ok: boolean; detail?: string }[] {
  const out: { name: string; ok: boolean; detail?: string }[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  const faRe = /[\u0600-\u06FF]/;
  const isos = ["USA", "IRN", "DEU", "PRK", "TUR"].filter(x => s.countries[x]);
  const states: Record<string, OrgState> = {};
  for (const iso of isos) states[iso] = initOrg(s.countries[iso], () => 0.31);
  try {
    for (let m = 0; m < 36; m++) {
      for (const iso of isos) {
        const c = s.countries[iso], st = states[iso];
        orgMonthly(s, c, st);
        orgEdgeGuards(st);
        orgAiDecide(s, c, st);
      }
      s.monthCount += 1;
    }
    // ۱) عضویت‌ها ثبت و حق عضویت متناهی
    const duesOk = isos.every(iso => Object.values(states[iso].memberships).every(m => isFinite(m.duesPaidB) && m.duesPaidB >= 0));
    const anyMember = isos.some(iso => Object.keys(states[iso].memberships).length > 0);
    T("ORG: عضویت و حق عضویت متناهی", duesOk && anyMember, isos.map(i => Object.keys(states[i].memberships).length).join("/"));
    // ۲) خزانه‌ها متناهی و نامنفی
    const treOk = Object.values(s.countries).every(c => isFinite(c.treasury) && c.treasury >= 0);
    T("ORG: خزانهٔ همهٔ کشورها متناهی", treOk);
    // ۳) تثبیت روابط برای قطعیت ریاضی رأی‌گیری (تست نباید به فرسایش تاریخ وابسته باشد)
    const pins: [string, string, number][] = [
      ["USA", "RUS", -80], ["DEU", "RUS", -80], ["FRA", "RUS", -80], ["IRN", "RUS", -80], ["CHN", "RUS", 60],
      ["USA", "GBR", 80], ["IRN", "USA", -80], ["CHN", "USA", -80], ["RUS", "USA", -80], ["PRK", "USA", -80], ["TUR", "USA", -80],
    ];
    for (const [a, b, v] of pins) if (s.countries[a] && s.countries[b]) s.countries[a].rel[b] = v;
    // ۴) وتو: عضو دائم مخالف → شکست
    const vetoOrg: Organization = {
      id: "TEST_SC", name: "Security Council", fa: "شورای آزمون",
      members: ["USA", "GBR", "FRA", "RUS", "CHN", "DEU", "IRN"], permanent: ["USA", "GBR", "FRA", "RUS", "CHN"],
      voting: "veto", budget: 0, resolutions: [], kind: "un",
    };
    const propVeto: OrgProposal = { id: 990001, textFa: "قطعنامهٔ آزمون وتو علیه بریتانیا", kind: "condemn", targetIso: "GBR", binding: false, month: s.monthCount };
    const tv = resolutionVote(vetoOrg, propVeto, s);
    T("ORG: وتوی عضو دائم → قطعنامه شکست می‌خورد", tv.passed === false && tv.vetoBy === "USA", "vetoBy=" + tv.vetoBy);
    // ۵) رأی وزنی: بلوک آریِ بزرگ (USA+DEU+FRA+IRN) در برابر چین — سهم تولید > نصف
    const wOrg: Organization = {
      id: "TEST_EC", name: "Economic Test", fa: "شورای وزنی آزمون",
      members: ["USA", "DEU", "FRA", "IRN", "CHN"], permanent: [], voting: "weighted", budget: 0, resolutions: [], kind: "economic",
    };
    const propW: OrgProposal = { id: 990002, textFa: "قطعنامهٔ وزنی آزمون علیه روسیه", kind: "sanction", targetIso: "RUS", binding: false, month: s.monthCount };
    const tw = resolutionVote(wOrg, propW, s);
    T("ORG: رأی وزنی سازگار (سهم آری > ۰٫۵)", tw.passed === true && tw.passed === (tw.yesShare > 0.5) && tw.vetoBy === null, "yesShare=" + tw.yesShare.toFixed(3) + " passed=" + tw.passed);
    // ۶) یک‌کشور-یک‌رأی: اکثریت ساده
    const oOrg: Organization = {
      id: "TEST_GA", name: "Assembly Test", fa: "مجمع آزمون",
      members: ["IRN", "CHN", "RUS", "PRK", "TUR"], permanent: [], voting: "one", budget: 0, resolutions: [], kind: "political",
    };
    const propO: OrgProposal = { id: 990003, textFa: "قطعنامهٔ مجمع علیه آمریکا", kind: "condemn", targetIso: "USA", binding: false, month: s.monthCount };
    const to = resolutionVote(oOrg, propO, s);
    // انتظار: هر پنج عضو با رابطهٔ منفی آری می‌دهند — اکثریت ساده
    T("ORG: اکثریت سادهٔ یک‌رأی درست محاسبه شد", to.passed === true && to.passed === (to.yes.length > oOrg.members.length / 2), "yes=" + to.yes.length + "/" + oOrg.members.length);
    // ۶) احتمال تصویب: وتو → صفر
    const ppVeto = passProbability(vetoOrg, propVeto, s);
    T("ORG: احتمال تصویب با وتو صفر است", ppVeto === 0, "p=" + ppVeto.toFixed(2));
    // ۷) یکپارچگی بازار در کران و مثبت برای عضو اتحادیهٔ اروپا
    const integOk = isos.every(iso => isFinite(states[iso].marketIntegration) && states[iso].marketIntegration >= 0 && states[iso].marketIntegration <= 1);
    const deuUp = states.DEU ? states.DEU.marketIntegration > 0.15 : false;
    T("ORG: یکپارچگی بازار متناهی و برای DEU رشد کرده", integOk && deuUp, "DEU=" + (states.DEU?.marketIntegration ?? 0).toFixed(3));
    // ۸) فید غیرخالی و فارسی
    const feed = orgFeed(s.countries.IRN, states.IRN);
    const feedOk = feed.length >= 4 && feed.every(sec => sec.rows.length > 0 && faRe.test(sec.title));
    T("ORG: فید سازمانی غیرخالی و فارسی", feedOk, "بخش‌ها: " + feed.length);
    // ۹) تناقض‌ناپذیری قواعد با حالت خالی
    const emptyTally = resolutionVote({ id: "EMPTY", name: "Empty", fa: "خالی", members: [], permanent: [], voting: "veto", budget: 0, resolutions: [], kind: "un" }, { id: 990004, textFa: "خالی", kind: "condemn", binding: false, month: 0 }, s);
    T("ORG: سازمان بدون عضو بی‌خطا و ناگذر", emptyTally.passed === false, "yes=" + emptyTally.yes.length);
    // ۱۰) NaN عمیق
    const errs: string[] = [];
    for (const iso of isos) scanFinite(states[iso], "org." + iso, errs);
    T("ORG: بدون NaN/Inf در کل OrgState", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) {
    T("ORG: بدون خطای اجرا", false, String(e));
  }
  // ۱۱) حالت حدی: کشور بدون هیچ عضویتی (خروج اجباری از همه)
  try {
    const X = s.countries.PRK ?? s.countries[isos[0]];
    for (const o of s.orgs) o.members = o.members.filter(m => m !== X.iso3);
    X.allies = []; X.trade = [];
    for (const o of Object.values(s.countries)) { if (o.iso3 !== X.iso3) { X.rel[o.iso3] = -100; o.rel[X.iso3] = -100; if (!X.sanctionedBy.includes(o.iso3)) X.sanctionedBy.push(o.iso3); } }
    const xst = initOrg(X, () => 0.5);
    for (let m = 0; m < 12; m++) { orgMonthly(s, X, xst); orgEdgeGuards(xst); orgAiDecide(s, X, xst); s.monthCount += 1; }
    const errs: string[] = [];
    scanFinite(xst, "org.extreme", errs);
    T("ORG: حالت حدی (بدون عضویت) بدون NaN و کارا", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) {
    T("ORG: حالت حدی بدون خطا", false, String(e));
  }
  return out;
}
