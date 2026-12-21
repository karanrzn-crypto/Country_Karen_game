// ─── TRD: قراردادها و تسویه — ۱۰ ویژگی WBS M2 (TK002..TK006) ─────────────
import type { Country, GameState, CommodityKey } from "../types";
import { COMMODITIES } from "../types";
import type { ContractState, ContractTerms, PaymentSettlement, FeedSection } from "./types";
import { clamp, gdpB, addNewsOnce } from "../economy";
import { nextRand } from "../rng";

// ═══ TK002 — مکانیک هسته ═══

// TRD-FE03: شِمای شرایط قرارداد (سازنده)
export function mkTerms(good: CommodityKey, volume: number, price: number, months: number, model: ContractTerms["priceModel"] = "spot_plus_premium"): ContractTerms {
  return {
    good, volume, price, priceModel: model, durationMonths: months,
    paymentTerms: "lc", currency: "USD", sanctionsClause: true, forceMajeure: true,
    premium: model === "spot_plus_premium" ? clamp(price * 0.03, 0.01, 50) : undefined,
    floor: model === "floor_ceiling" ? price * 0.85 : undefined,
    ceiling: model === "floor_ceiling" ? price * 1.25 : undefined,
  };
}

// TRD-FE04: زمان‌بندی تحویل و مسیر
const ROUTES: Record<string, string> = {
  sea: "دریایی (تنگه‌ها)", land: "زمینی", air: "هوایی (گران)", pipe: "خط لوله",
};
export function mkSchedule(s: GameState, vol: number, months: number, from: string, to: string, landlocked: boolean): ContractState["schedule"] {
  const out: ContractState["schedule"] = [];
  const route = landlocked ? "land" : "sea";
  void from; void to;
  for (let m = 1; m <= months; m++) out.push({ month: m, qty: vol / months, shipped: 0, route: ROUTES[route], inTransit: 0, delayed: 0 });
  return out;
}

// TRD-FE06: تسویهٔ موجودی قرارداد×بازار — قیمت مؤثر با مدل قیمت
export function effectivePrice(terms: ContractTerms, worldPrice: number): number {
  if (terms.priceModel === "fixed") return terms.price;
  if (terms.priceModel === "floor_ceiling") return clamp(worldPrice, terms.floor ?? worldPrice * 0.85, terms.ceiling ?? worldPrice * 1.25);
  return worldPrice + (terms.premium ?? 0); // spot_plus_premium
}

