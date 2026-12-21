// ─── ENV2: اقلیم، آب‌وهوا، آب و بلایای طبیعی — ۱۱ ویژگی WBS (خانوادهٔ ENV) ───
// ماژول خودبسندهٔ لایهٔ عمیق: هیچ وابستگی اجرایی به ماژول‌های هم‌گروه ندارد.
// قطعیت (ARC-005): تصادف فقط از nextRand(s) در توابع ماهانه/AI و از پارامتر rng
// در مقداردهی می‌آید؛ هرگز Math.random یا Date.now استفاده نمی‌شود.
import type { Country, GameState } from "../types";
import { clamp, gdpB } from "../economy";
import { nextRand } from "../rng";
import type { FeedSection } from "./types";

// ═══ ENV-FE01: نواحی اقلیمی و داده‌های پایه ═══
export type ClimateZone = "tropical" | "arid" | "temperate" | "continental" | "polar";
export type EventKind = "drought" | "flood" | "heatwave" | "wildfire" | "storm" | "cold_snap";
const EVENT_KINDS: EventKind[] = ["drought", "flood", "heatwave", "wildfire", "storm", "cold_snap"];

export const ZONE_FA: Record<ClimateZone, string> = {
  tropical: "حاره‌ای", arid: "خشک", temperate: "معتدل", continental: "قاره‌ای", polar: "قطبی",
};
export const EVENT_FA: Record<EventKind, string> = {
  drought: "خشکسالی", flood: "سیلاب", heatwave: "موج گرما", wildfire: "آتش‌سوزی جنگل",
  storm: "توفان", cold_snap: "سرمای شدید",
};

// نمایهٔ عرض جغرافیایی هر منطقه [حد پایین، حد بالا] — تقریب از داده‌های سناریو
const REGION_LAT: Record<string, [number, number]> = {
  ME: [24, 38], EU: [38, 62], AS: [6, 52], AF: [-28, 32], NA: [18, 58], SA: [-38, 10], OC: [-42, -8],
};

interface ZoneData {
  baseTemp: number;  // دمای میانگین سالانهٔ پایه (°C)
  amp: number;       // دامنهٔ نوسان فصلی دما (°C)
  rainAmp: number;   // نوسان فصلی بارش نسبت به نرمال
  aridity: number;   // خشکی ذاتی ۰..۱
}
const ZONE_DATA: Record<ClimateZone, ZoneData> = {
  tropical: { baseTemp: 27, amp: 2.5, rainAmp: 0.45, aridity: 0.05 },
  arid: { baseTemp: 23, amp: 12, rainAmp: 0.35, aridity: 0.85 },
  temperate: { baseTemp: 12, amp: 10, rainAmp: 0.3, aridity: 0.3 },
  continental: { baseTemp: 5, amp: 19, rainAmp: 0.25, aridity: 0.35 },
  polar: { baseTemp: -9, amp: 14, rainAmp: 0.2, aridity: 0.5 },
};

// هش قطعی از کد کشور برای پراکنش عرض جغرافیایی درون بازهٔ منطقه
function isoHash(iso: string): number {
  let h = 5381;
  for (let i = 0; i < iso.length; i++) h = (Math.imul(h, 33) + iso.charCodeAt(i)) | 0;
  return ((h >>> 0) % 1000) / 1000;
}

// تخصیص ناحیه از عرض جغرافیایی تقریبی + منطقه + تصادف اولیهٔ قطعی
function zoneOf(lat: number, region: string, r: number): ClimateZone {
  const a = Math.abs(lat);
  if (a >= 60) return "polar";
  if (a >= 45) return region === "EU" || region === "AS" || region === "NA" ? "continental" : "temperate";
  if (a >= 33) return "temperate";
  if (a >= 15) return region === "ME" || (region === "AF" && lat > 10) || (region === "AS" && r > 0.55) || (region === "SA" && r > 0.72) ? "arid" : "temperate";
  return "tropical";
}

// مقدار متناهی با جایگزین پیش‌فرض (ضد NaN/Inf در همهٔ مسیرها)
const fin = (v: number, d: number): number => (isFinite(v) ? v : d);

// ═══ ساختارهای وضعیت ═══
export interface ExtEvent {
  kind: EventKind;     // نوع رویداد
  severity: number;    // شدت ۰..۱۰۰
  monthsLeft: number;  // ماه‌های باقی‌مانده
  provs: string[];     // شناسهٔ استان‌های درگیر
}
export interface ReconItem {
  id: number; prov: string; kind: EventKind;
  costB: number; spentB: number;       // هزینهٔ کل و پرداخت‌شده (میلیارد $)
  monthsTotal: number; monthsLeft: number; // برنامه و پیشرفت بازسازی
}

export interface EnvState2 {
  zone: ClimateZone;        // ناحیهٔ اقلیمی کشور (ENV-FE01)
  lat: number;              // عرض جغرافیایی تقریبی
  south: boolean;           // نیم‌کرهٔ جنوبی
  baseTemp: number;         // دمای پایه (°C)
  seasonalTemp: number;     // نرمال فصلی ماه جاری (°C)
  monthTempAnomaly: number; // انحراف آب‌وهوایی ماه از نرمال فصلی (°C)
  monthRain: number;        // بارش ماه نسبت به نرمال (۱=نرمال)
  enso: number;             // فاز نوسان النینو −۱..+۱ (ENV-FE02)
  eventProb: number;        // احتمال ماهانهٔ رویداد حدی ۰..۱ (ENV-FE03)
  activeEvents: ExtEvent[]; // رویدادهای فعال با فهرست استان‌ها
  cropWeatherFactor: number;   // ENV-FE04: ضریب محصول ۰٫۶..۱٫۱۵ (هاب اعمال می‌کند)
  hydroFactor: number;         // ENV-FE04: ضریب برق‌آبی ۰٫۵..۱٫۱
  gridLossSpike: number;       // ENV-FE04: افزایش تلفات شبکه ۰..۸ واحد درصدی
  transportWeatherFactor: number; // ENV-FE05: ضریب حمل‌ونقل ۰٫۸..۱٫۰
  militaryWeatherFactor: number;  // ENV-FE05: ضریب عملیات نظامی ۰٫۶..۱٫۰
  waterTension: Record<string, number>; // ENV-FE06: همسایهٔ حوضهٔ مشترک → فشار ۰..۱۰۰
  aquifer: number;         // ENV-FE07: سطح آبخوان ۰..۱۰۰
  reservoir: number;       // ENV-FE07: سطح مخازن ۰..۱۰۰
  droughtExposure: number; // ENV-FE07: شاخص مواجهه با خشکسالی ۰..۱۰۰
  air: number;             // ENV-FE08: آلودگی هوا ۰..۱۰۰
  water: number;           // آلودگی آب ۰..۱۰۰
  soil: number;            // آلودگی خاک ۰..۱۰۰
  pm25: number;            // نمایهٔ ذرات معلق PM2.5
  healthBurden: number;    // بار سلامتی محیط‌زیستی ۰..۱۰۰
  forestRecovery: number;  // ENV-FE09: نرخ بازیابی جنگل ٪/ماه
  fishStockIdx: number;    // ENV-FE09: شاخص ذخایر آبزیان ۰..۱۰۰
  renewGrowth: number;     // ENV-FE09: رشد سهم تجدیدپذیر ٪/ماه
  vulnerability: number;      // ENV-FE10: آسیب‌پذیری بلایا ۰..۱۰۰
  expectedAnnualDamageB: number; // ENV-FE10: خسارت سالانهٔ مورد انتظار (میلیارد $)
  responseCapacity: number;   // ENV-FE11: ظرفیت پاسخ ۰..۱۰۰
  reconstruction: ReconItem[]; // ENV-FE11: صف بازسازی با پیشرفت
  nextReconId: number;
  lastEventText: string;   // شرح فارسی آخرین رویداد
}

