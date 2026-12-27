/**
 * @tst-id TC-0068
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035023
 * @tst-wbs WBS-035023
 * @tst-owner KNW
 * @tst-status active
 *
 * The staleness classification (WBS-035023 acceptance):
 *  - classes are assigned correctly in 100% of 300 fixtures, including
 *    the exact boundaries (age == freshMax -> fresh; +1 -> aging;
 *    age == agingMax -> aging; +1 -> stale);
 *  - the thresholds live in config data marked (proposed) — the default
 *    (30/90) validates and stays below one another;
 *  - negative ages and broken thresholds reject with typed errors.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng } from "@farmandeh/test-utils";
import { STALENESS_CLASSES, classifyStaleness } from "../src/knowledge/staleness.ts";
import { DEFAULT_KNW_CONFIG, validateKnowledgeConfig } from "../src/knowledge/config.ts";

const THRESHOLDS = DEFAULT_KNW_CONFIG.staleness;

function expectedClass(age: number, fresh: number, aging: number): string {
  if (age <= fresh) return "fresh";
  if (age <= aging) return "aging";
  return "stale";
}

describe("TC-0068 staleness classification (WBS-035023)", () => {
  it("classifies 300 fixtures correctly (boundaries inclusive, 3 classes)", () => {
    const rng = createSeededPrng(20270101);
    let count = 0;
    // 294 seeded ages across the full range
    for (let i = 0; i < 294; i++) {
      const age = rng.int(400); // 0..399 — well past every threshold
      expect(classifyStaleness(age, THRESHOLDS)).toBe(expectedClass(age, THRESHOLDS.freshMaxDays, THRESHOLDS.agingMaxDays));
      count += 1;
    }
    // the 6 exact boundary cases (the off-by-one contract)
    const boundaries = [
      0,
      THRESHOLDS.freshMaxDays, // inclusive fresh
      THRESHOLDS.freshMaxDays + 1, // first aging
      THRESHOLDS.agingMaxDays, // inclusive aging
      THRESHOLDS.agingMaxDays + 1, // first stale
      365 * 50, // half a century old
    ];
    for (const age of boundaries) {
      expect(classifyStaleness(age, THRESHOLDS)).toBe(
        expectedClass(age, THRESHOLDS.freshMaxDays, THRESHOLDS.agingMaxDays),
      );
      count += 1;
    }
    expect(count).toBe(300);
    expect(STALENESS_CLASSES).toEqual(["fresh", "aging", "stale"]);
  });

  it("keeps the thresholds as validated (proposed) config data", () => {
    expect(Number.isInteger(THRESHOLDS.freshMaxDays)).toBe(true);
    expect(Number.isInteger(THRESHOLDS.agingMaxDays)).toBe(true);
    expect(THRESHOLDS.freshMaxDays).toBeLessThan(THRESHOLDS.agingMaxDays);
    expect(validateKnowledgeConfig(DEFAULT_KNW_CONFIG).valid).toBe(true);
    // a custom calibration is first-class data (OQ-KNW-04 — P24 may retune)
    expect(classifyStaleness(5, { freshMaxDays: 3, agingMaxDays: 10 })).toBe("aging");
    expect(classifyStaleness(5, { freshMaxDays: 3, agingMaxDays: 10 }) === "aging").toBe(true);
  });

  it("rejects negative ages and broken thresholds (typed, no nonsense classes)", () => {
    expect(() => classifyStaleness(-1, THRESHOLDS)).toThrowError(/KNW-AGE-NEGATIVE/);
    expect(() => classifyStaleness(1.5, THRESHOLDS)).toThrowError(/KNW-AGE-NOT-INTEGER/);
    // fresh >= aging empties the aging class — a config error, not a variant
    expect(() => classifyStaleness(5, { freshMaxDays: 10, agingMaxDays: 10 })).toThrowError(
      /KNW-STALENESS-THRESHOLDS/,
    );
    expect(() => classifyStaleness(5, { freshMaxDays: -1, agingMaxDays: 10 })).toThrowError(
      /KNW-STALENESS-THRESHOLDS/,
    );
  });
});
