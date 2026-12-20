// ─── ماژول بازار و تجارت (WBS: MKT/TRD — ۳۱۲ وظیفه) ────────────────────
import type { GameState, Country, CommodityKey, MarketHist, Candle, Negotiation, Treaty } from "./types";
import { COMMODITIES } from "./types";
import { CHOKEPOINTS } from "./data2";
import { clamp, gdpB } from "./economy";
import { nextRand } from "./rng";

export const MKT_BOUNDS: Record<CommodityKey, [number, number]> = {
  oil: [22, 240], gas: [15, 180], food: [55, 260], ore: [45, 240], tech: [60, 320], gold: [900, 4200],
};
export const MKT_VOL: Record<CommodityKey, number> = { oil: 0.09, gas: 0.1, food: 0.06, ore: 0.06, tech: 0.07, gold: 0.05 };

export function mkInitHist(market: Record<CommodityKey, number>, rng: () => number): MarketHist {
  const h = {} as MarketHist;
  for (const k of COMMODITIES) {
    const arr: Candle[] = [];
    let p = market[k];
    for (let i = 0; i < 36; i++) {
      const o = p;
      let c = p, hi = p, lo = p;
      for (let j = 0; j < 4; j++) { c *= 1 + (rng() - 0.5) * MKT_VOL[k] * 0.5; hi = Math.max(hi, c); lo = Math.min(lo, c); }
      arr.push({ o, h: hi, l: lo, c, v: 40 + rng() * 60 });
      p = c;
    }
    h[k] = arr;
  }
  return h;
}

// ─── عرضه/تقاضای کشور (MKT-FE03) ───
export function supplyOf(s: GameState, c: Country, k: CommodityKey): number {
  const out = (c as Country & { oilOut?: number }).oilOut;
  const foodSec = (c as Country & { foodSec?: number }).foodSec;
  switch (k) {
    case "oil": return (c.res.includes("OIL") ? (out ?? 1.5) : 0) * (c.atWar.length ? 0.85 : 1);
    case "gas": return c.res.includes("GAS") ? 1.6 * (c.atWar.length ? 0.8 : 1) : 0;
    case "food": return foodSec !== undefined ? (foodSec / 100) * c.pop * 0.22 : c.pop * 0.12;
    case "ore": return c.res.includes("ORE") ? 1.3 : 0.08;
    case "tech": return c.res.includes("TECH") || c.res.includes("FIN") ? (c.gdpPc > 25 ? 1.5 : 0.6) : 0.1;
    case "gold": return c.deposits.gold > 0 ? 0.25 : 0.02;
    default: return 0.05;
  }
}
export function demandOf(s: GameState, c: Country, k: CommodityKey): number {
  const base = c.pop * (0.006 + gdpB(c) * 0.00004);
  switch (k) {
    case "oil": return base * 1.6;
    case "gas": return base * 1.1;
    case "food": return c.pop * 0.5;
    case "ore": return ((c.sectors.chains["STEEL"] ?? 20) / 100) * c.pop * 0.01;
    case "tech": return ((c.sectors.chains["HI_TECH"] ?? 20) / 100) * base * 2;
    case "gold": return 0.05 + c.macro.fxReserves * 0.0002 + gdpB(c) * 0.00001;
    default: return base;
  }
}

// ─── قیمت‌های مرجع و لنگر (MKT-FE01) ───
export const MKT_ANCHOR: Record<CommodityKey, number> = { oil: 80, gas: 75, food: 100, ore: 100, tech: 120, gold: 2050 };

// ─── کالیبراسیون اولیهٔ بازار: نسبت تقاضا/عرضهٔ جهان در سناریوی ۲۰۲۵ (MKT-FE01/04) ───
export function computeCalibration(s: GameState): Record<CommodityKey, number> {
  const cal = {} as Record<CommodityKey, number>;
  for (const k of COMMODITIES) {
    let S = 0, D = 0;
    for (const iso in s.countries) { S += supplyOf(s, s.countries[iso], k); D += demandOf(s, s.countries[iso], k); }
    cal[k] = Math.max(0.05, D / Math.max(S, 0.05));
  }
  return cal;
}

