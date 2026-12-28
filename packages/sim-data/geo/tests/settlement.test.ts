/**
 * @tst-id TC-0422
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-008049
 * @tst-wbs WBS-008049
 * @tst-owner GEO
 * @tst-status active
 *
 * Settlement record model + validator (WBS-008049 acceptance):
 *
 *  - "Validator rejects 20 of 20 seeded records with 0 or 2 parent IDs":
 *    seeded inputs whose geometry resolves 0 candidates (a point at sea)
 *    and 2 candidates (a border-crossing footprint before the ASM-GEO-08
 *    repair) — 20 each, all refused with GEO-SET-PARENT-COUNT;
 *  - "accepts 20 of 20 valid records": seeded valid inputs (exactly one
 *    parent) all accepted and normalised;
 *  - "0 footprint records without a bounding box": 20 seeded footprint
 *    inputs without a bbox all refused with
 *    GEO-SET-FOOTPRINT-BBOX-MISSING; a bbox-carrying footprint accepts;
 *  - the shape refusals (id, name, class, both/neither geometry, point
 *    domain, footprint ref/bbox domain, parent id/known-set, flags) and
 *    the POP/URB field-ownership guard;
 *  - the batch validator: strictly ascending unique settlementIds (the
 *    monotonic never-recycled counter), the failing index on defects,
 *    and byte-identical determinism of a re-validation.
 */
import { describe, expect, it } from "vitest";
import {
  SETTLEMENT_CLASSES,
  validateSettlementBatch,
  validateSettlementRecord,
  type SettlementRecordInput,
} from "../src/settlement.ts";
import { createSeededPrng, fnv1a32 } from "@farmandeh/test-utils";

/** Overrides that may explicitly clear optional fields (the runtime
 *  validator distinguishes present-undefined from absent). */
type SettlementOverrides = {
  [K in keyof SettlementRecordInput]?: SettlementRecordInput[K] | undefined;
};

/** A valid base input (point geometry, one parent). */
function validInput(overrides?: SettlementOverrides): SettlementRecordInput {
  const base: SettlementRecordInput = {
    settlementId: 1,
    nameKey: "settlement.tehran",
    class: "city",
    point: { lon: 51.389, lat: 35.6892 },
    parentProvinceIds: [4277],
  };
  return { ...base, ...(overrides ?? {}) } as SettlementRecordInput;
}

