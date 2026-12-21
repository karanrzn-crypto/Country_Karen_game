// ─── MKT: بازارهای کالا — ۱۹ ویژگی WBS M2 (TK002..TK006) ─────────────────
import type { Country, GameState, CommodityKey } from "../types";
import { COMMODITIES } from "../types";
import type { Intention, ClearingResult, Transaction, FeedSection } from "./types";
import { clamp, addNewsOnce } from "../economy";
import { nextRand } from "../rng";

// ═══ TK001 data-model: ثبت کالاها و قیمت مرجع (MKT-FE01) ═══
export const MKT_GOODS: { key: CommodityKey; nameFa: string; unitFa: string; ref: number; bounds: [number, number] }[] = [
  { key: "oil", nameFa: "نفت", unitFa: "بشکه", ref: 80, bounds: [15, 400] },
  { key: "gas", nameFa: "گاز طبیعی", unitFa: "MMBtu", ref: 4.2, bounds: [0.8, 40] },
  { key: "food", nameFa: "سبد غذا", unitFa: "تن معادل", ref: 100, bounds: [40, 450] },
  { key: "ore", nameFa: "کانهٔ فلزی", unitFa: "تن", ref: 100, bounds: [35, 400] },
  { key: "tech", nameFa: "فناوری", unitFa: "واحد", ref: 120, bounds: [50, 500] },
  { key: "gold", nameFa: "طلا", unitFa: "انس", ref: 2050, bounds: [900, 6000] },
];

// ═══ TK002 — مکانیک هسته: عرضه/تقاضا → تسویه → OHLC ═══
// MKT-FE03: ثبت نیت‌های عرضه/تقاضا (کشورها بر اساس مازاد/کمبود)
// ⚠ تک‌نویسندهٔ کندل: این ماژول یگانه نویسندهٔ s.mktHist پس از شروع بازی است (ISS-MKT-FE08-1).
export function collectIntentions(s: GameState): Intention[] {
  const out: Intention[] = [];
  for (const iso in s.countries) {
    const c = s.countries[iso];
    const sim = c.sim; if (!sim) continue;
    // TRD-FE06 (دوطرفه): صادرات متعهد و واردات قراردادی، نیت نقدی را کم می‌کند
    // (تعهدات ماه قبل معتبرند چون قراردادها پس از بازارِ همان ماه تسویه می‌شوند — پنجرهٔ ۱ ماهه)
    const committed = sim.committedExports && s.monthCount - sim.committedExports.month <= 1 ? sim.committedExports.qty : undefined;
    const contracted = sim.contractImports && s.monthCount - sim.contractImports.month <= 1 ? sim.contractImports.qty : undefined;
    for (const k of COMMODITIES) {
      const price = s.market[k];
      let surplus = 0;
      if (k === "oil") surplus = (sim.ops.oil?.output ?? 0) * 10 - c.pop * 0.05;
      else if (k === "gas") surplus = (sim.ops.gas?.output ?? 0) * 9 - c.pop * 0.04;
      else if (k === "ore") surplus = (sim.ops.ore?.output ?? 0) * 8 - c.pop * 0.05;
      else if (k === "food") surplus = (sim.foodSec.selfSufficiency - 100) / 100 * c.pop * 0.5;
      else if (k === "tech") surplus = c.tec.lv.inf * 6 - 4 - c.pop * 0.012;
      else if (k === "gold") surplus = (sim.gold.production ?? 0) * 0.02 - c.pop * 0.006 - (c.macro.fxReserves > 250 ? 0.4 : 0); // ISS-MKT-FE08-4: بانک‌های مرکزی/جواهر تقاضای طلا
      surplus -= committed?.[k] ?? 0;         // کالای تحویل‌شدهٔ قراردادی دیگر در بازار نقد عرضه نمی‌شود
      surplus += contracted?.[k] ?? 0;         // واردکنندهٔ قراردادی دیگر در بازار نقد نمی‌خرد
      // RES-FE10: عرضهٔ ثانویهٔ بازیافتی کمبود را می‌پوشاند
      surplus += (sim.secondarySupply?.[k] ?? 0) * c.pop * 0.045;
      surplus *= clamp(1 - c.sanctionedBy.length * 0.13, 0.15, 1);
      if (surplus > 0.05) out.push({ iso, good: k, side: "ask", qty: clamp(surplus, 0.05, 60), limitPrice: price * (0.9 + nextRand(s) * 0.12) });
      else if (surplus < -0.05) out.push({ iso, good: k, side: "bid", qty: clamp(-surplus, 0.05, 60), limitPrice: price * (1.02 + nextRand(s) * 0.12) });
    }
  }
  return out;
}

