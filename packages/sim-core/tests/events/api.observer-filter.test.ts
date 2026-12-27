/**
 * @tst-id TC-0094
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036027
 * @tst-wbs WBS-036027
 * @tst-owner EVT
 * @tst-status active
 *
 * The observer-relative feed filter (WBS-036027 acceptance): 100% of 50
 * events outside the observer's knowledge view are hidden; 0 events are
 * wrongly hidden across 10 observers' feeds; the reveal latency is
 * within 1 day of the KNW reveal in 20 fixtures; blocked content never
 * feeds; the filter is read-only (the store image is bit-identical
 * across the whole sweep).
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_KNW_CONFIG, KnowledgeStore } from "../../src/knowledge/index.ts";
import type { KnowledgeRow } from "../../src/knowledge/index.ts";
import { filterObserverFeed } from "../../src/events/api/observer-filter.ts";
import type { ArchiveEntry } from "../../src/events/schema/archive.ts";
import type { EventRecord } from "../../src/events/schema/event.ts";

function record(seq: number, sensitive: EventRecord["sensitiveFlag"] = "allowed"): EventRecord {
  return {
    eventId: 7,
    seq: BigInt(seq),
    day: seq,
    category: "state-change",
    severity: 3,
    scope: { level: "country", entityIds: [] },
    durationDays: 0,
    actors: [],
    confidence: 1,
    causeRefs: [{ kind: "state-field", field: "MKT.P*[wheat]" }],
    consequenceRefs: [],
    stateSnapshotRefs: [],
    payload: null,
    payloadVersion: 1,
    lifecycleState: "created",
    sensitiveFlag: sensitive,
    chainId: BigInt(seq),
    chainDepth: 0,
  };
}

function entry(seq: number, countryId: number | undefined, sensitive: EventRecord["sensitiveFlag"] = "allowed"): ArchiveEntry {
  return {
    event: record(seq, sensitive),
    keys: countryId === undefined ? {} : { countryId },
    sourceType: "public",
  };
}

function addKnowledge(
  store: KnowledgeStore,
  observerId: number,
  subjectId: number,
  topicCode: number,
  timestamp: number,
): void {
  store.addRecord(
    observerId,
    subjectId,
    topicCode,
    { estimate: 10, confidence: [8, 12], timestamp, source: { kind: "market", ref: 1 }, delay: 0 },
    timestamp,
  );
}

function snapshotStore(store: KnowledgeStore): string {
  const rows: string[] = [];
  const ids = store.liveIds();
  for (let i = 0; i < ids.length; i += 1) {
    const row = store.rowAt(ids[i] as number) as KnowledgeRow;
    rows.push(JSON.stringify([ids[i], row.record, row.observerId, row.subjectId, row.topicCode]));
  }
  return rows.join("|");
}

const TOPIC = 4;

describe("TC-0094 the observer-relative feed filter (WBS-036027)", () => {
  it("hides 100% of the 50 events outside the observer's knowledge view (and shows the in-view ones)", () => {
    const store = new KnowledgeStore();
    // the observer knows subject 7 only
    addKnowledge(store, 1, 7, TOPIC, 50);
    const entries: ArchiveEntry[] = [];
    for (let i = 0; i < 50; i += 1) {
      entries.push(entry(i + 1, 100 + i)); // 50 different UNKNOWN subjects
    }
    entries.push(entry(51, 7)); // the one known subject
    const result = filterObserverFeed(store, DEFAULT_KNW_CONFIG, { observerId: 1, topicCode: TOPIC, asOfDay: 60 }, entries);
    expect(result.hiddenByKnowledge).toBe(50);
    expect(result.visible.length).toBe(1);
    expect((result.visible[0] as ArchiveEntry).keys.countryId).toBe(7);
  });

  it("wrongly hides 0 events across 10 observers' feeds (every in-view event is delivered, in the given order)", () => {
    const store = new KnowledgeStore();
    // 10 observers; observer o knows subjects o*10+100..o*10+104 (offset so
    // an observer never holds a record about ITSELF — the KNW self-record
    // edge case)
    for (let o = 0; o < 10; o += 1) {
      for (let s = 0; s < 5; s += 1) {
        addKnowledge(store, o, o * 10 + 100 + s, TOPIC, 30);
      }
    }
    for (let o = 0; o < 10; o += 1) {
      const entries: ArchiveEntry[] = [];
      const expectedSubjects: number[] = [];
      for (let s = 0; s < 5; s += 1) {
        const subject = o * 10 + 100 + s;
        entries.push(entry(subject * 100 + 1, subject));
        expectedSubjects.push(subject);
        // noise: other observers' subjects interleaved
        entries.push(entry(subject * 100 + 2, ((o + 1) % 10) * 10 + 100 + s));
      }
      const result = filterObserverFeed(store, DEFAULT_KNW_CONFIG, { observerId: o, topicCode: TOPIC, asOfDay: 40 }, entries);
      expect(result.visible.length, `observer ${o} sees exactly its 5 in-view events`).toBe(5);
      expect(result.visible.map((e) => e.keys.countryId)).toEqual(expectedSubjects); // the GIVEN order is preserved
      expect(result.hiddenByKnowledge).toBe(5);
    }
  });

  it("reveals each event within 1 day of the KNW reveal (20 fixtures, before/after both checked)", () => {
    const store = new KnowledgeStore();
    const entries: ArchiveEntry[] = [];
    const revealDay = 100;
    for (let i = 0; i < 20; i += 1) {
      entries.push(entry(i + 1, 500 + i)); // subject 500+i, event day 90
    }
    // BEFORE the reveal: the observer knows nothing — all 20 hidden
    const before = filterObserverFeed(store, DEFAULT_KNW_CONFIG, { observerId: 1, topicCode: TOPIC, asOfDay: revealDay - 1 }, entries);
    expect(before.visible.length).toBe(0);
    expect(before.hiddenByKnowledge).toBe(20);
    // the reveal lands: one knowledge record per subject, timestamped at the reveal day
    for (let i = 0; i < 20; i += 1) {
      addKnowledge(store, 1, 500 + i, TOPIC, revealDay);
    }
    // AT the reveal day (latency 0) and 1 day after: all 20 visible
    for (const day of [revealDay, revealDay + 1]) {
      const after = filterObserverFeed(store, DEFAULT_KNW_CONFIG, { observerId: 1, topicCode: TOPIC, asOfDay: day }, entries);
      expect(after.visible.length, `day ${day}: all 20 revealed`).toBe(20);
      expect(after.hiddenByKnowledge).toBe(0);
    }
  });

  it("blocked content never feeds (even with a known view); gated content stays; the record stays archived", () => {
    const store = new KnowledgeStore();
    addKnowledge(store, 1, 7, TOPIC, 50);
    const entries = [
      entry(1, 7, "allowed"),
      entry(2, 7, "gated"),
      entry(3, 7, "blocked"), // known view, but blocked content never enters a feed
      entry(4, undefined, "blocked"), // a blocked global event never feeds either
      entry(5, undefined, "allowed"), // world-public global event
    ];
    const result = filterObserverFeed(store, DEFAULT_KNW_CONFIG, { observerId: 1, topicCode: TOPIC, asOfDay: 60 }, entries);
    expect(result.hiddenBySensitivity).toBe(2);
    expect(result.hiddenByKnowledge).toBe(0);
    expect(result.visible.map((e) => e.event.seq)).toEqual([1n, 2n, 5n]);
    // the archive itself is untouched by the feed decision (the entries array
    // is the caller's; the filter only reads)
    expect(entries.length).toBe(5);
  });

  it("is read-only: the store image is bit-identical across the whole feed sweep", () => {
    const store = new KnowledgeStore();
    addKnowledge(store, 1, 7, TOPIC, 50);
    addKnowledge(store, 2, 8, TOPIC, 50);
    const before = snapshotStore(store);
    const entries: ArchiveEntry[] = [];
    for (let i = 0; i < 60; i += 1) {
      entries.push(entry(i + 1, i % 2 === 0 ? 7 : 8));
    }
    for (const observerId of [1, 2, 3]) {
      filterObserverFeed(store, DEFAULT_KNW_CONFIG, { observerId, topicCode: TOPIC, asOfDay: 70 }, entries);
    }
    expect(snapshotStore(store)).toBe(before); // zero writes through 3 x 60 point-lookup queries
  });
});
