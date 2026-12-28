/**
 * @tst-id TC-0421
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT,PB
 * @tst-requirement WBS-008050
 * @tst-wbs WBS-008050
 * @tst-owner GEO
 * @tst-status active
 *
 * Province spatial index (WBS-008050 acceptance):
 *
 *  - synthetic fixtures: point containment (square, hole, multipolygon,
 *    shared-border tie-break by smallest id), sea points, ID-ordered
 *    evidence from unordered input, bbox queries (partial overlap, box
 *    inside province, province inside box, disjoint), the antimeridian
 *    paths (wrapped query bbox; wrapped part insertion), degenerate-part
 *    skipping and the typed refusals;
 *  - the committed dataset locks: report characterization, the
 *    "0 unordered results" evidence (every cell list strictly ascending
 *    and duplicate-free), byte-identical determinism of two builds, and
 *    real-world spot queries;
 *  - THE PROPERTY: 100,000 seeded random points inside the dataset extent
 *    — the index answer matches an INDEPENDENT brute-force scan (own
 *    even-odd predicate, per-part bbox prefilter, ascending first-hit =
 *    smallest-id tie-break) in 100% of cases;
 *  - PB: the p95 point-query time over the same 100,000 points, measured
 *    with the monotonic process.hrtime (wall-clock APIs are banned in
 *    sim-data by LINT-DET-DATE; hrtime is the elapsed-time instrument),
 *    against the proposed 1 ms budget.
 */
import { describe, expect, it } from "vitest";
import {
  buildSpatialIndex,
  type SpatialIndexFeature,
  type SpatialIndex,
} from "../src/spatial-index.ts";
import { loadProvinces, type ProvinceFeature } from "./geo-data-helper.ts";
import type { GeoJsonPolygon, GeoJsonPolygonGeometry } from "../src/measure.ts";
import { createSeededPrng, fnv1a32 } from "@farmandeh/test-utils";

const squareRings = (x0: number, y0: number, x1: number, y1: number): GeoJsonPolygon => [
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]],
];
const square = (x0: number, y0: number, x1: number, y1: number): GeoJsonPolygonGeometry => ({
  type: "Polygon",
  coordinates: squareRings(x0, y0, x1, y1),
});

// ---------------------------------------------------------------------------
// Independent brute-force reference (deliberately NOT the src predicates:
// own even-odd formulation, per-part bbox prefilter, ascending first-hit).
// ---------------------------------------------------------------------------
interface BfPart {
  rings: number[][][];
  west: number;
  south: number;
  east: number;
  north: number;
}
interface BfProvince {
  id: number;
  parts: BfPart[];
}

function bfParts(geometry: GeoJsonPolygonGeometry): number[][][][] {
  return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
}

function bfBuild(features: SpatialIndexFeature[]): BfProvince[] {
  const ordered = features.slice().sort((a, b) => a.provinceId - b.provinceId);
  return ordered.map((f) => {
    const parts: BfPart[] = [];
    for (const rings of bfParts(f.geometry)) {
      const outer = rings[0] ?? [];
      if (outer.length < 4) continue;
      let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
      for (const ring of rings) {
        for (const p of ring) {
          if (p[0]! < west) west = p[0]!;
          if (p[0]! > east) east = p[0]!;
          if (p[1]! < south) south = p[1]!;
          if (p[1]! > north) north = p[1]!;
        }
      }
      parts.push({ rings, west, south, east, north });
    }
    return { id: f.provinceId, parts };
  });
}

/** Test-side even-odd point-in-ring (algebraic rearrangement of the
 *  crossing test — an independent implementation of the same closed-set
 *  rule). */
function bfRingContains(ring: number[][], lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[j]![0]!;
    const yi = ring[j]![1]!;
    const xj = ring[i]![0]!;
    const yj = ring[i]![1]!;
    const straddles = (yi <= lat && yj >= lat) || (yj <= lat && yi >= lat);
    if (straddles && yi !== yj) {
      const xAtLat = xi + ((lat - yi) * (xj - xi)) / (yj - yi);
      if (lon < xAtLat) inside = !inside;
    }
  }
  return inside;
}

