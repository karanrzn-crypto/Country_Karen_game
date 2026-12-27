/**
 * @tst-id TC-0070
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034028
 * @tst-wbs WBS-034028
 * @tst-owner AIC
 * @tst-status active
 *
 * The seven-dimension personality vector (WBS-034028 acceptance):
 *  - EXACTLY 7 dimensions, each keyed per the frozen spec table;
 *  - values outside [0, 1] rejected in 100% of the 14 boundary fixtures
 *    (one below 0 + one above 1 per dimension);
 *  - the boundary values 0 and 1 are LEGAL personalities (edge case 11 —
 *    extreme combinations are policed by pathology detectors, never by
 *    censoring the parameter space);
 *  - defaults equal the spec table: 0.5 on every dimension;
 *  - non-array, wrong-width and non-finite inputs reject with named
 *    codes, and every offending dimension is reported (not just the
 *    first).
 */
import { describe, expect, it } from "vitest";
import {
  PERSONALITY_DIMENSIONS,
  PERSONALITY_DIMENSION_COUNT,
  PERSONALITY_COLUMNS,
  DEFAULT_PERSONALITY,
  validatePersonalityVector,
  assertPersonalityVector,
} from "../../src/ai/schema/personality.ts";

describe("TC-0070 personality vector schema (WBS-034028)", () => {
  it("has EXACTLY 7 dimensions with the frozen keys, in the frozen order", () => {
    expect(PERSONALITY_DIMENSIONS.length).toBe(7);
    expect(PERSONALITY_DIMENSION_COUNT).toBe(7);
    expect(PERSONALITY_DIMENSIONS.map((d) => d.key)).toEqual([
      "riskTolerance",
      "tradeOpenness",
      "territorialAmbition",
      "institutionalConservatism",
      "alliancePreference",
      "militaryPosture",
      "domesticPriority",
    ]);
    // 0 fixed labels: no dimension maps to an archetype string
    for (const dim of PERSONALITY_DIMENSIONS) {
      expect(dim.weights.length).toBeGreaterThan(0);
    }
  });

  it("defaults equal the spec table: 0.5 on every dimension", () => {
    expect(DEFAULT_PERSONALITY.length).toBe(7);
    for (let i = 0; i < 7; i++) {
      expect(DEFAULT_PERSONALITY[i]).toBe(0.5);
    }
    expect(validatePersonalityVector(DEFAULT_PERSONALITY).valid).toBe(true);
  });

  it("rejects all 14 boundary fixtures (below 0 / above 1 per dimension)", () => {
    let rejected = 0;
    for (let i = 0; i < PERSONALITY_DIMENSION_COUNT; i++) {
      for (const bad of [-0.01, 1.01]) {
        const vector = [...DEFAULT_PERSONALITY] as number[];
        vector[i] = bad;
        const report = validatePersonalityVector(vector);
        expect(report.valid, `dimension ${i} = ${bad} must reject`).toBe(false);
        expect(report.issues.some((issue) => issue.code === "AIC-PERSONALITY-OUT-OF-RANGE" && issue.index === i)).toBe(true);
        rejected += 1;
      }
    }
    expect(rejected).toBe(14); // 7 dimensions x 2 boundaries — 100%
  });

  it("accepts the boundary values 0 and 1 (edge case 11: extremes are legal)", () => {
    expect(validatePersonalityVector([0, 0, 0, 0, 0, 0, 0]).valid).toBe(true);
    expect(validatePersonalityVector([1, 1, 1, 1, 1, 1, 1]).valid).toBe(true);
    expect(validatePersonalityVector([0, 1, 0, 1, 0, 1, 0]).valid).toBe(true);
  });

  it("rejects non-arrays, wrong widths and non-finite values with named codes", () => {
    expect(validatePersonalityVector("aggressive").issues[0]?.code).toBe("AIC-PERSONALITY-NOT-ARRAY");
    expect(validatePersonalityVector(null).issues[0]?.code).toBe("AIC-PERSONALITY-NOT-ARRAY");
    const short = [0.5, 0.5, 0.5];
    expect(validatePersonalityVector(short).issues.some((i) => i.code === "AIC-PERSONALITY-WRONG-LENGTH")).toBe(true);
    const long = [...DEFAULT_PERSONALITY, 0.5];
    expect(validatePersonalityVector(long).issues.some((i) => i.code === "AIC-PERSONALITY-WRONG-LENGTH")).toBe(true);
    const nan = [...DEFAULT_PERSONALITY] as number[];
    nan[3] = Number.NaN;
    expect(validatePersonalityVector(nan).issues.some((i) => i.code === "AIC-PERSONALITY-NOT-FINITE" && i.index === 3)).toBe(true);
    const inf = [...DEFAULT_PERSONALITY] as number[];
    inf[6] = Number.POSITIVE_INFINITY;
    expect(validatePersonalityVector(inf).issues.some((i) => i.code === "AIC-PERSONALITY-NOT-FINITE")).toBe(true);
  });

  it("reports EVERY offending dimension, not just the first (assert throws the first)", () => {
    const two = [0.5, -1, 0.5, 2, 0.5, 0.5, 0.5];
    const report = validatePersonalityVector(two);
    expect(report.valid).toBe(false);
    expect(report.issues.length).toBe(2);
    expect(() => assertPersonalityVector(two)).toThrowError(/AIC-PERSONALITY-OUT-OF-RANGE/);
    expect(() => assertPersonalityVector(two)).toThrowError(/plus 1 more issue/);
  });

  it("carries 7 float64 actor-table columns in the frozen order", () => {
    expect(PERSONALITY_COLUMNS.length).toBe(7);
    expect(PERSONALITY_COLUMNS[0]).toEqual({ name: "personality0", kind: "float64" });
    expect(PERSONALITY_COLUMNS[6]).toEqual({ name: "personality6", kind: "float64" });
  });
});
