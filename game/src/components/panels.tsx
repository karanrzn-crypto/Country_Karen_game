"use client";
// ─── پنل‌های مدیریتی (WBS: MAC/GOV/DIP/MIL/UIF/MKT) ─────────────────
import { useState } from "react";
import type { Country, GameState, CommodityKey } from "@/game/types";
import { GOV_FA, RES_FA, REGION_FA } from "@/game/types";
import { gdpB, power, relGet, gdpRank, milRank, Actions } from "@/game/engine";
import { fa, faNum } from "@/game/jalali";
import LineChart from "./LineChart";
import CandleChart from "./CandleChart";

export type Act = (f: (s: GameState) => string | null | void) => void;

const Bar = ({ v, color }: { v: number; color: string }) => (
  <div className="h-2 overflow-hidden rounded-full bg-slate-700">
    <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(0, Math.min(100, v))}%`, background: color }} />
  </div>
);
const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex items-center justify-between py-0.5 text-xs">
    <span className="text-slate-400">{label}</span>
    <span className="font-bold text-slate-100">{value}</span>
  </div>
);

// ─── اقتصاد ───
export function EconomyPanel({ s, act }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const gdp = gdpB(p);
  const eff = 0.55 + p.stability / 250;
  const rev = (gdp * (p.tax / 100) * eff) / 12;
  const mil = p.army * 0.045, wel = (gdp * p.wel) / 100 / 12, inf = (gdp * p.inf) / 100 / 12;
  const adm = gdp * 0.0005, interest = (p.debt * 0.04) / 12;
  const balance = rev - mil - wel - inf - adm - interest;
  const slider = (label: string, val: number, max: number, set: (s: GameState, v: number) => void, hint?: string) => (
    <div className="mb-2">
      <div className="flex justify-between text-[11px] text-slate-300">
        <span>{label}</span><span className="font-bold text-amber-300">{fa(val, 0)}٪</span>
      </div>
      <input type="range" min={0} max={max} step={1} value={val}
        onChange={e => act(st => set(st, +e.target.value))}
        className="w-full accent-amber-400" />
      {hint && <div className="text-[10px] text-slate-500">{hint}</div>}
    </div>
  );
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-slate-800/60 p-2.5">
        <Row label="تولید ناخالص داخلی" value={`${faNum(gdp, 0)} میلیارد $`} />
        <Row label="سرانهٔ تولید" value={`${faNum(p.gdpPc, 1)} هزار $`} />
        <Row label="رتبهٔ اقتصادی جهان" value={`#${fa(gdpRank(s, p.iso3), 0)}`} />
        <Row label="جمعیت" value={`${faNum(p.pop, 1)} میلیون`} />
        <Row label="منابع" value={p.res.length ? p.res.map(r => RES_FA[r]).join("، ") : "—"} />
      </div>
      {slider("نرخ مالیات", p.tax, 60, Actions.setTax, "مالیات بالا = درآمد بیشتر، محبوبیت کمتر")}
      {slider("هزینهٔ رفاه (٪ تولید)", p.wel, 15, Actions.setWel, "رفاه = محبوبیت پایدار")}
      {slider("سرمایه‌گذاری زیرساخت (٪ تولید)", p.inf, 10, Actions.setInf, "زیرساخت = رشد بلندمدت")}
      <div className="rounded-lg bg-slate-800/60 p-2.5">
        <Row label="درآمد ماهانه" value={<span className="text-green-400">{faNum(rev, 1)}+</span>} />
        <Row label="نظامی" value={<span className="text-red-400">{faNum(mil, 1)}−</span>} />
        <Row label="رفاه" value={<span className="text-red-400">{faNum(wel, 1)}−</span>} />
        <Row label="زیرساخت" value={<span className="text-red-400">{faNum(inf, 1)}−</span>} />
        <Row label="اداری + بهرهٔ بدهی" value={<span className="text-red-400">{faNum(adm + interest, 1)}−</span>} />
        <div className="mt-1 border-t border-slate-700 pt-1">
          <Row label="تراز ماهانه" value={
            <span className={balance >= 0 ? "text-green-400" : "text-red-400"}>
              {balance >= 0 ? "+" : "−"}{faNum(Math.abs(balance), 1)}
            </span>} />
        </div>
      </div>
      <button
        onClick={() => act(Actions.investInfra)}
        disabled={p.infBoost > 0 || p.treasury < gdp * 0.02}
        className="w-full rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-amber-500 disabled:opacity-40">
        پروژهٔ ملی زیرساخت (هزینه: {faNum(gdp * 0.02, 1)} میلیارد $ — ۲۴ ماه رشد تسریع‌شده)
        {p.infBoost > 0 && ` — فعال: ${fa(p.infBoost)} ماه مانده`}
      </button>
      {p.sanctionedBy.length > 0 && (
        <div className="rounded-lg border border-red-800/60 bg-red-900/30 p-2.5 text-[11px] leading-5 text-red-300">
          🚫 تحت تحریم {fa(p.sanctionedBy.length, 0)} کشور
          ({p.sanctionedBy.slice(0, 4).map(x => s.countries[x]?.name).filter(Boolean).join("، ")}{p.sanctionedBy.length > 4 ? " و…" : ""})
          — صادرات {fa((1 - Math.max(0.3, 1 - 0.18 * p.sanctionedBy.length)) * 100, 0)}٪ ضربه خورده و رشد کند شده است.
        </div>
      )}
      <div className="grid grid-cols-1 gap-2 pt-1">
        <LineChart data={s.hist.map(h => h.gdp)} color="#38bdf8" title="روند تولید ناخالص (میلیارد $)" />
        <LineChart data={s.hist.map(h => h.treasury)} color="#34d399" title="روند خزانه (میلیارد $)" />
      </div>
    </div>
  );
}

