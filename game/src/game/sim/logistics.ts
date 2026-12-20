// ─── LOG: لجستیک و شبکهٔ حمل‌ونقل — ۱۱ ویژگی WBS (LOG-FE01..FE11) ────────────
// گراف حمل: گره‌ها = استان‌ها + بنادر + گلوگاه‌های جهانی (s.chokepoints).
// خروجی‌های کلیدی برای بقیهٔ سیستم‌ها: st.freightIndex (۸۰..۱۶۰) و st.militarySupply (۰..۱).
// قطعیت: تصادف فقط با nextRand(s) یا پارامتر rng در init.
import type { Country, GameState } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import { LANDLOCKED, ISLAND_NATIONS } from "../data2";
import type { FeedSection } from "./types";

// ═══ ثابت‌های مدل ═══
const REGION_CENTER: Record<string, { lon: number; lat: number }> = {
  ME: { lon: 45, lat: 30 }, EU: { lon: 12, lat: 50 }, AS: { lon: 95, lat: 35 }, AF: { lon: 20, lat: 5 },
  NA: { lon: -100, lat: 42 }, SA: { lon: -60, lat: -20 }, OC: { lon: 140, lat: -25 },
};
const KIND_FA: Record<string, string> = { rail: "ریل", highway: "بزرگ‌راه", port: "بندر" };
const distKm = (a: { lon: number; lat: number }, b: { lon: number; lat: number }) => {
  const dx = (a.lon - b.lon) * 111 * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  const dy = (a.lat - b.lat) * 111;
  return Math.hypot(dx, dy);
};

// ═══ انواع دادهٔ ماژول ═══
export interface LogProject { id: number; kind: "rail" | "highway" | "port"; prov: string; monthsLeft: number; totalMonths: number; cost: number; } // پروژهٔ حمل‌ونقل (LOG-FE10)
export interface LogState {
  netDensity: number;       // تراکم شبکهٔ حمل‌ونقل ۰..۱۰۰ (LOG-FE01)
  shares: { road: number; rail: number; sea: number; air: number }; // سهم شیوه‌ها (جمع ۱) (LOG-FE01)
  throughput: number;       // ظرفیت عبوری شبکه ۰..۱۰۰ (LOG-FE02)
  utilization: number;      // ٪ تقاضا/ظرفیت ۰..۱۵۰ (LOG-FE02)
  congestion: number;       // ازدحام ۰..۱۰۰ (LOG-FE02)
  freightIndex: number;     // شاخص کرایهٔ حمل ۸۰..۱۶۰ — خروجی کلیدی (LOG-FE03)
  travelTimeIdx: number;    // شاخص زمان ترانزیت (۱۰۰=پایه) (LOG-FE03)
  chokeOpenness: number;    // میانگین بازبودن گلوگاه‌های استفاده‌شده ۰..۱۰۰ (LOG-FE04)
  reroutes: number;         // مسیریابی‌های جایگزین در ماه (LOG-FE04)
  lastMile: number;         // پوشش توزیع کیلومتر آخر ۰..۱۰۰ (LOG-FE05)
  militarySupply: number;   // نسبت تدارکات نظامی ۰..۱ — خروجی کلیدی (LOG-FE06)
  depotDepth: number;       // عمق انبارهای پیشانی ۰..۱۰۰ (LOG-FE06)
  portCap: number;          // ظرفیت بندری ۰..۱۰۰ (LOG-FE07)
  containerThru: number;    // توان تناگر کنترینری (میلیون TEU/سال) (LOG-FE07)
  blocked: number;          // فشار بلوکاژ/اختلال ۰..۱۰۰ (LOG-FE08)
  tollRevenue: number;      // عوارض گلوگاه‌های تحت کنترل (میلیارد $/ماه) (LOG-FE08)
  transitAccess: number;    // حق عبور از همسایه‌ها ۰..۱۰۰ (LOG-FE09)
  transitPremium: number;   // ٪ صرف هزینهٔ ترانزیت (LOG-FE09)
  projects: LogProject[];   // برنامه‌های عمرانی حمل‌ونقل (LOG-FE10)
  chokeDeps: Record<string, number>; // وابستگی به هر گلوگاه ۰..۱ (LOG-FE11)
  criticality: string;      // بحرانی‌ترین گلوگاه برای این کشور (LOG-FE11)
}

