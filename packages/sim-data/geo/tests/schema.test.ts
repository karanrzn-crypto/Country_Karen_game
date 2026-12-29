/**
 * @tst-id TC-0431
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008055
 * @tst-wbs WBS-008055
 * @tst-owner GEO
 * @tst-status active
 *
 * The consolidated, versioned GEO record schema (WBS-008055 acceptance):
 *
 *  - the schema document covers EXACTLY the 3 record kinds (province,
 *    settlement, border), each with its own integer version field >= 1,
 *    and the document's own schemaVersion;
 *  - 0 untyped fields: checkSchemaDocument over the frozen document
 *    returns zero violations, and the checker itself is mutation-tested
 *    (a seeded untyped field, an empty enum, a duplicate field name and
 *    a missing record type are each caught);
 *  - the uniform validator REJECTS 30 of 30 seeded invalid records
 *    (10 per kind, covering every rule family) and ACCEPTS 30 of 30
 *    valid ones (10 per kind), every rejection naming the kind, the
 *    record id and the broken rule;
 *  - the version gate: a row carrying recordVersion/schemaVersion equal
 *    to the frozen version passes; a foreign version (0, 2, 99, "1")
 *    is the typed GEO-SCHEMA-VERSION-UNKNOWN refusal BEFORE any body
 *    validation — in 10 of 10 seeded cases;
 *  - the kind gate: an unknown kind is GEO-SCHEMA-KIND-UNKNOWN;
 *  - the in-wave hardening of the settlement validator (null point /
 *    null footprint / null flags are typed refusals, never crashes) is
 *    locked here because the consolidated gate feeds untrusted rows.
 */
import { describe, expect, it } from "vitest";
import {
  BORDER_RECORD_VERSION,
  GEO_RECORD_KINDS,
  GEO_RECORD_SCHEMA,
  GEO_SCHEMA_VERSION,
  PROVINCE_RECORD_VERSION,
  SETTLEMENT_RECORD_VERSION,
  checkSchemaDocument,
  recordVersionOf,
  validateGeoRecord,
  type GeoSchemaDocument,
} from "../src/schema.ts";

// ---- shared valid fixtures -------------------------------------------------

const RING: number[][] = [
  [0, 0],
  [0, 4],
  [4, 4],
  [4, 0],
  [0, 0],
];

function validProvince(neId: number) {
  return {
    type: "Feature",
    properties: { neId, name: `Province ${neId}`, admin: "Iran" },
    geometry: { type: "Polygon", coordinates: [RING] },
  };
}

function validSettlement(settlementId: number) {
  return {
    settlementId,
    nameKey: `settlement.${settlementId}`,
    class: "city",
    point: { lon: 51.4, lat: 35.7 },
    parentProvinceIds: [101],
    flags: { isCoastal: true },
  };
}

function validBorder(key: string) {
  return {
    type: "Feature",
    properties: {
      countryKey: key,
      name: `Country ${key}`,
      provinceCount: 31,
      source: { dataset: "ne-admin1", version: "5.1.2", auditId: "LA-2026-001", derivation: "R7-dissolve" },
      confidence: "documented",
    },
    geometry: { type: "MultiPolygon", coordinates: [[RING]] },
  };
}

const KNOWN_PROVINCES = [101, 102, 103, 104, 105, 106, 107, 108];

