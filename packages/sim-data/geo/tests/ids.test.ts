/**
 * @tst-id TC-0415
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-008017
 * @tst-wbs WBS-008017
 * @tst-owner GEO
 * @tst-status active
 *
 * Stable ID allocation and mapping records (WBS-008017 acceptance):
 *
 *  - the FROZEN numeric format (ASM-GEO-02, frozen by this task):
 *    per-namespace monotonic uint32 counters from 1, country ISO seeding
 *    in 1..999 + reserved block from 1_000_000, display labels
 *    C-/P-/S- + 6 zero-padded digits, parse round trip;
 *  - the GEO.007 never-recycle rule: retired ids keep their gravestones,
 *    every reuse path (re-seed, re-issue) is refused with a typed error,
 *    double retirement and retiring unknown ids are refused;
 *  - range and exhaustion: id 0 and > uint32 refused, counter ceiling
 *    refuses with GEO-ID-EXHAUSTED;
 *  - the mapping-record writer validates the three event shapes (split
 *    share weights sum to 1 within 1e-9, merge is disjoint and
 *    single-successor, transfer keeps the id), assigns monotonic
 *    mappingIds from 1 and stores deep-frozen append-only records;
 *  - checkMappingConsistency detects a recycled id on a later successor
 *    side and disordered mappingIds;
 *  - serialization round trip and byte-determinism of the same call
 *    sequence (no clock, no entropy).
 */
import { describe, expect, it } from "vitest";
import {
  COUNTRY_ISO_MAX,
  COUNTRY_RESERVED_BASE,
  IdAllocator,
  MappingRecordWriter,
  MAX_ID,
  checkMappingConsistency,
  formatStableId,
  parseStableId,
  type MappingRecord,
} from "../src/ids.ts";

