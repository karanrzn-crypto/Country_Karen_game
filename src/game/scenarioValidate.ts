// ─── موتور قواعد اعتبارسنجی سناریو (WBS: SCN-004/009 + GEO-010) ─────────
import type { GameState, Country, Province } from "./types";
import { LANDLOCKED } from "./data2";

export interface ValidationRule {
  id: string;
  name: string;
  severity: "error" | "warn";
  check: (s: GameState) => { ok: boolean; detail?: string };
}

export const SCENARIO_RULES: ValidationRule[] = [
  {
    id: "pop-positive", name: "جمعیت همهٔ کشورها مثبت و متناهی است", severity: "error",
    check: s => {
      const bad = Object.values(s.countries).filter(c => !(c.pop > 0) || !isFinite(c.pop));
      return { ok: bad.length === 0, detail: bad.map(c => c.iso3).join(",") };
    },
  },
  {
    id: "gdp-positive", name: "GDP سرانهٔ مثبت برای همه", severity: "error",
    check: s => {
      const bad = Object.values(s.countries).filter(c => !(c.gdpPc > 0));
      return { ok: bad.length === 0, detail: bad.map(c => c.iso3).join(",") };
    },
  },
  {
    id: "macro-bounds", name: "تورم/بیکاری/بهره در کران‌های فیزیکی", severity: "error",
    check: s => {
      const bad = Object.values(s.countries).filter(c =>
        !isFinite(c.macro.inflation) || c.macro.inflation < -5 || c.macro.inflation > 1000 ||
        c.macro.unemployment < 0 || c.macro.unemployment > 60 || c.macro.cbRate < 0);
      return { ok: bad.length === 0, detail: bad.map(c => c.iso3).join(",") };
    },
  },
  {
    id: "govt-valid", name: "نوع حکومت معتبر", severity: "error",
    check: s => {
      const ok = ["democracy", "hybrid", "authoritarian", "monarchy"];
      const bad = Object.values(s.countries).filter(c => !ok.includes(c.govt));
      return { ok: bad.length === 0, detail: bad.map(c => c.iso3).join(",") };
    },
  },
  {
    id: "provinces-valid", name: "استان‌ها: مختصات/جمعیت/زیرساخت معتبر", severity: "error",
    check: s => {
      for (const iso in s.provinces) for (const p of s.provinces[iso]) {
        if (Math.abs(p.lon) > 180 || Math.abs(p.lat) > 90 || p.pop < 0 || p.infra < 0 || p.infra > 100) return { ok: false, detail: iso + "/" + p.id };
      }
      return { ok: true };
    },
  },
  {
    id: "province-share-sum", name: "سهم تولید استان‌ها ≈ ۱", severity: "warn",
    check: s => {
      for (const iso in s.provinces) {
        const sum = s.provinces[iso].reduce((a, p) => a + p.gdpShare, 0);
        if (sum < 0.7 || sum > 1.3) return { ok: false, detail: `${iso}: ${sum.toFixed(2)}` };
      }
      return { ok: true };
    },
  },
  {
    id: "war-parties-exist", name: "طرف‌های جنگ موجودند", severity: "error",
    check: s => {
      const bad = s.wars.filter(w => !s.countries[w.a] || !s.countries[w.b]);
      return { ok: bad.length === 0, detail: bad.map(w => w.a + "-" + w.b).join(",") };
    },
  },
  {
    id: "no-self-rel", name: "هیچ کشوری رابطه با خودش ندارد", severity: "warn",
    check: s => {
      const bad = Object.values(s.countries).filter(c => c.rel[c.iso3] !== undefined);
      return { ok: bad.length === 0, detail: bad.map(c => c.iso3).join(",") };
    },
  },
  {
    id: "market-bounds", name: "قیمت‌های جهانی مثبت", severity: "error",
    check: s => {
      const bad = Object.entries(s.market).filter(([, v]) => !(v > 0) || !isFinite(v));
      return { ok: bad.length === 0, detail: bad.map(([k]) => k).join(",") };
    },
  },
  {
    id: "landlocked-consistency", name: "کشورهای دریادار واقعی محصور طبقه‌بندی نشده‌اند", severity: "warn",
    check: s => {
      // مرجع جغرافیایی: کشورهای مطمئناً دارای مرز دریا (terrain استان ربطی به دریاداری ندارد)
      const MARITIME = new Set(["USA","CHN","RUS","GBR","FRA","DEU","IND","JPN","KOR","BRA","MEX","IDN","AUS","TUR","EGY","SAU","IRN","PAK","CAN","ARG","THA","PRK","ARE","NGA","ZAF","NOR","SWE","ESP","ITA","GRC","NLD","BEL","PRT","VNM","PHL","MYS","CHL","COL","PER","VEN","UKR","POL","FIN","DNK","IRL","NZL","MAR","DZA","TUN","LBY","SDN","ERI","DJI","SOM","KEN","TZA","MOZ","AGO","NAM","SEN","CIV","GHA","CMR","OMN","QAT","KWT","BHR","YEM","JOR"]);
      const bad = [...MARITIME].filter(iso => LANDLOCKED.has(iso));
      const known = Object.keys(s.countries);
      const bad2 = [...LANDLOCKED].filter(iso => known.includes(iso) && MARITIME.has(iso));
      return { ok: bad.length === 0 && bad2.length === 0, detail: [...bad, ...bad2].join(",") };
    },
  },
  {
    id: "seed-set", name: "seed تکرارپذیری ثبت شده", severity: "error",
    check: s => ({ ok: typeof s.seed === "number" && isFinite(s.seed), detail: String(s.seed) }),
  },
];