// ═══ GEO-003: رستِر اقلیم در تفکیک استان ═══
// تعریف مرجع در لایهٔ داده (data2.ts) است؛ برای API پایدار اینجا باز‌صادر می‌شود.
export { provinceZone } from "../data2";

// تجمیع استان→کشور: ناحیهٔ اقلیمی کشور = ناحیهٔ غالب با وزنِ جمعیت استان‌ها
// (هر استان یک سلول رستِر است؛ وزن هر سلول = جمعیت استان)
// روش تجمیع کامل: docs/geo-province-raster.md
export function aggregateProvinceZones(provs: { climate: string; pop: number }[]): ClimateZone {
  const w: Record<string, number> = {};
  for (const p of provs) {
    const key = ["tropical", "arid", "temperate", "continental", "polar"].includes(p.climate) ? p.climate : "temperate";
    w[key] = (w[key] ?? 0) + Math.max(0, isFinite(p.pop) ? p.pop : 0);
  }
  let best: ClimateZone = "temperate", bw = -1;
  for (const k of Object.keys(w)) if (w[k] > bw) { bw = w[k]; best = k as ClimateZone; }
  return best;
}

export function initEnv2(c: Country, rng: () => number, provs?: { climate: string; pop: number }[]): EnvState2 {
  const r = rng();
  const band = REGION_LAT[c.region] ?? [10, 45];
  const lat = clamp(band[0] + (band[1] - band[0]) * (isoHash(c.iso3) * 0.65 + r * 0.35), -60, 72);
  // GEO-003: اگر رستِر استان‌ها موجود باشد، ناحیهٔ کشور = ناحیهٔ غالبِ جمعیت‌وزنی استان‌ها
  // (روش تجمیع مستندشده — docs/geo-province-raster.md)؛ در غیر این صورت تقریب منطقه‌ای قدیمی.
  const zone = provs && provs.length ? aggregateProvinceZones(provs) : zoneOf(lat, c.region, rng());
  const Z = ZONE_DATA[zone];
  const dev = clamp(c.gdpPc / 60, 0.04, 1);
  return {
    zone, lat, south: lat < 0,
    baseTemp: Z.baseTemp, seasonalTemp: Z.baseTemp, monthTempAnomaly: 0, monthRain: 1, enso: 0,
    eventProb: 0, activeEvents: [],
    cropWeatherFactor: 1, hydroFactor: 1, gridLossSpike: 0,
    transportWeatherFactor: 1, militaryWeatherFactor: 1,
    waterTension: {},
    aquifer: clamp(55 + dev * 25 - Z.aridity * 18 + rng() * 10, 5, 95),
    reservoir: clamp(50 + rng() * 30 - Z.aridity * 10, 10, 95),
    droughtExposure: clamp(20 + Z.aridity * 35 + rng() * 10, 0, 90),
    air: clamp(20 + c.sectors.ind * 80 - dev * 18 + rng() * 8, 2, 95),
    water: clamp(15 + c.sectors.ind * 45 + rng() * 10, 2, 90),
    soil: clamp(18 + c.sectors.ind * 35 + rng() * 8, 2, 90),
    pm25: clamp(18 + c.popS.urbanShare * 0.3 + c.sectors.ind * 40, 4, 90),
    healthBurden: 20,
    forestRecovery: 0.05, fishStockIdx: clamp(45 + rng() * 30, 5, 95), renewGrowth: 0.05,
    vulnerability: 50, expectedAnnualDamageB: 0, responseCapacity: 45,
    reconstruction: [], nextReconId: 1,
    lastEventText: "—",
  };
}

// بیشینهٔ شدت رویدادهای فعال از یک نوع
const sevOf = (st: EnvState2, k: EventKind): number =>
  st.activeEvents.reduce((a, e) => (e.kind === k && e.severity > a ? e.severity : a), 0);