// TRD-FE05/07: اجرای ماهانهٔ قراردادها — تحویل، تأخیر، نکول، پرداخت + تسویهٔ موجودی (TRD-FE06)
export function contractsMonthly(s: GameState): void {
  for (const ct of (s as GameState & { contracts?: ContractState[] }).contracts ?? []) {
    const from = s.countries[ct.from], to = s.countries[ct.to];
    if (!from || !to) { ct.status = "suspended"; ct.endedAtMonth ??= s.monthCount; continue; }
    // تحریم → تعلیق
    if (from.sanctionedBy.includes(ct.to) || to.sanctionedBy.includes(ct.from)) {
      if (ct.status === "active") { ct.status = "suspended"; addNewsOnce(s, "dip", `قرارداد ${from.name}–${to.name} به دلیل تحریم تعلیق شد.`, ct.from); }
      continue;
    }
    // جنگ بین طرفین → نکول
    if (from.atWar.includes(ct.to)) {
      ct.status = "defaulted"; ct.breachCount += 1; ct.endedAtMonth ??= s.monthCount;
      addNewsOnce(s, "war", `نکول قرارداد تجاری ${from.name}–${to.name} با شروع جنگ.`, ct.from);
      continue;
    }
    if (ct.status === "suspended" && !from.sanctionedBy.includes(ct.to)) ct.status = "renegotiating";
    if (ct.status !== "active" && ct.status !== "renegotiating") continue;
    // تحویل ماه جاری — ISS-TRD-FE06-2: قلمِ «بعدی» = تعداد قلم‌های کامل‌شده (نه تفاضل از طول مدت)
    const doneCount = ct.schedule.filter(d => d.shipped >= d.qty).length;
    const sched = ct.schedule[Math.min(ct.schedule.length - 1, doneCount)];
    const worldP = s.market[ct.terms.good as CommodityKey] ?? 100;
    const price = effectivePrice(ct.terms, worldP);
    const atWarFrom = from.atWar.length > 0, blocked = from.atWar.some(x => { const w = s.wars.find(w2 => (w2.a === from.iso3 && w2.b === x) || (w2.b === from.iso3 && w2.a === x)); return w?.blockade; });
    let deliveryRate = 1;
    if (atWarFrom) deliveryRate -= 0.25;
    if (blocked) deliveryRate -= 0.45;
    if (from.stability < 40) deliveryRate -= 0.15;
    // TRD-FE06: نرخ تحویل به موجودی قابل‌صادرات فروشنده هم محدود است (ISS-TRD-FE06-1-ب)
    const gKey = ct.terms.good;
    const fromSim = from.sim;
    const exportCapacity = fromSim?.ops[gKey]?.output ?? 0;
    const capByInventory = exportCapacity > 0 ? clamp((exportCapacity * 3) / Math.max(0.01, sched.qty), 0.15, 1) : 0.5;
    deliveryRate = clamp(Math.min(deliveryRate, capByInventory), 0.1, 1);
    // سقف تحویل = حجم باقی‌ماندهٔ قرارداد (ISS-TRD-FE06-2: عبور ممنوع از terms.volume)
    const remaining = Math.max(0, ct.terms.volume - ct.delivered);
    const qty = Math.min(remaining, sched.qty * deliveryRate);
    sched.shipped += qty; sched.inTransit = sched.qty - sched.shipped > 0 ? (sched.qty - sched.shipped) * 0.3 : 0;
    if (deliveryRate < 0.9) { sched.delayed += deliveryRate < 1 ? Math.max(0, sched.qty - qty) : 0; ct.breachCount += deliveryRate < 0.6 ? 1 : 0; ct.goodwill = clamp(ct.goodwill - 8, 0, 100); }
    else ct.goodwill = clamp(ct.goodwill + 2, 0, 100);
    ct.delivered += qty;
    // پرداخت و تبدیل ارز (TRD-FE08) — ردیف حسابرسی (ISS-TRD-FE06-9-ج)
    const gross = qty * price / 1000; // میلیارد $ تقریبی
    const fxCost = (ct.terms.currency !== "USD" ? gross * 0.012 : 0) + (to.macro.freeFloat ? 0 : gross * 0.008);
    // ISS-TRD-FE06-6: ورشکستگی واردکننده → نکول پرداخت (نه پرداخت بی‌انتها از خزانهٔ منفی)
    if (to.treasury + gdpB(to) * 0.05 < gross) {
      ct.status = "defaulted"; ct.breachCount += 1; ct.endedAtMonth = s.monthCount;
      addNewsOnce(s, "econ", `${to.name} قادر به پرداخت قرارداد ${from.name} نیست — نکول مالی.`, ct.to);
      continue;
    }
    ct.paid += gross;
    from.treasury += gross - fxCost * 0.4; to.treasury -= gross;
    ct.lastSettle = { grossB: gross, netB: gross - fxCost * 0.4, fxCostB: fxCost, qty, price };
    // ═══ TRD-FE06: تسویهٔ موجودی قرارداد×بازار (ISS-TRD-FE06-1 — جابه‌جایی واقعی کالا) ═══
    if (qty > 0) {
      const toSim = to.sim;
      // (الف) صادرکننده: کالای تحویل‌شده از ظرفیت صادراتی ماه جاری او کسر می‌شود
      if (fromSim) {
        if (!fromSim.committedExports || fromSim.committedExports.month !== s.monthCount) fromSim.committedExports = { month: s.monthCount, qty: {} };
        fromSim.committedExports.qty[gKey] = (fromSim.committedExports.qty[gKey] ?? 0) + qty;
      }
      // (ب) واردکننده: واردات قراردادی نیاز نقدی او را می‌پوشاند + ذخیرهٔ راهبردی پر می‌شود
      if (toSim) {
        if (!toSim.contractImports || toSim.contractImports.month !== s.monthCount) toSim.contractImports = { month: s.monthCount, qty: {} };
        toSim.contractImports.qty[gKey] = (toSim.contractImports.qty[gKey] ?? 0) + qty;
        const st = toSim.stockpiles[gKey];
        if (st) st.current = clamp(st.current + qty * 0.08, 0, st.target * 1.6);
      }
    }
    // تسویهٔ موجودی: مازاد دوره‌ای به بازار نقد می‌شود
    if (ct.delivered >= ct.terms.volume) { ct.status = "completed"; ct.goodwill = clamp(ct.goodwill + 10, 0, 100); ct.endedAtMonth = s.monthCount; }
  }
  // حذف قراردادهای تمام‌شده — ISS-TRD-FE06-3/4: بر اساس ماهِ مطلقِ پایان + نکول قدیمی + طرف ناموجود
  const arr = (s as GameState & { contracts?: ContractState[] }).contracts;
  if (arr) (s as GameState & { contracts?: ContractState[] }).contracts = arr.filter(ct => {
    if (ct.status === "completed") return s.monthCount - (ct.endedAtMonth ?? 0) < 12;   // نگهداشت ۱۲ ماه پس از تکمیل
    if (ct.status === "defaulted") return s.monthCount - (ct.endedAtMonth ?? 0) < 6;    // نکول: ۶ ماه برای شفافیت تاریخی
    if (ct.status === "suspended") return !!(s.countries[ct.from] && s.countries[ct.to]); // طرف حذف‌شده → پاک فوری
    return true;
  });
}

