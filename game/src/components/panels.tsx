"use client";
// ─── پنل‌های مدیریتی v0.2 (WBS: MAC/POP/MKT/TRD/LAW/ELE/DIP/ORG/MIL/WAR/URB/TEC/INT/ENV/UIF) ───
import { useState } from "react";
import type { Country, GameState, CommodityKey, Negotiation } from "@/game/types";
import { GOV_FA, RES_FA, COMMODITIES, COMMODITY_FA, DOCTRINE_FA, TERRAIN_FA } from "@/game/types";
import { gdpB, power, relGet, gdpRank, milRank, Actions, domesticPrice } from "@/game/engine";
import { POLICIES, TECH_DOMAINS, TECH_NAMES, CHAINS } from "@/game/data2";
import { OBJECTIVES, OBJECTIVE_TOTAL, occupiedByMe, annexedByMe } from "@/game/objectives";
import { fa, faNum } from "@/game/jalali";
import { simFeeds, mktFeeds, SIM_DOMAINS, deepFeeds, DEEP_DOMAINS } from "@/game/sim";
import { aggregate } from "@/game/sim/markets";
import type { FeedSection } from "@/game/sim/types";
import LineChart from "./LineChart";
import CandleChart from "./CandleChart";

export type Act = (f: (s: GameState) => string | null | void) => void;
const flagOf = (iso2: string) => iso2?.length === 2 ? String.fromCodePoint(...[...iso2.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : "🏳";

const Bar = ({ v, color }: { v: number; color: string }) => (
  <div className="h-2 overflow-hidden rounded-full bg-slate-900/70 ring-1 ring-inset ring-white/5">
    <div className="h-full rounded-full transition-all duration-500" style={{ width: `${Math.max(0, Math.min(100, v))}%`, background: color, boxShadow: `0 0 10px -2px ${color}` }} />
  </div>
);
const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-2 py-0.5 text-xs">
    <span className="muted shrink-0">{label}</span>
    <span className="mx-1 hidden flex-1 border-b border-dotted sm:block" style={{ borderColor: "rgba(148,163,184,0.18)" }} />
    <span className="font-bold text-slate-100">{value}</span>
  </div>
);
const Sect = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="glass rounded-2xl p-3">
    <div className="sect-title mb-2">{title}</div>
    {children}
  </div>
);
const Btn = ({ onClick, disabled, children, tone = "slate" }: { onClick: () => void; disabled?: boolean; children: React.ReactNode; tone?: "slate" | "green" | "red" | "amber" | "sky" }) => {
  const tones: Record<string, string> = {
    slate: "bg-slate-700 hover:bg-slate-600", green: "bg-emerald-600 hover:bg-emerald-500",
    red: "bg-red-800 hover:bg-red-700", amber: "bg-amber-600 hover:bg-amber-500", sky: "bg-sky-700 hover:bg-sky-600",
  };
  return <button onClick={onClick} disabled={disabled} className={`w-full rounded-lg px-2 py-1.5 text-[11px] font-bold text-white transition disabled:opacity-40 ${tones[tone]}`}>{children}</button>;
};
const slider = (label: string, val: number, max: number, step: number, unit: string, set: (s: GameState, v: number) => void, act: Act, hint?: string) => (
  <div className="mb-2">
    <div className="flex justify-between text-[11px] text-slate-300">
      <span>{label}</span><span className="font-bold text-amber-300">{faNum(val, 1)}{unit}</span>
    </div>
    <input type="range" min={0} max={max} step={step} value={val} onChange={e => act(st => set(st, +e.target.value))} className="w-full accent-amber-400" />
    {hint && <div className="text-[10px] text-slate-500">{hint}</div>}
  </div>
);

// ═══ اقتصاد ═══
export function EconomyPanel({ s, act }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const gdp = gdpB(p);
  const M = p.macro, S = p.sectors;
  const rev = (gdp * (p.tax / 100) * (0.45 + p.stability / 260)) / 12;
  const wel = (gdp * p.wel) / 100 / 12, edu = (gdp * p.popS.eduSpend) / 100 / 12;
  const res = (gdp * p.tec.funding) / 100 / 12, inf = (gdp * p.inf) / 100 / 12;
  const mil = p.army * 0.045 * (1 + p.forces.procurement / 100);
  const interest = (p.debt * 0.04) / 12;
  const chainArr = CHAINS.map(ch => ({ ...ch, v: S.chains[ch.id] ?? 0 }));
  const bottleneck = Math.min(...chainArr.map(c => c.v));
  return (
    <div className="space-y-2.5">
      <Sect title="اقتصاد کلان">
        <Row label="تولید ناخالص (رتبهٔ جهانی)" value={`${faNum(gdp, 0)} میلیارد $ · #${fa(gdpRank(s, p.iso3), 0)}`} />
        <Row label="رشد سالانهٔ تقریبی" value={`${fa(p.baseGrowth, 1)}٪ + عوامل`} />
        <Row label="تورم سالانه" value={<span className={M.inflation > 12 ? "text-red-400" : M.inflation > 7 ? "text-amber-400" : "text-green-400"}>{fa(M.inflation, 1)}٪</span>} />
        <Row label="بیکاری" value={<span className={M.unemployment > 14 ? "text-red-400" : "text-slate-100"}>{fa(M.unemployment, 1)}٪</span>} />
        <Row label="شاخص قیمت مصرف‌کننده" value={fa(M.cpi, 0)} />
        <Row label="نرخ بهرهٔ بانک مرکزی" value={`${fa(M.cbRate, 1)}٪`} />
        <Row label="ذخایر ارزی" value={`${faNum(M.fxReserves, 0)} میلیارد $`} />
        <Row label="نرخ ارز (واحد/دلار)" value={faNum(M.fx, 2)} />
        <Row label="چرخهٔ تجاری" value={<span className={M.cycle > 0.3 ? "text-green-400" : M.cycle < -0.3 ? "text-red-400" : ""}>{M.cycle > 0.3 ? "اوج" : M.cycle < -0.3 ? "رکود" : "عادی"}</span>} />
      </Sect>
      <Sect title="بودجهٔ ماهانه (میلیارد $)">
        <Row label="درآمد مالیاتی" value={<span className="text-green-400">+{faNum(rev, 1)}</span>} />
        <Row label="رفاه" value={<span className="text-red-400">−{faNum(wel, 1)}</span>} />
        <Row label="آموزش" value={<span className="text-red-400">−{faNum(edu, 1)}</span>} />
        <Row label="پژوهش" value={<span className="text-red-400">−{faNum(res, 1)}</span>} />
        <Row label="زیرساخت" value={<span className="text-red-400">−{faNum(inf, 1)}</span>} />
        <Row label="نظامی" value={<span className="text-red-400">−{faNum(mil, 1)}</span>} />
        <Row label="بهرهٔ بدهی" value={<span className="text-red-400">−{faNum(interest, 1)}</span>} />
        <Row label="بدهی / تولید" value={<span className={p.debt / gdp > 1.3 ? "text-red-400" : ""}>{fa((p.debt / gdp) * 100, 0)}٪</span>} />
      </Sect>
      {slider("نرخ مالیات", p.tax, 60, 1, "٪", Actions.setTax, act)}
      {slider("رفاه", p.wel, 15, 0.5, "٪ تولید", Actions.setWel, act, "محبوبیت پایدار")}
      {slider("زیرساخت", p.inf, 10, 0.5, "٪ تولید", Actions.setInf, act, "رشد بلندمدت")}
      {slider("آموزش", p.popS.eduSpend, 10, 0.5, "٪ بودجه", Actions.setEdu, act, "سواد و پژوهش بالا می‌رود")}
      {slider("پژوهش", p.tec.funding, 10, 0.5, "٪ بودجه", Actions.setResearch, act, "امتیاز فناوری ماهانه")}
      {slider("چاپ پول", M.moneyPrint, 8, 0.5, "٪", Actions.setMoneyPrint, act, "کسری را می‌پوشاند اما تورم می‌آورد")}
      <Sect title="ترکیب اقتصاد">
        <Row label="کشاورزی / صنعت / خدمات" value={`${fa(S.agr * 100, 0)}٪ / ${fa(S.ind * 100, 0)}٪ / ${fa(S.serv * 100, 0)}٪`} />
        <Row label="کارگیری ظرفیت صنعتی" value={`${fa(S.capacityUtil, 0)}٪`} />
        <div className="mt-1 space-y-1">
          {chainArr.map(c => (
            <div key={c.id}>
              <div className="flex justify-between text-[10px] text-slate-400"><span>{c.name}</span><span>{fa(c.v, 0)}٪</span></div>
              <Bar v={c.v} color={c.v < 25 ? "#f87171" : c.v === bottleneck ? "#fbbf24" : "#34d399"} />
            </div>
          ))}
        </div>
        {bottleneck < 30 && <div className="mt-1 text-[10px] text-red-300">⚠ گلوگاه زنجیرهٔ تولید: کمترین حلقه {fa(bottleneck, 0)}٪ است</div>}
      </Sect>
      <Sect title="منابع و معادن (RES-FE12)">
        <Row label="ذخیرهٔ نفت (سال باقی‌مانده)" value={`${fa(p.deposits.oil - p.deposits.oilMined > 0 ? (p.deposits.oil - p.deposits.oilMined).toFixed(0) : 0)} سال`} />
        <Row label="استخراج ماهانه" value={`${faNum((p as typeof p & { oilOut?: number }).oilOut ?? 0, 2)} واحد`} />
        <Row label="ذخیرهٔ راهبردی غذا" value={`${fa(p.deposits.stock.food ?? 0, 1)} ماه مصرف`} />
        <Row label="ذخیرهٔ راهبردی نفت" value={`${fa(p.deposits.stock.oil ?? 0, 1)} ماه مصرف`} />
        <Row label="ذخیرهٔ طلا" value={`${fa(p.deposits.gold, 0)} واحد پایه`} />
        <Row label="کانه‌ها / گاز" value={`${fa(p.deposits.ore, 0)} / ${fa(p.deposits.gas, 0)} سال`} />
      </Sect>
      <Sect title="جامعه">
        <Row label="جمعیت / شهری" value={`${faNum(p.pop, 1)} م · ${fa(p.popS.urbanShare, 0)}٪ شهری`} />
        <Row label="موالید / مرگ (در هزار)" value={`${fa(p.popS.birthRate, 1)} / ${fa(p.popS.deathRate, 1)}`} />
        <Row label="امید به زندگی / سواد" value={`${fa(p.popS.lifeExp, 0)} سال · ${fa(p.popS.literacy, 0)}٪`} />
        <Row label="نابرابری (جینی)" value={fa(p.popS.gini, 2)} />
        <Row label="فقر / امنیت غذایی" value={<span>{fa(p.popS.poverty, 0)}٪ · {(p as Country & { foodSec?: number }).foodSec ?? "—"}٪</span>} />
        <Row label="مهاجرت خالص سالانه" value={<span className={p.popS.migration > 0 ? "text-green-400" : "text-red-400"}>{p.popS.migration > 0 ? "+" : ""}{faNum(p.popS.migration, 2)} م</span>} />
        <Row label="مشارکت نیروی کار" value={`${fa(p.popS.laborPart, 1)}٪`} />
        <Row label="دستمزد واقعی (شاخص)" value={faNum(p.popS.realWage, 1)} />
        <Row label="هزینهٔ مستمری ماهانه" value={`${faNum((gdp * p.popS.old * 0.22 * (p.pol.policies["pension_up"] ? 1.5 : 1)) / 12, 1)} میلیارد $`} />
      </Sect>
      <div className="flex gap-2">
        <Btn tone="green" onClick={() => act(Actions.imfLoan)}>درخواست وام IMF</Btn>
        <Btn tone="amber" onClick={() => act(Actions.declareEmergency)}>وضعیت اضطراری</Btn>
      </div>
      {p.sanctionedBy.length > 0 && (
        <div className="rounded-lg border border-red-800/60 bg-red-900/30 p-2.5 text-[11px] leading-5 text-red-300">
          🚫 تحت تحریم {fa(p.sanctionedBy.length, 0)} کشور ({p.sanctionedBy.slice(0, 4).map(x => s.countries[x]?.name).filter(Boolean).join("، ")}{p.sanctionedBy.length > 4 ? " و…" : ""})
        </div>
      )}
      <LineChart data={s.hist.map(h => h.gdp)} color="#34d399" title="روند تولید ناخالص (میلیارد $)" />
      <LineChart data={s.hist.map(h => h.inflation ?? 0)} color="#f87171" title="روند تورم (٪)" unit="٪" />
    </div>
  );
}