// ═══ حلقهٔ ماهانهٔ اقلیم — ترتیب ثابت ویژگی‌ها (ARC-004) ═══
export function env2Monthly(s: GameState, c: Country, st: EnvState2): void {
  const gdp = gdpB(c);
  const m = s.monthCount % 12;
  const Z = ZONE_DATA[st.zone];
  const provs = s.provinces[c.iso3] ?? [];

  // ── ENV-FE02: چرخهٔ فصلی — نرمال دما/بارش با فاز نیم‌کره + نوسان النینو (فاز قطعی از seed)
  const hemi = st.south ? Math.PI : 0;
  const warmBias = Math.max(0, s.tempAnomaly - 1.2) * 0.8; // افزودن گرمایش جهانی به پایه
  st.seasonalTemp = st.baseTemp + Z.amp * Math.cos((m / 12) * 2 * Math.PI + hemi) + warmBias;
  st.enso = Math.sin((s.monthCount / 42) * 2 * Math.PI + ((s.seed % 997) / 997) * 2 * Math.PI);
  st.monthTempAnomaly = clamp(st.monthTempAnomaly * 0.55 + (nextRand(s) - 0.5) * 2.4 + st.enso * 0.5, -6, 6);
  const rainSeason = 1 + Z.rainAmp * Math.sin((m / 12) * 2 * Math.PI + (st.south ? 0 : Math.PI) + 2);
  const droughtSev = sevOf(st, "drought");
  st.monthRain = clamp(rainSeason * (1 + st.enso * (Z.aridity > 0.6 ? -0.28 : 0.14) + (nextRand(s) - 0.5) * 0.5) - (droughtSev / 100) * 0.5, 0.05, 2.6);

  // ── ENV-FE10: آسیب‌پذیری و خسارت مورد انتظار (پیش از رویدادها تا در شدت اثر کند)
  const avgInfra = provs.length ? provs.reduce((a, p) => a + p.infra, 0) / provs.length : 50;
  const avgGov = provs.length ? provs.reduce((a, p) => a + p.govComp, 0) / provs.length : 55;
  st.vulnerability = clamp(100 - avgInfra * 0.45 - avgGov * 0.22 - c.stability * 0.25 + c.popS.urbanShare * 0.16 + (c.popS.poverty > 40 ? 5 : 0), 2, 98);
  st.expectedAnnualDamageB = gdp * (0.0012 + (st.vulnerability / 100) * 0.022) * (1 + Math.max(0, s.tempAnomaly - 1.2) * 0.35);
  c.env.disasterExp = clamp(c.env.disasterExp + (st.vulnerability - c.env.disasterExp) * 0.08, 0, 100);

  // ── ENV-FE03: رویدادهای حدی — احتمال از ناحیه + فصل + ناهنجاری دمای جهانی
  const heat = Math.max(0, s.tempAnomaly - 1.2);
  const warmSeason = st.seasonalTemp > st.baseTemp;
  const probs: Record<EventKind, number> = {
    drought: 0.009 + heat * 0.011 + Z.aridity * 0.012 + (warmSeason ? 0.003 : 0),
    flood: 0.008 + (st.monthRain > 1.3 ? 0.02 : 0) + (st.zone === "tropical" ? 0.012 : 0),
    heatwave: 0.008 + heat * 0.013 + (warmSeason ? 0.009 : -0.004) + (st.zone === "polar" ? -0.006 : 0),
    wildfire: 0.004 + heat * 0.008 + (st.monthRain < 0.75 && c.env.forest > 15 ? 0.011 : 0),
    storm: 0.009 + (st.zone === "tropical" ? 0.016 : 0) + (c.region === "AS" ? 0.006 : 0),
    cold_snap: 0.006 - heat * 0.004 + (!warmSeason && (st.zone === "continental" || st.zone === "polar") ? 0.015 : 0),
  };
  let pSum = 0;
  for (const k of EVENT_KINDS) { probs[k] = clamp(probs[k], 0, 0.12); pSum += probs[k]; }
  st.eventProb = clamp(pSum, 0, 1);
  if (nextRand(s) < st.eventProb * 0.85 && st.activeEvents.length < 4) {
    // انتخاب نوع رویداد با قرعهٔ وزنی
    let pick = nextRand(s) * pSum;
    let kind: EventKind = "drought";
    for (const k of EVENT_KINDS) { pick -= probs[k]; if (pick <= 0) { kind = k; break; } }
    const severity = clamp(24 + nextRand(s) * 52 + heat * 14 + (st.vulnerability - 50) * 0.14, 5, 100);
    const months = kind === "drought" ? 6 + Math.floor(nextRand(s) * 8)
      : kind === "wildfire" ? 1 + Math.floor(nextRand(s) * 3)
      : 1 + Math.floor(nextRand(s) * 2);
    // استان‌های درگیر متناسب با شدت
    const hitCount = Math.min(provs.length, 1 + Math.floor(severity / 40));
    const hitIds: string[] = [];
    for (let i = 0; i < hitCount; i++) hitIds.push(provs[Math.floor(nextRand(s) * provs.length)].id);
    st.activeEvents.push({ kind, severity, monthsLeft: months, provs: hitIds });
    st.lastEventText = `${EVENT_FA[kind]} (شدت ${Math.round(severity)})`;
    // خسارت فوری: خزانه + زیرساخت استان‌ها + صف بازسازی (ENV-FE10/11)
    const dmg = gdp * 0.0018 * (severity / 100) * (0.5 + st.vulnerability / 100);
    c.treasury = Math.max(c.treasury - dmg * 0.35, -gdp * 0.08);
    for (const id of hitIds) {
      const p = provs.find(x => x.id === id);
      if (!p) continue;
      p.infra = clamp(p.infra - severity * 0.06, 0, 100);
      p.unrest = clamp(p.unrest + severity * 0.05, 0, 100);
    }
    if (dmg > gdp * 0.0008) {
      const monthsTotal = 4 + Math.round(severity / 18);
      st.reconstruction.push({ id: st.nextReconId++, prov: hitIds[0] ?? "", kind, costB: dmg * 0.65, spentB: 0, monthsTotal, monthsLeft: monthsTotal });
    }
    // خبر و زنجیرهٔ علّی (محدود برای جلوگیری از سیل اخبار)
    if (c.iso3 === s.playerIso || nextRand(s) < 0.06) {
      const pName = hitIds.length ? (provs.find(x => x.id === hitIds[0])?.name ?? "") : "";
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "env", text: `${c.name}: ${EVENT_FA[kind]} شدید${pName ? " در " + pName : ""} — خسارت اولیه ${Math.round(dmg)} میلیارد دلار.`, iso: c.iso3 });
      if (s.news.length > 150) s.news.pop();
      if (kind === "drought" || kind === "flood") {
        s.chains.push({ id: "env2" + s.monthCount + "-" + st.nextReconId, steps: kind === "drought" ? ["خشکسالی", "کاهش محصول", "گرانی غذا"] : ["سیلاب", "خرابی زیرساخت", "ناآرامی"], current: 0, iso: c.iso3 });
        if (s.chains.length > 40) s.chains.splice(0, s.chains.length - 40);
      }
    }
  }

  // اثر ماهانهٔ رویدادهای فعال + سرآمدن و حذف
  for (let i = st.activeEvents.length - 1; i >= 0; i--) {
    const e = st.activeEvents[i];
    e.monthsLeft -= 1;
    if (e.kind === "wildfire") { c.env.forest = clamp(c.env.forest - e.severity * 0.0035, 2, 95); st.air += e.severity * 0.02; }
    if (e.kind === "flood") for (const id of e.provs) { const p = provs.find(x => x.id === id); if (p) p.infra = clamp(p.infra - 0.4, 0, 100); }
    if (e.monthsLeft <= 0) st.activeEvents.splice(i, 1);
  }
  const heatwaveSev = sevOf(st, "heatwave");
  const stormSev = sevOf(st, "storm");
  const floodSev = sevOf(st, "flood");
  const coldSev = sevOf(st, "cold_snap");

  // ── ENV-FE04: آب‌وهوا → کشاورزی و انرژی (ضریب‌ها در st؛ هاب اعمال می‌کند)
  const growthSeason = st.seasonalTemp > 5 && st.monthRain > 0.55 ? 0.08 : -0.05;
  const cropT = clamp(1.03 + growthSeason - droughtSev * 0.0045 - heatwaveSev * 0.002 - (st.monthRain < 0.45 ? 0.06 : 0), 0.6, 1.15);
  st.cropWeatherFactor = clamp(st.cropWeatherFactor + (cropT - st.cropWeatherFactor) * 0.22, 0.6, 1.15);
  const hydroT = clamp(0.98 + (st.monthRain - 1) * 0.2 - droughtSev * 0.004, 0.5, 1.1);
  st.hydroFactor = clamp(st.hydroFactor + (hydroT - st.hydroFactor) * 0.2, 0.5, 1.1);
  st.gridLossSpike = clamp(st.gridLossSpike + (clamp(stormSev / 16, 0, 8) - st.gridLossSpike) * 0.35, 0, 8);

  // ── ENV-FE05: آب‌وهوا → حمل‌ونقل و عملیات نظامی (فصل گل‌آلود، توفان دریایی)
  const mud = st.monthRain > 1.35 && st.seasonalTemp > 2 && (st.zone === "temperate" || st.zone === "continental") ? 0.07 : 0;
  const transT = clamp(1 - mud - floodSev * 0.001 - stormSev * 0.0009 - coldSev * 0.0008 - (st.monthRain > 1.9 ? 0.04 : 0), 0.8, 1);
  st.transportWeatherFactor = clamp(st.transportWeatherFactor + (transT - st.transportWeatherFactor) * 0.3, 0.8, 1);
  const milT = clamp(1 - mud * 1.5 - stormSev * 0.0016 - coldSev * 0.0014 - floodSev * 0.0008 - droughtSev * 0.0004, 0.6, 1);
  st.militaryWeatherFactor = clamp(st.militaryWeatherFactor + (milT - st.militaryWeatherFactor) * 0.28, 0.6, 1);

  // ── ENV-FE06: حوضه‌های آبریز — تنش از نسبت برداشت به تجدیدپذیر
  const W = c.sim?.water;
  const effWithdrawal = Math.max(W?.withdrawal ?? 0, c.pop * 0.3 * (1 - (W?.desalination ?? 0) / 240));
  const renew = Math.max(1, W?.renewable ?? Math.max(5, c.pop * 0.5));
  const wRatio = effWithdrawal / renew;
  const natStress = clamp(wRatio * 55 + droughtSev * 0.22 + Z.aridity * 22, 0, 100);
  if (W) {
    W.stress = clamp(W.stress + (natStress - W.stress) * 0.08, 0, 100);
    for (const b of W.basins) b.stress = clamp(b.stress + (clamp(natStress + (nextRand(s) - 0.5) * 9, 0, 100) - b.stress) * 0.1, 0, 100);
    // حوضهٔ مشترک → سیگنال فشار با بدترین همسایه‌های منطقه‌ای (خوانده‌شده توسط دیپلماسی)
    const sharedStress = W.basins.filter(b => b.shared).reduce((a, b) => Math.max(a, b.stress), 0);
    const neigh = Object.entries(c.rel)
      .filter(([iso, v]) => v < 25 && iso !== c.iso3 && s.countries[iso] && s.countries[iso].region === c.region)
      .sort((a, b) => a[1] - b[1]).slice(0, 2);
    const keep = new Set(neigh.map(n => n[0]));
    for (const iso in st.waterTension) if (!keep.has(iso)) st.waterTension[iso] *= 0.9;
    for (const [iso, rel] of neigh) {
      const target = clamp(sharedStress * 0.5 + (20 - rel) * 0.5 + (W.stress > 70 ? 8 : 0), 0, 100);
      st.waterTension[iso] = clamp((st.waterTension[iso] ?? 0) + (target - (st.waterTension[iso] ?? 0)) * 0.15, 0, 100);
    }
  } else {
    for (const iso in st.waterTension) st.waterTension[iso] *= 0.9;
  }
  // آینهٔ تنش آبی کلی برای نقشهٔ اقلیم
  c.env.water = clamp(c.env.water + (natStress - c.env.water) * 0.1, 0, 100);

  // ── ENV-FE07: آب زیرزمینی، مخازن و مواجهه با خشکسالی
  const overdraw = Math.max(0, wRatio - 0.8);
  st.aquifer = clamp(st.aquifer + (overdraw > 0 ? -overdraw * 7 - droughtSev * 0.12 : 1.1 - droughtSev * 0.05) + (st.monthRain > 1.25 ? 0.5 : 0), 0, 100);
  st.reservoir = clamp(st.reservoir + (st.monthRain - 0.92) * 3.4 - wRatio * 1.05 - droughtSev * 0.1, 0, 100);
  st.droughtExposure = clamp((st.zone === "arid" ? 42 : st.zone === "continental" ? 26 : 32) + (100 - st.aquifer) * 0.22 + (100 - st.reservoir) * 0.12 + droughtSev * 0.18 - (W?.desalination ?? 0) * 0.3, 0, 100);

  // ── ENV-FE08: آلودگی هوا/آب/خاک و بار سلامتی
  const pol = c.pol.policies;
  const reg = (pol["carbon_tax"] ? 16 : 0) + (pol["green_new"] ? 12 : 0) + (c.govt === "democracy" ? 4 : 0);
  const industry = c.sectors.ind;
  const airT = clamp(16 + industry * 115 - (c.tec.lv.nrg - 3) * 4 - reg + Z.aridity * 8 + sevOf(st, "wildfire") * 0.06, 2, 100);
  st.air = clamp(st.air + (airT - st.air) * 0.05, 0, 100);
  st.pm25 = clamp(st.air * 0.55 + Math.max(0, c.popS.urbanShare - 50) * 0.24 + 5, 2, 95);
  const watT = clamp(12 + industry * 50 + (100 - st.aquifer) * 0.16 - reg * 0.55, 2, 100);
  st.water = clamp(st.water + (watT - st.water) * 0.05, 0, 100);
  const soilT = clamp(15 + industry * 40 + (c.env.forest < 20 ? 12 : 0) - reg * 0.4 + droughtSev * 0.05, 2, 100);
  st.soil = clamp(st.soil + (soilT - st.soil) * 0.04, 0, 100);
  const healthCap = c.sim?.services.healthCap ?? 50;
  st.healthBurden = clamp(st.pm25 * 0.55 + st.water * 0.28 + Math.max(0, 55 - healthCap) * 0.35, 0, 100);
  c.env.pollution = clamp(c.env.pollution + (st.air - c.env.pollution) * 0.1, 0, 100); // آینهٔ UI

  // ── ENV-FE09: بازیابی منابع تجدیدپذیر — جنگل، آبزیان، برق سبز با محدودیت شبکه
  st.forestRecovery = clamp(0.045 + (st.monthRain > 0.9 && st.seasonalTemp > 7 ? 0.055 : 0) - sevOf(st, "wildfire") * 0.02 - Z.aridity * 0.03, -0.1, 0.25);
  c.env.forest = clamp(c.env.forest + st.forestRecovery - industry * 0.02, 2, 95);
  const F = c.sim?.fisheries;
  if (F) {
    const overF = F.catchMt / Math.max(0.05, F.msy);
    st.fishStockIdx = clamp(st.fishStockIdx + (overF > 1 ? -2.1 : 1.5) + (st.water < 40 ? 0.4 : 0) - (c.env.pollution > 65 ? 1.1 : 0), 0, 100);
    F.stockHealth = clamp(F.stockHealth + (st.fishStockIdx - F.stockHealth) * 0.08, 1, 100);
  }
  const E = c.sim?.energy;
  const gridRoom = E ? clamp((E.capacityMargin - 8) / 26, 0, 1) : 0.5; // حاشیهٔ ظرفیت شبکه
  st.renewGrowth = clamp((0.07 + (c.tec.lv.nrg - 3) * 0.02 + (pol["green_new"] ? 0.3 : 0)) * (0.35 + gridRoom * 0.65), 0, 0.5);
  c.env.renewable = clamp(c.env.renewable + st.renewGrowth, 0, 92);
  c.env.co2 = clamp(c.env.co2 + (industry * 8 + 1.5 - c.env.renewable * 0.06 - c.env.co2) * 0.008, 0.2, 30);

  // ── ENV-FE11: ظرفیت پاسخ و صف بازسازی (پیشرفت ماهانه با بودجه)
  const budgetRatio = clamp(c.treasury / Math.max(1, gdp * 0.05), 0, 1.5);
  st.responseCapacity = clamp(avgGov * 0.4 + c.urb.maintenance * 0.3 + budgetRatio * 18 + (c.govt === "democracy" ? 4 : 0), 0, 100);
  for (let i = st.reconstruction.length - 1; i >= 0; i--) {
    const rc = st.reconstruction[i];
    const slice = (rc.costB / Math.max(1, rc.monthsTotal)) * (0.55 + st.responseCapacity / 140);
    rc.spentB += slice;
    c.treasury -= slice;
    const prov = provs.find(x => x.id === rc.prov);
    rc.monthsLeft -= 0.6 + st.responseCapacity / 130 + (prov ? prov.govComp / 320 : 0);
    if (rc.monthsLeft <= 0) {
      if (prov) prov.infra = clamp(prov.infra + 2, 0, 100); // بهبود زیرساخت پس از بازسازی
      st.reconstruction.splice(i, 1);
    }
  }
  c.treasury = Math.max(c.treasury, -gdp * 0.08);
}

