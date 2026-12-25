// ─── سامانهٔ اهداف راهبردی (GAM — هدف‌مندسازی بازی برای بازیکن) ───────────
// هر هدف: پیشرفت زنده + امتیاز + اعلان هنگام محقق شدن. مجموع امتیاز = «مأموریت» بازی.
import type { GameState } from "./types";
import { gdpB } from "./economy";
import { power } from "./military";
import { fa } from "./jalali";

export interface Objective {
  id: string; icon: string; title: string; desc: string; reward: number;
  target: (s: GameState) => number;   // مقدار هدف (سقف پیشرفت)
  current: (s: GameState) => number;  // مقدار فعلی بازیکن
  show?: (s: GameState) => string;    // نمایش سفارشی (مثلاً رتبه)
}

// ── کمکی‌ها (بدون چرخهٔ import: از economy/military برگ، نه engine) ──
const rankByGdp = (s: GameState, iso: string): number =>
  Object.values(s.countries).sort((a, b) => gdpB(b) - gdpB(a)).findIndex(c => c.iso3 === iso) + 1;
const rankByMil = (s: GameState, iso: string): number =>
  Object.values(s.countries).sort((a, b) => power(s, b) - power(s, a)).findIndex(c => c.iso3 === iso) + 1;

/** استان‌هایی از دشمن که ارتش شما رویشان ایستاده (پیشروی ۱۰۰٪) */
export function occupiedByMe(s: GameState): number {
  let n = 0;
  for (const [iso, list] of Object.entries(s.provinces)) {
    if (iso === s.playerIso) continue;
    n += list.filter(pv => pv.occupiedBy === s.playerIso).length;
  }
  return n;
}
/** استان‌هایی که رسماً به خاک شما الحاق شده‌اند (شناسه با پیشوند کشور شما نیست) */
export function annexedByMe(s: GameState): number {
  const p = s.countries[s.playerIso]; if (!p) return 0;
  return (s.provinces[p.iso3] ?? []).filter(pv => !pv.id.startsWith(p.iso3 + "-")).length;
}
const maxTech = (s: GameState): number => {
  const p = s.countries[s.playerIso]; if (!p) return 0;
  return Math.max(1, ...Object.values(p.tec.lv));
};

