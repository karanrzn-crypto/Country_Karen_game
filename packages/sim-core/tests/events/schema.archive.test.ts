/**
 * @tst-id TC-0087
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036021
 * @tst-wbs WBS-036021
 * @tst-owner EVT
 * @tst-status active
 *
 * The append-only archive (WBS-036021 acceptance): update and delete are
 * rejected in 100% of 20 attempts EACH (there is no such operation — the
 * surface has none, and every mutation attempt through a returned
 * reference throws on the deep-frozen copy while the image stays
 * bit-identical); a duplicate id is rejected in 100% of 20 fixtures; 0
 * records are lost in the 1000-record write test (count + point lookups
 * + the monotonic order all hold).
 */
import { describe, expect, it } from "vitest";
import { ARCHIVE_SOURCE_TYPES, EventArchive } from "../../src/events/schema/archive.ts";
import type { ArchiveEntry } from "../../src/events/schema/archive.ts";
import type { EventRecord } from "../../src/events/schema/event.ts";

function recordAt(seq: number, overrides: Partial<EventRecord> = {}): EventRecord {
  return {
    eventId: 7,
    seq: BigInt(seq),
    day: seq,
    category: "state-change",
    severity: 3,
    scope: { level: "province", entityIds: [12] },
    durationDays: 0,
    actors: [4],
    confidence: 1,
    causeRefs: [{ kind: "state-field", field: "AGR.foodAvailabilityRatio[12]" }],
    consequenceRefs: [],
    stateSnapshotRefs: ["AGR.foodAvailabilityRatio[12]"],
    payload: { ratio: 0.85 },
    payloadVersion: 1,
    lifecycleState: "created",
    sensitiveFlag: "allowed",
    chainId: BigInt(seq),
    chainDepth: 0,
    ...overrides,
  };
}

function entryAt(seq: number, overrides: Partial<ArchiveEntry> = {}): ArchiveEntry {
  return {
    event: recordAt(seq),
    keys: { countryId: 4, provinceId: 12 },
    sourceType: "public",
    ...overrides,
  };
}