// MKT-FE04/05: تسویه و کشف قیمت — حراج هم‌زمان (uniform price double auction)
export function clearMarket(s: GameState, good: CommodityKey, intents: Intention[]): ClearingResult {
  const asks = intents.filter(i => i.good === good && i.side === "ask").sort((a, b) => a.limitPrice - b.limitPrice);
  const bids = intents.filter(i => i.good === good && i.side === "bid").sort((a, b) => b.limitPrice - a.limitPrice);
  let cleared = 0, i = 0, j = 0;
  const last = s.market[good];
  while (i < asks.length && j < bids.length && asks[i].limitPrice <= bids[j].limitPrice) {
    const q = Math.min(asks[i].qty, bids[j].qty);
    cleared += q;
    asks[i].qty -= q; bids[j].qty -= q;
    if (asks[i].qty <= 0.001) i++;
    if (bids[j].qty <= 0.001) j++;
  }
  // قیمت تعادلی: عرضه/تقاضای ناموفق + عمق
  const unfilledAsk = asks.slice(i).reduce((a, x) => a + x.qty, 0);
  const unfilledBid = bids.slice(j).reduce((a, x) => a + x.qty, 0);
  const imb = (unfilledBid - unfilledAsk) / Math.max(1, unfilledBid + unfilledAsk);
  const depth = clamp(cleared / Math.max(1, cleared + unfilledAsk + unfilledBid), 0.05, 1);
  let newPrice = last * (1 + imb * 0.045 * (1.35 - depth));
  newPrice = clamp(newPrice, MKT_GOODS.find(g => g.key === good)!.bounds[0], MKT_GOODS.find(g => g.key === good)!.bounds[1]);
  const spread = asks.length && bids.length ? clamp((bids[0].limitPrice - asks[0].limitPrice) / Math.max(0.01, last) * 100, 0.1, 25) : 5;
  return { good, cleared, avgPrice: newPrice, spread, unfilled: unfilledAsk + unfilledBid };
}

// MKT-FE08: OHLC از معاملات اجراشده
// نکتهٔ semantics (ISS-MKT-FE08-3): در حراش قیمت یکنواخت، همهٔ معاملات ماه با قیمت تعادلی مهر می‌خورند؛
// بنابراین wick کندل ≡ فاصلهٔ o تا c است و جعل حرکت قیمت رخ نمی‌دهد (طراحی §۸: «never invent price movement»).
export function mkCandle(s: GameState, good: CommodityKey, txs: Transaction[], prevCloses: number): { o: number; h: number; l: number; c: number; v: number } {
  void s; // قطعیت تضمین‌شده در سطح فراخواننده؛ پارامتر برای ثابت نگه‌داشتن امضای عمومی حفظ شده
  const mine = txs.filter(t => t.good === good);
  const prices = mine.map(t => t.price);
  const g = MKT_GOODS.find(x => x.key === good)!;
  // ISS-MKT-FE08-2/7: «o» هم باید clamp شود و fallback فقط برای ورودی‌های نامعتبر
  const o = isFinite(prevCloses) && prevCloses > 0 ? clamp(prevCloses, g.bounds[0], g.bounds[1]) : g.ref;
  const c = prices.length ? clamp(prices[prices.length - 1], g.bounds[0], g.bounds[1]) : o;
  const h = Math.max(o, c, ...prices.map(p => clamp(p, g.bounds[0], g.bounds[1])));
  const l = Math.min(o, c, ...prices.map(p => clamp(p, g.bounds[0], g.bounds[1])));
  const v = mine.reduce((a, t) => a + t.qty, 0);
  return { o, h: clamp(h, g.bounds[0], g.bounds[1]), l: clamp(l, g.bounds[0], g.bounds[1]), c, v: isFinite(v) && v >= 0 ? v : 0 };
}