function bfContains(province: BfProvince, lon: number, lat: number): boolean {
  for (const part of province.parts) {
    if (lon < part.west || lon > part.east || lat < part.south || lat > part.north) continue;
    if (!bfRingContains(part.rings[0]!, lon, lat)) continue;
    let inHole = false;
    for (let h = 1; h < part.rings.length; h++) {
      if (bfRingContains(part.rings[h]!, lon, lat)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/** Brute-force point query: linear scan, ascending id, first hit wins. */
function bfProvinceAt(provinces: BfProvince[], lon: number, lat: number): number | null {
  for (const province of provinces) {
    if (bfContains(province, lon, lat)) return province.id;
  }
  return null;
}

/** Test-side closed segment-segment intersection (for the bbox brute force). */
function bfSegmentsIntersect(
  ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, dx: number, dy: number,
): boolean {
  const o = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const o1 = o(ax, ay, bx, by, cx, cy);
  const o2 = o(ax, ay, bx, by, dx, dy);
  const o3 = o(cx, cy, dx, dy, ax, ay);
  const o4 = o(cx, cy, dx, dy, bx, by);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }
  const onSeg = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.min(px, qx) <= rx && rx <= Math.max(px, qx) &&
    Math.min(py, qy) <= ry && ry <= Math.max(py, qy) && o(px, py, qx, qy, rx, ry) === 0;
  return (
    (o1 === 0 && onSeg(ax, ay, bx, by, cx, cy)) ||
    (o2 === 0 && onSeg(ax, ay, bx, by, dx, dy)) ||
    (o3 === 0 && onSeg(cx, cy, dx, dy, ax, ay)) ||
    (o4 === 0 && onSeg(cx, cy, dx, dy, bx, by))
  );
}

/** Brute-force closed province-vs-box intersection: (a) any ring vertex
 *  inside the closed box, or (b) any box corner inside the closed area,
 *  or (c) any ring edge crossing any box edge. */
function bfIntersectsBox(
  province: BfProvince, west: number, south: number, east: number, north: number,
): boolean {
  const boxEdges: [number, number, number, number][] = [
    [west, south, east, south],
    [east, south, east, north],
    [east, north, west, north],
    [west, north, west, south],
  ];
  const corners: [number, number][] = [
    [west, south], [east, south], [west, north], [east, north],
  ];
  for (const part of province.parts) {
    if (part.east < west || part.west > east || part.north < south || part.south > north) {
      continue;
    }
    for (const ring of part.rings) {
      for (const v of ring) {
        // (a) vertex inside the closed box
        if (v[0]! >= west && v[0]! <= east && v[1]! >= south && v[1]! <= north) return true;
      }
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const ax = ring[j]![0]!;
        const ay = ring[j]![1]!;
        const bx = ring[i]![0]!;
        const by = ring[i]![1]!;
        for (const [cx, cy, dx, dy] of boxEdges) {
          // (c) ring edge crosses a box edge
          if (bfSegmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return true;
        }
      }
    }
  }
  // (b) box corner inside the closed province area
  for (const [lon, lat] of corners) {
    if (bfContains(province, lon, lat)) return true;
  }
  return false;
}

function bfProvincesIntersecting(
  provinces: BfProvince[], west: number, south: number, east: number, north: number,
): number[] {
  // wrapped form (west > east): union of the two sub-boxes
  const boxes: [number, number, number, number][] =
    west > east
      ? [[west, south, 180, north], [-180, south, east, north]]
      : [[west, south, east, north]];
  const hits: number[] = [];
  for (const province of provinces) {
    if (boxes.some(([w, s, e, n2]) => bfIntersectsBox(province, w, s, e, n2))) {
      hits.push(province.id);
    }
  }
  return hits; // ascending: provinces iterate ascending
}

// ---------------------------------------------------------------------------
// Synthetic fixtures
// ---------------------------------------------------------------------------
describe("TC-0421 spatial index — synthetic fixtures (WBS-008050)", () => {
  it("answers point queries inside a province, outside it, and at sea", () => {
    const r = buildSpatialIndex([{ provinceId: 7, geometry: square(0, 0, 10, 10) }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const inside = r.index.queryProvinceAt(5, 5);
    expect(inside.ok).toBe(true);
    if (inside.ok) expect(inside.provinceId).toBe(7);
    const outside = r.index.queryProvinceAt(15, 5);
    expect(outside.ok).toBe(true);
    if (outside.ok) expect(outside.provinceId).toBe(null);
    // a boundary vertex: the closed-set even-odd rule classifies it as
    // contained — and the independent brute-force reference agrees
    const corner = r.index.queryProvinceAt(0, 0);
    expect(corner.ok).toBe(true);
    if (corner.ok) expect(corner.provinceId).toBe(7);
    expect(bfProvinceAt(bfBuild([{ provinceId: 7, geometry: square(0, 0, 10, 10) }]), 0, 0)).toBe(7);
  });

  it("returns null inside a hole and a hit in the surrounding ring", () => {
    const donut: GeoJsonPolygonGeometry = {
      type: "Polygon",
      coordinates: [
        [[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]],
        [[5, 5], [15, 5], [15, 15], [5, 15], [5, 5]],
      ],
    };
    const r = buildSpatialIndex([{ provinceId: 1, geometry: donut }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const hole = r.index.queryProvinceAt(10, 10);
    expect(hole.ok).toBe(true);
    if (hole.ok) expect(hole.provinceId).toBe(null);
    const ringArea = r.index.queryProvinceAt(2, 10);
    expect(ringArea.ok).toBe(true);
    if (ringArea.ok) expect(ringArea.provinceId).toBe(1);
  });

  it("queries every part of a multipolygon province", () => {
    const multi: GeoJsonPolygonGeometry = {
      type: "MultiPolygon",
      coordinates: [squareRings(0, 0, 5, 5), squareRings(100, 0, 105, 5)],
    };
    const r = buildSpatialIndex([{ provinceId: 3, geometry: multi }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const [lon, lat] of [[2, 2], [102, 2]] as [number, number][]) {
      const q = r.index.queryProvinceAt(lon, lat);
      expect(q.ok).toBe(true);
      if (q.ok) expect(q.provinceId).toBe(3);
    }
  });

  it("breaks shared-border ties by the smallest province id (picking rule 2)", () => {
    // synthetic overlap: both provinces contain (5, 5) by the even-odd test
    const feats: SpatialIndexFeature[] = [
      { provinceId: 30, geometry: square(0, 0, 10, 10) },
      { provinceId: 10, geometry: square(0, 0, 10, 10) },
    ];
    const r = buildSpatialIndex(feats);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const q = r.index.queryProvinceAt(5, 5);
    expect(q.ok).toBe(true);
    if (q.ok) expect(q.provinceId).toBe(10);
    // the brute-force reference agrees (first ascending hit = smallest id)
    expect(bfProvinceAt(bfBuild(feats), 5, 5)).toBe(10);
  });

  it("produces ID-ordered evidence from unordered input", () => {
    const feats: SpatialIndexFeature[] = [
      { provinceId: 900, geometry: square(0, 0, 4, 4) },
      { provinceId: 100, geometry: square(4, 0, 8, 4) },
      { provinceId: 500, geometry: square(8, 0, 12, 4) },
    ];
    const r = buildSpatialIndex(feats);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect([...r.index.provinceIds]).toEqual([100, 500, 900]);
    for (const list of r.index.cells) {
      if (!list) continue;
      for (let i = 1; i < list.length; i++) {
        expect(list[i]!).toBeGreaterThan(list[i - 1]!);
      }
    }
  });

  it("answers bbox queries: partial overlap, box inside province, province inside box, disjoint", () => {
    const feats: SpatialIndexFeature[] = [
      { provinceId: 1, geometry: square(0, 0, 10, 10) },
      { provinceId: 2, geometry: square(20, 0, 30, 10) },
      { provinceId: 3, geometry: square(100, 100, 110, 110) }, // far away
    ];
    const r = buildSpatialIndex(feats);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // partial overlap with province 1
    const partial = r.index.queryProvincesIntersecting([5, 5, 15, 15]);
    expect(partial.ok).toBe(true);
    if (partial.ok) expect(partial.provinceIds).toEqual([1]);
    // box entirely inside province 2 (no edge crossings)
    const inside = r.index.queryProvincesIntersecting([22, 2, 28, 8]);
    expect(inside.ok).toBe(true);
    if (inside.ok) expect(inside.provinceIds).toEqual([2]);
    // both provinces inside one big box, disjoint region of 3
    const big = r.index.queryProvincesIntersecting([-5, -5, 35, 15]);
    expect(big.ok).toBe(true);
    if (big.ok) expect(big.provinceIds).toEqual([1, 2]);
    // a box that touches only a corner of province 1 (closed semantics)
    const touch = r.index.queryProvincesIntersecting([10, 10, 12, 12]);
    expect(touch.ok).toBe(true);
    if (touch.ok) expect(touch.provinceIds).toEqual([1]);
    // fully disjoint
    const none = r.index.queryProvincesIntersecting([-50, -50, -40, -40]);
    expect(none.ok).toBe(true);
    if (none.ok) expect(none.provinceIds).toEqual([]);
  });

  it("answers a wrapped (antimeridian) query bbox as the union of both hemispheres", () => {
    // a Fiji-style province: parts on both sides of the antimeridian
    const multi: GeoJsonPolygonGeometry = {
      type: "MultiPolygon",
      coordinates: [squareRings(178, -18, 180, -16), squareRings(-180, -18, -178, -16)],
    };
    const feats: SpatialIndexFeature[] = [{ provinceId: 1, geometry: multi }];
    const r = buildSpatialIndex(feats);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // wrapped box: west > east — must find the province on BOTH sides
    const wrapped = r.index.queryProvincesIntersecting([179, -18, -179, -16]);
    expect(wrapped.ok).toBe(true);
    if (wrapped.ok) expect(wrapped.provinceIds).toEqual([1]);
    // east-side-only box
    const east = r.index.queryProvincesIntersecting([179.5, -17.5, 180, -16.5]);
    expect(east.ok).toBe(true);
    if (east.ok) expect(east.provinceIds).toEqual([1]);
    // west-side-only box
    const west = r.index.queryProvincesIntersecting([-180, -17.5, -179.5, -16.5]);
    expect(west.ok).toBe(true);
    if (west.ok) expect(west.provinceIds).toEqual([1]);
    // far away
    const far = r.index.queryProvincesIntersecting([10, 0, 20, 10]);
    expect(far.ok).toBe(true);
    if (far.ok) expect(far.provinceIds).toEqual([]);
    // brute-force agreement on the wrapped form
    expect(bfProvincesIntersecting(bfBuild(feats), 179, -18, -179, -16)).toEqual([1]);
  });

  it("inserts a wrapped part (raw longitude span > 180) into cells on both hemispheres", () => {
    // raw span 359 with a tight wrapped span (1) — a GENUINE antimeridian
    // wrap: the frame rule inserts [179.5..180] and [-180..-179.5]
    const band: GeoJsonPolygonGeometry = {
      type: "Polygon",
      coordinates: [
        [[179.5, -10], [179.9, -10], [179.9, -9], [-179.5, -9], [-179.5, -10], [179.5, -10]],
      ],
    };
    const r = buildSpatialIndex([{ provinceId: 1, geometry: band }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // GRID EVIDENCE: the province is a candidate near BOTH the +180 and
    // the -180 edge (populated cells on both sides of the antimeridian)
    const report = r.index.report;
    expect(report.gridWidth).toBe(360);
    const eastCells = r.index.cells.slice(0, 10); // lon -180..-170 region
    const westCells = r.index.cells.slice(350); // lon 170..180 region
    expect(eastCells.some((list) => list !== null && list.includes(1))).toBe(true);
    expect(westCells.some((list) => list !== null && list.includes(1))).toBe(true);
    // PREDICATE (documented limitation): the exact predicates evaluate RAW
    // coordinates, so the east-side box hits (the raw shape spans
    // [-179.5..179.9]) while the west sliver outside the raw bbox does not
    // — genuine wraps do not exist in the committed dataset (locked below)
    const nearEast = r.index.queryProvincesIntersecting([179.6, -9.9, 179.9, -9.1]);
    expect(nearEast.ok).toBe(true);
    if (nearEast.ok) expect(nearEast.provinceIds).toEqual([1]);
    const nearWest = r.index.queryProvincesIntersecting([-179.9, -9.9, -179.6, -9.1]);
    expect(nearWest.ok).toBe(true);
    if (nearWest.ok) expect(nearWest.provinceIds).toEqual([]);
  });

  it("classifies a pole-spanning band (wrapped span >= 180) as a full-range cover", () => {
    // a ring reaching every longitude (like the Antarctica feature): the
    // conservative cover is the FULL domain — every longitude cell row
    // within its latitude band holds the province
    const band: GeoJsonPolygonGeometry = {
      type: "Polygon",
      coordinates: [
        [[-179.9, -85], [0, -85], [179.9, -85], [179.9, -84], [0, -84], [-179.9, -84], [-179.9, -85]],
      ],
    };
    const r = buildSpatialIndex([{ provinceId: 1, geometry: band }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // a point query at ANY longitude inside the band finds the province
    for (const lon of [-170, -30, 0, 45, 120, 175]) {
      const q = r.index.queryProvinceAt(lon, -84.5);
      expect(q.ok).toBe(true);
      if (q.ok) expect(q.provinceId).toBe(1);
    }
  });

  it("skips degenerate parts and counts them in the report", () => {
    const withDegenerate: GeoJsonPolygonGeometry = {
      type: "MultiPolygon",
      coordinates: [
        squareRings(0, 0, 5, 5),
        [[[1, 1], [2, 2]]], // < 4 positions — degenerate
      ],
    };
    const r = buildSpatialIndex([{ provinceId: 1, geometry: withDegenerate }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.index.report.degenerateParts).toBe(1);
    const q = r.index.queryProvinceAt(2, 2);
    expect(q.ok).toBe(true);
    if (q.ok) expect(q.provinceId).toBe(1);
  });

  it("refuses invalid ids, duplicate ids, null geometry and invalid cell sizes", () => {
    const dup = buildSpatialIndex([
      { provinceId: 1, geometry: square(0, 0, 1, 1) },
      { provinceId: 1, geometry: square(2, 0, 3, 1) },
    ]);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("GEO-SPX-DUPLICATE-ID");

    for (const badId of [0, -1, 1.5, 4_294_967_296]) {
      const r = buildSpatialIndex([{ provinceId: badId, geometry: square(0, 0, 1, 1) }]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SPX-ID-INVALID");
    }

    const nullGeom = buildSpatialIndex([
      { provinceId: 1, geometry: null as unknown as GeoJsonPolygonGeometry },
    ]);
    expect(nullGeom.ok).toBe(false);
    if (!nullGeom.ok) expect(nullGeom.error.code).toBe("GEO-SPX-NULL-GEOMETRY");

    for (const badCell of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const r = buildSpatialIndex([{ provinceId: 1, geometry: square(0, 0, 1, 1) }], {
        cellSizeDeg: badCell,
      });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe("GEO-SPX-CELL-INVALID");
    }
  });

  it("refuses out-of-domain queries and boxes with typed errors", () => {
    const r = buildSpatialIndex([{ provinceId: 1, geometry: square(0, 0, 10, 10) }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const [lon, lat] of [[Number.NaN, 0], [181, 0], [-181, 0], [0, 91], [0, -91]] as [number, number][]) {
      const q = r.index.queryProvinceAt(lon, lat);
      expect(q.ok).toBe(false);
      if (!q.ok) expect(q.error.code).toBe("GEO-SPX-QUERY-INVALID");
    }
    for (const bbox of [
      [Number.NaN, 0, 1, 1],
      [0, 5, 1, 4], // south > north
      [-181, 0, 0, 1],
      [0, 0, 181, 1],
      [0, -91, 1, 91],
    ] as [number, number, number, number][]) {
      const q = r.index.queryProvincesIntersecting(bbox);
      expect(q.ok).toBe(false);
      if (!q.ok) expect(q.error.code).toBe("GEO-SPX-BBOX-INVALID");
    }
  });

  it("answers queries on an empty index with null and an empty list", () => {
    const r = buildSpatialIndex([]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const q = r.index.queryProvinceAt(0, 0);
    expect(q.ok).toBe(true);
    if (q.ok) expect(q.provinceId).toBe(null);
    const b = r.index.queryProvincesIntersecting([-180, -90, 180, 90]);
    expect(b.ok).toBe(true);
    if (b.ok) expect(b.provinceIds).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Committed dataset locks + the acceptance property
// ---------------------------------------------------------------------------
describe("TC-0421 spatial index — committed dataset locks (WBS-008050)", () => {
  let cached: { features: SpatialIndexFeature[]; provinces: ProvinceFeature[]; index: SpatialIndex } | null =
    null;
  function full() {
    if (!cached) {
      const provinces = loadProvinces().filter((f) => f.geometry);
      const features: SpatialIndexFeature[] = provinces.map((f, i) => ({
        provinceId: i + 1,
        geometry: f.geometry!,
      }));
      const r = buildSpatialIndex(features);
      expect(r.ok).toBe(true);
      if (!r.ok) throw new Error("dataset index build failed");
      cached = { features, provinces, index: r.index };
    }
    return cached;
  }

  it("locks the report characterization of the committed dataset build", () => {
    const { index } = full();
    const rep = index.report;
    // locked characterization (cellSize 1 degree over the full dataset):
    expect(rep.featureCount).toBe(4589);
    expect(rep.cellSizeDeg).toBe(1);
    expect(rep.gridWidth).toBe(360);
    expect(rep.gridHeight).toBe(174); // ceil(83.634101 - (-90)) = 174
    expect(rep.gridCellCount).toBe(62640);
    expect(rep.populatedCellCount).toBe(30849);
    expect(rep.totalEntries).toBe(64142);
    expect(rep.uniqueEntries).toBe(58790);
    expect(rep.maxCandidatesPerCell).toBe(87);
    // the data extent: the Antarctica pole band reaches the south pole
    expect(rep.dataExtent).toEqual([-180, -90, 180, 83.634101]);
    expect(rep.degenerateParts).toBe(0);
  }, 120000);

  it("has 0 unordered results: every cell list strictly ascending and duplicate-free", () => {
    const { index } = full();
    expect([...index.provinceIds]).toEqual([...index.provinceIds].sort((a, b) => a - b));
    for (const list of index.cells) {
      if (!list) continue;
      for (let i = 1; i < list.length; i++) {
        expect(list[i]!, `cell list order at ${i}`).toBeGreaterThan(list[i - 1]!);
      }
    }
  }, 120000);

  it("is deterministic: two builds over the dataset are byte-identical", () => {
    const { features } = full();
    const second = buildSpatialIndex(features);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const first = full().index;
    expect(JSON.stringify(second.index.report)).toBe(JSON.stringify(first.report));
    expect(JSON.stringify(second.index.cells)).toBe(JSON.stringify(first.cells));
  }, 240000);

  it("locks the antimeridian inventory of the dataset: 0 genuine wraps, 1 pole band", () => {
    const { provinces } = full();
    let genuineWraps = 0;
    let poleBands = 0;
    for (const f of provinces) {
      const geometry = f.geometry!;
      const parts = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
      for (const part of parts) {
        const outer = part[0] ?? [];
        if (outer.length < 4) continue;
        let west = Infinity, east = -Infinity, ww = Infinity, we = -Infinity;
        for (const ring of part) {
          for (const p of ring) {
            const lon = p[0]!;
            if (lon < west) west = lon;
            if (lon > east) east = lon;
            const wrapped = lon < 0 ? lon + 360 : lon;
            if (wrapped < ww) ww = wrapped;
            if (wrapped > we) we = wrapped;
          }
        }
        if (east - west > 180) {
          if (we - ww < 180) genuineWraps++;
          else poleBands++;
        }
      }
    }
    // the committed dataset: exactly one pole-spanning band (Antarctica)
    // and ZERO genuine single-ring wraps — the documented raw-coordinate
    // predicate limitation is unreachable on this data
    expect(genuineWraps).toBe(0);
    expect(poleBands).toBe(1);
  }, 120000);

  it("answers real-world spot queries (Tehran, Rome, mid-Atlantic sea)", () => {
    const { index, provinces } = full();
    const nameAt = (lon: number, lat: number): string | null => {
      const q = index.queryProvinceAt(lon, lat);
      expect(q.ok).toBe(true);
      if (!q.ok || q.provinceId === null) return null;
      return provinces[q.provinceId - 1]!.properties.name;
    };
    // Tehran city -> Tehran province, Iran
    expect(nameAt(51.389, 35.6892)).toBe("Tehran");
    // Rome city -> Roma province, Italy
    expect(nameAt(12.4828, 41.8931)).toBe("Roma");
    // Tokyo city -> Tokyo prefecture, Japan
    expect(nameAt(139.6917, 35.6895)).toBe("Tokyo");
    // mid-South-Atlantic: no province
    expect(nameAt(-30, -25)).toBe(null);
  }, 120000);

  it("PROPERTY: 100,000 seeded random points match brute force in 100% of cases", () => {
    const { index, features } = full();
    const reference = bfBuild(features);
    const rng = createSeededPrng(fnv1a32("TC-0421-spatial-100k"));
    const [w, s, e, nn] = index.report.dataExtent;
    let mismatches = 0;
    let landPoints = 0;
    const points: [number, number][] = [];
    for (let i = 0; i < 100_000; i++) {
      const lon = w + rng.next() * (e - w);
      const lat = s + rng.next() * (nn - s);
      points.push([lon, lat]);
    }
    for (let i = 0; i < points.length; i++) {
      const [lon, lat] = points[i]!;
      const expected = bfProvinceAt(reference, lon, lat);
      const got = index.queryProvinceAt(lon, lat);
      expect(got.ok).toBe(true);
      if (!got.ok) return;
      if (got.provinceId !== expected) {
        mismatches++;
        if (mismatches <= 5) {
          console.error(
            `[TC-0421] MISMATCH at (${lon}, ${lat}): index=${got.provinceId} brute=${expected}`,
          );
        }
      }
      if (expected !== null) landPoints++;
    }
    expect(mismatches).toBe(0);
    // characterization: the sample covers both answer classes
    expect(landPoints).toBeGreaterThan(10_000);
    expect(landPoints).toBeLessThan(100_000);
  }, 240000);

  it("PB: p95 point-query time over the 100,000 points is within the 1 ms budget", () => {
    const { index } = full();
    const rng = createSeededPrng(fnv1a32("TC-0421-spatial-100k"));
    const [w, s, e, nn] = index.report.dataExtent;
    const points: [number, number][] = [];
    for (let i = 0; i < 100_000; i++) {
      points.push([w + rng.next() * (e - w), s + rng.next() * (nn - s)]);
    }
    // warm-up (JIT) then measured pass with the monotonic clock
    for (let i = 0; i < 1_000; i++) {
      const [lon, lat] = points[i]!;
      index.queryProvinceAt(lon, lat);
    }
    const durations = new Float64Array(points.length);
    for (let i = 0; i < points.length; i++) {
      const [lon, lat] = points[i]!;
      const t0 = process.hrtime.bigint();
      index.queryProvinceAt(lon, lat);
      const t1 = process.hrtime.bigint();
      durations[i] = Number(t1 - t0) / 1e6;
    }
    const sorted = Array.from(durations).sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
    const p50 = at(0.5);
    const p95 = at(0.95);
    const p99 = at(0.99);
    const max = sorted[sorted.length - 1]!;
    console.log(
      `[TC-0421][PB] point queries n=${sorted.length} ` +
        `p50=${p50.toFixed(4)}ms p95=${p95.toFixed(4)}ms p99=${p99.toFixed(4)}ms ` +
        `max=${max.toFixed(4)}ms budget=1ms(p95,proposed)`,
    );
    // the proposed budget of the acceptance (target laptop class; this
    // runner is the CI-class reference)
    expect(p95).toBeLessThanOrEqual(1);
  }, 240000);

  it("PROPERTY: 200 seeded random bbox queries match the brute-force scan (incl. wrapped boxes)", () => {
    const { index, features } = full();
    const reference = bfBuild(features);
    const rng = createSeededPrng(fnv1a32("TC-0421-spatial-bbox-200"));
    const [w, s, e, nn] = index.report.dataExtent;
    for (let i = 0; i < 200; i++) {
      const spanLon = 0.5 + rng.next() * 29.5;
      const spanLat = 0.5 + rng.next() * 29.5;
      const west = w + rng.next() * (e - w - spanLon);
      const south = s + rng.next() * (nn - s - spanLat);
      const east = west + spanLon;
      const north = south + spanLat;
      const got = index.queryProvincesIntersecting([west, south, east, north]);
      expect(got.ok).toBe(true);
      if (!got.ok) return;
      // output is ascending (0 unordered results)
      for (let k = 1; k < got.provinceIds.length; k++) {
        expect(got.provinceIds[k]!).toBeGreaterThan(got.provinceIds[k - 1]!);
      }
      const expected = bfProvincesIntersecting(reference, west, south, east, north);
      expect(got.provinceIds).toEqual(expected);
    }
    // a couple of wrapped boxes around the antimeridian
    for (const [west, south, east, north] of [
      [170, -50, -170, -10],
      [175, 10, -175, 40],
    ] as [number, number, number, number][]) {
      const got = index.queryProvincesIntersecting([west, south, east, north]);
      expect(got.ok).toBe(true);
      if (!got.ok) return;
      const expected = bfProvincesIntersecting(reference, west, south, east, north);
      expect(got.provinceIds).toEqual(expected);
    }
  }, 240000);
});
