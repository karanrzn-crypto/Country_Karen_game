/**
 * packages/ui/src/format/index.ts — the consistent formatters for numbers,
 * units, dates and GAU currency labels (WBS-038061, UIX#Consistency — the
 * 6-category display-consistency rule of docs/spec/UIX.md; AUTO-021,
 * AUTO-049, AUTO-060, DEC-016).
 *
 * THE ONE PATH FOR NUMBERS: every number a component renders flows through
 * this module (enforced by the LINT-UIX-RAW-NUMBER lint rule — the raw
 * rendering constructs are forbidden in .tsx components). The categories:
 *
 *   2. units   — the frozen SI-conventional set: t, MWh, Mm³, km, km²,
 *                persons, days (AUTO-049);
 *   3. numbers — thousands grouping and the decimal separator follow the
 *                ACTIVE LOCALE (English: 1,234.56 — AUTO-060); digits use
 *                the data font per ART#ui-tokens (the token layer's job);
 *   4. dates   — the proleptic-Gregorian base format YYYY-MM-DD (ASM-009,
 *                TIM#time-display); the localized display follows the
 *                locale — English is the base form itself;
 *   5. GAU     — every reference price renders in GAU with the fixed
 *                equivalence label "GAU (≈ USD <scenario start year>)" on
 *                100% of price displays; the label never rescales during
 *                a campaign (AUTO-021, FIN#gau-currencies). National
 *                currency panels are FIN's own later work.
 *
 * Categories 1 (entity names — CTY's resolver) and 6 (semantic colours —
 * ART tokens) are not number formatters and live with their owners.
 *
 * LOCALE SELECTION belongs to the i18n runtime (WBS-038024/038063): the
 * formatters take the locale as an explicit argument; the closed "en"
 * union grows when the translation tasks land (Persian/RTL is WBS-038063).
 *
 * FAILURE DISCIPLINE (CS-09 + UIX#Uncertainty): non-finite values (NaN,
 * ±Infinity) are TYPED refusals (UIX-FMT-VALUE) — the caller renders the
 * unknown placeholder "—", never a formatter output; every other bad
 * argument (fraction digits out of 0..6, an unknown unit symbol, an
 * impossible date, a year outside the 1800-2300 scenario range) is a
 * typed refusal too (UIX-FMT-*).
 *
 * DETERMINISM: Number.prototype.toFixed is the ECMAScript-spec exact
 * decimal conversion (correctly rounded, engine-independent); grouping is
 * then inserted into the integer part. No locale-sensitive host APIs are
 * used (Intl is NOT consulted — the project's own tables are the truth),
 * so a formatted value is byte-identical on every engine and every run.
 */

/** The active display locale (the i18n runtime selects; "en" is the base). */
export type UiLocale = "en";

/** The typed refusal (CS-09) — every rejection carries a stable code. */
export type FormatRefusalCode =
  | "UIX-FMT-VALUE" // non-finite number (render the "—" placeholder instead)
  | "UIX-FMT-DIGITS" // fractionDigits outside 0..6
  | "UIX-FMT-UNIT" // unit not in the frozen SI set
  | "UIX-FMT-DATE" // impossible calendar date
  | "UIX-FMT-YEAR"; // year outside the 1800-2300 scenario range

export class FormatRefusal extends Error {
  readonly code: FormatRefusalCode;
  constructor(code: FormatRefusalCode, message: string) {
    super(message);
    this.name = "FormatRefusal";
    this.code = code;
  }
}

// ---------------------------------------------------------------- numbers

/** The maximum fraction digits every number formatter accepts (0..6). */
export const MAX_FRACTION_DIGITS = 6;

function checkFinite(value: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new FormatRefusal(
      "UIX-FMT-VALUE",
      `a non-finite value (${String(value)}) has no display form — render the unknown placeholder`,
    );
  }
  return value;
}

function checkFractionDigits(fractionDigits: number): number {
  if (
    typeof fractionDigits !== "number" ||
    !Number.isInteger(fractionDigits) ||
    fractionDigits < 0 ||
    fractionDigits > MAX_FRACTION_DIGITS
  ) {
    throw new FormatRefusal(
      "UIX-FMT-DIGITS",
      `fractionDigits must be an integer in 0..${String(MAX_FRACTION_DIGITS)} (got ${String(fractionDigits)})`,
    );
  }
  return fractionDigits;
}

/** Group the integer part with the EN thousands separator (","), 3-digit groups. */
function groupEn(integerPart: string): string {
  if (integerPart.length <= 3) return integerPart;
  const groups: string[] = [];
  for (let end = integerPart.length; end > 0; end -= 3) {
    const start = Math.max(0, end - 3);
    groups.unshift(integerPart.slice(start, end));
  }
  return groups.join(",");
}

/**
 * Format a number with the active locale's grouping and decimal separator
 * (Consistency category 3): English renders `1,234.56`. The fraction part
 * is the spec-exact toFixed conversion; the sign never splits from the digits.
 */
export function fmtNumber(value: number, fractionDigits: number, locale: UiLocale = "en"): string {
  checkFinite(value);
  checkFractionDigits(fractionDigits);
  const fixed = value.toFixed(fractionDigits);
  if (locale !== "en") {
    // the closed union has exactly "en" until the translation tasks land
    throw new FormatRefusal("UIX-FMT-VALUE", `unsupported locale "${locale}"`);
  }
  const negative = fixed.startsWith("-");
  const unsigned = negative ? fixed.slice(1) : fixed;
  const dot = unsigned.indexOf(".");
  const integerPart = dot === -1 ? unsigned : unsigned.slice(0, dot);
  const fractionPart = dot === -1 ? "" : unsigned.slice(dot);
  return (negative ? "-" : "") + groupEn(integerPart) + fractionPart;
}