// ─── پاک‌سازی ماهانهٔ بازار (MKT-FE04/08/09/10) ───
export function marketMonthly(s: GameState): void {
  // گلوگاه‌ها: اختلال تصادفی/جنگی (LOG-FE08/11)
  let oilDisrupt = 0;
  for (const cp of CHOKEPOINTS) {
    const ctrl = s.countries[cp.controller];
    if (cp.status === "open" && nextRand(s) < 0.012 + (ctrl && ctrl.atWar.length ? 0.05 : 0) + (ctrl && ctrl.stability < 35 ? 0.02 : 0)) {
      cp.status = "disrupted"; cp.disruptor = ctrl && ctrl.atWar.length ? ctrl.iso3 : undefined;
      const dur = 2 + Math.floor(nextRand(s) * 5);
      (cp as typeof cp & { until?: number }).until = s.monthCount + dur;
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "world", text: `⚠ اختلال در ${cp.name}! مسیر تجاری تا ${dur} ماه مختل شد.` });
    } else if (cp.status !== "open" && s.monthCount > ((cp as typeof cp & { until?: number }).until ?? 0)) {
      cp.status = "open";
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "world", text: `${cp.name} دوباره برای ترافیک دریایی باز شد.` });
    }
    if (cp.status !== "open") {
      const adapt = Math.min(0.65, ((cp as typeof cp & { adapt?: number }).adapt ?? 0));
      (cp as typeof cp & { adapt?: number }).adapt = adapt + 0.12; // ماه‌به‌ماس مسیر جایگزین
      oilDisrupt += cp.oilShare * (1 - adapt);
    } else (cp as typeof cp & { adapt?: number }).adapt = 0;
  }
  for (const k of COMMODITIES) {
    let S = 0, D = 0;
    for (const iso in s.countries) {
      const c = s.countries[iso];
      let sm = supplyOf(s, c, k), dm = demandOf(s, c, k);
      // جنگ/تحریم/بلوکاژ عرضه را می‌کاهد
      const blocked = c.atWar.some(e => { const w = s.wars.find(x => (x.a === c.iso3 && x.b === e) || (x.b === c.iso3 && x.a === e)); return w?.blockade; });
      if (blocked) sm *= 0.55;
      if (c.sanctionedBy.length) sm *= Math.max(0.35, 1 - 0.12 * c.sanctionedBy.length);
      S += sm; D += dm;
    }
    // شوک گلوگاه برای نفت/گاز (MKT-FE16)
    if ((k === "oil" || k === "gas") && oilDisrupt > 0) { D *= 1 + oilDisrupt * 0.55; S *= 1 - oilDisrupt * 0.22; }
    // کشش قیمتی عرضه/تقاضا (MKT-FE05/15): قیمت بالا تولید می‌آورد و مصرف را جایگزین می‌کند → تعادل بلندمدت
    const prev = s.market[k];
    const pr = prev / MKT_ANCHOR[k];
    const Se = S * (1 + clamp((pr - 1) * 0.8, -0.35, 1.8));
    const De = D * (1 - clamp((pr - 1) * 0.45, -0.35, 0.6));
    // کشف قیمت: نسبت به کالیبراسیون مبنا + کشش به سمت قیمت مرجع (ضد-پین‌شدن به سقف)
    const ratio = (De / Math.max(Se, 0.05)) / (s.mktCal?.[k] || 1);
    const excess = ratio - 1;
    let price = prev * (1 + clamp(excess * 0.1, -0.06, 0.06)) + (MKT_ANCHOR[k] - prev) * 0.06 + (nextRand(s) - 0.5) * MKT_VOL[k] * 0.5;
    price = clamp(price, MKT_BOUNDS[k][0], MKT_BOUNDS[k][1]);
    const vol = Math.min(S, D);
    // کندل OHLC از ۴ زیرگام (MKT-FE08)
    let hi = prev, lo = prev, cur = prev;
    for (let i = 0; i < 4; i++) { cur += (price - cur) * 0.3 + (nextRand(s) - 0.5) * MKT_VOL[k] * 0.4; hi = Math.max(hi, cur); lo = Math.min(lo, cur); }
    const arr = s.mktHist[k];
    arr.push({ o: prev, h: Math.max(hi, price), l: Math.min(lo, price), c: price, v: vol * 10 });
    if (arr.length > 84) arr.shift();
    s.market[k] = price;
    s.mktVolume[k] = vol * 10;
    // دفتر تراکنش‌های بازار (MKT-FE06)
    s.mktLedger.push({ id: s.nextId++, day: s.day, k, price: +price.toFixed(1), vol: +vol.toFixed(0) });
    if (s.mktLedger.length > 120) s.mktLedger.splice(0, s.mktLedger.length - 120);
    if (Math.abs(price - prev) / prev > 0.09 && (k === "oil" || k === "food")) {
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "econ", text: `جهش بازار: قیمت ${k === "oil" ? "نفت" : "سبد غذا"} به ${price.toFixed(0)} رسید ${price > prev ? "▲" : "▼"}` });
      if (s.news.length > 150) s.news.pop();
    }
  }
}