// TRD-FE09: AI — استراتژی تجاری و ذخایر
export function tradeAiDecide(s: GameState, c: Country): void {
  const sim = c.sim; if (!sim) return;
  const contracts = (s as GameState & { contracts?: ContractState[] }).contracts ?? [];
  // اگر کمبود غذایی و قرارداد غذایی نداریم → قرارداد جدید
  const hasFoodCt = contracts.some(ct => (ct.from === c.iso3 || ct.to === c.iso3) && ct.terms.good === "food" && ct.status === "active");
  if (!hasFoodCt && sim.foodSec.selfSufficiency < 85 && c.treasury > gdpB(c) * 0.02 && nextRand(s) < 0.08) {
    const partner = Object.values(s.countries).find(o => o.iso3 !== c.iso3 && (o.sim?.foodSec.selfSufficiency ?? 100) > 115 && o.sanctionedBy.length === 0 && (o.rel[c.iso3] ?? 0) > -30);
    if (partner) {
      const vol = clamp(c.pop * 0.08, 0.5, 40);
      const ct: ContractState = {
        id: s.nextId++, from: partner.iso3, to: c.iso3,
        terms: mkTerms("food", vol, s.market.food, 12 + Math.floor(nextRand(s) * 12), "floor_ceiling"),
        schedule: mkSchedule(s, vol, 12, partner.iso3, c.iso3, false),
        delivered: 0, paid: 0, status: "active", breachCount: 0, goodwill: 60,
      };
      ((s as GameState & { contracts?: ContractState[] }).contracts ?? []).push(ct);
      c.trade = Array.from(new Set([...c.trade, partner.iso3]));
      if (c.iso3 === s.playerIso || partner.iso3 === s.playerIso) addNewsOnce(s, "dip", `قرارداد غذایی جدید: ${partner.name} → ${c.name} (${vol.toFixed(1)} میلیون تن).`, c.iso3);
    }
  }
  // انرژی: صادرکننده‌های بزرگ قرارداد می‌بندند
  if ((sim.ops.oil?.output ?? 0) > 0.4 && contracts.filter(ct => ct.from === c.iso3).length < 3 && nextRand(s) < 0.05) {
    const partner = Object.values(s.countries).find(o => o.iso3 !== c.iso3 && (o.sim?.ops.oil?.output ?? 0) < 0.05 && !o.sanctionedBy.includes(c.iso3));
    if (partner) {
      const vol = clamp((sim.ops.oil?.output ?? 1) * 6, 0.5, 30);
      ((s as GameState & { contracts?: ContractState[] }).contracts ?? []).push({
        id: s.nextId++, from: c.iso3, to: partner.iso3,
        terms: mkTerms("oil", vol, s.market.oil, 18, "spot_plus_premium"),
        schedule: mkSchedule(s, vol, 18, c.iso3, partner.iso3, false),
        delivered: 0, paid: 0, status: "active", breachCount: 0, goodwill: 60,
      });
      c.trade = Array.from(new Set([...c.trade, partner.iso3]));
    }
  }
}

// TRD-FE10: تحلیل‌ها — سهم شرکا، HHI، رابطهٔ مبادله
export function tradeAnalytics(s: GameState, c: Country): { partnerShares: Record<string, number>; hhi: number; coverageRatio: number; termsOfTrade: number } {
  const contracts = ((s as GameState & { contracts?: ContractState[] }).contracts ?? []).filter(ct => ct.from === c.iso3 || ct.to === c.iso3);
  const shares: Record<string, number> = {};
  let tot = 0;
  for (const ct of contracts) {
    const other = ct.from === c.iso3 ? ct.to : ct.from;
    const v = ct.paid || ct.terms.volume * ct.terms.price / 1000;
    shares[other] = (shares[other] ?? 0) + v; tot += v;
  }
  if (tot > 0) for (const k in shares) shares[k] /= tot;
  let hhi = 0; for (const k in shares) hhi += shares[k] * shares[k];
  const expo = COMMODITIES.reduce((a, k) => { const o = k === "oil" ? (c.sim?.ops.oil?.output ?? 0) * 10 : k === "gas" ? (c.sim?.ops.gas?.output ?? 0) * 8 : k === "ore" ? (c.sim?.ops.ore?.output ?? 0) * 7 : 0.5; return a + o * s.market[k]; }, 0);
  const impo = COMMODITIES.reduce((a, k) => { const need = k === "food" ? c.pop * 0.4 * (1 - (c.sim?.foodSec.selfSufficiency ?? 100) / 130) : k === "tech" ? c.pop * 0.15 : 0.3; return a + Math.max(0, need) * s.market[k]; }, 0);
  return { partnerShares: shares, hhi: clamp(hhi, 0, 1), coverageRatio: clamp(expo / Math.max(0.01, impo), 0, 6), termsOfTrade: clamp((expo / Math.max(0.01, impo) - 1) * 100, -80, 120) };
}

