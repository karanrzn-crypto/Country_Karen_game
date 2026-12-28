/**
 * @tst-id TC-0414
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-008036
 * @tst-wbs WBS-008036
 * @tst-owner GEO
 * @tst-status active
 *
 * EPSG:3857 projection round-trip over ALL committed province vertices
 * (WBS-008036 acceptance; catalog row TC-0052 was pre-assigned to this
 * task but the file-stamp practice of the P04 waves had already carried
 * TC-0052 on the SAV container suite — this suite continues the sequential
 * stamp practice and the divergence is recorded in the P05-RV-1 review).
 *
 * The Web Mercator formulas below are the reference definition of the CRS
 * (EPSG registry: x = R*lon, y = R*ln(tan(pi/4+lat/2)) on the WGS84 sphere
 * of radius 6378137 m). render-map owns the PRODUCTION display transform
 * (ADR-0002) and must satisfy this same round-trip contract — the clamp
 * rule and the 1 mm gate live here as the frozen reference behaviour.
 *
 *  - every vertex of the 4,589 committed provinces (>= 4,300 per the
 *    acceptance) is projected to EPSG:3857 and back;
 *  - in-domain vertices: round-trip error <= 1 mm for 100 percent of them
 *    (observed maximum is ~6e-9 m — the gate has a 5-order-of-magnitude
 *    margin);
 *  - out-of-domain (Antarctic pole) latitudes CLAMP to the Web Mercator
 *    domain +/-85.0511287798066 (standard display practice) and are
 *    counted per province class, matching the committed accuracy report;
 *  - the per-class maximum errors match the committed report exactly
 *    (the report is the data-audit record; this suite re-derives it).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProvinces } from "./geo-data-helper.ts";

const R_MERC = 6378137.0; // EPSG:3857 sphere radius (WGS84 semi-major)
const MAX_LAT = 85.0511287798066; // Web Mercator domain bound
const GATE_M = 0.001; // 1 mm round-trip error gate

function clampLat(lat: number): number {
  return lat < -MAX_LAT ? -MAX_LAT : lat > MAX_LAT ? MAX_LAT : lat;
}
function project(lonDeg: number, latDeg: number): [number, number] {
  const lon = (lonDeg * Math.PI) / 180;
  const lat = (clampLat(latDeg) * Math.PI) / 180;
  return [R_MERC * lon, R_MERC * Math.log(Math.tan(Math.PI / 4 + lat / 2))];
}
function unproject(x: number, y: number): [number, number] {
  const lon = ((x / R_MERC) * 180) / Math.PI;
  const lat = ((2 * Math.atan(Math.exp(y / R_MERC)) - Math.PI / 2) * 180) / Math.PI;
  return [lon, lat];
}
/** sub-metre error metric: local equirectangular scale at the vertex. */
function errM(latDeg: number, dLonDeg: number, dLatDeg: number): number {
  const lat = (latDeg * Math.PI) / 180;
  const e2 = 0.00669437999014;
  const mx = ((dLonDeg * Math.PI) / 180) * R_MERC * Math.cos(lat);
  const my = ((dLatDeg * Math.PI) / 180) * (R_MERC * (1 - e2) / (1 - e2 * Math.sin(lat) ** 2) ** 1.5);
  return Math.hypot(mx, my);
}
function walkVertices(coords: unknown, cb: (v: [number, number]) => void): void {
  if (typeof (coords as number[])[0] === "number") {
    cb(coords as [number, number]);
    return;
  }
  for (const c of coords as unknown[]) walkVertices(c, cb);
}

interface AccuracyReport {
  acceptance: { maxInDomainErrorM: { threshold: number; observed: number; pass: boolean } };
  perClass: Record<string, { features: number; vertices: number; clampedVertices: number; maxErrorM: number }>;
  totals: { vertices: number; clampedVertices: number };
}

