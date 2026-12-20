// ─── موتور شبیه‌سازی (WBS: TIM/MAC/POP/MKT/MIL/WAR/DIP/EVT/AIF/ORG) ────
import { COUNTRY_ROWS } from "./data";
import type { Country, GameState, GovType, War, NewsItem, Candle, MarketHist, CommodityKey, Decision } from "./types";

// ─── روابط پیش‌فرض مقدماتی (۲۰۲۵) ───
const PRESET_REL: [string, string, number][] = [
  ["USA","GBR",80],["USA","CAN",85],["USA","AUS",80],["USA","JPN",80],["USA","KOR",75],
  ["USA","DEU",70],["USA","FRA",65],["USA","ISR",85],["USA","ISR",85],["USA","SAU",60],
  ["USA","RUS",-70],["USA","PRK",-85],["USA","IRN",-70],["USA","CHN",-35],["USA","VEN",-60],["USA","CUB",-50],
  ["RUS","UKR",-100],["RUS","BLR",85],["RUS","IRN",50],["RUS","PRK",55],["RUS","CHN",60],["RUS","SYR",55],
  ["RUS","DEU",-55],["RUS","FRA",-55],["RUS","GBR",-60],["RUS","POL",-65],
  ["CHN","PRK",60],["CHN","PAK",65],["CHN","IRN",50],
  ["IND","PAK",-75],["KOR","PRK",-85],["KOR","JPN",55],
  ["IRN","ISR",-85],["IRN","SAU",-55],["ISR","PSE",-90],["ISR","SYR",-60],["ISR","LBN",-65],
  ["ISR","EGY",-30],["IRN","IRQ",35],["SAU","IRQ",35],["SAU","EGY",40],["EGY","IRN",-20],
  ["GRC","TUR",-40],["ARM","AZE",-60],["SDN","SSD",-70],
  ["DEU","FRA",75],["FRA","GBR",70],["DEU","POL",70],["POL","UKR",70],["GBR","UKR",70],
  ["UKR","DEU",65],["UKR","USA",75],["FRA","ITA",70],["ESP","PRT",75],["SWE","FIN",80],
  ["AUS","NZL",80],["BRA","ARG",55],["CHN","TWN",-75],["TWN","JPN",60],["JPN","KOR",55],
  ["NGA","GHA",40],["ETH","EGY",-35],["ETH","ERI",-60],["RWA","UGA",40],["VEN","COL",-55],
];
const INITIAL_WARS: [string, string, number, number, number, number][] = [
  // a, b, score, months, casA, casB (هزار نفر)
  ["RUS","UKR", 12, 35, 700, 780],
];
const DEBT_RATIO: Record<string, number> = {
  USA: 1.25, JPN: 2.5, GRC: 1.55, ITA: 1.35, FRA: 1.1, GBR: 1.0, DEU: 0.65,
  CHN: 0.85, IND: 0.82, BRA: 0.85, EGY: 0.9, TUR: 0.35, IRN: 0.4, RUS: 0.2,
};

const RES_COEF: Record<string, number> = { OIL: 0.9, GAS: 0.7, ORE: 0.35, FOOD: 0.3, TECH: 0.3, FIN: 0.5 };

// ─── توان‌های هسته‌ای ۲۰۲۵ (MIL) ───
const NUCLEAR_ARMED_2025 = ["USA", "RUS", "GBR", "FRA", "CHN", "IND", "PAK", "ISR", "PRK"];
// ─── تحریم‌های موجود ۲۰۲۵ (DIP/ORG) ───
const SANCTION_PRESET: Record<string, string[]> = {
  IRN: ["USA", "GBR", "DEU", "FRA", "CAN", "AUS", "JPN"],
  RUS: ["USA", "GBR", "DEU", "FRA", "ITA", "CAN", "AUS", "JPN", "POL"],
  PRK: ["USA", "JPN", "KOR", "GBR", "FRA"],
  VEN: ["USA"], CUB: ["USA"], SYR: ["USA", "TUR"], BLR: ["USA", "DEU", "FRA", "GBR"],
  AFG: ["USA"],
};
const MKT_ANCHOR: Record<CommodityKey, number> = { oil: 80, food: 100, ore: 100, tech: 120 };
const MKT_BOUNDS: Record<CommodityKey, [number, number]> = { oil: [35, 160], food: [60, 180], ore: [55, 190], tech: [80, 200] };
const MKT_VOL: Record<CommodityKey, number> = { oil: 0.05, food: 0.04, ore: 0.04, tech: 0.03 };

// تولید تاریخچهٔ کندل (۳۰ ماه پایانی به قیمت فعلی ختم می‌شود)
function genCandles(end: number, vol: number): Candle[] {
  const n = 30;
  const closes: number[] = [];
  let v = end * (0.82 + Math.random() * 0.28);
  for (let i = 0; i < n; i++) {
    v = clamp(v * (1 + (Math.random() - 0.5) * vol * 2) + (end - v) * 0.06, end * 0.55, end * 1.5);
    closes.push(v);
  }
  closes[n - 1] = end;
  return closes.map((c, i) => {
    const o = i === 0 ? c * (1 - (Math.random() - 0.5) * vol) : closes[i - 1];
    const h = Math.max(o, c) * (1 + Math.random() * vol * 0.5);
    const l = Math.min(o, c) * (1 - Math.random() * vol * 0.5);
    return { o, h, l, c };
  });
}
function mkInitHist(market: GameState["market"]): MarketHist {
  return {
    oil: genCandles(market.oil, MKT_VOL.oil),
    food: genCandles(market.food, MKT_VOL.food),
    ore: genCandles(market.ore, MKT_VOL.ore),
    tech: genCandles(market.tech, MKT_VOL.tech),
  };
}
const IDEAL_WEL: Record<GovType, number> = { democracy: 9, hybrid: 6, authoritarian: 3, monarchy: 5 };
const AI_TAX: Record<GovType, number> = { democracy: 35, hybrid: 28, authoritarian: 22, monarchy: 20 };
const AI_WEL: Record<GovType, number> = { democracy: 10, hybrid: 6, authoritarian: 4, monarchy: 5 };
const AI_INF: Record<GovType, number> = { democracy: 3, hybrid: 2, authoritarian: 2, monarchy: 3 };

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const gdpB = (c: Country) => c.pop * c.gdpPc; // میلیارد دلار
export const power = (c: Country) => Math.max(0.001, c.army * c.tech);
export const relGet = (s: GameState, a: string, b: string) => s.countries[a]?.rel[b] ?? 0;