// ------------------------------------------------------------------ units

/** The frozen SI-conventional unit symbols (Consistency category 2, AUTO-049). */
export const UNIT_SYMBOLS = [
  "t",
  "MWh",
  "Mm³",
  "km",
  "km²",
  "persons",
  "days",
] as const;
export type UnitSymbol = (typeof UNIT_SYMBOLS)[number];

const UNIT_SET: ReadonlySet<string> = new Set(UNIT_SYMBOLS);

/**
 * Format a quantity with its unit symbol: `1,234.56 t`. The value formats
 * through fmtNumber (the one grouping path); the unit joins with a single
 * space; an unknown symbol is a typed refusal.
 */
export function fmtUnit(
  value: number,
  unit: UnitSymbol,
  fractionDigits: number,
  locale: UiLocale = "en",
): string {
  if (typeof unit !== "string" || !UNIT_SET.has(unit)) {
    throw new FormatRefusal("UIX-FMT-UNIT", `"${String(unit)}" is not one of the frozen unit symbols ${UNIT_SYMBOLS.join(", ")}`);
  }
  return `${fmtNumber(value, fractionDigits, locale)} ${unit}`;
}

// ------------------------------------------------------------------ dates

/** The scenario year range the calendar contract allows (TIM module range). */
export const SCENARIO_YEAR_MIN = 1800;
export const SCENARIO_YEAR_MAX = 2300;

/** A proleptic-Gregorian calendar date (ASM-009; derived purely from the day index by TIM). */
export interface CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return MONTH_LENGTHS[month - 1] as number;
}

/**
 * Format a calendar date in the proleptic-Gregorian base form YYYY-MM-DD
 * (Consistency category 4; zero-padded, the English/localized base display
 * is the base form itself). Validates the date is a real calendar date
 * inside the 1800-2300 scenario range — anything else is a typed refusal.
 */
export function fmtDate(date: CalendarDate, locale: UiLocale = "en"): string {
  if (
    typeof date.year !== "number" ||
    typeof date.month !== "number" ||
    typeof date.day !== "number" ||
    !Number.isInteger(date.year) ||
    !Number.isInteger(date.month) ||
    !Number.isInteger(date.day)
  ) {
    throw new FormatRefusal("UIX-FMT-DATE", "the date parts must be integers");
  }
  if (date.year < SCENARIO_YEAR_MIN || date.year > SCENARIO_YEAR_MAX) {
    throw new FormatRefusal(
      "UIX-FMT-YEAR",
      `year ${String(date.year)} is outside the scenario range ${String(SCENARIO_YEAR_MIN)}-${String(SCENARIO_YEAR_MAX)}`,
    );
  }
  if (date.month < 1 || date.month > 12) {
    throw new FormatRefusal("UIX-FMT-DATE", `month ${String(date.month)} is not in 1..12`);
  }
  const length = daysInMonth(date.year, date.month);
  if (date.day < 1 || date.day > length) {
    throw new FormatRefusal(
      "UIX-FMT-DATE",
      `day ${String(date.day)} is not in 1..${String(length)} of ${String(date.year)}-${String(date.month).padStart(2, "0")}`,
    );
  }
  if (locale !== "en") {
    throw new FormatRefusal("UIX-FMT-VALUE", `unsupported locale "${locale}"`);
  }
  const mm = String(date.month).padStart(2, "0");
  const dd = String(date.day).padStart(2, "0");
  return `${String(date.year).padStart(4, "0")}-${mm}-${dd}`;
}

// -------------------------------------------------------------------- GAU

/** The default fraction digits of GAU currency labels (the money convention). */
export const GAU_DEFAULT_FRACTION_DIGITS = 2;

/**
 * The FIXED GAU equivalence label: "GAU (≈ USD <start year>)". The label
 * appears on 100% of price displays and never rescales during a campaign
 * (AUTO-021): GAU is defined equal to the USD of the scenario's start year.
 */
export function gauEquivalenceLabel(startYear: number): string {
  if (
    typeof startYear !== "number" ||
    !Number.isInteger(startYear) ||
    startYear < SCENARIO_YEAR_MIN ||
    startYear > SCENARIO_YEAR_MAX
  ) {
    throw new FormatRefusal(
      "UIX-FMT-YEAR",
      `the scenario start year ${String(startYear)} is outside ${String(SCENARIO_YEAR_MIN)}-${String(SCENARIO_YEAR_MAX)}`,
    );
  }
  return `GAU (≈ USD ${String(startYear)})`;
}

/**
 * Format a GAU amount with the fixed equivalence label:
 * `1,234.56 GAU (≈ USD 2026)`. The amount formats through fmtNumber (the
 * one grouping path) with the money default of 2 fraction digits.
 */
export function fmtGau(
  value: number,
  startYear: number,
  fractionDigits: number = GAU_DEFAULT_FRACTION_DIGITS,
  locale: UiLocale = "en",
): string {
  return `${fmtNumber(value, fractionDigits, locale)} ${gauEquivalenceLabel(startYear)}`;
}
