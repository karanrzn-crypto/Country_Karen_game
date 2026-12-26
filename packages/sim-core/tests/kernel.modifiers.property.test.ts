/**
 * @tst-id TC-0042
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002042
 * @tst-wbs WBS-002042
 * @tst-owner KRN
 * @tst-status active
 *
 * Effect-modifier order independence and cap behaviour with properties
 * (WBS-002042 acceptance):
 *  - 2000 of 2000 generated modifier sets pass;
 *  - 0 order-dependent totals (input shuffling never moves a bit — the
 *    canonical (value, id) summation order);
 *  - cap enforcement: the total always lands inside [vMin, vMax] and the
 *    clamp engages exactly when preCap leaves the band;
 *  - breakdown sum equality within 1e-9 (addends and multipliers rows
 *    reconstruct the pre-cap total);
 *  - expiry removes 100% of expired modifiers at the expiry tick (and
 *    only at it — a record stays active through its last valid day).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { CONSUMER_KINDS, ModifierRegistry } from "../src/kernel/modifiers/aggregate.ts";
import type { ModifierInput } from "../src/kernel/modifiers/aggregate.ts";

const TARGET = "MIL.formation.attack";

function makeRegistry(vMin: number, vMax: number): ModifierRegistry {
  const registry = new ModifierRegistry();
  registry.registerCap(TARGET, vMin, vMax);
  return registry;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

const modifierSetArbitrary = fc.record({
  vBase: fc.integer({ min: 0, max: 300 }),
  vMin: fc.integer({ min: -50, max: 100 }),
  vMax: fc.integer({ min: 150, max: 800 }),
  addends: fc.array(fc.integer({ min: -60, max: 60 }), { minLength: 0, maxLength: 10 }),
  multipliers: fc.array(fc.double({ min: 0.5, max: 1.8, noNaN: true }), { minLength: 0, maxLength: 6 }),
  expiryDay: fc.option(fc.integer({ min: 1, max: 60 }), { nil: undefined }),
  day: fc.integer({ min: 0, max: 60 }),
  shuffleSeed: fc.integer({ min: 1, max: 1_000_000 }),
});

function buildRegistry(vMin: number, vMax: number, addends: number[], multipliers: number[], expiryDay: number | undefined): ModifierRegistry {
  const registry = makeRegistry(vMin, vMax);
  let id = 0;
  for (const addend of addends) {
    registry.add({
      targetKey: TARGET,
      addend,
      multiplier: 1,
      capKey: TARGET,
      provenance: { sourceSystem: "TEC", sourceEntityId: id++, causeRef: `dec:${id}` },
      expiryDay: expiryDay ?? Number.POSITIVE_INFINITY,
      consumerKind: CONSUMER_KINDS[id % CONSUMER_KINDS.length] as ModifierInput["consumerKind"],
    });
  }
  for (const multiplier of multipliers) {
    registry.add({
      targetKey: TARGET,
      addend: 0,
      multiplier,
      capKey: TARGET,
      provenance: { sourceSystem: "MIL", sourceEntityId: id++, causeRef: `dec:${id}` },
      expiryDay: expiryDay ?? Number.POSITIVE_INFINITY,
      consumerKind: CONSUMER_KINDS[id % CONSUMER_KINDS.length] as ModifierInput["consumerKind"],
    });
  }
  return registry;
}

describe("TC-0042 modifier property suite (WBS-002042)", () => {
  it("PT: 2000 of 2000 modifier sets — order independence, cap enforcement, breakdown equality", async () => {
    const property = await runProperty(
      "modifier-property-suite-2000",
      modifierSetArbitrary,
      ({ vBase, vMin, vMax, addends, multipliers, expiryDay, day, shuffleSeed }) => {
        if (vMin >= vMax) return true; // generator produced an inverted band — not a valid cap entry
        // registry A: declaration order; registry B: shuffled order — the
        // SET is identical, only the arrival order differs
        const registryA = buildRegistry(vMin, vMax, addends, multipliers, expiryDay);
        const rand = mulberry32(shuffleSeed);
        const shuffledAddends = shuffle(addends, rand);
        const shuffledMultipliers = shuffle(multipliers, rand);
        const registryB = buildRegistry(vMin, vMax, shuffledAddends, shuffledMultipliers, expiryDay);
        const a = registryA.aggregate(TARGET, vBase, day);
        const b = registryB.aggregate(TARGET, vBase, day);
        // 0 order-dependent totals — bit-identical under shuffling
        if (a.total !== b.total || a.preCap !== b.preCap) return false;
        // cap enforcement: the total is inside [vMin, vMax] whenever any
        // record is active, and the clamp engages exactly at the band edge
        const hasActive = a.addends.length + a.multipliers.length > 0;
        if (hasActive) {
          if (a.total < a.vMin || a.total > a.vMax) return false;
          const inside = a.preCap >= a.vMin && a.preCap <= a.vMax;
          if (inside && a.capped) return false;
          if (!inside && !a.capped) return false;
          if (!inside && a.total !== Math.min(Math.max(a.preCap, a.vMin), a.vMax)) return false;
        }
        // breakdown sum equality within 1e-9: the rows reconstruct the
        // pre-cap total ((vBase + Σ addends) × Π multipliers) — explicit
        // ordered loops, not .reduce (LINT-DET-ORDER, WBS-002034)
        const scale = Math.max(1, Math.abs(a.preCap));
        let addendSum = 0;
        for (let i = 0; i < a.addends.length; i++) {
          addendSum += (a.addends[i] as { value: number }).value;
        }
        let multiplierProduct = 1;
        for (let i = 0; i < a.multipliers.length; i++) {
          multiplierProduct *= (a.multipliers[i] as { value: number }).value;
        }
        if (Math.abs((vBase + addendSum) * multiplierProduct - a.preCap) > 1e-9 * scale) return false;
        if (Math.abs(a.sumAddends - addendSum) > 1e-9 * Math.max(1, Math.abs(a.sumAddends))) return false;
        if (Math.abs(a.productMultipliers - multiplierProduct) > 1e-9 * Math.max(1, Math.abs(a.productMultipliers))) return false;
        return true;
      },
      { cases: 2000, seed: 20260334 },
    );
    expect(property.passed).toBe(true);
  });

  it("expiry removes 100% of expired modifiers at the expiry tick — and only at it", async () => {
    const property = await runProperty(
      "modifier-expiry-at-tick-1000",
      fc.record({
        seed: fc.integer({ min: 1, max: 1_000_000 }),
        recordCount: fc.integer({ min: 1, max: 12 }),
        expiryDay: fc.integer({ min: 5, max: 40 }),
      }),
      ({ seed, recordCount, expiryDay }) => {
        const rand = mulberry32(seed);
        const registry = makeRegistry(0, 10_000);
        for (let i = 0; i < recordCount; i++) {
          registry.add({
            targetKey: TARGET,
            addend: 1 + Math.floor(rand() * 50), // non-zero — zero addends are not breakdown rows
            multiplier: 1,
            capKey: TARGET,
            provenance: { sourceSystem: "TEC", sourceEntityId: i, causeRef: `dec:${i}` },
            expiryDay,
            consumerKind: "technology",
          });
        }
        // the day BEFORE the tick: every record is still active
        const before = registry.aggregate(TARGET, 100, expiryDay - 1);
        if (before.addends.length !== recordCount) return false;
        if (registry.count !== recordCount) return false;
        // AT the expiry tick: the sweep removes 100% of them
        const removed = registry.removeExpired(expiryDay);
        if (removed !== recordCount) return false;
        if (registry.count !== 0) return false;
        const after = registry.aggregate(TARGET, 100, expiryDay);
        if (after.addends.length !== 0 || after.total !== 100) return false; // vBase passes through
        return true;
      },
      { cases: 1000, seed: 20260335 },
    );
    expect(property.passed).toBe(true);
  });

  it("mixed-expiry sets: only the due records drop at each tick (deterministic ascending-id sweep)", () => {
    const registry = makeRegistry(0, 100_000);
    // 6 records: expiries at days 10, 10, 20, 20, 30, Infinity
    const expiries = [10, 10, 20, 20, 30, Number.POSITIVE_INFINITY];
    for (let i = 0; i < expiries.length; i++) {
      registry.add({
        targetKey: TARGET,
        addend: 10,
        multiplier: 1,
        capKey: TARGET,
        provenance: { sourceSystem: "TEC", sourceEntityId: i, causeRef: `dec:${i}` },
        expiryDay: expiries[i] as number,
        consumerKind: "doctrine",
      });
    }
    expect(registry.removeExpired(10)).toBe(2);
    expect(registry.count).toBe(4);
    expect(registry.aggregate(TARGET, 0, 10).sumAddends).toBe(40);
    expect(registry.removeExpired(15)).toBe(0); // between ticks nothing new expires
    expect(registry.removeExpired(20)).toBe(2);
    expect(registry.removeExpired(29)).toBe(0);
    expect(registry.removeExpired(30)).toBe(1);
    expect(registry.count).toBe(1); // the never-expiring record survives every sweep
    expect(registry.aggregate(TARGET, 0, 30).sumAddends).toBe(10);
  });
});
