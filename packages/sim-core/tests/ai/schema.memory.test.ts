/**
 * @tst-id TC-0073
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034030
 * @tst-wbs WBS-034030
 * @tst-owner AIC
 * @tst-status active
 *
 * The mortal memory ledger schema with decay parameters (WBS-034030
 * acceptance):
 *  - EXACTLY 8 entry types accepted, each with the spec's half-life
 *    (treaty 1825, betrayal 3650, war 1825, aid 730, trade 365,
 *    grievance 1095, promise 365, major-event 3650);
 *  - the per-pair cap of 64 enforced with 0 overflow in a 100-entry
 *    fixture (the lowest-weight entry is evicted; ties by lower id);
 *  - severity limited to [0, 1] (and relevance too);
 *  - the decay law w = severity × relevance × 2^(−age/halfLife) hits the
 *    spec's worked example (betrayal 0.9 × 0.8: 0.720 → 0.360 → 0.090)
 *    and the decay table (1 / 0.707 / 0.5 / 0.25 / 0.125 → prune);
 *  - the 3-half-life pruning rule and the monthly per-pair sweep;
 *  - validation rejects self-pairs, future days, unknown types and the
 *    int32 ceiling.
 */
import { describe, expect, it } from "vitest";
import {
  MEMORY_ENTRY_TYPES,
  MEMORY_CAP_PER_PAIR,
  MEMORY_PRUNE_HALF_LIVES,
  MEMORY_PRUNE_FACTOR,
  validateMemoryEntry,
  assertMemoryEntry,
  memoryWeight,
  isPrunable,
  MemoryLedgerTable,
} from "../../src/ai/schema/memory.ts";
import type { MemoryEntryRecord } from "../../src/ai/schema/memory.ts";

const DAY = 1000;

function entry(overrides: Partial<MemoryEntryRecord> = {}): MemoryEntryRecord {
  return {
    actorId: 1,
    counterpartyRef: 2,
    typeCode: 1, // betrayal
    severity: 0.9,
    strategicRelevance: 0.8,
    day: 500,
    eventId: 77,
    ...overrides,
  };
}

