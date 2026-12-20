"use client";
// ─── صفحهٔ آغاز و انتخاب کشور (WBS: SCN — سناریوی شروع ۲۰۲۵) ─────────────
import { useEffect, useMemo, useState } from "react";
import { COUNTRY_ROWS } from "@/game/data";
import { GOV_FA, REGION_FA, RES_FA } from "@/game/types";
import type { GovType } from "@/game/types";
import { difficulty } from "@/game/engine";
import { fa, faNum } from "@/game/jalali";

const flag = (iso2: string) =>
  iso2.length === 2 ? String.fromCodePoint(...[...iso2.toUpperCase()].map(c => 0x1f1e6 + c.charCodeAt(0) - 65)) : "🏳";

const DIFF_LABEL = ["", "آسان", "نرمال", "چالشی", "سخت", "بسیار سخت"];
const DIFF_COLOR = ["", "#34d399", "#a3e635", "#fbbf24", "#fb923c", "#f87171"];

function rowOf(iso: string) {
  const r = COUNTRY_ROWS.find(x => x[0] === iso);
  return r ? { iso: r[0], iso2: r[1], name: r[2], region: r[3], pop: r[4], gdpPc: r[5], govt: r[7] as GovType, army: r[8], res: r[9] as string[] } : null;
}

export default function CountryPicker({ onStart, hasSave, onContinue }: {
  onStart: (iso: string) => void;
  hasSave: boolean;
  onContinue: () => void;
}) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [onlyMajor, setOnlyMajor] = useState(true);

  const list = useMemo(() => {
    return COUNTRY_ROWS
      .map(r => ({ iso: r[0], iso2: r[1], name: r[2], region: r[3], pop: r[4], gdpPc: r[5], govt: r[7] as GovType, army: r[8], res: r[9] as string[] }))
      .filter(c => {
        if (onlyMajor && c.pop * c.gdpPc < 150) return false;
        if (q && !c.name.includes(q) && !c.iso.includes(q.toUpperCase())) return false;
        return true;
      })
      .sort((a, b) => b.pop * b.gdpPc - a.pop * a.gdpPc);
  }, [q, onlyMajor]);

  const selRow = sel ? rowOf(sel) : null;

  // کلیک روی کارت: بار اول = انتخاب، بار دوم روی همان کارت = شروع فوری
  const cardClick = (iso: string) => {
    if (sel === iso) { onStart(iso); return; }
    setSel(iso);
  };

  // Enter = شروع
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Enter" && sel) onStart(sel); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [sel, onStart]);

  return (
    <div className="flex min-h-screen flex-col items-center bg-gradient-to-b from-[#0a1120] via-[#0d1626] to-[#101d33] pb-40 text-slate-200">
      <div className="mt-6 text-center">
        <h1 className="bg-gradient-to-l from-amber-300 to-emerald-300 bg-clip-text text-5xl font-black text-transparent">فرمانروا</h1>
        <p className="mt-2 text-sm text-slate-400">شبیه‌ساز استراتژی کلان — نقشهٔ واقعی زمین · ۱۷۳ کشور · اقتصاد، دیپلماسی و جنگ</p>
        <p className="mt-1 text-[11px] text-slate-500">سال آغاز: ۲۰۲۵ | شما ارادهٔ راهبردی ملت هستید؛ از کودتا تا انتخابات، از بحران تا اتحاد.</p>
        <p className="mt-2 rounded-lg bg-sky-900/40 px-3 py-1 text-[11px] text-sky-300">راهنما: روی کشور یک بار کلیک کنید تا انتخاب شود، دوباره کلیک کنید (یا دکمهٔ سبز پایین) تا بازی شروع شود</p>
      </div>

      {hasSave && (
        <button onClick={onContinue}
          className="mt-6 rounded-xl bg-emerald-600 px-8 py-3 text-sm font-black text-white shadow-lg shadow-emerald-900/50 transition hover:bg-emerald-500">
          ادامهٔ بازی ذخیره‌شده ▸
        </button>
      )}

      <div className="mt-6 flex w-full max-w-4xl items-center gap-2">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="جستجوی کشور… (مثلاً ایران)"
          className="w-full rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-500" />
        <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-400">
          <input type="checkbox" checked={onlyMajor} onChange={e => setOnlyMajor(e.target.checked)} className="accent-emerald-500" />
          فقط قدرت‌های بزرگ
        </label>
      </div>

      <div className="mt-4 grid w-full max-w-4xl gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {list.map(c => {
          const d = difficulty({ pop: c.pop, gdpPc: c.gdpPc, res: c.res, stability: 60 } as never);
          const isSel = sel === c.iso;
          return (
            <button key={c.iso} onClick={() => cardClick(c.iso)} onDoubleClick={() => onStart(c.iso)}
              className={`flex items-center justify-between rounded-xl border-2 px-3 py-2.5 text-right transition ${isSel ? "border-emerald-400 bg-emerald-900/40 ring-2 ring-emerald-400/60" : "border-slate-700/60 bg-slate-800/40 hover:border-slate-400"}`}>
              <span className="flex items-center gap-2">
                <span className="text-xl">{flag(c.iso2)}</span>
                <span>
                  <span className="block text-sm font-bold text-slate-100">{c.name}</span>
                  <span className="block text-[10px] text-slate-500">{REGION_FA[c.region]} · {faNum(c.pop * c.gdpPc, 0)} میلیارد $</span>
                </span>
              </span>
              <span className={`text-[10px] font-bold ${isSel ? "text-emerald-300" : ""}`} style={{ color: isSel ? undefined : DIFF_COLOR[d] }}>
                {isSel ? "شروع ▸" : "★".repeat(d)}
              </span>
            </button>
          );
        })}
      </div>
      <div className="h-8" />

      {/* نوار شروع ثابت — همیشه دیده می‌شود */}
      {selRow && (
        <div className="fixed inset-x-0 bottom-0 z-50 border-t-2 border-emerald-500/60 bg-slate-950/97 px-4 py-3 shadow-[0_-8px_30px_rgba(0,0,0,.6)] backdrop-blur">
          <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-4xl">{flag(selRow.iso2)}</span>
              <div>
                <div className="text-lg font-black text-white">{selRow.name}</div>
                <div className="text-[11px] text-slate-400">
                  {GOV_FA[selRow.govt]} · جمعیت {faNum(selRow.pop, 1)} میلیون · ارتش {faNum(selRow.army, 0)} هزار · منابع: {selRow.res.length ? selRow.res.map(r => RES_FA[r]).join("، ") : "ندارد"}
                </div>
                <div className="mt-0.5 text-[11px]" style={{ color: DIFF_COLOR[difficulty({ pop: selRow.pop, gdpPc: selRow.gdpPc, res: selRow.res, stability: 60 } as never)] }}>
                  سطح دشواری: {DIFF_LABEL[difficulty({ pop: selRow.pop, gdpPc: selRow.gdpPc, res: selRow.res, stability: 60 } as never)]}
                </div>
              </div>
            </div>
            <button onClick={() => onStart(selRow.iso)}
              className="animate-pulse rounded-2xl bg-gradient-to-l from-amber-400 to-emerald-400 px-12 py-4 text-lg font-black text-slate-900 shadow-xl shadow-emerald-500/30 transition hover:brightness-110">
              شروع بازی با {selRow.name} ▸
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
