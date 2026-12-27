/**
 * @tst-id TC-0062
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035016
 * @tst-wbs WBS-035016
 * @tst-owner KNW
 * @tst-status active
 *
 * Knowledge record validators (WBS-035016 acceptance):
 *  - the three families reject out-of-range data: 60 of 60 invalid
 *    fixtures (6 families × 10) are rejected with named issue codes;
 *  - 40 of 40 valid fixtures pass — 0 false rejections (including the
 *    boundary cases: timestamp == today, delay == 0, degenerate point
 *    intervals low == estimate == high);
 *  - assertKnowledgeRecord throws the FIRST named issue as a typed
 *    boundary error.
 *
 * Honest note (mirrored from validators.ts): the frozen spec defines
 * confidence as the interval (low, high) in the quantity's unit with
 * low <= estimate <= high (KNW.SC-01: 120k with CI [90k, 160k]); the
 * interval-VALIDITY rule is what this suite locks.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng } from "@farmandeh/test-utils";
import { validateKnowledgeRecord, assertKnowledgeRecord } from "../src/knowledge/validators.ts";
import { KNOWLEDGE_SOURCE_CLASSES } from "../src/knowledge/records.ts";
import type { KnowledgeRecord } from "../src/knowledge/records.ts";

const DAY = 100;

function validRecord(): Record<string, unknown> {
  return {
    estimate: 120_000,
    confidence: [90_000, 160_000],
    timestamp: 80,
    source: { kind: "reconnaissance", ref: 42 },
    delay: 3,
  };
}

describe("TC-0062 knowledge record validators (WBS-035016)", () => {
  it("rejects 60 of 60 out-of-range fixtures with named issue codes", () => {
    const fixtures: Array<[string, unknown, RegExp]> = [
      // 10 × future / non-integer timestamps (family 3)
      ["timestamp = day+1", { ...validRecord(), timestamp: DAY + 1 }, /KNW-TIMESTAMP-FUTURE/],
      ["timestamp = day+1000", { ...validRecord(), timestamp: DAY + 1000 }, /KNW-TIMESTAMP-FUTURE/],
      ["timestamp far future", { ...validRecord(), timestamp: 2_000_000_000 }, /KNW-TIMESTAMP-FUTURE/],
      ["timestamp huge int (column range)", { ...validRecord(), timestamp: Number.MAX_SAFE_INTEGER }, /KNW-TIMESTAMP-RANGE/],
      ["timestamp negative", { ...validRecord(), timestamp: -1 }, /KNW-TIMESTAMP-NEGATIVE/],
      ["timestamp -0.5", { ...validRecord(), timestamp: -0.5 }, /KNW-TIMESTAMP-NOT-INTEGER/],
      ["timestamp float", { ...validRecord(), timestamp: 80.5 }, /KNW-TIMESTAMP-NOT-INTEGER/],
      ["timestamp string", { ...validRecord(), timestamp: "80" }, /KNW-TIMESTAMP-NOT-INTEGER/],
      ["timestamp NaN", { ...validRecord(), timestamp: Number.NaN }, /KNW-TIMESTAMP-NOT-INTEGER/],
      ["timestamp missing", (() => { const r = validRecord(); r.timestamp = undefined; return r; })(), /KNW-RECORD-MISSING-FIELD/],
      // 10 × negative / non-integer delays (family 2)
      ["delay = -1", { ...validRecord(), delay: -1 }, /KNW-DELAY-NEGATIVE/],
      ["delay = -1000", { ...validRecord(), delay: -1000 }, /KNW-DELAY-NEGATIVE/],
      ["delay = -0.5", { ...validRecord(), delay: -0.5 }, /KNW-DELAY-NOT-INTEGER/],
      ["delay float", { ...validRecord(), delay: 1.5 }, /KNW-DELAY-NOT-INTEGER/],
      ["delay NaN", { ...validRecord(), delay: Number.NaN }, /KNW-DELAY-NOT-INTEGER/],
      ["delay Infinity", { ...validRecord(), delay: Number.POSITIVE_INFINITY }, /KNW-DELAY-NOT-INTEGER/],
      ["delay string", { ...validRecord(), delay: "3" }, /KNW-DELAY-NOT-INTEGER/],
      ["delay boolean", { ...validRecord(), delay: true }, /KNW-DELAY-NOT-INTEGER/],
      ["delay null", { ...validRecord(), delay: null }, /KNW-DELAY-NOT-INTEGER/],
      ["delay missing", (() => { const r = validRecord(); r.delay = undefined; return r; })(), /KNW-RECORD-MISSING-FIELD/],
      // 10 × inverted / non-covering intervals (family 1)
      ["inverted interval", { ...validRecord(), confidence: [160_000, 90_000] }, /KNW-CONFIDENCE-INVERTED/],
      ["inverted (overlap)", { ...validRecord(), confidence: [160_000, 100_000] }, /KNW-CONFIDENCE-INVERTED/],
      ["estimate below low", { ...validRecord(), confidence: [130_000, 160_000] }, /KNW-ESTIMATE-OUTSIDE-INTERVAL/],
      ["estimate above high", { ...validRecord(), confidence: [90_000, 110_000] }, /KNW-ESTIMATE-OUTSIDE-INTERVAL/],
      ["low above estimate", { ...validRecord(), confidence: [125_000, 160_000] }, /KNW-ESTIMATE-OUTSIDE-INTERVAL/],
      ["high below estimate", { ...validRecord(), confidence: [90_000, 119_999] }, /KNW-ESTIMATE-OUTSIDE-INTERVAL/],
      ["pair of 3", { ...validRecord(), confidence: [90_000, 160_000, 1] }, /KNW-CONFIDENCE-NOT-PAIR/],
      ["pair of 1", { ...validRecord(), confidence: [90_000] }, /KNW-CONFIDENCE-NOT-PAIR/],
      ["confidence not an array", { ...validRecord(), confidence: "wide" }, /KNW-CONFIDENCE-NOT-PAIR/],
      ["low NaN", { ...validRecord(), confidence: [Number.NaN, 160_000] }, /KNW-CONFIDENCE-NOT-FINITE/],
      // 10 × non-finite numbers (failure case 8)
      ["estimate NaN", { ...validRecord(), estimate: Number.NaN }, /KNW-ESTIMATE-NOT-FINITE/],
      ["estimate Infinity", { ...validRecord(), estimate: Number.POSITIVE_INFINITY }, /KNW-ESTIMATE-NOT-FINITE/],
      ["estimate -Infinity", { ...validRecord(), estimate: Number.NEGATIVE_INFINITY }, /KNW-ESTIMATE-NOT-FINITE/],
      ["estimate string", { ...validRecord(), estimate: "120k" }, /KNW-ESTIMATE-NOT-FINITE/],
      ["estimate null", { ...validRecord(), estimate: null }, /KNW-ESTIMATE-NOT-FINITE/],
      ["estimate boolean", { ...validRecord(), estimate: true }, /KNW-ESTIMATE-NOT-FINITE/],
      ["estimate missing", (() => { const r = validRecord(); r.estimate = undefined; return r; })(), /KNW-RECORD-MISSING-FIELD/],
      ["high Infinity", { ...validRecord(), confidence: [90_000, Number.POSITIVE_INFINITY] }, /KNW-CONFIDENCE-NOT-FINITE/],
      ["high NaN", { ...validRecord(), confidence: [90_000, Number.NaN] }, /KNW-CONFIDENCE-NOT-FINITE/],
      ["low string", { ...validRecord(), confidence: ["90k", 160_000] }, /KNW-CONFIDENCE-NOT-FINITE/],
      // 10 × bad sources
      ["source not object", { ...validRecord(), source: "market" }, /KNW-SOURCE-INVALID/],
      ["source null", { ...validRecord(), source: null }, /KNW-SOURCE-INVALID/],
      ["source kind unknown", { ...validRecord(), source: { kind: "espionage", ref: 1 } }, /KNW-SOURCE-INVALID/],
      ["source kind missing", { ...validRecord(), source: { ref: 1 } }, /KNW-SOURCE-INVALID/],
      ["source kind number", { ...validRecord(), source: { kind: 3, ref: 1 } }, /KNW-SOURCE-INVALID/],
      ["source ref negative", { ...validRecord(), source: { kind: "market", ref: -2 } }, /KNW-SOURCE-INVALID/],
      ["source ref float", { ...validRecord(), source: { kind: "market", ref: 0.5 } }, /KNW-SOURCE-INVALID/],
      ["source ref string", { ...validRecord(), source: { kind: "market", ref: "9" } }, /KNW-SOURCE-INVALID/],
      ["source ref missing", { ...validRecord(), source: { kind: "market" } }, /KNW-SOURCE-INVALID/],
      ["source empty object", { ...validRecord(), source: {} }, /KNW-SOURCE-INVALID/],
      // 10 × shape / day contract
      ["extra field truth", { ...validRecord(), truth: 80_000 }, /KNW-RECORD-UNKNOWN-FIELD/],
      ["extra field groundTruth", { ...validRecord(), groundTruth: 80_000 }, /KNW-RECORD-UNKNOWN-FIELD/],
      ["extra field level", { ...validRecord(), level: 3 }, /KNW-RECORD-UNKNOWN-FIELD/],
      ["not an object", 42, /KNW-RECORD-NOT-OBJECT/],
      ["null", null, /KNW-RECORD-NOT-OBJECT/],
      ["array", [validRecord()], /KNW-RECORD-NOT-OBJECT/],
      ["bad currentDay (-5)", validRecord(), /KNW-DAY-INVALID/],
      ["missing confidence", (() => { const r = validRecord(); r.confidence = undefined; return r; })(), /KNW-RECORD-MISSING-FIELD/],
      ["missing estimate", (() => { const r = validRecord(); r.estimate = undefined; return r; })(), /KNW-RECORD-MISSING-FIELD/],
      ["missing source", (() => { const r = validRecord(); r.source = undefined; return r; })(), /KNW-RECORD-MISSING-FIELD/],
    ];
    // the one fixture that needs a bad DAY argument instead of DAY
    const dayFor = (name: string): number => (name === "bad currentDay (-5)" ? -5 : DAY);
    expect(fixtures.length).toBe(60);
    for (const [name, fixture, code] of fixtures) {
      const report = validateKnowledgeRecord(fixture, dayFor(name));
      expect(report.valid, `${name} must be rejected`).toBe(false);
      expect(
        report.issues.some((issue) => code.test(issue.code)),
        `${name} must report a matching named code (got ${report.issues.map((i) => i.code).join(",")})`,
      ).toBe(true);
      // the assert form throws the first named issue as a typed error
      if (typeof fixture === "object" && fixture !== null) {
        expect(() => assertKnowledgeRecord(fixture, dayFor(name)), `${name} asserts`).toThrowError(code);
      }
    }
  });

  it("accepts 40 of 40 valid fixtures — 0 false rejections", () => {
    const rng = createSeededPrng(20261228);
    const fixtures: KnowledgeRecord[] = [];
    // 30 × seeded diverse valid records across all 6 source classes
    for (let i = 0; i < 30; i++) {
      const kind = KNOWLEDGE_SOURCE_CLASSES[rng.int(KNOWLEDGE_SOURCE_CLASSES.length)] as never;
      const estimate = Math.round(rng.next() * 1_000_000);
      const half = Math.round(rng.next() * estimate) + 1;
      const timestamp = rng.int(DAY + 1); // 0..DAY inclusive — the boundary is valid
      fixtures.push({
        estimate,
        confidence: [estimate - half, estimate + half],
        timestamp,
        source: { kind, ref: rng.int(1000) },
        delay: rng.int(365),
      } as KnowledgeRecord);
    }
    // 10 × boundary cases that MUST pass
    fixtures.push(
      { estimate: 5, confidence: [5, 5], timestamp: DAY, source: { kind: "derived", ref: 0 }, delay: 0 },
      { estimate: 0, confidence: [0, 0], timestamp: 0, source: { kind: "market", ref: 0 }, delay: 0 },
      { estimate: 0.5, confidence: [0, 1], timestamp: DAY, source: { kind: "official-statistics", ref: 1 }, delay: 365 },
      { estimate: -12.5, confidence: [-20, -5], timestamp: DAY - 1, source: { kind: "economic-analysis", ref: 2 }, delay: 7 },
      { estimate: 1e-9, confidence: [0, 2e-9], timestamp: 1, source: { kind: "diplomatic", ref: 3 }, delay: 1 },
      { estimate: 120_000, confidence: [90_000, 160_000], timestamp: 80, source: { kind: "reconnaissance", ref: 42 }, delay: 3 },
      { estimate: 1e12, confidence: [9e11, 1.1e12], timestamp: DAY, source: { kind: "market", ref: 9 }, delay: 0 },
      { estimate: 42, confidence: [42, 43], timestamp: DAY, source: { kind: "official-statistics", ref: 99 }, delay: 30 },
      { estimate: 7, confidence: [7, 8], timestamp: 0, source: { kind: "derived", ref: 5 }, delay: 0 },
      { estimate: 3.25, confidence: [3, 4], timestamp: 50, source: { kind: "diplomatic", ref: 6 }, delay: 90 },
    );
    expect(fixtures.length).toBe(40);
    for (const fixture of fixtures) {
      const report = validateKnowledgeRecord(fixture, DAY);
      expect(report.valid, `valid fixture rejected (issues: ${JSON.stringify(report.issues)})`).toBe(true);
      expect(report.issues).toEqual([]);
      expect(assertKnowledgeRecord(fixture, DAY)).toBe(fixture);
    }
  });

  it("reports the FULL issue list, not just the first problem", () => {
    const broken = { ...validRecord(), delay: -1, timestamp: DAY + 5 } as never;
    const report = validateKnowledgeRecord(broken, DAY);
    expect(report.valid).toBe(false);
    expect(report.issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(["KNW-TIMESTAMP-FUTURE", "KNW-DELAY-NEGATIVE"]),
    );
  });

  it("regression (P04-RV-9 defect 2): int32 column ceilings reject instead of silently truncating", () => {
    // a delay beyond 2^31-1 passes the >= 0 check but would WRAP in the
    // Int32Array storage column — the validator must reject it by name
    expect(validateKnowledgeRecord({ ...validRecord(), delay: 2 ** 31 }, DAY).valid).toBe(false);
    expect(validateKnowledgeRecord({ ...validRecord(), delay: 2 ** 40 }, DAY).issues[0]!.code).toBe(
      "KNW-DELAY-RANGE",
    );
    expect(validateKnowledgeRecord({ ...validRecord(), delay: Number.MAX_SAFE_INTEGER }, DAY).issues[0]!.code).toBe(
      "KNW-DELAY-RANGE",
    );
    // the timestamp family carries the same column-safety ceiling
    expect(validateKnowledgeRecord({ ...validRecord(), timestamp: 2 ** 31 }, DAY).issues[0]!.code).toBe(
      "KNW-TIMESTAMP-RANGE",
    );
    // the int32 ceiling itself is a VALID delay/timestamp (boundary)
    const atCeiling = validateKnowledgeRecord(
      { ...validRecord(), timestamp: 2 ** 31 - 1, delay: 2 ** 31 - 1 },
      2 ** 31 - 1,
    );
    expect(atCeiling.valid).toBe(true);
  });
});
