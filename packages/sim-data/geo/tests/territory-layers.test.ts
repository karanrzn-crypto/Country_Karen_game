/**
 * @tst-id TC-0430
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-008026
 * @tst-wbs WBS-008026
 * @tst-owner GEO
 * @tst-status active
 *
 * The per-province territory layer references (WBS-008026 acceptance):
 *
 *  - the record carries 3 INDEPENDENT layer fields (legal sovereignty,
 *    de-facto control, claims set) as stable country-id references, and
 *    legal != controller is a legitimate state (the occupation signal);
 *  - 20 of 20 seeded records with a MISSING layer field or an UNKNOWN id
 *    are rejected with the typed error naming the field;
 *  - id-domain refusals: ids outside the country namespace's two seeded
 *    blocks (e.g. 5000) are rejected even without a known-ids list;
 *  - claimant duplicates rejected; the record normalises claimants to
 *    ascending unique order; explicit null / [] are the "none" values;
 *  - batch: all-or-nothing + unique provinceIds;
 *  - ROUND-TRIP: serialise -> JSON -> re-validate returns the identical
 *    record with 0 field loss — locked as a seeded property over 200
 *    random valid records plus every hand-built record of this suite.
 */
import { describe, expect, it } from "vitest";
import {
  roundTripTerritoryRecord,
  serializeTerritoryRecord,
  validateTerritoryBatch,
  validateTerritoryLayers,
  type TerritoryLayerRecord,
} from "../src/territory-layers.ts";
import { createSeededPrng, fnv1a32 } from "@farmandeh/test-utils";

const KNOWN_COUNTRIES = [364, 792, 840, 1_000_003, 1_000_017]; // IR, TR, US + reserved block
const KNOWN_PROVINCES = [101, 102, 103, 104, 105, 106, 107, 108];

const options = {
  knownCountryIds: KNOWN_COUNTRIES,
  knownProvinceIds: KNOWN_PROVINCES,
};

