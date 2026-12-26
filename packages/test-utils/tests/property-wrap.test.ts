/**
 * @tst-id TC-0007
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT,PT
 * @tst-requirement WBS-006027
 * @tst-wbs WBS-006027
 * @tst-owner TST
 * @tst-status active
 *
 * Property-test wrapper (WBS-006027 acceptance): logs the seed AND the
 * counterexample in 5 of 5 injected failures; default run is 1000 cases;
 * any count from 10 to 100000 is accepted (and outside rejected).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PROPERTY_CASES,
  MAX_PROPERTY_CASES,
  MIN_PROPERTY_CASES,
  runProperty,
} from "../src/index.ts";

describe("TC-0007 property wrapper (WBS-006027)", () => {
  it("logs seed and counterexample in 5 of 5 injected failures", async () => {
    const failures: { name: string; arbitrary: fc.Arbitrary<unknown>; predicate: (v: unknown) => boolean }[] = [
      { name: "even-integer", arbitrary: fc.integer(), predicate: (v) => (v as number) % 2 === 0 },
      { name: "non-empty-string", arbitrary: fc.string(), predicate: (v) => (v as string).length > 0 },
      { name: "positive-float", arbitrary: fc.float({ noNaN: true }), predicate: (v) => (v as number) > 0 },
      { name: "short-array", arbitrary: fc.array(fc.integer(), { maxLength: 3 }), predicate: (v) => (v as unknown[]).length < 2 },
      { name: "throws-inside", arbitrary: fc.integer({ min: 1 }), predicate: () => { throw new Error("injected predicate crash"); } },
    ];
    expect(failures.length).toBe(5);
    for (const failure of failures) {
      const lines: string[] = [];
      const result = await runProperty(failure.name, failure.arbitrary, failure.predicate, {
        seed: 20261226,
        cases: 50,
        logLine: (line) => lines.push(line),
      });
      expect(result.passed, `property "${failure.name}" must fail`).toBe(false);
      // seed logged BEFORE the run (first line, through the caller's sink)
      expect(lines[0]).toContain("[test-utils][seed]");
      expect(lines[0]).toContain("seed=20261226");
      // failure report carries the seed and the shrunk counterexample
      expect(result.shrinkReport).toContain(`"${failure.name}" FAILED`);
      expect(result.shrinkReport).toContain("seed=20261226");
      expect(result.shrinkReport).toContain("shrunk counterexample=");
      expect(result.counterexample).toBeDefined();
      expect(result.numShrinks).toBeGreaterThanOrEqual(0);
      expect(lines.some((line) => line.includes("shrunk counterexample"))).toBe(true);
    }
  });

  it("passing property: no failure report, passed=true, default case count is 1000", async () => {
    const lines: string[] = [];
    const result = await runProperty("always-true", fc.integer(), () => true, {
      logLine: (line) => lines.push(line),
    });
    expect(result.passed).toBe(true);
    expect(result.cases).toBe(DEFAULT_PROPERTY_CASES);
    expect(DEFAULT_PROPERTY_CASES).toBe(1000);
    expect(result.shrinkReport).toBe("");
    expect(result.counterexample).toBeUndefined();
    expect(lines.filter((line) => line.includes("shrunk")).length).toBe(0);
  });

  it("accepts any count from 10 to 100000; rejects outside", async () => {
    for (const cases of [MIN_PROPERTY_CASES, 100, DEFAULT_PROPERTY_CASES, 5000, MAX_PROPERTY_CASES]) {
      const result = await runProperty(`cases-${cases}`, fc.integer({ min: 0, max: 9 }), () => true, { cases });
      expect(result.cases).toBe(cases);
    }
    expect(() => runProperty("too-few", fc.integer(), () => true, { cases: MIN_PROPERTY_CASES - 1 })).toThrow(RangeError);
    expect(() => runProperty("too-many", fc.integer(), () => true, { cases: MAX_PROPERTY_CASES + 1 })).toThrow(RangeError);
    expect(() => runProperty("fractional", fc.integer(), () => true, { cases: 12.5 })).toThrow(RangeError);
  });
});
