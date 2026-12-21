// ─── انواع دادهٔ بازی v0.3 (WBS: ARC/CTR/MAC/POP/AGR/RES/IND/MKT/TRD/GOV/ELE/LAW/DIP/ORG/MIL/WAR/LOG/URB/INT/ENV/TEC/EVT/AIF/SAV) ───
// لایهٔ شبیه‌سازی عمیق M2 در sim/types.ts — اینجا فقط ارجاع نگه می‌داریم (حلقهٔ import نشکند)
import type { SimState } from "./sim/types";
import type { ContractState as TrdContractState } from "./sim/types";
export type GovType = "democracy" | "hybrid" | "authoritarian" | "monarchy";

// ─── کالاها و بازار (MKT) ───
export type CommodityKey = "oil" | "gas" | "food" | "ore" | "tech" | "gold";
export const COMMODITIES: CommodityKey[] = ["oil", "gas", "food", "ore", "tech", "gold"];
export const COMMODITY_FA: Record<CommodityKey, string> = {
  oil: "نفت (بشکه)", gas: "گاز طبیعی", food: "سبد غذا", ore: "کانه‌های فلزی", tech: "فناوری/خدمات پیشرفته", gold: "طلا (انس)",
};
export interface Candle { o: number; h: number; l: number; c: number; v: number; }
export type MarketHist = Record<CommodityKey, Candle[]>;

// ─── بخش‌های اقتصاد و کلان (MAC/IND/AGR/RES) ───
export interface Macro {
  inflation: number;      // ٪ سالانه CPI
  unemployment: number;   // ٪
  cpi: number;            // شاخص قیمت (پایه ۱۰۰)
  gdpReal: number;        // میلیارد $ واقعی
  gdpNominal: number;     // میلیارد $ اسمی
  cycle: number;          // −۱ رکود … +۱ اوج
  cbRate: number;         // نرخ بهرهٔ بانک مرکزی ٪
  moneyPrint: number;     // ٪ ماهانه چاپ پول
  fx: number;             // نرخ ارز به دلار (۱ دلار = fx واحد پول محلی؛ ۱=ثابت دلاری)
  currencyName: string;
  freeFloat: boolean;     // شناور آزاد ارز
  fxReserves: number;     // میلیارد $
  budgetPlan: { tax: number; wel: number; milS: number; inf: number; edR: number }; // ٪ بودجه
  autoStabilizer: boolean;
}

export interface Sectors {
  agr: number;   // سهم کشاورزی از ارزش‌افزوده ۰..۱
  ind: number;   // صنعت
  serv: number;  // خدمات
  agrProd: number;   // بهره‌وری (۱=میانگین جهانی)
  indProd: number;
  servProd: number;
  capacityUtil: number; // ٪ کارگیری ظرفیت صنعتی
  chains: Record<string, number>; // میزان فعال هر زنجیرهٔ تولید (OIL_REF, STEEL, CHEM, ELEC, FOOD_PROC, DEF)
}

export interface ResDeposits {
  oil: number; gas: number; ore: number; food: number; gold: number; // ذخیرهٔ پایه (سال استخراج در ظرفیت فعلی)
  oilMined: number; // تجمعی استخراج‌شده (فرسایش)
  stock: Partial<Record<CommodityKey, number>>; // ذخیرهٔ راهبردی (ماه مصرف)
  exploration: number; // بودجهٔ اکتشاف انباشته
}

export interface PopStruct {
  young: number; adult: number; old: number; // سهم ۰..۱
  birthRate: number;   // در هزار
  deathRate: number;   // در هزار
  lifeExp: number;
  literacy: number;    // ٪
  urbanShare: number;  // ٪
  laborPart: number;   // ٪ مشارکت
  unemp: number;       // ٪ (mirror با macro.unemployment)
  migration: number;   // مهاجرت خالص سالانه (میلیون)
  refugeesIn: number;  // میلیون
  gini: number;        // ۰..۱
  poverty: number;     // ٪ زیر خط فقر
  eduSpend: number;    // ٪ بودجه
  realWage: number;    // شاخص دستمزد واقعی (POP-FE06)
}

