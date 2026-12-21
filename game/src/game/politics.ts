// ─── ماژول سیاست (WBS: GOV/ELE/LAW/DIP/ORG — ۳۶۷ وظیفه) ─────────────────
import type { GameState, Country, Party, Bill } from "./types";
import { PARTY_TEMPLATES, ORG_DEFS } from "./data2";
import { clamp, gdpB } from "./economy";
import { nextRand, localRng } from "./rng";
import { MKT_BOUNDS } from "./trade";

const clampP = (v: number, a = 0, b = 100) => clamp(v, a, b);
const POLICY_GOV: Record<string, string> = {
  press_free: "democracy", censor: "authoritarian",
};
const MINISTER_NAMES = ["م. رضایی", "ا. کاظمی", "س. مرادی", "ن. احمدی", "ح. توکلی", "ف. شریفی", "ب. قاسمی", "ل. نوری", "ک. صادقی", "ج. فرهادی"];

export function initPolitics(c: Country, rng: () => number): void {
  const dem = c.govt === "democracy" || c.govt === "hybrid";
  const n = dem ? 3 + Math.floor(rng() * 3) : 2;
  const shuffled = [...PARTY_TEMPLATES].sort(() => rng() - 0.5).slice(0, n);
  let seatsLeft = 100;
  const parties: Party[] = shuffled.map((t, i) => {
    const seats = i === 0 ? 34 + Math.floor(rng() * 18) : Math.floor(seatsLeft / (n - i) * (0.7 + rng() * 0.5));
    return { id: "p" + i, name: t.name, ideo: t.ideo, pop: 0, seats };
  });
  const tot = parties.reduce((a, p) => a + p.seats, 0) || 1;
  parties.forEach(p => { p.seats = Math.max(4, Math.round(p.seats / tot * 100)); p.pop = p.seats + (rng() * 10 - 5); });
  parties[0].pop += 8;
  const portfolioNames = ["defense", "economy", "foreign", "interior"];
  const cabinet: Record<string, { name: string; comp: number }> = {};
  for (const pf of portfolioNames) cabinet[pf] = { name: MINISTER_NAMES[Math.floor(rng() * MINISTER_NAMES.length)], comp: 40 + Math.floor(rng() * 45) };
  c.pol = {
    legitimacy: c.govt === "democracy" ? 62 : 45,
    constitution: { term: 48, termLimit: c.govt === "democracy" ? 2 : 99, amendmentThreshold: c.govt === "democracy" ? 67 : 60, electoralSystem: c.govt === "democracy" && rng() < 0.35 ? "majoritarian" : "prorata" },
    cabinet,
    courtIndependence: c.govt === "democracy" ? 55 + rng() * 25 : 15 + rng() * 20,
    termCount: 0,
    parties, rulingCoalition: [parties[0].id],
    parliamentSeats: 100,
    bills: [], policies: {}, policyCooldown: {},
    emergency: 0, pressFreedom: c.govt === "democracy" ? 68 : c.govt === "authoritarian" ? 18 : 40,
    protestLevel: 8 + rng() * 8, campaignFund: 0,
    militaryLoyalty: 55 + rng() * 20, corruption: 20 + rng() * 35,
  };
}

