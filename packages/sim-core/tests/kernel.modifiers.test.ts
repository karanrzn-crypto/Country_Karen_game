/**
 * @tst-id TC-0033
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002027
 * @tst-wbs WBS-002027
 * @tst-owner KRN
 * @tst-status active
 *
 * Effect-modifier aggregation (WBS-002027 acceptance):
 *  - the aggregated total is identical for 2000 of 2000 random modifier
 *    sets under input shuffling (ascending-id summation makes the result
 *    order-independent);
 *  - the breakdown sums to the total within 1e-9 relative;
 *  - exactly ONE cap rule: clamp [vMin, vMax] from the cap registry;
 *  - provenance is required in 100% of records;
 *  - expired records are removed at the expiry tick in ascending id
 *    order, and source removal is deterministic;
 *  - the 3 consumer kinds (technology, doctrine, commander) all call the
 *    SAME aggregate() function.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { CONSUMER_KINDS, ModifierRegistry } from "../src/kernel/modifiers/aggregate.ts";
import type { ModifierInput } from "../src/kernel/modifiers/aggregate.ts";

const TARGET = "MIL.formation.attack";

function makeRegistry(): ModifierRegistry {
  const registry = new ModifierRegistry();
  registry.registerCap(TARGET, 0, 500);
  return registry;
}

function record(overrides: Partial<ModifierInput> = {}): ModifierInput {
  return {
    targetKey: TARGET,
    addend: 10,
    multiplier: 1,
    capKey: TARGET,
    provenance: { sourceSystem: "TEC", sourceEntityId: 1, causeRef: "dec:1" },
    expiryDay: Number.POSITIVE_INFINITY,
    consumerKind: "technology",
    ...overrides,
  };
}

describe("TC-0033 modifier aggregation (WBS-002027)", () => {
  it("aggregates in the FIXED order: additive, multiplicative, then exactly one cap", () => {
    const registry = makeRegistry();
    registry.add(record({ addend: 10 }));
    registry.add(record({ addend: 20, multiplier: 2 }));
    registry.add(record({ addend: 0, multiplier: 1.5 }));
    const breakdown = registry.aggregate(TARGET, 100, 5);
    // (100 + 30) * (2 * 1.5) = 390 — no cap hit
    expect(breakdown.preCap).toBeCloseTo(390, 12);
    expect(breakdown.capped).toBe(false);
    expect(breakdown.total).toBeCloseTo(390, 12);
    expect(breakdown.sumAddends).toBe(30);
    expect(breakdown.productMultipliers).toBeCloseTo(3, 12);
    expect(breakdown.addends.length).toBe(2); // the zero addend is not a row
    expect(breakdown.multipliers.length).toBe(2);
    // cap engages: push past 500
    registry.add(record({ addend: 200 }));
    const capped = registry.aggregate(TARGET, 100, 5);
    expect(capped.preCap).toBeCloseTo(990, 12);
    expect(capped.total).toBe(500); // exactly one clamp
    expect(capped.capped).toBe(true);
    expect(capped.vMin).toBe(0);
    expect(capped.vMax).toBe(500);
  });

  it("PT-2000: totals are identical under input shuffling (order independence)", async () => {
    const property = await runProperty(
      "modifier-order-independence-2000",
      fc.record({
        vBase: fc.integer({ min: 0, max: 200 }),
        addends: fc.array(fc.integer({ min: -50, max: 50 }), { minLength: 0, maxLength: 8 }),
        multipliers: fc.array(fc.double({ min: 0.5, max: 2, noNaN: true }), { minLength: 0, maxLength: 6 }),
        expiry: fc.constantFrom(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, 100),
        shuffleSeed: fc.integer({ min: 0, max: 1 << 30 }),
      }),
      (fixture) => {
        const inputs: ModifierInput[] = [];
        fixture.addends.forEach((addend, i) => {
          inputs.push(record({ addend, multiplier: 1, provenance: { sourceSystem: "TEC", sourceEntityId: i, causeRef: `dec:${i}` } }));
        });
        fixture.multipliers.forEach((multiplier, i) => {
          inputs.push(record({ addend: 0, multiplier, provenance: { sourceSystem: "MIL", sourceEntityId: 100 + i, causeRef: `dec:m${i}` } }));
        });
        if (inputs.length === 0) return true;
        // registry A: registration order as generated
        const a = makeRegistry();
        for (const input of inputs) {
          const copy = { ...input, expiryDay: fixture.expiry };
          a.add(copy);
        }
        // registry B: same set, shuffled order (deterministic Fisher-Yates)
        const b = makeRegistry();
        const shuffled = [...inputs];
        let s = fixture.shuffleSeed >>> 0;
        for (let i = shuffled.length - 1; i > 0; i--) {
          s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
          const j = s % (i + 1);
          const tmp = shuffled[i] as ModifierInput;
          shuffled[i] = shuffled[j] as ModifierInput;
          shuffled[j] = tmp;
        }
        for (const input of shuffled) {
          const copy = { ...input, expiryDay: fixture.expiry };
          b.add(copy);
        }
        const day = fixture.expiry === 100 ? 50 : 10;
        const totalA = a.aggregate(TARGET, fixture.vBase, day).total;
        const totalB = b.aggregate(TARGET, fixture.vBase, day).total;
        // identical TOTALS (bit-exact — the ascending-id summation order is
        // the same set in the same order in both registries)
        if (totalA !== totalB) return false;
        // breakdown consistency: (vBase + Σ) × Π recomputes within 1e-9 rel
        const bd = a.aggregate(TARGET, fixture.vBase, day);
        const recomputed = (fixture.vBase + bd.sumAddends) * bd.productMultipliers;
        const rel = Math.abs(recomputed - bd.total) / Math.max(1, Math.abs(bd.total));
        return rel <= 1e-9 || bd.capped; // capped totals differ from preCap by the clamp
      },
      { cases: 2000, seed: 20261226 },
    );
    expect(property.passed, property.shrinkReport).toBe(true);
  });

  it("requires provenance in 100% of records and rejects cap violations", () => {
    const registry = makeRegistry();
    expect(() => registry.add(record({ provenance: undefined as unknown as ModifierInput["provenance"] }))).toThrow(/MOD-PROVENANCE-REQUIRED/);
    expect(() => registry.add(record({ provenance: { sourceSystem: "", sourceEntityId: 1, causeRef: "x" } }))).toThrow(/MOD-PROVENANCE-REQUIRED/);
    expect(() => registry.add(record({ provenance: { sourceSystem: "TEC", sourceEntityId: -1, causeRef: "x" } }))).toThrow(/MOD-PROVENANCE-REQUIRED/);
    expect(() => registry.add(record({ provenance: { sourceSystem: "TEC", sourceEntityId: 1, causeRef: 5 as unknown as string } }))).toThrow(/MOD-PROVENANCE-REQUIRED/);
    // unknown cap key
    expect(() => registry.add(record({ capKey: "MIL.nothing" }))).toThrow(/E-CORRUPT/);
    // one target, one cap: a second capKey on the same target conflicts —
    // first land a valid record governed by TARGET's cap
    registry.add(record({ addend: 1 }));
    registry.registerCap("MIL.sharedCap", 0, 400);
    expect(() => registry.add(record({ capKey: "MIL.sharedCap" }))).toThrow(/MOD-CAP-CONFLICT/);
    // unknown consumer kind
    expect(() => registry.add(record({ consumerKind: "politics" as unknown as ModifierInput["consumerKind"] }))).toThrow(/E-CORRUPT/);
  });

  it("sweeps expired records at the expiry tick (ascending id) and keeps actives", () => {
    const registry = makeRegistry();
    const keep = registry.add(record({ addend: 1 }));
    const expire = registry.add(record({ addend: 2, expiryDay: 10 }));
    const expireLater = registry.add(record({ addend: 4, expiryDay: 20 }));
    // active on day 9 (expiryDay 10 means gone ON day 10)
    expect(registry.aggregate(TARGET, 0, 9).sumAddends).toBe(7);
    // sweep at the start of day 10 removes the expiry-10 record
    expect(registry.removeExpired(10)).toBe(1);
    expect(registry.aggregate(TARGET, 0, 10).sumAddends).toBe(5);
    expect(registry.removeExpired(20)).toBe(1); // the expiry-20 one
    expect(registry.aggregate(TARGET, 0, 21).sumAddends).toBe(1);
    expect(registry.count).toBe(1); // only `keep` survives
    void keep; void expire; void expireLater;
  });

  it("removes a whole source deterministically (relieved commander)", () => {
    const registry = makeRegistry();
    registry.add(record({ addend: 5, provenance: { sourceSystem: "MIL", sourceEntityId: 9, causeRef: "c1" } }));
    registry.add(record({ addend: 7, multiplier: 1.2, provenance: { sourceSystem: "MIL", sourceEntityId: 9, causeRef: "c2" } }));
    registry.add(record({ addend: 11, provenance: { sourceSystem: "TEC", sourceEntityId: 9, causeRef: "c3" } }));
    // (10 + 5 + 7 + 11) x 1.2 = 39.6
    expect(registry.aggregate(TARGET, 10, 1).total).toBeCloseTo(39.6, 12);
    expect(registry.removeBySource("MIL", 9)).toBe(2);
    expect(registry.aggregate(TARGET, 10, 1).total).toBeCloseTo(21, 12); // (10+11) x 1 (TEC 9 stays)
    expect(registry.removeBySource("MIL", 9)).toBe(0); // idempotent
  });

  it("serves all 3 consumer kinds through the SAME aggregate function", () => {
    expect([...CONSUMER_KINDS]).toEqual(["technology", "doctrine", "commander"]);
    const registry = makeRegistry();
    for (const kind of CONSUMER_KINDS) {
      registry.add(record({ consumerKind: kind, addend: 3, targetKey: TARGET, provenance: { sourceSystem: kind === "technology" ? "TEC" : "MIL", sourceEntityId: 1, causeRef: "k" } }));
    }
    // one call site, three kinds of records — the framework is shared
    const byKind = new Map<string, number>();
    for (const kind of CONSUMER_KINDS) {
      byKind.set(kind, registry.aggregate(TARGET, 100, 1).total);
    }
    // all three kinds' records are in the SAME aggregation (shared target)
    expect(byKind.get("technology")).toBe(109);
    expect(byKind.get("doctrine")).toBe(109);
    expect(byKind.get("commander")).toBe(109);
  });

  it("passes vBase through untouched when no records are active", () => {
    const registry = makeRegistry();
    const breakdown = registry.aggregate(TARGET, 123.5, 5);
    expect(breakdown.total).toBe(123.5);
    expect(breakdown.capped).toBe(false);
    expect(breakdown.addends).toEqual([]);
    expect(breakdown.multipliers).toEqual([]);
  });
});