function mkCountry(r: (typeof COUNTRY_ROWS)[number]): Country {
  const [iso3, iso2, name, region, pop, gdpPc, baseGrowth, govt, army, res] = r;
  const g = govt as GovType;
  const c: Country = {
    iso3, iso2, name, nameEn: iso3, region,
    pop, gdpPc, baseGrowth, govt: g,
    stability: clamp(55 + (g === "authoritarian" ? 10 : 0) + (Math.random() * 12 - 6), 25, 92),
    approval: clamp(50 + (Math.random() * 16 - 8), 20, 80),
    army, tech: clamp(1.1 + gdpPc / 45, 1.1, 2.8),
    tax: AI_TAX[g], wel: AI_WEL[g], inf: AI_INF[g],
    treasury: 0, debt: 0, res,
    atWar: [], rel: {}, allies: [], trade: [],
    infBoost: 0, elec: g === "democracy" ? 12 + Math.floor(Math.random() * 36) : 0,
    couped: false,
    nuclear: 0, nuclearArmed: false, sanctionedBy: [],
  };
  const gdp = gdpB(c);
  c.treasury = gdp * 0.04;
  c.debt = gdp * (DEBT_RATIO[iso3] ?? 0.55);
  return c;
}

export function newGame(playerIso: string): GameState {
  const countries: Record<string, Country> = {};
  for (const r of COUNTRY_ROWS) countries[r[0]] = mkCountry(r);
  // ثبات ویژهٔ مناطق جنگی
  if (countries.UKR) { countries.UKR.stability = 80; countries.UKR.approval = 65; }
  if (countries.RUS) countries.RUS.stability = 68;
  if (countries.PSE) { countries.PSE.stability = 30; countries.PSE.approval = 35; }
  if (countries.ISR) countries.ISR.stability = 55;

  for (const [a, b, v] of PRESET_REL) {
    if (countries[a] && countries[b]) { countries[a].rel[b] = v; countries[b].rel[a] = v; }
  }
  const wars: War[] = [];
  for (const [a, b, score, months, casA, casB] of INITIAL_WARS) {
    if (countries[a] && countries[b]) {
      wars.push({ a, b, score, months, casA, casB });
      countries[a].atWar.push(b); countries[b].atWar.push(a);
    }
  }
  // توان هسته‌ای و تحریم‌های ۲۰۲۵
  for (const iso of NUCLEAR_ARMED_2025) {
    if (countries[iso]) { countries[iso].nuclearArmed = true; countries[iso].nuclear = 100; }
  }
  for (const target in SANCTION_PRESET) {
    if (!countries[target]) continue;
    for (const by of SANCTION_PRESET[target]) {
      if (countries[by] && !countries[target].sanctionedBy.includes(by)) countries[target].sanctionedBy.push(by);
    }
  }
  const market = { oil: 80, food: 100, ore: 100, tech: 120 };
  const s: GameState = {
    day: 0, speed: 1, playerIso,
    countries, wars,
    news: [], hist: [],
    market,
    mktHist: mkInitHist(market),
    pending: null,
    nextId: 1, sel: null, mapMode: "political", gameOver: null, monthCount: 0,
  } as GameState;
  addNews(s, "world", "سال ۲۰۲۵ — شما اکنون ارادهٔ راهبردی «" + countries[playerIso].name + "» هستید. آیندهٔ ملت را بسازید.");
  addNews(s, "war", "جنگ روسیه و اوکراین ادامه دارد؛ جبهه‌ها فعال است.");
  addNews(s, "world", "بازارهای جهانی: نفت ۸۰ دلار، تنش‌های تجاری بالا است.");
  return s;
}

export function addNews(s: GameState, cat: NewsItem["cat"], text: string, iso?: string) {
  s.news.unshift({ id: s.nextId++, day: s.day, cat, text, iso });
  if (s.news.length > 120) s.news.pop();
}

// ─── مهاجرت ذخیره‌های قدیمی به ساختار جدید ───
export function migrate(s: GameState): GameState {
  for (const iso in s.countries) {
    const c = s.countries[iso] as Country;
    if (c.nuclear === undefined) c.nuclear = 0;
    if (c.nuclearArmed === undefined) c.nuclearArmed = NUCLEAR_ARMED_2025.includes(iso);
    if (c.sanctionedBy === undefined) {
      c.sanctionedBy = [];
      const pre = SANCTION_PRESET[iso];
      if (pre) for (const by of pre) if (s.countries[by]) c.sanctionedBy.push(by);
    }
  }
  if (!s.mktHist) s.mktHist = mkInitHist(s.market);
  if (s.pending === undefined) s.pending = null;
  return s;
}

// ─── پیشرفت زمان ───
export function monthsSinceStart(day: number): number {
  const d = new Date(Date.UTC(2025, 0, 1 + day));
  return (d.getUTCFullYear() - 2025) * 12 + d.getUTCMonth();
}
export function advanceDay(s: GameState): void {
  if (s.gameOver || s.pending) return; // رویداد تصمیم: زمان متوقف است
  const before = monthsSinceStart(s.day);
  s.day += 1;
  if (monthsSinceStart(s.day) > before) {
    s.monthCount += 1;
    monthlyUpdate(s);
  }
}

