/**
 * @tst-id TC-0002
 * @tst-layer unit
 * @tst-class C-GOLDEN
 * @tst-evidence UT
 * @tst-requirement WBS-006022
 * @tst-wbs WBS-006022
 * @tst-owner TST
 * @tst-status active
 *
 * Shared Vitest base settings (WBS-006022 acceptance): the base config logs
 * one seed line per test file (3 of 3 sample "packages" here = 3 finished
 * modules through the seed reporter; the live run covers 5 real packages)
 * with 0 missing, and the timeout default is 30 s.
 */
import { describe, expect, it, vi } from "vitest";
import {
  createSeedLineReporter,
  defineBaseTestConfig,
  resolveTestSeed,
} from "../vitest.base.ts";

describe("TC-0002 Vitest base config (WBS-006022)", () => {
  it("timeout default is 30 s (x5 under the coverage stage's instrumentation)", () => {
    const config = defineBaseTestConfig();
    // vitest 5 spells the default test timeout `testTimeout`
    const testOptions = config.test as { testTimeout?: number } | undefined;
    // uninstrumented runs carry the documented 30 s default; the coverage
    // stage (FARMANDEH_COVERAGE=1, set by scripts/run-coverage.mjs) scales
    // it x5 — the PERF-SMOKE sensitivity pattern (a timing/timeout claim
    // under v8 instrumentation is not evidence)
    const expected = process.env.FARMANDEH_COVERAGE ? 150_000 : 30_000;
    expect(testOptions?.testTimeout).toBe(expected);
  });

  it("default include covers every package tests directory", () => {
    const config = defineBaseTestConfig();
    expect(config.test?.include).toEqual(["packages/**/tests/**/*.test.ts"]);
  });

  it("logs exactly one seed line per finished test file — 3 of 3 modules, 0 missing", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const reporter = createSeedLineReporter(20261226);
      // fire the hook with a minimal module stand-in (the full TestModule
      // shape is vitest-internal; the reporter only reads moduleId)
      const onEnd = reporter.onTestModuleEnd as unknown as (testModule: { moduleId: string }) => void;
      const moduleIds = [
        "/repo/packages/test-utils/tests/seed.test.ts",
        "/repo/packages/tools/evidence/tests/bundle.test.ts",
        "/repo/packages/tools/catalog/tests/generate.test.ts",
      ];
      for (const moduleId of moduleIds) onEnd({ moduleId });
      const lines = spy.mock.calls.map((args) => String(args[0])).filter((line) => line.includes("[test-utils][seed]"));
      expect(lines.length).toBe(3);
      for (const moduleId of moduleIds) {
        expect(lines.some((line) => line.includes(`file=${moduleId}`) && line.includes("seed=20261226"))).toBe(true);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("seed resolution: frozen default, valid env override, invalid env rejected", () => {
    expect(resolveTestSeed({})).toBe(20261226);
    expect(resolveTestSeed({ FARMANDEH_TEST_SEED: "12345" })).toBe(12345);
    expect(() => resolveTestSeed({ FARMANDEH_TEST_SEED: "not-a-number" })).toThrow(RangeError);
    expect(() => resolveTestSeed({ FARMANDEH_TEST_SEED: "-3" })).toThrow(RangeError);
  });
});