// ═══ مقداردهی اولیه (TK001) ═══
export function initLog(c: Country, rng: () => number): LogState {
  const landlocked = LANDLOCKED.has(c.iso3), island = ISLAND_NATIONS.has(c.iso3);
  const shares = landlocked
    ? { road: 0.55, rail: 0.34, sea: 0, air: 0.11 }
    : island
      ? { road: 0.3, rail: 0.12, sea: 0.5, air: 0.08 }
      : { road: 0.52, rail: 0.24, sea: 0.18, air: 0.06 };
  const deps: Record<string, number> = {};
  return {
    netDensity: clamp(30 + clamp(c.inf * 5, 0, 45) + rng() * 12, 8, 92),
    shares,
    throughput: 40 + rng() * 15,
    utilization: 55 + rng() * 15,
    congestion: 15 + rng() * 15,
    freightIndex: clamp(98 + rng() * 8, 80, 160),
    travelTimeIdx: 100,
    chokeOpenness: 100,
    reroutes: 0,
    lastMile: clamp(35 + rng() * 25, 10, 90),
    militarySupply: 0.8,
    depotDepth: c.forces.depots,
    portCap: landlocked ? 0 : island ? 45 + rng() * 20 : 30 + rng() * 25,
    containerThru: 0,
    blocked: 0,
    tollRevenue: 0,
    transitAccess: landlocked ? 45 + rng() * 25 : 100,
    transitPremium: landlocked ? 12 + rng() * 10 : 0,
    projects: [],
    chokeDeps: deps,
    criticality: "—",
  };
}

// ═══ توابع کمکی ═══
const normShares = (sh: { road: number; rail: number; sea: number; air: number }) => {
  const t = Math.max(0.01, sh.road + sh.rail + sh.sea + sh.air);
  sh.road /= t; sh.rail /= t; sh.sea /= t; sh.air /= t;
};
const myPos = (s: GameState, c: Country): { lon: number; lat: number } => {
  const p = s.provinces[c.iso3]?.[0];
  return p ? { lon: p.lon, lat: p.lat } : (REGION_CENTER[c.region] ?? { lon: 0, lat: 0 });
};
// خروجی‌های کلیدی برای سایر سیستم‌ها (هاب این‌ها را می‌خواند)
export function getFreightIndex(st: LogState): number { return st.freightIndex; }
export function getMilitarySupply(st: LogState): number { return st.militarySupply; }