// ─── انتخابات کامل (ELE-FE01..13) ───
export function runElection(s: GameState, c: Country): void {
  const P = c.pol;
  // مشارکت (ELE-FE01): مشروعیت + اجبار/آزادی
  const turnout = clamp(42 + P.legitimacy * 0.35 + c.approval * 0.1 + (P.protestLevel > 50 ? -6 : 4), 25, 92);
  // رأی: محبوبیت دولت + اقتصاد + جنگ + شعار تبلیغاتی
  const incBonus = c.approval * 0.5 + clamp((c.macro.gdpReal / Math.max(1, gdpB(c) * 0.9) - 1) * 100, -8, 8) - c.atWar.length * 6 + P.campaignFund * 0.05;
  let total = 0;
  const votes = P.parties.map((p, i) => {
    let v = p.pop * 0.6 + (i === 0 ? incBonus : (P.protestLevel > 45 ? 6 : 0));
    v = Math.max(2, v); total += v; return v;
  });
  // تبدیل رأی به کرسی (ELE-FE02/03/04): نظام انتخاباتی مادهٔ قانون اساسی
  const sys = P.constitution.electoralSystem;
  const converted = votes.map(v => {
    let share = v / total;
    if (sys === "majoritarian") return Math.pow(share, 1.55) * 1.28;          // برنده‌گرا: تمرکز جغرافیایی = کرسی بیشتر
    if (sys === "mixed") return share * 0.65 + Math.pow(share, 1.3) * 0.35;
    return share;                                                               // نسبی
  });
  const convTot = converted.reduce((a, b) => a + b, 0) || 1;
  P.parties.forEach((pt, i) => {
    const share = converted[i] / convTot;
    pt.seats = share > 0.04 ? Math.round(share * P.parliamentSeats) : 0;
    pt.pop = clamp((votes[i] / total) * 100, 2, 70);
  });
  const seatTot = P.parties.reduce((a, p) => a + p.seats, 0) || 1;
  P.parties.forEach(p => { p.seats = Math.round(p.seats / seatTot * P.parliamentSeats); });
  // ائتلاف (ELE-FE09): بزرگ‌ترین + نزدیک‌ترین ایدئولوژیک تا اکثریت
  const sorted = [...P.parties].sort((a, b) => b.seats - a.seats);
  const gov: Party[] = [sorted[0]];
  let seats = sorted[0].seats;
  for (let i = 1; i < sorted.length && seats < 51; i++) {
    if (Math.abs(sorted[i].ideo - sorted[0].ideo) < 0.75) { gov.push(sorted[i]); seats += sorted[i].seats; }
  }
  const wasRuling = P.rulingCoalition.includes(sorted[0].id);
  P.rulingCoalition = gov.map(p => p.id);
  const winner = sorted[0];
  const isPlayer = c.iso3 === s.playerIso;
  if (isPlayer) {
    if (wasRuling) {
      c.approval = clampP(c.approval + 4);
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: `انتخابات برگزار شد (مشارکت ${turnout.toFixed(0)}٪) — جریان حاکم پیروز ماند؛ ائتلاف ${gov.length} حزبی با ${seats} کرسی.` });
    } else {
      c.approval = 52; c.stability = clampP(c.stability - 3);
      c.tax = clamp(c.tax + (winner.ideo > 0.4 ? -2 : 2), 10, 50);
      c.wel = clamp(c.wel + (winner.ideo < -0.3 ? 1.2 : -0.8), 2, 15);
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: `انتخابات (مشارکت ${turnout.toFixed(0)}٪) — «${winner.name}» پیروز شد و جهت‌گیری سیاست‌ها تغییر کرد.` });
      s.notifications.push({ id: s.nextId++, day: s.day, title: "تغییر دولت در انتخابات", body: `${winner.name} کاخ را گرفت؛ سیاست‌های کلیدی تعدیل شد.`, sev: "warn", read: false });
    }
  } else if (nextRand(s) < 0.06) {
    s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: `در ${c.name} انتخابات برگزار شد و «${winner.name}» پیروز شد.`, iso: c.iso3 });
  }
  P.campaignFund = 0;
  c.elec = P.constitution.term;
  P.termCount += 1;
  // سقف دورهٔ رهبری (GOV-FE02): قانون اساسی اجباری می‌کند رهبر عوض شود
  if (P.termCount > P.constitution.termLimit && c.iso3 === s.playerIso) {
    s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: "محدودیت دورهٔ ریاست بر اساس قانون اساسی: نوبت به چهرهٔ جدیدی از جریان حاکم رسید." });
    P.termCount = 1;
    c.approval = clampP(c.approval + 2);
  }
}