// ─── قیمت داخلی کشور (MKT-FE15/02) ───
export function domesticPrice(s: GameState, c: Country, k: CommodityKey): number {
  let t = 1;
  for (const tr of s.treaties) if (tr.kind === "trade" && tr.parties.includes(c.iso3) && !tr.broken) t -= tr.tariff / 200;
  const blocked = c.atWar.some(e => { const w = s.wars.find(x => (x.a === c.iso3 && x.b === e) || (x.b === c.iso3 && x.a === e)); return w?.blockade === 2; });
  return s.market[k] * clamp(1.08 - t + (blocked ? 0.22 : 0) + c.sanctionedBy.length * 0.03 + c.macro.inflation * 0.002, 0.9, 2.2);
}

// ─── ارزیابی پیشنهاد تجاری توسط AI (TRD-FE02) ───
export function evaluateOffer(s: GameState, from: Country, to: Country, n: Negotiation): { ok: boolean; msg: string } {
  // منافع طرف مقابل: کاهش تعرفهٔ ما به سود آن‌ها، حجم تجارت، وام، فناوری
  const rel = to.rel[from.iso3] ?? 0;
  const theirGain = n.ourTariffCut * 0.9 + n.theirVolume * 0.25 + n.loan * 0.06 + (n.techAccess && to.tech < 2.5 ? 8 : 0);
  const theirCost = n.theirTariffCut * 1.15 + n.ourVolume * 0.18;
  const net = theirGain - theirCost;
  const trust = 35 + rel * 0.4 + (s.treaties.some(t => t.parties.includes(to.iso3) && t.parties.includes(from.iso3) && !t.broken) ? 12 : 0) - from.pol.corruption * 0.25 + n.theirTrust;
  const threshold = 18 - (to.govt === "democracy" ? 3 : 0) + (to.sanctionedBy.includes(from.iso3) ? 55 : 0) + (to.atWar.includes(from.iso3) ? 200 : 0);
  if (net + (trust - 40) * 0.3 >= threshold) return { ok: true, msg: "پذیرفت! توافق تجاری امضا می‌شود." };
  if (n.round >= n.maxRounds) return { ok: false, msg: "مذاکره شکست خورد؛ اعتماد دو طرف فرسوده شد." };
  return { ok: false, msg: "پیشنهاد را کامل نمی‌دانیم؛ ضدپیشنهاد دادیم." };
}

