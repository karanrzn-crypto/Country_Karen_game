// ─── انواع دادهٔ بازی (طبق WBS: ARC/CTR/TIM) ───────────────────────────
export type GovType = "democracy" | "hybrid" | "authoritarian" | "monarchy";

export interface Country {
  iso3: string;
  iso2: string;
  name: string;      // فارسی
  nameEn: string;
  region: string;    // ME/EU/AS/AF/NA/SA/OC
  pop: number;       // میلیون نفر
  gdpPc: number;     // هزار دلار سرانه
  baseGrowth: number; // رشد سالانهٔ پایه ٪
  govt: GovType;
  stability: number; // 0..100
  approval: number;  // 0..100
  army: number;      // هزار نفر
  tech: number;      // 1..3
  tax: number;       // ٪
  wel: number;       // ٪ بودجه رفاه (از تولید)
  inf: number;       // ٪ زیرساخت
  treasury: number;  // میلیارد دلار
  debt: number;      // میلیارد دلار
  res: string[];     // OIL GAS ORE FOOD TECH FIN
  atWar: string[];
  rel: Record<string, number>;   // -100..100 (فقط مقدار‌های مهم)
  allies: string[];
  trade: string[];
  infBoost: number;  // ماه‌های باقی‌ماندهٔ پروژهٔ زیرساختی
  elec: number;      // ماه تا انتخابات (دموکراسی)
  couped: boolean;
  nuclear: number;       // پیشرفت برنامهٔ هسته‌ای ۰..۱۰۰
  nuclearArmed: boolean; // دارای سلاح هسته‌ای
  sanctionedBy: string[]; // کشورهایی که این کشور را تحریم کرده‌اند
}

export interface War {
  a: string; b: string;      // مهاجم a
  score: number;             // + به نفع a
  months: number;
  casA: number; casB: number; // تلفات (هزار)
}

export interface NewsItem {
  id: number;
  day: number;
  cat: "econ" | "war" | "pol" | "dip" | "world";
  text: string;
  iso?: string;
}

export interface HistPoint {
  m: number; treasury: number; gdp: number; approval: number;
}

// ─── کندل OHLC بازار جهانی (MKT) ───
export interface Candle { o: number; h: number; l: number; c: number; }
export type CommodityKey = "oil" | "food" | "ore" | "tech";
export type MarketHist = Record<CommodityKey, Candle[]>;

// ─── رویداد تصمیم‌گیری بازیکن (EVT) ───
export interface DecisionOption { label: string; hint: string; }
export interface Decision {
  id: number;
  kind: string;          // شناسهٔ نوع رویداد برای اعمال اثر
  title: string;
  text: string;
  iso?: string;          // کشور درگیر (در صورت وجود)
  amount?: number;       // عدد در رویداد
  options: DecisionOption[];
}

export interface GameState {
  day: number;        // روز از 2025-01-01
  speed: 0 | 1 | 2 | 3;
  playerIso: string;
  countries: Record<string, Country>;
  wars: War[];
  news: NewsItem[];
  hist: HistPoint[];
  market: { oil: number; food: number; ore: number; tech: number };
  mktHist: MarketHist;   // تاریخچهٔ کندل‌های OHLC
  pending: Decision | null; // رویداد تصمیم در انتظار (زمان متوقف می‌شود)
  nextId: number;
  sel: string | null;
  mapMode: "political" | "relations";
  gameOver: string | null;
  monthCount: number;
}

export const RES_FA: Record<string, string> = {
  OIL: "نفت", GAS: "گاز", ORE: "کانه‌ها", FOOD: "غذا", TECH: "فناوری", FIN: "مالیه",
};
export const GOV_FA: Record<GovType, string> = {
  democracy: "دموکراسی", hybrid: "رژیم ترکیبی", authoritarian: "اقتدارگرا", monarchy: "پادشاهی",
};
export const GOV_COLOR: Record<GovType, string> = {
  democracy: "#3f7cc4", hybrid: "#cfa427", authoritarian: "#bf5f57", monarchy: "#8e6bbf",
};
export const REGION_FA: Record<string, string> = {
  ME: "خاورمیانه", EU: "اروپا", AS: "آسیا", AF: "آفریقا", NA: "آمریکای شمالی", SA: "آمریکای جنوبی", OC: "اقیانوسیه",
};