// ═══ بازار و تجارت ═══
// MKT-FE10-TK056: تجمیع کندل و بازه‌های زمانی — پنل فقط از وضعیت مرجع می‌خواند
const TF_FA: { per: 1 | 3 | 12; label: string }[] = [
  { per: 1, label: "ماهانه" },
  { per: 3, label: "فصلی" },
  { per: 12, label: "سالانه" },
];
export function MarketPanel({ s, act }: { s: GameState; act: Act }) {
  const [selK, setSelK] = useState<CommodityKey>("oil");
  const [tf, setTf] = useState<1 | 3 | 12>(1);
  const [showExplain, setShowExplain] = useState(false);
  const raw = s.mktHist[selK];
  const shown = tf === 1 ? raw : aggregate(raw, tf);
  const lastAgg = shown[shown.length - 1];
  return (
    <div className="space-y-2.5">
      {/* بازهٔ زمانی + انتخاب کالا */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-xl border border-slate-700/70 bg-slate-900/50 p-0.5">
          {TF_FA.map(t => (
            <button key={t.per} onClick={() => setTf(t.per)}
              className={`rounded-lg px-3 py-1 text-[11px] font-bold transition ${tf === t.per ? "bg-emerald-500/25 text-emerald-200" : "text-slate-400 hover:text-slate-200"}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="text-[10px] text-slate-500">{fa(shown.length, 0)} کندل · منبع: حراج ماهانهٔ معاملات اجراشده</div>
      </div>
      <CandleChart candles={shown} title={`قیمت جهانی: ${COMMODITY_FA[selK]} (${TF_FA.find(t => t.per === tf)!.label})`} />
      {/* خوانش OHLCV کندل آخر (تجمیع‌شده در بازهٔ انتخابی) */}
      {lastAgg && (
        <div className="grid grid-cols-5 gap-1 rounded-xl border border-slate-700/60 bg-slate-900/40 p-1.5 text-center">
          {["افتتاح", "بیشینه", "کمینه", "بسته", "حجم"].map((l, i) => (
            <div key={l}>
              <div className="text-[9px] text-slate-500">{l}</div>
              <div className={`text-[11px] font-bold ${i === 4 ? "text-sky-300" : lastAgg.c >= lastAgg.o ? "text-green-400" : "text-red-400"}`}>
                {i === 4 ? faNum(lastAgg.v, 0) : faNum([lastAgg.o, lastAgg.h, lastAgg.l, lastAgg.c][i], 1)}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-3 gap-1.5">
        {COMMODITIES.map(k => {
          const arr = s.mktHist[k];
          const last = arr[arr.length - 1];
          const chg = arr.length > 1 ? ((last.c - arr[arr.length - 2].c) / arr[arr.length - 2].c) * 100 : 0;
          return (
            <button key={k} onClick={() => setSelK(k)}
              className={`rounded-lg border px-2 py-1.5 text-center transition ${selK === k ? "border-emerald-400 bg-emerald-900/30" : "border-slate-700 bg-slate-800/50 hover:border-slate-500"}`}>
              <div className="text-[10px] text-slate-400">{COMMODITY_FA[k]}</div>
              <div className={`text-xs font-bold ${chg >= 0 ? "text-green-400" : "text-red-400"}`}>{faNum(s.market[k], 1)}</div>
              <div className={`text-[9px] ${chg >= 0 ? "text-green-500" : "text-red-500"}`}>{chg >= 0 ? "▲" : "▼"}{fa(Math.abs(chg), 1)}٪</div>
            </button>
          );
        })}
      </div>
      {/* توضیح علّی (MKT-FE10: پنل با توضیح پیامدها) */}
      <div>
        <button onClick={() => setShowExplain(v => !v)} className="w-full rounded-lg border border-slate-700/60 bg-slate-900/30 px-3 py-1.5 text-[11px] text-slate-400 transition hover:text-slate-200">
          {showExplain ? "▲ بستن توضیح" : "▼ این نمودار چیست و چگونه ساخته می‌شود؟"}
        </button>
        {showExplain && (
          <div className="mt-1 space-y-1.5 rounded-lg border border-slate-700/60 bg-slate-900/40 p-2.5 text-[10.5px] leading-5 text-slate-400">
            <p><b className="text-slate-300">کندل OHLC:</b> هر کندل چهار قیمت دارد — افتتاح (بستهٔ دورهٔ قبل)، بیشینه، کمینه و بسته. بدنهٔ سبز یعنی قیمتِ پایانی بالاتر از آغازین (صعودی) و قرمز یعنی نزولی.</p>
            <p><b className="text-slate-300">ساخت داده:</b> کندل‌ها از معاملات اجراشدهٔ حراج ماهانهٔ بازار جهانی ساخته می‌شوند، نه از دادهٔ جعلی؛ چون حراج «قیمت یکنواخت» است، همهٔ معاملات ماه با یک قیمت تسویه می‌شوند و سایهٔ کندل ≈ فاصلهٔ افتتاح تا بسته است. <b className="text-slate-300">۳۶ کندل نخست، دادهٔ پس‌زمینهٔ آغاز بازی‌اند.</b></p>
            <p><b className="text-slate-300">تجمیع:</b> در حالت فصلی/سالانه، کندل‌های ماهانه تجمیع می‌شوند: افتتاح = اولین، بیشینه/کمینه = بیشینه/کمینه‌ها، بسته = آخرین، حجم = مجموع. حجم = مجموع مقدار معاملات اجراشده (نه دلار).</p>
            <p><b className="text-slate-300">چرا مهم است:</b> روند بلندمدت قیمت‌ها هزینهٔ واردات، درآمد صادرات و تورم داخلی شما را تعیین می‌کند؛ جهش‌های ناگهانی (شوک عرضه/تقاضا یا گلوگاه‌های دریایی) در سایه‌ها دیده می‌شوند.</p>
          </div>
        )}
      </div>
      <Sect title={`قیمت داخلی ما (جهانی × تعرفه/تحریم) — ${COMMODITY_FA[selK]}`}>
        <Row label="قیمت جهانی" value={faNum(s.market[selK], 1)} />
        <Row label="قیمت داخلی" value={faNum(domesticPrice(s, s.countries[s.playerIso], selK), 1)} />
        <Row label="حجم معاملات جهانی" value={faNum(s.mktVolume[selK], 0)} />
      </Sect>
      <Sect title={`دفتر تراکنش‌ها (${fa(s.mktLedger.length, 0)} ردیف اخیر)`}>
        <div className="max-h-28 space-y-0.5 overflow-y-auto">
          {s.mktLedger.slice(-8).reverse().map(l => (
            <div key={l.id} className="flex justify-between text-[10px] text-slate-400">
              <span>{COMMODITY_FA[l.k as keyof typeof COMMODITY_FA] ?? l.k}</span>
              <span>قیمت {faNum(l.price, 1)} · حجم {faNum(l.vol, 0)}</span>
            </div>
          ))}
          {s.mktLedger.length === 0 && <div className="text-[11px] text-slate-500">اولین ماه را صبر کنید…</div>}
        </div>
      </Sect>
      <Sect title="گلوگاه‌های دریایی جهان">
        {s.chokepoints.map(cp => (
          <div key={cp.id} className="flex items-center justify-between py-0.5 text-[11px]">
            <span className="text-slate-300">{cp.name} <span className="text-slate-500">({s.countries[cp.controller]?.name ?? "—"})</span></span>
            <span className={cp.status === "open" ? "text-green-400" : "text-red-400"}>{cp.status === "open" ? "● باز" : "⛔ مختل"}</span>
          </div>
        ))}
      </Sect>
      <Sect title={`مذاکرات تجاری (${fa(s.negots.filter(n => n.status === "active").length, 0)} فعال)`}>
        {s.negots.filter(n => n.status !== "failed").length === 0 && <div className="text-[11px] text-slate-500">روی کشور در نقشه کلیک کنید و از پنل دیپلماسی مذاکره را شروع کنید.</div>}
        {s.negots.filter(n => n.status !== "failed").map(n => <NegotiationCard key={n.id} s={s} n={n} act={act} />)}
      </Sect>
      <Sect title={`معاهدات (${fa(s.treaties.length, 0)})`}>
        {s.treaties.length === 0 && <div className="text-[11px] text-slate-500">معاهده‌ای امضا نشده.</div>}
        {s.treaties.slice(0, 8).map(t => {
          const other = t.parties.find(x => x !== s.playerIso)!;
          const T = s.countries[other];
          const KIND_FA: Record<string, string> = { trade: "تجاری", alliance: "اتحاد", defense: "دفاع مشترک", nonaggression: "عدم‌تجاوز", accession: "الحاق", arms: "کنترل تسلیحات", scientific: "علمی" };
          return (
            <div key={t.id} className="flex items-center justify-between py-0.5 text-[11px]">
              <span className="text-slate-300">{KIND_FA[t.kind]} با {T?.name ?? other} {t.tariff > 0 && <span className="text-slate-500">(تعرفهٔ {fa(t.tariff, 1)}٪)</span>}</span>
              <span className="flex items-center gap-2">
                <span className="text-slate-500">{t.duration > 0 ? `${fa(Math.max(0, t.duration - t.months), 0)} ماهه` : "نامحدود"}</span>
                <button onClick={() => act(st => Actions.breakTreaty(st, t.id))} className="rounded bg-red-900/60 px-1.5 py-0.5 text-[9px] text-red-200 hover:bg-red-800">لغو</button>
              </span>
            </div>
          );
        })}
      </Sect>
    </div>
  );
}

function NegotiationCard({ s, n, act }: { s: GameState; n: Negotiation; act: Act }) {
  const t = s.countries[n.iso];
  const [tariff, setTariff] = useState(n.ourTariffCut);
  const [volume, setVolume] = useState(n.ourVolume);
  const [loan, setLoan] = useState(n.loan);
  if (!t) return null;
  const done = n.status !== "active";
  return (
    <div className={`mb-2 rounded-lg border p-2 ${n.status === "done" ? "border-emerald-600/50 bg-emerald-900/20" : n.status === "failed" ? "border-red-800/50 bg-red-900/20" : "border-slate-600 bg-slate-900/60"}`}>
      <div className="flex items-center justify-between text-[11px]">
        <b className="text-slate-200">{flagOf(t.iso2)} مذاکره با {t.name}</b>
        <span className="text-slate-500">دور {fa(n.round, 0)}/{fa(n.maxRounds, 0)} · اعتماد {fa(n.theirTrust + 50, 0)}</span>
      </div>
      <div className="my-1 text-[10px] leading-5 text-amber-200/80">{n.lastMsg}</div>
      {!done && <>
        <div className="flex justify-between text-[10px] text-slate-400"><span>کاهش تعرفهٔ ما به نفع آن‌ها: {fa(tariff, 1)}٪</span></div>
        <input type="range" min={0} max={10} step={0.5} value={tariff} onChange={e => setTariff(+e.target.value)} className="w-full accent-sky-400" />
        <div className="flex justify-between text-[10px] text-slate-400"><span>حجم تجارت هدف: {faNum(volume, 0)} میلیارد $</span></div>
        <input type="range" min={0} max={40} step={1} value={volume} onChange={e => setVolume(+e.target.value)} className="w-full accent-sky-400" />
        <div className="flex justify-between text-[10px] text-slate-400"><span>وام ما به آن‌ها: {faNum(loan, 0)} میلیارد $</span></div>
        <input type="range" min={0} max={30} step={1} value={loan} onChange={e => setLoan(+e.target.value)} className="w-full accent-sky-400" />
        <div className="mt-1.5 flex gap-1.5">
          <Btn tone="green" onClick={() => act(st => { Actions.updateNegotiation(st, n.id, { ourTariffCut: tariff, ourVolume: volume, loan }); return Actions.submitOffer(st, n.id); })}>پیشنهاد بده</Btn>
          <Btn tone="red" onClick={() => act(st => Actions.cancelNegotiation(st, n.id))}>ترک مذاکره</Btn>
        </div>
      </>}
      {done && <div className="text-[11px] text-slate-400">وضعیت: {n.status === "done" ? "توافق شد ✓" : "شکست خورد"}</div>}
    </div>
  );
}

// ═══ سیاست داخلی ═══
export function PoliticsPanel({ s, act }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const P = p.pol;
  const dem = p.govt === "democracy" || p.govt === "hybrid";
  const govSeats = P.parties.filter(x => P.rulingCoalition.includes(x.id)).reduce((a, x) => a + x.seats, 0);
  return (
    <div className="space-y-2.5">
      <Sect title="نهادها و مشروعیت">
        <div className="mb-1 space-y-1">
          <div className="flex justify-between text-[10px] text-slate-400"><span>مشروعیت نهادی</span><span>{fa(P.legitimacy, 0)}٪</span></div>
          <Bar v={P.legitimacy} color={P.legitimacy > 60 ? "#34d399" : P.legitimacy > 35 ? "#fbbf24" : "#f87171"} />
          <div className="flex justify-between text-[10px] text-slate-400"><span>سطح اعتراض</span><span>{fa(P.protestLevel, 0)}٪</span></div>
          <Bar v={P.protestLevel} color={P.protestLevel > 60 ? "#f87171" : P.protestLevel > 35 ? "#fbbf24" : "#34d399"} />
          <div className="flex justify-between text-[10px] text-slate-400"><span>فساد</span><span>{fa(P.corruption, 0)}٪</span></div>
          <Bar v={P.corruption} color="#f87171" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>آزادی رسانه</span><span>{fa(P.pressFreedom, 0)}٪</span></div>
          <Bar v={P.pressFreedom} color="#60a5fa" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>وفاداری ارتش</span><span>{fa(P.militaryLoyalty, 0)}٪</span></div>
          <Bar v={P.militaryLoyalty} color={P.militaryLoyalty > 50 ? "#34d399" : "#f87171"} />
        </div>
        {P.emergency > 0 && <div className="text-[10px] text-amber-300">حکومت نظامی/وضعیت اضطراری: {fa(P.emergency, 0)} ماه مانده (مشروعیت فرسایشی)</div>}
      </Sect>
      {dem && (
        <Sect title="پارلمان و احزاب">
          <div className="mb-1.5 flex h-3 overflow-hidden rounded">
            {[...P.parties].sort((a, b) => b.seats - a.seats).map(pt => (
              <div key={pt.id} className="flex items-center justify-center text-[8px] font-bold text-white"
                style={{ width: `${pt.seats}%`, background: P.rulingCoalition.includes(pt.id) ? (pt.ideo > 0 ? "#b45309" : "#0e7490") : "#475569" }} title={`${pt.name}: ${pt.seats}`}>
                {pt.seats > 9 ? fa(pt.seats, 0) : ""}
              </div>
            ))}
          </div>
          {P.parties.map(pt => (
            <div key={pt.id} className="flex items-center justify-between py-0.5 text-[11px]">
              <span className={P.rulingCoalition.includes(pt.id) ? "font-bold text-amber-300" : "text-slate-300"}>
                {pt.name} {P.rulingCoalition.includes(pt.id) && "• دولت"}
              </span>
              <span className="text-slate-400">{fa(pt.seats, 0)} کرسی · {fa(pt.pop, 0)}٪</span>
            </div>
          ))}
          <Row label="کرسی‌های ائتلاف حاکم" value={<span className={govSeats >= 51 ? "text-green-400" : "text-red-400"}>{fa(govSeats, 0)} / {fa(P.parliamentSeats, 0)}</span>} />
          {p.elec > 0 && <Row label="انتخابات بعدی" value={`${fa(p.elec, 0)} ماه دیگر`} />}
          {p.elec > 0 && p.elec < 30 && <div className="mt-1.5"><Btn tone="sky" onClick={() => act(Actions.campaignPush)}>کمپین تبلیغاتی سنگین (۰٫۶٪ تولید)</Btn></div>}
          {P.bills.map(b => (
            <div key={b.id} className="mt-1 rounded bg-slate-900/60 px-2 py-1 text-[10px]">
              لایحهٔ «{b.name}» — {b.status === "vote" ? "در رأی‌گیری" : b.status === "passed" ? "مصوب ✓" : "مردود ✗"}
            </div>
          ))}
        </Sect>
      )}
      <Sect title={`سیاست‌های فعال (${fa(Object.keys(P.policies).length, 0)})`}>
        {Object.keys(P.policies).length > 0 ? Object.keys(P.policies).map(id => {
          const d = POLICIES.find(x => x.id === id);
          return (
            <div key={id} className="flex items-center justify-between py-0.5 text-[11px]">
              <span className="text-slate-300">{d?.name ?? id} <span className="text-slate-500">({fa(P.policies[id], 0)} ماه)</span></span>
              <button onClick={() => act(st => Actions.repealPolicy(st, id))} className="rounded bg-slate-700 px-1.5 py-0.5 text-[9px] hover:bg-slate-600">لغو</button>
            </div>
          );
        }) : <div className="text-[11px] text-slate-500">هیچ سیاست خاصی فعال نیست.</div>}
      </Sect>
      <Sect title="قانون اساسی و نهادها (GOV/ELE)">
        <Row label="نظام انتخاباتی" value={p.pol.constitution.electoralSystem === "prorata" ? "نسبی" : p.pol.constitution.electoralSystem === "majoritarian" ? "برنده‌گرا" : "ترکیبی"} />
        <Row label="دورهٔ انتخاباتی / سقف دوره" value={`${fa(p.pol.constitution.term, 0)} ماه · ${p.pol.constitution.termLimit >= 99 ? "نامحدود" : fa(p.pol.constitution.termLimit, 0) + " دوره"} (دورهٔ فعلی: ${fa(p.pol.termCount, 0)})`} />
        <Row label="آستانهٔ اصلاح قانون اساسی" value={`${fa(p.pol.constitution.amendmentThreshold, 0)}٪ کرسی`} />
        <Row label="استقلال قضایی" value={`${fa(p.pol.courtIndependence, 0)}٪`} />
        <div className="mt-1.5 grid grid-cols-3 gap-1.5">
          <Btn tone="sky" onClick={() => act(st => Actions.amendConstitution(st, "system"))}>نظام انتخاباتی</Btn>
          <Btn tone="sky" onClick={() => act(st => Actions.amendConstitution(st, "term"))}>دورهٔ انتخابات</Btn>
          <Btn tone="sky" onClick={() => act(st => Actions.amendConstitution(st, "termLimit"))}>سقف دوره</Btn>
        </div>
      </Sect>
      <Sect title="کابینه (شایستگی وزرا)">
        {Object.entries(p.pol.cabinet).map(([k, m]) => (
          <div key={k} className="flex items-center justify-between py-0.5 text-[11px]">
            <span className="text-slate-300">{k === "defense" ? "دفاع" : k === "economy" ? "اقتصاد" : k === "foreign" ? "خارجه" : "کشور"} — {m.name}</span>
            <span className="flex items-center gap-2">
              <span className={m.comp > 60 ? "text-green-400" : m.comp > 40 ? "text-amber-400" : "text-red-400"}>{fa(m.comp, 0)}٪</span>
              <button onClick={() => act(st => Actions.appointMinister(st, k))} className="rounded bg-slate-700 px-1.5 py-0.5 text-[9px] hover:bg-slate-600">تعویض</button>
            </span>
          </div>
        ))}
        <div className="mt-1.5"><Btn tone="sky" onClick={() => act(Actions.appointJudges)}>انتصاب قضات مستقل (استقلال +۶)</Btn></div>
      </Sect>
      <Sect title="سازمان‌های بین‌المللی — عضویت">
        {s.orgs.map(o => {
          const member = o.members.includes(p.iso3);
          return (
            <div key={o.id} className="flex items-center justify-between py-0.5 text-[11px]">
              <span className="text-slate-300">{o.fa} <span className="text-slate-500">({fa(o.members.length, 0)})</span></span>
              {member ? (
                <button onClick={() => act(st => Actions.leaveOrg(st, o.id))} className="rounded bg-red-900/60 px-1.5 py-0.5 text-[9px] text-red-200 hover:bg-red-800">خروج</button>
              ) : (
                <button onClick={() => act(st => Actions.joinOrg(st, o.id))} className="rounded bg-slate-700 px-1.5 py-0.5 text-[9px] hover:bg-slate-600">پیوستن</button>
              )}
            </div>
          );
        })}
        <div className="mt-1.5"><Btn tone="green" onClick={() => act(st => Actions.foundOrg(st, "بلوک " + p.name))}>تأسیس سازمان جدید (۲ متحد + ۱٪ تولید)</Btn></div>
      </Sect>
      <Sect title="اجرای سیاست جدید">
        <div className="space-y-1">
          {POLICIES.filter(d => !P.policies[d.id]).map(d => (
            <button key={d.id} onClick={() => act(st => Actions.enactPolicy(st, d.id))}
              className="w-full rounded-lg bg-slate-900/60 px-2 py-1.5 text-right transition hover:bg-slate-700/70">
              <span className="flex items-center justify-between text-[11px] font-bold text-slate-200">
                {d.name}
                <span className={d.costPct >= 0 ? "text-red-400" : "text-green-400"}>{d.costPct >= 0 ? "−" : "+"}{fa(Math.abs(d.costPct * 100), 0)}٪ تولید/سال</span>
              </span>
              <span className="block text-[9px] text-slate-500">{d.desc} [{d.cat}]</span>
            </button>
          ))}
        </div>
      </Sect>
      <LineChart data={s.hist.map(h => h.approval)} color="#fbbf24" title="روند محبوبیت (٪)" unit="٪" />
    </div>
  );
}

// ═══ نظامی ═══
export function MilitaryPanel({ s, act }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const f = p.forces;
  const myWars = s.wars.filter(w => w.a === p.iso3 || w.b === p.iso3);
  const occN = occupiedByMe(s);
  const anxN = annexedByMe(s);
  return (
    <div className="space-y-2.5">
      {/* راهنمای فتح خاک (GAM) — زنجیرهٔ اقدام: جنگ → پیشروی ۱۰۰٪ → اشغال → الحاق */}
      <div className="rounded-xl border border-sky-800/60 bg-sky-950/30 p-2.5 text-[10px] leading-5 text-sky-200">
        <b className="text-sky-300">🗺 چگونه سرزمین بگیرم؟</b><br />
        ۱) در پنل 🤝 دیپلماسی روی کشور هدف کلیک و «اعلان جنگ» کنید<br />
        ۲) اینجا اسلایدر «تخصیص نیرو» هر جبهه را بالا ببرید تا پیشروی به ۱۰۰٪ برسد و استان <b>اشغال</b> شود<br />
        ۳) کنار استان اشغالی، دکمهٔ سبز «🚩 الحاق» را بزنید تا رسماً خاک شما شود
        {occN > 0 && <span className="font-bold text-emerald-300"> — الان {fa(occN, 0)} استان آمادهٔ الحاق دارید!</span>}
      </div>
      <Sect title="نیروهای مسلح">
        <Row label="ارتش کل (رتبه)" value={`${faNum(p.army, 0)} هزار · #${fa(milRank(s, p.iso3), 0)}`} />
        <Row label="زمینی / دریایی / هوایی" value={`${faNum(f.ground, 0)} / ${faNum(f.navy, 0)} / ${faNum(f.air, 0)}`} />
        <div className="mt-1 space-y-1">
          <div className="flex justify-between text-[10px] text-slate-400"><span>آمادگی رزمی</span><span>{fa(f.readiness, 0)}٪</span></div>
          <Bar v={f.readiness} color={f.readiness > 60 ? "#34d399" : "#fbbf24"} />
          <div className="flex justify-between text-[10px] text-slate-400"><span>کیفیت تجهیزات</span><span>{fa(f.equipment, 0)}٪</span></div>
          <Bar v={f.equipment} color="#60a5fa" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>بسیج</span><span>{fa(f.mobilization, 0)}٪</span></div>
          <Bar v={f.mobilization} color="#f87171" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>لجستیک/انبارها</span><span>{fa(f.depots, 0)}٪</span></div>
          <Bar v={f.depots} color="#a78bfa" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>فرماندهی</span><span>{fa(f.commanders, 0)}٪</span></div>
          <Bar v={f.commanders} color="#f472b6" />
        </div>
        <Row label="دکترین" value={DOCTRINE_FA[f.doctrine]} />
      </Sect>
      <div className="grid grid-cols-2 gap-1.5">
        {(Object.keys(DOCTRINE_FA) as (keyof typeof DOCTRINE_FA)[]).map(d => (
          <Btn key={d} tone={f.doctrine === d ? "green" : "slate"} onClick={() => act(st => Actions.setDoctrine(st, d))}>{DOCTRINE_FA[d]}</Btn>
        ))}
      </div>
      {slider("بودجهٔ تسلیحاتی", f.procurement, 25, 1, "٪", Actions.setProcurement, act, "تجهیزات و آمادگی بالا می‌رود")}
      <div className="grid grid-cols-2 gap-1.5">
        <Btn tone="sky" onClick={() => act(st => Actions.recruit(st, 20))}>سربازگیری +۲۰ هزار</Btn>
        <Btn tone="sky" onClick={() => act(st => Actions.recruit(st, 50))}>+۵۰ هزار</Btn>
        <Btn tone="amber" onClick={() => act(Actions.modernize)}>نوسازی تسلیحات</Btn>
        <Btn tone={p.nuclearArmed ? "slate" : "amber"} onClick={() => act(Actions.nuclearStep)}>{p.nuclearArmed ? "هسته‌ای ✓" : `برنامهٔ هسته‌ای (${fa(p.nuclear, 0)}٪)`}</Btn>
      </div>
      <Sect title={`جنگ‌های جاری (${fa(myWars.length, 0)})`}>
        {myWars.length === 0 && <div className="text-[11px] text-slate-500">در صلح هستید. برای گسترش مرزها: کشور هدف را در نقشه انتخاب → پنل 🤝 دیپلماسی → «اعلان جنگ».</div>}
        {occN + anxN > 0 && (
          <div className="mb-2 grid grid-cols-2 gap-1.5">
            <div className="rounded-lg border border-amber-800/50 bg-amber-950/30 p-1.5 text-center">
              <div className="text-[9px] text-amber-300/80">استان تحت اشغال</div>
              <div className="text-sm font-black text-amber-300">{fa(occN, 0)}</div>
            </div>
            <div className="rounded-lg border border-emerald-800/50 bg-emerald-950/30 p-1.5 text-center">
              <div className="text-[9px] text-emerald-300/80">استان الحاق‌شده به خاک</div>
              <div className="text-sm font-black text-emerald-300">{fa(anxN, 0)}</div>
            </div>
          </div>
        )}
        {myWars.map(w => {
          const A = s.countries[w.a], B = s.countries[w.b];
          const iAmA = w.a === p.iso3;
          const enemy = iAmA ? B : A;
          const myScore = iAmA ? w.score : -w.score;
          const fronts = w.fronts.map(ff => {
            const prov = (s.provinces[w.b] ?? []).find(pp => pp.id === ff.prov);
            return { ...ff, name: prov?.name ?? ff.prov, occ: prov?.occupiedBy };
          });
          // همهٔ استان‌های دشمن که ارتش ما رویشان ایستاده (حتی اگر جبهه جلو رفته) — مسیر الحاق
          const occupiedNow = iAmA && enemy
            ? (s.provinces[enemy.iso3] ?? []).filter(pp => pp.occupiedBy === p.iso3)
            : [];
          return (
            <div key={`${w.a}-${w.b}`} className="mb-2 rounded-lg border border-red-900/50 bg-red-950/30 p-2">
              <div className="flex items-center justify-between text-[11px]">
                <b className="text-red-300">⚔ {A?.name} × {B?.name}</b>
                <span className="text-slate-400">{fa(w.months, 0)} ماه · {w.aims === "total" ? "جنگ تمام‌عیار" : "محدود"}</span>
              </div>
              <Row label="برتری جبهه" value={<span className={myScore > 0 ? "text-green-400" : "text-red-400"}>{myScore > 0 ? "ما" : enemy?.name} ({fa(Math.abs(myScore), 0)})</span>} />
              <Row label="تلفات (ما/آن‌ها)" value={`${faNum(iAmA ? w.casA : w.casB, 0)} / ${faNum(iAmA ? w.casB : w.casA, 0)} هزار`} />
              <Row label="خستگی جنگی (ما/آن‌ها)" value={`${fa(iAmA ? w.exA : w.exB, 0)}٪ / ${fa(iAmA ? w.exB : w.exA, 0)}٪`} />
              {w.blockade > 0 && <Row label="بلوکاژ" value={w.blockade === 2 ? "کامل فعال" : "دریایی فعال"} />}
              <Row label="آزمایشگاه‌های جنگی" value={`${fa(w.theaters, 0)} جبههٔ مجزا ${w.theaters > 1 ? "(جریمهٔ تدارکات)" : ""}`} />
              {w.orderQueue.length > 0 && <Row label="فرمان در راه" value={w.orderQueue.map(o => o.kind === "blockade" ? "بلوکاژ" : "بسیج").join("، ") + ` (${fa(w.orderQueue[0].monthsLeft, 0)} ماه)`} />}
              {fronts.length > 0 && <div className="mt-1 space-y-1">
                <div className="text-[10px] text-slate-400">جبهه‌ها (تخصیص نیرو = سرعت پیشروی):</div>
                {fronts.map((ff, fi) => (
                  <div key={ff.prov}>
                    <div className="flex justify-between text-[9px] text-slate-400">
                      <span>{ff.name}{ff.occ ? " (اشغال‌شده)" : ""}</span>
                      <span>{fa(ff.prog, 0)} · نیروی ما {fa(iAmA ? ff.committedA : ff.committedB, 0)}٪</span>
                    </div>
                    <Bar v={(ff.prog + 100) / 2} color={ff.prog > 0 ? (iAmA ? "#34d399" : "#f87171") : iAmA ? "#f87171" : "#34d399"} />
                    <div className="flex gap-1">
                      <input type="range" min={5} max={90} value={iAmA ? ff.committedA : ff.committedB}
                        onChange={e => act(st => Actions.reallocFront(st, s.wars.indexOf(w), ff.prov, +e.target.value))}
                        className="w-full accent-amber-400" title={`تخصیص نیرو به جبههٔ ${ff.name} (${fi})`} />
                    </div>
                    {ff.occ === p.iso3 && iAmA && (
                      <Btn tone="green" onClick={() => act(st => Actions.annexProvince(st, ff.prov))}>🚩 الحاق استان {ff.name} به خاک ما</Btn>
                    )}
                    {!iAmA && ff.occ && ff.occ !== p.iso3 && (
                      <div className="text-[9px] font-bold text-red-400">⚠ این استانِ ما در اشغال دشمن است — با تخصیص نیرو بالاتر، جبهه را پس بگیرید</div>
                    )}
                  </div>
                ))}
              </div>}
              {occupiedNow.length > 0 && (
                <div className="mt-1.5 rounded-lg border border-emerald-800/60 bg-emerald-950/30 p-1.5">
                  <div className="mb-1 text-[10px] font-black text-emerald-300">🚩 استان‌های اشغال‌شدهٔ شما — آمادهٔ الحاق رسمی:</div>
                  <div className="grid grid-cols-1 gap-1">
                    {occupiedNow.map(op => (
                      <Btn key={op.id} tone="green" onClick={() => act(st => Actions.annexProvince(st, op.id))}>
                        الحاق «{op.name}» به خاک ما {op.insurgency > 50 ? "(⚠ قیام در حال رشد!)" : ""}
                      </Btn>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                <Btn tone="sky" onClick={() => act(st => Actions.offerPeace(st, w.a === p.iso3 ? w.b : w.a))}>پیشنهاد صلح</Btn>
                <Btn tone="amber" onClick={() => act(st => Actions.blockade(st, w.a === p.iso3 ? w.b : w.a))}>بلوکاژ</Btn>
                <Btn tone="red" onClick={() => act(Actions.totalWar)}>جنگ تمام‌عیار</Btn>
              </div>
            </div>
          );
        })}
      </Sect>
      <Btn tone="sky" onClick={() => act(Actions.trainGovernors)}>آموزش استانداران (زیرساخت سریع‌تر، ناآرامی کمتر)</Btn>
      {!p.nuclearArmed && p.nuclear > 0 && (
        <div className="rounded-lg border border-amber-800/50 bg-amber-950/30 p-2.5">
          <div className="flex justify-between text-[10px] text-amber-300"><span>پیشرفت برنامهٔ هسته‌ای</span><span>{fa(p.nuclear, 0)}٪</span></div>
          <Bar v={p.nuclear} color="#fbbf24" />
        </div>
      )}
    </div>
  );
}

// ═══ دیپلماسی ═══
export function DiplomacyPanel({ s, act }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const target = s.sel && s.sel !== p.iso3 ? s.countries[s.sel] : null;
  const rels = Object.entries(p.rel).map(([iso, v]) => ({ iso, v, c: s.countries[iso] })).filter(x => x.c).sort((a, b) => b.v - a.v);
  const myOrgs = s.orgs.filter(o => o.members.includes(p.iso3));
  return (
    <div className="space-y-2.5">
      {target ? (
        <Sect title={`اقدام دربارهٔ ${flagOf(target.iso2)} ${target.name}`}>
          <Row label="روابط فعلی" value={<span className={relGet(s, p.iso3, target.iso3) > 20 ? "text-green-400" : relGet(s, p.iso3, target.iso3) < -20 ? "text-red-400" : ""}>{fa(relGet(s, p.iso3, target.iso3), 0)}</span>} />
          <Row label="نظام حکومتی" value={GOV_FA[target.govt]} />
          <Row label="تحریم ما علیه او" value={target.sanctionedBy.includes(p.iso3) ? "فعال" : "—"} />
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <Btn tone="sky" onClick={() => act(st => Actions.improveRel(st, target.iso3))}>دیپلماسی فعال</Btn>
            <Btn tone="green" onClick={() => act(st => Actions.gift(st, target.iso3))}>بستهٔ کمک مالی</Btn>
            <Btn tone="sky" onClick={() => act(st => Actions.treaty(st, target.iso3, "nonaggression"))}>پیمان عدم‌تجاوز</Btn>
            <Btn tone="sky" onClick={() => act(st => Actions.treaty(st, target.iso3, "defense"))}>پیمان دفاع مشترک</Btn>
            <Btn tone="sky" onClick={() => act(st => Actions.treaty(st, target.iso3, "scientific"))}>همکاری علمی</Btn>
            <Btn tone="green" onClick={() => act(st => Actions.startNegotiation(st, target.iso3))}>مذاکرهٔ تجاری</Btn>
            <Btn tone="amber" onClick={() => act(st => Actions.launchIntel(st, target.iso3, "spy"))}>جاسوس بفرست</Btn>
            <Btn tone="amber" onClick={() => act(st => Actions.launchIntel(st, target.iso3, "cyber"))}>حملهٔ سایبری</Btn>
            <Btn tone="slate" onClick={() => act(st => target.sanctionedBy.includes(p.iso3) ? Actions.liftSanction(st, target.iso3) : Actions.sanction(st, target.iso3))}>
              {target.sanctionedBy.includes(p.iso3) ? "لغو تحریم" : "تحریم"}
            </Btn>
            <Btn tone="red" onClick={() => act(st => Actions.declareWar(st, target.iso3))}>اعلان جنگ</Btn>
          </div>
        </Sect>
      ) : <div className="rounded-xl border border-slate-700 bg-slate-800/40 p-2.5 text-[11px] text-slate-400">روی یک کشور در نقشه کلیک کنید تا اقدامات دیپلماتیک نشان داده شود.</div>}
      <Sect title="متحدین و شرکا">
        <Row label="متحدین" value={p.allies.length ? p.allies.map(a => s.countries[a]?.name).join("، ") : "—"} />
        <Row label="شریکان تجاری" value={`${fa(p.trade.length, 0)} کشور`} />
        <Row label="تحریم‌کنندگان" value={p.sanctionedBy.length ? p.sanctionedBy.map(a => s.countries[a]?.name).join("، ") : "—"} />
      </Sect>
      <Sect title="سازمان‌های بین‌المللی">
        {myOrgs.length === 0 && <div className="text-[11px] text-slate-500">عضویتی در سازمان‌ها ندارید.</div>}
        {myOrgs.map(o => (
          <div key={o.id} className="py-0.5 text-[11px]">
            <span className="font-bold text-slate-200">{o.fa}</span>
            <span className="text-slate-500"> — {fa(o.members.length, 0)} عضو{o.permanent.includes(p.iso3) ? " · عضو دائم" : ""}</span>
          </div>
        ))}
        {s.orgs.find(o => o.id === "UN")?.resolutions.slice(-3).map(r => (
          <div key={r.id} className="mt-0.5 text-[10px] text-slate-500">{r.passed ? "✓" : "✗ (وتو)"} {r.text}</div>
        ))}
      </Sect>
      <Sect title="روابط (بیشترین/کمترین)">
        {rels.slice(0, 4).map(r => <Row key={r.iso} label={r.c!.name} value={<span className="text-green-400">+{fa(r.v, 0)}</span>} />)}
        {rels.slice(-4).map(r => <Row key={r.iso} label={r.c!.name} value={<span className="text-red-400">{fa(r.v, 0)}</span>} />)}
      </Sect>
    </div>
  );
}

// ═══ فناوری ═══
export function TechPanel({ s, act }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const T = p.tec;
  return (
    <div className="space-y-2.5">
      <Sect title="ظرفیت پژوهش">
        <Row label="امتیاز پژوهش انباشته" value={faNum(T.rp, 0)} />
        <Row label="بودجهٔ پژوهش" value={`${fa(T.funding, 1)}٪ بودجه`} />
        <Row label="سرعت جذب فناوری خارجی" value={`${fa(T.diffusion, 0)}٪`} />
        {slider("بودجهٔ پژوهش", T.funding, 10, 0.5, "٪", Actions.setResearch, act)}
      </Sect>
      {TECH_DOMAINS.map(dom => {
        const lv = T.lv[dom.id] ?? 1;
        const active = T.active.find(a => a.id.split("_")[0] === dom.id);
        return (
          <div key={dom.id} className="rounded-xl border border-slate-700/60 bg-slate-800/40 p-2.5">
            <div className="flex items-center justify-between">
              <b className="text-xs text-slate-200">{dom.name}</b>
              <span className="text-[10px] text-slate-400">سطح {fa(lv, 0)}/۱۰</span>
            </div>
            <div className="mt-1 flex gap-0.5">
              {Array.from({ length: 10 }).map((_, i) => <div key={i} className={`h-2 flex-1 rounded-sm ${i < lv ? "bg-cyan-400" : "bg-slate-700"}`} />)}
            </div>
            <div className="mt-1 text-[10px] text-slate-400">
              {lv < 10 ? `فناوری بعدی: ${TECH_NAMES[dom.id]?.[lv] ?? "—"}` : "سقف دستیابی"}
            </div>
            {active ? (
              <div className="mt-1 text-[10px] text-amber-300">🔬 در حال تحقیق: {fa(active.monthsLeft, 0)} ماه مانده</div>
            ) : (
              <div className="mt-1.5"><Btn tone="sky" onClick={() => act(st => Actions.startResearch(st, dom.id))}>شروع تحقیق ({8 + lv * 4} امتیاز)</Btn></div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ═══ اطلاعات ═══
export function IntelPanel({ s, act }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const target = s.sel && s.sel !== p.iso3 ? s.countries[s.sel] : null;
  const vis = target ? (p.intel.visibility[target.iso3] ?? 0) : -1;
  const VIS_FA = ["—", "تخمین کلی", "دادهٔ تقریبی", "اطلاعات دقیق"];
  return (
    <div className="space-y-2.5">
      <Sect title="سازمان اطلاعات">
        <div className="space-y-1">
          <div className="flex justify-between text-[10px] text-slate-400"><span>ضدجاسوسی</span><span>{fa(p.intel.counterintel, 0)}٪</span></div>
          <Bar v={p.intel.counterintel} color="#a78bfa" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>پنهان‌کاری ما</span><span>{fa(p.intel.secrecy, 0)}٪</span></div>
          <Bar v={p.intel.secrecy} color="#60a5fa" />
        </div>
        <div className="mt-1.5"><Btn tone="sky" onClick={() => act(Actions.fundCounterintel)}>تقویت ضدجاسوسی (۰٫۳٪ تولید)</Btn></div>
      </Sect>
      {target && (
        <Sect title={`دید اطلاعاتی نسبت به ${target.name}`}>
          <Row label="سطح دید" value={VIS_FA[Math.max(0, vis)]} />
          {vis < 3 && <div className="text-[10px] text-slate-500">برای دید دقیق‌تر، جاسوس/ماهواره بفرستید یا همکاری اطلاعاتی کنید.</div>}
          {target && vis > 0 && (
            <>
              <Row label="تقریب ارتش" value={vis >= 2 ? `${faNum(target.army, 0)} هزار` : `${faNum(target.army * (0.7 + (1 - vis) * 0.5), 0)} ~ هزار`} />
              <Row label="تقریب ثبات" value={vis >= 2 ? `${fa(target.stability, 0)}٪` : `${fa(target.stability * (0.75 + (1 - vis) * 0.4), 0)} ~ ٪`} />
              {vis >= 3 && <>
                <Row label="خزانه واقعی" value={`${faNum(target.treasury, 0)} میلیارد $`} />
                <Row label="برنامهٔ هسته‌ای" value={`${fa(target.nuclear, 0)}٪`} />
                <Row label="فساد/اعتراض" value={`${fa(target.pol.corruption, 0)}٪ / ${fa(target.pol.protestLevel, 0)}٪`} />
              </>}
            </>
          )}
          <div className="mt-1.5 grid grid-cols-2 gap-1.5">
            <Btn tone="sky" onClick={() => act(st => Actions.launchIntel(st, target.iso3, "spy"))}>جاسوس (۳ ماه)</Btn>
            <Btn tone="red" onClick={() => act(st => Actions.launchIntel(st, target.iso3, "cyber"))}>سایبری (۳ ماه)</Btn>
            <Btn tone="sky" onClick={() => act(st => Actions.launchIntel(st, target.iso3, "sat"))}>ماهواره (۴ ماه)</Btn>
            <Btn tone="green" onClick={() => act(st => Actions.launchIntel(st, target.iso3, "coop"))}>همکاری (۲ ماه)</Btn>
          </div>
        </Sect>
      )}
      <Sect title="عملیات جاری">
        {p.intel.ops.length === 0 && <div className="text-[11px] text-slate-500">عملیاتی فعال نیست.</div>}
        {p.intel.ops.map(o => (
          <div key={o.id} className="py-0.5 text-[11px] text-slate-300">
            {o.kind === "spy" ? "🕵 جاسوسی" : o.kind === "cyber" ? "💻 سایبری" : o.kind === "sat" ? "🛰 ماهواره" : "🤝 همکاری"} در {s.countries[o.target]?.name} — {fa(o.monthsLeft, 0)} ماه مانده
          </div>
        ))}
      </Sect>
      <Sect title="چشم‌انداز جهان">
        <Row label="CO₂ جهانی" value={`${fa(s.co2, 0)} ppm`} />
        <Row label="گرمایش" value={`+${fa(s.tempAnomaly, 2)}°C`} />
      </Sect>
    </div>
  );
}

// ═══ اقلیم و محیط‌زیست ═══
export function EnvPanel({ s }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const E = p.env;
  return (
    <div className="space-y-2.5">
      <Sect title="اقلیم جهانی">
        <Row label="دی‌اکسیدکربن" value={`${fa(s.co2, 0)} ppm`} />
        <Row label="دمای جهانی (انحراف)" value={<span className={s.tempAnomaly > 1.5 ? "text-red-400" : "text-amber-400"}>+{fa(s.tempAnomaly, 2)}°C</span>} />
        <div className="mt-1 text-[10px] text-slate-500">با افزایش دما، خشکسالی‌ها و فاجعه‌ها بیشتر می‌شوند؛ سیاست‌های سبز و انرژی تجدیدپذیر ریسک را کم می‌کند.</div>
      </Sect>
      <Sect title="محیط‌زیست کشور">
        <div className="space-y-1">
          <div className="flex justify-between text-[10px] text-slate-400"><span>سهم تجدیدپذیر برق</span><span>{fa(E.renewable, 0)}٪</span></div>
          <Bar v={E.renewable} color="#34d399" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>آلودگی</span><span>{fa(E.pollution, 0)}</span></div>
          <Bar v={E.pollution} color="#f87171" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>تنش آبی</span><span>{fa(E.water, 0)}</span></div>
          <Bar v={E.water} color="#60a5fa" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>پوشش جنگلی</span><span>{fa(E.forest, 0)}٪</span></div>
          <Bar v={E.forest} color="#22c55e" />
          <div className="flex justify-between text-[10px] text-slate-400"><span>آسیب‌پذیری فاجعه</span><span>{fa(E.disasterExp, 0)}</span></div>
          <Bar v={E.disasterExp} color="#fbbf24" />
        </div>
        <Row label="انتشار سرانهٔ CO₂" value={`${fa(E.co2, 1)} تن`} />
      </Sect>
      <Sect title="زنجیره‌های رویداد اخیر">
        {s.chains.length === 0 && <div className="text-[11px] text-slate-500">زنجیرهٔ علّی فعالی نیست.</div>}
        {s.chains.slice(-5).map(c => (
          <div key={c.id} className="py-0.5 text-[10px] text-slate-400">{c.steps.join(" ← ")} {c.current < c.steps.length ? `(در حال وقوع: ${c.steps[c.current]})` : ""}</div>
        ))}
      </Sect>
      <Sect title="اقدام پیشنهادی">
        <div className="text-[10px] leading-5 text-slate-400">
          در پنل «سیاست» سیاست‌های «انقلاب سبز» و «مالیات کربن» را فعال کنید؛ در پنل «فناوری» دامنهٔ انرژی را بالا ببرید تا تجدیدپذیرها و تاب‌آوری فاجعه بهبود یابد.
        </div>
      </Sect>
    </div>
  );
}

// ═══ استان‌ها و زیرساخت ═══
export function ProvincePanel({ s, act }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const provs = s.provinces[p.iso3] ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  return (
    <div className="space-y-2.5">
      <Sect title="وضعیت ملی">
        <Row label="نگهداشت زیرساخت" value={`${fa(p.urb.maintenance, 0)}٪`} />
        <Row label="پروژه‌های در حال ساخت" value={`${fa(p.urb.projects.length, 0)} / ۳`} />
        {p.urb.projects.map(pr => (
          <div key={pr.id} className="text-[10px] text-slate-400">{pr.cat} — {provs.find(x => x.id === pr.prov)?.name} · {fa(pr.monthsLeft, 0)} ماه مانده</div>
        ))}
      </Sect>
      {provs.length === 0 && <div className="rounded-xl border border-slate-700 bg-slate-800/40 p-2.5 text-[11px] text-slate-400">برای کشور شما لایهٔ استانی تعریف نشده است.</div>}
      {provs.map(pr => (
        <div key={pr.id} className="rounded-xl border border-slate-700/60 bg-slate-800/40 p-2.5">
          <button className="flex w-full items-center justify-between" onClick={() => setOpenId(openId === pr.id ? null : pr.id)}>
            <span className="text-xs font-bold text-slate-100">{pr.name} <span className="text-slate-500">({pr.city} · {TERRAIN_FA[pr.terrain]})</span></span>
            <span className="text-[10px] text-slate-400">{openId === pr.id ? "▲" : "▼"}</span>
          </button>
          <div className="mt-1 grid grid-cols-3 gap-1.5 text-[10px]">
            <div className="rounded bg-slate-900/60 p-1.5">جمعیت: {faNum(pr.pop, 1)} م</div>
            <div className="rounded bg-slate-900/60 p-1.5">سهم تولید: {fa(pr.gdpShare * 100, 0)}٪</div>
            <div className="rounded bg-slate-900/60 p-1.5">{pr.resKey ? `منبع: ${RES_FA[pr.resKey.toUpperCase()] ?? "—"}` : "زمین کشاورزی: " + fa(pr.farmland * 100, 0) + "٪"}</div>
          </div>
          <div className="mt-1 space-y-1">
            <div className="flex justify-between text-[10px] text-slate-400"><span>زیرساخت</span><span>{fa(pr.infra, 0)}</span></div>
            <Bar v={pr.infra} color="#60a5fa" />
            <div className="flex justify-between text-[10px] text-slate-400"><span>آرامش</span><span>{fa(100 - pr.unrest, 0)}</span></div>
            <Bar v={100 - pr.unrest} color={pr.unrest > 50 ? "#f87171" : "#34d399"} />
            {pr.insurgency > 0 && <div className="flex justify-between text-[10px] text-red-400"><span>چریکی/اشغال</span><span>{fa(pr.insurgency, 0)}</span></div>}
          </div>
          {pr.occupiedBy && <div className="mt-1 text-[10px] text-red-400">اشغال توسط {s.countries[pr.occupiedBy]?.name}</div>}
          {openId === pr.id && (
            <div className="mt-2 space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <Btn tone="sky" onClick={() => act(st => Actions.buildProject(st, pr.id, "جاده و پل"))}>جاده و پل (۱۲ ماه)</Btn>
                <Btn tone="sky" onClick={() => act(st => Actions.buildProject(st, pr.id, "ریل"))}>ریل (۲۰ ماه)</Btn>
                <Btn tone="sky" onClick={() => act(st => Actions.buildProject(st, pr.id, "سد و آب"))}>سد و آب (۱۸ ماه)</Btn>
                <Btn tone="sky" onClick={() => act(st => Actions.buildProject(st, pr.id, "بندر"))}>بندر (۱۵ ماه)</Btn>
              </div>
              <Btn tone="green" onClick={() => act(st => Actions.provinceInvest(st, pr.id))}>تزریق بودجهٔ استانی (کاهش ناآرامی)</Btn>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ═══ نمای کلی برای مودال کشور ═══
export function CountryCard({ s, iso, act }: { s: GameState; iso: string; act: Act }) {
  const p = s.countries[s.playerIso];
  const t = s.countries[iso];
  if (!p || !t || iso === p.iso3) return null;
  const vis = p.intel.visibility[iso] ?? 0;
  const rel = relGet(s, p.iso3, iso);
  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center gap-2">
        <span className="text-3xl">{flagOf(t.iso2)}</span>
        <div>
          <div className="text-base font-black text-white">{t.name}</div>
          <div className="text-[10px] text-slate-400">{GOV_FA[t.govt]} · {t.iso3}</div>
        </div>
        <div className={`ms-auto rounded-lg px-2 py-1 text-[11px] font-bold ${rel > 20 ? "bg-green-900/60 text-green-300" : rel < -20 ? "bg-red-900/60 text-red-300" : "bg-slate-700 text-slate-300"}`}>
          روابط: {fa(rel, 0)}
        </div>
      </div>
      <Row label="تولید ناخالص" value={`${faNum(gdpB(t), 0)} میلیارد $ (رتبهٔ ${fa(gdpRank(s, iso), 0)})`} />
      <Row label="جمعیت" value={`${faNum(t.pop, 1)} میلیون`} />
      <Row label="قدرت نظامی" value={`#${fa(milRank(s, iso), 0)} جهان`} />
      <Row label="منابع" value={t.res.length ? t.res.map(r => RES_FA[r]).join("، ") : "—"} />
      {vis >= 1 && <Row label="ثبات/محبوبیت" value={`${fa(t.stability, 0)}٪ / ${fa(t.approval, 0)}٪`} />}
      {vis >= 2 && <Row label="تورم/بیکاری" value={`${fa(t.macro.inflation, 1)}٪ / ${fa(t.macro.unemployment, 1)}٪`} />}
      {vis >= 3 && <Row label="خزانه/بدهی" value={`${faNum(t.treasury, 0)} / ${faNum(t.debt, 0)} میلیارد $`} />}
      {(() => {
        const snap = s.snapshots.length >= 2 ? s.snapshots[s.snapshots.length - 2] : null;
        if (!snap) return null;
        const before = snap.gdp[iso], now = gdpB(t);
        const chg = before ? ((now - before) / before) * 100 : 0;
        return <Row label="تولید نسبت به ۲ سال پیش" value={<span className={chg >= 0 ? "text-green-400" : "text-red-400"}>{chg >= 0 ? "+" : ""}{fa(chg, 1)}٪</span>} />;
      })()}
      {vis === 0 && <div className="text-[10px] text-slate-500">دادهٔ دقیق موجود نیست — از پنل اطلاعات جاسوس بفرستید.</div>}
      <div className="grid grid-cols-2 gap-1.5 pt-1">
        <Btn tone="sky" onClick={() => act(st => Actions.improveRel(st, iso))}>بهبود روابط</Btn>
        <Btn tone="green" onClick={() => act(st => Actions.startNegotiation(st, iso))}>مذاکرهٔ تجاری</Btn>
      </div>
    </div>
  );
}

// ═══ جامعه و شبیه‌سازی عمیق (WBS M2: POP/RES/AGR/IND/MAC/TRD — پنل یکپارچه) ═══
const TONE_CLASS: Record<string, string> = {
  good: "text-emerald-300", bad: "text-red-300", warn: "text-amber-300", neutral: "text-slate-200",
};
const TONE_DOT: Record<string, string> = { good: "g", bad: "r", warn: "y", neutral: "g" };

function FeedBlock({ sec }: { sec: FeedSection }) {
  return (
    <div className="glass rounded-2xl p-3 fade-up">
      <div className="sect-title mb-2">{sec.title}</div>
      <div className="space-y-1">
        {sec.rows.map((r, i) => (
          <div key={i} className="flex items-center justify-between gap-2 text-[11px] leading-5">
            <span className="muted flex items-center gap-1.5 shrink-0">
              <span className={`dot ${TONE_DOT[r.tone ?? "neutral"]}`} />{r.k}
            </span>
            <span className="mx-1 hidden flex-1 border-b border-dotted sm:block" style={{ borderColor: "rgba(148,163,184,0.18)" }} />
            <span className={`font-bold ${TONE_CLASS[r.tone ?? "neutral"]}`}>{r.v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SimPanel({ s }: { s: GameState; act?: Act }) {
  const [dom, setDom] = useState<string>("pop");
  const p = s.countries[s.playerIso];
  const feeds = simFeeds(s, p);
  const deep = deepFeeds(s, p);
  const DOM_MAP: Record<string, { name: string; icon: string; secs: FeedSection[] }> = {
    pop: { name: "جمعیت و جامعه", icon: "👥", secs: feeds.pop },
    res: { name: "منابع و انرژی", icon: "⛏", secs: feeds.res },
    agr: { name: "کشاورزی و غذا", icon: "🌾", secs: feeds.agr },
    ind: { name: "صنعت و تولید", icon: "🏭", secs: feeds.ind },
    mac: { name: "کلان و مالی", icon: "🏦", secs: feeds.mac },
    trd: { name: "قراردادهای تجاری", icon: "📜", secs: feeds.trd },
    ele: { name: "انتخابات و پارلمان", icon: "🗳", secs: deep.ele ?? [] },
    law: { name: "قوانین و مشروعیت", icon: "⚖", secs: deep.law ?? [] },
    war: { name: "جنگ و اشغال", icon: "⚔", secs: deep.war ?? [] },
    mil: { name: "ساختار نظامی", icon: "🎖", secs: deep.mil ?? [] },
    log: { name: "لجستیک و حمل‌ونقل", icon: "🚚", secs: deep.log ?? [] },
    ai: { name: "هوش کشورها", icon: "🧠", secs: deep.ai ?? [] },
    dip: { name: "دیپلماسی و اعتبار", icon: "🤝", secs: deep.dip ?? [] },
    org: { name: "سازمان‌های جهانی", icon: "🌐", secs: deep.org ?? [] },
    env2: { name: "اقلیم و آب", icon: "🌪", secs: deep.env2 ?? [] },
    urb2: { name: "زیرساخت و شهرسازی", icon: "🏗", secs: deep.urb2 ?? [] },
  };
  return (
    <div className="space-y-2.5">
      <div className="glass rounded-2xl p-2">
        <div className="mb-1 px-1 text-[9px] font-bold tracking-wide text-slate-400">لایهٔ پایه (M2)</div>
        <div className="grid grid-cols-3 gap-1 lg:grid-cols-6">
          {Object.entries(DOM_MAP).slice(0, 6).map(([k, d]) => (
            <button key={k} onClick={() => setDom(k)} className={`tab-btn text-[10px] ${dom === k ? "active" : ""}`}>
              <span className="text-base leading-none">{d.icon}</span>
              <span className="tl">{d.name}</span>
            </button>
          ))}
        </div>
        <div className="mb-1 mt-2 px-1 text-[9px] font-bold tracking-wide text-slate-400">لایهٔ عمیق حکمرانی و جهان (M3/M4)</div>
        <div className="grid grid-cols-3 gap-1 lg:grid-cols-5">
          {Object.entries(DOM_MAP).slice(6).map(([k, d]) => (
            <button key={k} onClick={() => setDom(k)} className={`tab-btn text-[10px] ${dom === k ? "active" : ""}`}>
              <span className="text-base leading-none">{d.icon}</span>
              <span className="tl">{d.name}</span>
            </button>
          ))}
        </div>
      </div>
      {(DOM_MAP[dom]?.secs ?? []).map((sec, i) => <FeedBlock key={i} sec={sec} />)}
      <div className="glass rounded-2xl p-2.5 text-[10px] leading-5 muted">
        این پنل داده‌های لایهٔ شبیه‌سازی عمیق را از موتور بازی می‌خواند — فاز M2:
        {SIM_DOMAINS.map(d => ` ${d.nameFa} (${d.features} ویژگی)`)} — فاز M3/M4:
        {DEEP_DOMAINS.map(d => ` ${d.nameFa} (${d.features} ویژگی)`)} — همه با قواعد یکسان برای بازیکن و AI به‌روزرسانی می‌شوند.
      </div>
    </div>
  );
}

export function MarketIntegrityBlock({ s }: { s: GameState }) {
  const secs = mktFeeds(s);
  return <>{secs.map((sec, i) => <FeedBlock key={i} sec={sec} />)}</>;
}

// ═══ اهداف راهبردی (GAM) ═══
export function ObjectivesPanel({ s }: { s: GameState }) {
  const done = s.objDone ?? [];
  const score = s.objScore ?? 0;
  const doneCount = OBJECTIVES.filter(o => done.includes(o.id)).length;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between rounded-2xl border border-amber-700/50 bg-amber-950/30 p-3">
        <div>
          <div className="text-xs font-black text-amber-300">🎯 امتیاز راهبردی ملت</div>
          <div className="text-[10px] text-slate-400">{fa(doneCount, 0)} از {fa(OBJECTIVES.length, 0)} هدف محقق شده</div>
        </div>
        <div className="text-2xl font-black text-amber-200">{fa(score, 0)}<span className="text-[10px] font-bold text-slate-400"> / {fa(OBJECTIVE_TOTAL, 0)}</span></div>
      </div>
      <div className="rounded-xl border border-slate-700/60 bg-slate-800/40 p-2.5 text-[10px] leading-5 text-slate-400">
        این اهداف «مأموریت» بازی شما هستند؛ هر ماه پیشرفت بررسی و با محقق شدن هر هدف، امتیاز + اعلان + خبر می‌گیرید.
        مسیر امپراتوری: جنگ ← پیشروی جبهه تا ۱۰۰٪ ← اشغال ← دکمهٔ «🚩 الحاق».
      </div>
      {OBJECTIVES.map(o => {
        const isDone = done.includes(o.id);
        const cur = o.current(s), tgt = o.target(s);
        const prog = isDone ? 100 : Math.max(0, Math.min(100, (cur / Math.max(tgt, 1e-9)) * 100));
        return (
          <div key={o.id} className={`rounded-xl border p-2.5 ${isDone ? "border-emerald-700/60 bg-emerald-950/25" : "border-slate-700/60 bg-slate-800/40"}`}>
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-slate-100">{o.icon} {o.title} {isDone && <span className="text-emerald-400">✓ محقق شد</span>}</div>
              <span className="shrink-0 rounded bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">+{fa(o.reward, 0)} امتیاز</span>
            </div>
            <div className="mt-0.5 text-[10px] leading-5 text-slate-400">{o.desc}</div>
            <div className="mt-1">
              <Bar v={prog} color={isDone ? "#34d399" : prog > 60 ? "#34d399" : prog > 25 ? "#fbbf24" : "#f87171"} />
              <div className="mt-0.5 flex justify-between text-[9px] text-slate-400">
                <span>{o.show ? o.show(s) : `${fa(Math.min(cur, tgt), 0)}/${fa(tgt, 0)}`}</span>
                <span>{fa(prog, 0)}٪</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
