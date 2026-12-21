// ─── شِمای لایهٔ شبیه‌سازی عمیق v3 (WBS M2: POP/RES/AGR/IND/MAC/MKT/TRD — TK001) ───
// هر رابط زیر مدل دادهٔ مستند یک «ویژگی» از سند طراحی است.

// ═══ POP — جمعیت (۲۲ ویژگی) ═══
export interface FertilityState {
  tfr: number;               // نرخ باروری کل
  asfr: number[];            // باروری اختصاصی سنی (۷ گروه، در هزار)
  wantedFertility: number;   // باروری مطلوب (پیمایش‌محور)
  contraceptivePrevalence: number; // ٪
  teenBirths: number;        // در هزار
}
export interface MortalityState {
  qx: number[];              // احتمال مرگ هر گروه سنی (۱۷)
  lifeExp: number;           // امید زندگی هنگام تولد
  lifeExp65: number;         // امید زندگی در ۶۵ سالگی
  infantMortality: number;   // در هزار
  maternalMortality: number; // در ۱۰۰هزار تولد
  epidemicLoad: number;      // ۰..۱۰۰
}
export interface LaborState {
  partRate: number;          // ٪ مشارکت
  bySector: [number, number, number]; // اشتغال کشاورزی/صنعتی/خدماتی (سهم)
  informality: number;       // ٪ اشتغال غیررسمی
  wageIndex: number;         // شاخص دستمزد واقعی
  minWagePc: number;         // حداقل دستمزد نسبت به میانه (۰..۲)
  unionDensity: number;      // ٪
  underemployment: number;   // ٪
}
export interface SkillsState {
  primary: number; secondary: number; tertiary: number; // ٪ تکمیل‌یافته
  quality: number;           // نمرهٔ کیفیت آموزش (۳۰۰..۷۰۰ شبه‌پیزا)
  humanCapital: number;      // ۰..۱۰۰ شاخص سرمایهٔ انسانی
  stemShare: number;         // ٪ دانشجویان STEM
  adultLiteracy: number;     // ٪
}
export interface SocialGroups {
  urban: number; rural: number;
  class: [number, number, number]; // پایین/میانه/بالا (سهم)
  ethnicFrac: number;         // شاخص کسراسیون قومی ۰..۱
  religiousFrac: number;
}
export interface HouseholdAcct {
  incomePc: number;           // دلار سرانه سالانه
  spend: { food: number; housing: number; health: number; transport: number; education: number; other: number }; // سهم‌ها
  savingsRate: number;        // ٪
  debtService: number;        // ٪ درآمد
}
export interface LivingStd {
  hdi: number;                // ۰..۱
  lifeQuality: number;        // ۰..۱۰۰
  servicesAccess: number;     // ۰..۱۰۰
  happiness: number;          // ۰..۱۰۰ (شبه-World Happiness)
}
export interface InequalityState {
  gini: number;               // ۰..۱
  palma: number;              // نسبت ۱۰٪ بالا به ۴۰٪ پایین
  regionalGap: number;        // نسبت ثروتمندترین استان به فقیرترین
  wealthGini: number;
}
export interface MigrationState {
  internalUrban: number;      // نرخ خالص شهرنشینی سالانه ‰
  intlNet: number;            // خالص بین‌المللی سالانه (میلیون)
  brainDrainIdx: number;      // ۰..۱۰۰
  skilledEmi: number;         // خروج متخصصان سالانه (هزار)
  returnees: number;          // بازگشت‌کنندگان (هزار)
}
export interface RefugeeState {
  inCountry: number; outCountry: number; // میلیون
  camps: number; protracted: number;     // پناهندگان دهه‌ای
  resettled: number;
}
export interface PopShock { kind: "famine" | "epidemic" | "war_displacement" | "baby_bust" | null; monthsLeft: number; severity: number; }
export interface WelfareState {
  coverage: number;           // ٪ جمعیت زیر پوشش
  targetingEff: number;       // ۰..۱۰۰ دقت هدف‌گیری
  leakage: number;            // ٪ نشت
  programs: Record<string, { budgetPct: number; reach: number }>;
  adminCost: number;          // ٪ هزینهٔ اداری
}
export interface PublicServices {
  healthCap: number;          // ۰..۱۰۰ (تخت/پزشک به ازای هزار نفر نرمال‌شده)
  eduCap: number;
  waterAccess: number;        // ٪
  electricityAccess: number;  // ٪
  sanitation: number;         // ٪
  digitalAccess: number;      // ٪
}
export interface PensionState {
  contributors: number;       // میلیون
  beneficiaries: number;      // میلیون
  fundBalance: number;        // میلیارد $ (منفی = بدهی)
  replacementRate: number;    // ٪
  dependencyRatio: number;    // بازنشسته به شاغل
  pillar2Assets: number;      // میلیارد $ صندوق‌های مکمل
}
export interface HousingState {
  priceToIncome: number;      // نسبت قیمت مسکن به درآمد
  supplyIdx: number;          // ۱۰۰=تعادل
  homelessness: number;       // ‰
  rentBurden: number;         // ٪ خانوار با اجارهٔ سنگین
}
export interface PopFeedback { livingApproval: number; mobilityIdx: number; protestRisk: number; } // −۱۰۰..۱۰۰ / ۰..۱۰۰

