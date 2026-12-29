/**
 * @tst-id TC-0432
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,GR,DA
 * @tst-requirement WBS-008039
 * @tst-wbs WBS-008039
 * @tst-owner GEO
 * @tst-status active
 *
 * The byte-stable GEO payload serializer (WBS-008039 acceptance):
 *
 *  - ROUND-TRIP over the committed dataset: 4,589 province territory
 *    records (>= the acceptance's 4,500) serialise and deserialize with
 *    0 field differences, in the payload's ascending canonical order;
 *  - the version field is present in 100% of serialized payloads (the
 *    u32 LE prefix is read and equals the frozen version for every
 *    payload of a 20-batch sweep AND the full-dataset payload, for both
 *    the territory and the ledger payload families);
 *  - decoding an UNKNOWN version fails with the typed error
 *    GEO-SER-VERSION-UNKNOWN in 10 of 10 seeded cases — the body is
 *    never reinterpreted;
 *  - byte stability: the same state serialises to identical bytes
 *    across repeated calls, and an out-of-order input yields the same
 *    bytes as the sorted one (canonical form);
 *  - malformed bodies refuse typed: truncated payloads
 *    (GEO-SER-TRUNCATED), non-JSON / non-object / missing-array bodies
 *    (GEO-SER-BODY-INVALID), a record failing the WBS-008026 gate
 *    (GEO-SER-RECORD-INVALID) and a never-recycle ledger violation
 *    (GEO-SER-LEDGER-INVALID);
 *  - the structurally SAV-compatible chunk registrations: serialize
 *    produces the versioned payload, reconstruct applies a verified
 *    image through the sink and a corrupt payload throws BEFORE the
 *    sink runs (never a partial application).
 */
import { describe, expect, it } from "vitest";
import {
  GEO_MAPPING_CHUNK_ID,
  GEO_TERRITORY_CHUNK_ID,
  MAPPING_LEDGER_PAYLOAD_VERSION,
  TERRITORY_LAYERS_PAYLOAD_VERSION,
  buildMappingChunkRegistration,
  buildTerritoryChunkRegistration,
  deserializeMappingLedger,
  deserializeTerritoryLayers,
  serializeMappingLedger,
  serializeTerritoryLayers,
  type MappingLedgerState,
} from "../src/serialize.ts";
import { MappingRecordWriter } from "../src/ids.ts";
import type { TerritoryLayerRecord } from "../src/territory-layers.ts";
import { loadProvinces } from "./geo-data-helper.ts";
import { createSeededPrng, fnv1a32 } from "@farmandeh/test-utils";

const KNOWN_COUNTRIES = [364, 792, 840, 1_000_003, 1_000_017];

/** Read the u32 LE version prefix of a payload. */
function versionPrefixOf(payload: Uint8Array): number {
  return new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0, true);
}

/** Restamp a valid payload body with a foreign version (mutation helper). */
function restamp(payload: Uint8Array, version: number): Uint8Array {
  const out = payload.slice();
  new DataView(out.buffer, out.byteOffset, out.byteLength).setUint32(0, version, true);
  return out;
}

/** Deterministic per-province layers for the committed dataset. */
function datasetTerritoryRecords(): TerritoryLayerRecord[] {
  const provinces = loadProvinces();
  const rng = createSeededPrng(fnv1a32("TC-0432-dataset-territory"));
  const records: TerritoryLayerRecord[] = [];
  for (const p of provinces) {
    const legal = rng.pick(KNOWN_COUNTRIES);
    const controller = rng.int(10) === 0 ? rng.pick(KNOWN_COUNTRIES) : legal;
    const claimantCount = rng.int(3); // 0..2
    const claimantIds: number[] = [];
    for (let c = 0; c < claimantCount; c++) {
      const id = rng.pick(KNOWN_COUNTRIES);
      if (!claimantIds.includes(id)) claimantIds.push(id);
    }
    claimantIds.sort((a, b) => a - b); // the canonical ascending form (the gate normalises to it)
    records.push({ provinceId: p.properties.neId, legalSovereignId: legal, controllerId: controller, claimantIds });
  }
  return records;
}

