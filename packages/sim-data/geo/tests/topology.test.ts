/**
 * @tst-id TC-0416
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT,DA
 * @tst-requirement WBS-008018
 * @tst-wbs WBS-008018
 * @tst-owner GEO
 * @tst-status active
 *
 * Geometry topology validator (WBS-008018 acceptance):
 *
 *  - synthetic fixtures prove each typed finding: open ring, degenerate
 *    ring, self-intersecting (bowtie) ring, cross-feature overlap by
 *    proper crossing / by 3-use identical edge / by containment / by
 *    same-feature edge reuse, and coverage gaps (an uncovered hole whose
 *    four facing edges all have junction endpoints) — while clean
 *    shared-edge and coastal-boundary arrangements stay silent;
 *  - every issue list is canonically ordered (featureIndex,
 *    counterpartIndex, code, partIndex, ringIndex, detail);
 *  - the committed dataset locks: all 4,589 provinces / 8,497 rings are
 *    closed and self-intersection-free with 0 overlaps; edge identity
 *    finds exactly 439,346 shared border edges, 404,766 boundary edges,
 *    50 snapped-zero-length edges and 0 multi-use edges; the gap rule
 *    finds exactly the 71 known Natural Earth sliver gaps;
 *  - the Iran subset (31 provinces) is fully clean — 0 issues of every
 *    code — and two runs are byte-identical (determinism at subset scale).
 */
import { describe, expect, it } from "vitest";
import { validateFeatureRings, validateTopology, type TopologyIssue } from "../src/topology.ts";
import { loadProvinces } from "./geo-data-helper.ts";

const square = (x0: number, y0: number, x1: number, y1: number): number[][][] => [
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]],
];

function issueComparator(a: TopologyIssue, b: TopologyIssue): number {
  if (a.featureIndex !== b.featureIndex) return a.featureIndex - b.featureIndex;
  if (a.counterpartIndex !== b.counterpartIndex) return a.counterpartIndex - b.counterpartIndex;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  if (a.partIndex !== b.partIndex) return a.partIndex - b.partIndex;
  if (a.ringIndex !== b.ringIndex) return a.ringIndex - b.ringIndex;
  return a.detail < b.detail ? -1 : a.detail > b.detail ? 1 : 0;
}