// ─── به‌روزرسانی ماهانه ───
export function monthlyUpdate(s: GameState): void {
  const P = s.countries[s.playerIso];
  if (!P) return;

  // ۱) بازار جهانی — به‌روزرسانی با کندل OHLC (MKT)
  const mk = s.market;
  const mkStep = (key: CommodityKey) => {
    const p = mk[key];
    let o = p, h = p, l = p, c = p;
    for (let k = 0; k < 4; k++) {
      c = clamp(c * (1 + (Math.random() - 0.5) * MKT_VOL[key]) + (MKT_ANCHOR[key] - c) * 0.008, MKT_BOUNDS[key][0], MKT_BOUNDS[key][1]);
      h = Math.max(h, c); l = Math.min(l, c);
    }
    const arr = s.mktHist[key];
    arr.push({ o, h, l, c });
    if (arr.length > 60) arr.shift();
    mk[key] = c;
  };
  mkStep("oil"); mkStep("food"); mkStep("ore"); mkStep("tech");
  if (Math.abs(mk.oil - 80) > 35) addNews(s, "econ", `قیمت نفت به ${mk.oil.toFixed(0)} دلار رسید — ${mk.oil > 80 ? "شوک قیمتی!" : "سقوط قیمت."}`);

  // ۲) اقتصاد همهٔ کشورها
  for (const iso in s.countries) {
    const c = s.countries[iso];
    const gdp = gdpB(c);
    const eff = 0.55 + c.stability / 250;
    const rev = (gdp * (c.tax / 100) * eff) / 12;
    const mil = c.army * 0.045;
    const adm = gdp * 0.0005;
    const wel = (gdp * c.wel) / 100 / 12;
    const infra = (gdp * c.inf) / 100 / 12;
    const interest = (c.debt * 0.04) / 12;
    let expo = 0;
    for (const r of c.res) {
      const price = r === "OIL" ? mk.oil / 80 : r === "FOOD" ? mk.food / 100 : r === "ORE" ? mk.ore / 100 : r === "TECH" ? mk.tech / 120 : 1;
      expo += RES_COEF[r] * Math.pow(Math.max(c.pop, 0.05), 0.7) * price;
    }
    // تحریم‌ها: صادرات و رشد را ضربه می‌زنند (DIP)
    const sc = c.sanctionedBy.length;
    const expMul = Math.max(0.3, 1 - 0.18 * sc);
    expo *= expMul;
    c.treasury += rev + expo - mil - adm - wel - infra - interest;
    if (c.treasury < 0) { c.debt += -c.treasury; c.treasury = 0; }
    else if (c.treasury > gdp * 0.1 && c.debt > 0) {
      const pay = Math.min(c.debt, c.treasury * 0.08);
      c.debt -= pay; c.treasury -= pay;
    }
    // رشد
    let g = c.baseGrowth / 100 / 12;
    g += (c.inf / 100) * 0.04;
    g += ((c.stability - 50) / 100) * 0.0008;
    if (c.infBoost > 0) { g += 0.0015; c.infBoost -= 1; }
    g += c.trade.length * 0.0003;
    g -= c.atWar.length * 0.003;
    g -= Math.min(0.012, sc * 0.0015); // جریمهٔ رشد تحریم
    g += (Math.random() - 0.5) * 0.002;
    c.gdpPc = Math.max(0.1, c.gdpPc * (1 + g));
    c.pop *= 1 + (c.gdpPc > 30 ? 0.0004 : 0.0009);

    // محبوبیت و ثبات
    const annualG = g * 12 * 100;
    let target = 50 + (c.wel - IDEAL_WEL[c.govt]) * 2.2 - (c.tax - 28) * 0.8;
    target += clamp((annualG - 2) * 2.5, -15, 15);
    target -= c.atWar.length * 8;
    target -= sc * 0.8; // فشار معیشتی تحریم‌ها
    c.approval = clamp(c.approval + (target - c.approval) * 0.15 + (Math.random() - 0.5) * 2, 0, 100);
    let st = 35 + c.approval * 0.45 + (c.govt === "authoritarian" ? 8 : 0) + (c.govt === "monarchy" ? 6 : 0) + (c.gdpPc > 25 ? 5 : 0);
    c.stability = clamp(c.stability + (st - c.stability) * 0.1, 0, 100);

    // بحران بدهی
    if (c.debt > gdp * 1.5) {
      c.stability = clamp(c.stability - 6, 0, 100); c.approval = clamp(c.approval - 5, 0, 100);
      if (c.debt > gdp * 2.2) {
        // اصلاح مالی خودکار برای جلوگیری از تکرار ورشکستگی
        c.tax = clamp(c.tax + 3, 0, 60); c.wel = Math.max(1, c.wel - 1); c.inf = Math.max(0, c.inf - 0.5);
        c.debt *= 0.5; c.stability = clamp(c.stability - 12, 0, 100);
        if (iso === s.playerIso || Math.random() < 0.08) {
          addNews(s, "econ", `${c.name}: ورشکستگی دولتی! بدهی‌ها بازسازی و بودجهٔ ریاضت‌شده شد.`, iso);
        }
      } else if (iso === s.playerIso || Math.random() < 0.1) {
        addNews(s, "econ", `${c.name}: بحران بدهی — اعتبار بین‌المللی در خطر است.`, iso);
      }
    }

    // انتخابات
    if (c.govt === "democracy" && c.elec > 0) {
      c.elec -= 1;
      if (c.elec === 0) {
        c.elec = 48;
        if (c.approval < 45) {
          c.tax = clamp(30 + (Math.random() * 10 - 5), 10, 50);
          c.wel = clamp(9 + (Math.random() * 6 - 3), 2, 15);
          c.approval = 55; c.stability = clamp(c.stability - 3, 0, 100);
          addNews(s, "pol", `${c.name}: انتخابات برگزار شد — اپوزیسیون پیروز شد و سیاست‌ها تغییر کرد.`, iso);
        } else {
          c.approval = clamp(c.approval + 5, 0, 100);
          addNews(s, "pol", `${c.name}: دولت مستقر در انتخابات پیروز شد.`, iso);
        }
      }
    }

    // کودتا
    if (c.stability < 25 && Math.random() < 0.06) {
      c.govt = "authoritarian"; c.couped = true;
      c.approval = 45; c.stability = 45; c.elec = 0;
      addNews(s, "pol", `${c.name}: کودتا! نظامیان قدرت را در دست گرفتند.`, iso);
      if (iso === s.playerIso) s.gameOver = "coup";
    }
  }

  // ۳) جنگ‌ها
  for (let i = s.wars.length - 1; i >= 0; i--) {
    const w = s.wars[i];
    const A = s.countries[w.a], B = s.countries[w.b];
    if (!A || !B) { s.wars.splice(i, 1); continue; }
    let pA = power(A) * (A.allies.some(x => B.atWar.includes(x)) ? 1.2 : 1);
    let pB = power(B) * 1.1; // مدافع
    const engaged = Math.min(A.army, B.army);
    const casA = engaged * 0.03 * (pB / (pA + pB)) * 2;
    const casB = engaged * 0.03 * (pA / (pA + pB)) * 2;
    A.army = Math.max(0.5, A.army - casA * 0.4);
    B.army = Math.max(0.5, B.army - casB * 0.4);
    w.casA += casA; w.casB += casB; w.months += 1;
    w.score = clamp(w.score + ((pA - pB) / (pA + pB)) * 10 + (Math.random() - 0.5) * 2, -100, 100);
    A.treasury = Math.max(0, A.treasury - gdpB(A) * 0.004);
    B.treasury = Math.max(0, B.treasury - gdpB(B) * 0.004);
    A.stability = clamp(A.stability - 0.4, 0, 100);
    B.stability = clamp(B.stability - 0.4, 0, 100);
    const playerInvolved = w.a === s.playerIso || w.b === s.playerIso;
    if (w.months % 3 === 0 && playerInvolved) {
      addNews(s, "war", `جبههٔ ${A.name}–${B.name}: ${w.casA.toFixed(0)} و ${w.casB.toFixed(0)} هزار تلفات تاکنون. برتری جبهه: ${w.score > 0 ? A.name : B.name}.`);
    }
    // واکنش سازمان ملل به جنگ‌های طولانی (ORG)
    if (w.months === 18) {
      addNews(s, "dip", `مجمع عمومی سازمان ملل با قطعنامه‌ای خواستار توقف جنگ ${A.name}–${B.name} شد.`);
    }
    // تسویهٔ خودکار توسط AI
    const wantPeace =
      (w.score > 60 && w.months > 12) || (w.score < -60 && w.months > 12) ||
      (w.months > 40) || (w.a !== s.playerIso && w.b !== s.playerIso && w.months > 20 && Math.random() < 0.15);
    if (wantPeace) settleWar(s, i, true);
  }

  // ۳٫۵) جنگ‌های AI: جهان زنده است (AIF/WAR)
  aiWars(s);

  // ۴) هوش مصنوعی کشورها
  aiUpdate(s);

  // ۵) رویدادهای تصادفی جهان
  worldEvents(s);

  // ۵٫۵) رویداد تصمیم برای بازیکن (EVT)
  if (!s.pending && Math.random() < 0.09) makeDecision(s);

  // ۶) تاریخچه و پایان بازی
  s.hist.push({ m: s.monthCount, treasury: P.treasury, gdp: gdpB(P), approval: P.approval });
  if (s.hist.length > 240) s.hist.shift();
  if (!s.gameOver && P.stability < 20 && Math.random() < 0.08) {
    s.gameOver = "collapse";
    addNews(s, "pol", "اعتصاب عمومی و فروپاشی نظم — دولت شما سرنگون شد.");
  }
}

