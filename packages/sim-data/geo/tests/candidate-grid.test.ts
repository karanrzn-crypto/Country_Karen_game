/**
 * @tst-id TC-0439
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,DA,PT
 * @tst-requirement WBS-008029
 * @tst-wbs WBS-008029
 * @tst-owner GEO
 * @tst-status active
 *
 * The per-province candidate lattice (WBS-008029 acceptance):
 *
 * SYNTHETIC FIXTURES (the geometry rule, no dataset needed):
 *  - geographically uniform spacing: adjacent same-row pairs measure 5 km
 *    along the parallel (an independent haversine in the test), adjacent
 *    same-column pairs 5 km along the meridian — at ANY latitude, because
 *    the longitude step is recomputed at each row's own latitude (a box at
 *    62°N proves the pole-compression guard: its degree step is ~1/cos(62°)
 *    the equatorial one);
 *  - the committed test set (the acceptance's named provinces — Qom 34.6N,
 *    Roma 42N, Manitoba 57N, Otago 46S, Northland 35S): 100+ measured
 *    adjacent pairs, all within the 5% band;
 *  - lazy per-province cache: the first query generates (generatedNow),
 *    1,000 repeated queries return the IDENTICAL list object;
 *  - typed refusals: null geometry -> GEO-GRID-NO-GEOMETRY, a degenerate
 *    zero-extent bbox -> GEO-GRID-EMPTY-BBOX (never an empty grid
 *    masquerading as data).
 *
 * DATASET LOCKS (the committed provinces, manifest-pinned):
 *  - the 60-province walk: every province yields cells, ids are unique
 *    (g<provinceId>r<row>c<col> lattice indices), every cell centre is
 *    inside its province (an independent eastward ray-cast, not the
 *    implementation's scanline);
 *  - the first query per province measures under the 50 ms budget on
 *    UNINSTRUMENTED runs (monotonic process.hrtime; wall-clock APIs are
 *    banned by LINT-DET-DATE; under the coverage stage's v8
 *    instrumentation the timing claim is skipped — a timing under the
 *    instrumenter is not evidence, the PERF-SMOKE pattern).
 */
import { describe, expect, it } from "vitest";
import {
  buildCandidateGrid,
  CANDIDATE_GRID_SPACING_KM,
  generateCandidateCells,
  type CandidateCell,
} from "../src/index.ts";
import { loadProvinces } from "./geo-data-helper.ts";

// ---- independent measurement (haversine on the authalic sphere, R = 6371.0088 km)
function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const r = 6371.0088;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = p2 - p1;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

/** Independent eastward ray-cast point-in-polygon (GeoJSON Polygon/MultiPolygon). */
function rayCastInside(geometry: { type: string; coordinates: unknown }, lon: number, lat: number): boolean {
  const polygons: unknown[][] =
    geometry.type === "Polygon"
      ? [geometry.coordinates as unknown[]]
      : (geometry.coordinates as unknown[][]);
  for (const polygon of polygons) {
    let inside = false;
    for (const ring of polygon as unknown[][]) {
      const pts = ring as number[][];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i]![0]!;
        const yi = pts[i]![1]!;
        const xj = pts[j]![0]!;
        const yj = pts[j]![1]!;
        if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    if (inside) return true;
  }
  return false;
}

function rectangleGeometry(west: number, south: number, east: number, north: number): { type: "Polygon"; coordinates: number[][][] } {
  return { type: "Polygon", coordinates: [[[west, south], [east, south], [east, north], [west, north], [west, south]]] };
}

// collect same-row and same-column adjacent pairs (row-major order makes
// same-row pairs consecutive, but same-column pairs need a key lookup)
function adjacentPairs(cells: CandidateCell[]): { row: [CandidateCell, CandidateCell][]; col: [CandidateCell, CandidateCell][] } {
  const byKey = new Map<string, CandidateCell>();
  for (const c of cells) byKey.set(`${c.row}:${c.col}`, c);
  const row: [CandidateCell, CandidateCell][] = [];
  const col: [CandidateCell, CandidateCell][] = [];
  for (const c of cells) {
    const rowMate = byKey.get(`${c.row}:${c.col + 1}`);
    if (rowMate !== undefined) row.push([c, rowMate]);
    const colMate = byKey.get(`${c.row + 1}:${c.col}`);
    if (colMate !== undefined) col.push([c, colMate]);
  }
  return { row, col };
}