describe("TC-0073 memory ledger schema + decay (WBS-034030)", () => {
  it("has EXACTLY 8 entry types with the spec's half-lives", () => {
    expect(MEMORY_ENTRY_TYPES.length).toBe(8);
    expect(MEMORY_ENTRY_TYPES.map((t) => t.key)).toEqual([
      "treaty",
      "betrayal",
      "war",
      "aid",
      "trade",
      "grievance",
      "promise",
      "major-event",
    ]);
    expect(MEMORY_ENTRY_TYPES.map((t) => t.halfLifeDays)).toEqual([1825, 3650, 1825, 730, 365, 1095, 365, 3650]);
    expect(MEMORY_CAP_PER_PAIR).toBe(64);
    expect(MEMORY_PRUNE_HALF_LIVES).toBe(3);
    expect(MEMORY_PRUNE_FACTOR).toBeCloseTo(0.125, 12);
  });

  it("accepts all 8 entry types; rejects severity/relevance out of [0,1] and unknown types", () => {
    for (let typeCode = 0; typeCode < 8; typeCode++) {
      expect(validateMemoryEntry(entry({ typeCode }), DAY).valid, `type ${typeCode} must be accepted`).toBe(true);
    }
    expect(validateMemoryEntry(entry({ typeCode: 8 }), DAY).valid).toBe(false);
    expect(validateMemoryEntry(entry({ typeCode: -1 }), DAY).valid).toBe(false);
    expect(validateMemoryEntry(entry({ severity: 1.01 }), DAY).valid).toBe(false);
    expect(validateMemoryEntry(entry({ severity: -0.01 }), DAY).valid).toBe(false);
    expect(validateMemoryEntry(entry({ strategicRelevance: 2 }), DAY).valid).toBe(false);
    expect(validateMemoryEntry(entry({ severity: Number.NaN }), DAY).valid).toBe(false);
    // boundary values are legal
    expect(validateMemoryEntry(entry({ severity: 0, strategicRelevance: 1 }), DAY).valid).toBe(true);
    expect(validateMemoryEntry(entry({ severity: 1, strategicRelevance: 0 }), DAY).valid).toBe(true);
  });

  it("rejects self-pairs, future days, the int32 ceiling and malformed shapes", () => {
    expect(validateMemoryEntry(entry({ actorId: 5, counterpartyRef: 5 }), DAY).issues.some((i) => i.code === "AIC-MEMORY-SELF-PAIR")).toBe(true);
    expect(validateMemoryEntry(entry({ day: DAY + 1 }), DAY).issues.some((i) => i.code === "AIC-MEMORY-DAY")).toBe(true);
    expect(validateMemoryEntry(entry({ day: 0x8000_0000 }), DAY).issues.some((i) => i.code === "AIC-MEMORY-DAY")).toBe(true);
    expect(validateMemoryEntry(entry({ day: -1 }), DAY).issues.some((i) => i.code === "AIC-MEMORY-DAY")).toBe(true);
    expect(validateMemoryEntry(entry({ day: DAY }), DAY).valid).toBe(true); // today is legal
    expect(validateMemoryEntry(entry({ eventId: -3 }), DAY).valid).toBe(false);
    expect(validateMemoryEntry("memory" as never, DAY).valid).toBe(false);
    expect(validateMemoryEntry({ ...entry(), severity: undefined }, DAY).valid).toBe(false);
    expect(validateMemoryEntry({ ...entry(), extra: 1 }, DAY).valid).toBe(false);
    expect(() => assertMemoryEntry(entry({ severity: 5 }), DAY)).toThrowError(/AIC-MEMORY-SEVERITY/);
  });

  it("hits the spec's worked example: betrayal 0.9 × 0.8 → 0.720 / 0.360 / 0.090", () => {
    // day 500, severity 0.9, relevance 0.8, betrayal (half-life 3650)
    expect(memoryWeight(entry(), 500)).toBeCloseTo(0.72, 12); // age 0
    expect(memoryWeight(entry(), 500 + 3650)).toBeCloseTo(0.36, 12); // one half-life
    expect(memoryWeight(entry(), 500 + 3 * 3650)).toBeCloseTo(0.09, 12); // three half-lives — prunable
    // at 3 half-lives even severity=relevance=1 sits at <= 0.125
    expect(memoryWeight(entry({ severity: 1, strategicRelevance: 1 }), 500 + 3 * 3650)).toBeCloseTo(0.125, 12);
  });

  it("matches the decay table: 1 / 0.707 / 0.5 / 0.25 / 0.125 → prune", () => {
    const base = entry({ severity: 1, strategicRelevance: 1, typeCode: 5, day: 0 }); // grievance, HL 1095
    expect(memoryWeight(base, 0)).toBeCloseTo(1.0, 12);
    expect(memoryWeight(base, Math.round(0.5 * 1095))).toBeCloseTo(0.707, 3);
    expect(memoryWeight(base, 1095)).toBeCloseTo(0.5, 12);
    expect(memoryWeight(base, 2 * 1095)).toBeCloseTo(0.25, 12);
    expect(memoryWeight(base, 3 * 1095)).toBeCloseTo(0.125, 12);
    // the pruning predicate: strictly older than 3 half-lives
    expect(isPrunable(base, 3 * 1095)).toBe(false); // exactly 3 HL — still above the horizon
    expect(isPrunable(base, 3 * 1095 + 1)).toBe(true);
  });

  it("enforces the per-pair cap of 64 with 0 overflow on a 100-entry fixture", () => {
    const ledger = new MemoryLedgerTable(8);
    // 100 entries on ONE pair: same type + same day, so the weight order is
    // exactly the severity order (strictly increasing with the id) — the
    // lowest-weight entry is always the lowest id, deterministically
    for (let i = 0; i < 100; i++) {
      ledger.addEntry(
        entry({
          typeCode: 4, // trade — one half-life for every entry
          severity: (i + 1) / 101, // strictly increasing with the id
          strategicRelevance: 0.9,
          day: 0,
          eventId: i,
        }),
        10,
      );
    }
    expect(ledger.liveCount).toBe(64); // 0 overflow: 100 inserts, 36 evictions
    expect(ledger.pairSize(1, 2)).toBe(64);
    // the survivors are exactly ids 36..99 (the 64 highest weights)
    const survivors = Array.from(ledger.entryIdsOfPair(1, 2));
    expect(survivors.length).toBe(64);
    expect(survivors[0]).toBe(37); // ids start at 1 — the 64 highest survive
    expect(survivors[63]).toBe(100);
    // the pair view stays consistent with the global walk
    const all = Array.from(ledger.liveEntryIds());
    expect(all.length).toBe(64);
    for (const id of survivors) {
      expect(ledger.entryAt(id)).toBeDefined();
    }
    // a second pair is independent
    ledger.addEntry(entry({ counterpartyRef: 3, day: 10 }), 10);
    expect(ledger.pairSize(1, 3)).toBe(1);
    expect(ledger.liveCount).toBe(65);
  });

  it("evicts deterministically: lowest weight first, ties by the lower id", () => {
    const ledger = new MemoryLedgerTable(8);
    // two entries with IDENTICAL weight (same severity/relevance/type/day)
    ledger.addEntry(entry({ severity: 0.5, strategicRelevance: 0.5, day: 10, eventId: 1 }), 100);
    ledger.addEntry(entry({ severity: 0.5, strategicRelevance: 0.5, day: 10, eventId: 2 }), 100);
    // fill to the cap with heavier entries
    for (let i = 0; i < MEMORY_CAP_PER_PAIR - 2; i++) {
      ledger.addEntry(entry({ severity: 1, strategicRelevance: 1, day: 20, eventId: 100 + i }), 100);
    }
    expect(ledger.pairSize(1, 2)).toBe(64);
    expect(ledger.entryIdsOfPair(1, 2).includes(1)).toBe(true);
    expect(ledger.entryIdsOfPair(1, 2).includes(2)).toBe(true);
    // a HEAVY newcomer (0.9 x 0.9) pushes the pair over the cap: the tie
    // between ids 1 and 2 resolves to the LOWER id (the older entry) leaving
    const newcomer = ledger.addEntry(entry({ severity: 0.9, strategicRelevance: 0.9, day: 30, eventId: 999 }), 100);
    expect(ledger.pairSize(1, 2)).toBe(64); // still capped
    const ids = ledger.entryIdsOfPair(1, 2);
    expect(ids.includes(1)).toBe(false); // the tie-break evicted the older entry
    expect(ids.includes(2)).toBe(true);
    expect(ids.includes(newcomer)).toBe(true); // the heavy newcomer stays
    // a LIGHT newcomer (0.1 x 0.1) is itself the lowest weight — it evicts itself
    const light = ledger.addEntry(entry({ severity: 0.1, strategicRelevance: 0.1, day: 40, eventId: 998 }), 100);
    expect(ledger.pairSize(1, 2)).toBe(64);
    expect(ledger.entryIdsOfPair(1, 2).includes(light)).toBe(false);
  });

  it("prunes a pair's 3-half-life-old entries in the monthly sweep", () => {
    const ledger = new MemoryLedgerTable(8);
    const today = 31 * 365; // ~31 years in — the betrayal (HL 3650) is now > 3 half-lives old
    ledger.addEntry(entry({ typeCode: 1, day: 0, eventId: 1 }), today); // betrayal, 31y old — prunable
    ledger.addEntry(entry({ typeCode: 4, day: today - 100, eventId: 2 }), today); // trade, fresh
    ledger.addEntry(entry({ typeCode: 6, day: today - 4 * 365, eventId: 3 }), today); // promise, 4y old — prunable
    expect(ledger.pairSize(1, 2)).toBe(3);
    const removed = ledger.prunePair(1, 2, today);
    expect(removed).toEqual([1, 3]); // ascending, deterministic (ids start at 1)
    expect(ledger.pairSize(1, 2)).toBe(1);
    expect(ledger.entryAt(2)?.eventId).toBe(2);
    // pruning an empty/unknown pair is a no-op
    expect(ledger.prunePair(9, 10, today)).toEqual([]);
  });

  it("restores rows under ORIGINAL ids and keeps the pair index consistent", () => {
    const ledger = new MemoryLedgerTable(8);
    ledger.insertRestored(41, entry({ day: 100 }), DAY);
    expect(ledger.nextEntryId).toBe(42);
    expect(ledger.pairSize(1, 2)).toBe(1);
    expect(() => ledger.insertRestored(41, entry({ day: 100 }), DAY)).toThrowError(/AIC-RESTORE-ORDER/);
    expect(() => ledger.insertRestored(7, entry({ day: 100 }), DAY)).toThrowError(/AIC-RESTORE-ORDER/);
    // removal keeps the index honest
    const id = ledger.addEntry(entry({ counterpartyRef: 3, day: 100 }), DAY);
    expect(ledger.pairSize(1, 3)).toBe(1);
    expect(ledger.remove(id)).toBe(true);
    expect(ledger.pairSize(1, 3)).toBe(0);
    expect(ledger.remove(id)).toBe(false); // idempotent
    // a rejected entry changes NOTHING (no id burn, no partial write)
    const before = ledger.nextEntryId;
    expect(() => ledger.addEntry(entry({ severity: 9 }), DAY)).toThrowError(/AIC-MEMORY-SEVERITY/);
    expect(ledger.nextEntryId).toBe(before);
    expect(ledger.pairSize(1, 2)).toBe(1);
  });
});
