// ─── تاریخ شمسی + ارقام فارسی (TIM: نمایش زمان پیوسته) ──────────────────
import { toJalaali } from "jalaali-js";

export const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
export function fa(n: number | string, digits?: number): string {
  let v: number | string = n;
  if (typeof n === "number" && digits !== undefined) v = Number(n.toFixed(digits));
  return String(v).replace(/\d/g, (d) => FA_DIGITS[+d]);
}
export function faNum(n: number, digits = 1): string {
  if (!isFinite(n)) return "—";
  const s = n.toLocaleString("en-US", { maximumFractionDigits: digits });
  return fa(s);
}

export const J_MONTHS = ["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"];

export function gameDate(day: number): { g: Date; jy: number; jm: number; jd: number } {
  const g = new Date(Date.UTC(2025, 0, 1 + day));
  const { jy, jm, jd } = toJalaali(g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate());
  return { g, jy, jm, jd };
}

export function faDate(day: number): string {
  const { jy, jm, jd } = gameDate(day);
  return `${fa(jd)} ${J_MONTHS[jm - 1]} ${fa(jy)}`;
}
export function monthLabel(day: number): string {
  const { jy, jm } = gameDate(day);
  return `${J_MONTHS[jm - 1]} ${fa(jy)}`;
}
export const J_MONTH_NAMES = J_MONTHS;
