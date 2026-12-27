/**
 * @tst-id TC-0060
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035014
 * @tst-wbs WBS-035014
 * @tst-owner KNW
 * @tst-status active
 *
 * Knowledge record schema + store (WBS-035014 acceptance):
 *  - the record type has EXACTLY 5 required fields (the frozen shape);
 *  - 30 of 30 incomplete/malformed fixtures are rejected by the shape
 *    validator (missing fields, extra fields, wrong types);
 *  - 0 raw Date or Math.random references in the knowledge sources
 *    (source-scan of every src/knowledge file + the SAV wiring);
 *  - store basics: validated append, the no-self-record rule (edge case
 *    9), ascending stable ids, latestFor's freshest-wins determinism,
 *    swap-remove with id-reuse refusal, and the restore path's ordering.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  KNOWLEDGE_SOURCE_CLASSES,
  isKnowledgeSourceClass,
  sourceClassCode,
  sourceClassFromCode,
} from "../src/knowledge/records.ts";
import { KNOWLEDGE_RECORD_FIELDS, validateKnowledgeRecord } from "../src/knowledge/validators.ts";
import { KnowledgeStore } from "../src/knowledge/store.ts";

const DAY = 100;

function validRecord(): Record<string, unknown> {
  return {
    estimate: 120_000,
    confidence: [90_000, 160_000],
    timestamp: 80,
    source: { kind: "reconnaissance", ref: 42 },
    delay: 3,
  };
}

describe("TC-0060 knowledge record schema + store (WBS-035014)", () => {
  it("freezes the record shape: exactly 5 fields, 6 source classes", () => {
    expect(KNOWLEDGE_RECORD_FIELDS.length).toBe(5);
    expect(new Set(KNOWLEDGE_RECORD_FIELDS).size).toBe(5);
    expect(KNOWLEDGE_SOURCE_CLASSES.length).toBe(6);
    expect(new Set(KNOWLEDGE_SOURCE_CLASSES).size).toBe(6);
    for (const kind of KNOWLEDGE_SOURCE_CLASSES) {
      expect(isKnowledgeSourceClass(kind)).toBe(true);
      expect(sourceClassFromCode(sourceClassCode(kind))).toBe(kind);
    }
    expect(isKnowledgeSourceClass("rumour")).toBe(false);
    expect(() => sourceClassFromCode(99)).toThrowError(/KNW-SOURCE-CODE/);
    expect(() => sourceClassCode("rumour" as never)).toThrowError(/KNW-SOURCE-CLASS/);
  });

  it("rejects 30 of 30 incomplete/malformed fixtures (exactly-5 shape)", () => {
    const fixtures: Array<[string, unknown]> = [];
    // 5 × missing one mandatory field
    for (const field of KNOWLEDGE_RECORD_FIELDS) {
      const broken = validRecord() as Record<string, unknown>;
      broken[field] = undefined;
      fixtures.push([`missing ${field}`, broken]);
    }
    // 6 × extra unknown field
    for (const extra of ["truth", "groundTruth", "level", "unit", "reliability", "freshness"]) {
      fixtures.push([`extra field ${extra}`, { ...validRecord(), [extra]: 1 }]);
    }
    // 19 × wrong types / wrong shapes
    fixtures.push(
      ["not an object", "nope"],
      ["null", null],
      ["array", [validRecord()]],
      ["estimate as string", { ...validRecord(), estimate: "120k" }],
      ["estimate NaN", { ...validRecord(), estimate: Number.NaN }],
      ["estimate Infinity", { ...validRecord(), estimate: Number.POSITIVE_INFINITY }],
      ["confidence not a pair (1)", { ...validRecord(), confidence: [90_000] }],
      ["confidence not a pair (3)", { ...validRecord(), confidence: [1, 2, 3] }],
      ["confidence not an array", { ...validRecord(), confidence: "wide" }],
      ["confidence low NaN", { ...validRecord(), confidence: [Number.NaN, 10] }],
      ["timestamp float", { ...validRecord(), timestamp: 80.5 }],
      ["timestamp string", { ...validRecord(), timestamp: "80" }],
      ["source not an object", { ...validRecord(), source: "reconnaissance" }],
      ["source kind unknown", { ...validRecord(), source: { kind: "espionage", ref: 1 } }],
      ["source ref negative", { ...validRecord(), source: { kind: "market", ref: -1 } }],
      ["source ref float", { ...validRecord(), source: { kind: "market", ref: 1.5 } }],
      ["source ref missing", { ...validRecord(), source: { kind: "market" } }],
      ["delay float", { ...validRecord(), delay: 2.5 }],
      ["delay string", { ...validRecord(), delay: "3" }],
    );
    expect(fixtures.length).toBe(30);
    for (const [name, fixture] of fixtures) {
      const report = validateKnowledgeRecord(fixture, DAY);
      expect(report.valid, `${name} must be rejected`).toBe(false);
      expect(report.issues.length, `${name} reports named issues`).toBeGreaterThan(0);
    }
  });

  it("carries 0 raw Date or Math.random references in the knowledge sources", () => {
    const dirs = [
      join(import.meta.dirname, "../src/knowledge"),
      join(import.meta.dirname, "../src/save/domains"),
    ];
    let scanned = 0;
    for (const dir of dirs) {
      for (const file of readdirSync(dir)) {
        if (!file.endsWith(".ts")) continue;
        scanned += 1;
        const source = readFileSync(join(dir, file), "utf8");
        expect(source, `${file} must not construct Dates`).not.toMatch(/new\s+Date/);
        expect(source, `${file} must not read the wall clock`).not.toMatch(/Date\.(now|parse|UTC)\s*\(/);
        expect(source, `${file} must not touch Math.random`).not.toMatch(/Math\.random/);
      }
    }
    expect(scanned).toBeGreaterThanOrEqual(11); // 10 knowledge modules + the SAV wiring
  });

  it("store: validated append, ascending ids, no-self-record rule", () => {
    const store = new KnowledgeStore(4); // tiny capacity forces growth
    const id1 = store.addRecord(1, 2, 10, validRecord() as never, DAY);
    const id2 = store.addRecord(1, 3, 10, validRecord() as never, DAY);
    expect(id2).toBe(id1 + 1);
    expect(store.liveCount).toBe(2);
    expect(Array.from(store.liveIds())).toEqual([id1, id2]);
    // edge case 9: own data is owner truth — never a record
    expect(() => store.addRecord(7, 7, 10, validRecord() as never, DAY)).toThrowError(/KNW-SELF-RECORD/);
    // invalid records change nothing (validate first, write second)
    expect(() => store.addRecord(1, 4, 10, { ...validRecord(), delay: -1 } as never, DAY)).toThrowError(
      /KNW-DELAY-NEGATIVE/,
    );
    expect(store.liveCount).toBe(2);
    // key sanity
    expect(() => store.addRecord(-1, 4, 10, validRecord() as never, DAY)).toThrowError(/KNW-KEY-INVALID/);
  });

  it("store: latestFor picks max timestamp, ties by higher id (deterministic)", () => {
    const store = new KnowledgeStore();
    const older = store.addRecord(1, 2, 10, { ...validRecord(), timestamp: 50 } as never, DAY);
    const newer = store.addRecord(1, 2, 10, { ...validRecord(), timestamp: 70 } as never, DAY);
    const sameAge = store.addRecord(1, 2, 10, { ...validRecord(), timestamp: 70 } as never, DAY);
    expect(store.latestFor(1, 2, 10, DAY)).toBe(sameAge); // tie -> higher id
    expect(store.latestFor(1, 2, 99, DAY)).toBeUndefined(); // unknown topic = L0
    // as-of semantics: a view never sees a record from after its day
    expect(store.latestFor(1, 2, 10, 60)).toBe(older);
    expect(store.latestFor(1, 2, 10, 49)).toBeUndefined(); // nothing known yet
    store.remove(newer);
    expect(store.latestFor(1, 2, 10, DAY)).toBe(sameAge);
    store.remove(sameAge);
    expect(store.latestFor(1, 2, 10, DAY)).toBe(older);
    // the day argument itself is validated
    expect(() => store.latestFor(1, 2, 10, -1)).toThrowError(/KNW-DAY-INVALID/);
  });

  it("store: swap-remove keeps rows consistent and ids are never reused", () => {
    const store = new KnowledgeStore();
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) {
      const estimate = 1000 + i;
      ids.push(
        store.addRecord(
          1,
          2 + i,
          10,
          { ...validRecord(), estimate, confidence: [estimate - 10, estimate + 10] } as never,
          DAY,
        ),
      );
    }
    expect(store.remove(ids[1] as number)).toBe(true);
    expect(store.remove(ids[1] as number)).toBe(false); // idempotent for dead ids
    expect(store.liveCount).toBe(4);
    // every surviving row reads back intact (the swap-move kept its columns)
    for (const id of [ids[0]!, ids[2]!, ids[3]!, ids[4]!]) {
      const row = store.rowAt(id as number);
      expect(row, `row ${id} survives the swap-remove`).toBeDefined();
      expect(row?.record.estimate).toBe(1000 + ids.indexOf(id));
    }
    expect(store.rowAt(ids[1] as number)).toBeUndefined();
    // the next id continues monotonically — removed ids are never reissued
    const next = store.addRecord(1, 99, 10, validRecord() as never, DAY);
    expect(next).toBe(ids[4]! + 1);
    expect(next).toBeGreaterThan(ids[1]!);
  });

  it("store: insertRestored keeps original ids and enforces ascending order", () => {
    const store = new KnowledgeStore();
    store.insertRestored(10, 1, 2, 5, validRecord() as never, DAY);
    store.insertRestored(11, 1, 3, 5, validRecord() as never, DAY);
    expect(Array.from(store.liveIds())).toEqual([10, 11]);
    expect(store.nextRecordId).toBe(12);
    // out-of-order restore rejects (ids are never reused, order is ascending)
    expect(() => store.insertRestored(10, 1, 4, 5, validRecord() as never, DAY)).toThrowError(
      /KNW-RESTORE-ORDER/,
    );
    // restored records revalidate: a future timestamp rejects
    expect(() =>
      store.insertRestored(12, 1, 4, 5, { ...validRecord(), timestamp: DAY + 1 } as never, DAY),
    ).toThrowError(/KNW-TIMESTAMP-FUTURE/);
    // clearAll is the factory-fresh reconstruct entry
    store.clearAll();
    expect(store.liveCount).toBe(0);
    expect(store.nextRecordId).toBe(0);
  });
});
