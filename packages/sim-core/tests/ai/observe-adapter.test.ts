/**
 * @tst-id TC-0080
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034037
 * @tst-wbs WBS-034037
 * @tst-owner AIC
 * @tst-status active
 *
 * The AI observation adapter over the KNW views (WBS-034037 acceptance):
 *  - accepted requests return VIEW FIELDS ONLY: the result equals
 *    queryKnowledgeView exactly (known: the 4 contract fields; unknown:
 *    { known: false }) and nothing else;
 *  - 100% of 25 forbidden-field requests reject (truth/raw/store escape
 *    hatches, missing fields, wrong types, non-objects, out-of-range
 *    ids) — every rejection carries a named AIC-OBSERVE-* code;
 *  - ZERO world-state handles reach the hook: the adapter's own +
 *    prototype surface is exactly one method (`view`), no property
 *    equals the store or the config, and results contain neither;
 *  - the adapter is read-only: a 200-query sweep leaves every store row
 *    bit-identical (snapshot all rows before/after, deep-equal).
 */
import { describe, expect, it } from "vitest";
import { KnowledgeStore, queryKnowledgeView, DEFAULT_KNW_CONFIG } from "../../src/knowledge/index.ts";
import type { KnowledgeConfig } from "../../src/knowledge/index.ts";
import { createObservationAdapter, validateObservationRequest } from "../../src/ai/observe/adapter.ts";

const DAY = 500;
const OBSERVER = 1;
const SUBJECT = 2;
const TOPIC = 7;

/** A real store with one known (fresh) and one unknown subject. */
function buildStore(): KnowledgeStore {
  const store = new KnowledgeStore();
  store.addRecord(
    OBSERVER,
    SUBJECT,
    TOPIC,
    {
      estimate: 222,
      confidence: [212, 232],
      timestamp: DAY - 10,
      source: { kind: "market", ref: 5 },
      delay: 1,
    },
    DAY,
  );
  return store;
}

/** The 25 forbidden-field requests — every one must reject. */
function forbiddenRequests(): unknown[] {
  return [
    // 8 escape-hatch extra fields (the omniscient-map / raw-truth family)
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, truth: true },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, raw: true },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, groundTruth: 1 },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, store: null },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, confidence: true },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, includeHidden: 1 },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, estimateRaw: 0 },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, fullRecord: true },
    // 4 missing mandatory fields
    { subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY },
    { observerId: OBSERVER, topicCode: TOPIC, asOfDay: DAY },
    { observerId: OBSERVER, subjectId: SUBJECT, asOfDay: DAY },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC },
    // 4 wrong types / bad values
    { observerId: "1", subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY },
    { observerId: OBSERVER, subjectId: -2, topicCode: TOPIC, asOfDay: DAY },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: 1.5, asOfDay: DAY },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: -3 },
    // 3 non-objects
    null,
    [OBSERVER, SUBJECT, TOPIC, DAY],
    "observe",
    // 2 out-of-u32 ids
    { observerId: 0x1_0000_0000, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY },
    { observerId: OBSERVER, subjectId: 0x1_0000_0000, topicCode: TOPIC, asOfDay: DAY },
    // 4 combined / degenerate
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, truth: true, raw: true },
    { observerId: Number.NaN, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: Number.POSITIVE_INFINITY },
    { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY, payload: {} },
  ];
}

/** Snapshot every live row of the store (the read-only sweep comparator). */
function storeImage(store: KnowledgeStore): unknown {
  const rows: Record<number, unknown> = {};
  for (const id of store.liveIds()) {
    rows[id] = store.rowAt(id);
  }
  return { count: store.liveCount, rows };
}

