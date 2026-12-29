/**
 * @tst-id TC-0428
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA
 * @tst-requirement WBS-008040
 * @tst-wbs WBS-008040
 * @tst-owner GEO
 * @tst-status active
 *
 * Typed rejection of malformed province, border and claims records
 * (WBS-008040 acceptance):
 *
 *  - 32 seeded malformed records (12 province + 10 border + 10 claims
 *    mutations covering EVERY rule at least once) are each rejected by
 *    the single-record validator with the expected typed code, the
 *    record id and the rule name in the error;
 *  - 0 malformed records load silently: the batch loader stops at the
 *    first malformed row (typed error with the row index) and valid
 *    batches load every record;
 *  - error classes cover >= 4 rule types (14 codes / 15 rules across the
 *    3 families; province/border ride the committed GeoJSON Feature
 *    envelope, claims rows are flat);
 *  - the committed dataset locks: all 4,589 provinces, 252 borders and
 *    196 claims rows load clean through the strict loaders (0 errors).
 */
import { describe, expect, it } from "vitest";
import {
  loadBorderRecords,
  loadClaimRecords,
  loadProvinceRecords,
  validateBorderRecord,
  validateClaimRecord,
  validateProvinceRecord,
  type LoaderErrorCode,
} from "../src/loader-errors.ts";
import {
  loadBorders,
  loadClaims,
  loadProvinces,
} from "./geo-data-helper.ts";

/** A minimal valid closed polygon geometry (shared by both envelopes). */
const goodGeometry = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
};

/** A minimal VALID province feature (the mutation base). */
const goodProvinceProps = {
  neId: 1234,
  name: "Example",
  admin: "Exampleland",
};

/** A minimal VALID border feature (the mutation base). */
const goodBorderProps = {
  countryKey: "Exampleland",
  name: "Exampleland",
  provinceCount: 3,
  source: { dataset: "ne_10m_admin_1_states_provinces", version: "5.1.2", auditId: "LA-2026-001", derivation: "dissolve-r7" },
  confidence: "documented",
};

/** A minimal VALID claims row (the mutation base — flat, no envelope). */
const goodClaim = {
  neId: 5678,
  name: "Disputedville",
  admin: "Exampleland",
  isoCode: "EX-01~",
  markers: ["iso-tilde"],
  note: null,
  sovA3: "EXA",
  adm0A3: "EXA",
  inProvinceDataset: true,
  confidence: "documented",
};

/** One seeded mutation: where to override, and the expected code+rule. */
interface Mutation {
  base: "province" | "border" | "claim";
  /** Overrides inside `properties` (province/border) or on the flat row (claim). */
  props?: Record<string, unknown>;
  /** Overrides at the Feature root (geometry / the properties envelope). */
  top?: Record<string, unknown>;
  /** Keys to delete from the properties object / flat row first. */
  dropProps?: string[];
  code: LoaderErrorCode;
  rule: string;
}

