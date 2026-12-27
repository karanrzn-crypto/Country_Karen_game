/**
 * @tst-id TC-0065
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035019
 * @tst-wbs WBS-035019
 * @tst-owner KNW
 * @tst-status active
 *
 * The read-only knowledge view query (WBS-035019 acceptance):
 *  - the query returns the 4 contract fields (estimate, uncertainty,
 *    ageDays, staleness) for 100% of 200 subjects;
 *  - 0 state writes across 1000 queries (the full chunk payload — a pure
 *    function of the store state — is byte-identical before/after);
 *  - unknown observers/subjects/topics return the EMPTY result
 *    { known: false } (L0 — "unknown", never a raw error, never zero);
 *  - the freshest record wins, and the staleness class follows the
 *    derived age against the configured thresholds.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng } from "@farmandeh/test-utils";
import { KnowledgeStore } from "../src/knowledge/store.ts";
import { DEFAULT_KNW_CONFIG } from "../src/knowledge/config.ts";
import { queryKnowledgeView } from "../src/knowledge/views.ts";
import { knowledgeChunkPayload } from "../src/save/domains/knw.ts";
import type { KnowledgeRecord } from "../src/knowledge/records.ts";

const DAY = 200;
const OBSERVER = 1;

function buildWorld(): KnowledgeStore {
  const rng = createSeededPrng(20261229);
  const store = new KnowledgeStore(16);
  for (let subject = 2; subject <= 201; subject++) {
    // 200 subjects, one topic each, staggered ages across the classes
    const age = rng.int(150); // 0..149 days old -> fresh/aging/stale mix
    const estimate = Math.round(rng.next() * 1_000_000);
    const half = Math.round(rng.next() * estimate) + 1;
    const record: KnowledgeRecord = {
      estimate,
      confidence: [estimate - half, estimate + half],
      timestamp: DAY - age,
      source: { kind: "market", ref: subject },
      delay: rng.int(30),
    };
    store.addRecord(OBSERVER, subject, 7, record, DAY);
  }
  return store;
}

describe("TC-0065 knowledge view query (WBS-035019)", () => {
  it("returns the 4 contract fields for 100% of 200 subjects", () => {
    const store = buildWorld();
    let queried = 0;
    for (let subject = 2; subject <= 201; subject++) {
      const view = queryKnowledgeView(
        store,
        { observerId: OBSERVER, subjectId: subject, topicCode: 7, asOfDay: DAY },
        DEFAULT_KNW_CONFIG,
      );
      expect(view.known, `subject ${subject} is known`).toBe(true);
      if (!view.known) continue;
      queried += 1;
      const fields = Object.keys(view).filter((k) => k !== "known");
      expect(fields.sort()).toEqual(["ageDays", "estimate", "staleness", "uncertainty"]);
      expect(typeof view.estimate).toBe("number");
      expect(view.uncertainty.length).toBe(2);
      expect(Number.isInteger(view.ageDays)).toBe(true);
      expect(["fresh", "aging", "stale"]).toContain(view.staleness);
    }
    expect(queried).toBe(200);
  });

  it("writes NO state across 1000 queries (payload byte-identical)", () => {
    const store = buildWorld();
    const before = knowledgeChunkPayload(store); // pure function of the state
    let queries = 0;
    for (let round = 0; round < 5; round++) {
      for (let subject = 2; subject <= 201; subject++) {
        queryKnowledgeView(
          store,
          { observerId: OBSERVER, subjectId: subject, topicCode: 7, asOfDay: DAY },
          DEFAULT_KNW_CONFIG,
        );
        queries += 1;
      }
      // interleaved unknown-key queries (the L0 path) must not write either
      queryKnowledgeView(store, { observerId: 999, subjectId: 2, topicCode: 7, asOfDay: DAY }, DEFAULT_KNW_CONFIG);
      queryKnowledgeView(store, { observerId: OBSERVER, subjectId: 2, topicCode: 999, asOfDay: DAY }, DEFAULT_KNW_CONFIG);
    }
    expect(queries).toBe(1000);
    const after = knowledgeChunkPayload(store);
    expect(Buffer.compare(Buffer.from(before), Buffer.from(after))).toBe(0);
    expect(store.liveCount).toBe(200);
  });

  it("returns the EMPTY result for unknown keys — never a raw error (failure case 9)", () => {
    const store = buildWorld();
    const unknownObserver = queryKnowledgeView(
      store,
      { observerId: 4242, subjectId: 2, topicCode: 7, asOfDay: DAY },
      DEFAULT_KNW_CONFIG,
    );
    expect(unknownObserver).toEqual({ known: false }); // L0 — "unknown", not zero
    const unknownTopic = queryKnowledgeView(
      store,
      { observerId: OBSERVER, subjectId: 2, topicCode: 4242, asOfDay: DAY },
      DEFAULT_KNW_CONFIG,
    );
    expect(unknownTopic).toEqual({ known: false });
    const unknownSubject = queryKnowledgeView(
      store,
      { observerId: OBSERVER, subjectId: 4242, topicCode: 7, asOfDay: DAY },
      DEFAULT_KNW_CONFIG,
    );
    expect(unknownSubject).toEqual({ known: false });
  });

  it("serves the FRESHEST record and derives staleness from the age", () => {
    const store = new KnowledgeStore();
    const record = (timestamp: number, estimate: number): KnowledgeRecord => ({
      estimate,
      confidence: [estimate - 10, estimate + 10],
      timestamp,
      source: { kind: "diplomatic", ref: 1 },
      delay: 1,
    });
    store.addRecord(OBSERVER, 2, 3, record(DAY - 120, 111), DAY); // stale territory
    store.addRecord(OBSERVER, 2, 3, record(DAY - 10, 222), DAY); // fresh, and newer
    let view = queryKnowledgeView(
      store,
      { observerId: OBSERVER, subjectId: 2, topicCode: 3, asOfDay: DAY },
      DEFAULT_KNW_CONFIG,
    );
    expect(view.known).toBe(true);
    if (view.known) {
      expect(view.estimate).toBe(222); // freshest wins
      expect(view.ageDays).toBe(10);
      expect(view.staleness).toBe("fresh"); // <= 30 (proposed threshold)
    }
    // as-of an earlier day, the future record is INVISIBLE and the older
    // one is the freshest known (day 85 -> record from day 80, age 5)
    view = queryKnowledgeView(
      store,
      { observerId: OBSERVER, subjectId: 2, topicCode: 3, asOfDay: DAY - 115 },
      DEFAULT_KNW_CONFIG,
    );
    expect(view.known).toBe(true);
    if (view.known) {
      expect(view.estimate).toBe(111);
      expect(view.ageDays).toBe(5);
    }
    // before every record existed, the observer knows nothing — L0, not
    // an error and not a negative age (a view never sees the future)
    const preHistory = queryKnowledgeView(
      store,
      { observerId: OBSERVER, subjectId: 2, topicCode: 3, asOfDay: DAY - 130 },
      DEFAULT_KNW_CONFIG,
    );
    expect(preHistory).toEqual({ known: false });
  });
});