// MKT-FE13: تجمیع کندل (ماهانه → فصلی/سالانه)
export function aggregate(candles: { o: number; h: number; l: number; c: number; v: number }[], per: number) {
  const out: { o: number; h: number; l: number; c: number; v: number }[] = [];
  for (let i = 0; i < candles.length; i += per) {
    const chunk = candles.slice(i, i + per);
    if (!chunk.length) break;
    out.push({
      o: chunk[0].o,
      h: Math.max(...chunk.map(x => x.h)),
      l: Math.min(...chunk.map(x => x.l)),
      c: chunk[chunk.length - 1].c,
      v: chunk.reduce((a, x) => a + x.v, 0),
    });
  }
  return out;
}

// ═══ حلقهٔ ماهانهٔ بازار (ترکیب همه) ═══
export function mktMonthlyDeep(s: GameState): void {
  const intents = collectIntentions(s);
  const txs: Transaction[] = [];
  for (const k of COMMODITIES) {
    const res = clearMarket(s, k, intents);
    s.market[k] = res.avgPrice;
    s.mktVolume[k] = clamp(s.mktVolume[k] * 0.6 + res.cleared * 1.6, 5, 5000);
    // معاملات نمونه‌ای از جفت‌های برنده
    const buyers = intents.filter(i => i.good === k && i.side === "bid").slice(0, 3);
    const sellers = intents.filter(i => i.good === k && i.side === "ask").slice(0, 3);
    const n = Math.min(buyers.length, sellers.length, Math.max(1, Math.round(res.cleared / 8)));
    for (let x = 0; x < n; x++) {
      txs.push({ id: s.nextId++, month: s.monthCount, good: k, buyer: buyers[x % buyers.length]?.iso ?? "WLD", seller: sellers[x % sellers.length]?.iso ?? "WLD", qty: res.cleared / Math.max(1, n), price: res.avgPrice, kind: "spot" });
    }
  }
  // MKT-FE07: دفتر تراکنش (تبدیل به فرمت LedgerEntry)
  const ledgerTxs = txs.map(t => ({ id: t.id, day: s.day, k: t.good, price: t.price, vol: t.qty }));
  s.mktLedger = [...ledgerTxs, ...s.mktLedger].slice(0, 400);
  // MKT-FE09: OHLC ماهانه — این یگانه push کندلِ ماهانه است (ISS-MKT-FE08-1)
  for (const k of COMMODITIES) {
    const candle = mkCandle(s, k, txs, s.mktHist[k].length ? s.mktHist[k][s.mktHist[k].length - 1].c : MKT_GOODS.find(g => g.key === k)!.ref);
    s.mktHist[k].push(candle);
    if (s.mktHist[k].length > 366) s.mktHist[k].splice(0, s.mktHist[k].length - 366); // MKT-FE14: نگهداشت و فشرده‌سازی
  }
  // MKT-FE18: رویدادهای بازار — جهش‌های ناگهانی
  if (nextRand(s) < 0.06) {
    const k = COMMODITIES[Math.floor(nextRand(s) * COMMODITIES.length)];
    const shock = (nextRand(s) - 0.42) * 0.18;
    s.market[k] = clamp(s.market[k] * (1 + shock), MKT_GOODS.find(g => g.key === k)!.bounds[0], MKT_GOODS.find(g => g.key === k)!.bounds[1]);
    const g = MKT_GOODS.find(x => x.key === k)!;
    addNewsOnce(s, "econ", `بازار جهانی: ${g.nameFa} ${shock > 0 ? "جهش" : "سقوط"} ${Math.abs(shock * 100).toFixed(0)}٪ی — ${shock > 0 ? "تقاضای هراس‌آلود" : "عرضهٔ مازاد"}.`);
  }
  // MKT-FE17 (ISS-MKT-FE13-1): دستکاری/ناهنجاری پیامد واقعی دارد — اصلاح قیمت + رویداد نظارتی
  const integ = marketIntegrity(s);
  if (integ.manipulationDetected || integ.anomalyScore >= 36) {
    const broken = integ.invariants.filter(i => !i.ok);
    for (const g of MKT_GOODS) s.market[g.key] = clamp(s.market[g.key], g.bounds[0], g.bounds[1]); // بازگرداندن قیمت‌های خارج از کران
    addNewsOnce(s, "econ", `⚠ نهاد ناظر بازار جهانی: ناهنجاری جدی در ${broken.slice(0, 2).map(b => b.name).join(" و ")} تشخیص داده شد؛ قیمت‌ها اصلاح و معاملات مشکوک محدود شد (امتیاز ناهنجاری ${integ.anomalyScore.toFixed(0)}/۱۰۰).`);
  }
}

