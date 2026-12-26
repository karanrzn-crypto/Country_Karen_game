/**
 * @tst-id TC-0022
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT,GR
 * @tst-requirement WBS-002020
 * @tst-wbs WBS-002020
 * @tst-owner KRN
 * @tst-status active
 *
 * Deterministic math helpers (WBS-002020 acceptance):
 *  - every golden point reproduces its EXACT recorded bits (bit-level
 *    cross-platform regression — the strongest determinism signal we have);
 *  - every golden point is within 1e-13 (exp/log) / 1e-12 (pow) relative of
 *    the independent 50-digit mpmath reference (correctness);
 *  - domain edges (overflow -> +Inf, underflow -> 0, x <= 0 -> NaN) fixed;
 *  - PT-1000: detLog(detExp(x)) round-trips to x within 1e-12 on [-30, 30].
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { clamp, detExp, detLog, detPow, invLerp, lerp } from "../src/kernel/detmath.ts";
import golden from "./fixtures/detmath.golden.json";

interface GoldenRow {
  readonly exact: string;
  readonly relErr: number | null;
  readonly ref: string;
  readonly domain: "overflow" | "subnormal" | null;
}
interface GoldenTable {
  readonly toleranceRelativeExpLog: number;
  readonly toleranceRelativePow: number;
  readonly measuredMaxRelativeError: { readonly exp: number; readonly log: number; readonly pow: number };
  readonly exp: ReadonlyArray<GoldenRow & { readonly x: number }>;
  readonly log: ReadonlyArray<GoldenRow & { readonly x: number }>;
  readonly pow: ReadonlyArray<GoldenRow & { readonly b: number; readonly e: number }>;
  readonly lerp: ReadonlyArray<GoldenRow & { readonly a: number; readonly b: number; readonly t: number }>;
}

const goldenTable = golden as unknown as GoldenTable;

describe("TC-0022 deterministic math helpers (WBS-002020)", () => {
  it("golden table is present and non-trivial", () => {
    expect(goldenTable.exp.length).toBeGreaterThanOrEqual(70);
    expect(goldenTable.log.length).toBeGreaterThanOrEqual(60);
    expect(goldenTable.pow.length).toBeGreaterThanOrEqual(30);
    expect(goldenTable.lerp.length).toBeGreaterThanOrEqual(6);
  });

  it("detExp reproduces every golden point bit-exactly", () => {
    for (const row of goldenTable.exp) {
      expect(detExp(row.x), `detExp(${row.x}) exact bits`).toBe(Number(row.exact));
    }
  });

  it("detExp stays within 1e-13 relative of the mpmath reference (or the double domain edge)", () => {
    for (const row of goldenTable.exp) {
      const got = detExp(row.x);
      const ref = Number(row.ref);
      if (row.relErr === null) {
        // Domain edge, labelled by the independent reference generator:
        // overflow -> +Inf is the only representable target; subnormal tail
        // -> 0 or a subnormal (exact bits are asserted in the test above).
        if (row.domain === "overflow") {
          expect(got, `x=${row.x}: ref beyond MAX_DOUBLE -> +Inf`).toBe(Number.POSITIVE_INFINITY);
        } else {
          expect(
            got === 0 || Math.abs(got) < 2.3e-308,
            `x=${row.x}: ref in the subnormal/underflow tail -> 0 or subnormal, got ${got}`,
          ).toBe(true);
        }
        continue;
      }
      expect(row.relErr, `relErr for x=${row.x}`).toBeLessThanOrEqual(goldenTable.toleranceRelativeExpLog);
      const rel = Math.abs(got - ref) / Math.max(Math.abs(ref), Number.MIN_VALUE);
      expect(rel, `detExp(${row.x}) vs mpmath`).toBeLessThanOrEqual(goldenTable.toleranceRelativeExpLog);
    }
  });

  it("detLog reproduces every golden point bit-exactly and within tolerance", () => {
    for (const row of goldenTable.log) {
      const got = detLog(row.x);
      expect(got, `detLog(${row.x}) exact bits`).toBe(Number(row.exact));
      const ref = Number(row.ref);
      const rel = ref === 0 ? (got === 0 ? 0 : Number.POSITIVE_INFINITY) : Math.abs(got - ref) / Math.abs(ref);
      expect(rel, `detLog(${row.x}) vs mpmath (rel=${rel})`).toBeLessThanOrEqual(goldenTable.toleranceRelativeExpLog);
    }
  });

  it("detPow reproduces every golden point bit-exactly and within tolerance", () => {
    for (const row of goldenTable.pow) {
      const got = detPow(row.b, row.e);
      expect(got, `detPow(${row.b}, ${row.e}) exact bits`).toBe(Number(row.exact));
      const ref = Number(row.ref);
      const rel = Math.abs(got - ref) / Math.abs(ref);
      expect(rel, `detPow(${row.b}, ${row.e}) vs mpmath (rel=${rel})`).toBeLessThanOrEqual(goldenTable.toleranceRelativePow);
    }
  });

  it("lerp golden points are exact", () => {
    for (const row of goldenTable.lerp) {
      expect(lerp(row.a, row.b, row.t)).toBe(Number(row.exact));
    }
  });

  it("domain edges are fixed: overflow, underflow and illegal input", () => {
    expect(detExp(800)).toBe(Number.POSITIVE_INFINITY);
    expect(detExp(709.79)).toBe(Number.POSITIVE_INFINITY);
    expect(detExp(-800)).toBe(0);
    expect(detExp(Number.NaN)).toBeNaN();
    expect(detLog(0)).toBeNaN();
    expect(detLog(-1.5)).toBeNaN();
    expect(detLog(Number.NaN)).toBeNaN();
    expect(detLog(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(detPow(-2, 3)).toBeNaN();
    expect(detPow(0, 2)).toBe(0);
    expect(detPow(1, 1e308)).toBe(1);
  });

  it("clamp and invLerp behave exactly", () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-5, 0, 3)).toBe(0);
    expect(clamp(1.5, 0, 3)).toBe(1.5);
    expect(invLerp(0, 10, 2.5)).toBeCloseTo(0.25, 15);
    expect(lerp(0, 10, 0.25)).toBe(2.5);
  });

  it("PT-1000: detLog(detExp(x)) round-trips within 1e-12 relative on [-30, 30]", async () => {
    const result = await runProperty(
      "detmath-exp-log-round-trip",
      fc.double({ min: -30, max: 30, noNaN: true }),
      (x) => {
        const round = detLog(detExp(x));
        return Math.abs(round - x) <= 1e-12;
      },
      { cases: 1000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });

  it("PT-1000: detExp(a+b) === detExp(a)*detExp(b) within 1e-12 relative on safe magnitudes", async () => {
    const pairArb = fc.tuple(
      fc.double({ min: -10, max: 10, noNaN: true }),
      fc.double({ min: -10, max: 10, noNaN: true }),
    );
    const result = await runProperty(
      "detmath-exp-additivity",
      pairArb,
      ([a, b]) => {
        const lhs = detExp(a + b);
        const rhs = detExp(a) * detExp(b);
        return Math.abs(lhs - rhs) / Math.max(Math.abs(lhs), Math.abs(rhs), 1e-300) <= 1e-12;
      },
      { cases: 1000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });
});