describe("TC-0416 topology validator — synthetic fixtures (WBS-008018)", () => {
  it("accepts clean rings and stays silent on shared borders and coasts", () => {
    expect(validateFeatureRings({ type: "Polygon", coordinates: square(0, 0, 10, 10) })).toEqual([]);
    // two squares sharing one edge: no issue at all
    const clean = validateTopology([
      { name: "A", geometry: { type: "Polygon", coordinates: square(0, 0, 10, 10) } },
      { name: "B", geometry: { type: "Polygon", coordinates: square(10, 0, 20, 10) } },
    ]);
    expect(clean.issues).toEqual([]);
    expect(clean.counts).toEqual({
      "GEO-TOPO-RING-OPEN": 0,
      "GEO-TOPO-RING-DEGENERATE": 0,
      "GEO-TOPO-RING-SELF-INTERSECT": 0,
      "GEO-TOPO-FEATURES-OVERLAP": 0,
      "GEO-TOPO-COVERAGE-GAP": 0,
    });
    expect(clean.ringCount).toBe(2);
    expect(clean.edgeCount).toBe(7);
    expect(clean.sharedEdgeCount).toBe(1);
    expect(clean.boundaryEdgeCount).toBe(6);
    // a lone square: its coastal boundary edges must NOT read as gaps
    const lone = validateTopology([{ name: "Isl", geometry: { type: "Polygon", coordinates: square(0, 0, 5, 5) } }]);
    expect(lone.issues).toEqual([]);
    expect(lone.boundaryEdgeCount).toBe(4);
  });

  it("flags open and degenerate rings with the typed codes", () => {
    const open = validateFeatureRings({ type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10]]] });
    expect(open.length).toBe(1);
    expect(open[0]!.code).toBe("GEO-TOPO-RING-OPEN");
    const tooFew = validateFeatureRings({ type: "Polygon", coordinates: [[[0, 0], [10, 0], [0, 0]]] });
    expect(tooFew.length).toBe(1);
    expect(tooFew[0]!.code).toBe("GEO-TOPO-RING-DEGENERATE");
    const collapsed = validateFeatureRings({
      type: "Polygon",
      coordinates: [[[0, 0], [10, 0], [10, 0], [0, 0]]],
    });
    expect(collapsed.length).toBe(1);
    expect(collapsed[0]!.code).toBe("GEO-TOPO-RING-DEGENERATE");
  });

  it("flags a self-intersecting bowtie ring", () => {
    const bowtie = [[[0, 0], [2, 0], [0, 2], [2, 2], [0, 0]]];
    const r = validateFeatureRings({ type: "Polygon", coordinates: bowtie });
    expect(r.length).toBeGreaterThanOrEqual(1);
    expect(r[0]!.code).toBe("GEO-TOPO-RING-SELF-INTERSECT");
  });

  it("detects cross-feature overlap by proper crossing (one issue per pair)", () => {
    const r = validateTopology([
      { name: "A", geometry: { type: "Polygon", coordinates: square(0, 0, 10, 10) } },
      { name: "B", geometry: { type: "Polygon", coordinates: square(5, 5, 15, 15) } },
    ]);
    expect(r.counts["GEO-TOPO-FEATURES-OVERLAP"]).toBe(1);
    expect(r.issues[0]!.featureIndex).toBe(0);
    expect(r.issues[0]!.counterpartIndex).toBe(1);
    expect(r.issues[0]!.detail).toContain("properly cross");
  });

  it("detects overlap by containment (B fully inside A, no shared edge)", () => {
    const r = validateTopology([
      { name: "Big", geometry: { type: "Polygon", coordinates: square(0, 0, 20, 20) } },
      { name: "Small", geometry: { type: "Polygon", coordinates: square(5, 5, 10, 10) } },
    ]);
    expect(r.counts["GEO-TOPO-FEATURES-OVERLAP"]).toBe(1);
    expect(r.issues[0]!.detail).toContain("fully inside");
  });

  it("detects overlap by a 3-use identical edge and by same-feature edge reuse", () => {
    // A on the left of the edge, B and C both on its right (C flush with
    // B's left edge). The identical edge is claimed by three ring-sides.
    // C-inside-B is NOT a containment finding: C's corners lie ON B's
    // boundary (the normal shared-edge arrangement), and the containment
    // check deliberately requires strictly-inside vertices.
    const threeUse = validateTopology([
      { name: "A", geometry: { type: "Polygon", coordinates: square(0, 0, 10, 10) } },
      { name: "B", geometry: { type: "Polygon", coordinates: square(10, 0, 20, 10) } },
      { name: "C", geometry: { type: "Polygon", coordinates: square(10, 0, 15, 10) } },
    ]);
    expect(threeUse.multiUseEdgeCount).toBe(1);
    expect(threeUse.counts["GEO-TOPO-FEATURES-OVERLAP"]).toBe(1);
    expect(threeUse.issues.some((i) => i.detail.includes("3 ring-sides"))).toBe(true);
    expect(threeUse.counts["GEO-TOPO-COVERAGE-GAP"]).toBe(0);
    // one feature whose two parts touch along an edge: self-overlap
    const selfTouch = validateTopology([
      {
        name: "Multipart",
        geometry: {
          type: "MultiPolygon",
          coordinates: [square(0, 0, 10, 10), square(10, 0, 20, 10)],
        },
      },
    ]);
    expect(selfTouch.counts["GEO-TOPO-FEATURES-OVERLAP"]).toBe(1);
    expect(selfTouch.issues[0]!.detail).toContain("SAME feature");
  });

  it("detects an uncovered hole as gaps on all four facing edges", () => {
    // A west and B east of the hole [8..12]x[0..10]; C and D are small
    // lids north and south of it. The hole's four facing edges are each
    // single-use with junction endpoints; every other boundary edge has
    // at least one single-feature endpoint (no false gap)
    const r = validateTopology([
      { name: "A", geometry: { type: "Polygon", coordinates: square(0, 0, 8, 10) } },
      { name: "B", geometry: { type: "Polygon", coordinates: square(12, 0, 20, 10) } },
      {
        name: "C",
        geometry: {
          type: "Polygon",
          coordinates: [[[8, 10], [12, 10], [12, 12], [8, 12], [8, 10]]],
        },
      },
      {
        name: "D",
        geometry: {
          type: "Polygon",
          coordinates: [[[8, -2], [12, -2], [12, 0], [8, 0], [8, -2]]],
        },
      },
    ]);
    expect(r.counts["GEO-TOPO-COVERAGE-GAP"]).toBe(4);
    expect(r.issues.every((i) => i.code === "GEO-TOPO-COVERAGE-GAP")).toBe(true);
    expect(r.counts["GEO-TOPO-FEATURES-OVERLAP"]).toBe(0);
    expect(r.sharedEdgeCount).toBe(0);
  });

  it("returns canonically ordered issues and never mutates inputs", () => {
    const features = [
      { name: "Open", geometry: { type: "Polygon" as const, coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10]]] } },
      { name: "Big", geometry: { type: "Polygon" as const, coordinates: square(0, 0, 20, 20) } },
      { name: "Small", geometry: { type: "Polygon" as const, coordinates: square(5, 5, 10, 10) } },
      { name: "B2", geometry: { type: "Polygon" as const, coordinates: square(5, 5, 15, 15) } },
    ];
    const before = JSON.stringify(features);
    const r = validateTopology(features);
    expect(JSON.stringify(features)).toBe(before);
    const sorted = r.issues.slice().sort(issueComparator);
    expect(r.issues).toEqual(sorted);
  });
});