describe("TC-0414 EPSG:3857 round-trip over all provinces (WBS-008036)", () => {
  const provinces = loadProvinces();
  const report = JSON.parse(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data", "geo", "reports", "projection-accuracy.json"),
      "utf8",
    ),
  ) as AccuracyReport;

  it("sweeps >= 4,300 province features and every in-domain vertex returns within 1 mm", () => {
    expect(provinces.length).toBeGreaterThanOrEqual(4300);
    let swept = 0;
    let worst = 0;
    for (const f of provinces) {
      if (!f.geometry) continue;
      walkVertices(f.geometry.coordinates, (v) => {
        swept += 1;
        const [x, y] = project(v[0], v[1]);
        const [blon, blat] = unproject(x, y);
        if (Math.abs(v[1]) > MAX_LAT) return; // clamped — counted separately
        const e = errM(v[1], blon - v[0], blat - v[1]);
        if (e > worst) worst = e;
        if (e > GATE_M) {
          throw new Error(`${f.properties.name}: round-trip error ${e.toExponential(3)} m > 1 mm at (${v[0]}, ${v[1]})`);
        }
      });
    }
    expect(swept).toBe(report.totals.vertices);
    expect(worst).toBeLessThanOrEqual(GATE_M);
    // the observed worst error matches the committed report
    expect(Math.abs(worst - report.acceptance.maxInDomainErrorM.observed)).toBeLessThan(1e-12);
    expect(report.acceptance.maxInDomainErrorM.pass).toBe(true);
  });

  it("clamps Antarctic-pole latitudes to the Web Mercator domain and counts them", () => {
    let clamped = 0;
    for (const f of provinces) {
      if (!f.geometry) continue;
      walkVertices(f.geometry.coordinates, (v) => {
        if (Math.abs(v[1]) > MAX_LAT) {
          clamped += 1;
          const [x, y] = project(v[0], v[1]);
          const [blon, blat] = unproject(x, y);
          // clamped vertices return exactly the clamped latitude
          expect(Math.abs(blat - clampLat(v[1]))).toBeLessThan(1e-12);
          expect(Math.abs(blon - v[0])).toBeLessThan(1e-12);
        }
      });
    }
    expect(clamped).toBe(report.totals.clampedVertices);
    // the clamped population is tiny and exclusively polar (Antarctica)
    expect(clamped).toBeGreaterThan(0);
    expect(clamped / report.totals.vertices).toBeLessThan(0.001);
  });

  it("derives the same per-class maxima as the committed accuracy report", () => {
    // re-derive the three province classes with the build's rules
    const adminCounts = new Map<string, number>();
    for (const f of provinces) {
      const k = f.properties.admin ?? "";
      adminCounts.set(k, (adminCounts.get(k) ?? 0) + 1);
    }
    const stats: Record<string, { features: number; vertices: number; clampedVertices: number; maxErrorM: number }> = {
      standard: { features: 0, vertices: 0, clampedVertices: 0, maxErrorM: 0 },
      multipart: { features: 0, vertices: 0, clampedVertices: 0, maxErrorM: 0 },
      "single-province-country": { features: 0, vertices: 0, clampedVertices: 0, maxErrorM: 0 },
    };
    for (const f of provinces) {
      const cls = adminCounts.get(f.properties.admin ?? "") === 1
        ? "single-province-country"
        : f.geometry?.type === "MultiPolygon" ? "multipart" : "standard";
      const st = stats[cls]!;
      st.features += 1;
      if (!f.geometry) continue;
      walkVertices(f.geometry.coordinates, (v) => {
        st.vertices += 1;
        const [x, y] = project(v[0], v[1]);
        const [blon, blat] = unproject(x, y);
        if (Math.abs(v[1]) > MAX_LAT) { st.clampedVertices += 1; return; }
        const e = errM(v[1], blon - v[0], blat - v[1]);
        if (e > st.maxErrorM) st.maxErrorM = e;
      });
    }
    for (const cls of Object.keys(stats)) {
      expect(stats[cls]!.features, `${cls} features`).toBe(report.perClass[cls]!.features);
      expect(stats[cls]!.vertices, `${cls} vertices`).toBe(report.perClass[cls]!.vertices);
      expect(stats[cls]!.clampedVertices, `${cls} clamped`).toBe(report.perClass[cls]!.clampedVertices);
      expect(Math.abs(stats[cls]!.maxErrorM - report.perClass[cls]!.maxErrorM), `${cls} max error`).toBeLessThan(1e-12);
    }
  });
});