function settleWar(s: GameState, idx: number, decisive: boolean) {
  const w = s.wars[idx];
  const A = s.countries[w.a], B = s.countries[w.b];
  s.wars.splice(idx, 1);
  if (!A || !B) return;
  A.atWar = A.atWar.filter(x => x !== w.b);
  B.atWar = B.atWar.filter(x => x !== w.a);
  A.rel[w.b] = -40; B.rel[w.a] = -40;
  const winner = w.score > 0 ? A : B, loser = w.score > 0 ? B : A;
  if (decisive && Math.abs(w.score) > 40) {
    loser.treasury *= 0.6;
    loser.stability = clamp(loser.stability - 8, 0, 100);
    loser.approval = clamp(loser.approval - 6, 0, 100);
    winner.approval = clamp(winner.approval + 10, 0, 100);
    addNews(s, "war", `پایان جنگ ${A.name}–${B.name}: ${winner.name} پیروز شد؛ ${loser.name} غرامت پرداخت می‌کند.`);
  } else {
    addNews(s, "war", `آتش‌بس ${A.name}–${B.name} امضا شد؛ جبهه‌ها بدون برندهٔ قاطع بسته شد.`);
  }
}

// ─── AI کشورها ───
function aiUpdate(s: GameState) {
  for (const iso in s.countries) {
    if (iso === s.playerIso) continue;
    const c = s.countries[iso];
    const gdp = gdpB(c);
    // اصلاح مالیاتی
    if (c.treasury < gdp * 0.008 && c.tax < 48) c.tax += 1.5;
    else if (c.treasury > gdp * 0.09 && c.tax > 14) c.tax -= 1;
    // رفاه در ناآرامی
    if (c.approval < 35 && c.wel < IDEAL_WEL[c.govt] + 4) c.wel = Math.min(15, c.wel + 0.5);
    // بسیج در جنگ
    if (c.atWar.length > 0 && c.treasury > gdp * 0.02) {
      c.army += Math.max(1, c.army * 0.04);
    } else {
      // تهدید همسایهٔ قدرتمند
      for (const o in c.rel) {
        if (c.rel[o] < -50 && s.countries[o] && power(s.countries[o]) > power(c) * 2 && c.treasury > gdp * 0.03) {
          c.army += Math.max(0.5, c.army * 0.02); break;
        }
      }
    }
    // زوال تدریجی روابط به سمت صفر
    for (const o in c.rel) {
      c.rel[o] = c.rel[o] * 0.985;
      if (Math.abs(c.rel[o]) < 3) delete c.rel[o];
    }
  }
  // دیپلماسی AI-AI: گاهی دو کشور دوست توافق تجاری می‌بندند
  if (Math.random() < 0.5) {
    const isos = Object.keys(s.countries);
    const a = isos[Math.floor(Math.random() * isos.length)];
    const b = isos[Math.floor(Math.random() * isos.length)];
    if (a !== b && relGet(s, a, b) > 60 && !s.countries[a].trade.includes(b) && Math.random() < 0.3) {
      s.countries[a].trade.push(b); s.countries[b].trade.push(a);
    }
  }
}