// ─── سیاست داخلی (GOV/ELE/LAW) ───
export interface Party { id: string; name: string; ideo: number; pop: number; seats: number; }
export interface Constitution { term: number; termLimit: number; amendmentThreshold: number; electoralSystem: "prorata" | "majoritarian" | "mixed"; } // GOV-FE02/ELE-FE02
export interface Minister { name: string; comp: number; } // GOV-FE04/ELE-FE10 // ideo: −۱ چپ … +۱ راست
export interface Bill { id: number; name: string; status: "vote" | "passed" | "rejected"; months: number; support: number; effect?: string; }
export interface Politics {
  legitimacy: number;   // ۰..۱۰۰ مشروعیت نهادی
  parties: Party[];     // دموکراسی/ترکیبی
  rulingCoalition: string[];
  parliamentSeats: number;
  bills: Bill[];
  policies: Record<string, number>; // id سیاست → ماه‌های فعال
  policyCooldown: Record<string, number>;
  emergency: number;    // ماه‌های وضعیت اضطراری فعال
  pressFreedom: number; // ۰..۱۰۰
  protestLevel: number; // ۰..۱۰۰
  campaignFund: number; // میلیارد $ سرمایهٔ تبلیغاتی
  militaryLoyalty: number; // ۰..۱۰۰
  corruption: number;   // ۰..۱۰۰
  constitution: Constitution;
  cabinet: Record<string, Minister>;
  courtIndependence: number; // ۰..۱۰۰ (GOV-FE10)
  termCount: number;
}

// ─── نظامی (MIL/WAR/LOG/URB) ───
export interface Forces {
  ground: number; navy: number; air: number; // هزار نفر معادل
  readiness: number;   // ۰..۱۰۰ آمادگی
  mobilization: number; // ۰..۱۰۰ (۱۰۰=جنگ کامل)
  equipment: number;   // ۰..۱۰۰ نواری
  doctrine: "mass" | "tech" | "defense" | "naval";
  procurement: number; // بودجهٔ خرید ٪ بودجه
  commanders: number;  // ۰..۱۰۰ کیفیت فرماندهی
  depots: number;      // ۰..۱۰۰ لجستیک داخلی
  conscription: boolean;
}

export interface Front { prov: string; side: "a" | "b"; prog: number; committedA: number; committedB: number; } // committed: ٪ نیرو اختصاص‌یافته (WAR-FE02) // prog −۱۰۰..۱۰۰ (+= پیشروی مهاجم)
export interface War {
  a: string; b: string;
  score: number;
  months: number;
  casA: number; casB: number;
  fronts: Front[];
  exA: number; exB: number;   // خستگی جنگی ۰..۱۰۰
  aims: "limited" | "total";
  blockade: 0 | 1 | 2;        // ۰=نه ۱=دریایی ۲=کامل
  peaceOffer?: { from: "a" | "b"; reparations: number; } | null;
  orderQueue: { kind: "blockade" | "total" | "realloc"; arg?: number; monthsLeft: number }[]; // تأخیر فرمان (WAR-FE04)
  theaters: number;           // تعداد جبهه‌های جغرافیایی مجزا (WAR-FE15)
}

export interface UrbanPlan {
  projects: { id: number; cat: string; prov: string; monthsLeft: number; cost: number; }[];
  maintenance: number; // ۰..۱۰۰
}

// ─── فناوری، اطلاعات، محیط (TEC/INT/ENV) ───
export interface TechState {
  lv: Record<string, number>;            // دامنه → سطح ۱..۱۰
  rp: number;                             // امتیاز پژوهش انباشته
  funding: number;                        // ٪ بودجه پژوهش
  active: { id: string; monthsLeft: number }[];
  diffusion: number;                      // ۰..۱۰۰ سرعت جذب فناوری خارجی
}

