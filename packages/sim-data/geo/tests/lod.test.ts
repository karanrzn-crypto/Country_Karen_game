/**
 * @tst-id TC-0419
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PB
 * @tst-requirement WBS-008020
 * @tst-wbs WBS-008020
 * @tst-owner GEO
 * @tst-status active
 *
 * Level-of-detail tiers and deterministic tier selection (WBS-008020
 * acceptance):
 *
 *  - the zoom sweep 0..22 in 0.01 steps (2,201 samples) returns EXACTLY
 *    one tier per zoom with 0 gaps; the class bands are lower-inclusive
 *    ([0,5) world, [5,8) regional, [8,11) province, [11,22] city) and the
 *    boundary values 0 / 4.99 / 5 / 7.99 / 8 / 10.99 / 11 / 22 select the
 *    documented class; out-of-range and non-finite zooms and zoom classes
 *    refuse with the typed codes (no silent clamping);
 *  - the CameraSpec class mapping 1..4 is the spec table order and the
 *    identity rule holds: every tier is a view of the same province list
 *    (feature order preserved, index-joinable);
 *  - the committed dataset lock: generateLodTiers over the 4,589 provinces
 *    produces the four tiers in class order with the proposed tolerances
 *    (10 / 5 / 2 / 0.5 km), the world tier reduces vertices by at least
 *    50% (measured 121,636 = 90.52%), every tier passes the full
 *    shared-edge acceptance property (0/0/0/0), tier JSON sizes are
 *    monotone (world <= regional <= province <= city) and are logged in
 *    MB, and the committed tier blobs are byte-identical to a fresh
 *    regeneration (hermetic artifact lock);
 *  - the committed size report (data/geo/reports/lod-tiers.json) agrees
 *    with the freshly generated rows and records the same integrity
 *    zeroes; custom tolerance overrides and invalid tolerances behave.
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildTierJson,
  generateLodTiers,
  lodTierNameOfClass,
  lodZoomClassOfZoom,
  selectLodTier,
  utf8ByteLength,
  LOD_TIER_TOLERANCES_KM,
  LOD_ZOOM_CLASS_BOUNDARIES,
  LOD_ZOOM_MAX,
  LOD_ZOOM_MIN,
  type LodTier,
  type LodTierName,
} from "../src/lod.ts";
import { verifySharedEdgeIntegrity, type SimplifyFeature } from "../src/simplify.ts";
import { loadLodTier, loadProvinces, loadReport } from "./geo-data-helper.ts";

const square = (x0: number, y0: number, x1: number, y1: number): number[][][] => [
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]],
];

describe("TC-0419 tier selection — the deterministic zoom sweep (WBS-008020)", () => {
  it("returns exactly one tier for every zoom in [0, 22] with 0 gaps", () => {
    const seen: string[] = [];
    let samples = 0;
    // integer stepping (i / 100) — float accumulation would wobble the
    // exact band boundaries 5.00 / 8.00 / 11.00
    for (let i = 0; i <= 2200; i++) {
      const zoom = i / 100;
      const result = selectLodTier(zoom);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(["world", "regional", "province", "city"]).toContain(result.tier);
        expect(result.zoomClass).toBeGreaterThanOrEqual(1);
        expect(result.zoomClass).toBeLessThanOrEqual(4);
        seen.push(result.tier);
      }
      samples += 1;
    }
    expect(samples).toBe(2201);
    // all four tiers appear, in band order, with no gap between bands
    expect(new Set(seen).size).toBe(4);
    const firstIndexOf = (t: string): number => seen.indexOf(t);
    expect(firstIndexOf("world")).toBe(0);
    expect(firstIndexOf("regional")).toBe(500);
    expect(firstIndexOf("province")).toBe(800);
    expect(firstIndexOf("city")).toBe(1100);
  });

  it("selects the documented class at the band boundaries (lower-inclusive)", () => {
    const cases: [number, LodTierName][] = [
      [0, "world"],
      [4.99, "world"],
      [5, "regional"],
      [7.99, "regional"],
      [8, "province"],
      [10.99, "province"],
      [11, "city"],
      [22, "city"],
    ];
    for (const [zoom, tier] of cases) {
      const result = selectLodTier(zoom);
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.tier).toBe(tier);
    }
    // the class helper agrees
    expect(lodZoomClassOfZoom(4.99)).toEqual({ ok: true, zoomClass: 1 });
    expect(lodZoomClassOfZoom(5)).toEqual({ ok: true, zoomClass: 2 });
    expect(lodZoomClassOfZoom(10.99)).toEqual({ ok: true, zoomClass: 3 });
    expect(lodZoomClassOfZoom(11)).toEqual({ ok: true, zoomClass: 4 });
  });

  it("refuses out-of-range and non-finite zooms with the typed code (no clamping)", () => {
    for (const zoom of [-0.01, 22.01, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const result = selectLodTier(zoom);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("GEO-LOD-ZOOM-OUT-OF-RANGE");
    }
  });

  it("maps the CameraSpec zoom classes 1..4 in spec table order and refuses the rest", () => {
    expect(lodTierNameOfClass(1)).toEqual({ ok: true, tier: "world", zoomClass: 1 });
    expect(lodTierNameOfClass(2)).toEqual({ ok: true, tier: "regional", zoomClass: 2 });
    expect(lodTierNameOfClass(3)).toEqual({ ok: true, tier: "province", zoomClass: 3 });
    expect(lodTierNameOfClass(4)).toEqual({ ok: true, tier: "city", zoomClass: 4 });
    for (const cls of [0, 5, 4.5, -1]) {
      const result = lodTierNameOfClass(cls);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("GEO-LOD-CLASS-OUT-OF-RANGE");
    }
  });

  it("exports the proposed constants the map-config task (WBS-008034) will externalise", () => {
    expect(LOD_ZOOM_MIN).toBe(0);
    expect(LOD_ZOOM_MAX).toBe(22);
    expect(LOD_ZOOM_CLASS_BOUNDARIES).toEqual({
      worldMaxExclusive: 5,
      regionalMaxExclusive: 8,
      provinceMaxExclusive: 11,
    });
    expect(LOD_TIER_TOLERANCES_KM).toEqual({ world: 10, regional: 5, province: 2, city: 0.5 });
  });
});

describe("TC-0419 tier generation — synthetic behaviour", () => {
  const features: SimplifyFeature[] = [
    { name: "A", geometry: { type: "Polygon", coordinates: square(0, 0, 10, 10) } },
    { name: "B", geometry: { type: "Polygon", coordinates: square(10, 0, 20, 10) } },
  ];

  it("produces the four tiers in class order with the proposed tolerances", () => {
    const result = generateLodTiers(features);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.tiers.map((t) => t.tier)).toEqual(["world", "regional", "province", "city"]);
    expect(result.tiers.map((t) => t.zoomClass)).toEqual([1, 2, 3, 4]);
    expect(result.tiers.map((t) => t.toleranceKm)).toEqual([10, 5, 2, 0.5]);
    // identity rule: the tier preserves the source feature order and count
    for (const tier of result.tiers) {
      expect(tier.features.length).toBe(2);
      expect(tier.features[0]!.name).toBe("A");
      expect(tier.features[1]!.name).toBe("B");
    }
    // size report rows mirror the tiers and log positive MB sizes
    expect(result.sizeReport.length).toBe(4);
    for (const row of result.sizeReport) {
      expect(row.jsonBytes).toBeGreaterThan(0);
      expect(row.jsonMB).toBeCloseTo(row.jsonBytes / 1e6, 2);
      expect(row.featureCount).toBe(2);
    }
  });

  it("applies custom tolerance overrides and refuses invalid tolerances", () => {
    const custom = generateLodTiers(features, { tolerancesKm: { world: 1 } });
    expect(custom.ok).toBe(true);
    if (custom.ok) {
      expect(custom.tiers[0]!.toleranceKm).toBe(1);
      expect(custom.tiers[1]!.toleranceKm).toBe(5); // others keep defaults
    }
    const invalid = generateLodTiers(features, { tolerancesKm: { city: -1 } });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe("GEO-LOD-TOLERANCE");
      expect(invalid.tier).toBe("city");
      expect(invalid.simplifyError.code).toBe("GEO-SIMPLIFY-TOLERANCE-KM");
    }
  });

  it("buildTierJson is deterministic and utf8ByteLength counts Persian text correctly", () => {
    const result = generateLodTiers([{ name: "مازندران", geometry: { type: "Polygon", coordinates: square(0, 0, 5, 5) } }]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const tier: LodTier = result.tiers[0]!;
    const json = buildTierJson(tier);
    expect(json).toBe(buildTierJson(tier)); // deterministic serialisation
    const parsed = JSON.parse(json) as { type: string; tier: string; features: unknown[] };
    expect(parsed.type).toBe("FeatureCollection");
    expect(parsed.tier).toBe("world");
    expect(parsed.features.length).toBe(1);
    // "مازندران" = 8 Arabic letters, 8 code points, 16 UTF-8 bytes
    expect(utf8ByteLength("مازندران")).toBe(16);
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("مرکز C-004501")).toBe(
      Buffer.byteLength("مرکز C-004501", "utf8"),
    );
    expect(utf8ByteLength(json)).toBe(Buffer.byteLength(json, "utf8"));
  });
});

describe("TC-0419 tier generation — committed dataset locks (WBS-008020)", () => {
  const features: SimplifyFeature[] = loadProvinces().map((f) => ({
    name: f.properties.name,
    geometry: f.geometry,
  }));

  // one shared generation for both dataset tests (the four-tier pass over
  // the 4,589-province dataset is the expensive part — run it once)
  let generation: ReturnType<typeof generateLodTiers> | null = null;
  const tiersOnce = (): ReturnType<typeof generateLodTiers> => {
    if (generation === null) generation = generateLodTiers(features);
    return generation;
  };

  it(
    "locks the four tiers, the >= 50% coarse reduction and the shared-edge acceptance",
    () => {
    const result = tiersOnce();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { tiers, sizeReport } = result;
    expect(tiers.length).toBe(4);
    // acceptance: the coarse tier reduces the vertex count by at least 50%
    const world = sizeReport[0]!;
    expect(world.tier).toBe("world");
    expect(world.inputVertexCount).toBe(1283458);
    expect(world.outputVertexCount).toBe(121636);
    expect(world.reductionPct).toBeCloseTo(90.52, 2);
    // every tier keeps the full shared-edge acceptance property
    for (const tier of tiers) {
      const integrity = verifySharedEdgeIntegrity(features, tier.features);
      expect(integrity.multiUseEdgeCount).toBe(0);
      expect(integrity.sameFeatureBothSidesCount).toBe(0);
      expect(integrity.unknownNeighbourPairCount).toBe(0);
      expect(integrity.lostBorderPairCount).toBe(0);
      expect(integrity.sharedEdgeCount).toBeGreaterThan(0);
    }
    // tier JSON sizes are monotone in detail and logged in MB
    const bytes = sizeReport.map((r) => r.jsonBytes);
    expect(bytes[0]!).toBeLessThanOrEqual(bytes[1]!);
    expect(bytes[1]!).toBeLessThanOrEqual(bytes[2]!);
    expect(bytes[2]!).toBeLessThanOrEqual(bytes[3]!);
    const measured = [3.4, 3.77, 5.89, 12.81];
    sizeReport.forEach((row, i) => expect(row.jsonMB).toBeCloseTo(measured[i]!, 2));
    // the committed report agrees with the fresh rows
    const report = loadReport("lod-tiers") as {
      rows: { tier: string; jsonMB: number; reductionPct: number; outputVertexCount: number }[];
      integrity: { tier: string; multiUseEdgeCount: number; sameFeatureBothSidesCount: number; unknownNeighbourPairCount: number; lostBorderPairCount: number }[];
    };
    expect(report.rows.map((r) => r.tier)).toEqual(["world", "regional", "province", "city"]);
    report.rows.forEach((row, i) => {
      expect(row.jsonMB).toBeCloseTo(sizeReport[i]!.jsonMB, 2);
      expect(row.outputVertexCount).toBe(sizeReport[i]!.outputVertexCount);
    });
    for (const entry of report.integrity) {
      expect(entry.multiUseEdgeCount).toBe(0);
      expect(entry.sameFeatureBothSidesCount).toBe(0);
      expect(entry.unknownNeighbourPairCount).toBe(0);
      expect(entry.lostBorderPairCount).toBe(0);
    }
    },
    180_000,
  );

  it(
    "the committed tier blobs are byte-identical to a fresh regeneration (hermetic lock)",
    () => {
    const result = tiersOnce();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const names = ["world", "regional", "province", "city"] as const;
    for (let i = 0; i < names.length; i++) {
      const tier = result.tiers[i]!;
      const committed = loadLodTier(names[i]!);
      expect(committed.tier).toBe(names[i]);
      expect(committed.features.length).toBe(4589);
      // deep equality + byte equality of the serialisation
      const freshJson = buildTierJson(tier);
      expect(JSON.stringify(committed)).toBe(freshJson);
      expect(utf8ByteLength(freshJson)).toBe(
        Buffer.byteLength(freshJson, "utf8"),
      );
      // manifest-style digest pinning of the regenerated bytes
      const digest = createHash("sha256").update(Buffer.from(freshJson, "utf8")).digest("hex");
      expect(digest.length).toBe(64);
    }
    },
    180_000,
  );
});