// ─── رویدادهای جهانی تصادفی ───
function worldEvents(s: GameState) {
  const isos = Object.keys(s.countries);
  const n = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < n; i++) {
    const iso = isos[Math.floor(Math.random() * isos.length)];
    const c = s.countries[iso];
    if (!c) continue;
    const gdp = gdpB(c);
    const roll = Math.random();
    if (roll < 0.18) {
      c.stability = clamp(c.stability - 5, 0, 100); c.treasury = Math.max(0, c.treasury - gdp * 0.005);
      addNews(s, "world", `${c.name}: زلزله/سیل — خسارات سنگین به زیرساخت.`, iso);
    } else if (roll < 0.34) {
      c.approval = clamp(c.approval - 4, 0, 100);
      if (iso === s.playerIso || Math.random() < 0.2) addNews(s, "pol", `${c.name}: رسوایی سیاسی، محبوبیت دولت افت کرد.`, iso);
    } else if (roll < 0.5) {
      c.infBoost += 12;
      if (iso === s.playerIso || Math.random() < 0.2) addNews(s, "econ", `${c.name}: جهش فناورانه — رشد تولید ۱۲ ماه تسریع می‌شود.`, iso);
    } else if (roll < 0.62) {
      if (c.approval < 32) { c.stability = clamp(c.stability - 5, 0, 100); addNews(s, "pol", `${c.name}: تظاهرات خیابانی گسترده.`, iso); }
    } else if (roll < 0.7) {
      if (!c.res.includes("OIL") && Math.random() < 0.15) {
        c.res.push("OIL");
        addNews(s, "econ", `${c.name}: کشف ذخیرهٔ جدید نفت!`, iso);
      }
    }
  }
}

// ─── جنگ‌های AI: تنش‌های جهان به جنگ می‌گراید (AIF/WAR) ───
function aiWars(s: GameState) {
  if (s.wars.length >= 6) return;
  if (Math.random() > 0.04) return;
  const isos = Object.keys(s.countries).filter(x => x !== s.playerIso);
  const a = isos[Math.floor(Math.random() * isos.length)];
  const b = isos[Math.floor(Math.random() * isos.length)];
  if (!a || !b || a === b) return;
  const A = s.countries[a], B = s.countries[b];
  if (!A || !B || A.atWar.length > 0 || B.atWar.length > 0) return;
  if (A.nuclearArmed || B.nuclearArmed) return; // بازدارندگی هسته‌ای
  const pa = power(A), pb = power(B);
  const ratio = Math.max(pa, pb) / Math.min(pa, pb);
  if (relGet(s, a, b) < -72 && ratio > 1.35 && A.region === B.region) {
    const atk = pa > pb ? A : B, def = pa > pb ? B : A;
    s.wars.push({ a: atk.iso3, b: def.iso3, score: 0, months: 0, casA: 0, casB: 0 });
    atk.atWar.push(def.iso3); def.atWar.push(atk.iso3);
    atk.rel[def.iso3] = -90; def.rel[atk.iso3] = -90;
    addNews(s, "war", `تنش‌ها به درگیری کشید: ${atk.name} به ${def.name} حمله نظامی کرد!`);
  }
}

// ─── رویدادهای تصمیم بازیکن (EVT) ───
function randomOther(s: GameState, filter?: (c: Country) => boolean): Country | null {
  const arr = Object.values(s.countries).filter(c => c.iso3 !== s.playerIso && (!filter || filter(c)));
  if (!arr.length) return null;
  return arr[Math.floor(Math.random() * arr.length)];
}