export interface IntelOps { id: number; kind: "spy" | "cyber" | "sat" | "coop"; target: string; monthsLeft: number; risk: number; }
export interface IntelState {
  ops: IntelOps[];
  visibility: Record<string, number>; // iso → ۰..۳ سطح دید
  counterintel: number; // ۰..۱۰۰
  secrecy: number;      // ۰..۱۰۰
}

export interface EnvState {
  renewable: number;   // ٪ برق تجدیدپذیر
  pollution: number;   // شاخص ۰..۱۰۰
  water: number;       // تنش آبی ۰..۱۰۰
  forest: number;      // ٪ پوشش
  co2: number;         // انتشار سرانه (تن)
  disasterExp: number; // ۰..۱۰۰
}

export interface Country {
  iso3: string; iso2: string; name: string; nameEn: string; region: string;
  pop: number; gdpPc: number; baseGrowth: number; govt: GovType;
  stability: number; approval: number; army: number; tech: number;
  tax: number; wel: number; inf: number;
  treasury: number; debt: number;
  res: string[]; atWar: string[];
  rel: Record<string, number>;
  allies: string[]; trade: string[];
  infBoost: number; elec: number; couped: boolean;
  nuclear: number; nuclearArmed: boolean; sanctionedBy: string[];
  // v0.2
  macro: Macro;
  sectors: Sectors;
  deposits: ResDeposits;
  popS: PopStruct;
  pol: Politics;
  forces: Forces;
  urb: UrbanPlan;
  tec: TechState;
  intel: IntelState;
  env: EnvState;
  personality: { aggression: number; risk: number; ideology: number; loyalty: number };
  sim?: SimState; // لایهٔ عمیق M2 (جمعیت/منابع/کشاورزی/صنعت/کلان) — v0.3
  deep?: import("./sim/deep").DeepState; // لایهٔ عمیق M3/M4 (انتخابات/قانون/جنگ/نظامی/لجستیک/AI/دیپلماسی/سازمان‌ها/اقلیم/شهرسازی) — v0.4
}

export interface Province {
  id: string; name: string; iso: string;
  govComp: number; // شایستگی استاندار (URB-FE09)
  city: string; lon: number; lat: number;
  terrain: "mountain" | "plain" | "desert" | "forest" | "coast";
  // GEO-003: رستِر اقلیم در تفکیک استان — هم‌ارز ساختاری ClimateZone ماژول اقلیم
  climate: "tropical" | "arid" | "temperate" | "continental" | "polar";
  pop: number;       // میلیون
  gdpShare: number;  // ۰..۱
  infra: number;     // ۰..۱۰۰
  unrest: number;    // ۰..۱۰۰
  farmland: number;  // ۰..۱
  resKey?: CommodityKey;
  occupiedBy?: string;
  insurgency: number; // ۰..۱۰۰
}

// ─── دیپلماسی و سازمان‌ها (DIP/ORG) ───
export type TreatyKind = "trade" | "alliance" | "defense" | "nonaggression" | "accession" | "arms" | "scientific";
export interface Treaty {
  id: number; kind: TreatyKind; parties: string[];
  months: number;           // عمر
  duration: number;         // مدت (ماه؛ ۰=نامحدود)
  tariff: number;           // ٪ تعرفهٔ متقابل
  compliance: number;       // ۰..۱۰۰
  broken?: boolean;
}
export interface Negotiation {
  id: number; iso: string; round: number; maxRounds: number;
  ourTariffCut: number; theirTariffCut: number;
  ourVolume: number; theirVolume: number;   // میلیارد $ تجارت هدف
  loan: number;                              // میلیارد $ وام ما به آن‌ها
  techAccess: boolean;
  status: "active" | "done" | "failed";
  lastMsg: string;
  theirTrust: number;
}
export interface OrgResolution { id: number; text: string; passed: boolean; kind: string; month: number; }
export interface LedgerEntry { id: number; day: number; k: string; price: number; vol: number; } // MKT-FE06
export interface Organization {
  id: string; name: string; fa: string;
  members: string[]; permanent: string[];
  voting: "veto" | "weighted" | "one";
  budget: number;                  // میلیارد $ (صندوق)
  resolutions: OrgResolution[];
  kind: "un" | "military" | "economic" | "political" | "financial";
}