// ═══ TK002 — حلقهٔ ماهانه ═══
export function logMonthly(s: GameState, c: Country, st: LogState): void {
  const provs = s.provinces[c.iso3];
  const infra = provs && provs.length ? provs.reduce((a, p) => a + p.infra, 0) / provs.length : clamp(c.inf * 6, 8, 92);
  const landlocked = LANDLOCKED.has(c.iso3), island = ISLAND_NATIONS.has(c.iso3);
  const gdp = gdpB(c);

  // ── LOG-FE01: گراف شبکه و شیوه‌های حمل (جاده/ریل/دریا/هوا) — سهم‌ها به هدف سازواری می‌روند
  const shT = landlocked ? { road: 0.55, rail: 0.36, sea: 0, air: 0.09 }
    : island ? { road: 0.3, rail: 0.1, sea: 0.52, air: 0.08 }
      : { road: 0.5, rail: 0.26 + (provs?.some(p => p.terrain === "plain") ? 0.03 : 0), sea: 0.18, air: 0.06 };
  st.shares.road += (shT.road - st.shares.road) * 0.03;
  st.shares.rail += (shT.rail - st.shares.rail) * 0.03;
  st.shares.sea += (shT.sea - st.shares.sea) * 0.03;
  st.shares.air += (shT.air - st.shares.air) * 0.03;
  normShares(st.shares);
  st.netDensity += (clamp(infra * 0.95 + st.shares.rail * 30, 5, 100) - st.netDensity) * 0.05;

  // ── LOG-FE07: بنادر و توان تناگر — استان‌های ساحلی ظرفیت می‌دهند
  const coastN = provs ? provs.filter(p => p.terrain === "coast").length : (landlocked ? 0 : island ? 3 : 1);
  const portT = clamp(coastN * 19 + infra * 0.28 + (island ? 12 : 0), 0, 100);
  st.portCap += (portT - st.portCap) * 0.05;
  st.containerThru = clamp(st.portCap * c.pop * c.gdpPc / 60000, 0, 80);

  // ── LOG-FE02: ظرفیت، تقاضا، ازدحام — ضریب ازدحام از نسبت بهره‌برداری
  st.throughput = clamp(st.netDensity * 0.66 + st.portCap * 0.2 + 10, 5, 100);
  const demand = clamp(35 + Math.log10(Math.max(1.5, gdp)) * 10 + c.trade.length * 1.1 + (c.atWar.length ? 7 : 0), 20, 140);
  st.utilization = clamp(demand / Math.max(5, st.throughput) * 100, 0, 150);
  st.congestion += (clamp((st.utilization - 78) * 1.35, 0, 95) - st.congestion) * 0.15;

  // ── LOG-FE11: وابستگی به گلوگاه‌ها — فاصله، تردد و جغرافیای دریایی
  const pos = myPos(s, c);
  let cut = 0, rer = 0, openSum = 0, depSum = 0, maxDep = 0, crit = "—";
  for (const cp of s.chokepoints) {
    const d = distKm(pos, cp);
    const seaFactor = landlocked ? 0.3 : island ? 1.2 : 0.8;
    const target = clamp((1 - d / 5500) * (0.3 + cp.traffic * 3.0) * seaFactor, 0, 1);
    st.chokeDeps[cp.id] = (st.chokeDeps[cp.id] ?? 0) + (target - (st.chokeDeps[cp.id] ?? 0)) * 0.05;
    const dep = st.chokeDeps[cp.id] ?? 0;
    if (dep > maxDep) { maxDep = dep; crit = cp.id; }
    if (dep > 0.04) {
      const status = cp.status === "open" ? 100 : cp.status === "disrupted" ? 45 : 0;
      openSum += status * dep; depSum += dep;
      if (cp.status !== "open") { // بستن/اختلال گلوگاه → قطع ظرفیت و مسیریابی جایگزین (LOG-FE04/08)
        cut += dep * (cp.status === "closed" ? 26 : 12);
        rer += 1;
      }
    }
  }
  st.chokeOpenness = depSum > 0 ? openSum / depSum : 100;
  st.reroutes = rer;
  st.criticality = maxDep > 0.25 ? crit : "—";
  st.throughput = clamp(st.throughput - cut, 5, 100); // افت ظرفیت مسیرهای قطع‌شده

  // ── LOG-FE08: بلوکاژ — اجرا با قدرت دریایی؛ جنگ‌های فعال با سطح بلوکاژ فشار می‌آورند
  let blockT = 0;
  for (const w of s.wars) {
    if (w.a !== c.iso3 && w.b !== c.iso3) continue;
    const iAmA = w.a === c.iso3;
    const en = s.countries[iAmA ? w.b : w.a];
    const my = s.countries[c.iso3];
    const enNavy = en ? en.forces.navy : 0, myNavy = my ? my.forces.navy : 0;
    const enforce = clamp(0.4 + (enNavy - myNavy) / Math.max(enNavy + myNavy, 1) * 0.6, 0, 1); // توان اجرای بلوکاژ
    blockT += w.blockade * 35 * enforce; // بلوکاژ کامل علیه ما وقتی دشمن دریادار است
  }
  blockT = clamp(blockT + rer * 6, 0, 100);
  st.blocked += (blockT - st.blocked) * 0.18;

  // ── LOG-FE09: محصور در خشکی — حق عبور از همسایگان و صرف هزینهٔ ترانزیت
  if (landlocked) {
    const mates = Object.values(s.countries).filter(o => o.region === c.region && o.iso3 !== c.iso3 && !LANDLOCKED.has(o.iso3));
    const access = mates.length
      ? clamp(mates.reduce((a, o) => a + ((c.rel[o.iso3] ?? 0) + 100) / 2, 0) / mates.length, 0, 100)
      : 35;
    st.transitAccess += (access - st.transitAccess) * 0.08;
    st.transitPremium += ((100 - st.transitAccess) * 0.4 + 8 - st.transitPremium) * 0.1;
  } else {
    st.transitAccess += (100 - st.transitAccess) * 0.2;
    st.transitPremium *= 0.9;
  }

  // ── LOG-FE03: کرایهٔ حمل و زمان سفر — خروجی کلیدی برای تجارت/صنعت
  st.travelTimeIdx += ((100 + st.congestion * 0.5 + st.blocked * 0.25) - st.travelTimeIdx) * 0.12;
  st.freightIndex = clamp(
    100 + (st.congestion - 20) * 0.42 + st.blocked * 0.22 + st.transitPremium * 0.28
    - (st.netDensity - 55) * 0.12 + (s.market.oil - 80) * 0.09, 80, 160);
  c.macro.inflation += (st.freightIndex - 100) * 0.0005; // اثر ریز کرایه بر تورم (ادغام با MAC)

  // ── LOG-FE05: توزیع داخلی — پوشش کیلومتر آخر از جاده و شهرنشینی
  const lmT = clamp(infra * 0.5 + st.shares.road * 100 * 0.3 + c.popS.urbanShare * 0.25, 5, 100);
  st.lastMile += (lmT - st.lastMile) * 0.06;

  // ── LOG-FE06: زنجیرهٔ تدارکات نظامی — جریان به جبهه‌ها، عمق انبار، بلوکاژ
  st.depotDepth += (c.forces.depots - st.depotDepth) * 0.15;
  const theaters = Math.max(1, ...s.wars.filter(w => w.a === c.iso3 || w.b === c.iso3).map(w => w.theaters), 1);
  const blockadeOnMe = s.wars.filter(w => (w.a === c.iso3 || w.b === c.iso3) && w.blockade > 0).length > 0 ? 1 : 0;
  st.militarySupply = clamp(
    0.32 + st.depotDepth / 170 + infra / 420 - st.congestion / 300 - blockadeOnMe * 0.13 - (theaters - 1) * 0.05,
    0, 1);

  // ── LOG-FE08 (عوارض): درآمد کنترل‌کنندهٔ گلوگاه از تردد باز
  let toll = 0;
  for (const cp of s.chokepoints) {
    if (cp.controller !== c.iso3) continue;
    const f = cp.status === "open" ? 1 : cp.status === "disrupted" ? 0.4 : 0;
    toll += cp.traffic * 1.8 * f; // میلیارد $ ناخالص در ماه
  }
  st.tollRevenue = toll;
  c.treasury += toll * 0.3; // درآمد خالص ماهانهٔ خزانه از عوارض (LOG-FE08)

  // ── LOG-FE10: پیشرفت پروژه‌های حمل‌ونقل — ریل/بزرگ‌راه/بندر
  for (let i = st.projects.length - 1; i >= 0; i--) {
    const p = st.projects[i];
    p.monthsLeft -= 1;
    c.treasury = Math.max(0, c.treasury - p.cost / Math.max(1, p.totalMonths));
    if (p.monthsLeft <= 0) {
      const prov = (s.provinces[c.iso3] ?? []).find(x => x.id === p.prov);
      if (prov) prov.infra = clamp(prov.infra + 9, 0, 100); // تقویت زیرساخت استانی
      if (p.kind === "port") st.portCap = clamp(st.portCap + 9, 0, 100);
      if (p.kind === "rail") st.shares.rail = clamp(st.shares.rail + 0.03, 0, 0.6);
      if (p.kind === "highway") st.shares.road = clamp(st.shares.road + 0.03, 0, 0.75);
      normShares(st.shares);
      st.projects.splice(i, 1);
    }
  }
}