// ─── روند ماهانهٔ سیاست داخلی (LAW/GOV) ───
export function politicsMonthly(s: GameState, c: Country): void {
  const P = c.pol;
  // اثر سیاست‌های فعال (LAW-FE01/11) + سرد شدن اعتراض‌ها
  let polApproval = 0, polStab = 0, polGrowth = 0, polCorr = 0, polPol = 0, polBirth = 0, polResearch = 0, polUnemp = 0, polPollution = 0, polLegit = 0;
  for (const pid in P.policies) {
    P.policies[pid] += 1;
    const eff = POLICY_EFF[pid];
    if (eff) {
      polApproval += eff.approval ?? 0; polStab += eff.stability ?? 0; polGrowth += eff.growth ?? 0;
      polCorr += eff.corruption ?? 0; polBirth += eff.birth ?? 0; polResearch += eff.research ?? 0;
      polUnemp += eff.unemp ?? 0; polPollution += eff.pollution ?? 0; polLegit += eff.legitimacy ?? 0; polPol += eff.inflation ?? 0;
    }
  }
  c.approval = clampP(c.approval + polApproval * 0.25);
  c.stability = clampP(c.stability + polStab * 0.15);
  P.corruption = clampP(P.corruption + polCorr * 0.3 + (c.govt === "authoritarian" ? 0.08 : 0) - 0.05);
  P.legitimacy = clampP(P.legitimacy + (polLegit + (c.govt === "democracy" ? 0.25 : -0.05) + (c.approval > 55 ? 0.15 : -0.1) + (P.corruption > 55 ? -0.25 : 0.1)) * 0.5, 0, 100);
  P.pressFreedom = clampP(P.pressFreedom + (c.govt === "democracy" ? 0.3 : -0.1) * 0.5, 2, 95);
  P.militaryLoyalty = clampP(P.militaryLoyalty + (c.forces.procurement > 15 ? 0.2 : -0.05) + (c.stability > 60 ? 0.1 : -0.2) + (P.policies["nat_service"] ? 0.15 : 0));

  // اعتراض‌ها و پلکان تشدید (LAW-FE05/06)
  const grievance = (50 - c.approval) * 0.6 + (P.legitimacy < 40 ? (40 - P.legitimacy) * 0.4 : 0) + (c.popS.poverty > 35 ? (c.popS.poverty - 35) * 0.2 : 0) + (c.macro.unemployment > 14 ? 4 : 0) + ((c as Country & { foodSec?: number }).foodSec !== undefined && (c as Country & { foodSec?: number }).foodSec! < 35 ? 6 : 0) - (c.govt === "authoritarian" ? 6 : 0);
  P.protestLevel = clampP(P.protestLevel + (grievance * 0.12 - P.protestLevel * 0.1), 0, 100);
  if (P.protestLevel > 70 && nextRand(s) < 0.22) {
    c.stability = clampP(c.stability - 4); c.approval = clampP(c.approval - 2);
    if (c.iso3 === s.playerIso) s.notifications.push({ id: s.nextId++, day: s.day, title: "اعتصاب و تظاهرات سراسری", body: "پلکان اعتراض به سطح خطرناک رسید؛ رفاه یا آزادی بیشتر لازم است.", sev: "warn", read: false });
    s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: `${c.name}: موج اعتصابات و تظاهرات سراسری.`, iso: c.iso3 });
    s.chains.push({ id: "prot" + s.monthCount, steps: ["کاهش محبوبیت", "تظاهرات", c.stability < 35 ? "بحران نظم" : "فشار اصلاحات"], current: 0, iso: c.iso3 });
  }
  // کودتا (LAW-FE08): وفاداری نظامی پایین + ناآرامی
  if (c.stability < 32 && P.militaryLoyalty < 42 && nextRand(s) < 0.055) {
    c.govt = "authoritarian"; c.couped = true;
    c.approval = 44; c.stability = 46; c.elec = 0; P.legitimacy = clampP(P.legitimacy - 25, 0, 100);
    s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: `coup در ${c.name}! ارتش قدرت را گرفت؛ نظامیان حکومت نظامی اعلام کردند.`, iso: c.iso3 });
    if (c.iso3 === s.playerIso) s.gameOver = "coup";
    return;
  }
  // انقلاب (LAW-FE09): مشروعیت صفر + اعتراض دائمی
  if (P.legitimacy < 18 && P.protestLevel > 82 && nextRand(s) < 0.08) {
    const was = c.govt;
    c.govt = c.govt === "authoritarian" ? (nextRand(s) < 0.5 ? "democracy" : "hybrid") : "democracy";
    c.approval = 55; c.stability = 40; P.legitimacy = 55; c.couped = false;
    s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: `انقلاب در ${c.name}! رژیم ${was === "authoritarian" ? "اقتدارگرا" : "پیشین"} سرنگون شد.`, iso: c.iso3 });
    if (c.iso3 === s.playerIso) s.gameOver = "revolution";
    return;
  }
  // وضعیت اضطراری (LAW-FE10): فرسایش مشروعیت
  if (P.emergency > 0) {
    P.emergency -= 1;
    P.legitimacy = clampP(P.legitimacy - 0.8);
    c.stability = clampP(c.stability + 0.6);
    if (P.emergency === 0 && c.iso3 === s.playerIso) s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: "وضعیت اضطراری قانوناً پایان یافت (بند غروب)." });
  }
  // انتخابات (ELE)
  if ((c.govt === "democracy" || c.govt === "hybrid") && c.elec > 0) {
    c.elec -= 1;
    if (c.elec === 0) runElection(s, c);
    else if (c.elec < 4 && c.iso3 === s.playerIso) {
      // شب‌های آخر کمپین: سرمایه‌گذاری تبلیغاتی (ELE-FE08)
      P.campaignFund += gdpB(c) * 0.0;
    }
  }
  // لایحه‌های پارلمان (ELE-FE11/12)
  for (let i = P.bills.length - 1; i >= 0; i--) {
    const b: Bill = P.bills[i];
    b.months += 1;
    if (b.months >= 2) {
      const govSeats = P.parties.filter(p => P.rulingCoalition.includes(p.id)).reduce((a, p) => a + p.seats, 0);
      const support = clamp(govSeats + (c.approval > 55 ? 8 : -8) + (P.protestLevel > 60 ? 4 : 0), 0, 100);
      b.status = support + b.support >= 52 ? "passed" : "rejected";
      if (c.iso3 === s.playerIso) {
        s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: b.status === "passed" ? `پارلمان «${b.name}» را تصویب کرد (${support + b.support} رأی موافق).` : `پارلمان «${b.name}» را رد کرد (${support + b.support} رأی موافق).` });
        if (b.status === "rejected") s.notifications.push({ id: s.nextId++, day: s.day, title: "لایحه رد شد", body: `«${b.name}» اکثریت نیافت.`, sev: "warn", read: false });
      }
      P.bills.splice(i, 1);
    }
  }
  // اثر شایستگی کابینه (GOV-FE04/ELE-FE10)
  const cab = P.cabinet;
  const cabAvg = Object.values(cab).reduce((a, m) => a + m.comp, 0) / Math.max(1, Object.keys(cab).length);
  c.approval = clampP(c.approval + (cabAvg - 50) * 0.015);
  c.stability = clampP(c.stability + (cab.interior?.comp ?? 50) * 0.004 - 0.2);
  c.macro.cycle += ((cab.economy?.comp ?? 50) - 50) * 0.0015;
  P.militaryLoyalty = clampP(P.militaryLoyalty + ((cab.defense?.comp ?? 50) - 50) * 0.008);
  // دادگاه‌های مستقل (GOV-FE10): سیاست‌های ناسازگار را ابطال می‌کنند؛ وضعیت اضطراری را کوتاه می‌کنند
  if (P.courtIndependence > 55 && nextRand(s) < 0.04) {
    const strikeable = Object.keys(P.policies).find(id => {
      const d = POLICY_GOV[id];
      return d && ((d === "democracy" && c.govt !== "democracy") || (d === "authoritarian" && c.govt === "democracy"));
    });
    if (strikeable && c.iso3 === s.playerIso) {
      delete P.policies[strikeable];
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: "دیوان عالی سیاست «" + strikeable + "» را خلاف قانون اساسی ابطال کرد." });
      s.notifications.push({ id: s.nextId++, day: s.day, title: "ابطال قانونی", body: "دادگاه مستقل یکی از سیاست‌های دولت را متوقف کرد.", sev: "warn", read: false });
    }
  }
  if (P.emergency > 0 && P.courtIndependence > 65 && nextRand(s) < 0.15) {
    P.emergency = Math.max(0, P.emergency - 2);
    if (c.iso3 === s.playerIso) s.news.unshift({ id: s.nextId++, day: s.day, cat: "pol", text: "قضات وضعیت اضطراری را ناقض قانون اساسی خواندند؛ مدت آن کوتاه شد." });
  }
  // وتوی نهادی (GOV-FE06): پارمنت ضدانقلاب لایحه‌های ساختاری را می‌بندد
  const oppSeats = P.parties.filter(x => !P.rulingCoalition.includes(x.id)).reduce((a, x) => a + x.seats, 0);
  (c as Country & { vetoRisk?: number }).vetoRisk = clamp(oppSeats - 48 + P.legitimacy * 0.1, 0, 100) > 55 ? 1 : 0;

  // فرسایش محبوبیت پایه
  const welGap = c.wel - (c.govt === "democracy" ? 8 : c.govt === "authoritarian" ? 5 : 6.5);
  let target = 50 + welGap * 2.0 - (c.tax - 28) * 0.75 + polApproval * 0.4;
  target += clamp((c.macro.gdpReal / Math.max(1, gdpB(c)) - 1) * 400, -14, 14);
  target -= c.atWar.length * 7 - c.sanctionedBy.length * 0.7;
  target += (P.pressFreedom > 60 ? 1 : 0) - P.corruption * 0.06;
  c.approval = clampP(c.approval + (target - c.approval) * 0.13 + (nextRand(s) - 0.5) * 1.8);
  const stT = 34 + c.approval * 0.42 + P.legitimacy * 0.14 + (c.govt === "authoritarian" ? 8 : 0) + (c.gdpPc > 25 ? 5 : 0) + polStab * 0.3;
  c.stability = clampP(c.stability + (stT - c.stability) * 0.1);
}

