/**
 * @tst-id TC-0069
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035020
 * @tst-wbs WBS-035020, WBS-035024
 * @tst-owner KNW
 * @tst-status active
 *
 * The two knowledge anchors (WBS-035020 + WBS-035024 acceptance):
 *  - the SCHEMA anchor reports 4 of 4 linked tasks complete (record type
 *    035014, observer enums 035015, validators 035016, SAV round-trip
 *    035017) and the validator suite is 100% green over its fixture set;
 *  - the VIEW API anchor reports 5 of 5 linked tasks complete (view
 *    query 035019, no-leak invariant 035018, noise 035021, delay 035022,
 *    staleness 035023);
 *  - the public API surface exports ZERO ground-truth accessors — no
 *    export name exposes another domain's raw arrays or truth (the
 *    mechanical 035024 check), and the surface is version-stamped.
 */
import { describe, expect, it } from "vitest";
import * as KNW from "../src/knowledge/index.ts";
import { validateKnowledgeRecord } from "../src/knowledge/index.ts";
import { DEFAULT_KNW_CONFIG, knowledgeSchemaAnchor, knowledgeViewApiAnchor, KNW_API_VERSION } from "../src/knowledge/index.ts";

describe("TC-0069 knowledge anchors + API surface (WBS-035020 + 035024)", () => {
  it("schema anchor: 4 of 4 linked tasks complete (WBS-035020)", () => {
    const anchor = knowledgeSchemaAnchor();
    expect(anchor.anchor).toBe("KNW-schema");
    expect(anchor.apiVersion).toBe(KNW_API_VERSION);
    expect(anchor.linkedTasks.map((t) => t.wbs)).toEqual([
      "WBS-035014",
      "WBS-035015",
      "WBS-035016",
      "WBS-035017",
    ]);
    expect(anchor.linkedTasks.every((t) => t.complete)).toBe(true);
    expect(anchor.complete).toBe(true); // 4 of 4
    // the anchor's "validator suite 100% green" acceptance, re-run here
    const fixtures = [
      { estimate: 120_000, confidence: [90_000, 160_000], timestamp: 80, source: { kind: "reconnaissance", ref: 42 }, delay: 3 },
      { estimate: 5, confidence: [5, 5], timestamp: 100, source: { kind: "derived", ref: 0 }, delay: 0 },
      { estimate: 0.5, confidence: [0, 1], timestamp: 0, source: { kind: "market", ref: 7 }, delay: 365 },
    ];
    for (const fixture of fixtures) {
      expect(validateKnowledgeRecord(fixture, 100).valid).toBe(true);
    }
    expect(validateKnowledgeRecord({ ...fixtures[0]!, delay: -1 }, 100).valid).toBe(false);
  });

  it("view API anchor: 5 of 5 linked tasks complete (WBS-035024)", () => {
    const anchor = knowledgeViewApiAnchor();
    expect(anchor.anchor).toBe("KNW-view-api");
    expect(anchor.apiVersion).toBe(KNW_API_VERSION);
    expect(anchor.linkedTasks.map((t) => t.wbs).sort()).toEqual(
      ["WBS-035018", "WBS-035019", "WBS-035021", "WBS-035022", "WBS-035023"].sort(),
    );
    expect(anchor.linkedTasks.every((t) => t.complete)).toBe(true);
    expect(anchor.complete).toBe(true); // 5 of 5
  });

  it("exports ZERO ground-truth accessors (the mechanical 035024 check)", () => {
    expect(KNW_API_VERSION).toBe(1);
    const names = Object.keys(KNW).sort();
    expect(names.length).toBeGreaterThan(30); // a real surface, not a stub
    // no export name speaks of ground-truth access — the golden rule
    // (the ANTI-leak machinery — checkNoTruthLeak / findKnowledgeLeaks —
    // is the enforcement, not a leak: the pattern targets accessors)
    const forbidden = names.filter((n) => /groundTruth|rawState|getTruth|truthStore|readTruth|exposeTruth/i.test(n));
    expect(forbidden, `no ground-truth accessors on the API surface: ${forbidden.join(", ")}`).toEqual([]);
    // the surface carries the full contract set (spot checks)
    for (const expected of [
      "KnowledgeStore",
      "queryKnowledgeView",
      "validateKnowledgeRecord",
      "noisyEstimate",
      "informationDelay",
      "classifyStaleness",
      "findKnowledgeLeaks",
      "knowledgeSchemaAnchor",
      "knowledgeViewApiAnchor",
      "DEFAULT_KNW_CONFIG",
    ]) {
      expect(names, `the surface exports ${expected}`).toContain(expected);
    }
    // the view result is frozen-shaped at runtime: known results carry
    // uncertainty + age, and nothing else beyond the 4 contract fields
    const store = new KNW.KnowledgeStore();
    store.addRecord(
      1,
      2,
      3,
      { estimate: 10, confidence: [8, 12], timestamp: 5, source: { kind: "market", ref: 1 }, delay: 0 },
      10,
    );
    const view = KNW.queryKnowledgeView(
      store,
      { observerId: 1, subjectId: 2, topicCode: 3, asOfDay: 10 },
      DEFAULT_KNW_CONFIG,
    );
    expect(view.known).toBe(true);
    if (view.known) {
      expect(Object.keys(view).sort()).toEqual(["ageDays", "estimate", "known", "staleness", "uncertainty"]);
    }
  });
});