// ═══ TK003 — گاردهای مرزی ═══
export function logEdgeGuards(st: LogState): void {
  const cl = (v: number, a: number, b: number, d: number) => clamp(isFinite(v) ? v : d, a, b);
  st.netDensity = cl(st.netDensity, 2, 100, 50);
  st.shares.road = cl(st.shares.road, 0, 1, 0.5);
  st.shares.rail = cl(st.shares.rail, 0, 1, 0.25);
  st.shares.sea = cl(st.shares.sea, 0, 1, 0.18);
  st.shares.air = cl(st.shares.air, 0, 1, 0.06);
  normShares(st.shares);
  st.throughput = cl(st.throughput, 5, 100, 50);
  st.utilization = cl(st.utilization, 0, 150, 60);
  st.congestion = cl(st.congestion, 0, 100, 20);
  st.freightIndex = cl(st.freightIndex, 80, 160, 100);
  st.travelTimeIdx = cl(st.travelTimeIdx, 60, 260, 100);
  st.chokeOpenness = cl(st.chokeOpenness, 0, 100, 100);
  st.reroutes = cl(st.reroutes, 0, 20, 0);
  st.lastMile = cl(st.lastMile, 2, 100, 50);
  st.militarySupply = cl(st.militarySupply, 0, 1, 0.8);
  st.depotDepth = cl(st.depotDepth, 0, 100, 50);
  st.portCap = cl(st.portCap, 0, 100, 40);
  st.containerThru = cl(st.containerThru, 0, 120, 0);
  st.blocked = cl(st.blocked, 0, 100, 0);
  st.tollRevenue = cl(st.tollRevenue, 0, 20, 0);
  st.transitAccess = cl(st.transitAccess, 0, 100, 100);
  st.transitPremium = cl(st.transitPremium, 0, 60, 0);
  if (!Array.isArray(st.projects)) st.projects = [];
  st.projects = st.projects.filter(p => p && isFinite(p.monthsLeft)).slice(-4);
  for (const p of st.projects) { p.monthsLeft = clamp(p.monthsLeft, 0, 60); p.cost = cl(p.cost, 0, 100, 1); p.totalMonths = cl(p.totalMonths, 1, 60, 12); if (!["rail", "highway", "port"].includes(p.kind)) p.kind = "highway"; }
  for (const k of Object.keys(st.chokeDeps)) st.chokeDeps[k] = cl(st.chokeDeps[k], 0, 1, 0);
  if (Object.keys(st.chokeDeps).length > 12) { // سقف گلوگاه‌های ثبت‌شده
    const keep = Object.entries(st.chokeDeps).sort((a, b) => b[1] - a[1]).slice(0, 12);
    st.chokeDeps = Object.fromEntries(keep);
  }
}