function makeDecision(s: GameState) {
  const P = s.countries[s.playerIso];
  if (!P) return;
  const kinds: string[] = ["generalStrike", "corruption", "techOffer"];
  // فقط هم‌منطقه‌هایی که رابطهٔ مشخصی دارند (تنش واقعی، نه هر کشور هم‌قاره)
  const border = randomOther(s, c => c.region === P.region && c.rel[P.iso3] !== undefined && (c.rel[P.iso3] ?? 0) < 30);
  if (border) kinds.push("borderTension", "borderTension");
  const refugee = randomOther(s, c => c.stability < 48);
  if (refugee) kinds.push("refugeeWave");
  if (P.res.some(r => r === "OIL" || r === "GAS" || r === "ORE")) kinds.push("discovery");
  const kind = kinds[Math.floor(Math.random() * kinds.length)];

  let d: Decision;
  switch (kind) {
    case "generalStrike":
      d = {
        id: s.nextId++, kind, title: "اعتصاب سراسری کارگران",
        text: "اتحادیه‌های کارگری خواستار افزایش دستمزد شده‌اند؛ خیابان‌های شهرهای بزرگ پر از معترض است. تصمیم شما؟",
        options: [
          { label: "پذیرش خواسته‌ها", hint: "رفاه +۰٫۵ · محبوبیت +۵ · هزینهٔ ۰٫۸٪ تولید" },
          { label: "سرکوب معترضان", hint: "ثبات +۵ · محبوبیت −۸ · روابط با دموکراسی‌ها بدتر" },
          { label: "مذاکره و وعده", hint: "محبوبیت +۲ · ثبات +۲ · هزینهٔ ۰٫۳٪ تولید" },
        ],
      }; break;
    case "borderTension":
      d = {
        id: s.nextId++, kind, title: `تنش مرزی با ${border!.name}`,
        text: `نیروهای ${border!.name} در مرز مشترک تحرکات نشان می‌دهند؛ رسانه‌های دو کشور فضای جنگی ساخته‌اند. واکنش شما؟`,
        iso: border!.iso3,
        options: [
          { label: "دیپلماسی فعال", hint: "روابط +۸ · هزینهٔ دیپلماتیک" },
          { label: "بسیج نیرو در مرز", hint: "ارتش +۲۰ هزار · روابط −۸ · محبوبیت +۳" },
          { label: "عقب‌نشینی و خویشتنداری", hint: "روابط +۴ · محبوبیت −۵" },
        ],
      }; break;
    case "refugeeWave":
      d = {
        id: s.nextId++, kind, title: `موج پناهندگی از ${refugee!.name}`,
        text: `بحران داخلی ${refugee!.name} موجی از پناهندگان را به مرزهای شما رسانده است؛ جامعهٔ مدنی و احزاب مخالف مواضع متفاوتی دارند.`,
        iso: refugee!.iso3,
        options: [
          { label: "پذیرش پناهندگان", hint: "جمعیت +۰٫۸ میلیون · رفاه +۰٫۳ · محبوبیت −۳" },
          { label: "بستن مرزها", hint: "روابط −۸ · محبوبیت +۲" },
        ],
      }; break;
    case "techOffer":
      d = {
        id: s.nextId++, kind, title: "پیشنهاد انتقال فناوری",
        text: "یک کنسرسیوم بین‌المللی حاضر است بسته‌ای از فناوری‌های پیشرفته را در ازای مبلغی واگذار کند؛ رقبای داخلی اما از «وابستگی» هشدار می‌دهند.",
        options: [
          { label: "خرید امتیاز", hint: "فناوری +۰٫۰۴ · هزینهٔ ۲٪ تولید" },
          { label: "ساخت داخلی", hint: "رشد تسریع‌شدهٔ ۱۲ ماه · هزینهٔ ۱٪ تولید" },
          { label: "رد پیشنهاد", hint: "بدون هزینه؛ اعتماد داخلی +" },
        ],
      }; break;
    case "corruption":
      d = {
        id: s.nextId++, kind, title: "رسوایی فساد در دولت",
        text: "اسنادی از رشوه‌خواری چند وزیر منتشر شده؛ افکار عمومی آشفته است و مطالبهٔ استیضاح بلند است.",
        options: [
          { label: "برکناری وزرا", hint: "محبوبیت +۴ · ثبات −۱" },
          { label: "تحقیقات شفاف", hint: "محبوبیت +۲ · رفاه +۰٫۲ · هزینه" },
          { label: "دفاع از وزرا", hint: "محبوبیت −۴ · ثبات +۱" },
        ],
      }; break;
    default: // discovery
      d = {
        id: s.nextId++, kind, title: "کشف ذخیرهٔ جدید منابع",
        text: "داده‌های اکتشافی از یک میدان بزرگ خبر می‌دهد؛ روش بهره‌برداری موضوع اختلاف دولت و فعالان زیست‌محیطی است.",
        options: [
          { label: "فروش امتیاز به خارجی‌ها", hint: "خزانه +۳٪ تولید · رشد فوری" },
          { label: "توسعهٔ ملی", hint: "رشد تسریع‌شدهٔ ۱۲ ماه · هزینهٔ ۱٪ تولید" },
        ],
      }; break;
  }
  s.pending = d;
}

export function applyDecision(s: GameState, opt: number): void {
  const d = s.pending;
  if (!d) return;
  const P = s.countries[s.playerIso];
  if (!P) { s.pending = null; return; }
  const gdp = gdpB(P);
  const T = s.countries[d.iso ?? ""];
  switch (d.kind) {
    case "generalStrike":
      if (opt === 0) { P.wel = Math.min(15, P.wel + 0.5); P.treasury = Math.max(0, P.treasury - gdp * 0.008); P.approval = clamp(P.approval + 5, 0, 100); addNews(s, "pol", "دولت خواسته‌های کارگری را پذیرفت؛ اعتصاب پایان یافت."); }
      else if (opt === 1) {
        P.stability = clamp(P.stability + 5, 0, 100); P.approval = clamp(P.approval - 8, 0, 100);
        for (const iso in s.countries) { const c = s.countries[iso]; if (c.govt === "democracy" && c !== P) c.rel[P.iso3] = clamp((c.rel[P.iso3] ?? 0) - 4, -100, 100); }
        addNews(s, "pol", "سرکوب اعتراضات کارگری؛ بازداشت‌های گسترده گزارش شده است.");
      }
      else { P.treasury = Math.max(0, P.treasury - gdp * 0.003); P.approval = clamp(P.approval + 2, 0, 100); P.stability = clamp(P.stability + 2, 0, 100); addNews(s, "pol", "مذاکرات با اتحادیه‌ها به توافق مقدماتی رسید."); }
      break;
    case "borderTension":
      if (T) {
        if (opt === 0) { const v = clamp((P.rel[T.iso3] ?? 0) + 8, -100, 100); P.rel[T.iso3] = v; T.rel[P.iso3] = v; P.treasury = Math.max(0, P.treasury - gdp * 0.001); addNews(s, "dip", `تنش مرزی با ${T.name} با دیپلماسی فروکش کرد.`); }
        else if (opt === 1) { P.army += 20; const v = clamp((P.rel[T.iso3] ?? 0) - 8, -100, 100); P.rel[T.iso3] = v; T.rel[P.iso3] = v; P.approval = clamp(P.approval + 3, 0, 100); addNews(s, "war", `بسیج مرزی انجام شد؛ ارتش +۲۰ هزار. ${T.name} اعتراض کرد.`); }
        else { const v = clamp((P.rel[T.iso3] ?? 0) + 4, -100, 100); P.rel[T.iso3] = v; T.rel[P.iso3] = v; P.approval = clamp(P.approval - 5, 0, 100); addNews(s, "dip", `عقب‌نشینی از مرز ${T.name}؛ منتقدان آن را ذلت می‌خوانند.`); }
      }
      break;
    case "refugeeWave":
      if (T) {
        if (opt === 0) { P.pop += 0.8; P.wel = Math.min(15, P.wel + 0.3); P.approval = clamp(P.approval - 3, 0, 100); const v = clamp((P.rel[T.iso3] ?? 0) + 12, -100, 100); P.rel[T.iso3] = v; T.rel[P.iso3] = v; addNews(s, "world", `پناهندگان ${T.name} پذیرفته شدند؛ فشار خدمات عمومی افزایش یافت.`); }
        else { const v = clamp((P.rel[T.iso3] ?? 0) - 8, -100, 100); P.rel[T.iso3] = v; T.rel[P.iso3] = v; P.approval = clamp(P.approval + 2, 0, 100); addNews(s, "world", `مرزها در برابر موج پناهندگی بسته شد.`); }
      }
      break;
    case "techOffer":
      if (opt === 0) { P.treasury = Math.max(0, P.treasury - gdp * 0.02); P.tech = Math.min(3, P.tech + 0.04); addNews(s, "econ", "قرارداد انتقال فناوری امضا شد؛ سطح فناوری +۰٫۰۴."); }
      else if (opt === 1) { P.treasury = Math.max(0, P.treasury - gdp * 0.01); P.infBoost += 12; addNews(s, "econ", "مسیر بومی‌سازی فناوری انتخاب شد؛ رشد ۱۲ ماه تسریع می‌شود."); }
      else { P.approval = clamp(P.approval + 1, 0, 100); addNews(s, "econ", "پیشنهاد انتقال فناوری رد شد؛ بخش داخلی حمایت شد."); }
      break;
    case "corruption":
      if (opt === 0) { P.approval = clamp(P.approval + 4, 0, 100); P.stability = clamp(P.stability - 1, 0, 100); addNews(s, "pol", "وزرای متهم از دولت کنار رفتند."); }
      else if (opt === 1) { P.treasury = Math.max(0, P.treasury - gdp * 0.002); P.approval = clamp(P.approval + 2, 0, 100); P.wel = Math.min(15, P.wel + 0.2); addNews(s, "pol", "شورای شفافیت تشکیل شد؛ بخشی از اموال بازگشت."); }
      else { P.approval = clamp(P.approval - 4, 0, 100); P.stability = clamp(P.stability + 1, 0, 100); addNews(s, "pol", "دولت از وزران دفاع کرد؛ اعتماد عمومی کاهش یافت."); }
      break;
    case "discovery":
      if (opt === 0) { P.treasury += gdp * 0.03; addNews(s, "econ", "امتیاز میدان جدید به کنسرسیوم خارجی فروخته شد؛ درآمد فوری به خزانه واریز شد."); }
      else { P.treasury = Math.max(0, P.treasury - gdp * 0.01); P.infBoost += 12; addNews(s, "econ", "توسعهٔ ملی میدان جدید آغاز شد؛ ۱۲ ماه رشد تسریع‌شده."); }
      break;
  }
  s.pending = null;
}