const POLICY_EFF: Record<string, Partial<Record<"approval" | "stability" | "legitimacy" | "growth" | "birth" | "corruption" | "research" | "unemp" | "pollution" | "inflation", number>>> = {
  subsidy_food: { approval: 5, stability: 2, inflation: -0.5 },
  min_wage: { approval: 3, unemp: 1.2 },
  uhc: { approval: 6, legitimacy: 6, birth: 0.4 },
  free_edu: { legitimacy: 5, research: 8, birth: -0.2 },
  flat_tax: { approval: -3, growth: 0.4, corruption: -2 },
  wealth_tax: { approval: 4, growth: -0.3, corruption: -4 },
  anti_corr: { legitimacy: 8, corruption: -10, growth: 0.3 },
  press_free: { legitimacy: 6, approval: -1, corruption: -6 },
  censor: { stability: 5, legitimacy: -8, approval: 2 },
  nat_service: { stability: 3, unemp: -0.8 },
  green_new: { pollution: -8, research: 5, growth: 0.2 },
  carbon_tax: { pollution: -6, approval: -2, growth: -0.2 },
  baby_boost: { birth: 1.5, approval: 2 },
  pension_up: { approval: 4, birth: -0.3 },
  tech_park: { research: 12, growth: 0.5 },
  import_sub: { growth: 0.3, inflation: 0.8, approval: 2 },
  open_door: { growth: 0.7, unemp: 0.6 },
  sme_credit: { unemp: -1.4, growth: 0.3 },
  housing: { approval: 4, unemp: -1.0 },
  urban_rail: { growth: 0.4, pollution: -3 },
  e_visa: { growth: 0.3, approval: -1 },
  skill_visa: { research: 8, unemp: 0.2 },
  dig_gov: { corruption: -8, legitimacy: 5 },
  state_cap: { growth: 0.8, inflation: 0.5, corruption: 3 },
};

