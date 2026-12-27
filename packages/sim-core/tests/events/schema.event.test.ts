/**
 * @tst-id TC-0085
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036019
 * @tst-wbs WBS-036019
 * @tst-owner EVT
 * @tst-status active
 *
 * The event record schema + validators (WBS-036019 acceptance): the
 * validator REJECTS 100% of 40 malformed fixtures (severity outside
 * 1-5, confidence outside 0-1, unknown category, and every other frozen
 * family) and ACCEPTS all 20 valid fixtures; the closed tables carry
 * exactly 5/4/5/3 values; the canonical serialiser round-trips a valid
 * record bit-exactly (the serializer contract basis of WBS-036024).
 */
import { describe, expect, it } from "vitest";
import {
  EVENT_CATEGORIES,
  EVENT_LIFECYCLE_STATES,
  EVENT_RECORD_FIELDS,
  EVENT_SCOPE_LEVELS,
  MAX_CHAIN_DEPTH,
  SENSITIVE_FLAG_STATES,
  assertEventRecord,
  deserialiseEventRecord,
  serialiseEventRecord,
  validateEventRecord,
} from "../../src/events/schema/event.ts";
import type { EventRecord } from "../../src/events/schema/event.ts";

function validRecord(overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    eventId: 7,
    seq: 1000n,
    day: 40,
    category: "state-change",
    severity: 3,
    scope: { level: "province", entityIds: [12, 30] },
    durationDays: 0,
    actors: [4, 9],
    confidence: 1,
    causeRefs: [{ kind: "state-field", field: "AGR.yieldFactor[P.grain]" }],
    consequenceRefs: [],
    stateSnapshotRefs: ["AGR.yieldFactor[P.grain]"],
    payload: { yieldFactor: 0.6 },
    payloadVersion: 1,
    lifecycleState: "created",
    sensitiveFlag: "allowed",
    chainId: 1000n,
    chainDepth: 0,
    ...overrides,
  };
}