describe("TC-0431 geo record schema — frozen document (WBS-008055)", () => {
  it("covers exactly the 3 record kinds, each with 1 integer version field >= 1", () => {
    expect([...GEO_RECORD_KINDS]).toEqual(["province", "settlement", "border"]);
    expect(GEO_SCHEMA_VERSION).toBeGreaterThanOrEqual(1);
    expect(GEO_RECORD_SCHEMA.schemaVersion).toBe(GEO_SCHEMA_VERSION);
    for (const kind of GEO_RECORD_KINDS) {
      const rt = GEO_RECORD_SCHEMA.recordTypes[kind];
      expect(Number.isInteger(rt.version) && rt.version >= 1).toBe(true);
      expect(rt.recordKind).toBe(kind);
      expect(rt.idField.length).toBeGreaterThan(0);
      expect(rt.fields.length).toBeGreaterThan(0);
    }
    // the three per-kind versions are distinct constants of one source
    expect(recordVersionOf("province")).toBe(PROVINCE_RECORD_VERSION);
    expect(recordVersionOf("settlement")).toBe(SETTLEMENT_RECORD_VERSION);
    expect(recordVersionOf("border")).toBe(BORDER_RECORD_VERSION);
  });

  it("0 untyped fields: the frozen document passes checkSchemaDocument", () => {
    expect(checkSchemaDocument(GEO_RECORD_SCHEMA)).toEqual([]);
    // frozen: mutation attempts do not change the document
    expect(Object.isFrozen(GEO_RECORD_SCHEMA)).toBe(true);
    expect(Object.isFrozen(GEO_RECORD_SCHEMA.recordTypes.province)).toBe(true);
  });

  it("the checker catches a seeded untyped field, empty enum, duplicate name and missing record type", () => {
    // 1: untyped field (type key dropped)
    const untyped = JSON.parse(JSON.stringify(GEO_RECORD_SCHEMA)) as GeoSchemaDocument;
    (untyped.recordTypes.province.fields[0] as { type?: unknown }).type = {} as never;
    expect(checkSchemaDocument(untyped).some((v) => v.detail.includes("untyped"))).toBe(true);

    // 2: empty enum
    const emptyEnum = JSON.parse(JSON.stringify(GEO_RECORD_SCHEMA)) as GeoSchemaDocument;
    ((emptyEnum.recordTypes.settlement.fields[2]!.type as unknown as { values: string[] }).values) = [];
    expect(checkSchemaDocument(emptyEnum).some((v) => v.detail.includes("enum type with no values"))).toBe(true);

    // 3: duplicate field name inside one scope
    const dup = JSON.parse(JSON.stringify(GEO_RECORD_SCHEMA)) as GeoSchemaDocument;
    const borderProps = dup.recordTypes.border.fields[0]!.type as unknown as { kind: string; fields: { name: string }[] };
    borderProps.fields[1]!.name = borderProps.fields[0]!.name;
    expect(checkSchemaDocument(dup).some((v) => v.detail.includes("duplicate field name"))).toBe(true);

    // 4: missing record type
    const missing = JSON.parse(JSON.stringify(GEO_RECORD_SCHEMA)) as GeoSchemaDocument;
    delete (missing.recordTypes as Record<string, unknown>).settlement;
    expect(checkSchemaDocument(missing).some((v) => v.scope === "document.settlement")).toBe(true);
  });

  it("the settlement record documents its forbidden POP/URB ownership fields", () => {
    const forbidden = GEO_RECORD_SCHEMA.recordTypes.settlement.forbiddenFields;
    expect(forbidden.map((f) => f.name).sort()).toEqual(["economy", "population"]);
    expect(forbidden.every((f) => f.owner.length > 0 && f.note.length > 0)).toBe(true);
  });
});

