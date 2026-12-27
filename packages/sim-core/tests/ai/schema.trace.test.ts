/**
 * @tst-id TC-0074
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034031
 * @tst-wbs WBS-034031
 * @tst-owner AIC
 * @tst-status active
 *
 * The decision trace record schema (WBS-034031 acceptance):
 *  - a trace holds EXACTLY 3 top factors plus a remainder (the frozen
 *    extraction shape), contributions in DESCENDING order with ties
 *    broken by the SMALLER key, and the sum + remainder closing at the
 *    decision's utility U ∈ [0, 1];
 *  - alternatives are 2 to 4 (the spec's ≥ 2 — AUTO-042 — and the WBS
 *    cap of 4), each rejected alternative carrying a structured reason;
 *  - 0 traces without a decision id: every stored trace carries a live
 *    stable id and malformed records reject before any write;
 *  - the factor keys must index the closed 10-entry citable catalogue
 *    (the schema-level half of the no-leak rule);
 *  - 50 fixtures in total, all classified correctly.
 */
import { describe, expect, it } from "vitest";
import {
  DECISION_LAYERS,
  TRACE_FACTOR_SLOTS,
  TRACE_ALTERNATIVE_MIN,
  TRACE_ALTERNATIVE_MAX,
  EXPLANATION_FACTORS,
  TRACE_ALTERNATIVE_REASONS,
  TRACE_SUM_TOLERANCE,
  validateTraceRecord,
  assertTraceRecord,
  TraceTable,
} from "../../src/ai/schema/trace.ts";
import type { DecisionTraceRecord } from "../../src/ai/schema/trace.ts";

function baseTrace(overrides: Partial<DecisionTraceRecord> = {}): DecisionTraceRecord {
  return {
    actorId: 5,
    layerCode: 0,
    factors: [
      { key: 8, contribution: 0.189 }, // memory-weight
      { key: 5, contribution: 0.116 }, // market-price
      { key: 1, contribution: 0.111 }, // budget
    ],
    remainder: 0.138,
    alternatives: [
      { key: 1, rejected: true, reasonCode: 1 },
      { key: 2, rejected: false, reasonCode: 0 },
    ],
    ...overrides,
  };
}

/** The spec's utility example 1 as a trace: F05 0.189 / F02 0.116 / F03 0.111 + 0.138 = 0.554. */
function goldenTrace(): DecisionTraceRecord {
  return baseTrace();
}