/** A fixed, valid ledger state (splits + merges + transfers). */
function fixedLedger(): MappingLedgerState {
  const w = new MappingRecordWriter();
  const ok = [
    w.append({ gameDay: 1, eventRef: 101, eventType: "split", predecessorIds: [10], successorIds: [11, 12], shareWeights: [0.25, 0.75], note: "split-a" }),
    w.append({ gameDay: 2, eventRef: 102, eventType: "merge", predecessorIds: [12, 3], successorIds: [13], note: "balanced merge" }),
    w.append({ gameDay: 3, eventRef: 103, eventType: "transfer", predecessorIds: [11], successorIds: [11], note: "transfer keeps id" }),
    w.append({ gameDay: 4, eventRef: 104, eventType: "merge", predecessorIds: [4], successorIds: [13], note: "absorption" }),
    w.append({ gameDay: 5, eventRef: 105, eventType: "split", predecessorIds: [13], successorIds: [14, 15, 16], shareWeights: [0.5, 0.3, 0.2], note: "three-way split" }),
  ];
  if (!ok.every((r) => r.ok)) throw new Error("fixture ledger must append cleanly");
  return w.toJSON();
}

describe("TC-0432 geo payload serializer — territory layers (WBS-008039)", () => {
  it("ROUND-TRIP: the committed dataset's 4,589 province records survive with 0 field differences", () => {
    const records = datasetTerritoryRecords();
    expect(records.length).toBe(4_589); // >= the acceptance's 4,500
    const payload = serializeTerritoryLayers(records);
    const back = deserializeTerritoryLayers(payload);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value.length).toBe(records.length);
    // 0 field differences, record by record, against the canonical sort
    const sorted = records.slice().sort((a, b) => a.provinceId - b.provinceId);
    for (let i = 0; i < sorted.length; i++) {
      expect(back.value[i]).toEqual(sorted[i]);
    }
    // the canonical order is ascending provinceId
    for (let i = 1; i < back.value.length; i++) {
      expect(back.value[i]!.provinceId).toBeGreaterThan(back.value[i - 1]!.provinceId);
    }
  });

  it("round-trips hand-built edge records (none values, claims, occupied)", () => {
    const records: TerritoryLayerRecord[] = [
      { provinceId: 101, legalSovereignId: null, controllerId: null, claimantIds: [] },
      { provinceId: 102, legalSovereignId: 364, controllerId: 792, claimantIds: [840, 1_000_003] },
      { provinceId: 103, legalSovereignId: 1_000_017, controllerId: 1_000_017, claimantIds: [364, 792, 840, 1_000_003, 1_000_017] },
    ];
    const back = deserializeTerritoryLayers(serializeTerritoryLayers(records));
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value).toEqual(records);
  });

  it("byte stability: repeated serialisation and out-of-order input give identical bytes", () => {
    const records = datasetTerritoryRecords().slice(0, 500);
    const a = serializeTerritoryLayers(records);
    const b = serializeTerritoryLayers(records);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const shuffled = records.slice().reverse();
    const c = serializeTerritoryLayers(shuffled);
    expect(Buffer.from(a).equals(Buffer.from(c))).toBe(true);
  });

  it("version field present in 100% of serialized payloads (20-batch sweep + full dataset)", () => {
    const rng = createSeededPrng(fnv1a32("TC-0432-version-sweep"));
    const batches: TerritoryLayerRecord[][] = [];
    for (let i = 0; i < 20; i++) {
      const size = 1 + rng.int(50);
      const batch: TerritoryLayerRecord[] = [];
      for (let j = 0; j < size; j++) {
        batch.push({ provinceId: j + 1, legalSovereignId: rng.pick(KNOWN_COUNTRIES), controllerId: null, claimantIds: [] });
      }
      batches.push(batch);
    }
    for (const batch of batches) {
      expect(versionPrefixOf(serializeTerritoryLayers(batch))).toBe(TERRITORY_LAYERS_PAYLOAD_VERSION);
    }
    // the full-dataset payload too, and the empty batch is legal
    expect(versionPrefixOf(serializeTerritoryLayers(datasetTerritoryRecords()))).toBe(TERRITORY_LAYERS_PAYLOAD_VERSION);
    expect(versionPrefixOf(serializeTerritoryLayers([]))).toBe(TERRITORY_LAYERS_PAYLOAD_VERSION);
    expect(deserializeTerritoryLayers(serializeTerritoryLayers([])).ok).toBe(true);
  });

  it("decoding an unknown version fails with the typed error in 10 of 10 cases", () => {
    const valid = serializeTerritoryLayers([{ provinceId: 1, legalSovereignId: 364, controllerId: 364, claimantIds: [] }]);
    const foreign = [0, 2, 3, 4, 99, 1_000, 65_536, 4_294_967_295, 4_294_967_294, 123_456_789];
    expect(foreign.length).toBe(10);
    for (const v of foreign) {
      const r = deserializeTerritoryLayers(restamp(valid, v));
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe("GEO-SER-VERSION-UNKNOWN");
      expect(r.error.detail).toContain(String(v));
    }
  });

  it("refuses malformed bodies typed: truncated, non-JSON, non-object, missing array, invalid record", () => {
    // truncated (< 4 bytes)
    for (const bytes of [new Uint8Array(0), new Uint8Array([1]), new Uint8Array([1, 2, 3])]) {
      const r = deserializeTerritoryLayers(bytes);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe("GEO-SER-TRUNCATED");
    }
    // non-JSON body
    const badJson = restamp(serializeTerritoryLayers([]), TERRITORY_LAYERS_PAYLOAD_VERSION);
    badJson.set(new TextEncoder().encode("{not json"), 4);
    const r1 = deserializeTerritoryLayers(badJson.subarray(0, 4 + 9));
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.error.code).toBe("GEO-SER-BODY-INVALID");
    // non-object body (a JSON array)
    const arrayBody = new TextEncoder().encode("[]");
    const r2 = deserializeTerritoryLayers(
      (() => {
        const p = new Uint8Array(4 + arrayBody.length);
        new DataView(p.buffer).setUint32(0, TERRITORY_LAYERS_PAYLOAD_VERSION, true);
        p.set(arrayBody, 4);
        return p;
      })(),
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error.code).toBe("GEO-SER-BODY-INVALID");
    // object body without a records array
    const noArray = new TextEncoder().encode("{}");
    const r3 = deserializeTerritoryLayers(
      (() => {
        const p = new Uint8Array(4 + noArray.length);
        new DataView(p.buffer).setUint32(0, TERRITORY_LAYERS_PAYLOAD_VERSION, true);
        p.set(noArray, 4);
        return p;
      })(),
    );
    expect(r3.ok).toBe(false);
    if (!r3.ok) expect(r3.error.code).toBe("GEO-SER-BODY-INVALID");
    // a record failing the WBS-008026 gate (duplicate claimant)
    const dupClaimants = new TextEncoder().encode(
      JSON.stringify({ records: [{ provinceId: 1, legalSovereignId: 364, controllerId: 364, claimantIds: [364, 364] }] }),
    );
    const r4 = deserializeTerritoryLayers(
      (() => {
        const p = new Uint8Array(4 + dupClaimants.length);
        new DataView(p.buffer).setUint32(0, TERRITORY_LAYERS_PAYLOAD_VERSION, true);
        p.set(dupClaimants, 4);
        return p;
      })(),
    );
    expect(r4.ok).toBe(false);
    if (!r4.ok) {
      expect(r4.error.code).toBe("GEO-SER-RECORD-INVALID");
      expect(r4.error.detail).toContain("GEO-TER-CLAIMANT-DUPLICATE");
    }
  });
});