describe("TC-0431 geo record schema — the uniform validator (WBS-008055)", () => {
  it("accepts 30 of 30 valid records (10 per kind) with kind + version stamped", () => {
    const valid: { kind: "province" | "settlement" | "border"; row: unknown }[] = [];
    for (let i = 1; i <= 10; i++) valid.push({ kind: "province", row: validProvince(1000 + i) });
    for (let i = 1; i <= 10; i++) valid.push({ kind: "settlement", row: validSettlement(i) });
    for (let i = 1; i <= 10; i++) valid.push({ kind: "border", row: validBorder(`C${i}`) });
    expect(valid.length).toBe(30);
    for (const { kind, row } of valid) {
      const r = validateGeoRecord(kind, row, { knownProvinceIds: KNOWN_PROVINCES });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.kind).toBe(kind);
      expect(r.version).toBe(recordVersionOf(kind));
    }
  });

  it("rejects 30 of 30 seeded invalid records (10 per kind), naming kind + record id + rule", () => {
    const openRing = [...RING.slice(0, 4), [0, 0.5]]; // first != last
    const invalid: { kind: "province" | "settlement" | "border"; row: unknown; idIncludes?: string; ruleIncludes?: string }[] = [
      // ---- 10 province -----------------------------------------------------
      { kind: "province", row: "not an object" },
      { kind: "province", row: { properties: { neId: "x", name: "n" }, geometry: { type: "Polygon", coordinates: [RING] } } },
      { kind: "province", row: validProvince(0) },
      { kind: "province", row: validProvince(1.5) },
      { kind: "province", row: { type: "Feature", properties: { neId: 7, name: "" }, geometry: { type: "Polygon", coordinates: [RING] } }, idIncludes: "7" },
      { kind: "province", row: { type: "Feature", properties: { neId: 7, name: "n", admin: 42 }, geometry: { type: "Polygon", coordinates: [RING] } }, idIncludes: "7" },
      { kind: "province", row: { type: "Feature", properties: { neId: 7, name: "n" }, geometry: null }, idIncludes: "7" },
      { kind: "province", row: { type: "Feature", properties: { neId: 7, name: "n" }, geometry: { type: "Polygon", coordinates: [openRing] } }, idIncludes: "7" },
      { kind: "province", row: { type: "Feature", properties: { neId: 7, name: "n" }, geometry: { type: "LineString", coordinates: RING } }, idIncludes: "7" },
      { kind: "province", row: { properties: { name: "n" }, geometry: { type: "Polygon", coordinates: [RING] } } },
      // ---- 10 settlement ---------------------------------------------------
      { kind: "settlement", row: { ...validSettlement(0), settlementId: 0 } },
      { kind: "settlement", row: { ...validSettlement(1), nameKey: "  " } },
      { kind: "settlement", row: { ...validSettlement(1), class: "metropolis" } },
      { kind: "settlement", row: { settlementId: 1, nameKey: "k", class: "city", parentProvinceIds: [5] } },
      { kind: "settlement", row: { settlementId: 1, nameKey: "k", class: "city", point: { lon: 51.4, lat: 35.7 }, footprint: { footprintRef: "f", bbox: [0, 0, 1, 1] }, parentProvinceIds: [5] } },
      { kind: "settlement", row: { settlementId: 1, nameKey: "k", class: "city", footprint: { footprintRef: "f" }, parentProvinceIds: [5] } },
      { kind: "settlement", row: { settlementId: 1, nameKey: "k", class: "city", point: { lon: 51.4, lat: 35.7 }, parentProvinceIds: [101, 102] } },
      { kind: "settlement", row: { settlementId: 1, nameKey: "k", class: "city", point: { lon: 51.4, lat: 35.7 }, parentProvinceIds: [999] } },
      { kind: "settlement", row: { ...validSettlement(1), population: 12_000_000 } },
      { kind: "settlement", row: { ...validSettlement(1), flags: { isCoastal: "yes" } } },
      // ---- 10 border -------------------------------------------------------
      { kind: "border", row: 42 },
      { kind: "border", row: { ...validBorder(""), properties: { ...validBorder("").properties, countryKey: "" } } },
      { kind: "border", row: { ...validBorder("X"), properties: { ...validBorder("X").properties, name: "" } }, idIncludes: "X" },
      { kind: "border", row: { ...validBorder("X"), properties: { ...validBorder("X").properties, provinceCount: 0 } }, idIncludes: "X" },
      { kind: "border", row: { ...validBorder("X"), properties: { ...validBorder("X").properties, provinceCount: 2.5 } }, idIncludes: "X" },
      { kind: "border", row: { ...validBorder("X"), properties: { ...validBorder("X").properties, source: { dataset: "d", version: "v", auditId: "a" } } }, idIncludes: "X" },
      { kind: "border", row: { ...validBorder("X"), properties: { ...validBorder("X").properties, confidence: "" } }, idIncludes: "X" },
      { kind: "border", row: { ...validBorder("X"), geometry: { type: "Polygon", coordinates: [openRing] } }, idIncludes: "X" },
      { kind: "border", row: { ...validBorder("X"), geometry: undefined }, idIncludes: "X" },
      { kind: "border", row: { type: "Feature", geometry: { type: "Polygon", coordinates: [RING] } } },
    ];
    expect(invalid.length).toBe(30);
    for (const { kind, row, idIncludes, ruleIncludes } of invalid) {
      const r = validateGeoRecord(kind, row, { knownProvinceIds: KNOWN_PROVINCES });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe("GEO-SCHEMA-RECORD-INVALID");
      expect(r.error.recordKind).toBe(kind);
      expect(r.error.detail.length).toBeGreaterThan(0);
      expect(r.error.rule.length).toBeGreaterThan(0);
      if (idIncludes !== undefined) expect(r.error.recordId).toContain(idIncludes);
      if (ruleIncludes !== undefined) expect(r.error.rule).toContain(ruleIncludes);
    }
  });

  it("the version gate: a foreign recordVersion is the typed GEO-SCHEMA-VERSION-UNKNOWN refusal (10 of 10)", () => {
    const foreignVersions = [0, 2, 3, 99, -1, 1.5, "1", null, "2", Number.NaN];
    expect(foreignVersions.length).toBe(10);
    for (const v of foreignVersions) {
      const row = { ...validProvince(55), recordVersion: v };
      const r = validateGeoRecord("province", row);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe("GEO-SCHEMA-VERSION-UNKNOWN");
      expect(r.error.recordKind).toBe("province");
    }
    // the alias key is refused the same way
    const alias = validateGeoRecord("settlement", { ...validSettlement(3), schemaVersion: 7 });
    expect(alias.ok).toBe(false);
    if (!alias.ok) expect(alias.error.code).toBe("GEO-SCHEMA-VERSION-UNKNOWN");
    // the MATCHING version passes (both spellings)
    expect(validateGeoRecord("province", { ...validProvince(56), recordVersion: PROVINCE_RECORD_VERSION }).ok).toBe(true);
    expect(validateGeoRecord("settlement", { ...validSettlement(4), schemaVersion: SETTLEMENT_RECORD_VERSION }).ok).toBe(true);
    expect(validateGeoRecord("border", { ...validBorder("Y"), recordVersion: BORDER_RECORD_VERSION }).ok).toBe(true);
  });

  it("the kind gate: an unknown kind is GEO-SCHEMA-KIND-UNKNOWN", () => {
    for (const kind of ["claim", "", "PROVINCE", 42, null]) {
      const r = validateGeoRecord(kind, validProvince(1));
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe("GEO-SCHEMA-KIND-UNKNOWN");
    }
  });

  it("in-wave hardening: null point / null footprint / null flags are typed refusals, never crashes", () => {
    const nullPoint = validateGeoRecord("settlement", {
      settlementId: 1,
      nameKey: "k",
      class: "city",
      point: null,
      parentProvinceIds: [101],
    });
    expect(nullPoint.ok).toBe(false);
    if (!nullPoint.ok) expect(nullPoint.error.detail).toContain("GEO-SET-POINT-INVALID");

    const nullFootprint = validateGeoRecord("settlement", {
      settlementId: 2,
      nameKey: "k",
      class: "town",
      footprint: null,
      parentProvinceIds: [101],
    });
    expect(nullFootprint.ok).toBe(false);
    if (!nullFootprint.ok) expect(nullFootprint.error.detail).toContain("GEO-SET-FOOTPRINT-REF-INVALID");

    const nullFlags = validateGeoRecord("settlement", { ...validSettlement(5), flags: null });
    expect(nullFlags.ok).toBe(false);
    if (!nullFlags.ok) expect(nullFlags.error.detail).toContain("GEO-SET-FLAGS-INVALID");
  });
});