export const OBJECTIVES: Objective[] = [
  { id: "survive", icon: "🕊", title: "تثبیت قدرت", desc: "۲۴ ماه (۲ سال) بدون سرنگونی دوام بیاورید.", reward: 10,
    target: () => 24, current: s => s.monthCount, show: s => `${fa(s.monthCount, 0)}/۲۴ ماه` },
  { id: "approval", icon: "😊", title: "دل ملت", desc: "محبوبیت دولت را به ۶۵٪ برسانید.", reward: 15,
    target: () => 65, current: s => s.countries[s.playerIso]?.approval ?? 0, show: s => `${fa(s.countries[s.playerIso]?.approval ?? 0, 0)}٪ از ۶۵٪` },
  { id: "econ15", icon: "📈", title: "رونق اقتصادی", desc: "تولید ناخالص را ۱۵٪ بالاتر از روز اول ببرید.", reward: 20,
    target: s => (s.startGdp ?? s.hist[0]?.gdp ?? gdpB(s.countries[s.playerIso])) * 1.15,
    current: s => gdpB(s.countries[s.playerIso]),
    show: s => `${fa(gdpB(s.countries[s.playerIso]), 0)} / ${fa((s.startGdp ?? s.hist[0]?.gdp ?? 0) * 1.15, 0)} میلیارد $` },
  { id: "allies", icon: "🤝", title: "شبکهٔ متحدان", desc: "دو پیمان اتحاد دفاعی منعقد کنید.", reward: 15,
    target: () => 2, current: s => s.countries[s.playerIso]?.allies.length ?? 0, show: s => `${fa(s.countries[s.playerIso]?.allies.length ?? 0, 0)}/۲ متحد` },
  { id: "tech4", icon: "🔬", title: "جهش فناورانه", desc: "یک دامنهٔ فناوری را به سطح ۴ برسانید.", reward: 15,
    target: () => 4, current: maxTech, show: s => `بالاترین دامنه: سطح ${fa(maxTech(s), 0)}/۴` },
  { id: "occupy", icon: "⚔", title: "فتح‌گر", desc: "نخستین استان دشمن را با پیشروی جبهه تا ۱۰۰٪ اشغال کنید.", reward: 20,
    target: () => 1, current: occupiedByMe, show: s => `${fa(occupiedByMe(s), 0)} استان تحت اشغال` },
  { id: "annex1", icon: "🚩", title: "بزرگ‌کردن مرزها", desc: "نخستین استان اشغالی را رسماً به خاک کشور الحاق کنید (دکمهٔ «الحاق» در پنل نظامی).", reward: 30,
    target: () => 1, current: annexedByMe, show: s => `${fa(annexedByMe(s), 0)} استان الحاق‌شده` },
  { id: "milrank", icon: "🛡", title: "قدرت منطقه‌ای", desc: "به رتبهٔ ۱۵ نظامی جهان برسید.", reward: 25,
    target: () => 201 - 15, current: s => 201 - rankByMil(s, s.playerIso),
    show: s => `رتبهٔ فعلی #${fa(rankByMil(s, s.playerIso), 0)} — هدف #۱۵` },
  { id: "gdprank", icon: "🏆", title: "قدرت اقتصادی", desc: "به رتبهٔ ۱۰ اقتصادی جهان برسید.", reward: 30,
    target: () => 201 - 10, current: s => 201 - rankByGdp(s, s.playerIso),
    show: s => `رتبهٔ فعلی #${fa(rankByGdp(s, s.playerIso), 0)} — هدف #۱۰` },
  { id: "empire", icon: "👑", title: "امپراتوری", desc: "سه استان خارجی را به خاک خود الحاق کنید.", reward: 50,
    target: () => 3, current: annexedByMe, show: s => `${fa(annexedByMe(s), 0)}/۳ استان الحاق‌شده` },
  { id: "superpower", icon: "🌟", title: "ابرقدرت", desc: "همزمان رتبهٔ اقتصادی ۳ و نظامی ۵ جهان باشید.", reward: 100,
    target: () => 2,
    current: s => (rankByGdp(s, s.playerIso) <= 3 ? 1 : 0) + (rankByMil(s, s.playerIso) <= 5 ? 1 : 0),
    show: s => `اقتصادی #${fa(rankByGdp(s, s.playerIso), 0)} · نظامی #${fa(rankByMil(s, s.playerIso), 0)}` },
];

export const OBJECTIVE_TOTAL = OBJECTIVES.reduce((a, o) => a + o.reward, 0);

/** فراخوانی ماهانه: محقق‌شدن هدفها را ثبت و اعلان بده */
export function checkObjectives(s: GameState): void {
  if (!s.objDone) s.objDone = [];
  const p = s.countries[s.playerIso];
  if (!p || s.gameOver) return;
  for (const o of OBJECTIVES) {
    if (s.objDone.includes(o.id)) continue;
    if (o.current(s) >= o.target(s)) {
      s.objDone.push(o.id);
      s.objScore = (s.objScore ?? 0) + o.reward;
      s.notifications.push({ id: s.nextId++, day: s.day, title: "🎯 هدف محقق شد!", body: `«${o.title}» تکمیل شد — ${o.reward}+ امتیاز راهبردی (مجموع ${s.objScore}).`, sev: "info", read: false });
      s.news.unshift({ id: s.nextId++, day: s.day, cat: "world", text: `🎯 ${p.name} هدف راهبردی «${o.title}» را محقق کرد (+${o.reward} امتیاز).` });
      if (s.settings.sound) { try { if (typeof window !== "undefined") { /* بیپ در UI */ } } catch { /* noop */ } }
    }
  }
}