// ═══ مسیرهای خطا و حالت‌های مرزی — گارد پایان ماه (TK003) ═══
export function env2EdgeGuards(st: EnvState2): void {
  st.baseTemp = clamp(fin(st.baseTemp, 15), -30, 40);
  st.seasonalTemp = clamp(fin(st.seasonalTemp, st.baseTemp), -60, 55);
  st.monthTempAnomaly = clamp(fin(st.monthTempAnomaly, 0), -8, 8);
  st.monthRain = clamp(fin(st.monthRain, 1), 0.05, 3);
  st.enso = clamp(fin(st.enso, 0), -1, 1);
  st.eventProb = clamp(fin(st.eventProb, 0), 0, 1);
  st.cropWeatherFactor = clamp(fin(st.cropWeatherFactor, 1), 0.6, 1.15);
  st.hydroFactor = clamp(fin(st.hydroFactor, 1), 0.5, 1.1);
  st.gridLossSpike = clamp(fin(st.gridLossSpike, 0), 0, 8);
  st.transportWeatherFactor = clamp(fin(st.transportWeatherFactor, 1), 0.8, 1);
  st.militaryWeatherFactor = clamp(fin(st.militaryWeatherFactor, 1), 0.6, 1);
  for (const k of ["aquifer", "reservoir", "droughtExposure", "air", "water", "soil", "healthBurden", "fishStockIdx", "vulnerability", "responseCapacity"] as const) {
    st[k] = clamp(fin(st[k], 30), 0, 100);
  }
  st.pm25 = clamp(fin(st.pm25, 20), 2, 95);
  st.forestRecovery = clamp(fin(st.forestRecovery, 0.03), -0.1, 0.25);
  st.renewGrowth = clamp(fin(st.renewGrowth, 0.03), 0, 0.5);
  st.expectedAnnualDamageB = Math.max(0, fin(st.expectedAnnualDamageB, 0));
  st.lat = clamp(fin(st.lat, 30), -70, 75);
  if (!ZONE_FA[st.zone]) st.zone = "temperate";
  // رویدادها: شدت/مدت معتبر؛ حذف منقضی‌ها و ناهمسان‌ها
  st.activeEvents = st.activeEvents.filter(e => e && isFinite(e.severity) && isFinite(e.monthsLeft) && e.monthsLeft > 0 && EVENT_KINDS.includes(e.kind));
  for (const e of st.activeEvents) {
    e.severity = clamp(e.severity, 1, 100);
    e.monthsLeft = Math.min(24, Math.max(1, Math.round(e.monthsLeft)));
    if (!Array.isArray(e.provs)) e.provs = [];
  }
  // صف بازسازی: ارقام متناهی و نامنفی
  st.reconstruction = st.reconstruction
    .filter(rc => rc && isFinite(rc.costB) && isFinite(rc.monthsLeft))
    .map(rc => ({ ...rc, costB: Math.max(0, rc.costB), spentB: clamp(fin(rc.spentB, 0), 0, rc.costB * 1.4 + 1), monthsTotal: Math.max(1, Math.round(fin(rc.monthsTotal, 4))), monthsLeft: clamp(rc.monthsLeft, 0, 60) }));
  if (!isFinite(st.nextReconId) || st.nextReconId < 1) st.nextReconId = 1;
  // تنش آبی همسایه‌ها
  for (const iso in st.waterTension) {
    const v = st.waterTension[iso];
    if (!isFinite(v) || v <= 0.5) delete st.waterTension[iso];
    else st.waterTension[iso] = clamp(v, 0, 100);
  }
  if (typeof st.lastEventText !== "string" || !st.lastEventText.length) st.lastEventText = "—";
}