// ═══ RES — منابع (۱۳ ویژگی) ═══
export type ResKey = "oil" | "gas" | "coal" | "ore" | "gold" | "copper" | "lithium" | "rare_earth" | "uranium";
export interface ResCatalogEntry {
  key: ResKey; unitFa: string; category: "energy" | "metal" | "strategic";
  priceRef: number;            // دلار به ازای واحد مرجع
  substitutableBy?: ResKey;    // جانشین فناورانه
  recyclable: number;          // ٪ قابل بازیافت
  strategicWeight: number;     // ۰..۱ برای امتیاز ژئوپلیتیک
}
export interface Deposit {
  proved: number;              // سال استخراج در ظرفیت فعلی
  probable: number;
  p90: number;                 // برآورد بدبینانه
  grade: number;               // کیفیت عیار ۰..۱
  depth: number;               // هزینهٔ استخراج متناسب با عمق ۰..۱
}
export interface ExtractionOp {
  capacity: number;            // ظرفیت اسمی (واحد/ماه)
  output: number;              // تولید واقعی
  unitCost: number;            // $/واحد
  declineRate: number;         // ٪ افت سالانهٔ میدان
  utilization: number;         // ٪
  rigCount: number;
}
export interface StockpilePolicy {
  target: number;              // ماه مصرف هدف
  current: number;
  releaseRate: number;         // نرخ آزادسازی در بحران
}
export interface WaterState {
  renewable: number;           // km³/سال
  withdrawal: number;
  stress: number;              // ۰..۱۰۰
  basins: { name: string; stress: number; shared: boolean }[];
  desalination: number;        // ٪ از عرضه
}
export interface EnergyMix {
  oil: number; gas: number; coal: number; hydro: number; nuclear: number; renewables: number; // سهم‌ها (جمع=۱)
  electricityGen: number;      // TWh/سال
  electrification: number;     // ٪ دسترسی
  gridLoss: number;            // ٪ تلفات
  capacityMargin: number;      // ٪ ذخیرهٔ ظرفیت
}
export interface GoldState { tonnes: number; shareOfReserves: number; production: number; } // تن / ٪ / تن در سال

// ═══ AGR — کشاورزی (۱۴ ویژگی) ═══
export interface LandState {
  arableHa: number;            // میلیون هکتار
  irrigatedShare: number;      // ٪
  suitability: number;         // ۰..۱۰۰ (ترکیب اقلیم/شیب/خاک)
  soilQuality: number;         // ۰..۱۰۰
  erosion: number;             // ٪ فرسایش سالانه
  organicShare: number;        // ٪ کشاورزی ارگانیک
}
export interface CropState { id: string; nameFa: string; area: number; yieldT: number; output: number; trend: number; } // Mha / t/ha / Mt
export interface LivestockState { herds: number; pastureHa: number; yieldIdx: number; outputMt: number; } // میلیون رأس
export interface FisheriesState { catchMt: number; msy: number; fleetCap: number; stockHealth: number; aquaculture: number; } // Mt / Mt / ۰..۱۰۰
export interface ForestryState { standingM3: number; harvestM3: number; regrowthM3: number; certifiedShare: number; deforestation: number; }
export interface StorageState { grainMt: number; spoilageRate: number; pestLoss: number; coldChain: number; siloUtil: number; }
export interface DistributionState { roadAccess: number; marketAccess: number; margin: number; strategicReserves: number; }
export interface FoodDemand { kcalPcDay: number; proteinPcDay: number; affordability: number; wasteShare: number; }
export interface NutritionState { stunting: number; obesity: number; anemia: number; dietDiversity: number; } // ٪‌ها
export interface FoodSecurity { fsi: number; selfSufficiency: number; importDep: number; volatility: number; reservesMonths: number; }