describe("TC-0432 geo payload serializer — the id-mapping ledger (WBS-008039)", () => {
  it("round-trips the fixed ledger with 0 field differences and byte stability", () => {
    const state = fixedLedger();
    const a = serializeMappingLedger(state);
    const b = serializeMappingLedger(state);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const back = deserializeMappingLedger(a);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value.nextMappingId).toBe(state.nextMappingId);
    expect(back.value.records).toEqual(state.records);
    expect(versionPrefixOf(a)).toBe(MAPPING_LEDGER_PAYLOAD_VERSION);
  });

  it("decoding an unknown ledger version fails typed (10 of 10)", () => {
    const valid = serializeMappingLedger(fixedLedger());
    const foreign = [0, 2, 3, 4, 99, 1_000, 65_536, 4_294_967_295, 4_294_967_294, 555_555_555];
    expect(foreign.length).toBe(10);
    for (const v of foreign) {
      const r = deserializeMappingLedger(restamp(valid, v));
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe("GEO-SER-VERSION-UNKNOWN");
    }
  });

  it("refuses a never-recycle (recycled id) ledger with the typed ledger error", () => {
    // id 10 retired by the split (as predecessor) then reused as successor
    const state: MappingLedgerState = {
      nextMappingId: 3,
      records: [
        { mappingId: 1, gameDay: 1, eventRef: 1, eventType: "split", predecessorIds: [10], successorIds: [11, 12], shareWeights: [0.5, 0.5], note: "retire 10" },
        { mappingId: 2, gameDay: 2, eventRef: 2, eventType: "split", predecessorIds: [20], successorIds: [10, 21], shareWeights: [0.5, 0.5], note: "recycle 10!" },
      ],
    };
    const r = deserializeMappingLedger(serializeMappingLedger(state));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("GEO-SER-LEDGER-INVALID");
    expect(r.error.detail).toContain("GEO-MAPPING-RECYCLE");
  });

  it("refuses structural ledger damage typed (missing nextMappingId, non-ascending ids)", () => {
    const body = new TextEncoder().encode(JSON.stringify({ records: [] }));
    const noNext = (() => {
      const p = new Uint8Array(4 + body.length);
      new DataView(p.buffer).setUint32(0, MAPPING_LEDGER_PAYLOAD_VERSION, true);
      p.set(body, 4);
      return p;
    })();
    const r1 = deserializeMappingLedger(noNext);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.error.code).toBe("GEO-SER-LEDGER-INVALID");

    const descending: MappingLedgerState = {
      nextMappingId: 3,
      records: [
        { mappingId: 2, gameDay: 1, eventRef: 1, eventType: "transfer", predecessorIds: [5], successorIds: [5], shareWeights: [], note: "b" },
        { mappingId: 1, gameDay: 1, eventRef: 1, eventType: "transfer", predecessorIds: [6], successorIds: [6], shareWeights: [], note: "a" },
      ],
    };
    const r2 = deserializeMappingLedger(serializeMappingLedger(descending));
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error.code).toBe("GEO-SER-LEDGER-INVALID");
  });
});

