/**
 * @tst-id TC-0411
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-008035
 * @tst-wbs WBS-008035
 * @tst-owner GEO
 * @tst-status active
 *
 * Geodesic + equal-area measurement against the independent reference
 * table (WBS-008035 acceptance). The reference fixture
 * tests/fixtures/measure-reference.json was computed with pyproj 3.7.2
 * (Proj.4 / GeographicLib Karney geodesics on WGS84) — an implementation
 * INDEPENDENT of the Vincenty/C-D code under test.
 *
 *  - 10 of 10 city pairs: vincentyDistanceKm agrees with the reference
 *    within 0.1 percent (including the three spec pairs of
 *    GEO#coordinate-systems: Tehran-Moscow / Cairo-Istanbul /
 *    New York-Los Angeles, whose reference rows carry the spec deltas);
 *  - the 2x2-degree box at lat 35: authalicPolygonAreaKm2 within 0.1
 *    percent of both the pyproj value and the spec's ~40,511 km2 — the
 *    planar-Mercator rejection test the CRS decision records;
 *  - 10 of 10 reference provinces: authalicPolygonAreaKm2 within 0.1
 *    percent of the pyproj per-part/hole-aware values;
 *  - every result carries a unit and a method label (0 functions
 *    without a unit field);
 *  - typed errors: out-of-domain coordinates reject with the named code,
 *    never a silently wrong number.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  authalicPolygonAreaKm2,
  vincentyDistanceKm,
  WGS84_AUTHALIC_RADIUS_M,
} from "../src/measure.ts";
import { loadProvinces } from "./geo-data-helper.ts";

interface ReferenceDoc {
  independentImplementation: string;
  cityPairs: {
    from: { name: string; lat: number; lon: number };
    to: { name: string; lat: number; lon: number };
    geodesicKm: number;
    specKm: number | null;
  }[];
  boxArea: { latMin: number; latMax: number; lonMin: number; lonMax: number; authalicKm2: number; specKm2: number };
  provinceAreas: { name: string; admin: string; neId: number; authalicAreaKm2: number }[];
}

const REF = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "measure-reference.json"), "utf8"),
) as ReferenceDoc;

const TOLERANCE = 0.001; // 0.1 percent — the acceptance bound

describe("TC-0411 geodesic distance vs the independent reference table (WBS-008035)", () => {
  it("agrees with pyproj on all 10 reference pairs within 0.1 percent", () => {
    for (const pair of REF.cityPairs) {
      const r = vincentyDistanceKm(
        { lon: pair.from.lon, lat: pair.from.lat },
        { lon: pair.to.lon, lat: pair.to.lat },
      );
      expect(r.ok, `${pair.from.name} -> ${pair.to.name}`).toBe(true);
      if (!r.ok) continue;
      const delta = Math.abs(r.value - pair.geodesicKm) / pair.geodesicKm;
      expect(delta, `${pair.from.name} -> ${pair.to.name}: ${r.value} vs ref ${pair.geodesicKm}`).toBeLessThan(TOLERANCE);
      // acceptance: unit + method on every result
      expect(r.unit).toBe("km");
      expect(r.method).toBe("vincenty-inverse-wgs84");
    }
  });

  it("reproduces the three spec pairs of GEO#coordinate-systems within 0.1 percent", () => {
    const specPairs = REF.cityPairs.filter((p) => p.specKm !== null);
    expect(specPairs.length).toBe(3);
    for (const pair of specPairs) {
      const r = vincentyDistanceKm(
        { lon: pair.from.lon, lat: pair.from.lat },
        { lon: pair.to.lon, lat: pair.to.lat },
      );
      expect(r.ok).toBe(true);
      if (!r.ok || pair.specKm === null) continue;
      const delta = Math.abs(r.value - pair.specKm) / pair.specKm;
      expect(delta, `${pair.from.name} -> ${pair.to.name} vs spec ${pair.specKm}`).toBeLessThan(TOLERANCE);
    }
  });

  it("returns exact zero for identical positions and rejects out-of-domain coordinates", () => {
    const same = vincentyDistanceKm({ lon: 51.389, lat: 35.6892 }, { lon: 51.389, lat: 35.6892 });
    expect(same.ok && same.value).toBe(0);

    const bad = vincentyDistanceKm({ lon: 0, lat: 0 }, { lon: 0, lat: 91 });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe("GEO-MEASURE-COORD-OUT-OF-RANGE");

    const badLon = vincentyDistanceKm({ lon: -181, lat: 0 }, { lon: 0, lat: 0 });
    expect(badLon.ok).toBe(false);
  });
});

describe("TC-0411 authalic equal-area measurement (WBS-008035)", () => {
  it("matches the spec 2x2-degree box at lat 35 within 0.1 percent (planar Mercator rejection)", () => {
    const b = REF.boxArea;
    const ring = [
      [b.lonMin, b.latMin],
      [b.lonMax, b.latMin],
      [b.lonMax, b.latMax],
      [b.lonMin, b.latMax],
    ];
    const r = authalicPolygonAreaKm2({ type: "Polygon", coordinates: [ring] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // vs the independent implementation AND vs the spec's recorded value
    expect(Math.abs(r.value - b.authalicKm2) / b.authalicKm2).toBeLessThan(TOLERANCE);
    expect(Math.abs(r.value - b.specKm2) / b.specKm2).toBeLessThan(TOLERANCE);
    expect(r.unit).toBe("km2");
    expect(r.method).toBe("authalic-sphere-wgs84");
  });

  it("uses the WGS84 authalic radius (6371007.181 m)", () => {
    expect(Math.abs(WGS84_AUTHALIC_RADIUS_M - 6371007.181)).toBeLessThan(0.001);
  });

  it("subtracts holes and sums multipolygon parts (per-part semantics)", () => {
    // outer square ~2x2 degrees at the equator with a half-size hole
    const outer = [
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ];
    const hole = [
      [0.5, 0.5],
      [1.5, 0.5],
      [1.5, 1.5],
      [0.5, 1.5],
    ];
    const partFull = authalicPolygonAreaKm2({ type: "Polygon", coordinates: [outer] });
    const holeAlone = authalicPolygonAreaKm2({ type: "Polygon", coordinates: [hole] });
    const withHole = authalicPolygonAreaKm2({ type: "Polygon", coordinates: [outer, hole] });
    const shiftedHole = authalicPolygonAreaKm2({
      type: "Polygon",
      coordinates: [hole.map((p) => [p[0]! + 10, p[1]! + 10])],
    });
    const multi = authalicPolygonAreaKm2({
      type: "MultiPolygon",
      coordinates: [[outer], [hole.map((p) => [p[0]! + 10, p[1]! + 10])]],
    });
    expect(partFull.ok && holeAlone.ok && withHole.ok && shiftedHole.ok && multi.ok).toBe(true);
    if (!partFull.ok || !holeAlone.ok || !withHole.ok || !shiftedHole.ok || !multi.ok) return;
    // hole subtraction: withHole == partFull - holeAlone (exact combination)
    expect(Math.abs(withHole.value - (partFull.value - holeAlone.value))).toBeLessThan(1e-9);
    // at the equator the half-size hole is ~a quarter of the 2x2 square
    expect(Math.abs(holeAlone.value / partFull.value - 0.25)).toBeLessThan(0.001);
    // part summing: multi == partFull + shiftedHole (exact combination; the
    // shifted part sits at a higher latitude band so its area differs from
    // the equator hole — the SUM, not the ratio, is the semantics under test)
    expect(Math.abs(multi.value - (partFull.value + shiftedHole.value))).toBeLessThan(1e-9);
  });

  it("rejects degenerate geometries with the named error", () => {
    const r = authalicPolygonAreaKm2({ type: "Polygon", coordinates: [[[0, 0], [1, 1]]] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("GEO-MEASURE-AREA-DEGENERATE");
  });
});

describe("TC-0411 authalic areas of the 10 reference provinces (WBS-008035 + WBS-008051 reconciliation basis)", () => {
  it("matches pyproj on all 10 reference provinces within 0.1 percent", () => {
    // NOTE: provinces are matched by their unique neId, never by name —
    // names are not unique in the dataset (three Amazonas, two Luxembourg).
    const provinces = new Map(loadProvinces().map((f) => [f.properties.neId, f]));
    for (const ref of REF.provinceAreas) {
      const f = provinces.get(ref.neId);
      expect(f, `province neId ${ref.neId} (${ref.name}) present in the committed dataset`).toBeDefined();
      if (!f?.geometry) continue;
      const r = authalicPolygonAreaKm2(f.geometry);
      expect(r.ok, ref.name).toBe(true);
      if (!r.ok) continue;
      const delta = Math.abs(r.value - ref.authalicAreaKm2) / ref.authalicAreaKm2;
      expect(delta, `${ref.name}: ${r.value} vs ref ${ref.authalicAreaKm2}`).toBeLessThan(TOLERANCE);
    }
  });
});