// ═══ ENV: تصمیم‌های AI کشوری — سازگاری اقلیمی (TK004) ═══
export function env2AiDecide(s: GameState, c: Country, st: EnvState2): void {
  const gdp = gdpB(c);
  // سازگاری با خشکسالی: سرمایه‌گذاری زیرساخت آب
  if (st.droughtExposure > 60 && c.treasury > gdp * 0.02 && nextRand(s) < 0.2) c.inf = clamp(c.inf + 0.25, 0, 14);
  // شیرین‌سازی آب دریا در ناحیهٔ خشک (ENV-FE07)
  if (st.zone === "arid" && c.sim && c.sim.water.desalination < 30 && c.treasury > gdp * 0.03 && nextRand(s) < 0.15) {
    c.sim.water.desalination = clamp(c.sim.water.desalination + 0.5, 0, 60);
  }
  // بار سلامتی بالا → بودجهٔ رفاه/سلامت بیشتر
  if (st.healthBurden > 55 && c.wel < 12 && nextRand(s) < 0.2) c.wel = clamp(c.wel + 0.3, 1, 16);
  // گرمایش جهانی → پژوهش انرژی و گذار سبز
  if (s.tempAnomaly > 1.6 && c.tec.funding < 6 && c.treasury > gdp * 0.04 && nextRand(s) < 0.12) c.tec.funding = clamp(c.tec.funding + 0.08, 0.3, 9);
  // عقب‌ماندگی بازسازی → اولویت نگهداشت
  if (st.reconstruction.length > 2 && c.urb.maintenance < 70) c.urb.maintenance = clamp(c.urb.maintenance + 1.5, 0, 100);
  // تنش حوضهٔ مشترک بالا → صرفه‌جویی داخلی آب (کاهش مصرف صنعتی از طریق فناوری)
  const worstTension = Object.values(st.waterTension).reduce((a, b) => Math.max(a, b), 0);
  if (worstTension > 65 && c.sim && nextRand(s) < 0.1) c.sim.water.withdrawal = Math.max(1, c.sim.water.withdrawal * 0.99);
}