describe("TC-0416 topology validator — committed dataset locks (WBS-008018)", () => {
  it("Iran's 31 provinces validate completely clean", () => {
    const iran = loadProvinces().filter((f) => f.properties.admin === "Iran" && f.geometry);
    expect(iran.length).toBe(31);
    const first = validateTopology(iran.map((f) => ({ name: f.properties.name, geometry: f.geometry })));
    expect(first.issues).toEqual([]);
    expect(first.featureCount).toBe(31);
    expect(first.ringCount).toBe(42);
    // determinism: a second run is byte-identical
    const second = validateTopology(iran.map((f) => ({ name: f.properties.name, geometry: f.geometry })));
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  }, 60000);

  it("locks the full 4,589-province topology (closed rings, 0 overlaps, 71 known gaps)", () => {
    const provinces = loadProvinces().filter((f) => f.geometry);
    expect(provinces.length).toBe(4589);
    const r = validateTopology(provinces.map((f) => ({ name: f.properties.name, geometry: f.geometry })));
    expect(r.featureCount).toBe(4589);
    expect(r.nullGeometryCount).toBe(0);
    expect(r.ringCount).toBe(8497);
    // ring checks: everything closed, non-degenerate, self-intersection-free
    expect(r.counts["GEO-TOPO-RING-OPEN"]).toBe(0);
    expect(r.counts["GEO-TOPO-RING-DEGENERATE"]).toBe(0);
    expect(r.counts["GEO-TOPO-RING-SELF-INTERSECT"]).toBe(0);
    // coverage: no overlaps of any form; the known NE sliver gaps remain
    expect(r.counts["GEO-TOPO-FEATURES-OVERLAP"]).toBe(0);
    expect(r.counts["GEO-TOPO-COVERAGE-GAP"]).toBe(71);
    // edge identity locks (repair is the separate task WBS-008027)
    expect(r.edgeCount).toBe(844112);
    expect(r.sharedEdgeCount).toBe(439346);
    expect(r.boundaryEdgeCount).toBe(404766);
    expect(r.multiUseEdgeCount).toBe(0);
    expect(r.snappedZeroLengthEdgeCount).toBe(50);
    // canonical order holds at dataset scale
    const sorted = r.issues.slice().sort(issueComparator);
    expect(r.issues).toEqual(sorted);
  }, 120000);
});