describe("TC-0439 candidate grid — the per-province 5 km lattice (WBS-008029)", () => {
  it("geographically uniform spacing: adjacent pairs measure 5 km at any latitude (independent haversine)", () => {
    // a generous box at 35°N (Qom's latitude band)
    const midLat = rectangleGeometry(50.0, 34.75, 50.5, 35.25);
    const mid = generateCandidateCells({ provinceId: 7001, geometry: midLat });
    expect(mid.length).toBeGreaterThan(4);
    const midPairs = adjacentPairs(mid);
    let worst = 0;
    for (const [a, b] of [...midPairs.row, ...midPairs.col]) {
      const d = haversineKm(a.lon, a.lat, b.lon, b.lat);
      worst = Math.max(worst, Math.abs(d - 5) / 5);
    }
    expect(midPairs.row.length).toBeGreaterThan(2);
    expect(midPairs.col.length).toBeGreaterThan(2);
    expect(worst).toBeLessThan(0.05); // the documented 5% band

    // the pole-compression guard at 62°N: same 5 km, a LARGER degree step
    const highLat = rectangleGeometry(9.0, 61.75, 9.5, 62.25);
    const high = generateCandidateCells({ provinceId: 7002, geometry: highLat });
    expect(high.length).toBeGreaterThan(4);
    const highPairs = adjacentPairs(high);
    let highWorst = 0;
    for (const [a, b] of highPairs.row) {
      const d = haversineKm(a.lon, a.lat, b.lon, b.lat);
      highWorst = Math.max(highWorst, Math.abs(d - 5) / 5);
    }
    expect(highPairs.row.length).toBeGreaterThan(2);
    expect(highWorst).toBeLessThan(0.05);
    // the degree step itself scales with 1/cos(lat): the high-latitude step
    // is ~2x the mid-latitude one while BOTH measure 5 km
    const midStepDeg = midPairs.row[0]![1].lon - midPairs.row[0]![0].lon;
    const highStepDeg = highPairs.row[0]![1].lon - highPairs.row[0]![0].lon;
    expect(highStepDeg / midStepDeg).toBeGreaterThan(1.7);

    // the committed test set (the acceptance's named provinces — Qom 34.6N,
    // Roma 42N, Manitoba 57N, Otago 46S, Northland 35S): 100+ measured
    // adjacent pairs, independent haversine, all within the 5% band
    const provinces = loadProvinces();
    const byName = new Map<string, (typeof provinces)[number]>();
    for (const p of provinces) byName.set(`${p.properties.name}|${p.properties.admin}`, p);
    const committedSet: [string, string][] = [
      ["Qom", "Iran"],
      ["Roma", "Italy"],
      ["Manitoba", "Canada"],
      ["Otago", "New Zealand"],
      ["Northland", "New Zealand"],
    ];
    let committedPairs = 0;
    let committedWorst = 0;
    for (const [name, admin] of committedSet) {
      const p = byName.get(`${name}|${admin}`);
      expect(p, `committed province ${name}/${admin} must exist`).toBeDefined();
      if (!p || !p.geometry) continue;
      const cells = generateCandidateCells({ provinceId: p.properties.neId, geometry: p.geometry });
      expect(cells.length).toBeGreaterThan(10);
      const pairs = adjacentPairs(cells);
      for (const [a, b] of [...pairs.row, ...pairs.col]) {
        const d = haversineKm(a.lon, a.lat, b.lon, b.lat);
        committedWorst = Math.max(committedWorst, Math.abs(d - 5) / 5);
        committedPairs += 1;
      }
    }
    expect(committedPairs).toBeGreaterThan(100);
    expect(committedWorst).toBeLessThan(0.05);
  });

  it("lazy per-province cache: the first query generates, 1,000 repeats return the IDENTICAL list object", () => {
    const g = buildCandidateGrid();
    const prov = rectangleGeometry(50.0, 34.75, 50.5, 35.25);
    const first = g.cellsOfProvince({ provinceId: 7101, geometry: prov });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.generatedNow).toBe(true);
    const firstCells = first.cells;
    for (let i = 0; i < 1000; i++) {
      const r = g.cellsOfProvince({ provinceId: 7101, geometry: prov });
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.cells).toBe(firstCells); // object identity, not deep equality
      expect(r.generatedNow).toBe(false);
    }
    // a different province id gets its own lattice (no cross-province bleed)
    const other = g.cellsOfProvince({ provinceId: 7102, geometry: prov });
    expect(other.ok).toBe(true);
    if (!other.ok) return;
    expect(other.cells).not.toBe(firstCells);
    expect(other.generatedNow).toBe(true);
  });

  it("typed refusals: no geometry and degenerate bboxes are named errors, never empty grids", () => {
    const g = buildCandidateGrid();
    const noGeom = g.cellsOfProvince({ provinceId: 999999, geometry: null });
    expect(noGeom.ok).toBe(false);
    if (noGeom.ok) return;
    expect(noGeom.error.code).toBe("GEO-GRID-NO-GEOMETRY");
    expect(noGeom.error.provinceId).toBe(999999);

    const degenerate = g.cellsOfProvince({
      provinceId: 999998,
      geometry: { type: "Polygon", coordinates: [[[5, 5], [5, 5], [5, 5], [5, 5]]] },
    });
    expect(degenerate.ok).toBe(false);
    if (degenerate.ok) return;
    expect(degenerate.error.code).toBe("GEO-GRID-EMPTY-BBOX");

    // a ring-less geometry is also a typed refusal, not a crash
    const ringless = g.cellsOfProvince({ provinceId: 999997, geometry: { type: "Polygon", coordinates: [] } });
    expect(ringless.ok).toBe(false);
    if (ringless.ok) return;
    expect(ringless.error.code).toBe("GEO-GRID-EMPTY-BBOX");
  });

  it("canonical ids and row-major order: g<provinceId>r<row>c<col>, unique, rows then cols ascending", () => {
    const g = buildCandidateGrid();
    const prov = rectangleGeometry(8.0, 46.0, 8.9, 46.9);
    const r = g.cellsOfProvince({ provinceId: 7201, geometry: prov });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.cells.length).toBeGreaterThan(10);
    const ids = new Set<string>();
    let prev: CandidateCell | undefined;
    for (const c of r.cells) {
      expect(c.id).toBe(`g${c.provinceId}r${c.row}c${c.col}`);
      expect(c.provinceId).toBe(7201);
      expect(ids.has(c.id)).toBe(false);
      ids.add(c.id);
      if (prev !== undefined) {
        const rowMajor = prev.row < c.row || (prev.row === c.row && prev.col < c.col);
        expect(rowMajor).toBe(true);
      }
      prev = c;
    }
  });

  it("dataset lock: 60 committed provinces yield cells, every centre inside (independent ray-cast), first query under 50 ms", () => {
    const provinces = loadProvinces();
    expect(provinces.length).toBe(4589);
    // JIT warm-up first (the PERF-SMOKE-v2 precedent: a warmed estimator,
    // not a cold-start artifact) — a throwaway grid over the first provinces
    const warmup = buildCandidateGrid();
    let warmed = 0;
    for (const p of provinces) {
      if (warmed >= 25) break;
      if (!p.geometry) continue;
      warmup.cellsOfProvince({ provinceId: p.properties.neId, geometry: p.geometry });
      warmed += 1;
    }
    const g = buildCandidateGrid();
    const allIds = new Set<string>();
    let walked = 0;
    let slowestNs = 0n;
    for (const p of provinces) {
      if (walked >= 60) break;
      if (!p.geometry) continue;
      const t0 = process.hrtime.bigint();
      const r = g.cellsOfProvince({ provinceId: p.properties.neId, geometry: p.geometry });
      const t1 = process.hrtime.bigint();
      if (!r.ok) continue; // degenerate provinces are refused, not walked
      const ns = t1 - t0;
      if (ns > slowestNs) {
        slowestNs = ns;
      }
      expect(r.cells.length).toBeGreaterThan(0);
      for (const c of r.cells) {
        expect(c.id.startsWith(`g${p.properties.neId}r`)).toBe(true);
        expect(allIds.has(c.id)).toBe(false);
        allIds.add(c.id);
        // an independent eastward ray-cast decides inside-ness — NOT the
        // implementation's scanline
        expect(rayCastInside(p.geometry, c.lon, c.lat)).toBe(true);
      }
      walked += 1;
    }
    expect(walked).toBe(60);
    expect(allIds.size).toBeGreaterThan(60);
    const slowestMs = Number(slowestNs) / 1e6;
    // The 50 ms budget is asserted on UNINSTRUMENTED runs only: under the
    // coverage stage's v8 instrumentation every function entry is hooked and
    // wall performance is 2-4x slower — a timing claim under coverage is
    // not evidence (the fast-test stage owns the budget). FARMANDEH_COVERAGE
    // is set by scripts/run-coverage.mjs (the PERF-SMOKE it.skipIf pattern).
    const instrumented =
      process.env.FARMANDEH_COVERAGE !== undefined ||
      typeof (globalThis as { __coverage__?: unknown }).__coverage__ !== "undefined";
    if (!instrumented) {
      expect(slowestMs).toBeLessThan(50); // the documented first-query budget
    }
  });

  it("the exported constant matches the proposed spacing (5 km)", () => {
    expect(CANDIDATE_GRID_SPACING_KM).toBe(5);
  });
});