describe("TC-0415 stable ID allocation and mapping records (WBS-008017)", () => {
  it("allocates monotonic uint32 ids per independent namespace from 1", () => {
    const a = new IdAllocator();
    expect(a.nextId("province")).toEqual({ ok: true, value: 1 });
    expect(a.nextId("province")).toEqual({ ok: true, value: 2 });
    expect(a.nextId("settlement")).toEqual({ ok: true, value: 1 });
    expect(a.nextId("settlement")).toEqual({ ok: true, value: 2 });
    // the country counter starts in the reserved block
    expect(a.nextId("country")).toEqual({ ok: true, value: COUNTRY_RESERVED_BASE });
    expect(a.stats().live).toEqual({ country: 1, province: 2, settlement: 2 });
  });

  it("refuses unknown namespaces with the typed error", () => {
    const a = new IdAllocator();
    const r = a.nextId("galaxy" as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("GEO-ID-NAMESPACE-UNKNOWN");
  });

  it("formats and parses the frozen label C-/P-/S- + 6 digits", () => {
    expect(formatStableId("province", 4501)).toBe("P-004501");
    expect(formatStableId("country", 4)).toBe("C-000004");
    expect(formatStableId("settlement", 123)).toBe("S-000123");
    expect(parseStableId("P-004501")).toEqual({ ok: true, value: { namespace: "province", id: 4501 } });
    expect(parseStableId("C-000004")).toEqual({ ok: true, value: { namespace: "country", id: 4 } });
    expect(parseStableId("S-000123")).toEqual({ ok: true, value: { namespace: "settlement", id: 123 } });
    for (const bad of ["X-000001", "P-0", "P-0000000abc", "P-000000", "P-4294967296"]) {
      expect(parseStableId(bad).ok, bad).toBe(false);
    }
  });

  it("enforces the GEO.007 never-recycle rule on every reuse path", () => {
    const a = new IdAllocator();
    expect(a.nextId("province")).toEqual({ ok: true, value: 1 });
    expect(a.nextId("province")).toEqual({ ok: true, value: 2 });
    expect(a.retire("province", 1)).toEqual({ ok: true, value: true });
    expect(a.isRetired("province", 1)).toBe(true);
    expect(a.isLive("province", 1)).toBe(false);
    // the counter moves forward — id 1 can never come back
    expect(a.nextId("province")).toEqual({ ok: true, value: 3 });
    // double retirement refused
    const again = a.retire("province", 1);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe("GEO-ID-UNKNOWN");
    // retiring an unknown id refused
    const unknown = a.retire("province", 999);
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe("GEO-ID-UNKNOWN");
    // re-seeding a retired country code refused (never-recycle)
    const b = new IdAllocator();
    expect(b.seedCountryIso(364)).toEqual({ ok: true, value: 364 }); // Iran
    expect(b.retire("country", 364)).toEqual({ ok: true, value: true });
    const reseed = b.seedCountryIso(364);
    expect(reseed.ok).toBe(false);
    if (!reseed.ok) expect(reseed.error.code).toBe("GEO-ID-REUSE-REFUSED");
    expect(b.stats().retired.province).toBe(0);
    expect(b.stats().retired.country).toBe(1);
  });

  it("seeds country ISO codes in 1..999 and refuses out-of-block codes", () => {
    const a = new IdAllocator();
    expect(a.seedCountryIso(4)).toEqual({ ok: true, value: 4 }); // Afghanistan
    expect(a.seedCountryIso(392)).toEqual({ ok: true, value: 392 }); // Japan
    expect(a.seedCountryIso(840)).toEqual({ ok: true, value: 840 }); // USA
    // duplicate seed refused
    const dup = a.seedCountryIso(392);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("GEO-ID-REUSE-REFUSED");
    // out of the ISO block
    for (const bad of [0, 1000, 1.5, -1]) {
      const r = a.seedCountryIso(bad);
      expect(r.ok, String(bad)).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-ID-OUT-OF-RANGE");
    }
    expect(COUNTRY_ISO_MAX).toBe(999);
    expect(a.stats().countryIsoSeeds).toBe(3);
    expect(a.stats().live.country).toBe(3);
  });

  it("refuses id 0 / beyond uint32 and the exhausted counter", () => {
    const a = IdAllocator.fromJSON({
      nextCounter: { country: COUNTRY_RESERVED_BASE, province: MAX_ID + 1, settlement: 1 },
      countryIsoSeeds: [],
      retired: { country: [], province: [], settlement: [] },
      live: { country: [], province: [], settlement: [] },
    });
    const r = a.nextId("province");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("GEO-ID-EXHAUSTED");
    const retireZero = a.retire("province", 0);
    expect(retireZero.ok).toBe(false);
    if (!retireZero.ok) expect(retireZero.error.code).toBe("GEO-ID-OUT-OF-RANGE");
  });

  it("validates and stores split records with share weights summing to 1", () => {
    const w = new MappingRecordWriter();
    const r = w.append({
      gameDay: 120,
      eventRef: 9001,
      eventType: "split",
      predecessorIds: [312],
      successorIds: [4501, 4502],
      shareWeights: [0.62, 0.38],
      note: "spec walkthrough example",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.mappingId).toBe(1);
      expect(r.value.shareWeights).toEqual([0.62, 0.38]);
    }
    // wrong successor count
    expect(w.append({ gameDay: 1, eventRef: 1, eventType: "split", predecessorIds: [1], successorIds: [2], shareWeights: [1], note: "" }).ok).toBe(false);
    // weights length mismatch
    expect(w.append({ gameDay: 1, eventRef: 1, eventType: "split", predecessorIds: [1], successorIds: [2, 3], shareWeights: [0.5], note: "" }).ok).toBe(false);
    // sum deviation beyond 1e-9
    expect(w.append({ gameDay: 1, eventRef: 1, eventType: "split", predecessorIds: [1], successorIds: [2, 3], shareWeights: [0.6, 0.4 + 1e-6], note: "" }).ok).toBe(false);
    // non-positive weight
    expect(w.append({ gameDay: 1, eventRef: 1, eventType: "split", predecessorIds: [1], successorIds: [2, 3], shareWeights: [1.5, -0.5], note: "" }).ok).toBe(false);
    // parent id reused as successor
    const self = w.append({ gameDay: 1, eventRef: 1, eventType: "split", predecessorIds: [1], successorIds: [1, 2], shareWeights: [0.5, 0.5], note: "" });
    expect(self.ok).toBe(false);
    if (!self.ok) expect(self.error.code).toBe("GEO-MAPPING-ID-INVALID");
  });

  it("validates merge (absorption and balanced) and transfer records", () => {
    const w = new MappingRecordWriter();
    // absorption: the absorbed province retires into the absorber
    expect(w.append({ gameDay: 10, eventRef: 100, eventType: "merge", predecessorIds: [208], successorIds: [207], note: "absorption" }).ok).toBe(true);
    // balanced: both retire into a new id
    expect(w.append({ gameDay: 11, eventRef: 101, eventType: "merge", predecessorIds: [208, 209], successorIds: [4503], note: "balanced" }).ok).toBe(true);
    // two successors refused
    expect(w.append({ gameDay: 12, eventRef: 102, eventType: "merge", predecessorIds: [1], successorIds: [2, 3], note: "" }).ok).toBe(false);
    // successor also on the predecessor side refused
    expect(w.append({ gameDay: 12, eventRef: 103, eventType: "merge", predecessorIds: [1, 2], successorIds: [2], note: "" }).ok).toBe(false);
    // merge with share weights refused (split-only field)
    expect(w.append({ gameDay: 12, eventRef: 104, eventType: "merge", predecessorIds: [1], successorIds: [2], shareWeights: [1], note: "" }).ok).toBe(false);
    // transfer keeps the id
    const t = w.append({ gameDay: 20, eventRef: 200, eventType: "transfer", predecessorIds: [1766], successorIds: [1766], note: "sovereignty change only" });
    expect(t.ok).toBe(true);
    // transfer with a changed id refused
    const t2 = w.append({ gameDay: 20, eventRef: 201, eventType: "transfer", predecessorIds: [1766], successorIds: [1767], note: "" });
    expect(t2.ok).toBe(false);
    if (!t2.ok) expect(t2.error.code).toBe("GEO-MAPPING-ID-INVALID");
    // invalid gameDay / eventRef / eventType
    expect(w.append({ gameDay: -1, eventRef: 1, eventType: "transfer", predecessorIds: [1], successorIds: [1], note: "" }).ok).toBe(false);
    expect(w.append({ gameDay: 1, eventRef: 1.5, eventType: "transfer", predecessorIds: [1], successorIds: [1], note: "" }).ok).toBe(false);
    const badType = w.append({ gameDay: 1, eventRef: 1, eventType: "annex" as never, predecessorIds: [1], successorIds: [1], note: "" });
    expect(badType.ok).toBe(false);
    if (!badType.ok) expect(badType.error.code).toBe("GEO-MAPPING-EVENT-TYPE-UNKNOWN");
    // empty id arrays refused
    expect(w.append({ gameDay: 1, eventRef: 1, eventType: "merge", predecessorIds: [], successorIds: [1], note: "" }).ok).toBe(false);
    // duplicate ids inside one array refused
    expect(w.append({ gameDay: 1, eventRef: 1, eventType: "merge", predecessorIds: [2, 2], successorIds: [1], note: "" }).ok).toBe(false);
  });

  it("assigns monotonic mappingIds and keeps records frozen and append-only", () => {
    const w = new MappingRecordWriter();
    for (let i = 0; i < 3; i++) {
      w.append({ gameDay: i, eventRef: i, eventType: "transfer", predecessorIds: [i + 1], successorIds: [i + 1], note: "" });
    }
    expect(w.length).toBe(3);
    expect(w.allRecords().map((r) => r.mappingId)).toEqual([1, 2, 3]);
    expect(w.recordAt(1)?.mappingId).toBe(2);
    // stored records are frozen: mutation attempts throw in strict mode
    const rec = w.recordAt(0) as MappingRecord;
    expect(() => {
      rec.predecessorIds.push(99);
    }).toThrow();
    expect(() => {
      (rec as unknown as { mappingId: number }).mappingId = 77;
    }).toThrow();
    expect(rec.predecessorIds).toEqual([1]);
  });

  it("checkMappingConsistency catches recycling and disordered mappingIds", () => {
    const w = new MappingRecordWriter();
    // clean history: parent 312 splits into 4501/4502; later 4501 absorbs 4502
    w.append({ gameDay: 1, eventRef: 1, eventType: "split", predecessorIds: [312], successorIds: [4501, 4502], shareWeights: [0.62, 0.38], note: "" });
    w.append({ gameDay: 2, eventRef: 2, eventType: "merge", predecessorIds: [4502], successorIds: [4501], note: "" });
    expect(checkMappingConsistency(w.allRecords())).toEqual([]);
    // recycling: retired 312 reappears on a later successor side
    const bad = new MappingRecordWriter();
    bad.append({ gameDay: 1, eventRef: 1, eventType: "split", predecessorIds: [312], successorIds: [4501, 4502], shareWeights: [0.62, 0.38], note: "" });
    const recycled = bad.append({ gameDay: 2, eventRef: 2, eventType: "merge", predecessorIds: [4501], successorIds: [312], note: "recycled id" });
    expect(recycled.ok).toBe(true); // record-shape valid; the HISTORY check catches it
    const violations = checkMappingConsistency(bad.allRecords());
    expect(violations.length).toBe(1);
    expect(violations[0]!.code).toBe("GEO-MAPPING-RECYCLE");
    // disordered mappingIds
    expect(
      checkMappingConsistency([
        { mappingId: 2, gameDay: 1, eventRef: 1, eventType: "transfer", predecessorIds: [1], successorIds: [1], shareWeights: [], note: "" },
        { mappingId: 1, gameDay: 1, eventRef: 1, eventType: "transfer", predecessorIds: [2], successorIds: [2], shareWeights: [], note: "" },
      ]).map((v) => v.code),
    ).toEqual(["GEO-MAPPING-ID-ORDER"]);
  });

  it("round-trips allocator and writer state and stays byte-deterministic", () => {
    const run = () => {
      const a = new IdAllocator();
      a.seedCountryIso(364);
      a.nextId("country");
      const firstProvince = a.nextId("province");
      const secondProvince = a.nextId("province");
      if (!firstProvince.ok || !secondProvince.ok) throw new Error("allocation failed");
      a.retire("province", firstProvince.value);
      const w = new MappingRecordWriter();
      w.append({ gameDay: 5, eventRef: 42, eventType: "split", predecessorIds: [firstProvince.value], successorIds: [900, 901], shareWeights: [0.5, 0.5], note: "determinism" });
      w.append({ gameDay: 6, eventRef: 43, eventType: "transfer", predecessorIds: [secondProvince.value], successorIds: [secondProvince.value], note: "" });
      return JSON.stringify({ a: a.toJSON(), w: w.toJSON() });
    };
    const first = run();
    const second = run();
    expect(first).toBe(second);
    // restore and continue identically
    const a = new IdAllocator();
    a.nextId("province");
    a.nextId("province");
    const restored = IdAllocator.fromJSON(a.toJSON());
    expect(restored.nextId("province")).toEqual({ ok: true, value: 3 });
    const w = new MappingRecordWriter();
    w.append({ gameDay: 1, eventRef: 1, eventType: "transfer", predecessorIds: [7], successorIds: [7], note: "" });
    const w2 = MappingRecordWriter.fromJSON(JSON.parse(JSON.stringify(w.toJSON())));
    const next = w2.append({ gameDay: 2, eventRef: 2, eventType: "transfer", predecessorIds: [8], successorIds: [8], note: "" });
    expect(next.ok).toBe(true);
    if (next.ok) expect(next.value.mappingId).toBe(2);
    expect(w2.length).toBe(2);
  });
});