// ═══ ENV: فید UI (TK005) ═══
export function env2Feed(c: Country, st: EnvState2): FeedSection[] {
  const f1 = (x: number) => x.toFixed(1);
  const eventsTxt = st.activeEvents.length
    ? st.activeEvents.map(e => `${EVENT_FA[e.kind]} (${Math.round(e.severity)}، ${e.monthsLeft}م)`).join("، ")
    : "بدون رویداد فعال";
  const tensions = Object.entries(st.waterTension);
  const worstTension = tensions.length ? tensions.reduce((a, b) => (b[1] > a[1] ? b : a)) : null;
  return [
    {
      title: "اقلیم و آب‌وهوا (" + c.name + ")",
      rows: [
        { k: "ناحیهٔ اقلیمی", v: ZONE_FA[st.zone], tone: "neutral" },
        { k: "عرض جغرافیایی تقریبی", v: st.lat.toFixed(0) + "° " + (st.south ? "جنوبی" : "شمالی"), tone: "neutral" },
        { k: "دمای فصلی این ماه", v: f1(st.seasonalTemp) + " °C", tone: st.seasonalTemp > 34 || st.seasonalTemp < -12 ? "bad" : "neutral" },
        { k: "انحراف ماهانه", v: (st.monthTempAnomaly >= 0 ? "+" : "") + f1(st.monthTempAnomaly) + " °C", tone: Math.abs(st.monthTempAnomaly) > 3 ? "warn" : "neutral" },
        { k: "بارش نسبت به نرمال", v: Math.round(st.monthRain * 100) + "٪", tone: st.monthRain < 0.6 ? "bad" : st.monthRain > 1.8 ? "warn" : "good" },
        { k: "نوسان النینو", v: (st.enso >= 0 ? "+" : "") + f1(st.enso), tone: "neutral" },
        { k: "رویدادهای فعال", v: eventsTxt, tone: st.activeEvents.length ? "bad" : "good" },
      ],
    },
    {
      title: "آب و حوضه‌ها",
      rows: [
        { k: "سطح آبخوان", v: f1(st.aquifer) + "/۱۰۰", tone: st.aquifer < 30 ? "bad" : st.aquifer > 60 ? "good" : "warn" },
        { k: "سطح مخازن", v: f1(st.reservoir) + "/۱۰۰", tone: st.reservoir < 30 ? "bad" : st.reservoir > 60 ? "good" : "warn" },
        { k: "مواجهه با خشکسالی", v: f1(st.droughtExposure) + "/۱۰۰", tone: st.droughtExposure > 60 ? "bad" : st.droughtExposure > 40 ? "warn" : "good" },
        { k: "تنش آبی ملی", v: f1(c.env.water) + "/۱۰۰", tone: c.env.water > 70 ? "bad" : c.env.water > 50 ? "warn" : "good" },
        { k: "تنش حوضهٔ مشترک", v: worstTension ? `${worstTension[0]}: ${f1(worstTension[1])}` : "—", tone: worstTension && worstTension[1] > 55 ? "bad" : "neutral" },
      ],
    },
    {
      title: "آلودگی و سلامت",
      rows: [
        { k: "آلودگی هوا", v: f1(st.air) + "/۱۰۰", tone: st.air > 60 ? "bad" : st.air > 40 ? "warn" : "good" },
        { k: "PM2.5 (نمایه)", v: f1(st.pm25), tone: st.pm25 > 55 ? "bad" : st.pm25 > 35 ? "warn" : "good" },
        { k: "آلودگی آب", v: f1(st.water) + "/۱۰۰", tone: st.water > 55 ? "bad" : "good" },
        { k: "آلودگی خاک", v: f1(st.soil) + "/۱۰۰", tone: st.soil > 55 ? "bad" : "good" },
        { k: "بار سلامتی محیط‌زیستی", v: f1(st.healthBurden) + "/۱۰۰", tone: st.healthBurden > 50 ? "bad" : st.healthBurden > 30 ? "warn" : "good" },
      ],
    },
    {
      title: "بلایا و بازسازی",
      rows: [
        { k: "آسیب‌پذیری بلایا", v: f1(st.vulnerability) + "/۱۰۰", tone: st.vulnerability > 65 ? "bad" : st.vulnerability > 45 ? "warn" : "good" },
        { k: "خسارت سالانهٔ مورد انتظار", v: Math.round(st.expectedAnnualDamageB) + " میلیارد $", tone: st.expectedAnnualDamageB > gdpOf(c) * 0.02 ? "bad" : "warn" },
        { k: "ظرفیت پاسخ", v: f1(st.responseCapacity) + "/۱۰۰", tone: st.responseCapacity > 60 ? "good" : st.responseCapacity > 40 ? "warn" : "bad" },
        { k: "پروژه‌های بازسازی", v: st.reconstruction.length ? `${st.reconstruction.length} مورد (${st.reconstruction.reduce((a, r) => a + r.monthsLeft, 0).toFixed(0)} ماه باقی)` : "—", tone: st.reconstruction.length > 3 ? "warn" : "neutral" },
        { k: "آخرین رویداد", v: st.lastEventText, tone: st.lastEventText === "—" ? "neutral" : "warn" },
      ],
    },
  ];
}
// تولید ناخالص داخلی برای نُت‌های فید
const gdpOf = (c: Country): number => Math.max(0.05, c.pop * c.gdpPc);

