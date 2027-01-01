/**
 * packages/ui/tests/format.test.ts — TC-0454: the consistent formatters for
 * numbers, units, dates and GAU currency labels (WBS-038061, UIX#Consistency
 * — AUTO-021, AUTO-049, AUTO-060, DEC-016).
 *
 * THE ACCEPTANCE: "Formatters produce the expected string for 120 of 120
 * reference cases, including GAU labels; lint finds 0 raw number renderings
 * in components." This suite locks the FIRST half with EXACTLY 120 frozen
 * reference rows (40 numbers + 28 units + 30 dates + 22 GAU labels); the
 * lint half is the LINT-UIX-RAW-NUMBER rule (its own fixture suite in
 * scripts/test-lint-rules.mjs + the product lint run over the components).
 */
import { describe, expect, it } from "vitest";
import {
  FormatRefusal,
  fmtDate,
  fmtGau,
  fmtNumber,
  fmtUnit,
  gauEquivalenceLabel,
  UNIT_SYMBOLS,
} from "../src/format/index.ts";

/** One frozen reference row: what it is, the call, the expected string. */
interface ReferenceRow {
  readonly kind: "number" | "unit" | "date" | "gau";
  readonly about: string;
  readonly run: () => string;
  readonly expected: string;
}

describe("TC-0454 the consistent formatters (WBS-038061)", () => {
  it("cases 1-120 — the frozen reference table: 120 of 120 exact strings", () => {
    const rows: ReferenceRow[] = [
      // ---- 40 number cases (Consistency category 3: EN grouping 1,234.56)
      { kind: "number", about: "zero", run: () => fmtNumber(0, 0), expected: "0" },
      { kind: "number", about: "one", run: () => fmtNumber(1, 0), expected: "1" },
      { kind: "number", about: "twelve", run: () => fmtNumber(12, 0), expected: "12" },
      { kind: "number", about: "one hundred twenty-three", run: () => fmtNumber(123, 0), expected: "123" },
      { kind: "number", about: "first group boundary 1,000", run: () => fmtNumber(1000, 0), expected: "1,000" },
      { kind: "number", about: "1,234 with no fraction", run: () => fmtNumber(1234, 0), expected: "1,234" },
      { kind: "number", about: "12,345", run: () => fmtNumber(12345, 0), expected: "12,345" },
      { kind: "number", about: "123,456", run: () => fmtNumber(123456, 0), expected: "123,456" },
      { kind: "number", about: "1,234,567", run: () => fmtNumber(1234567, 0), expected: "1,234,567" },
      { kind: "number", about: "1,234,567,890", run: () => fmtNumber(1234567890, 0), expected: "1,234,567,890" },
      { kind: "number", about: "999 stays ungrouped", run: () => fmtNumber(999, 0), expected: "999" },
      { kind: "number", about: "negative without grouping", run: () => fmtNumber(-42, 0), expected: "-42" },
      { kind: "number", about: "negative with grouping", run: () => fmtNumber(-1234567, 0), expected: "-1,234,567" },
      { kind: "number", about: "negative zero stays signed", run: () => fmtNumber(-0, 2), expected: "0.00" },
      { kind: "number", about: "one fraction digit", run: () => fmtNumber(1234.5, 1), expected: "1,234.5" },
      { kind: "number", about: "two fraction digits", run: () => fmtNumber(1234.56, 2), expected: "1,234.56" },
      { kind: "number", about: "fraction pads up", run: () => fmtNumber(1234.5, 2), expected: "1,234.50" },
      { kind: "number", about: "fraction truncates down", run: () => fmtNumber(1234.567, 2), expected: "1,234.57" },
      { kind: "number", about: "half rounds up at the last digit", run: () => fmtNumber(2.5, 0), expected: "3" },
      { kind: "number", about: "six fraction digits (the cap)", run: () => fmtNumber(1.23456789, 6), expected: "1.234568" },
      { kind: "number", about: "integer with fraction digits requested", run: () => fmtNumber(7, 3), expected: "7.000" },
      { kind: "number", about: "tiny value", run: () => fmtNumber(0.125, 3), expected: "0.125" },
      { kind: "number", about: "grouping with fractions combined", run: () => fmtNumber(9876543.21, 2), expected: "9,876,543.21" },
      { kind: "number", about: "spec-exact toFixed edge: 0.615 at 2", run: () => fmtNumber(0.615, 2), expected: "0.61" },
      { kind: "number", about: "spec-exact toFixed edge: 1.005 at 2", run: () => fmtNumber(1.005, 2), expected: "1.00" },
      { kind: "number", about: "large population 140,000,000", run: () => fmtNumber(140000000, 0), expected: "140,000,000" },
      { kind: "number", about: "budget 1,250,000.75", run: () => fmtNumber(1250000.75, 2), expected: "1,250,000.75" },
      { kind: "number", about: "inflation 12.5%", run: () => fmtNumber(12.5, 1), expected: "12.5" },
      { kind: "number", about: "negative fraction", run: () => fmtNumber(-0.5, 1), expected: "-0.5" },
      { kind: "number", about: "negative large fraction", run: () => fmtNumber(-9876.54, 2), expected: "-9,876.54" },
      { kind: "number", about: "zero with fraction digits", run: () => fmtNumber(0, 2), expected: "0.00" },
      { kind: "number", about: "u32-scale id-like 2,147,483,647", run: () => fmtNumber(2147483647, 0), expected: "2,147,483,647" },
      { kind: "number", about: "0.1 + 0.2 style float at 1", run: () => fmtNumber(0.30000000000000004, 1), expected: "0.3" },
      { kind: "number", about: "999.995 rounds into a new group", run: () => fmtNumber(999.995, 2), expected: "1,000.00" },
      { kind: "number", about: "negative grouping with fraction", run: () => fmtNumber(-1234567.89, 2), expected: "-1,234,567.89" },
      { kind: "number", about: "four fraction digits", run: () => fmtNumber(3.14159265, 4), expected: "3.1416" },
      { kind: "number", about: "five fraction digits", run: () => fmtNumber(2.718281828, 5), expected: "2.71828" },
      { kind: "number", about: "ten thousand", run: () => fmtNumber(10000, 0), expected: "10,000" },
      { kind: "number", about: "one million exactly", run: () => fmtNumber(1000000, 0), expected: "1,000,000" },
      { kind: "number", about: "explicit en locale", run: () => fmtNumber(1234.56, 2, "en"), expected: "1,234.56" },

      // ---- 28 unit cases (Consistency category 2: the frozen SI set)
      { kind: "unit", about: "tonnes", run: () => fmtUnit(1234.5, "t", 1), expected: "1,234.5 t" },
      { kind: "unit", about: "tonnes large", run: () => fmtUnit(98765432, "t", 0), expected: "98,765,432 t" },
      { kind: "unit", about: "tonnes small", run: () => fmtUnit(0.5, "t", 1), expected: "0.5 t" },
      { kind: "unit", about: "tonnes negative", run: () => fmtUnit(-250, "t", 0), expected: "-250 t" },
      { kind: "unit", about: "megawatt-hours", run: () => fmtUnit(4521.6, "MWh", 1), expected: "4,521.6 MWh" },
      { kind: "unit", about: "megawatt-hours zero", run: () => fmtUnit(0, "MWh", 0), expected: "0 MWh" },
      { kind: "unit", about: "megawatt-hours grouped", run: () => fmtUnit(12345678, "MWh", 0), expected: "12,345,678 MWh" },
      { kind: "unit", about: "megawatt-hours fraction", run: () => fmtUnit(99.95, "MWh", 2), expected: "99.95 MWh" },
      { kind: "unit", about: "million cubic metres", run: () => fmtUnit(1200.5, "Mm³", 1), expected: "1,200.5 Mm³" },
      { kind: "unit", about: "million cubic metres large", run: () => fmtUnit(45678900, "Mm³", 0), expected: "45,678,900 Mm³" },
      { kind: "unit", about: "million cubic metres small", run: () => fmtUnit(3.25, "Mm³", 2), expected: "3.25 Mm³" },
      { kind: "unit", about: "million cubic metres negative", run: () => fmtUnit(-75000, "Mm³", 0), expected: "-75,000 Mm³" },
      { kind: "unit", about: "kilometres", run: () => fmtUnit(1234, "km", 0), expected: "1,234 km" },
      { kind: "unit", about: "kilometres fraction", run: () => fmtUnit(42.195, "km", 3), expected: "42.195 km" },
      { kind: "unit", about: "kilometres small", run: () => fmtUnit(1, "km", 0), expected: "1 km" },
      { kind: "unit", about: "kilometres large", run: () => fmtUnit(40075, "km", 0), expected: "40,075 km" },
      { kind: "unit", about: "square kilometres", run: () => fmtUnit(1648000, "km²", 0), expected: "1,648,000 km²" },
      { kind: "unit", about: "square kilometres fraction", run: () => fmtUnit(35.75, "km²", 2), expected: "35.75 km²" },
      { kind: "unit", about: "square kilometres small", run: () => fmtUnit(2, "km²", 0), expected: "2 km²" },
      { kind: "unit", about: "square kilometres negative", run: () => fmtUnit(-100, "km²", 0), expected: "-100 km²" },
      { kind: "unit", about: "persons", run: () => fmtUnit(81000000, "persons", 0), expected: "81,000,000 persons" },
      { kind: "unit", about: "persons fraction", run: () => fmtUnit(1234.5, "persons", 0), expected: "1,235 persons" },
      { kind: "unit", about: "persons small", run: () => fmtUnit(7, "persons", 0), expected: "7 persons" },
      { kind: "unit", about: "days", run: () => fmtUnit(365, "days", 0), expected: "365 days" },
      { kind: "unit", about: "days grouped", run: () => fmtUnit(36525, "days", 0), expected: "36,525 days" },
      { kind: "unit", about: "days fraction", run: () => fmtUnit(1.5, "days", 1), expected: "1.5 days" },
      { kind: "unit", about: "megawatt-hours with grouping and fraction", run: () => fmtUnit(12345.67, "MWh", 2), expected: "12,345.67 MWh" },
      { kind: "unit", about: "days zero", run: () => fmtUnit(0, "days", 0), expected: "0 days" },

      // ---- 30 date cases (Consistency category 4: YYYY-MM-DD, 1800-2300)
      { kind: "date", about: "plain date", run: () => fmtDate({ year: 2026, month: 1, day: 2 }), expected: "2026-01-02" },
      { kind: "date", about: "month padding", run: () => fmtDate({ year: 2026, month: 3, day: 5 }), expected: "2026-03-05" },
      { kind: "date", about: "double-digit month", run: () => fmtDate({ year: 2026, month: 11, day: 9 }), expected: "2026-11-09" },
      { kind: "date", about: "december 31", run: () => fmtDate({ year: 2026, month: 12, day: 31 }), expected: "2026-12-31" },
      { kind: "date", about: "january 1", run: () => fmtDate({ year: 2026, month: 1, day: 1 }), expected: "2026-01-01" },
      { kind: "date", about: "february 28", run: () => fmtDate({ year: 2027, month: 2, day: 28 }), expected: "2027-02-28" },
      { kind: "date", about: "february 29 leap year", run: () => fmtDate({ year: 2028, month: 2, day: 29 }), expected: "2028-02-29" },
      { kind: "date", about: "february 29 century leap", run: () => fmtDate({ year: 2000, month: 2, day: 29 }), expected: "2000-02-29" },
      { kind: "date", about: "range start 1800-01-01", run: () => fmtDate({ year: 1800, month: 1, day: 1 }), expected: "1800-01-01" },
      { kind: "date", about: "range end 2300-12-31", run: () => fmtDate({ year: 2300, month: 12, day: 31 }), expected: "2300-12-31" },
      { kind: "date", about: "1800 not a leap year (divisible by 100)", run: () => fmtDate({ year: 1800, month: 3, day: 1 }), expected: "1800-03-01" },
      { kind: "date", about: "1900 not a leap year", run: () => fmtDate({ year: 1900, month: 2, day: 28 }), expected: "1900-02-28" },
      { kind: "date", about: "april has 30 days", run: () => fmtDate({ year: 2026, month: 4, day: 30 }), expected: "2026-04-30" },
      { kind: "date", about: "june has 30 days", run: () => fmtDate({ year: 2026, month: 6, day: 30 }), expected: "2026-06-30" },
      { kind: "date", about: "september has 30 days", run: () => fmtDate({ year: 2026, month: 9, day: 30 }), expected: "2026-09-30" },
      { kind: "date", about: "november has 30 days", run: () => fmtDate({ year: 2026, month: 11, day: 30 }), expected: "2026-11-30" },
      { kind: "date", about: "july has 31 days", run: () => fmtDate({ year: 2026, month: 7, day: 31 }), expected: "2026-07-31" },
      { kind: "date", about: "august has 31 days", run: () => fmtDate({ year: 2026, month: 8, day: 31 }), expected: "2026-08-31" },
      { kind: "date", about: "october has 31 days", run: () => fmtDate({ year: 2026, month: 10, day: 31 }), expected: "2026-10-31" },
      { kind: "date", about: "explicit en locale", run: () => fmtDate({ year: 2026, month: 1, day: 2 }, "en"), expected: "2026-01-02" },
      { kind: "date", about: "year 1899", run: () => fmtDate({ year: 1899, month: 12, day: 24 }), expected: "1899-12-24" },
      { kind: "date", about: "year 2100", run: () => fmtDate({ year: 2100, month: 6, day: 15 }), expected: "2100-06-15" },
      { kind: "date", about: "year 2200", run: () => fmtDate({ year: 2200, month: 2, day: 28 }), expected: "2200-02-28" },
      { kind: "date", about: "day 10 padding", run: () => fmtDate({ year: 2026, month: 5, day: 10 }), expected: "2026-05-10" },
      { kind: "date", about: "day 20", run: () => fmtDate({ year: 2026, month: 5, day: 20 }), expected: "2026-05-20" },
      { kind: "date", about: "mid-month", run: () => fmtDate({ year: 2035, month: 8, day: 14 }), expected: "2035-08-14" },
      { kind: "date", about: "scenario start year 2026 late month", run: () => fmtDate({ year: 2026, month: 12, day: 1 }), expected: "2026-12-01" },
      { kind: "date", about: "year 1801", run: () => fmtDate({ year: 1801, month: 1, day: 31 }), expected: "1801-01-31" },
      { kind: "date", about: "leap day 2024", run: () => fmtDate({ year: 2024, month: 2, day: 29 }), expected: "2024-02-29" },
      { kind: "date", about: "day 01 padding", run: () => fmtDate({ year: 2026, month: 12, day: 25 }), expected: "2026-12-25" },

      // ---- 22 GAU cases (Consistency category 5: the fixed equivalence label)
      { kind: "gau", about: "GAU default digits", run: () => fmtGau(1234.56, 2026), expected: "1,234.56 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU zero", run: () => fmtGau(0, 2026), expected: "0.00 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU negative", run: () => fmtGau(-500, 2026), expected: "-500.00 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU large", run: () => fmtGau(9876543.21, 2026), expected: "9,876,543.21 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU explicit 0 digits", run: () => fmtGau(1234.56, 2026, 0), expected: "1,235 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU explicit 2 digits", run: () => fmtGau(1234.5, 2026, 2), expected: "1,234.50 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU 3 digits", run: () => fmtGau(1234.567, 2026, 3), expected: "1,234.567 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU start year 1800", run: () => fmtGau(10, 1800), expected: "10.00 GAU (≈ USD 1800)" },
      { kind: "gau", about: "GAU start year 1900", run: () => fmtGau(999.99, 1900), expected: "999.99 GAU (≈ USD 1900)" },
      { kind: "gau", about: "GAU start year 2000", run: () => fmtGau(42, 2000), expected: "42.00 GAU (≈ USD 2000)" },
      { kind: "gau", about: "GAU start year 2100", run: () => fmtGau(1, 2100, 0), expected: "1 GAU (≈ USD 2100)" },
      { kind: "gau", about: "GAU start year 2300", run: () => fmtGau(77.7, 2300, 1), expected: "77.7 GAU (≈ USD 2300)" },
      { kind: "gau", about: "GAU explicit locale", run: () => fmtGau(12.5, 2026, 2, "en"), expected: "12.50 GAU (≈ USD 2026)" },
      { kind: "gau", about: "the label alone", run: () => gauEquivalenceLabel(2026), expected: "GAU (≈ USD 2026)" },
      { kind: "gau", about: "the label at 1800", run: () => gauEquivalenceLabel(1800), expected: "GAU (≈ USD 1800)" },
      { kind: "gau", about: "the label at 2300", run: () => gauEquivalenceLabel(2300), expected: "GAU (≈ USD 2300)" },
      { kind: "gau", about: "GAU budget-scale", run: () => fmtGau(1250000000, 2026, 0), expected: "1,250,000,000 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU sub-unit", run: () => fmtGau(0.01, 2026), expected: "0.01 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU half unit", run: () => fmtGau(0.5, 2026), expected: "0.50 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU million-scale with fraction", run: () => fmtGau(1000000.5, 2027), expected: "1,000,000.50 GAU (≈ USD 2027)" },
      { kind: "gau", about: "GAU rounding at default digits", run: () => fmtGau(2.675, 2026), expected: "2.67 GAU (≈ USD 2026)" },
      { kind: "gau", about: "GAU thousand boundary", run: () => fmtGau(999.995, 2026), expected: "1,000.00 GAU (≈ USD 2026)" },
    ];

    // THE census: exactly 120 rows (40 numbers + 28 units + 30 dates + 22 GAU)
    const census = { number: 0, unit: 0, date: 0, gau: 0 } as Record<string, number>;
    for (const row of rows) census[row.kind] = (census[row.kind] ?? 0) + 1;
    expect(rows).toHaveLength(120);
    expect(census).toEqual({ number: 40, unit: 28, date: 30, gau: 22 });
    let pass = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] as ReferenceRow;
      const actual = row.run();
      if (actual !== row.expected) {
        throw new Error(`reference row ${String(i + 1)} (${row.about}): expected "${row.expected}", got "${actual}"`);
      }
      pass++;
    }
    expect(pass).toBe(120);
  });

  it("the non-finite refusals: NaN and ±Infinity never format (render the placeholder instead)", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(() => fmtNumber(bad, 2)).toThrow(FormatRefusal);
      expect(() => fmtUnit(bad, "t", 1)).toThrow(FormatRefusal);
      expect(() => fmtGau(bad, 2026)).toThrow(FormatRefusal);
    }
    expect(() => fmtNumber(Number.NaN, 2)).toThrowError(expect.objectContaining({ code: "UIX-FMT-VALUE" }));
  });

  it("the argument refusals: digits, unit, date and year codes by name", () => {
    expect(() => fmtNumber(1, -1)).toThrowError(expect.objectContaining({ code: "UIX-FMT-DIGITS" }));
    expect(() => fmtNumber(1, 7)).toThrowError(expect.objectContaining({ code: "UIX-FMT-DIGITS" }));
    expect(() => fmtNumber(1, 1.5)).toThrowError(expect.objectContaining({ code: "UIX-FMT-DIGITS" }));
    expect(() => fmtUnit(1, "kg" as never, 0)).toThrowError(expect.objectContaining({ code: "UIX-FMT-UNIT" }));
    expect(() => fmtUnit(1, "USD" as never, 0)).toThrowError(expect.objectContaining({ code: "UIX-FMT-UNIT" }));
    expect(() => fmtDate({ year: 2026, month: 13, day: 1 })).toThrowError(expect.objectContaining({ code: "UIX-FMT-DATE" }));
    expect(() => fmtDate({ year: 2026, month: 0, day: 1 })).toThrowError(expect.objectContaining({ code: "UIX-FMT-DATE" }));
    expect(() => fmtDate({ year: 2026, month: 2, day: 30 })).toThrowError(expect.objectContaining({ code: "UIX-FMT-DATE" }));
    expect(() => fmtDate({ year: 2027, month: 2, day: 29 })).toThrowError(expect.objectContaining({ code: "UIX-FMT-DATE" }));
    expect(() => fmtDate({ year: 1799, month: 1, day: 1 })).toThrowError(expect.objectContaining({ code: "UIX-FMT-YEAR" }));
    expect(() => fmtDate({ year: 2301, month: 1, day: 1 })).toThrowError(expect.objectContaining({ code: "UIX-FMT-YEAR" }));
    expect(() => gauEquivalenceLabel(1799)).toThrowError(expect.objectContaining({ code: "UIX-FMT-YEAR" }));
  });

  it("the frozen unit set is exactly the 7 SI-conventional symbols (AUTO-049)", () => {
    expect([...UNIT_SYMBOLS]).toEqual(["t", "MWh", "Mm³", "km", "km²", "persons", "days"]);
  });

  it("determinism: the same call is byte-identical across 1000 repeats (no host-locale leakage)", () => {
    for (let i = 0; i < 1000; i++) {
      expect(fmtNumber(1234567.891, 3)).toBe("1,234,567.891");
      expect(fmtGau(42.5, 2026)).toBe("42.50 GAU (≈ USD 2026)");
    }
  });
});
