/**
 * @tst-id TC-0092
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036025
 * @tst-wbs WBS-036025
 * @tst-owner EVT
 * @tst-status active
 *
 * The event bus (WBS-036025 acceptance): routing delivers to 100% of
 * the matching subscribers across 500 fixtures; the delivery order is
 * identical across 20 runs; 0 deliveries reach a non-matching scope
 * (level, category or pinned-id mismatch); duplicates reject; publish
 * validates through the ONE record path.
 */
import { describe, expect, it } from "vitest";
import { EventBus } from "../../src/events/bus/bus.ts";
import type { EventCategory, EventRecord, EventScopeLevel } from "../../src/events/schema/event.ts";

const CATEGORIES: EventCategory[] = ["state-change", "scheduled", "random", "conditional", "emergent"];
const LEVELS: EventScopeLevel[] = ["province", "country", "region", "global"];

function record(seq: number, category: EventCategory, level: EventScopeLevel, entityIds: number[]): EventRecord {
  return {
    eventId: 7,
    seq: BigInt(seq),
    day: seq,
    category,
    severity: 3,
    scope: { level, entityIds },
    durationDays: 0,
    actors: [4],
    confidence: 1,
    causeRefs: [{ kind: "state-field", field: "AGR.foodAvailabilityRatio[12]" }],
    consequenceRefs: [],
    stateSnapshotRefs: [],
    payload: null,
    payloadVersion: 1,
    lifecycleState: "created",
    sensitiveFlag: "allowed",
    chainId: BigInt(seq),
    chainDepth: 0,
  };
}