describe("TC-0085 event record schema + validators (WBS-036019)", () => {
  it("the closed tables carry exactly 5 categories, 4 scope levels, 5 lifecycle states, 3 sensitivity states", () => {
    expect(EVENT_CATEGORIES).toEqual(["state-change", "scheduled", "random", "conditional", "emergent"]);
    expect(EVENT_SCOPE_LEVELS).toEqual(["province", "country", "region", "global"]);
    expect(EVENT_LIFECYCLE_STATES).toEqual(["created", "active", "resolving", "closed", "archived"]);
    expect(SENSITIVE_FLAG_STATES).toEqual(["allowed", "gated", "blocked"]);
    expect(MAX_CHAIN_DEPTH).toBe(8);
    // the spec's 17-row field table: row 17 is the chainId+chainDepth pair
    // -> 18 physical fields
    expect(EVENT_RECORD_FIELDS.length).toBe(18);
  });

  it("accepts all 20 valid fixtures (every category, scope level, lifecycle and sensitivity value exercised)", () => {
    const fixtures: EventRecord[] = [
      validRecord(),
      // the 5 categories x distinct severities
      validRecord({ category: "scheduled", severity: 1, seq: 1n, chainId: 1n }),
      validRecord({ category: "random", severity: 2, seq: 2n, chainId: 2n, confidence: 0.5 }),
      validRecord({ category: "conditional", severity: 4, seq: 3n, chainId: 3n, confidence: 0 }),
      validRecord({ category: "emergent", severity: 5, seq: 4n, chainId: 1n, chainDepth: 6 }),
      // the 4 scope levels incl. the empty-id global (edge case 8)
      validRecord({ scope: { level: "country", entityIds: [] }, seq: 5n, chainId: 5n }),
      validRecord({ scope: { level: "region", entityIds: [77] }, seq: 6n, chainId: 6n }),
      validRecord({ scope: { level: "global", entityIds: [] }, actors: [], seq: 7n, chainId: 7n }),
      // the 5 lifecycle states
      validRecord({ lifecycleState: "active", seq: 8n, chainId: 8n }),
      validRecord({ lifecycleState: "resolving", seq: 9n, chainId: 9n }),
      validRecord({ lifecycleState: "closed", seq: 10n, chainId: 10n }),
      validRecord({ lifecycleState: "archived", seq: 11n, chainId: 11n }),
      // the 3 sensitivity states
      validRecord({ sensitiveFlag: "gated", seq: 12n, chainId: 12n }),
      validRecord({ sensitiveFlag: "blocked", seq: 13n, chainId: 13n }),
      // boundary values: severity 1 and 5, confidence 0 and 1, chainDepth 0 and 8
      validRecord({ severity: 1, confidence: 0, seq: 14n, chainId: 14n }),
      validRecord({ severity: 5, confidence: 1, seq: 15n, chainId: 15n, chainDepth: 8, durationDays: 90 }),
      // an event-kind causeRef + a consequence ref (both ref families)
      validRecord({
        seq: 16n,
        chainId: 1n,
        chainDepth: 1,
        causeRefs: [{ kind: "event", seq: 1000n }],
        consequenceRefs: [1012n],
        stateSnapshotRefs: [],
        payload: null,
        payloadVersion: 0,
      }),
      // both causeRef kinds together
      validRecord({
        seq: 17n,
        chainId: 1n,
        chainDepth: 2,
        causeRefs: [{ kind: "event", seq: 1000n }, { kind: "state-field", field: "MKT.P*[wheat]" }],
      }),
      // maximal u32 ids and a long topic-ish payload
      validRecord({
        eventId: 0xffff_ffff,
        seq: 0xffff_ffff_ffff_ffffn,
        day: 0,
        scope: { level: "country", entityIds: [0xffff_ffff] },
        actors: [],
        chainId: 0xffff_ffff_ffff_ffffn,
      }),
      // a multi-actor event with mixed state refs
      validRecord({ actors: [1, 2, 3], stateSnapshotRefs: ["a.b", "c.d"], seq: 18n, chainId: 1n }),
    ];
    expect(fixtures.length).toBe(20);
    for (const fixture of fixtures) {
      const report = validateEventRecord(fixture);
      expect(report.valid, `fixture seq=${fixture.seq.toString()} must be valid (issues: ${JSON.stringify(report.issues)})`).toBe(true);
      expect(assertEventRecord(fixture)).toBe(fixture);
    }
  });

  it("rejects 100% of the 40 malformed fixtures with NAMED codes (severity/confidence/category + every frozen family)", () => {
    const malformed: Array<{ fixture: unknown; code: string; because: string }> = [
      // severity outside 1..5 (6 fixtures)
      { fixture: validRecord({ severity: 0 }), code: "EVT-SEVERITY-RANGE", because: "severity 0" },
      { fixture: validRecord({ severity: 6 }), code: "EVT-SEVERITY-RANGE", because: "severity 6" },
      { fixture: validRecord({ severity: 1.5 }), code: "EVT-SEVERITY-RANGE", because: "fractional severity" },
      { fixture: validRecord({ severity: Number.NaN }), code: "EVT-SEVERITY-RANGE", because: "NaN severity" },
      { fixture: validRecord({ severity: -3 }), code: "EVT-SEVERITY-RANGE", because: "negative severity" },
      { fixture: validRecord({ severity: "3" as unknown as number }), code: "EVT-SEVERITY-RANGE", because: "string severity" },
      // confidence outside 0..1 (5 fixtures)
      { fixture: validRecord({ confidence: -0.01 }), code: "EVT-CONFIDENCE-RANGE", because: "confidence < 0" },
      { fixture: validRecord({ confidence: 1.01 }), code: "EVT-CONFIDENCE-RANGE", because: "confidence > 1" },
      { fixture: validRecord({ confidence: Number.NaN }), code: "EVT-CONFIDENCE-RANGE", because: "NaN confidence" },
      { fixture: validRecord({ confidence: Number.POSITIVE_INFINITY }), code: "EVT-CONFIDENCE-RANGE", because: "Inf confidence" },
      { fixture: validRecord({ confidence: "high" as unknown as number }), code: "EVT-CONFIDENCE-RANGE", because: "string confidence" },
      // unknown category (3 fixtures)
      { fixture: validRecord({ category: "spontaneous" as never }), code: "EVT-CATEGORY-UNKNOWN", because: "invented category" },
      { fixture: validRecord({ category: "" as never }), code: "EVT-CATEGORY-UNKNOWN", because: "empty category" },
      { fixture: validRecord({ category: "State-Change" as never }), code: "EVT-CATEGORY-UNKNOWN", because: "case-mangled category" },
      // scope family (5 fixtures)
      { fixture: validRecord({ scope: "global" as never }), code: "EVT-SCOPE-INVALID", because: "scope as string" },
      { fixture: validRecord({ scope: { level: "continent", entityIds: [] } as never }), code: "EVT-SCOPE-INVALID", because: "unknown scope level" },
      { fixture: validRecord({ scope: { level: "country" } as never }), code: "EVT-SCOPE-INVALID", because: "scope missing entityIds" },
      { fixture: validRecord({ scope: { level: "country", entityIds: [12, 12] } }), code: "EVT-ACTORS-INVALID", because: "duplicate scope id" },
      { fixture: validRecord({ scope: { level: "country", entityIds: [-1] } }), code: "EVT-ACTORS-INVALID", because: "negative scope id" },
      // ordinal + day + duration (5 fixtures)
      { fixture: validRecord({ seq: 0n }), code: "EVT-SEQ-RANGE", because: "seq 0 (reserved)" },
      { fixture: validRecord({ seq: 12 as unknown as bigint }), code: "EVT-SEQ-RANGE", because: "seq as number" },
      { fixture: validRecord({ day: -1 }), code: "EVT-DAY-RANGE", because: "negative day" },
      { fixture: validRecord({ day: 1.5 }), code: "EVT-DAY-RANGE", because: "fractional day" },
      { fixture: validRecord({ durationDays: -7 }), code: "EVT-DURATION-RANGE", because: "negative duration" },
      // actors + refs (6 fixtures)
      { fixture: validRecord({ actors: [5, 5] }), code: "EVT-ACTORS-INVALID", because: "duplicate actor" },
      { fixture: validRecord({ actors: [1.5] }), code: "EVT-ACTORS-INVALID", because: "fractional actor id" },
      { fixture: validRecord({ causeRefs: [] }), code: "EVT-CAUSE-REFS-EMPTY", because: "anti-scripting rule 1: no cause" },
      { fixture: validRecord({ causeRefs: [{ kind: "event", seq: 0n }] }), code: "EVT-CAUSE-REF-INVALID", because: "causeRef seq 0" },
      { fixture: validRecord({ causeRefs: [{ kind: "divine-decree" } as never] }), code: "EVT-CAUSE-REF-INVALID", because: "invented causeRef kind" },
      { fixture: validRecord({ stateSnapshotRefs: [""] }), code: "EVT-STATE-REF-INVALID", because: "empty state ref" },
      // chain + payload + lifecycle + sensitivity (6 fixtures)
      { fixture: validRecord({ chainDepth: 9 }), code: "EVT-CHAIN-DEPTH-RANGE", because: "depth beyond the ceiling" },
      { fixture: validRecord({ chainDepth: -1 }), code: "EVT-CHAIN-DEPTH-RANGE", because: "negative depth" },
      { fixture: validRecord({ chainId: 0n }), code: "EVT-CHAIN-ID-RANGE", because: "chainId 0" },
      { fixture: validRecord({ payloadVersion: 70_000 }), code: "EVT-PAYLOAD-VERSION-RANGE", because: "payloadVersion beyond u16" },
      { fixture: validRecord({ lifecycleState: "deleted" as never }), code: "EVT-LIFECYCLE-UNKNOWN", because: "invented lifecycle state" },
      { fixture: validRecord({ sensitiveFlag: "censored" as never }), code: "EVT-SENSITIVE-UNKNOWN", because: "invented sensitivity state" },
      // shape family (4 fixtures)
      { fixture: null, code: "EVT-RECORD-NOT-OBJECT", because: "null record" },
      { fixture: "event", code: "EVT-RECORD-NOT-OBJECT", because: "string record" },
      { fixture: { ...validRecord(), extra: 1 }, code: "EVT-RECORD-UNKNOWN-FIELD", because: "unknown field" },
      { fixture: { ...validRecord(), category: undefined }, code: "EVT-RECORD-MISSING-FIELD", because: "missing field" },
    ];
    expect(malformed.length).toBe(40);
    for (const { fixture, code, because } of malformed) {
      const report = validateEventRecord(fixture);
      expect(report.valid, `the malformed fixture (${because}) must be invalid`).toBe(false);
      expect(
        report.issues.some((issue) => issue.code === code),
        `the malformed fixture (${because}) reports ${code} (got ${JSON.stringify(report.issues.map((i) => i.code))})`,
      ).toBe(true);
      expect(() => assertEventRecord(fixture)).toThrow();
    }
  });

  it("the canonical serialiser round-trips a valid record exactly (the WBS-036024 contract basis)", () => {
    const record = validRecord({
      causeRefs: [{ kind: "event", seq: 999n }, { kind: "state-field", field: "POL.unrest.pressure[7]" }],
      consequenceRefs: [1001n, 1002n],
    });
    const image = serialiseEventRecord(record);
    const back = deserialiseEventRecord(image);
    expect(serialiseEventRecord(back)).toBe(image); // bit-exact round-trip
    expect(back).toEqual(record);
    // determinism: the same record always serialises to the same string
    expect(serialiseEventRecord(validRecord())).toBe(serialiseEventRecord(validRecord()));
    // a tampered image re-validates: a bad category inside the image rejects
    const tampered = image.replace('"state-change"', '"miracle"');
    expect(() => deserialiseEventRecord(tampered)).toThrow(/EVT-CATEGORY-UNKNOWN/);
  });
});