export function aiCounteroffer(n: Negotiation): void {
  // ضدپیشنهاد: کمتر بده، بیشتر بگیر
  n.theirTariffCut = Math.max(0, n.theirTariffCut - 1.5);
  n.ourTariffCut = Math.min(10, n.ourTariffCut + 1);
  n.ourVolume = Math.max(2, n.ourVolume * 0.85);
  n.theirVolume = Math.min(60, n.theirVolume * 1.2 + 2);
  if (n.loan > 0) n.loan *= 0.7;
  n.theirTrust -= 4;
}

// ─── نتیجهٔ موفق مذاکره → معاهدهٔ تجاری (TRD-FE03/06) ───
export function concludeTrade(s: GameState, n: Negotiation): void {
  const p = s.countries[s.playerIso], t = s.countries[n.iso];
  if (!p || !t) return;
  s.treaties.push({
    id: s.nextId++, kind: "trade", parties: [s.playerIso, n.iso],
    months: 0, duration: 60, tariff: Math.round((10 - n.ourTariffCut) * 10) / 10, compliance: 85,
  });
  if (!p.trade.includes(n.iso)) p.trade.push(n.iso);
  if (!t.trade.includes(s.playerIso)) t.trade.push(s.playerIso);
  if (n.loan > 0) { p.treasury -= n.loan; t.treasury += n.loan; t.debt += 0; }
  s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `توافق تجاری با ${t.name} امضا شد — تعرفهٔ ${ (10 - n.ourTariffCut).toFixed(1) }٪، تجارت هدف ${n.ourVolume.toFixed(0)} میلیارد $.` });
}

// ─── ماهانه: سرنوشت مذاکره‌های فعال و پایبندی معاهدات (TRD-FE05/DIP-FE05) ───
export function tradeMonthly(s: GameState): void {
  // مذاکره‌های AI-AI کوتاه
  if (nextRand(s) < 0.35) {
    const isos = Object.keys(s.countries);
    const a = s.countries[isos[Math.floor(nextRand(s) * isos.length)]];
    const b = s.countries[isos[Math.floor(nextRand(s) * isos.length)]];
    if (a && b && a.iso3 !== b.iso3 && !a.trade.includes(b.iso3) && (b.rel[a.iso3] ?? 0) > 55 && nextRand(s) < 0.35) {
      a.trade.push(b.iso3); b.trade.push(a.iso3);
      s.treaties.push({ id: s.nextId++, kind: "trade", parties: [a.iso3, b.iso3], months: 0, duration: 60, tariff: 4, compliance: 80 });
      if (nextRand(s) < 0.15) s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `${a.name} و ${b.name} توافق تجاری امضا کردند.` });
    }
  }
  // پایبندی و انقضا
  for (let i = s.treaties.length - 1; i >= 0; i--) {
    const t = s.treaties[i];
    t.months += 1;
    const A = s.countries[t.parties[0]], B = s.countries[t.parties[1]];
    if (!A || !B) { s.treaties.splice(i, 1); continue; }
    // جنگ بین اعضا = شکست معاهده
    if (A.atWar.includes(B.iso3)) {
      t.broken = true;
      s.treaties.splice(i, 1);
      A.trade = A.trade.filter(x => x !== B.iso3); B.trade = B.trade.filter(x => x !== A.iso3);
      continue;
    }
    if (t.duration > 0 && t.months > t.duration && nextRand(s) < 0.5) {
      if ((A.rel[B.iso3] ?? 0) > 45 && (B.rel[A.iso3] ?? 0) > 45) t.months = 0; // تمدید
      else {
        s.treaties.splice(i, 1);
        A.trade = A.trade.filter(x => x !== B.iso3); B.trade = B.trade.filter(x => x !== A.iso3);
        if (t.parties.includes(s.playerIso)) s.news.unshift({ id: s.nextId++, day: s.day, cat: "dip", text: `معاهدهٔ تجاری با ${s.countries[t.parties.find(x => x !== s.playerIso) ?? ""]?.name ?? "?"} به پایان رسید و تمدید نشد.` });
      }
    }
  }
}