describe("TC-0092 the event bus: routing, order, non-matching scope (WBS-036025)", () => {
  it("delivers to 100% of the matching subscribers across 500 constructed fixtures (and to nobody else)", () => {
    const bus = new EventBus();
    // 500 (event, subscription) fixture pairs. Each event i carries ONE
    // UNIQUE pinned entity id (1000+i), and subscription i pins exactly
    // that id — so subscriber i can only ever match event i, and the
    // EXPECTED match is a function of the construction flags alone (the
    // category and level rotations), never of a reimplemented matcher.
    let matching = 0;
    const expected: Array<{ seq: bigint; subscriberId: number }> = [];
    for (let i = 0; i < 500; i += 1) {
      const category = CATEGORIES[i % 5] as EventCategory;
      const otherCategory = CATEGORIES[(i + 1) % 5] as EventCategory;
      const level = LEVELS[i % 4] as EventScopeLevel;
      const otherLevel = LEVELS[(i + 2) % 4] as EventScopeLevel;
      const uniqueEntityId = 1000 + i;
      const categoryIncluded = i % 3 !== 2; // 2/3 of the fixtures match on category
      const levelIncluded = i % 4 !== 3; // 3/4 of the fixtures match on level
      bus.subscribe({
        subscriberId: i,
        categories: categoryIncluded ? [category] : [otherCategory],
        scopeLevels: levelIncluded ? [level, otherLevel] : [otherLevel],
        scopeIds: [uniqueEntityId], // always pinned to THIS fixture's unique id
      });
      bus.publish(record(i + 1, category, level, [uniqueEntityId]));
      if (categoryIncluded && levelIncluded) {
        matching += 1;
        expected.push({ seq: BigInt(i + 1), subscriberId: i });
      }
    }
    expect(matching).toBe(250); // 500 x (2/3) x (3/4) — all three families exercised
    const deliveries = bus.dispatch();
    expect(deliveries.length).toBe(matching);
    expect(deliveries).toEqual(expected); // publication order x ascending subscriberId
    expect(bus.pendingCount).toBe(0); // dispatch flushed
  });

  it("the delivery order is identical across 20 runs (publication order, then ascending subscriberId)", () => {
    const run = (): readonly { seq: bigint; subscriberId: number }[] => {
      const bus = new EventBus();
      // multiple subscriptions per subscriber, inserted OUT of subscriber order
      bus.subscribe({ subscriberId: 30, categories: [], scopeLevels: [], scopeIds: [] });
      bus.subscribe({ subscriberId: 10, categories: ["random"], scopeLevels: [], scopeIds: [] });
      bus.subscribe({ subscriberId: 20, categories: [], scopeLevels: ["global"], scopeIds: [] });
      bus.subscribe({ subscriberId: 10, categories: ["state-change"], scopeLevels: [], scopeIds: [] });
      bus.publish(record(1, "random", "global", []));
      bus.publish(record(2, "state-change", "province", [5]));
      bus.publish(record(3, "emergent", "country", [7]));
      return bus.dispatch();
    };
    const first = run();
    for (let i = 1; i < 20; i += 1) {
      expect(run(), `run ${i} is identical`).toEqual(first);
    }
    // the canonical order, spelled out: per event, ascending (subscriberId,
    // subscription order); events in publication order. Event 1 (random,
    // global) reaches the random subscriber 10, the global-level subscriber
    // 20 and the wildcard 30; event 2 (state-change, province) reaches
    // subscriber 10's second filter and the wildcard; event 3 (emergent,
    // country) reaches only the wildcard.
    expect(first).toEqual([
      { seq: 1n, subscriberId: 10 },
      { seq: 1n, subscriberId: 20 },
      { seq: 1n, subscriberId: 30 },
      { seq: 2n, subscriberId: 10 },
      { seq: 2n, subscriberId: 30 },
      { seq: 3n, subscriberId: 30 },
    ]);
  });

  it("0 deliveries to a non-matching scope (category, level and pinned-id mismatches)", () => {
    const bus = new EventBus();
    bus.subscribe({ subscriberId: 1, categories: [], scopeLevels: [], scopeIds: [5] }); // pinned to entity 5
    bus.subscribe({ subscriberId: 2, categories: ["random"], scopeLevels: [], scopeIds: [] }); // random only
    bus.subscribe({ subscriberId: 3, categories: [], scopeLevels: ["province"], scopeIds: [] }); // province only
    // events OUTSIDE every subscription's scope
    bus.publish(record(1, "state-change", "country", [6])); // wrong ids for 1, wrong category for 2, wrong level for 3
    bus.publish(record(2, "scheduled", "global", [])); // zero-id global: the pinned sub never matches
    bus.publish(record(3, "random", "region", [5])); // wrong level for 3; id 5 matches sub 1 but level country? no: level region
    const deliveries = bus.dispatch();
    // sub 1 (pinned 5): record 3 has entity 5 -> MATCHES (ids intersect, level wildcard)
    // sub 2 (random): record 3 is random -> MATCHES
    // sub 3 (province): no province events -> 0 deliveries
    expect(deliveries).toEqual([
      { seq: 3n, subscriberId: 1 },
      { seq: 3n, subscriberId: 2 },
    ]);
    const sub3Deliveries = deliveries.filter((d) => d.subscriberId === 3);
    expect(sub3Deliveries.length).toBe(0); // 0 deliveries to the non-matching scope
  });

  it("validates subscriptions: duplicates reject, malformed filters reject with named errors", () => {
    const bus = new EventBus();
    const sub = { subscriberId: 1, categories: [] as EventCategory[], scopeLevels: [] as EventScopeLevel[], scopeIds: [] };
    bus.subscribe(sub);
    expect(() => bus.subscribe(sub)).toThrow(/EVT-SUB-DUPLICATE/);
    // the SAME subscriber with a DIFFERENT filter is a second legal subscription
    bus.subscribe({ ...sub, categories: ["random"] });
    expect(bus.subscriptionCount).toBe(2);
    expect(() => bus.subscribe(null)).toThrow(/EVT-SUB-NOT-OBJECT/);
    expect(() => bus.subscribe({ subscriberId: 1, categories: [], scopeLevels: [], scopeIds: [], x: 1 })).toThrow(/EVT-SUB-UNKNOWN-FIELD/);
    expect(() => bus.subscribe({ subscriberId: 1, categories: [], scopeLevels: [] } as never)).toThrow(/EVT-SUB-MISSING-FIELD/);
    expect(() => bus.subscribe({ ...sub, subscriberId: -1 })).toThrow(/EVT-SUB-SUBSCRIBER-ID/);
    expect(() => bus.subscribe({ ...sub, categories: ["miracle" as never] })).toThrow(/EVT-SUB-FILTER-INVALID/);
    expect(() => bus.subscribe({ ...sub, categories: ["random", "random"] })).toThrow(/EVT-SUB-FILTER-INVALID/);
    expect(() => bus.subscribe({ ...sub, scopeLevels: ["continent" as never] })).toThrow(/EVT-SUB-FILTER-INVALID/);
    expect(() => bus.subscribe({ ...sub, scopeIds: [-1] })).toThrow(/EVT-SUB-FILTER-INVALID/);
    expect(() => bus.subscribe({ ...sub, scopeIds: [5, 5] })).toThrow(/EVT-SUB-FILTER-INVALID/);
    expect(() => bus.subscribe({ ...sub, categories: "all" as never })).toThrow(/EVT-SUB-FILTER-INVALID/);
    expect(bus.subscriptionCount).toBe(2); // nothing else landed
    // unsubscribe removes the EXACT subscription only
    expect(bus.unsubscribe(sub)).toBe(true);
    expect(bus.unsubscribe(sub)).toBe(false);
    expect(bus.subscriptionCount).toBe(1);
  });

  it("publish validates through the ONE record path — an invalid record queues nothing", () => {
    const bus = new EventBus();
    bus.subscribe({ subscriberId: 1, categories: [], scopeLevels: [], scopeIds: [] });
    const bad = { ...record(1, "random", "global", []), severity: 9 };
    expect(() => bus.publish(bad)).toThrow(/EVT-SEVERITY-RANGE/);
    expect(bus.pendingCount).toBe(0);
    expect(bus.dispatch()).toEqual([]);
    // a valid record flows
    expect(bus.publish(record(1, "random", "global", []))).toBe(1n);
    expect(bus.dispatch()).toEqual([{ seq: 1n, subscriberId: 1 }]);
    // dispatch is exactly-once: the queue is empty afterwards
    expect(bus.dispatch()).toEqual([]);
  });
});