// ─── رویدادها، اخبار، اعلان‌ها (EVT) ───
export interface NewsItem { id: number; day: number; cat: "econ" | "war" | "pol" | "dip" | "world" | "intel" | "env" | "tec"; text: string; iso?: string; tier?: 1 | 2 | 3; }
export interface Notification { id: number; day: number; title: string; body: string; sev: "info" | "warn" | "critical"; read: boolean; }
export interface CausalChain { id: string; steps: string[]; current: number; iso?: string; }

export interface HistPoint { m: number; treasury: number; gdp: number; approval: number; inflation?: number; unemp?: number; }

export interface DecisionOption { label: string; hint: string; }
export interface Decision {
  id: number; kind: string; title: string; text: string;
  iso?: string; amount?: number;
  options: DecisionOption[];
}

export interface PlayerSettings {
  colorblind: boolean;
  fontLarge: boolean;
  sound: boolean;
  autoPauseCritical: boolean;
  perfOverlay: boolean;
  tutorialStep: number; // ۰..۵ (۵=تمام)
}

export interface GameState {
  day: number; speed: 0 | 1 | 2 | 3;
  objDone?: string[];      // اهداف راهبردی محقق‌شده (GAM)
  objScore?: number;       // امتیاز راهبردی (GAM)
  startGdp?: number;       // تولید آغازین برای هدف رونق (GAM)
  playerIso: string;
  countries: Record<string, Country>;
  wars: War[];
  news: NewsItem[];
  notifications: Notification[];
  chains: CausalChain[];
  hist: HistPoint[];
  market: Record<CommodityKey, number>;
  mktCal: Record<CommodityKey, number>;
  mktLedger: LedgerEntry[];   // دفتر تراکنش‌های بازار (MKT-FE06)
  contracts?: TrdContractState[]; // قراردادهای تجاری دوجانبه (TRD v0.3)
  chokepoints: import("./data2").Chokepoint[]; // حالت زندهٔ گلوگاه‌ها (ARC-006)
  snapshots: { m: number; gdp: Record<string, number> }[]; // خط زمانی مقایسه‌ای (EVT-FE08)
  mktVolume: Record<CommodityKey, number>;
  mktHist: MarketHist;
  treaties: Treaty[];
  negots: Negotiation[];
  orgs: Organization[];
  provinces: Record<string, Province[]>;
  pending: Decision | null;
  nextId: number;
  sel: string | null;
  mapMode: "political" | "relations" | "wars" | "economy" | "tech" | "climate";
  gameOver: string | null;
  monthCount: number;
  co2: number;             // ppm جهانی
  tempAnomaly: number;     // °C
  settings: PlayerSettings;
  saveVersion: number;
  perfMs: number;
  rngState: number;   // حالت مولد تصادفی قطعی (ARC-005)
  seed: number;       // seed بازی برای تکرارپذیری (TIM-005)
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
export const DOCTRINE_FA: Record<Forces["doctrine"], string> = {
  mass: "ارادهٔ توده‌ها (نیروی انسانی)", tech: "برتری فناورانه", defense: "دفاع عمیق", naval: "برتری دریایی",
};
export const TERRAIN_FA: Record<Province["terrain"], string> = {
  mountain: "کوهستانی", plain: "جلگه", desert: "بیابان", forest: "جنگلی", coast: "ساحلی",
};