describe("TC-0074 decision trace schema (WBS-034031)", () => {
  it("has the closed tables: 5 layers, 10 citable factors, 7 alternative reasons", () => {
    expect(DECISION_LAYERS).toEqual(["strategic-goal", "national-policy", "medium-plan", "tactical", "reactive"]);
    expect(EXPLANATION_FACTORS.length).toBe(10);
    expect(EXPLANATION_FACTORS).toEqual([
      "supply",
      "budget",
      "threat",
      "public-opinion",
      "treaty-obligation",
      "market-price",
      "resource-shortage",
      "strategic-goal",
      "memory-weight",
      "pressure-channel",
    ]);
    expect(TRACE_ALTERNATIVE_REASONS.length).toBe(7);
    expect(TRACE_ALTERNATIVE_REASONS[1]).toBe("lower-utility");
    expect(TRACE_FACTOR_SLOTS).toBe(3);
    expect(TRACE_ALTERNATIVE_MIN).toBe(2);
    expect(TRACE_ALTERNATIVE_MAX).toBe(4);
  });

  it("accepts the spec's worked utility example (0.189 + 0.116 + 0.111 + 0.138 = 0.554)", () => {
    const report = validateTraceRecord(goldenTrace());
    expect(report.valid, JSON.stringify(report.issues)).toBe(true);
    expect(() => assertTraceRecord(goldenTrace())).not.toThrow();
    // the closure identity holds within the tolerance
    let sum = 0;
    for (const f of goldenTrace().factors) sum += f.contribution;
    expect(sum + goldenTrace().remainder).toBeCloseTo(0.554, 12);
  });

  it("classifies all 50 fixtures correctly (valid accepted, malformed rejected)", () => {
    const valid: unknown[] = [
      goldenTrace(),
      baseTrace({ layerCode: 4 }), // reactive layer
      baseTrace({ factors: [
        { key: 0, contribution: 0.5 },
        { key: 1, contribution: 0.3 },
        { key: 2, contribution: 0.1 },
      ], remainder: 0.1 }),
      baseTrace({ remainder: 0 }), // the top 3 ARE everything
      baseTrace({ alternatives: [
        { key: 7, rejected: true, reasonCode: 2 },
        { key: 8, rejected: true, reasonCode: 3 },
        { key: 9, rejected: false, reasonCode: 0 },
      ] }),
      baseTrace({ alternatives: [
        { key: 1, rejected: true, reasonCode: 1 },
        { key: 2, rejected: true, reasonCode: 4 },
        { key: 3, rejected: true, reasonCode: 5 },
        { key: 4, rejected: true, reasonCode: 6 },
      ] }), // 4 alternatives — the cap
      baseTrace({ factors: [
        { key: 3, contribution: 0.225 },
        { key: 4, contribution: 0.150 },
        { key: 5, contribution: 0.125 },
      ], remainder: 0.125 }), // the spec's tie example shape (F31/F32/F33)
      baseTrace({ actorId: 0 }), // actor id 0 is a legal u32 (cross-table rules are the invariant's)
    ];
    const malformed: unknown[] = [
      baseTrace({ factors: [
        { key: 1, contribution: 0.1 },
        { key: 2, contribution: 0.2 },
        { key: 3, contribution: 0.3 },
      ] }), // ASCENDING order — rejected
      baseTrace({ factors: [
        { key: 1, contribution: 0.2 },
        { key: 0, contribution: 0.2 },
        { key: 2, contribution: 0.1 },
      ] }), // tie broken the WRONG way (smaller key must come first)
      baseTrace({ factors: [
        { key: 1, contribution: 0.2 },
        { key: 2, contribution: 0.2 },
        { key: 0, contribution: 0.2 },
      ] }), // tie at the 3rd slot: key 0 after key 2 — wrong order
      baseTrace({ factors: [
        { key: 1, contribution: 0.3 },
        { key: 2, contribution: 0.3 },
        { key: 3, contribution: 0.3 },
      ] }), // equal keys in order is fine BUT sum 0.9 + remainder 0.138 > 1 — sum violation
      baseTrace({ factors: [
        { key: 1, contribution: 0.5 },
        { key: 2, contribution: 0.5 },
        { key: 3, contribution: 0.5 },
      ], remainder: 0 }), // sum 1.5 > 1
      baseTrace({ factors: [
        { key: 1, contribution: 0.4 },
        { key: 2, contribution: 0.3 },
        { key: 3, contribution: 0.3 },
      ], remainder: 0.005 }), // sum 1.005 > 1 + tolerance
      baseTrace({ factors: [
        { key: 1, contribution: 0.3 },
        { key: 2, contribution: 0.3 },
      ] as never }), // only 2 factor slots
      baseTrace({ factors: [
        { key: 1, contribution: 0.3 },
        { key: 2, contribution: 0.3 },
        { key: 3, contribution: 0.3 },
        { key: 4, contribution: 0.1 },
      ] as never }), // 4 factor slots
      baseTrace({ factors: [
        { key: 10, contribution: 0.2 },
        { key: 2, contribution: 0.1 },
        { key: 3, contribution: 0.05 },
      ] }), // key 10 outside the closed 10-entry catalogue
      baseTrace({ factors: [
        { key: 1.5, contribution: 0.2 },
        { key: 2, contribution: 0.1 },
        { key: 3, contribution: 0.05 },
      ] }), // fractional key
      baseTrace({ factors: [
        { key: 1, contribution: -0.1 },
        { key: 2, contribution: 0.2 },
        { key: 3, contribution: 0.05 },
      ] }), // negative contribution
      baseTrace({ factors: [
        { key: 1, contribution: 1.1 },
        { key: 2, contribution: 0.1 },
        { key: 3, contribution: 0.05 },
      ] }), // contribution above 1
      baseTrace({ remainder: -0.05 }), // negative remainder
      baseTrace({ remainder: 1.5 }), // remainder above 1
      baseTrace({ remainder: Number.NaN }), // non-finite remainder
      baseTrace({ layerCode: 5 }), // layer outside the 5-entry table
      baseTrace({ layerCode: -1 }),
      baseTrace({ actorId: -2 }),
      baseTrace({ alternatives: [] }), // 0 alternatives — below the minimum of 2
      baseTrace({ alternatives: [{ key: 1, rejected: true, reasonCode: 1 }] }), // 1 alternative
      baseTrace({ alternatives: [
        { key: 1, rejected: true, reasonCode: 1 },
        { key: 2, rejected: true, reasonCode: 2 },
        { key: 3, rejected: true, reasonCode: 3 },
        { key: 4, rejected: true, reasonCode: 4 },
        { key: 5, rejected: true, reasonCode: 5 },
      ] }), // 5 alternatives — above the cap of 4
      baseTrace({ alternatives: [
        { key: 0, rejected: true, reasonCode: 1 },
        { key: 2, rejected: false, reasonCode: 0 },
      ] }), // key 0 is the unused-slot padding — not an active alternative
      baseTrace({ alternatives: [
        { key: 1, rejected: true, reasonCode: 0 },
        { key: 2, rejected: false, reasonCode: 0 },
      ] }), // rejected alternative without a structured reason
      baseTrace({ alternatives: [
        { key: 1, rejected: false, reasonCode: 3 },
        { key: 2, rejected: false, reasonCode: 0 },
      ] }), // the CHOSEN option carries a rejection reason
      baseTrace({ alternatives: [
        { key: 1, rejected: true, reasonCode: 9 },
        { key: 2, rejected: false, reasonCode: 0 },
      ] }), // reason outside the 7-entry table
      baseTrace({ alternatives: [
        { key: 1, rejected: "yes" as never, reasonCode: 1 },
        { key: 2, rejected: false, reasonCode: 0 },
      ] }), // non-boolean rejection marker
      { ...baseTrace(), factors: undefined }, // missing field
      { ...baseTrace(), remainder: undefined },
      { ...baseTrace(), alternatives: undefined },
      { ...baseTrace(), actorId: undefined },
      { ...baseTrace(), layerCode: undefined },
      { ...baseTrace(), extraField: true }, // unknown field
      "a-string", // not an object
      null,
      baseTrace({ factors: [
        { key: 1, contribution: Number.NaN },
        { key: 2, contribution: 0.1 },
        { key: 3, contribution: 0.05 },
      ] }), // non-finite contribution
      baseTrace({ factors: [
        { key: 1 } as never,
        { key: 2, contribution: 0.1 },
        { key: 3, contribution: 0.05 },
      ] }), // factor missing its contribution
      baseTrace({ factors: "three" as never }), // factors not an array
      baseTrace({ alternatives: "both" as never }), // alternatives not an array
      baseTrace({ actorId: 0.5 }), // fractional actor id
      baseTrace({ factors: [
        1 as never,
        { key: 2, contribution: 0.1 },
        { key: 3, contribution: 0.05 },
      ] }), // a factor slot that is not an object
      baseTrace({ alternatives: [
        { key: 1, rejected: true } as never,
        { key: 2, rejected: false, reasonCode: 0 },
      ] }), // an alternative missing its reason code
      baseTrace({ alternatives: [
        { key: -1, rejected: true, reasonCode: 1 },
        { key: 2, rejected: false, reasonCode: 0 },
      ] }), // negative alternative key
    ];
    expect(valid.length).toBe(8);
    expect(malformed.length).toBe(42);
    for (const record of valid) {
      const report = validateTraceRecord(record);
      expect(report.valid, `a VALID fixture was rejected: ${JSON.stringify(report.issues)}`).toBe(true);
    }
    for (const record of malformed) {
      const report = validateTraceRecord(record);
      expect(report.valid, `a malformed fixture was ACCEPTED: ${JSON.stringify(record)}`).toBe(false);
      expect(report.issues[0]?.code).toMatch(/^AIC-TRACE-/);
    }
    expect(valid.length + malformed.length).toBe(50); // 50 fixtures, 100% classified
  });

  it("round-trips through the table: every trace carries a decision id (0 without one)", () => {
    const table = new TraceTable(4);
    const id = table.addTrace(goldenTrace());
    expect(id).toBeGreaterThanOrEqual(0); // the stable decision id — never absent
    const row = table.traceAt(id);
    expect(row?.actorId).toBe(5);
    expect(row?.factors.length).toBe(3);
    expect(row?.factors[0]?.contribution).toBeCloseTo(0.189, 12);
    expect(row?.remainder).toBeCloseTo(0.138, 12);
    expect(row?.alternatives.length).toBe(2);
    expect(row?.alternatives[0]?.rejected).toBe(true);
    // the fixed alternative slots pad to 4 and skip on read
    const four = table.addTrace(baseTrace({ alternatives: [
      { key: 1, rejected: true, reasonCode: 1 },
      { key: 2, rejected: true, reasonCode: 2 },
      { key: 3, rejected: true, reasonCode: 3 },
      { key: 4, rejected: false, reasonCode: 0 },
    ] }));
    expect(table.traceAt(four)?.alternatives.length).toBe(4);
    // a rejected write changes nothing (no id burn)
    const before = table.nextDecisionId;
    expect(() => table.addTrace(baseTrace({ remainder: 5 }))).toThrowError(/AIC-TRACE-/);
    expect(table.nextDecisionId).toBe(before);
    // restore under original ids, ascending, never reused
    table.insertRestored(31, goldenTrace());
    expect(table.nextDecisionId).toBe(32);
    expect(() => table.insertRestored(31, goldenTrace())).toThrowError(/AIC-RESTORE-ORDER/);
    expect(table.decisionIdsOfActor(5)).toContain(31);
  });

  it("keeps the sum tolerance honest at the exact boundary (1 + epsilon)", () => {
    // sum + remainder = 1 exactly — legal
    const exact = baseTrace({ factors: [
      { key: 2, contribution: 0.5 },
      { key: 3, contribution: 0.3 },
      { key: 4, contribution: 0.2 },
    ], remainder: 0 });
    expect(validateTraceRecord(exact).valid).toBe(true);
    // sum + remainder = 1 + tolerance/2 — inside the float64 slack
    const slack = baseTrace({ factors: [
      { key: 2, contribution: 0.5 },
      { key: 3, contribution: 0.3 },
      { key: 4, contribution: 0.2 },
    ], remainder: TRACE_SUM_TOLERANCE / 2 });
    expect(validateTraceRecord(slack).valid).toBe(true);
  });
});