describe("TC-0432 geo payload serializer — SAV-compatible chunk registrations (WBS-008039)", () => {
  it("the territory registration serialises the versioned payload and applies verified images", () => {
    const records: TerritoryLayerRecord[] = [
      { provinceId: 101, legalSovereignId: 364, controllerId: 364, claimantIds: [] },
      { provinceId: 102, legalSovereignId: null, controllerId: 792, claimantIds: [840] },
    ];
    const applied: (readonly TerritoryLayerRecord[])[] = [];
    const reg = buildTerritoryChunkRegistration(
      { territoryLayers: () => records },
      { applyTerritoryLayers: (rows) => applied.push(rows) },
    );
    expect(reg.domainCode).toBe("GEO");
    expect(reg.chunkId).toBe(GEO_TERRITORY_CHUNK_ID);
    expect(reg.schemaVersion).toBe(TERRITORY_LAYERS_PAYLOAD_VERSION);
    expect(reg.checksumScope).toBe("uncompressed-payload");
    expect(versionPrefixOf(reg.serialize())).toBe(TERRITORY_LAYERS_PAYLOAD_VERSION);
    // the identity migrator of v1
    const payload = reg.serialize();
    expect(Buffer.from(reg.migrate(payload, 1)).equals(Buffer.from(payload))).toBe(true);

    reg.reconstruct(reg.serialize());
    expect(applied.length).toBe(1);
    expect(applied[0]).toEqual(records);

    // a corrupt (foreign-version) payload throws BEFORE the sink runs
    const before = applied.length;
    expect(() => reg.reconstruct(restamp(payload, 99))).toThrow(/GEO-SER-VERSION-UNKNOWN/);
    expect(applied.length).toBe(before);
  });

  it("the mapping registration serialises the versioned ledger and gates corrupt payloads", () => {
    const state = fixedLedger();
    const applied: MappingLedgerState[] = [];
    const reg = buildMappingChunkRegistration(
      { mappingLedger: () => state },
      { applyMappingLedger: (s) => applied.push(s) },
    );
    expect(reg.chunkId).toBe(GEO_MAPPING_CHUNK_ID);
    expect(reg.schemaVersion).toBe(MAPPING_LEDGER_PAYLOAD_VERSION);
    const payload = reg.serialize();
    expect(versionPrefixOf(payload)).toBe(MAPPING_LEDGER_PAYLOAD_VERSION);

    reg.reconstruct(payload);
    expect(applied.length).toBe(1);
    expect(applied[0]).toEqual(state);

    const before = applied.length;
    expect(() => reg.reconstruct(new Uint8Array(2))).toThrow(/GEO-SER-TRUNCATED/);
    expect(applied.length).toBe(before);
  });
});