// MKT-FE17: نامتغیرهای یکپارچگی و ضد-باسته (anti-exploit)
// کالیبراسیون آستانه‌ها (ISS-MKT-FE13-7): بیشینهٔ حرکت قانونی ماهانه ≈ ±۱۷٪ (فرمول imb×0.045×1.3)
// + شوک FE18 تا ±۱۸٪ → تلورانس ۳ جهش/۲۴ ماه برای نویز؛ آستانهٔ دستکاری ۴ نقض = هم‌ارز ۴ خانوادهٔ مستقل.
export function marketIntegrity(s: GameState): { invariants: { name: string; ok: boolean; detail?: string }[]; anomalyScore: number; manipulationDetected: boolean } {
  const inv: { name: string; ok: boolean; detail?: string }[] = [];
  for (const g of MKT_GOODS) {
    const p = s.market[g.key];
    inv.push({ name: `قیمت ${g.nameFa} در کران‌ها`, ok: isFinite(p) && p >= g.bounds[0] && p <= g.bounds[1], detail: isFinite(p) ? p.toFixed(2) : "NaN" });
    const hist = s.mktHist[g.key];
    let jumps = 0;
    const recent = hist.slice(-24);
    for (let i = 1; i < recent.length; i++) {
      const prev = recent[i - 1].c, cur = recent[i].c;
      if (!isFinite(cur) || !isFinite(prev) || prev <= 0) { jumps++; continue; } // ISS-MKT-FE13-3: NaN = نقض، نه پاس بی‌صدا
      if (Math.abs(cur - prev) / prev > 0.35) jumps++;
    }
    inv.push({ name: `جهش‌های غیرعادی ${g.nameFa} (<۳۵٪)`, ok: jumps <= 3, detail: jumps + " مورد" });
    // اعتبار عددی کل OHLC (نه فقط v) — ISS-MKT-FE13-3
    const last6 = hist.slice(-6);
    const vOk = last6.every(c => isFinite(c.v) && c.v >= 0 && isFinite(c.o) && isFinite(c.h) && isFinite(c.l) && isFinite(c.c) && c.h >= Math.min(c.o, c.c) - 1e-9 && c.l <= Math.max(c.o, c.c) + 1e-9);
    inv.push({ name: `OHLCV ${g.nameFa} عددی معتبر و سازگار`, ok: vOk });
    // ISS-MKT-FE13-4-الف: بازار خاموش — ۳ کندل آخر همگی حجم صفر
    if (recent.length >= 3) inv.push({ name: `بازار ${g.nameFa} خاموش نیست (حجم > ۰)`, ok: !recent.slice(-3).every(c => c.v <= 0.001), detail: "۳ کندل آخر v=0" });
    // ISS-MKT-FE13-4-ب: قیمت گیرکرده — ۳ close یکسان پشت‌سرهم
    if (recent.length >= 3) {
      const [a, b, d] = recent.slice(-3).map(c => c.c);
      inv.push({ name: `قیمت ${g.nameFa} تخت نمانده`, ok: !(a === b && b === d && a > 0), detail: "۳ close یکسان" });
    }
    // ISS-MKT-FE13-4-هـ: کندل آخر با قیمت جاری هم‌خوان (ضد fake-chart-data در runtime)
    const lastC = hist[hist.length - 1];
    if (lastC && isFinite(lastC.c) && lastC.c > 0 && isFinite(p) && p > 0) {
      inv.push({ name: `close کندل آخر ${g.nameFa} ≈ قیمت جاری`, ok: Math.abs(lastC.c - p) / lastC.c <= 0.25, detail: `${lastC.c.toFixed(1)} vs ${p.toFixed(1)}` });
    }
  }
  const anomaly = inv.filter(i => !i.ok).length;
  return { invariants: inv, anomalyScore: clamp(anomaly * 12, 0, 100), manipulationDetected: anomaly >= 4 };
}