describe("TC-0422 settlement model — synthetic fixtures (WBS-008049)", () => {
  it("accepts a valid point record and normalises it", () => {
    const r = validateSettlementRecord(validInput({ flags: { isCoastal: true } }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.record).toEqual({
      settlementId: 1,
      nameKey: "settlement.tehran",
      class: "city",
      geometry: { kind: "point", lon: 51.389, lat: 35.6892 },
      parentProvinceId: 4277,
      flags: { isCoastal: true },
    });
  });

  it("accepts a valid footprint record (reference + bbox) and normalises it", () => {
    const r = validateSettlementRecord(
      validInput({
        point: undefined,
        footprint: { footprintRef: "footprints/ne-urban-a/v5.1.2#1159112629", bbox: [10, 40, 12, 42] },
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.record.geometry).toEqual({
      kind: "footprint",
      footprintRef: "footprints/ne-urban-a/v5.1.2#1159112629",
      bbox: [10, 40, 12, 42],
    });
  });

  it("exposes the frozen three-member class enum", () => {
    expect(SETTLEMENT_CLASSES).toEqual(["city", "town", "village"]);
  });
});

describe("TC-0422 settlement validator — the acceptance properties (WBS-008049)", () => {
  it("rejects 20 of 20 seeded records with 0 or 2 parent IDs (GEO-SET-PARENT-COUNT)", () => {
    const rng = createSeededPrng(fnv1a32("TC-0422-parent-count"));
    let zeroRejected = 0;
    let twoRejected = 0;
    for (let i = 0; i < 20; i++) {
      // 0 candidates: a sea point resolving no parent
      const zero = validateSettlementRecord(
        validInput({
          settlementId: i + 1,
          nameKey: `settlement.sea.${i}`,
          parentProvinceIds: [],
        }),
      );
      expect(zero.ok).toBe(false);
      if (!zero.ok && zero.error.code === "GEO-SET-PARENT-COUNT") zeroRejected++;
      // 2 candidates: a border-crossing footprint before the tie-break repair
      const two = validateSettlementRecord(
        validInput({
          settlementId: i + 101,
          nameKey: `settlement.border.${i}`,
          class: rng.pick(SETTLEMENT_CLASSES),
          point: undefined,
          footprint: { footprintRef: `fp/crossing/${i}`, bbox: [0, 0, 10, 10] },
          parentProvinceIds: [100 + rng.int(4000), 5000 + rng.int(4000)],
        }),
      );
      expect(two.ok).toBe(false);
      if (!two.ok && two.error.code === "GEO-SET-PARENT-COUNT") twoRejected++;
    }
    expect(zeroRejected).toBe(20);
    expect(twoRejected).toBe(20);
  });

  it("accepts 20 of 20 seeded valid records", () => {
    const rng = createSeededPrng(fnv1a32("TC-0422-valid-20"));
    let accepted = 0;
    for (let i = 0; i < 20; i++) {
      const useFootprint = rng.next() < 0.25;
      const input = validInput({
        settlementId: i + 1,
        nameKey: `settlement.valid.${i}`,
        class: rng.pick(SETTLEMENT_CLASSES),
        point: useFootprint ? undefined : { lon: rng.next() * 360 - 180, lat: rng.next() * 180 - 90 },
        footprint: useFootprint
          ? { footprintRef: `fp/ok/${i}`, bbox: [-10, -10, 10, 10] }
          : undefined,
        parentProvinceIds: [1 + rng.int(4589)],
        flags: rng.next() < 0.5 ? { isCoastal: rng.next() < 0.5 } : undefined,
      });
      const r = validateSettlementRecord(input);
      expect(r.ok, `record ${i}: ${r.ok ? "" : JSON.stringify(r.error)}`).toBe(true);
      if (r.ok) {
        accepted++;
        expect(r.record.parentProvinceId).toBe(input.parentProvinceIds[0]);
        expect(r.record.settlementId).toBe(i + 1);
      }
    }
    expect(accepted).toBe(20);
  });

  it("refuses 20 of 20 seeded footprint records without a bounding box (0 accepted)", () => {
    const rng = createSeededPrng(fnv1a32("TC-0422-footprint-bbox"));
    let rejected = 0;
    for (let i = 0; i < 20; i++) {
      const r = validateSettlementRecord(
        validInput({
          settlementId: i + 1,
          nameKey: `settlement.fp.${i}`,
          point: undefined,
          footprint: { footprintRef: `fp/nobbox/${i}` }, // bbox missing
          parentProvinceIds: [1 + rng.int(4589)],
        }),
      );
      expect(r.ok).toBe(false);
      if (!r.ok && r.error.code === "GEO-SET-FOOTPRINT-BBOX-MISSING") rejected++;
    }
    expect(rejected).toBe(20);
  });
});

describe("TC-0422 settlement validator — shape refusals (WBS-008049)", () => {
  it("refuses invalid ids, names and classes with typed errors", () => {
    for (const badId of [0, -1, 1.5, 4_294_967_296]) {
      const r = validateSettlementRecord(validInput({ settlementId: badId }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SET-ID-INVALID");
    }
    for (const badName of ["", "   ", undefined] as unknown as string[]) {
      const r = validateSettlementRecord(validInput({ nameKey: badName }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SET-NAME-INVALID");
    }
    for (const badClass of ["metropolis", "", "City", 7] as unknown as SettlementRecordInput["class"][]) {
      const r = validateSettlementRecord(validInput({ class: badClass }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SET-CLASS-INVALID");
    }
  });

  it("refuses both-geometry and neither-geometry records (exactly one rule)", () => {
    const both = validateSettlementRecord(
      validInput({ footprint: { footprintRef: "fp/x", bbox: [0, 0, 1, 1] } }),
    );
    expect(both.ok).toBe(false);
    if (!both.ok) expect(both.error.code).toBe("GEO-SET-GEOMETRY-INVALID");

    const neither = validateSettlementRecord(validInput({ point: undefined }));
    expect(neither.ok).toBe(false);
    if (!neither.ok) expect(neither.error.code).toBe("GEO-SET-GEOMETRY-INVALID");
  });

  it("refuses out-of-domain points and malformed footprints with typed errors", () => {
    for (const bad of [
      { lon: Number.NaN, lat: 0 },
      { lon: 181, lat: 0 },
      { lon: 0, lat: -91 },
      { lon: 0, lat: Number.POSITIVE_INFINITY },
    ]) {
      const r = validateSettlementRecord(validInput({ point: bad }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SET-POINT-INVALID");
    }
    // runtime-undefined refs reach the validator through the test-only cast
    for (const badRef of ["", "   ", undefined] as unknown as string[]) {
      const r = validateSettlementRecord(
        validInput({ point: undefined, footprint: { footprintRef: badRef, bbox: [0, 0, 1, 1] } }),
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SET-FOOTPRINT-REF-INVALID");
    }
    for (const badBbox of [
      [1, 0, 0, 1], // west > east
      [0, 1, 1, 0], // south > north
      [0, 0, 181, 1], // out of WGS84
      [Number.NaN, 0, 1, 1],
    ] as [number, number, number, number][]) {
      const r = validateSettlementRecord(
        validInput({ point: undefined, footprint: { footprintRef: "fp/x", bbox: badBbox } }),
      );
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SET-FOOTPRINT-BBOX-INVALID");
    }
  });

  it("refuses invalid parent ids and unknown parents (the existing-province rule)", () => {
    for (const badParent of [0, -1, 1.5, 4_294_967_296]) {
      const r = validateSettlementRecord(validInput({ parentProvinceIds: [badParent] }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SET-PARENT-INVALID");
    }
    const known = new Set([4277, 2485]);
    const unknown = validateSettlementRecord(validInput({ parentProvinceIds: [999] }), {
      knownProvinceIds: known,
    });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error.code).toBe("GEO-SET-PARENT-INVALID");
    const knownHit = validateSettlementRecord(validInput({ parentProvinceIds: [2485] }), {
      knownProvinceIds: known,
    });
    expect(knownHit.ok).toBe(true);
    // the array form of knownProvinceIds works too
    const knownHit2 = validateSettlementRecord(validInput({ parentProvinceIds: [4277] }), {
      knownProvinceIds: [4277],
    });
    expect(knownHit2.ok).toBe(true);
  });

  it("refuses malformed flags with a typed error", () => {
    const badCoastal = validateSettlementRecord(
      validInput({ flags: { isCoastal: "yes" as unknown as boolean } }),
    );
    expect(badCoastal.ok).toBe(false);
    if (!badCoastal.ok) expect(badCoastal.error.code).toBe("GEO-SET-FLAGS-INVALID");
    const badCapital = validateSettlementRecord(
      validInput({ flags: { isCapitalOf: "" } }),
    );
    expect(badCapital.ok).toBe(false);
    if (!badCapital.ok) expect(badCapital.error.code).toBe("GEO-SET-FLAGS-INVALID");
    const okCapital = validateSettlementRecord(
      validInput({ flags: { isCapitalOf: "country.iran" } }),
    );
    expect(okCapital.ok).toBe(true);
  });

  it("refuses POP/URB-owned value fields (population, economy) — the ownership guard", () => {
    const withPop = validateSettlementRecord(validInput({ population: 8_691_886 }));
    expect(withPop.ok).toBe(false);
    if (!withPop.ok) expect(withPop.error.code).toBe("GEO-SET-FIELD-OWNERSHIP");
    const withEcon = validateSettlementRecord(validInput({ economy: { gdp: 1 } }));
    expect(withEcon.ok).toBe(false);
    if (!withEcon.ok) expect(withEcon.error.code).toBe("GEO-SET-FIELD-OWNERSHIP");
  });
});

describe("TC-0422 settlement batch validator (WBS-008049)", () => {
  it("accepts an ascending batch and reports the failing index of defects", () => {
    const batch: SettlementRecordInput[] = [
      validInput({ settlementId: 1, nameKey: "s.1", parentProvinceIds: [10] }),
      validInput({ settlementId: 2, nameKey: "s.2", parentProvinceIds: [11] }),
      validInput({ settlementId: 5, nameKey: "s.3", parentProvinceIds: [12] }),
    ];
    const ok = validateSettlementBatch(batch);
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.records.map((r) => r.settlementId)).toEqual([1, 2, 5]);
      expect(ok.records.every((r) => r.parentProvinceId > 0)).toBe(true);
    }
    // a parent-count defect at index 1 reports index 1
    const defect = validateSettlementBatch([
      validInput({ settlementId: 1, nameKey: "s.1" }),
      validInput({ settlementId: 2, nameKey: "s.2", parentProvinceIds: [] }),
    ]);
    expect(defect.ok).toBe(false);
    if (!defect.ok) {
      expect(defect.index).toBe(1);
      expect(defect.error.code).toBe("GEO-SET-PARENT-COUNT");
    }
  });

  it("refuses duplicate and non-monotonic settlement ids (AUTO-043)", () => {
    const dup = validateSettlementBatch([
      validInput({ settlementId: 3, nameKey: "s.a" }),
      validInput({ settlementId: 7, nameKey: "s.b" }),
      validInput({ settlementId: 3, nameKey: "s.c" }),
    ]);
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.error.code).toBe("GEO-SET-ID-DUPLICATE");
      expect(dup.index).toBe(2);
    }
    const decreasing = validateSettlementBatch([
      validInput({ settlementId: 9, nameKey: "s.a" }),
      validInput({ settlementId: 4, nameKey: "s.b" }),
    ]);
    expect(decreasing.ok).toBe(false);
    if (!decreasing.ok) {
      expect(decreasing.error.code).toBe("GEO-SET-ID-INVALID");
      expect(decreasing.index).toBe(1);
    }
  });

  it("is deterministic: re-validating a seeded batch is byte-identical", () => {
    const rng = createSeededPrng(fnv1a32("TC-0422-batch-det"));
    const batch: SettlementRecordInput[] = [];
    for (let i = 0; i < 50; i++) {
      batch.push(
        validInput({
          settlementId: i + 1,
          nameKey: `settlement.batch.${i}`,
          class: rng.pick(SETTLEMENT_CLASSES),
          point: { lon: rng.next() * 360 - 180, lat: rng.next() * 180 - 90 },
          parentProvinceIds: [1 + rng.int(4589)],
        }),
      );
    }
    const first = validateSettlementBatch(batch);
    const second = validateSettlementBatch(batch);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });
});