describe("TC-0430 territory layers — record model (WBS-008026)", () => {
  it("builds the 3 independent layer fields and keeps legal != controller legitimate", () => {
    const r = validateTerritoryLayers(
      {
        provinceId: 101,
        legalSovereignId: 364,
        controllerId: 792, // occupied: de-facto differs from legal
        claimantIds: [1_000_003, 840],
      },
      options,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.record).toEqual({
      provinceId: 101,
      legalSovereignId: 364,
      controllerId: 792,
      claimantIds: [840, 1_000_003], // ascending
    });
  });

  it("accepts the explicit none values (null sovereign / null controller / no claimants)", () => {
    const r = validateTerritoryLayers(
      { provinceId: 102, legalSovereignId: null, controllerId: null, claimantIds: [] },
      options,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.record.legalSovereignId).toBe(null);
    expect(r.record.controllerId).toBe(null);
    expect(r.record.claimantIds).toEqual([]);
  });

  it("rejects 20 of 20 seeded records with a missing layer field or unknown id", () => {
    const good = { provinceId: 103, legalSovereignId: 364, controllerId: 364, claimantIds: [] };
    const seeded: { row: Record<string, unknown>; drop?: string[]; code: string; rule: string }[] = [
      // 10 missing-field mutations (all three fields, with/without null fallbacks)
      { row: { ...good }, drop: ["legalSovereignId"], code: "GEO-TER-FIELD-MISSING", rule: "territory.legalSovereignId" },
      { row: { ...good }, drop: ["controllerId"], code: "GEO-TER-FIELD-MISSING", rule: "territory.controllerId" },
      { row: { ...good }, drop: ["claimantIds"], code: "GEO-TER-FIELD-MISSING", rule: "territory.claimantIds" },
      { row: { ...good, legalSovereignId: undefined }, code: "GEO-TER-FIELD-MISSING", rule: "territory.legalSovereignId" },
      { row: { ...good, controllerId: undefined }, code: "GEO-TER-FIELD-MISSING", rule: "territory.controllerId" },
      { row: { ...good, claimantIds: undefined }, code: "GEO-TER-FIELD-MISSING", rule: "territory.claimantIds" },
      { row: { provinceId: 104 }, code: "GEO-TER-FIELD-MISSING", rule: "territory.legalSovereignId" },
      { row: { provinceId: 104, controllerId: 364 }, code: "GEO-TER-FIELD-MISSING", rule: "territory.legalSovereignId" },
      { row: { provinceId: 104, legalSovereignId: 364 }, code: "GEO-TER-FIELD-MISSING", rule: "territory.controllerId" },
      { row: { provinceId: 104, legalSovereignId: 364, controllerId: 364 }, code: "GEO-TER-FIELD-MISSING", rule: "territory.claimantIds" },
      // 10 unknown/invalid-id mutations
      { row: { ...good, legalSovereignId: 999 }, code: "GEO-TER-COUNTRY-UNKNOWN", rule: "territory.legalSovereignId-known" },
      { row: { ...good, controllerId: 999 }, code: "GEO-TER-COUNTRY-UNKNOWN", rule: "territory.controllerId-known" },
      { row: { ...good, claimantIds: [999] }, code: "GEO-TER-COUNTRY-UNKNOWN", rule: "territory.claimantIds-known" },
      { row: { ...good, provinceId: 9999 }, code: "GEO-TER-PROVINCE-UNKNOWN", rule: "territory.provinceId-known" },
      { row: { ...good, legalSovereignId: 5000 }, code: "GEO-TER-COUNTRY-INVALID", rule: "territory.legalSovereignId" },
      { row: { ...good, controllerId: 5000 }, code: "GEO-TER-COUNTRY-INVALID", rule: "territory.controllerId" },
      { row: { ...good, claimantIds: [5000] }, code: "GEO-TER-COUNTRY-INVALID", rule: "territory.claimantIds" },
      { row: { ...good, provinceId: 0 }, code: "GEO-TER-PROVINCE-INVALID", rule: "territory.provinceId" },
      { row: { ...good, legalSovereignId: "364" }, code: "GEO-TER-COUNTRY-INVALID", rule: "territory.legalSovereignId" },
      { row: { ...good, claimantIds: [364, 364] }, code: "GEO-TER-CLAIMANT-DUPLICATE", rule: "territory.claimantIds-unique" },
    ];
    expect(seeded.length).toBe(20);
    for (const m of seeded) {
      const row = { ...m.row };
      for (const k of m.drop ?? []) delete row[k];
      const r = validateTerritoryLayers(row, options);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe(m.code);
      expect(r.error.rule).toBe(m.rule);
    }
  });

  it("rejects non-object rows and non-array claimant lists", () => {
    for (const row of [42, "x", null, [1, 2]]) {
      const r = validateTerritoryLayers(row, options);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-TER-ROW-INVALID");
    }
    const r = validateTerritoryLayers(
      { provinceId: 101, legalSovereignId: 364, controllerId: 364, claimantIds: 364 },
      options,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("GEO-TER-COUNTRY-INVALID");
  });

  it("normalises claimants to ascending unique order without cross-field rules", () => {
    // claimant may equal the sovereign; the controller may be a claimant —
    // the three layers are independent by design
    const r = validateTerritoryLayers(
      { provinceId: 105, legalSovereignId: 364, controllerId: 1_000_017, claimantIds: [1_000_003, 364, 840, 1_000_017] },
      options,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.record.claimantIds).toEqual([364, 840, 1_000_003, 1_000_017]);
  });

  it("batch: all-or-nothing, unique provinceIds, indexed errors", () => {
    const ok = validateTerritoryBatch(
      [
        { provinceId: 101, legalSovereignId: 364, controllerId: 364, claimantIds: [] },
        { provinceId: 102, legalSovereignId: null, controllerId: null, claimantIds: [792] },
      ],
      options,
    );
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.records.length).toBe(2);

    const bad = validateTerritoryBatch(
      [
        { provinceId: 101, legalSovereignId: 364, controllerId: 364, claimantIds: [] },
        { provinceId: 102, controllerId: 364, claimantIds: [] }, // missing legal
        { provinceId: 103, legalSovereignId: 364, controllerId: 364, claimantIds: [] },
      ],
      options,
    );
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.index).toBe(1);
    expect(bad.error.code).toBe("GEO-TER-FIELD-MISSING");

    const dup = validateTerritoryBatch(
      [
        { provinceId: 101, legalSovereignId: 364, controllerId: 364, claimantIds: [] },
        { provinceId: 101, legalSovereignId: null, controllerId: null, claimantIds: [] },
      ],
      options,
    );
    expect(dup.ok).toBe(false);
    if (dup.ok) return;
    expect(dup.error.code).toBe("GEO-TER-PROVINCE-DUPLICATE");
    expect(dup.index).toBe(1);
  });

  it("ROUND-TRIP: every hand-built record survives JSON serialisation with 0 field loss", () => {
    const records: TerritoryLayerRecord[] = [
      { provinceId: 101, legalSovereignId: 364, controllerId: 792, claimantIds: [840, 1_000_003] },
      { provinceId: 102, legalSovereignId: null, controllerId: null, claimantIds: [] },
      { provinceId: 103, legalSovereignId: 1_000_017, controllerId: 1_000_017, claimantIds: [364, 792, 840, 1_000_003] },
    ];
    for (const record of records) {
      const r = roundTripTerritoryRecord(record, options);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(serializeTerritoryRecord(r.record)).toEqual(serializeTerritoryRecord(record));
    }
  });

  it("PROPERTY: 200 seeded random valid records all validate and round-trip identically", () => {
    const rng = createSeededPrng(fnv1a32("TC-0430-territory-roundtrip-200"));
    const pool = [...KNOWN_COUNTRIES, null];
    let withClaims = 0;
    let legalDiffersFromControl = 0;
    for (let i = 0; i < 200; i++) {
      const provinceId = rng.pick(KNOWN_PROVINCES);
      const legal = rng.pick(pool);
      const controller = rng.pick(pool);
      const claimantCount = rng.int(4); // 0..3
      const claimantIds: number[] = [];
      for (let c = 0; c < claimantCount; c++) {
        const id = rng.pick(KNOWN_COUNTRIES);
        if (!claimantIds.includes(id)) claimantIds.push(id);
      }
      const r = validateTerritoryLayers(
        { provinceId, legalSovereignId: legal, controllerId: controller, claimantIds },
        options,
      );
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      // normalisation contract: ascending unique claimants
      const sorted = [...r.record.claimantIds].sort((a, b) => a - b);
      expect(r.record.claimantIds).toEqual(sorted);
      if (r.record.claimantIds.length > 0) withClaims++;
      if (r.record.legalSovereignId !== r.record.controllerId) legalDiffersFromControl++;
      // round trip: 0 field loss
      const rt = roundTripTerritoryRecord(r.record, options);
      expect(rt.ok).toBe(true);
      if (!rt.ok) return;
      expect(serializeTerritoryRecord(rt.record)).toEqual(serializeTerritoryRecord(r.record));
    }
    // characterization: the sample covers claimant states and
    // legal != controller states (the occupation signal)
    expect(withClaims).toBeGreaterThan(50);
    expect(legalDiffersFromControl).toBeGreaterThan(50);
  });
});