const MUTATIONS: Mutation[] = [
  // ---- province family (12): every rule ---------------------------------
  { base: "province", props: { neId: 0 }, code: "GEO-LOAD-PROV-ID", rule: "province.neId" },
  { base: "province", props: { neId: 1.5 }, code: "GEO-LOAD-PROV-ID", rule: "province.neId" },
  { base: "province", props: { neId: null }, code: "GEO-LOAD-PROV-ID", rule: "province.neId" },
  { base: "province", props: { name: "" }, code: "GEO-LOAD-PROV-NAME", rule: "province.name" },
  { base: "province", props: { name: null }, code: "GEO-LOAD-PROV-NAME", rule: "province.name" },
  { base: "province", top: { geometry: null }, code: "GEO-LOAD-PROV-GEOMETRY", rule: "province.geometry" },
  {
    base: "province",
    top: {
      geometry: {
        type: "Polygon",
        coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]], // ring not closed
      },
    },
    code: "GEO-LOAD-PROV-GEOMETRY",
    rule: "province.geometry",
  },
  {
    base: "province",
    top: {
      geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [0, 0]]] }, // 3 positions
    },
    code: "GEO-LOAD-PROV-GEOMETRY",
    rule: "province.geometry",
  },
  {
    base: "province",
    top: {
      geometry: { type: "MultiPolygon", coordinates: [] }, // empty multipolygon
    },
    code: "GEO-LOAD-PROV-GEOMETRY",
    rule: "province.geometry",
  },
  { base: "province", props: { admin: 42 }, code: "GEO-LOAD-PROV-NAME", rule: "province.admin" },
  { base: "province", props: {}, dropProps: ["name"], code: "GEO-LOAD-PROV-NAME", rule: "province.name" },
  { base: "province", props: { notAField: true }, dropProps: ["neId"], code: "GEO-LOAD-PROV-ID", rule: "province.neId" },
  // ---- border family (10) ------------------------------------------------
  { base: "border", props: { countryKey: "" }, code: "GEO-LOAD-BORDER-KEY", rule: "border.countryKey" },
  { base: "border", props: {}, dropProps: ["countryKey"], code: "GEO-LOAD-BORDER-KEY", rule: "border.countryKey" },
  { base: "border", props: { name: "" }, code: "GEO-LOAD-BORDER-NAME", rule: "border.name" },
  { base: "border", props: { provinceCount: 0 }, code: "GEO-LOAD-BORDER-COUNT", rule: "border.provinceCount" },
  { base: "border", props: { provinceCount: 2.5 }, code: "GEO-LOAD-BORDER-COUNT", rule: "border.provinceCount" },
  { base: "border", props: { source: { dataset: "x", version: "1", auditId: "", derivation: "d" } }, code: "GEO-LOAD-BORDER-SOURCE", rule: "border.source" },
  { base: "border", props: {}, dropProps: ["source"], code: "GEO-LOAD-BORDER-SOURCE", rule: "border.source" },
  { base: "border", props: { confidence: "" }, code: "GEO-LOAD-BORDER-CONFIDENCE", rule: "border.confidence" },
  { base: "border", top: { geometry: null }, code: "GEO-LOAD-BORDER-GEOMETRY", rule: "border.geometry" },
  { base: "border", top: { geometry: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 1]]] } }, code: "GEO-LOAD-BORDER-GEOMETRY", rule: "border.geometry" },
  // ---- claims family (10) --------------------------------------------------
  { base: "claim", props: { markers: [] }, code: "GEO-LOAD-CLAIM-MARKERS", rule: "claim.markers" },
  { base: "claim", props: { markers: ["nope"] }, code: "GEO-LOAD-CLAIM-MARKERS", rule: "claim.markers" },
  { base: "claim", props: { markers: ["iso-tilde", "iso-tilde"] }, code: "GEO-LOAD-CLAIM-MARKERS", rule: "claim.markers" },
  { base: "claim", props: { confidence: "estimated" }, code: "GEO-LOAD-CLAIM-CONFIDENCE", rule: "claim.confidence" },
  { base: "claim", props: { neId: null, name: null }, code: "GEO-LOAD-CLAIM-IDENTITY", rule: "claim.identity" },
  { base: "claim", props: { note: 7 }, code: "GEO-LOAD-CLAIM-NOTE", rule: "claim.note" },
  { base: "claim", props: {}, dropProps: ["markers"], code: "GEO-LOAD-CLAIM-MARKERS", rule: "claim.markers" },
  { base: "claim", props: { confidence: null }, code: "GEO-LOAD-CLAIM-CONFIDENCE", rule: "claim.confidence" },
  { base: "claim", props: { neId: "abc" }, code: "GEO-LOAD-CLAIM-IDENTITY", rule: "claim.identity" },
  { base: "claim", props: { admin: 42 }, code: "GEO-LOAD-CLAIM-FIELD", rule: "claim.admin" },
];

function applyMutation(m: Mutation): unknown {
  if (m.base === "claim") {
    const row: Record<string, unknown> = { ...goodClaim, ...(m.props ?? {}) };
    for (const k of m.dropProps ?? []) delete row[k];
    return row;
  }
  const props: Record<string, unknown> = {
    ...(m.base === "province" ? goodProvinceProps : goodBorderProps),
  };
  for (const k of m.dropProps ?? []) delete props[k];
  Object.assign(props, m.props ?? {});
  const feature: Record<string, unknown> = {
    type: "Feature",
    properties: props,
    geometry: goodGeometry,
  };
  Object.assign(feature, m.top ?? {});
  return feature;
}