// ═══ IND — صنعت (۱۳ ویژگی) ═══
export interface Recipe { id: string; nameFa: string; inputs: Partial<Record<string, number>>; output: string; buildMonths: number; capexPerUnit: number; }
export interface Factory {
  id: string; recipe: string; capacity: number; age: number;
  tech: number;               // ۰..۱۰۰ نسل فناوری
  status: "run" | "idle" | "stopped" | "build";
  monthsLeft: number;         // برای build
  financed: number;           // ٪ تأمین‌مالی شده
}
export interface IndOps {
  utilization: number;        // ٪
  oee: number;                // کارایی کلی تجهیزات ۰..۱۰۰
  inputCoverage: number;      // ٪ نیاز ورودی تأمین‌شده
  bottleneckChain: string | null;
  stoppageCause: "none" | "input" | "power" | "labor" | "finance" | "maintenance";
  stoppageMonths: number;
  restartCost: number;        // ٪ ارزش خط
}
export interface ProjectState { id: number; name: string; kind: "factory" | "infra" | "energy"; cost: number; monthsLeft: number; funded: number; overrun: number; }
export interface IndAnalytics {
  specialization: number;     // شاخص تمرکز صنعتی ۰..۱ (HHI)
  importDependence: number;   // ٪ ورودی‌های حیاتی وارداتی
  civilMilRatio: number;      // سهم تولید غیرنظامی
  productivityIdx: number;    // ۱۰۰=پایه
  pollutionIntensity: number; // tCO2/$M
}

// ═══ MAC — کلان (۲۴ ویژگی) ═══
export interface NationalAccounts { // SNA ساده‌شده
  c: number; i: number; g: number; nx: number; // سهم‌های تقاضا
  vaAgr: number; vaInd: number; vaServ: number; // ارزش‌افزوده بخشی
  gdpRealB: number; gdpNominalB: number; deflator: number;
}
export interface CPIState { basket: Record<string, number>; headline: number; core: number; foodShare: number; energyShare: number; measured: number; }
export interface TaxState {
  base: { vat: number; income: number; corporate: number; trade: number; property: number; excise: number }; // نرخ‌ها ٪
  effRate: number;            // درآمد واقعی/GDP
  compliance: number;         // ٪
  lafferPeak: number;         // برآورد قلهٔ لافر
  shadowShare: number;        // ٪ اقتصاد سایه
}
export interface BudgetExec {
  planRev: number; actualRev: number; planExp: number; actualExp: number;
  executionRate: number;      // ٪
  overrun: number;            // ٪
  arrears: number;            // میلیارد $ بدهی معوق
}
export interface DebtState {
  domestic: number; foreign: number;           // میلیارد $
  avgMaturity: number;                         // سال
  rateStructure: { short: number; mid: number; long: number }; // سهم‌ها
  cdsSpread: number;                           // نقطهٔ پایه
  rating: string;                              // AAA..D
  sustainabilityGap: number;                   // ٪ GDP شکاف پایداری
  defaultHistory: number;                      // رویدادهای نکول
}
export interface Stabilizers {
  autoStab: number;           // قدرت تثبیت‌کنندهٔ خودکار ۰..۱
  policyLagMonths: number;
  fiscalSpace: number;        // ٪ GDP
  countercyclicalIdx: number; // −۱..۱
}
export interface Resilience {
  diversification: number;    // ۰..۱۰۰ (۱- HHI صادرات)
  fxHedge: number;            // ٪ بدهی ارزی هجد‌شده
  importSubstitution: number; // ٪
  bufferMonths: number;       // ماه‌های واردات حیاتی قابل تأمین
}
export interface CurrencyRegime {
  regime: "free" | "managed" | "peg" | "dollarized" | "currency_board";
  pegTo: string;              // USD/EUR/SDR/basket
  bands: number;              // ±٪
  convertibility: number;     // ۰..۱۰۰
  parallelRate: number;       // نرخ موازی/رسمی
}
export interface CentralBank {
  independence: number;       // ۰..۱۰۰
  policyRate: number;         // ٪
  reserveRatio: number;       // ٪
  omoNet: number;             // میلیارد $ عملیات باز خالص
  inflationTarget: number;    // ٪
  credibility: number;        // ۰..۱۰۰
}
export interface MonetaryTransmission { passThrough: number; creditChannel: number; fxChannel: number; expectationsChannel: number; } // ۰..۱
export interface FinancialStress {
  index: number;              // ۰..۱۰۰
  nplRatio: number;           // ٪ وام غیرجاری
  creditGap: number;          // ٪ شکاف اعتباری/GDP
  bankCapital: number;        // ٪ کفایت سرمایه
  capitalFlight: number;      // میلیارد $/سال
  crisisProb: number;         // ٪
}

// ═══ MKT — بازار (۱۹ ویژگی) ═══
export interface MarketGood {
  key: string; nameFa: string; unitFa: string; refPrice: number;
  reference: "world" | "domestic";
  depthTarget: number;        // عمق هدف (حجم نسبی)
  tick: number;               // حداقل حرکت قیمت
  bounds: [number, number];   // کف/سقف مطلق ضد-باسته
}
export interface Intention { iso: string; good: string; side: "bid" | "ask"; qty: number; limitPrice: number; }
export interface ClearingResult { good: string; cleared: number; avgPrice: number; spread: number; unfilled: number; }
export interface Transaction { id: number; month: number; good: string; buyer: string; seller: string; qty: number; price: number; kind: "spot" | "contract"; }
export interface OHLCState { candles: Record<string, { o: number; h: number; l: number; c: number; v: number }[]>; aggregates: Record<string, Record<string, { o: number; h: number; l: number; c: number; v: number }[]>>; }
export interface PriceIndexState { deflatorMkt: number; realPriceIdx: Record<string, number>; yoy: Record<string, number>; }
export interface MarketIntegrity { invariants: { name: string; ok: boolean; detail?: string }[]; anomalyScore: number; manipulationDetected: boolean; }