// ─── بهروزرسانی ماهانهٔ سازمان‌های بینالمللی (ORG) ───
export function initOrgs(): GameState["orgs"] {
  return ORG_DEFS.map(o => ({ ...o, members: [...o.members], resolutions: [] }));
}

export function orgMonthly(s: GameState): void {
  const un = s.orgs.find(o => o.id === "UN");
  // قطعنامهٔ سازمان ملل برای جنگ‌های طولانی (ORG-FE03/04)
  if (un) {
    for (const w of s.wars) {
      if (w.months > 0 && w.months % 9 === 0) {
        const target = w.score > 0 ? w.a : w.b;
        // وتوی اعضای دائم (ORG-FE03)
        const vetoBy = un.permanent.find(p => p === target || ((s.countries[p]?.rel[target] ?? 0) > 65));
        const passed = !vetoBy;
        un.resolutions.push({ id: s.nextId++, text: `قطعنامهٔ آتش‌بس ${s.countries[w.a]?.name}–${s.countries[w.b]?.name}`, passed, kind: "ceasefire", month: s.monthCount });
        if (un.resolutions.length > 30) un.resolutions.shift();
        if (passed) {
          w.exA += 6; w.exB += 6; // فشار بین‌المللی = خستگی جنگی
          const A = s.countries[w.a], B = s.countries[w.b];
          if (A) A.stability = clampP(A.stability - 2); if (B) B.stability = clampP(B.stability - 2);
          if (w.a === s.playerIso || w.b === s.playerIso) {
            s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: "شورای امنیت قطعنامهٔ آتش‌بس تصویب کرد؛ ادامهٔ جنگ هزینهٔ مشروعیت دارد." });
          }
        } else if (w.a === s.playerIso || w.b === s.playerIso) {
          s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `وتو در شورای امنیت: ${s.countries[vetoBy]?.name} قطعنامهٔ آتش‌بس را مسدود کرد.` });
        }
      }
    }
    // مأموریت صلح‌بانی (ORG-FE07)
    if (nextRand(s) < 0.15) {
      const long = s.wars.filter(w => w.months > 14);
      const w = long[Math.floor(nextRand(s) * long.length)];
      if (w) {
        w.exA += 8; w.exB += 8;
        s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: "مجمع عمومی: اعزام مأموریت صلح‌بانان به جبهه‌های درگیری." });
      }
    }
  }
  // داوری و حل اختلاف میان اعضا (ORG-FE05)
  for (const org of s.orgs) {
    for (let wi = 0; wi < s.wars.length; wi++) {
      const w = s.wars[wi];
      if (!org.members.includes(w.a) || !org.members.includes(w.b)) continue;
      if (w.months > 6 && nextRand(s) < 0.25) {
        w.exA += 10; w.exB += 10;
        org.resolutions.push({ id: s.nextId++, text: `داوری ${org.fa}: فراخوان صلح میان ${s.countries[w.a]?.name} و ${s.countries[w.b]?.name}`, passed: true, kind: "arbitration", month: s.monthCount });
        if (w.a === s.playerIso || w.b === s.playerIso) s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `${org.fa} پروندهٔ جنگ شما را به داوری گرفت؛ فشار صلح زیاد شد.` });
        if (nextRand(s) < 0.35) { settleFromOrg(s, wi); }
      }
    }
  }
  // تحریم جمعی سازمان‌ها (ORG-FE06): متجاوز تمام‌عیار هدف موج تحریم اعضا می‌شود
  if (nextRand(s) < 0.12) {
    const aggressor = s.wars.find(w => w.aims === "total" && w.months > 10 && Math.abs(w.score) > 30);
    if (aggressor) {
      const target = aggressor.score > 0 ? aggressor.a : aggressor.b;
      const T = s.countries[target];
      let added = 0;
      for (const org of s.orgs) {
        if (!org.members.includes(target)) continue;
        for (const m of org.members) {
          const M = s.countries[m];
          if (M && m !== target && !T.sanctionedBy.includes(m) && (M.rel[target] ?? 0) < 30) { T.sanctionedBy.push(m); added++; }
        }
      }
      if (added > 0 && (target === s.playerIso || added > 4)) {
        s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `قطعنامهٔ تحریم جمعی: ${added} کشور عضو سازمان‌ها علیه ${T.name} تحریم اعمال کردند.`, iso: target });
      }
    }
  }
  // تعلیق عضویت (ORG-FE02): عضو جنگ‌طلب در سازمان اقتصادی تعلیق می‌شود
  for (const org of s.orgs) {
    if (org.kind !== "economic") continue;
    const warmember = org.members.find(m => { const C = s.countries[m]; return C && C.atWar.length >= 2; });
    if (warmember && nextRand(s) < 0.1) {
      org.members = org.members.filter(m => m !== warmember);
      org.resolutions.push({ id: s.nextId++, text: `تعلیق عضویت ${s.countries[warmember]?.name} در ${org.fa}`, passed: true, kind: "suspension", month: s.monthCount });
      if (warmember === s.playerIso) s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `عضویت شما در ${org.fa} به دلیل جنگ‌طلبی تعلیق شد!` });
    }
    // انحلال (ORG-FE01): سازمان بی‌عضو منحل می‌شود؛ تأسیس جدید توسط قدرت‌ها (ORG-FE09)
    if (org.members.length < 3) {
      s.orgs.splice(s.orgs.indexOf(org), 1);
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `${org.fa} رسماً منحل شد.` });
    }
  }
  if (s.orgs.length < 9 && nextRand(s) < 0.02) {
    const founders = Object.values(s.countries).filter(c => c.allies.length >= 2 && gdpB(c) > 300);
    const F = founders[Math.floor(nextRand(s) * founders.length)];
    if (F) {
      const id = "ORG" + s.monthCount;
      s.orgs.push({ id, name: "New Bloc", fa: `بلوک ${F.name}`, members: [F.iso3, ...F.allies.slice(0, 3)], permanent: [], voting: "one", budget: 0.05, resolutions: [], kind: "political" });
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `${F.name} با متحدانش سازمان منطقه‌ای جدیدی تأسیس کرد.` });
    }
  }
  // اوپک: تنظیم عرضه (ORG-FE08) — نوشتن قیمت با کران یگانهٔ MKT_BOUNDS (ISS-MKT-FE13-2)
  const opec = s.orgs.find(o => o.id === "OPEC");
  if (opec && nextRand(s) < 0.5) {
    const dir = s.market.oil < 65 ? 1 : s.market.oil > 105 ? -1 : 0;
    if (dir !== 0) {
      s.market.oil = clamp(s.market.oil * (1 + dir * 0.035), MKT_BOUNDS.oil[0], MKT_BOUNDS.oil[1]);
      s.market.gas = clamp(s.market.gas * (1 + dir * 0.02), MKT_BOUNDS.gas[0], MKT_BOUNDS.gas[1]);
      if (nextRand(s) < 0.3) s.news.unshift({ id: s.nextId++, day: s.day, cat: "econ", text: dir > 0 ? "اوپک+: کاهش عرضه برای حمایت از قیمت نفت." : "اوپک+: افزایش تولید برای مهار قیمت‌ها." });
    }
  }
  // صندوق بین‌المللی پول: وام نجات (ORG/IMF)
  if (nextRand(s) < 0.3) {
    const crisis = Object.values(s.countries).find(c => c.debt > gdpB(c) * 1.8 && c.treasury < gdpB(c) * 0.005 && !c.atWar.length);
    if (crisis) {
      const loan = gdpB(crisis) * 0.06;
      crisis.treasury += loan; crisis.debt += loan * 1.05;
      crisis.wel = Math.max(1.5, crisis.wel - 1.5); crisis.tax = clamp(crisis.tax + 2, 0, 60);
      crisis.approval = clampP(crisis.approval - 4);
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "econ", text: `${crisis.name} بستهٔ وام IMF را پذیرفت؛ ریاضت در ازای ${loan.toFixed(0)} میلیارد دلار.`, iso: crisis.iso3 });
    }
  }
}