describe("TC-0428 loader errors — 32 seeded malformed records (WBS-008040)", () => {
  it("rejects every seeded mutation with the expected typed code, record id and rule", () => {
    expect(MUTATIONS.length).toBe(32);
    for (const m of MUTATIONS) {
      const row = applyMutation(m);
      const r =
        m.base === "province"
          ? validateProvinceRecord(row)
          : m.base === "border"
            ? validateBorderRecord(row)
            : validateClaimRecord(row);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.error.code).toBe(m.code);
      expect(r.error.rule).toBe(m.rule);
      // the error names the record id (the valid base id survives most
      // mutations; id-mutations name the broken value itself)
      expect(typeof r.error.recordId).toBe("string");
      expect(r.error.recordId.length).toBeGreaterThan(0);
      expect(r.error.detail.length).toBeGreaterThan(0);
    }
  });

  it("covers >= 4 rule types (14 codes / 15 rules across the 3 families)", () => {
    const codes = new Set(MUTATIONS.map((m) => m.code));
    const rules = new Set(MUTATIONS.map((m) => m.rule));
    expect(codes.size).toBeGreaterThanOrEqual(4);
    expect(codes.size).toBe(14);
    expect(rules.size).toBe(15);
  });

  it("rejects non-object rows and broken Feature envelopes with typed errors", () => {
    for (const [fn, row] of [
      [validateProvinceRecord, 42],
      [validateBorderRecord, "x"],
      [validateClaimRecord, null],
    ] as const) {
      const r = fn(row);
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error.code).toBe("GEO-LOAD-ROW-INVALID");
        expect(r.error.rule).toBe("row.object");
      }
    }
    // the Feature envelope rule: properties missing / not an object
    for (const fn of [validateProvinceRecord, validateBorderRecord]) {
      const r = fn({ type: "Feature", geometry: goodGeometry });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.error.code).toBe("GEO-LOAD-ROW-INVALID");
        expect(r.error.rule).toBe("row.properties");
      }
    }
  });

  it("loads 0 malformed records silently: the batch stops at the first bad row with its index", () => {
    // province batch: two valid rows, then a broken name, then more rows
    const batch = [
      { type: "Feature", properties: { ...goodProvinceProps, neId: 1 }, geometry: goodGeometry },
      { type: "Feature", properties: { ...goodProvinceProps, neId: 2 }, geometry: goodGeometry },
      { type: "Feature", properties: { ...goodProvinceProps, neId: 3, name: "" }, geometry: goodGeometry },
      { type: "Feature", properties: { ...goodProvinceProps, neId: 4 }, geometry: goodGeometry },
    ];
    const r = loadProvinceRecords(batch);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.index).toBe(2);
    expect(r.error.code).toBe("GEO-LOAD-PROV-NAME");
    expect(r.error.recordId).toBe("3");

    // duplicate-id batch: the second occurrence is the rejection
    const dup = loadProvinceRecords([
      { type: "Feature", properties: { ...goodProvinceProps, neId: 7 }, geometry: goodGeometry },
      { type: "Feature", properties: { ...goodProvinceProps, neId: 8 }, geometry: goodGeometry },
      { type: "Feature", properties: { ...goodProvinceProps, neId: 7 }, geometry: goodGeometry },
    ]);
    expect(dup.ok).toBe(false);
    if (dup.ok) return;
    expect(dup.error.code).toBe("GEO-LOAD-PROV-DUPLICATE");
    expect(dup.error.index).toBe(2);

    // border duplicate countryKey
    const borderDup = loadBorderRecords([
      { type: "Feature", properties: { ...goodBorderProps }, geometry: goodGeometry },
      { type: "Feature", properties: { ...goodBorderProps, provinceCount: 9 }, geometry: goodGeometry },
    ]);
    expect(borderDup.ok).toBe(false);
    if (borderDup.ok) return;
    expect(borderDup.error.code).toBe("GEO-LOAD-BORDER-DUPLICATE");

    // claims duplicate neId
    const claimDup = loadClaimRecords([goodClaim, { ...goodClaim, markers: ["dispute-note"] }]);
    expect(claimDup.ok).toBe(false);
    if (claimDup.ok) return;
    expect(claimDup.error.code).toBe("GEO-LOAD-CLAIM-DUPLICATE");
  });

  it("loads valid batches completely (every record present, geometry untouched)", () => {
    const prov = loadProvinceRecords([
      { type: "Feature", properties: { ...goodProvinceProps, neId: 1 }, geometry: goodGeometry },
      { type: "Feature", properties: { ...goodProvinceProps, neId: 2, admin: null }, geometry: goodGeometry },
    ]);
    expect(prov.ok).toBe(true);
    if (!prov.ok) return;
    expect(prov.records.length).toBe(2);
    expect(prov.records[1]!.admin).toBe(null);
    expect(prov.records[0]!.geometry).toBe(goodGeometry);

    const border = loadBorderRecords([
      { type: "Feature", properties: { ...goodBorderProps }, geometry: goodGeometry },
    ]);
    expect(border.ok && border.records.length).toBe(1);

    const claim = loadClaimRecords([
      goodClaim,
      { ...goodClaim, neId: 9, name: null, markers: ["dispute-note", "iso-tilde"] },
    ]);
    expect(claim.ok).toBe(true);
    if (!claim.ok) return;
    // marker order is normalised to the canonical emission order
    expect(claim.records[1]!.markers).toEqual(["iso-tilde", "dispute-note"]);
    expect(claim.records[1]!.name).toBe(null);
  });
});

describe("TC-0428 loader errors — committed dataset locks (WBS-008040)", () => {
  it("loads all 4,589 provinces, 252 borders and 196 claims rows clean (0 errors)", () => {
    const prov = loadProvinceRecords(loadProvinces() as unknown[]);
    expect(prov.ok).toBe(true);
    if (!prov.ok) return;
    expect(prov.records.length).toBe(4589);

    const borders = loadBorderRecords(loadBorders() as unknown[]);
    expect(borders.ok).toBe(true);
    if (!borders.ok) return;
    expect(borders.records.length).toBe(252);

    const claims = loadClaimRecords(loadClaims() as unknown[]);
    expect(claims.ok).toBe(true);
    if (!claims.ok) return;
    expect(claims.records.length).toBe(196);
  }, 120000);
});