// ─── بازار جهانی (MKT) ───
const COMMODITIES: { k: CommodityKey; label: string; unit: string }[] = [
  { k: "oil", label: "نفت", unit: "دلار/بشکه" },
  { k: "food", label: "غذا", unit: "شاخص جهانی" },
  { k: "ore", label: "کانه‌ها", unit: "شاخص جهانی" },
  { k: "tech", label: "فناوری", unit: "شاخص جهانی" },
];
export function MarketPanel({ s }: { s: GameState }) {
  const [com, setCom] = useState<CommodityKey>("oil");
  const p = s.countries[s.playerIso];
  const candles = s.mktHist?.[com] ?? [];
  const meta = COMMODITIES.find(c => c.k === com)!;
  const price = s.market[com];
  const relRes: Record<CommodityKey, string[]> = { oil: ["OIL"], food: ["FOOD"], ore: ["ORE"], tech: ["TECH"] };
  const has = p.res.some(r => relRes[com].includes(r));
  const anchor = { oil: 80, food: 100, ore: 100, tech: 120 }[com];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-1.5">
        {COMMODITIES.map(c => (
          <button key={c.k} onClick={() => setCom(c.k)}
            className={`rounded-lg px-1 py-1.5 text-[11px] font-bold transition ${com === c.k ? "bg-emerald-600 text-white" : "bg-slate-800/60 text-slate-300 hover:bg-slate-700/60"}`}>
            {c.label}
            <span className="block text-[9px] font-normal opacity-70">{faNum(s.market[c.k], 0)}</span>
          </button>
        ))}
      </div>
      <div className="rounded-lg bg-slate-800/60 p-2.5">
        <CandleChart candles={candles} title={`قیمت ماهانهٔ ${meta.label} (${meta.unit})`} />
        <div className="mt-1 text-[10px] text-slate-500">هر کندل = یک ماه · خط‌چین: قیمت فعلی</div>
      </div>
      <div className={`rounded-lg p-2.5 text-[11px] leading-5 ${has ? (price > anchor ? "bg-emerald-900/30 text-emerald-300" : "bg-red-900/30 text-red-300") : "bg-slate-800/60 text-slate-400"}`}>
        {has
          ? price > anchor
            ? `صادرات ${meta.label} شما از قیمت بالا سود می‌برد (+${faNum(((price / anchor) - 1) * 100, 0)}٪ نسبت به میانگین).`
            : `قیمت پایین ${meta.label} به صادرات شما آسیب می‌زند (${faNum(((price / anchor) - 1) * 100, 0)}٪ نسبت به میانگین).`
          : `شما صادرکنندهٔ ${meta.label} نیستید؛ این کالا بر درآمد شما اثر مستقیم ندارد.`}
      </div>
      <div className="rounded-lg bg-slate-800/60 p-2.5">
        <div className="mb-1 text-[11px] font-bold text-slate-300">منابع صادراتی شما</div>
        {p.res.length ? p.res.map(r => {
          const relPrice = r === "OIL" ? s.market.oil / 80 : r === "FOOD" ? s.market.food / 100 : r === "ORE" ? s.market.ore / 100 : r === "TECH" ? s.market.tech / 120 : 1;
          return (
            <Row key={r} label={RES_FA[r]} value={
              <span className={relPrice > 1.05 ? "text-emerald-400" : relPrice < 0.95 ? "text-red-400" : "text-slate-300"}>
                {faNum(relPrice * 100, 0)}٪ از میانگین {relPrice > 1.05 ? "▲" : relPrice < 0.95 ? "▼" : "="}
              </span>
            } />
          );
        }) : <div className="text-[11px] text-slate-500">منبع صادراتی ندارید</div>}
      </div>
    </div>
  );
}