// ═══ TK003 — مسیرهای خطا ═══
export function contractsEdgeGuards(s: GameState): void {
  const arr = (s as GameState & { contracts?: ContractState[] }).contracts;
  if (!Array.isArray(arr)) { (s as GameState & { contracts?: ContractState[] }).contracts = []; return; }
  for (const ct of arr) {
    if (!isFinite(ct.terms.volume) || ct.terms.volume <= 0) ct.terms.volume = 1;
    if (!isFinite(ct.terms.price) || ct.terms.price <= 0) ct.terms.price = 100;
    if (!isFinite(ct.goodwill)) ct.goodwill = 60;
    ct.goodwill = clamp(ct.goodwill, 0, 100);
    if (!Array.isArray(ct.schedule) || ct.schedule.length === 0) ct.schedule = mkSchedule(s, ct.terms.volume, Math.max(1, ct.terms.durationMonths), ct.from, ct.to, false);
    for (const d of ct.schedule) { d.qty = clamp(isFinite(d.qty) ? d.qty : 1, 0, 1e6); d.shipped = clamp(d.shipped, 0, d.qty); }
    ct.terms.durationMonths = clamp(ct.terms.durationMonths, 1, 120);
    if (!["draft", "active", "suspended", "defaulted", "completed", "renegotiating"].includes(ct.status)) ct.status = "active";
    if (!isFinite(ct.paid)) ct.paid = 0;
  }
  if (arr.length > 120) {
    // ISS-TRD-FE06-4: از ابتدای آرایه (قدیمی‌ترین) حذف می‌شود تا جدیدترین قراردادهای زنده حفظ شوند
    arr.splice(0, arr.length - 120);
  }
}

// ═══ TK005 — فید UI ═══
export function trdFeed(s: GameState, c: Country): FeedSection[] {
  const contracts = ((s as GameState & { contracts?: ContractState[] }).contracts ?? []).filter(ct => ct.from === c.iso3 || ct.to === c.iso3);
  const an = tradeAnalytics(s, c);
  const rows = contracts.slice(0, 8).map(ct => ({
    k: `${ct.from === c.iso3 ? "صادرات" : "واردات"} ${ct.terms.good} → ${s.countries[ct.from === c.iso3 ? ct.to : ct.from]?.name ?? "?"}`,
    v: `${ct.terms.volume.toFixed(1)} واحد · ${ct.delivered.toFixed(1)} تحویل‌شده · ${ct.status === "active" ? "فعال" : ct.status === "suspended" ? "معلق" : ct.status === "defaulted" ? "نکول" : ct.status === "renegotiating" ? "مذاکرهٔ مجدد" : "تکمیل"}`,
    tone: (ct.status === "active" ? "good" : ct.status === "completed" ? "neutral" : "bad") as "good" | "neutral" | "bad",
  }));
  const partners = Object.entries(an.partnerShares).sort((a, b) => b[1] - a[1]).slice(0, 4);
  return [
    { title: "قراردادهای تجاری", rows: rows.length ? rows : [{ k: "—", v: "قرارداد فعالی ندارید", tone: "neutral" }] },
    {
      title: "تحلیل تجارت",
      rows: [
        { k: "تمرکز شرکا (HHI)", v: an.hhi.toFixed(2), tone: an.hhi > 0.5 ? "bad" : "good" },
        { k: "پوشش صادرات/واردات", v: an.coverageRatio.toFixed(2) + "×", tone: an.coverageRatio < 0.8 ? "bad" : "good" },
        { k: "شرایط مبادله", v: an.termsOfTrade.toFixed(0) + "٪", tone: an.termsOfTrade < -20 ? "bad" : "good" },
        ...partners.map(([iso, sh]) => ({ k: "سهم " + (s.countries[iso]?.name ?? iso), v: (sh * 100).toFixed(0) + "٪", tone: "neutral" as const })),
      ],
    },
  ];
}
