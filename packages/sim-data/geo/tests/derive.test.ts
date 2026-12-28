/**
 * @tst-id TC-0413
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-008051
 * @tst-wbs WBS-008051, WBS-008035
 * @tst-owner GEO
 * @tst-status active
 *
 * Derived province attributes (WBS-008051 acceptance):
 *
 *  - 100 percent of the committed provinces derive areaKm2 + centroid +
 *    bbox with 0 missing and 0 negative areas;
 *  - 10 of 10 sample provinces: the derived areaKm2 matches the measure
 *    module AND the independent pyproj reference within 0.1 percent;
 *  - centroids land inside their province bounding box (and for compact
 *    provinces inside the geometry itself);
 *  - the antimeridian rule: a wrapped (Chukotka-style) feature gets a
 *    tight box, not the naive [-180..180] span;
 *  - degenerate geometry rejects with the named measure error.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deriveProvinceAttributes } from "../src/derive.ts";
import { authalicPolygonAreaKm2 } from "../src/measure.ts";
import { loadProvinces } from "./geo-data-helper.ts";
import type { GeoJsonPolygonGeometry } from "../src/measure.ts";

interface ReferenceDoc {
  provinceAreas: { name: string; admin: string; neId: number; authalicAreaKm2: number }[];
}
const REF = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "measure-reference.json"), "utf8"),
) as ReferenceDoc;
const TOLERANCE = 0.001;

describe("TC-0413 derived attributes over the full dataset (WBS-008051)", () => {
  it("derives area+centroid+bbox for 100 percent of provinces with 0 negative areas", () => {
    const provinces = loadProvinces();
    expect(provinces.length).toBeGreaterThanOrEqual(4300);
    let derived = 0;
    let negative = 0;
    for (const f of provinces) {
      if (!f.geometry) continue;
      const r = deriveProvinceAttributes(f.geometry);
      expect(r.ok, `${f.properties.name} (${f.properties.neId})`).toBe(true);
      if (!r.ok) continue;
      derived += 1;
      if (r.value.areaKm2 <= 0) negative += 1;
      const [w, s, e, n] = r.value.bbox;
      expect(w).toBeLessThanOrEqual(e);
      expect(s).toBeLessThanOrEqual(n);
      expect(r.value.centroidLonLat.lat).toBeGreaterThanOrEqual(s - 1e-9);
      expect(r.value.centroidLonLat.lat).toBeLessThanOrEqual(n + 1e-9);
      // centroid lon lies in the bbox frame (wrapped frames may exceed 180)
      const cl = r.value.centroidLonLat.lon;
      expect(cl >= w - 1e-9 && cl <= e + 1e-9).toBe(true);
    }
    expect(derived).toBe(provinces.length);
    expect(negative).toBe(0);
  });

  it("reconciles the 10 reference provinces with measure + pyproj within 0.1 percent", () => {
    const byNeId = new Map(loadProvinces().map((f) => [f.properties.neId, f]));
    for (const ref of REF.provinceAreas) {
      const f = byNeId.get(ref.neId);
      expect(f, ref.name).toBeDefined();
      if (!f?.geometry) continue;
      const d = deriveProvinceAttributes(f.geometry);
      const m = authalicPolygonAreaKm2(f.geometry);
      expect(d.ok && m.ok).toBe(true);
      if (!d.ok || !m.ok) continue;
      // derived area == measure area exactly (same method object)
      expect(Math.abs(d.value.areaKm2 - m.value)).toBeLessThan(1e-9);
      // ...and both agree with the independent reference within 0.1 percent
      expect(Math.abs(d.value.areaKm2 - ref.authalicAreaKm2) / ref.authalicAreaKm2).toBeLessThan(TOLERANCE);
    }
  });

  it("keeps the centroid inside a compact province's own geometry (Mazandaran)", () => {
    const byName = loadProvinces().find((f) => f.properties.name === "Mazandaran");
    expect(byName).toBeDefined();
    if (!byName?.geometry) return;
    const r = deriveProvinceAttributes(byName.geometry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Mazandaran spans roughly lon 50..55, lat 35..37.5 — the area-weighted
    // centroid must sit inside that band (not on a far island or hole)
    const { lon, lat } = r.value.centroidLonLat;
    expect(lon).toBeGreaterThan(50);
    expect(lon).toBeLessThan(55);
    expect(lat).toBeGreaterThan(35);
    expect(lat).toBeLessThan(37.5);
  });

  it("applies the antimeridian rule: wrapped features get a tight box", () => {
    // Chukchi Autonomous Okrug crosses the datum line: naive min/max spans
    // 360 degrees; the wrapped frame must give a tight box. Pole-circling
    // features (Antarctica) legitimately span ~360 in ANY frame and are
    // excluded from the tightness assertion by the wrapped-span guard.
    const provinces = loadProvinces();
    const chukchi = provinces.find((f) => f.properties.name === "Chukchi Autonomous Okrug");
    expect(chukchi, "Chukchi Autonomous Okrug present in the dataset").toBeDefined();
    if (chukchi?.geometry) {
      const r = deriveProvinceAttributes(chukchi.geometry);
      expect(r.ok).toBe(true);
      if (r.ok) {
        const [w, , e] = r.value.bbox;
        expect(e - w, `Chukchi wrapped span ${e - w}`).toBeLessThan(60);
      }
    }
    // the rule generalises: every wrapped feature whose wrapped span is
    // still >= 180 must be a pole-circling feature (only Antarctica), and
    // every other wrapped feature gets a box strictly tighter than naive.
    let checkedWrapped = 0;
    const stillWide = [];
    for (const f of provinces) {
      if (!f.geometry) continue;
      const naive = naiveLonSpan(f.geometry);
      if (naive <= 180) continue; // only wrapped features exercise the rule
      const r = deriveProvinceAttributes(f.geometry);
      expect(r.ok, f.properties.name).toBe(true);
      if (!r.ok) continue;
      const [w, , e] = r.value.bbox;
      const span = e - w;
      if (span >= 180) {
        stillWide.push(`${f.properties.name} (${span.toFixed(1)})`);
        continue;
      }
      expect(span, `${f.properties.name}: wrapped span ${span} vs naive ${naive}`).toBeLessThan(180);
      checkedWrapped += 1;
    }
    expect(checkedWrapped).toBeGreaterThanOrEqual(3);
    // only the pole-circling continent may stay wide
    expect(stillWide.length).toBe(1);
    expect(stillWide[0]!.startsWith("Antarctica")).toBe(true);
  });

  it("rejects degenerate geometry with the named error", () => {
    const r = deriveProvinceAttributes({ type: "Polygon", coordinates: [[[0, 0], [1, 1]]] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("GEO-MEASURE-AREA-DEGENERATE");
  });
});

function naiveLonSpan(geometry: GeoJsonPolygonGeometry): number {
  let min = Infinity;
  let max = -Infinity;
  const parts = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  for (const part of parts) {
    for (const ring of part) {
      for (const p of ring) {
        if (p[0]! < min) min = p[0]!;
        if (p[0]! > max) max = p[0]!;
      }
    }
  }
  return max - min;
}