// ═══ TK004 — تصمیم‌های AI کشوری ═══
export function logAiDecide(s: GameState, c: Country, st: LogState): void {
  if (c.iso3 === s.playerIso) return;
  const gdp = gdpB(c);
  // ── LOG-FE10: پروژهٔ عمرانی هنگام ازدحام بالا و فضای مالی
  if (st.congestion > 58 && st.projects.length < 2 && c.treasury > gdp * 0.025 && nextRand(s) < 0.22) {
    const provs = s.provinces[c.iso3] ?? [];
    const worst = provs.length ? provs.reduce((a, b) => (a.infra < b.infra ? a : b)) : null;
    const kind: "rail" | "highway" | "port" = (ISLAND_NATIONS.has(c.iso3) || st.portCap < 45) && st.portCap < 70 ? "port"
      : st.shares.rail < 0.3 ? "rail" : "highway";
    const months = 8 + Math.floor(nextRand(s) * 10);
    st.projects.push({ id: Math.floor(nextRand(s) * 1e6), kind, prov: worst?.id ?? "", monthsLeft: months, totalMonths: months, cost: clamp(gdp * 0.003, 0.02, 30) });
  }
  // ── LOG-FE09: دیپلماسی ترانزیت برای کشور محصور در خشکی
  if (LANDLOCKED.has(c.iso3) && st.transitAccess < 55) {
    const mates = Object.values(s.countries).filter(o => o.region === c.region && o.iso3 !== c.iso3 && !LANDLOCKED.has(o.iso3) && (c.rel[o.iso3] ?? 0) > -60);
    for (const m of mates.slice(0, 2)) c.rel[m.iso3] = clamp((c.rel[m.iso3] ?? 0) + 1.5, -100, 100); // درخواست حق عبور
  }
  // ── LOG-FE08: سهمیه‌بندی هنگام بلوکاژ شدید — نارضایتی عمومی
  if (st.blocked > 65) c.approval = clamp(c.approval - 0.5, 0, 100);
  // اولویت بندری برای جزیره‌های کم‌ظرفیت
  if (ISLAND_NATIONS.has(c.iso3) && st.portCap < 40 && c.treasury > gdp * 0.04 && nextRand(s) < 0.1) {
    const months = 10 + Math.floor(nextRand(s) * 8);
    st.projects.push({ id: Math.floor(nextRand(s) * 1e6), kind: "port", prov: (s.provinces[c.iso3] ?? [])[0]?.id ?? "", monthsLeft: months, totalMonths: months, cost: clamp(gdp * 0.004, 0.02, 40) });
  }
}

