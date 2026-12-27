/**
 * @tst-id TC-0066
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035021
 * @tst-wbs WBS-035021
 * @tst-owner KNW
 * @tst-status active
 *
 * The seeded estimate noise model (WBS-035021 acceptance):
 *  - the noise stays within the configured bound in 100% of 10 000 draws
 *    (|estimate - value| <= noiseBound * |value|), across magnitudes and
 *    the (proposed) default bound;
 *  - replay of 10 seeds gives identical sequences (determinism, ASM-KNW-03);
 *  - streams are independent per (observer, subject, topic) — different
 *    observers draw different sequences at the same position;
 *  - the degenerate cases hold: value 0 -> point interval, zero bound ->
 *    the exact value, and the interval is always a valid covering pair.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng } from "@farmandeh/test-utils";
import { noiseStreamFor, noisyEstimate } from "../src/knowledge/noise.ts";
import { DEFAULT_KNW_CONFIG } from "../src/knowledge/config.ts";

describe("TC-0066 seeded estimate noise (WBS-035021)", () => {
  it("stays within the configured bound in 100% of 10 000 draws", () => {
    const rng = createSeededPrng(20261230);
    const params = DEFAULT_KNW_CONFIG.noise;
    const magnitudes = [1e-6, 0.5, 1, 42, 120_000, 9.7e9, 3.3e12];
    let draws = 0;
    for (let i = 0; i < 10_000; i++) {
      const value = magnitudes[rng.int(magnitudes.length)] as number * (rng.next() + 0.5);
      const stream = noiseStreamFor(0x5eed_0001n, 1 + rng.int(200), 1 + rng.int(200), rng.int(25));
      const draw = noisyEstimate(stream, value, params);
      draws += 1;
      // the bounded-error contract
      expect(Math.abs(draw.estimate - value)).toBeLessThanOrEqual(params.noiseBound * Math.abs(value) + 1e-9);
      // the interval is a valid covering pair around the estimate
      expect(draw.confidence[0]).toBeLessThanOrEqual(draw.estimate);
      expect(draw.confidence[1]).toBeGreaterThanOrEqual(draw.estimate);
      expect(Number.isFinite(draw.estimate)).toBe(true);
    }
    expect(draws).toBe(10_000);
  });

  it("replays identical sequences for 10 seeds (determinism)", () => {
    for (let s = 0; s < 10; s++) {
      const seed = BigInt(20261228 + s);
      const a = noiseStreamFor(seed, 7, 19, 3);
      const b = noiseStreamFor(seed, 7, 19, 3);
      const drawsA: number[] = [];
      const drawsB: number[] = [];
      for (let i = 0; i < 100; i++) {
        drawsA.push(noisyEstimate(a, 80_000, DEFAULT_KNW_CONFIG.noise).estimate);
        drawsB.push(noisyEstimate(b, 80_000, DEFAULT_KNW_CONFIG.noise).estimate);
      }
      expect(drawsA).toEqual(drawsB); // same seed -> same sequence, bit-exact
      // and a different seed actually differs (the seeds are live)
      if (s > 0) {
        const other = noiseStreamFor(BigInt(20261228), 7, 19, 3);
        const drawsOther: number[] = [];
        for (let i = 0; i < 100; i++) {
          drawsOther.push(noisyEstimate(other, 80_000, DEFAULT_KNW_CONFIG.noise).estimate);
        }
        expect(drawsOther).not.toEqual(drawsA);
      }
    }
  });

  it("derives INDEPENDENT streams per observer/subject/topic", () => {
    const seed = 0xfeed_1234n;
    const obs1 = noiseStreamFor(seed, 1, 2, 3);
    const obs2 = noiseStreamFor(seed, 5, 2, 3); // different observer
    const subj2 = noiseStreamFor(seed, 1, 9, 3); // different subject
    const topic2 = noiseStreamFor(seed, 1, 2, 8); // different topic
    const first = (stream: ReturnType<typeof noiseStreamFor>): number[] => {
      const out: number[] = [];
      for (let i = 0; i < 8; i++) out.push(noisyEstimate(stream, 1000, { noiseBound: 0.5, intervalWidth: 0.4 }).estimate);
      return out;
    };
    const baseline = first(obs1);
    expect(first(obs2)).not.toEqual(baseline);
    expect(first(subj2)).not.toEqual(baseline);
    expect(first(topic2)).not.toEqual(baseline);
  });

  it("regression (P04-RV-9 defect 1): adversarial magnitudes stay inside the bound (ULP slack)", () => {
    // sweep every power-of-two magnitude (2^-40 .. 2^43) with 64 draws
    // each — the three-step rounding chain must never false-fire the
    // bounded-error assertion, and the bound itself must hold
    const params = DEFAULT_KNW_CONFIG.noise;
    let draws = 0;
    for (let exp = -40; exp <= 43; exp++) {
      const value = 2 ** exp;
      const stream = noiseStreamFor(0xade_1n, 1 + ((exp + 40) % 97), 2, 3);
      for (let i = 0; i < 64; i++) {
        const draw = noisyEstimate(stream, value, params);
        draws += 1;
        expect(Math.abs(draw.estimate - value)).toBeLessThanOrEqual(
          params.noiseBound * Math.abs(value) + Math.abs(value) * 1e-12 + Number.MIN_VALUE,
        );
      }
    }
    expect(draws).toBe(84 * 64);
  });

  it("handles the degenerate cases: zero value, zero bound, zero width", () => {
    const stream = noiseStreamFor(42n, 1, 2, 3);
    // value 0 -> the point estimate 0 with interval [0, 0] (valid pair)
    const zero = noisyEstimate(stream, 0, DEFAULT_KNW_CONFIG.noise);
    expect(zero.estimate).toBe(0);
    expect(zero.confidence).toEqual([0, 0]);
    // zero noise bound -> the exact value, zero-error replay
    const exact = noisyEstimate(stream, 123_456.5, { noiseBound: 0, intervalWidth: 0.25 });
    expect(exact.estimate).toBe(123_456.5);
    expect(exact.confidence[0]).toBeLessThan(123_456.5);
    expect(exact.confidence[1]).toBeGreaterThan(123_456.5);
    // zero interval width -> the degenerate covering point interval
    const point = noisyEstimate(stream, 500, { noiseBound: 0.5, intervalWidth: 0 });
    expect(point.confidence).toEqual([point.estimate, point.estimate]);
    // invalid params reject (never a silent nonsense draw)
    expect(() => noisyEstimate(stream, 5, { noiseBound: -1, intervalWidth: 0.1 })).toThrowError(/noiseBound/);
    expect(() => noisyEstimate(stream, Number.NaN, DEFAULT_KNW_CONFIG.noise)).toThrowError(/finite/);
  });
});