// ─── اقدامات بازیکن ───
export const Actions = {
  setSpeed(s: GameState, v: 0 | 1 | 2 | 3) { s.speed = v; },
  setTax(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.tax = clamp(v, 0, 60); },
  setWel(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.wel = clamp(v, 0, 15); },
  setInf(s: GameState, v: number) { const p = s.countries[s.playerIso]; if (p) p.inf = clamp(v, 0, 10); },
  select(s: GameState, iso: string | null) { s.sel = iso; },
  setMapMode(s: GameState, m: "political" | "relations") { s.mapMode = m; },

  recruit(s: GameState, k: number): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const cost = k * 0.08;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost; p.army += k;
    addNews(s, "war", `${k.toLocaleString("fa")} نیروی جدید به ارتش پیوستند.`);
    return null;
  },
  modernize(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    if (p.tech >= 3) return "سطح فناوری در سقف است";
    const cost = gdpB(p) * 0.012;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost; p.tech = Math.min(3, p.tech + 0.05);
    addNews(s, "war", "برنامهٔ نوسازی تسلیحاتی آغاز شد (+۰٫۰۵ فناوری نظامی).");
    return null;
  },
  investInfra(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    const cost = gdpB(p) * 0.02;
    if (p.treasury < cost) return "خزانه کافی نیست";
    if (p.infBoost > 0) return "پروژهٔ زیرساختی قبلی هنوز فعال است";
    p.treasury -= cost; p.infBoost = 24;
    addNews(s, "econ", "پروژهٔ ملی زیرساخت آغاز شد — ۲۴ ماه رشد تسریع‌شده.");
    return null;
  },
  improveRel(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    const cost = gdpB(p) * 0.0015;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    const cur = p.rel[iso] ?? 0;
    const nv = clamp(cur + 10, -100, 100);
    p.rel[iso] = nv; t.rel[s.playerIso] = nv;
    addNews(s, "dip", `دیپلماسی فعال: روابط با ${t.name} بهبود یافت.`);
    return null;
  },
  tradeDeal(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    if (p.trade.includes(iso)) return "توافق تجاری از قبل برقرار است";
    if (relGet(s, s.playerIso, iso) < 40) return "روابط حداقل ۴۰+ لازم است";
    p.trade.push(iso); t.trade.push(s.playerIso);
    addNews(s, "dip", `توافق تجاری با ${t.name} امضا شد — رشد هر دو طرف تسریع می‌شود.`);
    return null;
  },
  alliance(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    if (p.allies.includes(iso)) return "پیمان از قبل برقرار است";
    if (relGet(s, s.playerIso, iso) < 75) return "روابط حداقل ۷۵+ لازم است";
    p.allies.push(iso); t.allies.push(s.playerIso);
    p.rel[iso] = 90; t.rel[s.playerIso] = 90;
    addNews(s, "dip", `پیمان اتحاد با ${t.name} امضا شد!`);
    return null;
  },
  declareWar(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    if (p.atWar.includes(iso)) return "قبلاً در جنگ هستید";
    if (t.nuclearArmed && !p.nuclearArmed) return "بازدارندگی هسته‌ای: حمله به قدرت هسته‌ای خودکشی است";
    s.wars.push({ a: s.playerIso, b: iso, score: 0, months: 0, casA: 0, casB: 0 });
    p.atWar.push(iso); t.atWar.push(s.playerIso);
    p.rel[iso] = -100; t.rel[s.playerIso] = -100;
    // محکومیت سازمان ملل و دموکراسی‌ها (ORG)
    let condemned = 0;
    for (const o in s.countries) {
      const c = s.countries[o];
      if (c !== p && c !== t && c.govt === "democracy") { c.rel[p.iso3] = clamp((c.rel[p.iso3] ?? 0) - 6, -100, 100); condemned++; }
    }
    addNews(s, "dip", `سازمان ملل حمله به ${t.name} را محکوم کرد (${condemned} دموکراسی روابط سردتر شد).`);
    // متحدین هدف وارد جنگ نمی‌شوند اما روابط سرد می‌شود
    p.approval = clamp(p.approval + (relGet(s, s.playerIso, iso) < -70 ? 4 : -6), 0, 100);
    addNews(s, "war", `اعلان جنگ! ${p.name} به ${t.name} حمله کرد.`);
    return null;
  },
  offerPeace(s: GameState, iso: string): string | null {
    const idx = s.wars.findIndex(w => (w.a === s.playerIso && w.b === iso) || (w.b === s.playerIso && w.a === iso));
    if (idx < 0) return "جنگی یافت نشد";
    const w = s.wars[idx];
    const myScore = w.a === s.playerIso ? w.score : -w.score;
    const accept = myScore < -20 || w.months > 12 || Math.random() < 0.4;
    if (accept) { settleWar(s, idx, false); addNews(s, "war", "پیشنهاد صلح پذیرفته شد — جنگ پایان یافت."); return null; }
    addNews(s, "war", "پیشنهاد صلح رد شد — دشمن جنگ را ادامه می‌دهد.");
    return null;
  },

  // برنامهٔ هسته‌ای (MIL): پیشرفت پله‌ای؛ تسلیح کامل = بازدارندگی + تحریم احتمالی
  nuclearStep(s: GameState): string | null {
    const p = s.countries[s.playerIso]; if (!p) return null;
    if (p.nuclearArmed) return "برنامهٔ هسته‌ای تکمیل شده است";
    const cost = gdpB(p) * 0.02;
    if (p.treasury < cost) return "خزانه کافی نیست";
    p.treasury -= cost;
    const before = p.nuclear;
    p.nuclear = clamp(p.nuclear + 6 + Math.random() * 3, 0, 100);
    if (before < 50 && p.nuclear >= 50) {
      addNews(s, "war", "آزمایش‌های زیرساختی برنامهٔ هسته‌ای افشا شد؛ آژانس بین‌المللی هشدار داد.");
    }
    if (p.nuclear >= 100) {
      p.nuclear = 100; p.nuclearArmed = true;
      addNews(s, "war", "🧨 FIRST STRIKE CAPABILITY: کشور شما رسماً قدرت هسته‌ای شد!");
      let newSanctions = 0;
      for (const iso in s.countries) {
        const c = s.countries[iso];
        if (c === p) continue;
        // فقط کشورهایی که نظر مشخصی دارند یا دموکراسی‌های حساس به عدم‌گسترش هسته‌ای واکنش نشان می‌دهند
        const hasOpinion = c.rel[p.iso3] !== undefined;
        if (hasOpinion || c.govt === "democracy") {
          c.rel[p.iso3] = clamp((c.rel[p.iso3] ?? 0) - 25, -100, 100);
          if ((c.rel[p.iso3] ?? 0) < 10 && Math.random() < 0.6 && !p.sanctionedBy.includes(iso)) {
            p.sanctionedBy.push(iso); newSanctions++;
          }
        }
      }
      if (newSanctions > 0) addNews(s, "dip", `موج تحریم‌های جدید: ${newSanctions} کشور علیه برنامهٔ هسته‌ای شما تحریم اعمال کرد.`);
    } else {
      addNews(s, "war", `پیشبرد برنامهٔ هسته‌ای: پیشرفت به ${p.nuclear.toFixed(0)}٪ رسید.`);
    }
    return null;
  },

  // تحریم / لغو تحریم (DIP)
  sanction(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    if (t.sanctionedBy.includes(p.iso3)) return "قبلاً تحریم کرده‌اید";
    if (p.trade.includes(iso)) return "ابتدا توافق تجاری را لغو کنید";
    if (p.allies.includes(iso)) return "تحریم متحد ممکن نیست";
    t.sanctionedBy.push(p.iso3);
    p.rel[iso] = clamp((p.rel[iso] ?? 0) - 15, -100, 100);
    t.rel[s.playerIso] = clamp((t.rel[s.playerIso] ?? 0) - 15, -100, 100);
    addNews(s, "dip", `${p.name} علیه ${t.name} تحریم‌های اقتصادی اعمال کرد.`);
    return null;
  },
  liftSanction(s: GameState, iso: string): string | null {
    const p = s.countries[s.playerIso]; const t = s.countries[iso];
    if (!p || !t) return null;
    const i = t.sanctionedBy.indexOf(p.iso3);
    if (i < 0) return "تحریمی در کار نیست";
    t.sanctionedBy.splice(i, 1);
    p.rel[iso] = clamp((p.rel[iso] ?? 0) + 8, -100, 100);
    t.rel[s.playerIso] = clamp((t.rel[s.playerIso] ?? 0) + 8, -100, 100);
    addNews(s, "dip", `تحریم‌ها علیه ${t.name} لغو شد؛ گشایش دیپلماتیک.`);
    return null;
  },
};

// ─── رتبه‌بندی و امتیاز قدرت ───
export function gdpRank(s: GameState, iso: string): number {
  const arr = Object.values(s.countries).sort((a, b) => gdpB(b) - gdpB(a));
  return arr.findIndex(c => c.iso3 === iso) + 1;
}
export function milRank(s: GameState, iso: string): number {
  const arr = Object.values(s.countries).sort((a, b) => power(b) - power(a));
  return arr.findIndex(c => c.iso3 === iso) + 1;
}
export function difficulty(c: Country): number {
  // ۱ = آسان (ابرقدرت‌ها) … ۵ = بسیار سخت
  const gdp = gdpB(c);
  let sc = 0;
  if (gdp > 5000) sc = 1; else if (gdp > 1000) sc = 2; else if (gdp > 200) sc = 3; else if (gdp > 30) sc = 4; else sc = 5;
  if (c.res.length >= 3) sc = Math.max(1, sc - 1);
  if (c.stability < 40) sc = Math.min(5, sc + 1);
  return sc;
}