// ─── بهانۀ جنگ و مشروعیت حمله (DIP-FE10) ───
export function casusBelli(s: GameState, a: Country, b: Country): { score: number; label: string } {
  let sc = 0; const reasons: string[] = [];
  const rel = a.rel[b.iso3] ?? 0;
  if (rel < -70) { sc += 40; reasons.push("دشمنی شدید"); }
  if (b.atWar.some(e => a.allies.includes(e))) { sc += 35; reasons.push("دفاع از متحد"); }
  if (b.sanctionedBy.includes(a.iso3) || a.sanctionedBy.includes(b.iso3)) { sc += 10; reasons.push("تحریم متقابل"); }
  const w = s.wars.find(x => (x.a === b.iso3 && x.b !== a.iso3) || (x.b === b.iso3 && x.a !== a.iso3));
  if (w && w.months > 12) { sc += 15; reasons.push("فرصت‌طلبی از جنگ دیگر"); }
  if (a.govt === "democracy") sc -= 15;
  if (a.govt === "authoritarian") sc += 10;
  return { score: clamp(sc, 0, 100), label: reasons.length ? reasons.join(" + ") : "بدون بهانهٔ مشروع" };
}

// داوری سازمانی: تسویهٔ صلح با نظارت سازمان
function settleFromOrg(s: GameState, idx: number): void {
  const w = s.wars[idx];
  if (!w) return;
  s.wars.splice(idx, 1);
  const A = s.countries[w.a], B = s.countries[w.b];
  if (A) A.atWar = A.atWar.filter(x => x !== w.b);
  if (B) B.atWar = B.atWar.filter(x => x !== w.a);
  if (A) A.rel[w.b] = -30;
  if (B) B.rel[w.a] = -30;
  s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `با داوری سازمان‌های بین‌المللی، جنگ ${A?.name}–${B?.name} با آتش‌بس پایان یافت.` });
}
