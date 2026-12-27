/**
 * @tst-id TC-0064
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035018
 * @tst-wbs WBS-035018
 * @tst-owner KNW
 * @tst-status active
 *
 * The no-truth-leak invariant (WBS-035018 acceptance):
 *  - 10 000 random VALID observer states across 20 stores sweep with ZERO
 *    violations (the ceiling, interval and age checks all pass on data
 *    that entered through the validated store path);
 *  - 50 injected leak fixtures are ALL detected: 25 ceiling leaks (a
 *    drifted config whose ceiling drops below the records' source levels)
 *    and 25 future-timestamp leaks (a check day that ran backwards);
 *  - every view result carries a covering confidence interval and a
 *    defined age — no estimate-free facts (the golden rule, AUTO-040);
 *  - the kernel registration is valid: INV-KNW-001 registers on the
 *    kernel invariant registry and the day-end hook shape works.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng } from "@farmandeh/test-utils";
import { KnowledgeStore } from "../src/knowledge/store.ts";
import { DEFAULT_KNW_CONFIG, levelForSource } from "../src/knowledge/config.ts";
import type { KnowledgeConfig } from "../src/knowledge/config.ts";
import { KNOWLEDGE_SOURCE_CLASSES } from "../src/knowledge/records.ts";
import type { KnowledgeRecord } from "../src/knowledge/records.ts";
import { findKnowledgeLeaks, checkNoTruthLeak, KNW_NO_LEAK_INVARIANT } from "../src/knowledge/invariants.ts";
import { queryKnowledgeView } from "../src/knowledge/views.ts";
import { InvariantRegistry } from "../src/kernel/invariants/registry.ts";

const DAY = 100;

function seededRecord(rng: ReturnType<typeof createSeededPrng>, day: number): KnowledgeRecord {
  const estimate = Math.round(rng.next() * 500_000);
  const half = Math.round(rng.next() * estimate) + 1;
  return {
    estimate,
    confidence: [estimate - half, estimate + half],
    timestamp: rng.int(day + 1),
    source: {
      kind: KNOWLEDGE_SOURCE_CLASSES[rng.int(KNOWLEDGE_SOURCE_CLASSES.length)] as never,
      ref: rng.int(10_000),
    },
    delay: rng.int(90),
  };
}

function seededStore(seed: number, count: number, day: number): KnowledgeStore {
  const rng = createSeededPrng(seed);
  const store = new KnowledgeStore(8);
  for (let i = 0; i < count; i++) {
    const observerId = 1 + rng.int(50);
    let subjectId = 1 + rng.int(50);
    if (subjectId === observerId) subjectId = ((subjectId + 1) % 50) + 1;
    store.addRecord(observerId, subjectId, rng.int(25), seededRecord(rng, day), day);
  }
  return store;
}

describe("TC-0064 knowledge no-leak invariant (WBS-035018)", () => {
  it("sweeps 10 000 random valid records across 20 stores with ZERO violations", () => {
    let total = 0;
    for (let s = 0; s < 20; s++) {
      const store = seededStore(20261228 + s, 500, DAY); // 20 × 500 = 10 000
      const leaks = findKnowledgeLeaks(store, DEFAULT_KNW_CONFIG, DAY);
      expect(leaks, `store ${s}: valid data never leaks`).toEqual([]);
      expect(checkNoTruthLeak(store, DEFAULT_KNW_CONFIG, DAY)).toEqual({ ok: true });
      total += store.liveCount;
    }
    expect(total).toBe(10_000);
  });

  it("detects 50 of 50 injected leaks (25 ceiling + 25 future-timestamp)", () => {
    // 25 ceiling leaks: a drifted config lowers the foreign ceiling below
    // the level some records' sources carry — those records are leaks
    const drifted: KnowledgeConfig = {
      ...DEFAULT_KNW_CONFIG,
      foreignCeiling: "L2-low-confidence",
    };
    const ceilingStore = seededStore(555_001, 200, DAY);
    const ceilingLeaks = findKnowledgeLeaks(ceilingStore, drifted, DAY);
    const expectedLeaky = Array.from(ceilingStore.liveIds()).filter((id) => {
      const row = ceilingStore.rowAt(id as number)!;
      return levelForSource(row.record.source.kind, DEFAULT_KNW_CONFIG) !== "L2-low-confidence";
    });
    expect(expectedLeaky.length).toBeGreaterThanOrEqual(25); // seeded data guarantees enough L3/L4 sources
    expect(ceilingLeaks.length).toBe(expectedLeaky.length);
    expect(new Set(ceilingLeaks.map((l) => l.recordId))).toEqual(new Set(expectedLeaky));
    for (const leak of ceilingLeaks) {
      expect(leak.reason).toBe("level-exceeds-observer-visibility");
    }
    expect(checkNoTruthLeak(ceilingStore, drifted, DAY).ok).toBe(false);

    // 25 future-timestamp leaks: the check day runs backwards relative to
    // the records' reference times — fabricated freshness
    const futureStore = new KnowledgeStore();
    const rng = createSeededPrng(555_002);
    for (let i = 0; i < 25; i++) {
      const record: KnowledgeRecord = {
        ...seededRecord(rng, DAY),
        timestamp: DAY + 1 + rng.int(50), // inserted "yesterday" at a later day — then the day rolled back
      };
      futureStore.addRecord(1, 2 + i, 5, record, DAY + 60);
    }
    const futureLeaks = findKnowledgeLeaks(futureStore, DEFAULT_KNW_CONFIG, DAY);
    expect(futureLeaks.length).toBe(25);
    expect(futureLeaks.every((l) => l.reason === "future-timestamp")).toBe(true);
    // at the correct day, the same store is clean
    expect(findKnowledgeLeaks(futureStore, DEFAULT_KNW_CONFIG, DAY + 60)).toEqual([]);
  });

  it("every view result carries a covering interval and a defined age — no estimate-free facts", () => {
    const store = seededStore(31337, 400, DAY);
    let known = 0;
    for (let observer = 1; observer <= 50; observer++) {
      for (let subject = 1; subject <= 50; subject++) {
        if (subject === observer) continue;
        for (let topic = 0; topic < 25; topic++) {
          const view = queryKnowledgeView(
            store,
            { observerId: observer, subjectId: subject, topicCode: topic, asOfDay: DAY },
            DEFAULT_KNW_CONFIG,
          );
          if (!view.known) continue;
          known += 1;
          // the KNOWN result has EXACTLY the 4 contract fields (+ the flag)
          expect(Object.keys(view).sort()).toEqual(["ageDays", "estimate", "known", "staleness", "uncertainty"]);
          // a covering interval — an estimate without one is an estimate-free fact
          expect(view.uncertainty.length).toBe(2);
          expect(view.uncertainty[0]).toBeLessThanOrEqual(view.estimate);
          expect(view.uncertainty[1]).toBeGreaterThanOrEqual(view.estimate);
          // a defined, consistent age (the timestamp is always carried)
          expect(Number.isInteger(view.ageDays)).toBe(true);
          expect(view.ageDays).toBeGreaterThanOrEqual(0);
        }
      }
    }
    expect(known).toBeGreaterThan(50); // the sweep actually covered known views
  });

  it("registers on the kernel invariant registry (the day-end checker hook)", () => {
    const registry = new InvariantRegistry();
    const unregistered = registry.register(KNW_NO_LEAK_INVARIANT, () => ({ ok: true }));
    expect(unregistered.id).toBe("INV-KNW-001");
    expect(KNW_NO_LEAK_INVARIANT.owner).toBe("KNW");
    expect(KNW_NO_LEAK_INVARIANT.severity).toBe("S2"); // record + debug-halt + release-flag (spec failure case 3)
    expect(KNW_NO_LEAK_INVARIANT.cadence).toBe("daily");
    // the hook body shape: ok on clean data, snapshot on the first leak
    const store = seededStore(99, 50, DAY);
    expect(checkNoTruthLeak(store, DEFAULT_KNW_CONFIG, DAY)).toEqual({ ok: true });
    const drifted: KnowledgeConfig = { ...DEFAULT_KNW_CONFIG, foreignCeiling: "L1-rumor" };
    const result = checkNoTruthLeak(store, drifted, DAY);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.snapshot.length).toBeGreaterThan(0);
    }
  });
});