// ═══ تست‌های خودکار ENV (TK006) — قطعی و کران‌محور ═══
export function env2Tests(s: GameState): { name: string; ok: boolean; detail?: string }[] {
  const out: { name: string; ok: boolean; detail?: string }[] = [];
  const T = (name: string, ok: boolean, detail?: string) => out.push({ name, ok, detail });
  // انتخاب سه کشور از مناطق مختلف در زمان اجرا (ME/EU/SA بر اساس بیشینهٔ جمعیت)
  const pickBiggest = (region: string): Country => {
    const list = Object.values(s.countries).filter(c => c.region === region);
    return (list.length ? list : Object.values(s.countries)).reduce((a, b) => (b.pop > a.pop ? b : a));
  };
  const trio = [pickBiggest("ME"), pickBiggest("EU"), pickBiggest("SA")];
  const finDeep = (x: unknown, path: string, errs: string[], depth = 0): void => {
    if (depth > 6) return;
    if (typeof x === "number") { if (!isFinite(x)) errs.push(path); return; }
    if (x === null || x === undefined) return;
    if (Array.isArray(x)) { for (let i = 0; i < Math.min(x.length, 40); i++) finDeep(x[i], path + "[" + i + "]", errs, depth + 1); return; }
    if (typeof x === "object") for (const k of Object.keys(x as object)) finDeep((x as Record<string, unknown>)[k], path + "." + k, errs, depth + 1);
  };

  // اجرای ۳۶ ماهه روی سه کشور — پایش کران‌ها (شبیه‌سازی گذر ماه با monthCount)
  const sts = new Map<string, EnvState2>();
  for (const c of trio) sts.set(c.iso3, initEnv2(c, () => 0.5));
  let probMin = 1, probMax = 0, cropMin = 2, cropMax = 0, transMin = 2, milMin = 2, transMax = 0, milMax = 0;
  const anomalies: number[] = [];
  const seasonal0 = new Map<string, number>();
  const seasonal12 = new Map<string, number>();
  const mc0 = s.monthCount;
  for (let m = 0; m < 36; m++) {
    s.monthCount = mc0 + m + 1; // پیشرفت زمان مانند advanceDay موتور
    for (const c of trio) {
      const st = sts.get(c.iso3)!;
      env2Monthly(s, c, st);
      env2EdgeGuards(st);
      env2AiDecide(s, c, st);
      probMin = Math.min(probMin, st.eventProb); probMax = Math.max(probMax, st.eventProb);
      cropMin = Math.min(cropMin, st.cropWeatherFactor); cropMax = Math.max(cropMax, st.cropWeatherFactor);
      transMin = Math.min(transMin, st.transportWeatherFactor); transMax = Math.max(transMax, st.transportWeatherFactor);
      milMin = Math.min(milMin, st.militaryWeatherFactor); milMax = Math.max(milMax, st.militaryWeatherFactor);
      if (m >= 24) anomalies.push(st.monthTempAnomaly);
      if (m === 0) seasonal0.set(c.iso3, st.seasonalTemp);
      if (m === 12) seasonal12.set(c.iso3, st.seasonalTemp); // همان ماه سال بعد
    }
  }
  s.monthCount = mc0; // بازگرداندن زمان پایه
  // ۱) فصل‌ها به پایه بازمی‌گردند (مقایسهٔ ماه m با ماه m+۱۲)
  let seasOk = true, seasDetail = "";
  for (const c of trio) {
    const st = sts.get(c.iso3)!;
    const back = Math.abs((seasonal12.get(c.iso3) ?? st.seasonalTemp) - (seasonal0.get(c.iso3) ?? st.seasonalTemp));
    if (back > 0.35) { seasOk = false; seasDetail = c.iso3 + " δ=" + back.toFixed(2); }
  }
  const anomMean = anomalies.reduce((a, b) => a + b, 0) / Math.max(1, anomalies.length);
  T("ENV: چرخهٔ فصلی به پایه بازمی‌گردد", seasOk && Math.abs(anomMean) < 3, `فاصلهٔ سالانه ${seasDetail || "≈۰"}، میانگین انحراف ${anomMean.toFixed(2)}`);
  // ۲) احتمال رویداد
  T("ENV: احتمال رویداد در [۰،۱]", probMin >= 0 && probMax <= 1, `min=${probMin.toFixed(3)} max=${probMax.toFixed(3)}`);
  // ۳) ضرایب در کران‌های مستند
  T("ENV: cropWeatherFactor در [۰٫۶، ۱٫۱۵]", cropMin >= 0.6 && cropMax <= 1.15, `${cropMin.toFixed(2)}..${cropMax.toFixed(2)}`);
  T("ENV: transport در [۰٫۸، ۱] و military در [۰٫۶، ۱]", transMin >= 0.8 && transMax <= 1 && milMin >= 0.6 && milMax <= 1, `tr=${transMin.toFixed(2)}..${transMax.toFixed(2)} mil=${milMin.toFixed(2)}..${milMax.toFixed(2)}`);
  // ۴) حوضه‌ها و آبخوان
  let basinOk = true, basinDetail = "";
  for (const c of trio) {
    for (const b of c.sim?.water.basins ?? []) if (!(b.stress >= 0 && b.stress <= 100)) { basinOk = false; basinDetail = b.name; }
  }
  T("ENV: تنش حوضه‌ها در [۰،۱۰۰]", basinOk, basinDetail || "بررسی شد");
  let aqOk = true, aqDetail = "";
  for (const c of trio) { const st = sts.get(c.iso3)!; if (!(st.aquifer >= 0 && st.aquifer <= 100 && st.reservoir >= 0 && st.reservoir <= 100)) { aqOk = false; aqDetail = c.iso3; } }
  T("ENV: آبخوان ≥ ۰ و مخزن در [۰،۱۰۰]", aqOk, aqDetail || "بررسی شد");
  // ۵) آینه‌های c.env در کران
  let mirOk = true, mirDetail = "";
  for (const c of trio) {
    const e = c.env;
    if (!(e.renewable >= 0 && e.renewable <= 100 && e.pollution >= 0 && e.pollution <= 100 && e.water >= 0 && e.water <= 100 && e.forest >= 0 && e.forest <= 100 && e.disasterExp >= 0 && e.disasterExp <= 100 && e.co2 >= 0.2 && e.co2 <= 30)) { mirOk = false; mirDetail = c.iso3; }
  }
  T("ENV: آینه‌های c.env کران‌دار", mirOk, mirDetail || "renewable/pollution/water/forest/disasterExp/co2");
  // ۶) بدون NaN/Inf
  let nanOk = true, nanDetail = "";
  for (const c of trio) { const errs: string[] = []; finDeep(sts.get(c.iso3)!, c.iso3, errs); if (errs.length) { nanOk = false; nanDetail = errs.slice(0, 3).join(","); } }
  T("ENV: بدون NaN/Inf روی هر سه کشور", nanOk, nanDetail || "عمیق بررسی شد");
  // ۷) رویداد فعال منقضی و حذف می‌شود
  const cF = trio[0];
  const stF = initEnv2(cF, () => 0.5);
  stF.activeEvents.push({ kind: "flood", severity: 50, monthsLeft: 3, provs: ["ZZZ-FORECED"] });
  for (let m = 0; m < 5; m++) { env2Monthly(s, cF, stF); env2EdgeGuards(stF); }
  T("ENV: رویداد فعال منقضی و حذف می‌شود", !stF.activeEvents.some(e => e.provs.includes("ZZZ-FORECED")), `n=${stF.activeEvents.length}`);
  // ۸) بازسازی پیش می‌رود و استان بهبود می‌یابد
  const provsF = s.provinces[cF.iso3] ?? [];
  if (provsF.length) {
    const p0 = provsF[0];
    const stR = initEnv2(cF, () => 0.5);
    stR.reconstruction.push({ id: 777, prov: p0.id, kind: "flood", costB: Math.max(0.5, gdpB(cF) * 0.01), spentB: 0, monthsTotal: 3, monthsLeft: 3 });
    for (let m = 0; m < 8; m++) { env2Monthly(s, cF, stR); env2EdgeGuards(stR); }
    const done = !stR.reconstruction.some(rc => rc.id === 777);
    T("ENV: بازسازی کامل و بهبود استان", done && isFinite(p0.infra) && p0.infra >= 0, `infra=${p0.infra.toFixed(1)} باقی=${stR.reconstruction.length}`);
  }
  // ۹) برداشت بیش از تجدیدپذیر → افت آبخوان (FE07)
  const stG = initEnv2(cF, () => 0.5);
  const aq0 = stG.aquifer;
  const savedW = cF.sim ? { r: cF.sim.water.renewable, w: cF.sim.water.withdrawal } : null;
  if (cF.sim) { cF.sim.water.withdrawal = cF.sim.water.renewable * 1.6; }
  for (let m = 0; m < 6; m++) { env2Monthly(s, cF, stG); env2EdgeGuards(stG); }
  T("ENV: برداشت بیش از حد → افت آبخوان", stG.aquifer < aq0 - 1, `${aq0.toFixed(1)}→${stG.aquifer.toFixed(1)}`);
  if (cF.sim && savedW) { cF.sim.water.renewable = savedW.r; cF.sim.water.withdrawal = savedW.w; }
  // ۱۰) سناریوی شدید: خشکسالی ۱۰۰ برای ۱۲ ماه → کف عوامل + بازیابی
  const stX = initEnv2(cF, () => 0.5);
  stX.activeEvents = [{ kind: "drought", severity: 100, monthsLeft: 12, provs: ["ZZZ-X"] }];
  let low = 1;
  for (let m = 0; m < 12; m++) { env2Monthly(s, cF, stX); env2EdgeGuards(stX); low = Math.min(low, stX.cropWeatherFactor); }
  const finiteLow = isFinite(low) && isFinite(stX.transportWeatherFactor) && isFinite(stX.militaryWeatherFactor) && isFinite(stX.aquifer);
  const hitLow = low <= 0.78 && stX.transportWeatherFactor >= 0.8 && stX.militaryWeatherFactor >= 0.6 && stX.aquifer >= 0;
  for (let m = 0; m < 12; m++) {
    env2Monthly(s, cF, stX);
    env2EdgeGuards(stX);
    stX.activeEvents = stX.activeEvents.filter(e => e.kind !== "drought"); // حذف خشکسالی‌های تازه برای سنجش بازیابی
  }
  T("ENV: خشکسالی شدید → کف عوامل و بازیابی", finiteLow && hitLow && stX.cropWeatherFactor >= 0.85 && isFinite(stX.cropWeatherFactor), `low=${low.toFixed(2)} now=${stX.cropWeatherFactor.toFixed(2)}`);
  // ۱۱) تنش حوضهٔ مشترک و فشار همسایه در کران
  let tensOk = true, tensDetail = "";
  for (const c of trio) {
    for (const [iso, v] of Object.entries(sts.get(c.iso3)!.waterTension)) {
      if (!(v >= 0 && v <= 100) || !s.countries[iso]) { tensOk = false; tensDetail = iso + "=" + v.toFixed(1); }
    }
  }
  T("ENV: تنش حوضهٔ مشترک در [۰،۱۰۰] و همسایهٔ معتبر", tensOk, tensDetail || "بررسی شد");
  // ۱۲) ظرفیت پاسخ و خسارت مورد انتظار کران‌دار
  const stV = sts.get(trio[1].iso3)!;
  T("ENV: پاسخ/آسیب‌پذیری/خسارت کران‌دار", stV.responseCapacity >= 0 && stV.responseCapacity <= 100 && stV.vulnerability >= 0 && stV.vulnerability <= 100 && stV.expectedAnnualDamageB >= 0 && isFinite(stV.expectedAnnualDamageB), `resp=${stV.responseCapacity.toFixed(0)} vul=${stV.vulnerability.toFixed(0)} dmg=${stV.expectedAnnualDamageB.toFixed(1)}B`);
  return out;
}
