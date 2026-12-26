/**
 * @tst-id TC-0001
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT,PT
 * @tst-requirement |P39.02|
 * @tst-wbs WBS-006021
 * @tst-owner TST
 * @tst-status active
 *
 * Seeded test PRNG helper (WBS-006021 acceptance): same seed yields an
 * identical 1000-value sequence in 3 of 3 runs (0 differences); the seed
 * appears in the test output; derived seeds are stable; helpers reject
 * out-of-range use. Math.random is banned package-wide by LINT-DET-RAND.
 */
import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_TEST_SEED,
  createSeededPrng,
  deriveSeed,
  logSeed,
} from "../src/index.ts";

function sequenceOf(seed: number, length: number): number[] {
  const prng = createSeededPrng(seed);
  return Array.from({ length }, () => prng.next());
}

describe("TC-0001 seeded test PRNG (WBS-006021)", () => {
  it("same seed yields an identical 1000-value sequence in 3 of 3 runs", () => {
    const run1 = sequenceOf(20261226, 1000);
    const run2 = sequenceOf(20261226, 1000);
    const run3 = sequenceOf(20261226, 1000);
    expect(run1.length).toBe(1000);
    expect(run2).toEqual(run1); // 0 differences
    expect(run3).toEqual(run1); // 0 differences
  });

  it("different seeds yield different sequences", () => {
    expect(sequenceOf(20261226, 100)).not.toEqual(sequenceOf(20261227, 100));
  });

  it("string seeds fold stably through FNV-1a (same string, same stream)", () => {
    const a = createSeededPrng("mini-two-provinces");
    const b = createSeededPrng("mini-two-provinces");
    expect(a.seed).toBe(b.seed);
    expect(sequenceOf(a.seed, 64)).toEqual(sequenceOf(b.seed, 64));
  });

  it("the seed appears in the test output via logSeed", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      logSeed("TC-0001", 20261226);
      const lines = spy.mock.calls.map((args) => String(args[0]));
      expect(lines.some((line) => line.includes("[test-utils][seed]") && line.includes("seed=20261226"))).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("deriveSeed is stable per (base, label) and differs across labels", () => {
    expect(deriveSeed(20261226, "fixtures")).toBe(deriveSeed(20261226, "fixtures"));
    expect(deriveSeed(20261226, "fixtures")).not.toBe(deriveSeed(20261226, "mutations"));
  });

  it("int/pick/shuffle validate their inputs", () => {
    const prng = createSeededPrng(DEFAULT_TEST_SEED);
    expect(() => prng.int(0)).toThrow(RangeError);
    expect(() => prng.int(1.5)).toThrow(RangeError);
    expect(() => prng.pick<number>([])).toThrow(RangeError);
    const shuffled = prng.shuffle([1, 2, 3, 4, 5]);
    expect(shuffled.slice().sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });
});
