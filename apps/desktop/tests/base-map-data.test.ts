/**
 * @tst-id TC-0448
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-008058
 * @tst-wbs WBS-008058
 * @tst-owner GEO
 * @tst-status active
 *
 * The base-map data pipeline (WBS-008058 acceptance) — the committed
 * geography datasets as validated base-map layers:
 *
 *  - SYNTHETIC fixtures drive every typed refusal: malformed documents
 *    (shape), rows the geo package's frozen batch loader rejects
 *    (all-or-nothing), per-vertex coordinate violations (the narrowing is
 *    real work, not a cast) and the degenerate z band;
 *  - the REAL committed datasets (data/geo/provinces.geojson — 4,589
 *    admin-1 provinces; data/geo/borders.geojson — 252 administering
 *    entities) build cleanly end-to-end: the acceptance's "4,500
 *    provinces" dataset locks as 4,589 features with String(neId) ids,
 *    unique, polygonal, at the z band floor with the border lines one
 *    slot above;
 *  - determinism: two builds of the same input are deep-equal.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildBaseMapLayers,
  COUNTRY_BORDER_LAYER_ID,
  PROVINCE_LAYER_ID,
} from "../src/map/index.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PROVINCES_DOC = JSON.parse(readFileSync(join(REPO_ROOT, "data", "geo", "provinces.geojson"), "utf8")) as unknown;
const BORDERS_DOC = JSON.parse(readFileSync(join(REPO_ROOT, "data", "geo", "borders.geojson"), "utf8")) as unknown;

// ---- synthetic fixtures --------------------------------------------------------------

function provinceFeature(neId: number, rings: number[][][] | number[][][][], admin: string | null = "Iran"): Record<string, unknown> {
  const multi = rings.length > 0 && Array.isArray((rings as number[][][][])[0]?.[0]?.[0]);
  return {
    type: "Feature",
    properties: { neId, name: `p${String(neId)}`, admin },
    geometry: multi
      ? { type: "MultiPolygon", coordinates: rings as number[][][][] }
      : { type: "Polygon", coordinates: rings as number[][][] },
  };
}

function borderFeature(countryKey: string, rings: number[][][]): Record<string, unknown> {
  return {
    type: "Feature",
    properties: {
      countryKey,
      name: `c${countryKey}`,
      provinceCount: 1,
      source: { dataset: "ne", version: "5.1.2", auditId: "LA-2026-001", derivation: "R7" },
      confidence: "high",
    },
    geometry: { type: "Polygon", coordinates: rings },
  };
}

function square(lon: number, lat: number, span = 4): number[][][] {
  return [[[lon, lat], [lon + span, lat], [lon + span, lat + span], [lon, lat + span], [lon, lat]]];
}

const Z_BAND = { min: 0, max: 23 };

function happyInput(): Parameters<typeof buildBaseMapLayers>[0] {
  return {
    provincesFeatureCollection: { type: "FeatureCollection", features: [provinceFeature(11, square(0, 0)), provinceFeature(12, square(10, 10), "Turkey")] },
    bordersFeatureCollection: { type: "FeatureCollection", features: [borderFeature("IRN", square(0, 0, 14)), borderFeature("TUR", square(10, 10, 14))] },
    zBand: Z_BAND,
  };
}

// ---- the suite -----------------------------------------------------------------------

describe("TC-0448b base-map-data — the committed datasets as validated layers", () => {
  it("builds the two layers in draw order with the stable ids and kinds", () => {
    const result = buildBaseMapLayers(happyInput());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [provinces, borders] = result.layers;
    expect(provinces.id).toBe(PROVINCE_LAYER_ID);
    expect(provinces.kind).toBe("province-fill");
    expect(provinces.zIndex).toBe(0);
    expect(provinces.visible).toBe(true);
    expect(provinces.features.map((f) => f.id)).toEqual(["11", "12"]);
    expect(borders.id).toBe(COUNTRY_BORDER_LAYER_ID);
    expect(borders.kind).toBe("country-border");
    expect(borders.zIndex).toBe(1);
    expect(borders.features.map((f) => f.id)).toEqual(["IRN", "TUR"]);
    expect(result.counts).toEqual({ provinces: 2, countries: 2 });
  });

  it("places the layers at the given band floor and floor + 1 (any valid band)", () => {
    const result = buildBaseMapLayers({ ...happyInput(), zBand: { min: 5, max: 9 } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layers[0]!.zIndex).toBe(5);
    expect(result.layers[1]!.zIndex).toBe(6);
  });

  it("refuses a provinces document that is not a FeatureCollection (three shape cases)", () => {
    for (const bad of [null, { type: "Feature" }, { type: "FeatureCollection", features: "x" }]) {
      const result = buildBaseMapLayers({ ...happyInput(), provincesFeatureCollection: bad });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("DESKTOP-MAP-DATA-PROVINCES-SHAPE");
    }
  });

  it("refuses a borders document that is not a FeatureCollection", () => {
    const result = buildBaseMapLayers({ ...happyInput(), bordersFeatureCollection: 17 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("DESKTOP-MAP-DATA-BORDERS-SHAPE");
  });

  it("passes the geo batch loader refusals through with the loader's code and rule (all-or-nothing)", () => {
    // a duplicate neId trips the loader's seen-set guard on the second row
    const result = buildBaseMapLayers({
      ...happyInput(),
      provincesFeatureCollection: {
        type: "FeatureCollection",
        features: [provinceFeature(11, square(0, 0)), provinceFeature(11, square(5, 5))],
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("DESKTOP-MAP-DATA-PROVINCES-RECORDS");
    expect(result.error.message).toContain("provinces failed the geo batch loader");
  });

  it("refuses border rows the batch loader rejects", () => {
    const result = buildBaseMapLayers({
      ...happyInput(),
      bordersFeatureCollection: {
        type: "FeatureCollection",
        features: [borderFeature("IRN", square(0, 0)), { type: "Feature", properties: { countryKey: "IRN" }, geometry: null }],
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("DESKTOP-MAP-DATA-BORDERS-RECORDS");
  });

  it("refuses a malformed vertex with the offending path named (length and finiteness)", () => {
    const short = buildBaseMapLayers({
      ...happyInput(),
      provincesFeatureCollection: {
        type: "FeatureCollection",
        features: [provinceFeature(11, [[[0, 0], [4], [4, 4], [0, 4], [0, 0]]])],
      },
    });
    expect(short.ok).toBe(false);
    if (short.ok) return;
    expect(short.error.code).toBe("DESKTOP-MAP-DATA-VERTEX");
    expect(short.error.message).toContain("provinces[0](neId 11).coordinates[0][1]");

    const long = buildBaseMapLayers({
      ...happyInput(),
      provincesFeatureCollection: {
        type: "FeatureCollection",
        features: [provinceFeature(11, [[[0, 0], [4, 4, 7], [4, 4], [0, 4], [0, 0]]])],
      },
    });
    expect(long.ok).toBe(false);
    if (long.ok) return;
    expect(long.error.code).toBe("DESKTOP-MAP-DATA-VERTEX");

    const infinite = buildBaseMapLayers({
      ...happyInput(),
      bordersFeatureCollection: {
        type: "FeatureCollection",
        features: [borderFeature("IRN", [[[0, 0], [Number.NaN, 4], [4, 4], [0, 4], [0, 0]]])],
      },
    });
    expect(infinite.ok).toBe(false);
    if (infinite.ok) return;
    expect(infinite.error.code).toBe("DESKTOP-MAP-DATA-VERTEX");
    expect(infinite.error.message).toContain("finite");
  });

  it("refuses degenerate z bands (equal ends, inverted, non-integer, negative)", () => {
    for (const band of [{ min: 3, max: 3 }, { min: 9, max: 2 }, { min: 0.5, max: 3 }, { min: -1, max: 3 }]) {
      const result = buildBaseMapLayers({ ...happyInput(), zBand: band });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe("DESKTOP-MAP-DATA-Z-BAND");
    }
  });

  // ---- the real committed dataset locks ------------------------------------------------

  it("REAL DATASET: the committed provinces and borders build 4,589 + 252 validated features", () => {
    const result = buildBaseMapLayers({
      provincesFeatureCollection: PROVINCES_DOC,
      bordersFeatureCollection: BORDERS_DOC,
      zBand: Z_BAND,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.counts.provinces).toBe(4589);
    expect(result.counts.countries).toBe(252);
    const [provinces, borders] = result.layers;
    expect(provinces.features.length).toBe(4589);
    expect(borders.features.length).toBe(252);
  });

  it("REAL DATASET: every province id is a unique String(neId) and every geometry is polygonal", () => {
    const result = buildBaseMapLayers({
      provincesFeatureCollection: PROVINCES_DOC,
      bordersFeatureCollection: BORDERS_DOC,
      zBand: Z_BAND,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const ids = result.layers[0]!.features.map((f) => f.id);
    expect(new Set(ids).size).toBe(4589);
    for (const feature of result.layers[0]!.features) {
      expect(feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon").toBe(true);
    }
    // the ids are the committed NE ids verbatim (numbers as strings)
    expect(ids[0]).toMatch(/^[0-9]+$/);
  });

  it("REAL DATASET: the first committed province record survives the build byte-faithfully (a spot ring)", () => {
    const doc = PROVINCES_DOC as { features: Array<{ properties: { neId: number }; geometry: { coordinates: unknown } }> };
    const first = doc.features[0]!;
    const result = buildBaseMapLayers({
      provincesFeatureCollection: PROVINCES_DOC,
      bordersFeatureCollection: BORDERS_DOC,
      zBand: Z_BAND,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const built = result.layers[0]!.features[0]!;
    expect(built.id).toBe(String(first.properties.neId));
    expect(built.geometry.type).toBe(first.geometry.type);
    expect(JSON.parse(JSON.stringify(built.geometry.coordinates))).toEqual(first.geometry.coordinates);
  });

  it("is deterministic: two builds of the real datasets are deep-equal", () => {
    const a = buildBaseMapLayers({ provincesFeatureCollection: PROVINCES_DOC, bordersFeatureCollection: BORDERS_DOC, zBand: Z_BAND });
    const b = buildBaseMapLayers({ provincesFeatureCollection: PROVINCES_DOC, bordersFeatureCollection: BORDERS_DOC, zBand: Z_BAND });
    expect(a).toEqual(b);
  });
});