describe("TC-0080 AIC observation adapter (WBS-034037)", () => {
  it("returns exactly the KNW view result for accepted requests (known and unknown)", () => {
    const store = buildStore();
    const adapter = createObservationAdapter(store, DEFAULT_KNW_CONFIG);
    const known = adapter.view({ observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY });
    expect(known.ok).toBe(true);
    if (known.ok) {
      // EXACTLY the queryKnowledgeView output — the 4 contract fields only
      expect(known.view).toEqual(
        queryKnowledgeView(store, { observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY }, DEFAULT_KNW_CONFIG),
      );
      expect(known.view.known).toBe(true);
      if (known.view.known) {
        expect(Object.keys(known.view).sort()).toEqual(["ageDays", "estimate", "known", "staleness", "uncertainty"]);
        expect(known.view.estimate).toBe(222);
        expect(known.view.ageDays).toBe(10);
      }
    }
    const unknown = adapter.view({ observerId: OBSERVER, subjectId: 999, topicCode: TOPIC, asOfDay: DAY });
    expect(unknown).toEqual({ ok: true, view: { known: false } }); // L0 — never an error, never zero
  });

  it("rejects 100% of the 25 forbidden-field requests with named codes", () => {
    const adapter = createObservationAdapter(buildStore(), DEFAULT_KNW_CONFIG);
    const requests = forbiddenRequests();
    expect(requests).toHaveLength(25);
    let rejected = 0;
    const codes = new Set<string>();
    for (const request of requests) {
      const result = adapter.view(request);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.code.startsWith("AIC-OBSERVE-")).toBe(true);
        expect(result.message.length).toBeGreaterThan(0);
        codes.add(result.code);
        rejected++;
      }
    }
    expect(rejected).toBe(25); // 25 of 25 = 100%
    expect(codes.size).toBeGreaterThanOrEqual(5); // a real spread of named codes, not one catch-all
  });

  it("names the offending field in unknown-field rejections (the escape hatches read clearly)", () => {
    const bad = validateObservationRequest({ observerId: 1, subjectId: 2, topicCode: 3, asOfDay: 4, truth: true });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.code).toBe("AIC-OBSERVE-UNKNOWN-FIELD");
      expect(bad.message).toContain("truth");
    }
    const missing = validateObservationRequest({ observerId: 1 });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe("AIC-OBSERVE-MISSING-FIELD");
  });

  it("exposes ZERO world-state handles: the surface is exactly one method", () => {
    const store = buildStore();
    const config: KnowledgeConfig = DEFAULT_KNW_CONFIG;
    const adapter = createObservationAdapter(store, config);
    // the surface: exactly ONE own member, the `view` method — no data
    expect(Object.keys(adapter)).toEqual(["view"]);
    expect(typeof (adapter as unknown as Record<string, unknown>)["view"]).toBe("function");
    // a plain object prototype — no custom prototype carrying extra methods
    expect(Object.getPrototypeOf(adapter)).toBe(Object.prototype);
    // no property value equals the store or the config (view is a closure)
    const values: unknown[] = Object.values(adapter);
    expect(values.includes(store)).toBe(false);
    expect(values.includes(config)).toBe(false);
    // and the accepted result carries view data only — no store handle
    const result = adapter.view({ observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY });
    expect(JSON.stringify(result)).not.toContain("rowAt");
    expect(JSON.stringify(result)).not.toContain("addRecord");
  });

  it("is read-only: a 200-query sweep leaves every store row bit-identical", () => {
    const store = buildStore();
    const adapter = createObservationAdapter(store, DEFAULT_KNW_CONFIG);
    const before = storeImage(store);
    let queries = 0;
    for (let i = 0; i < 100; i++) {
      adapter.view({ observerId: OBSERVER, subjectId: SUBJECT, topicCode: TOPIC, asOfDay: DAY - (i % 11) });
      adapter.view({ observerId: OBSERVER, subjectId: 500 + (i % 40), topicCode: i % 9, asOfDay: DAY });
      queries += 2;
    }
    expect(queries).toBe(200);
    expect(storeImage(store)).toEqual(before); // zero writes, zero allocations on the store
  });
});