// ═══ TRD — تجارت (۱۰ ویژگی) ═══
export interface ContractTerms {
  good: string; volume: number; price: number; priceModel: "fixed" | "spot_plus_premium" | "floor_ceiling";
  durationMonths: number; paymentTerms: "prepay" | "lc" | "open" | "barter";
  currency: string; sanctionsClause: boolean; forceMajeure: boolean;
  floor?: number; ceiling?: number; premium?: number;
}
export interface DeliverySchedule { month: number; qty: number; shipped: number; route: string; inTransit: number; delayed: number; }
export interface ContractState {
  id: number; from: string; to: string; terms: ContractTerms;
  schedule: DeliverySchedule[];
  delivered: number; paid: number;
  status: "draft" | "active" | "suspended" | "defaulted" | "completed" | "renegotiating";
  breachCount: number; goodwill: number; // ۰..۱۰۰
  endedAtMonth?: number; // ماه مطلقِ بازی هنگام تکمیل/نکول (برای پاک‌سازی درست — ISS-TRD-FE06-3)
  lastSettle?: { grossB: number; netB: number; fxCostB: number; qty: number; price: number }; // ردیف آخرین تسویه (شاهد حسابرسی)
}
export interface PaymentSettlement { grossB: number; netB: number; fxCostB: number; defaultB: number; swapUsed: boolean; }
export interface TradeAnalytics { partnerShares: Record<string, number>; hhi: number; coverageRatio: number; termsOfTrade: number; negotiationWins: number; }

// ═══ تجمیع ═══
export interface SimState {
  // POP
  cohorts: number[]; fertility: FertilityState; mortality: MortalityState;
  labor: LaborState; skills: SkillsState; groups: SocialGroups; household: HouseholdAcct;
  living: LivingStd; inequality: InequalityState; migration: MigrationState; refugees: RefugeeState;
  shock: PopShock; welfare: WelfareState; services: PublicServices; pensions: PensionState;
  housing: HousingState; popFeedback: PopFeedback;
  // RES
  deposits: Record<string, Deposit>;
  ops: Record<string, ExtractionOp>;
  stockpiles: Record<string, StockpilePolicy>;
  water: WaterState; energy: EnergyMix; gold: GoldState;
  recycling: number;            // ٪ میانگین بازیافت فلزات
  // RES-FE10: جایگزینی/بازیافت/بهره‌وری در پاسخ به کمیابی (TK050)
  substShare?: Partial<Record<string, number>>;        // سهم جایگزینی ورودی هر منبع (۰..۱)
  secondarySupply?: Partial<Record<string, number>>;   // عرضهٔ ثانویهٔ بازیافتی هر منبع (۰..۱ مصرف)
  demandEfficiency?: Partial<Record<string, number>>;  // بهبود بهره‌وری مصرف انباشته (۰..۱)
  // TRD-FE06: اتصال دوطرفهٔ قرارداد↔بازار (ISS-TRD-FE06-1)
  committedExports?: { month: number; qty: Partial<Record<string, number>> };  // صادرات متعهد‌شدهٔ ماه جاری
  contractImports?: { month: number; qty: Partial<Record<string, number>> };   // واردات قراردادی ماه جاری
  // AGR
  land: LandState; crops: CropState[]; livestock: LivestockState; fisheries: FisheriesState;
  forestry: ForestryState; storage: StorageState; distribution: DistributionState;
  foodDemand: FoodDemand; nutrition: NutritionState; foodSec: FoodSecurity;
  // IND
  factories: Factory[]; indOps: IndOps; projects: ProjectState[]; indAnalytics: IndAnalytics;
  // MAC
  accounts: NationalAccounts; cpiS: CPIState; tax: TaxState; budget: BudgetExec;
  debt: DebtState; stabilizers: Stabilizers; resilience: Resilience;
  regime: CurrencyRegime; cb: CentralBank; transmission: MonetaryTransmission; stress: FinancialStress;
}

// فید UI برای هر دامنه (TK005): سطرهای قابل رندر با لحن رنگی
export interface FeedRow { k: string; v: string; tone?: "good" | "bad" | "warn" | "neutral"; hint?: string; }
export interface FeedSection { title: string; rows: FeedRow[]; spark?: number[]; }