export interface ValidationReport {
  scenario: string;
  seed: number;
  errors: { id: string; name: string; detail?: string }[];
  warnings: { id: string; name: string; detail?: string }[];
  passed: number;
  total: number;
}

export function validateScenario(s: GameState): ValidationReport {
  const rep: ValidationReport = { scenario: "SCN1-2025", seed: s.seed, errors: [], warnings: [], passed: 0, total: SCENARIO_RULES.length };
  for (const r of SCENARIO_RULES) {
    const res = r.check(s);
    if (res.ok) rep.passed++;
    else (r.severity === "error" ? rep.errors : rep.warnings).push({ id: r.id, name: r.name, detail: res.detail });
  }
  return rep;
}

// SCN-003: خاستگاه/اطمینان داده‌های سناریو
export const PROVENANCE: { field: string; source: string; confidence: "high" | "medium" | "estimate"; note: string }[] = [
  { field: "country.pop", source: "UN WPP 2024 (mid-2025 estimates)", confidence: "high", note: "میلیون نفر" },
  { field: "country.gdpPc", source: "IMF WEO 2025 (nominal per-capita)", confidence: "high", note: "دلار" },
  { field: "country.govt", source: "EIU Democracy Index 2024 categorization", confidence: "high", note: "۴ نوع" },
  { field: "country.army", source: "IISS Military Balance 2024 (active personnel)", confidence: "high", note: "هزار نفر" },
  { field: "country.res", source: "CIA World Factbook / USGS mineral summaries", confidence: "medium", note: "کلیدهای منبع اصلی" },
  { field: "deposits.*", source: "BP Statistical Review + USGS (proved reserves)", confidence: "medium", note: "سال-ظرفیت نرمال‌شده" },
  { field: "provinces.*", source: "Natural Earth admin-1 + population-weighted estimates", confidence: "estimate", note: "۳۰+ کشور دارای استان" },
  { field: "sim.fertility.tfr", source: "UN WPP 2024 medium variant", confidence: "medium", note: "همگرا به باروری مطلوب" },
  { field: "sim.deposits.*", source: "USGS Mineral Commodity Summaries 2024", confidence: "estimate", note: "اثبات‌شده/محتمل" },
  { field: "market.*", source: "2025 میانگین قیمت‌های جهانی (EIA/World Bank Pink Sheet)", confidence: "medium", note: "لنگر MKT_ANCHOR" },
];

// SCN-008: سیاست دادهٔ مفقود
export const MISSING_DATA_POLICY: { rule: string; handling: string }[] = [
  { rule: "کشور بدون دادهٔ استان", handling: "استان‌های تجمیعی مصنوعی با وزن جمعیت ساخته می‌شود (buildProvinces fallback)" },
  { rule: "ذخیرهٔ منابع ناموجود", handling: "صفر فرض + اکتشاف تصادفی محدود در طول بازی" },
  { rule: "سهم بخشی نامعین", handling: "از gdpPc با منحنی توسعه مشتق می‌شود (initEcon)" },
  { rule: "نرخ‌های جمعیتی ناموجود", handling: "درون‌یابی از توسعه‌یافتگی (dev) با کران‌های فیزیکی" },
  { rule: "مقدار NaN/Infinity در هر فیلد", handling: "گاردهای مرزی هر دامنه مقدار را به کران نزدیک برمی‌گردانند (TK003)" },
  { rule: "تاریخچهٔ بازار کوتاه", handling: "کندل‌های اولیه با قیمت مرجع پر می‌شوند (mkInitHist)" },
];

// CTR-004: مدل ظرفیت دولت
export function stateCapacity(c: Country): number {
  const taxEff = c.sim ? c.sim.tax.compliance : 50;
  const corruptionPenalty = c.pol.corruption;
  const infra = c.inf;
  const edu = c.sim ? c.sim.skills.humanCapital : 40;
  return Math.round(Math.max(1, Math.min(100,
    taxEff * 0.3 + (100 - corruptionPenalty) * 0.25 + infra * 3.2 + edu * 0.25,
  )));
}