// ─── سیاست ───
export function PoliticsPanel({ s }: { s: GameState }) {
  const p = s.countries[s.playerIso];
  const coupRisk = p.stability < 30 ? "بالا" : p.stability < 50 ? "متوسط" : "پایین";
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-slate-800/60 p-2.5">
        <Row label="نوع حکومت" value={GOV_FA[p.govt]} />
        <div className="mt-2 space-y-2">
          <div>
            <div className="mb-1 flex justify-between text-[11px]"><span className="text-slate-400">محبوبیت دولت</span><span className="font-bold">{fa(p.approval, 0)}٪</span></div>
            <Bar v={p.approval} color={p.approval > 50 ? "#34d399" : p.approval > 30 ? "#fbbf24" : "#f87171"} />
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[11px]"><span className="text-slate-400">ثبات داخلی</span><span className="font-bold">{fa(p.stability, 0)}٪</span></div>
            <Bar v={p.stability} color={p.stability > 50 ? "#34d399" : p.stability > 30 ? "#fbbf24" : "#f87171"} />
          </div>
        </div>
        <div className="mt-2">
          <Row label="خطر کودتا/فروپاشی" value={<span className={coupRisk === "بالا" ? "text-red-400" : coupRisk === "متوسط" ? "text-amber-400" : "text-green-400"}>{coupRisk}</span>} />
          {p.govt === "democracy" && <Row label="انتخابات بعدی" value={`${fa(p.elec, 0)} ماه دیگر`} />}
          {p.govt === "democracy" && <div className="mt-1 text-[10px] text-slate-500">اگر محبوبیت زیر ۴۵٪ باشد، اپوزیسیون می‌برد و سیاست‌ها عوض می‌شود.</div>}
        </div>
      </div>
      <LineChart data={s.hist.map(h => h.approval)} color="#fbbf24" title="روند محبوبیت (٪)" />
      <div className="rounded-lg bg-slate-800/60 p-2.5 text-[11px] leading-6 text-slate-400">
        راهنما: مالیات بالا و رفاه پایین محبوبیت را می‌کُشد. ثبات از محبوبیت پیروی می‌کند؛ زیر ۲۰٪ خطر سرنگونی جدی است.
        {p.couped && <div className="mt-1 text-red-400">تاریخچه: یک کودتا در این کشور رخ داده است.</div>}
      </div>
    </div>
  );
}