describe("TC-0087 the append-only archive (WBS-036021)", () => {
  it("the closed source-type table carries exactly 3 values", () => {
    expect(ARCHIVE_SOURCE_TYPES).toEqual(["public", "official", "estimate"]);
  });

  it("rejects 100% of 20 update attempts — no update operation exists and every write path throws with the image unchanged", () => {
    const archive = new EventArchive();
    archive.append(entryAt(1));
    archive.append(entryAt(2));
    const imageBefore = archive.image();
    // mutable-shape casts: the attempts are DELIBERATELY illegal writes, so
    // they go through untyped handles (the runtime throw is the behaviour
    // under test — the frozen copy refuses the write)
    const mut = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;
    const mutArr = (value: unknown): unknown[] => value as unknown[];
    // 20 different update attempts, all of which must fail:
    const attempts: Array<() => void> = [
      () => {
        mut(mut(archive.entryAt(0)).event).severity = 5;
      },
      () => {
        mut(mut(archive.entryAt(0)).keys).countryId = 99;
      },
      () => {
        mut(archive.entryAt(1)).sourceType = "official";
      },
      () => {
        mut(mut(mut(archive.entryAt(0)).event).payload).ratio = 0.1;
      },
      () => {
        mutArr(mut(mut(archive.entries()[0]).event).actors).push(5);
      },
      () => {
        mut(archive.entries()).length = 0;
      },
      () => {
        mutArr(archive.entries())[0] = entryAt(999);
      },
      () => {
        delete mut(mut(archive.entryAt(0)).event).day;
      },
      () => {
        mutArr(mut(mut(mut(archive.entryAt(0)).event).scope).entityIds)[0] = 77;
      },
      () => {
        mutArr(mut(mut(archive.entryAt(0)).event).causeRefs).push({ kind: "event", seq: 1n });
      },
      () => {
        mut(mut(archive.entryBySeq(2n)).event).day = 0;
      },
      () => {
        mut(mut(archive.entryAt(1)).event).chainDepth = 8;
      },
      () => {
        mut(mut(archive.entryAt(0)).keys).topicTag = "rewritten";
      },
      () => {
        mut(mut(archive.entryAt(0)).event).seq = 42n;
      },
      () => {
        mut(mut(archive.entryAt(1)).event).confidence = 0;
      },
      () => {
        mutArr(mut(mut(archive.entryAt(0)).event).stateSnapshotRefs)[0] = "TAMPERED";
      },
      () => {
        mutArr(mut(mut(archive.entryAt(1)).event).consequenceRefs).push(50n);
      },
      () => {
        mut(mut(archive.entryAt(0)).event).payload = null;
      },
      () => {
        mut(mut(archive.entryAt(1)).keys).warId = 3;
      },
      () => {
        mut(mut(archive.entryAt(0)).event).lifecycleState = "archived";
      },
    ];
    expect(attempts.length).toBe(20);
    for (const attempt of attempts) {
      expect(attempt, "a write through any returned reference throws on the frozen copy").toThrow();
      expect(archive.count).toBe(2);
      expect(archive.image()).toBe(imageBefore); // the archive image is bit-identical
    }
    // the update operation does not exist on the surface at all
    const methods = Object.getOwnPropertyNames(EventArchive.prototype).filter((m) => m !== "constructor");
    expect(methods.sort()).toEqual(["append", "count", "entries", "entryAt", "entryBySeq", "image", "lastSeq"].sort());
    expect(methods.includes("update")).toBe(false);
  });

  it("rejects 100% of 20 delete attempts — no delete operation exists and structural removal throws", () => {
    const archive = new EventArchive();
    for (let seq = 1; seq <= 20; seq += 1) {
      archive.append(entryAt(seq));
    }
    const imageBefore = archive.image();
    const attempts: Array<() => unknown> = [];
    const mut = (value: unknown): Record<string, unknown> => value as Record<string, unknown>;
    for (let i = 0; i < 20; i += 1) {
      const idx = i;
      attempts.push(() => delete mut(archive.entries())[String(idx)]);
    }
    for (const attempt of attempts) {
      expect(attempt, "structural deletion on the frozen array throws").toThrow();
      expect(archive.count).toBe(20);
      expect(archive.image()).toBe(imageBefore);
    }
    expect(Object.getOwnPropertyNames(EventArchive.prototype).includes("delete")).toBe(false);
    expect(Object.getOwnPropertyNames(EventArchive.prototype).includes("remove")).toBe(false);
  });

  it("rejects 100% of 20 duplicate-id fixtures with the named EVT-ARCHIVE-DUPLICATE-SEQ error", () => {
    const archive = new EventArchive();
    for (let seq = 1; seq <= 20; seq += 1) {
      archive.append(entryAt(seq));
    }
    for (let seq = 1; seq <= 20; seq += 1) {
      // the same seq with a different body is STILL a duplicate id
      const duplicate = entryAt(seq, { sourceType: "estimate", keys: { countryId: 9 } });
      expect(() => archive.append(duplicate), `duplicate seq ${seq} rejects`).toThrow(/EVT-ARCHIVE-DUPLICATE-SEQ/);
    }
    expect(archive.count).toBe(20);
  });

  it("loses 0 records in the 1000-record write test (count, point lookups and the monotonic order all hold)", () => {
    const archive = new EventArchive();
    for (let seq = 1; seq <= 1000; seq += 1) {
      archive.append(entryAt(seq, { keys: { countryId: seq % 7 } }));
    }
    expect(archive.count).toBe(1000);
    for (let seq = 1; seq <= 1000; seq += 1) {
      const found = archive.entryBySeq(BigInt(seq));
      expect(found, `record seq=${seq} is present`).toBeDefined();
      expect((found as ArchiveEntry).event.seq).toBe(BigInt(seq));
      expect((found as ArchiveEntry).keys.countryId).toBe(seq % 7);
    }
    for (let i = 0; i < 1000; i += 1) {
      expect((archive.entryAt(i) as ArchiveEntry).event.seq).toBe(BigInt(i + 1)); // append order
    }
    expect(archive.lastSeq()).toBe(1000n);
    expect(archive.entryBySeq(0n)).toBeUndefined();
    expect(archive.entryBySeq(1001n)).toBeUndefined();
    // out-of-order append refuses (the allocation order IS the archive order)
    expect(() => archive.append(entryAt(500))).toThrow(/EVT-ARCHIVE-DUPLICATE-SEQ|EVT-ARCHIVE-SEQ-ORDER/);
    expect(archive.append(entryAt(2000))).toBe(2000n); // in-order append still lands
  });

  it("validates the entry shape and the correction contract with named errors", () => {
    const archive = new EventArchive();
    archive.append(entryAt(1));
    expect(() => archive.append(null)).toThrow(/EVT-ARCHIVE-NOT-OBJECT/);
    expect(() => archive.append({ ...entryAt(2), extra: true })).toThrow(/EVT-ARCHIVE-UNKNOWN-FIELD/);
    expect(() => archive.append({ event: recordAt(2) })).toThrow(/EVT-ARCHIVE-MISSING-FIELD/); // no keys, no sourceType
    expect(() => archive.append(entryAt(2, { sourceType: "leak" as never }))).toThrow(/EVT-ARCHIVE-SOURCE-TYPE/);
    expect(() => archive.append(entryAt(2, { keys: { solarSystemId: 1 } as never }))).toThrow(/EVT-ARCHIVE-KEYS/);
    expect(() => archive.append(entryAt(2, { keys: { countryId: -1 } }))).toThrow(/EVT-ARCHIVE-KEYS/);
    // a correction must reference an EXISTING EARLIER record
    expect(() => archive.append(entryAt(2, { correctionOf: 999n }))).toThrow(/EVT-ARCHIVE-CORRECTION-OF/);
    expect(() => archive.append(entryAt(2, { correctionOf: 2n }))).toThrow(/EVT-ARCHIVE-CORRECTION-OF/); // itself
    const corrected = archive.append(entryAt(2, { correctionOf: 1n })); // valid correction
    expect(corrected).toBe(2n);
    // a record that fails its own validator rejects through the ONE path
    expect(() => archive.append(entryAt(3, { event: recordAt(3, { severity: 9 }) }))).toThrow(/EVT-SEVERITY-RANGE/);
    expect(archive.count).toBe(2);
    // the stored entry is a structural copy: later mutation of the INPUT never reaches the archive
    const input = entryAt(3);
    archive.append(input);
    (input.event as unknown as Record<string, unknown>).severity = 5; // the CALLER's object — mutable, but its stored copy is not
    expect(archive.entryBySeq(3n)?.event.severity).toBe(3);
  });
});