// MKT-FE02/16: قیمت داخلی — انتقال ناقص از جهانی + حامل‌ها/تعرفه
export function domesticPriceDeep(s: GameState, c: Country, k: CommodityKey): number {
  const sim = c.sim; if (!sim) return s.market[k];
  const world = s.market[k];
  let pp = 0.72; // انتقال پایه
  if (k === "food") pp += 0.1;
  if (sim.regime.regime === "free") pp += 0.08; else pp -= 0.06;
  const tariff = c.trade.length > 0 ? 0.02 : 0.06;
  const subsidy = c.pol.policies["subsidy_food"] && k === "food" ? 0.12 : 0;
  return world * (1 - pp + 1) * (1 + tariff - subsidy) * (1 + (c.sim!.regime.parallelRate - 1) * 0.15);
}

// MKT-FE12: شاخص قیمت واقعی
export function realPriceIdx(s: GameState): Record<string, number> {
  const out: Record<string, number> = {};
  const first = MKT_GOODS.map(g => ({ g, c0: s.mktHist[g.key][0]?.c ?? g.ref }));
  for (const { g, c0 } of first) {
    const cur = s.market[g.key];
    out[g.key] = clamp(cur / Math.max(0.01, c0) * 100, 5, 3000);
  }
  return out;
}

// ═══ TK005 — فید UI ═══
export function mktFeed(s: GameState): FeedSection[] {
  const integ = marketIntegrity(s);
  const rows = MKT_GOODS.map(g => {
    const hist = s.mktHist[g.key];
    const prev = hist.length > 1 ? hist[hist.length - 2].c : g.ref;
    const chg = (s.market[g.key] - prev) / Math.max(0.01, prev) * 100;
    return { k: g.nameFa + " (" + g.unitFa + ")", v: `${s.market[g.key].toFixed(g.ref > 500 ? 0 : 1)} (${chg >= 0 ? "▲" : "▼"} ${Math.abs(chg).toFixed(1)}٪)`, tone: (chg >= 0 ? "good" : "bad") as "good" | "bad" };
  });
  return [
    { title: "قیمت‌های جهانی", rows },
    {
      title: "یکپارچگی بازار",
      rows: [
        { k: "نامتغیرهای نقض‌شده", v: integ.invariants.filter(i => !i.ok).length + " از " + integ.invariants.length, tone: integ.invariants.every(i => i.ok) ? "good" : "warn" },
        { k: "امتیاز ناهنجاری", v: integ.anomalyScore.toFixed(0) + "/۱۰۰", tone: integ.anomalyScore < 25 ? "good" : "bad" },
        { k: "دستکاری بازار", v: integ.manipulationDetected ? "مشکوک!" : "خیر", tone: integ.manipulationDetected ? "bad" : "good" },
        { k: "حجم معاملات ثبت‌شده", v: s.mktLedger.length + " تراکنش (۱۲ ماه اخیر)", tone: "neutral" },
      ],
    },
  ];
}