// ═══ TK005 — فید UI ═══
export function logFeed(c: Country, st: LogState): FeedSection[] {
  const tone = (x: number, bad: number, good: number) => (x <= bad ? "bad" : x >= good ? "good" : "warn") as "bad" | "good" | "warn";
  const cpName: Record<string, string> = { hormuz: "تنگهٔ هرمز", malacca: "تنگهٔ مالاکا", suez: "کانال سوئز", babel: "باب‌المندب", panama: "کانال پاناما", gibraltar: "جبل‌الطارق", bosporus: "تنگهٔ بسفر", taiwanstrait: "تنگهٔ تایوان" };
  return [
    {
      title: "شبکهٔ حمل‌ونقل",
      rows: [
        { k: "تراکم شبکه", v: st.netDensity.toFixed(0) + "/۱۰۰", tone: tone(st.netDensity, 35, 70) },
        { k: "سهم جاده/ریل/دریا/هوا", v: (st.shares.road * 100).toFixed(0) + "٪/" + (st.shares.rail * 100).toFixed(0) + "٪/" + (st.shares.sea * 100).toFixed(0) + "٪/" + (st.shares.air * 100).toFixed(0) + "٪", tone: "neutral" },
        { k: "ظرفیت عبوری", v: st.throughput.toFixed(0) + "/۱۰۰", tone: tone(st.throughput, 35, 65) },
        { k: "بهره‌برداری", v: st.utilization.toFixed(0) + "٪", tone: st.utilization > 105 ? "bad" : st.utilization > 85 ? "warn" : "good" },
        { k: "ازدحام", v: st.congestion.toFixed(0) + "/۱۰۰", tone: tone(st.congestion, 65, 30) },
        { k: "پروژه‌های جاری", v: st.projects.length + " فقره", tone: "neutral" },
      ],
    },
    {
      title: "کرایه و ترانزیت",
      rows: [
        { k: "شاخص کرایهٔ حمل", v: st.freightIndex.toFixed(0) + " (پایه ۱۰۰)", tone: st.freightIndex > 125 ? "bad" : st.freightIndex < 105 ? "good" : "warn" },
        { k: "زمان سفر", v: st.travelTimeIdx.toFixed(0), tone: st.travelTimeIdx > 130 ? "bad" : st.travelTimeIdx < 110 ? "good" : "warn" },
        { k: "توزیع کیلومتر آخر", v: st.lastMile.toFixed(0) + "/۱۰۰", tone: tone(st.lastMile, 40, 70) },
        { k: "صرف ترانزیت (محصور در خشکی)", v: st.transitPremium.toFixed(0) + "٪", tone: st.transitPremium > 25 ? "bad" : st.transitPremium > 10 ? "warn" : "good" },
        { k: "حق عبور", v: st.transitAccess.toFixed(0) + "/۱۰۰", tone: tone(st.transitAccess, 45, 80) },
      ],
    },
    {
      title: "گلوگاه‌های جهانی",
      rows: [
        { k: "بازبودن مسیرها", v: st.chokeOpenness.toFixed(0) + "/۱۰۰", tone: tone(st.chokeOpenness, 60, 90) },
        { k: "بحرانی‌ترین گلوگاه", v: st.criticality === "—" ? "—" : (cpName[st.criticality] ?? st.criticality), tone: st.criticality !== "—" ? "warn" : "neutral" },
        { k: "وابستگی هرمز/مالاکا/سوئز", v: ((st.chokeDeps["hormuz"] ?? 0) * 100).toFixed(0) + "٪/" + ((st.chokeDeps["malacca"] ?? 0) * 100).toFixed(0) + "٪/" + ((st.chokeDeps["suez"] ?? 0) * 100).toFixed(0) + "٪", tone: "neutral" },
        { k: "مسیریابی‌های جایگزین (ماه)", v: st.reroutes.toFixed(0), tone: st.reroutes > 0 ? "warn" : "good" },
        { k: "فشار بلوکاژ", v: st.blocked.toFixed(0) + "/۱۰۰", tone: tone(st.blocked, 40, 15) },
        { k: "عوارض گلوگاه‌های ما", v: st.tollRevenue.toFixed(2) + " میلیارد $/ماه", tone: st.tollRevenue > 0.1 ? "good" : "neutral" },
      ],
    },
    {
      title: "بندر و تدارکات نظامی",
      rows: [
        { k: "ظرفیت بندری", v: st.portCap.toFixed(0) + "/۱۰۰", tone: tone(st.portCap, 30, 65) },
        { k: "توان کنترینری", v: st.containerThru.toFixed(1) + " میلیون TEU", tone: "neutral" },
        { k: "تدارکات نظامی", v: (st.militarySupply * 100).toFixed(0) + "٪", tone: st.militarySupply < 0.5 ? "bad" : st.militarySupply < 0.75 ? "warn" : "good" },
        { k: "عمق انبارهای پیشانی", v: st.depotDepth.toFixed(0) + "/۱۰۰", tone: tone(st.depotDepth, 35, 65) },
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

export function logTests(s: GameState): TestRes[] {
  const out: TestRes[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  // صحنهٔ اصلی: کلون + ۳۶ ماه حلقهٔ ماژول برای همهٔ کشورها
  const g = cloneS(s);
  const states: Record<string, LogState> = {};
  for (const iso in g.countries) states[iso] = initLog(g.countries[iso], () => nextRand(g));
  const projSnap: Record<string, number>[] = []; // id پروژه → ماه‌های باقی‌مانده
  for (let m = 0; m < 36; m++) {
    g.monthCount += 1;
    for (const iso in g.countries) {
      const c = g.countries[iso];
      logMonthly(g, c, states[iso]); logEdgeGuards(states[iso]);
      if (iso !== g.playerIso) logAiDecide(g, c, states[iso]);
    }
    projSnap.push(Object.fromEntries(states.IRN.projects.map(p => [String(p.id), p.monthsLeft])));
  }

  // ۱) شاخص کرایهٔ حمل همهٔ کشورها در [۸۰،۱۶۰]
  try {
    let ok = true, det = "";
    for (const iso in states) if (states[iso].freightIndex < 80 || states[iso].freightIndex > 160) { ok = false; det = iso + " f=" + states[iso].freightIndex.toFixed(1); break; }
    T("LOG: freightIndex همه در [۸۰،۱۶۰]", ok, det);
  } catch (e) { T("LOG: freightIndex همه در [۸۰،۱۶۰]", false, String(e)); }

  // ۲) تدارکات نظامی همه در [۰،۱]
  try {
    let ok = true, det = "";
    for (const iso in states) { const v = states[iso].militarySupply; if (v < 0 || v > 1 || !isFinite(v)) { ok = false; det = iso + " ms=" + v; break; } }
    T("LOG: militarySupply همه در [۰،۱]", ok, det);
  } catch (e) { T("LOG: militarySupply همه در [۰،۱]", false, String(e)); }

  // ۳) سهم شیوه‌های حمل جمع ۱
  try {
    let ok = true, det = "";
    for (const iso in states) {
      const sh = states[iso].shares, sum = sh.road + sh.rail + sh.sea + sh.air;
      if (Math.abs(sum - 1) > 0.03 || sh.road < 0 || sh.rail < 0 || sh.sea < 0 || sh.air < 0) { ok = false; det = iso + " sum=" + sum.toFixed(3); break; }
    }
    T("LOG: سهم شیوه‌ها جمع ≈ ۱ و نامنفی", ok, det);
  } catch (e) { T("LOG: سهم شیوه‌ها جمع ≈ ۱ و نامنفی", false, String(e)); }

  // ۴) کران‌های ظرفیت/ازدحام/بهره‌برداری/کیلومتر آخر/بندر
  try {
    let ok = true, det = "";
    for (const iso in states) {
      const st = states[iso];
      const bad = st.throughput < 0 || st.throughput > 100 || st.congestion < 0 || st.congestion > 100 || st.utilization < 0 || st.utilization > 150 || st.lastMile < 0 || st.lastMile > 100 || st.portCap < 0 || st.portCap > 100;
      if (bad) { ok = false; det = iso + " thr=" + st.throughput.toFixed(0) + " cong=" + st.congestion.toFixed(0); break; }
    }
    T("LOG: کران‌های شبکه/بندر برقرار", ok, det);
  } catch (e) { T("LOG: کران‌های شبکه/بندر برقرار", false, String(e)); }

  // ۵) وابستگی گلوگاه‌ها در [۰،۱] + محصور در خشکی صرف ترانزیت دارد
  try {
    let ok = true, det = "";
    for (const iso in states) for (const k in states[iso].chokeDeps) { const v = states[iso].chokeDeps[k]; if (v < 0 || v > 1 || !isFinite(v)) { ok = false; det = iso + "." + k + "=" + v; } }
    const kaz = states.KAZ ?? states.AFG;
    if (ok && kaz && (kaz.transitPremium <= 0 || kaz.shares.sea > 0.05)) { ok = false; det = "کشور محصور: premium=" + kaz.transitPremium.toFixed(1) + " sea=" + kaz.shares.sea.toFixed(2); }
    T("LOG: وابستگی‌ها [۰،۱] و ترانزیت محصورها", ok, det || (kaz ? "premium=" + kaz.transitPremium.toFixed(1) + "٪" : "نمونه‌ای نبود"));
  } catch (e) { T("LOG: وابستگی‌ها [۰،۱] و ترانزیت محصورها", false, String(e)); }

  // ۶) سناریوی بستن تنگهٔ هرمز: کرایهٔ ایران بالا می‌رود و مسیر جایگزین فعال می‌شود
  try {
    const g2 = cloneS(s);
    const stX: Record<string, LogState> = {};
    for (const iso in g2.countries) stX[iso] = initLog(g2.countries[iso], () => nextRand(g2));
    for (let m = 0; m < 3; m++) { g2.monthCount += 1; for (const iso in g2.countries) { const c = g2.countries[iso]; logMonthly(g2, c, stX[iso]); logEdgeGuards(stX[iso]); } }
    const before = stX.IRN.freightIndex, rerBefore = stX.IRN.reroutes;
    const hz = g2.chokepoints.find(cp => cp.id === "hormuz");
    if (hz) hz.status = "closed";
    for (let m = 0; m < 3; m++) { g2.monthCount += 1; for (const iso in g2.countries) { const c = g2.countries[iso]; logMonthly(g2, c, stX[iso]); logEdgeGuards(stX[iso]); } }
    T("LOG: بستن هرمز → کرایه/مسیریابی واکنش نشان می‌دهد", stX.IRN.freightIndex > before + 1.5 && stX.IRN.reroutes >= rerBefore, `f=${before.toFixed(0)}→${stX.IRN.freightIndex.toFixed(0)} rer=${stX.IRN.reroutes}`);
    if (hz) hz.status = "open";
  } catch (e) { T("LOG: بستن هرمز → کرایه/مسیریابی واکنش نشان می‌دهد", false, String(e)); }

  // ۷) عوارض کنترل‌کنندهٔ سوئز (مصر) مثبت است
  try {
    const egy = states.EGY;
    T("LOG: عوارض گلوگاه برای کنترل‌کننده", egy ? egy.tollRevenue > 0.01 : true, egy ? "toll=" + egy.tollRevenue.toFixed(3) + " B$/ماه" : "EGY نبود");
  } catch (e) { T("LOG: عوارض گلوگاه برای کنترل‌کننده", false, String(e)); }

  // ۸) چرخهٔ پروژه‌ها: برای هر id پایدار، تأخیر نزولی
  try {
    let mono = true, det = "";
    for (let m = 1; m < projSnap.length; m++) {
      const a = projSnap[m - 1], b = projSnap[m];
      for (const id of Object.keys(b)) if (id in a && b[id] > a[id] + 0.001) { mono = false; det = `پروژهٔ ${id} در ماه ${m}: ${a[id]}→${b[id]}`; }
    }
    T("LOG: چرخهٔ پروژه‌ها (تأخیر نزولی)", mono, det);
  } catch (e) { T("LOG: چرخهٔ پروژه‌ها (تأخیر نزولی)", false, String(e)); }

  // ۹) پویانمایی عمیق بدون NaN/Inf
  try {
    const errs: string[] = [];
    for (const iso in states) deepScan(states[iso], "log." + iso, errs);
    T("LOG: بدون NaN/Inf در کل وضعیت", errs.length === 0, errs.slice(0, 3).join(","));
  } catch (e) { T("LOG: بدون NaN/Inf در کل وضعیت", false, String(e)); }

  // ۱۰) جزیره‌ای‌ها سهم دریایی بالا دارند؛ محصورها دریای صفر
  try {
    const jpn = states.JPN, kaz = states.KAZ ?? states.AFG;
    const okIsland = jpn ? jpn.shares.sea > 0.2 : true;
    const okLand = kaz ? kaz.shares.sea < 0.05 : true;
    T("LOG: جغرافیای شیوهٔ حمل (جزیره/محصور)", okIsland && okLand, `JPN sea=${jpn ? jpn.shares.sea.toFixed(2) : "—"} KAZ sea=${kaz ? kaz.shares.sea.toFixed(2) : "—"}`);
  } catch (e) { T("LOG: جغرافیای شیوهٔ حمل (جزیره/محصور)", false, String(e)); }

  // ۱۱) حالت مرزی: کشور بدون استان (بدون نقشهٔ استان) بدون کرش
  try {
    const g3 = cloneS(s);
    const noProvIso = Object.keys(g3.countries).find(iso => !g3.provinces[iso]) ?? "IRQ";
    const st3 = initLog(g3.countries[noProvIso], () => nextRand(g3));
    for (let m = 0; m < 6; m++) { g3.monthCount += 1; logMonthly(g3, g3.countries[noProvIso], st3); logEdgeGuards(st3); logAiDecide(g3, g3.countries[noProvIso], st3); }
    const errs: string[] = []; deepScan(st3, "log.noProv", errs);
    T("LOG: کشور بدون استان بدون کرش", errs.length === 0 && st3.freightIndex >= 80 && st3.freightIndex <= 160, `iso=${noProvIso} f=${st3.freightIndex.toFixed(0)}`);
  } catch (e) { T("LOG: کشور بدون استان بدون کرش", false, String(e)); }

  return out;
}