// ─── نظامی ───
export function MilitaryPanel({ s, act }: { s: GameState; act: Act }) {
  const p = s.countries[s.playerIso];
  const myWars = s.wars.filter(w => w.a === p.iso3 || w.b === p.iso3);
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-slate-800/60 p-2.5">
        <Row label="نیروی فعال" value={`${faNum(p.army, 0)} هزار نفر`} />
        <Row label="سطح فناوری نظامی" value={faNum(p.tech, 2)} />
        <Row label="قدرت نظامی" value={faNum(power(p), 0)} />
        <Row label="رتبهٔ نظامی جهان" value={`#${fa(milRank(s, p.iso3), 0)}`} />
        <Row label="هزینهٔ نگهداری ماهانه" value={`${faNum(p.army * 0.045, 1)} میلیارد $`} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => act(st => Actions.recruit(st, 10))} disabled={p.treasury < 0.8}
          className="rounded-lg bg-red-700 px-2 py-2 text-xs font-bold text-white transition hover:bg-red-600 disabled:opacity-40">
          بسیج ۱۰ هزار نیرو (۰٫۸ میلیارد $)
        </button>
        <button onClick={() => act(st => Actions.recruit(st, 50))} disabled={p.treasury < 4}
          className="rounded-lg bg-red-800 px-2 py-2 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-40">
          بسیج ۵۰ هزار نیرو (۴ میلیارد $)
        </button>
      </div>
      <button onClick={() => act(Actions.modernize)} disabled={p.treasury < gdpB(p) * 0.012 || p.tech >= 3}
        className="w-full rounded-lg bg-slate-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-slate-500 disabled:opacity-40">
        نوسازی تسلیحات (+۰٫۰۵ فناوری — هزینه {faNum(gdpB(p) * 0.012, 1)} میلیارد $)
      </button>
      {/* برنامهٔ هسته‌ای (MIL) */}
      <div className="rounded-lg bg-slate-800/60 p-2.5">
        <div className="mb-1.5 flex items-center justify-between text-[11px]">
          <span className="font-bold text-slate-300">🧨 برنامهٔ هسته‌ای</span>
          {p.nuclearArmed
            ? <span className="font-bold text-emerald-400">قدرت هسته‌ای ✓</span>
            : <span className="text-slate-400">پیشرفت: {fa(p.nuclear, 0)}٪</span>}
        </div>
        <Bar v={p.nuclear} color={p.nuclearArmed ? "#34d399" : "#f87171"} />
        {!p.nuclearArmed && (
          <button onClick={() => act(Actions.nuclearStep)} disabled={p.treasury < gdpB(p) * 0.02}
            className="mt-2 w-full rounded bg-red-900 py-1.5 text-[11px] font-bold text-white transition hover:bg-red-800 disabled:opacity-40">
            پیشبرد برنامه (هزینه {faNum(gdpB(p) * 0.02, 1)} میلیارد $ — حدود {fa(Math.ceil((100 - p.nuclear) / 8), 0)} مرحله مانده)
          </button>
        )}
        <div className="mt-1.5 text-[10px] leading-4 text-slate-500">
          تسلیح هسته‌ای بازدارندگی دائمی در برابر حملهٔ خارجی می‌سازد، اما روابط بسیاری کشورها سرد می‌شود و احتمال تحریم هسته‌ای بالا می‌رود.
        </div>
      </div>
      <div className="space-y-2">
        <div className="text-xs font-bold text-slate-300">جنگ‌های فعال</div>
        {myWars.length === 0 && <div className="rounded-lg bg-slate-800/60 p-2.5 text-xs text-slate-500">در حال حاضر در جنگی نیستید.</div>}
        {myWars.map((w, i) => {
          const enemyIso = w.a === p.iso3 ? w.b : w.a;
          const enemy = s.countries[enemyIso];
          const myScore = w.a === p.iso3 ? w.score : -w.score;
          return (
            <div key={i} className="rounded-lg bg-slate-800/60 p-2.5">
              <div className="mb-1 flex justify-between text-xs">
                <span className="font-bold text-red-300">علیه {enemy.name}</span>
                <span className="text-slate-400">{fa(w.months, 0)} ماه</span>
              </div>
              <div className="mb-1 text-[11px] text-slate-400">
                برتری جبهه: <b className={myScore > 0 ? "text-green-400" : "text-red-400"}>{myScore > 0 ? "شما" : enemy.name}</b> ({faNum(Math.abs(myScore), 0)}/۱۰۰) · تلفات شما: {faNum(w.a === p.iso3 ? w.casA : w.casB, 0)} هزار
              </div>
              <Bar v={(myScore + 100) / 2} color={myScore > 0 ? "#34d399" : "#f87171"} />
              <button onClick={() => act(st => Actions.offerPeace(st, enemyIso))}
                className="mt-2 w-full rounded bg-slate-700 py-1.5 text-[11px] font-bold text-white hover:bg-slate-600">
                پیشنهاد صلح
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── دیپلماسی (لیست کشورهای مهم + کارت کشور انتخابی) ───
export function DiplomacyPanel({ s, act }: { s: GameState; act: Act }) {
  const sel = s.sel ? s.countries[s.sel] : null;
  const p = s.countries[s.playerIso];
  const majors = Object.values(s.countries)
    .filter(c => c.iso3 !== p.iso3)
    .sort((a, b) => Math.abs(relGet(s, p.iso3, b.iso3)) - Math.abs(relGet(s, p.iso3, a.iso3)))
    .slice(0, 8);
  return (
    <div className="space-y-3">
      {sel && sel.iso3 !== p.iso3 ? <CountryCard s={s} c={sel} act={act} /> :
        <>
          <div className="text-[11px] text-slate-500">برای اقدام دیپلماتیک، روی یک کشور در نقشه کلیک کنید. کشورهای مهم:</div>
          <div className="space-y-1.5">
            {majors.map(c => {
              const r = relGet(s, p.iso3, c.iso3);
              return (
                <button key={c.iso3} onClick={() => act(st => { st.sel = c.iso3; })}
                  className="flex w-full items-center justify-between rounded-lg bg-slate-800/60 px-2.5 py-2 text-xs transition hover:bg-slate-700/60">
                  <span className="font-bold text-slate-200">{c.name}</span>
                  <span className={r > 20 ? "text-green-400" : r < -20 ? "text-red-400" : "text-slate-400"}>
                    {r > 0 ? "+" : ""}{fa(r, 0)} {c.atWar.includes(p.iso3) ? "⚔" : ""}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      }
    </div>
  );
}

// ─── کارت کشور خارجی + اقدامات ───
export function CountryCard({ s, c, act }: { s: GameState; c: Country; act: Act }) {
  const p = s.countries[s.playerIso];
  const r = relGet(s, p.iso3, c.iso3);
  const atWar = p.atWar.includes(c.iso3);
  const isAllied = p.allies.includes(c.iso3);
  const isTrade = p.trade.includes(c.iso3);
  const btn = "rounded-lg px-3 py-2 text-xs font-bold text-white transition disabled:opacity-40";
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-sm font-black text-white">{c.name}</span>
        <span className="text-xs" style={{ color: r > 20 ? "#34d399" : r < -20 ? "#f87171" : "#94a3b8" }}>
          روابط: {r > 0 ? "+" : ""}{fa(r, 0)}
        </span>
      </div>
      <div className="rounded-lg bg-slate-800/60 p-2.5">
        <Row label="حکومت" value={GOV_FA[c.govt]} />
        <Row label="منطقه" value={REGION_FA[c.region] ?? c.region} />
        <Row label="جمعیت" value={`${faNum(c.pop, 1)} میلیون`} />
        <Row label="تولید ناخالص" value={`${faNum(gdpB(c), 0)} میلیارد $`} />
        <Row label="ارتش" value={`${faNum(c.army, 0)} هزار · فناوری ${faNum(c.tech, 1)}`} />
        <Row label="ثبات" value={`${fa(c.stability, 0)}٪`} />
        <Row label="منابع" value={c.res.length ? c.res.map(x => RES_FA[x]).join("، ") : "—"} />
        {c.nuclearArmed && <Row label="توان هسته‌ای" value={<span className="text-red-400">دارد 🧨</span>} />}
        {c.sanctionedBy.length > 0 && (
          <Row label="تحریم‌شده توسط" value={`${fa(c.sanctionedBy.length, 0)} کشور${c.sanctionedBy.includes(p.iso3) ? " (شامل شما)" : ""}`} />
        )}
      </div>
      {atWar ? (
        <button onClick={() => act(st => Actions.offerPeace(st, c.iso3))} className={`w-full ${btn} bg-slate-600 hover:bg-slate-500`}>
          پیشنهاد صلح
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => act(st => Actions.improveRel(st, c.iso3))} disabled={r >= 100 || p.treasury < gdpB(p) * 0.0015}
            className={`${btn} bg-sky-700 hover:bg-sky-600`}>
            بهبود روابط ({faNum(gdpB(p) * 0.0015, 1)} میلیارد $)
          </button>
          <button onClick={() => act(st => Actions.tradeDeal(st, c.iso3))} disabled={isTrade || r < 40}
            className={`${btn} bg-emerald-700 hover:bg-emerald-600`}>
            {isTrade ? "توافق برقرار است ✓" : "توافق تجاری"}
          </button>
          <button onClick={() => act(st => Actions.alliance(st, c.iso3))} disabled={isAllied || r < 75}
            className={`${btn} bg-indigo-700 hover:bg-indigo-600`}>
            {isAllied ? "متحد ✓" : "پیمان اتحاد"}
          </button>
          <button onClick={() => act(st => Actions.declareWar(st, c.iso3))}
            className={`${btn} bg-red-800 hover:bg-red-700`}>
            اعلان جنگ ⚔
          </button>
          {c.sanctionedBy.includes(p.iso3) ? (
            <button onClick={() => act(st => Actions.liftSanction(st, c.iso3))}
              className={`${btn} bg-slate-600 hover:bg-slate-500`}>
              لغو تحریم‌ها
            </button>
          ) : (
            <button onClick={() => act(st => Actions.sanction(st, c.iso3))}
              className={`${btn} bg-yellow-800 hover:bg-yellow-700`}>
              تحریم اقتصادی 🚫
            </button>
          )}
        </div>
      )}
      <button onClick={() => act(st => { st.sel = null; })} className="w-full text-[11px] text-slate-500 hover:text-slate-300">
        بستن کارت
      </button>
    </div>
  );
}
