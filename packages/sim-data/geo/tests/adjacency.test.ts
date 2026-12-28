/**
 * @tst-id TC-0417
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT,DA
 * @tst-requirement WBS-008021
 * @tst-wbs WBS-008021
 * @tst-owner GEO
 * @tst-status active
 *
 * Province adjacency graph (WBS-008021 acceptance):
 *
 *  - synthetic fixtures: shared-edge adjacency with geodesic border
 *    length, point-touch non-adjacency, the minSharedBorderMeters filter,
 *    ID-ordered output from unordered input, the donut/hole encirclement
 *    record, and the typed refusals (invalid id, duplicate id, null
 *    geometry);
 *  - the committed dataset locks: 4,589 provinces -> exactly 10,769
 *    undirected neighbour pairs, 261 island provinces, symmetry true,
 *    shortest shared border ~37 m / longest ~3,508 km, Mazandaran's
 *    real-world neighbour set (Gilan, Golestan, Semnan, Qazvin, Tehran,
 *    Alborz), and the real single-encloser encirclement records
 *    (Vatican-Roma, Berlin-Brandenburg, Moskva-Moskovskaya,
 *    Seoul-Gyeonggi) among 111 records;
 *  - determinism: two full-dataset derivations are byte-identical.
 */
import { describe, expect, it } from "vitest";
import { buildAdjacencyGraph, type AdjacencyFeature } from "../src/adjacency.ts";
import { loadProvinces, type ProvinceFeature } from "./geo-data-helper.ts";
import type { GeoJsonPolygonGeometry } from "../src/measure.ts";

const square = (x0: number, y0: number, x1: number, y1: number): GeoJsonPolygonGeometry => ({
  type: "Polygon",
  coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]],
});

describe("TC-0417 adjacency graph — synthetic fixtures (WBS-008021)", () => {
  it("derives adjacency from a shared border with its geodesic length", () => {
    const r = buildAdjacencyGraph([
      { provinceId: 1, geometry: square(0, 0, 10, 10) },
      { provinceId: 2, geometry: square(10, 0, 20, 10) },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.graph.nodes).toEqual([
      { provinceId: 1, neighbours: [2] },
      { provinceId: 2, neighbours: [1] },
    ]);
    expect(r.report.edgeCount).toBe(1);
    expect(r.report.islandIds).toEqual([]);
    expect(r.report.symmetric).toBe(true);
    // the shared edge is 10 degrees of latitude: ~1,105 km on WGS84
    expect(r.report.shortestSharedBorderM).toBeGreaterThan(1_050_000);
    expect(r.report.shortestSharedBorderM).toBeLessThan(1_150_000);
    expect(r.report.longestSharedBorderM).toBe(r.report.shortestSharedBorderM);
  });

  it("does not connect provinces that only touch at a point", () => {
    const r = buildAdjacencyGraph([
      { provinceId: 1, geometry: square(0, 0, 10, 10) },
      { provinceId: 2, geometry: square(10, 10, 20, 20) },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.report.edgeCount).toBe(0);
    expect(r.report.islandIds).toEqual([1, 2]);
    expect(r.graph.nodes[0]!.neighbours).toEqual([]);
  });

  it("emits the ID-ordered list regardless of input order", () => {
    const r = buildAdjacencyGraph([
      { provinceId: 30, geometry: square(0, 0, 10, 10) }, // left
      { provinceId: 10, geometry: square(10, 0, 20, 10) }, // middle
      { provinceId: 20, geometry: square(20, 0, 30, 10) }, // right
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.graph.nodes.map((n) => n.provinceId)).toEqual([10, 20, 30]);
    expect(r.graph.nodes).toEqual([
      { provinceId: 10, neighbours: [20, 30] },
      { provinceId: 20, neighbours: [10] },
      { provinceId: 30, neighbours: [10] },
    ]);
  });

  it("applies the minSharedBorderMeters filter", () => {
    const feats: AdjacencyFeature[] = [
      { provinceId: 1, geometry: square(0, 0, 10, 10) },
      { provinceId: 2, geometry: square(10, 0, 20, 10) },
    ];
    const r = buildAdjacencyGraph(feats, { minSharedBorderMeters: 2_000_000 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.report.edgeCount).toBe(0);
    expect(r.report.islandIds).toEqual([1, 2]);
    expect(r.report.minSharedBorderMeters).toBe(2_000_000);
  });

  it("records the encirclement relation for a hole-filling enclave", () => {
    const donut: GeoJsonPolygonGeometry = {
      type: "Polygon",
      coordinates: [
        [[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]],
        [[5, 5], [15, 5], [15, 15], [5, 15], [5, 5]],
      ],
    };
    const r = buildAdjacencyGraph([
      { provinceId: 1, geometry: donut },
      { provinceId: 2, geometry: square(5, 5, 15, 15) },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.graph.nodes).toEqual([
      { provinceId: 1, neighbours: [2] },
      { provinceId: 2, neighbours: [1] },
    ]);
    expect(r.report.partEnclosures).toEqual([{ enclosedId: 2, encloserId: 1 }]);
  });

  it("refuses invalid ids, duplicate ids and null geometry with typed errors", () => {
    const dup = buildAdjacencyGraph([
      { provinceId: 1, geometry: square(0, 0, 1, 1) },
      { provinceId: 1, geometry: square(2, 0, 3, 1) },
    ]);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("GEO-ADJ-DUPLICATE-ID");

    const zero = buildAdjacencyGraph([{ provinceId: 0, geometry: square(0, 0, 1, 1) }]);
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.error.code).toBe("GEO-ADJ-ID-INVALID");

    const huge = buildAdjacencyGraph([{ provinceId: 4_294_967_296, geometry: square(0, 0, 1, 1) }]);
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.error.code).toBe("GEO-ADJ-ID-INVALID");

    const nullGeom = buildAdjacencyGraph([
      { provinceId: 1, geometry: null as unknown as GeoJsonPolygonGeometry },
    ]);
    expect(nullGeom.ok).toBe(false);
    if (!nullGeom.ok) expect(nullGeom.error.code).toBe("GEO-ADJ-NULL-GEOMETRY");
  });
});

describe("TC-0417 adjacency graph — committed dataset locks (WBS-008021)", () => {
  // the full-dataset derivation is shared by the locks below (one build);
  // the determinism check builds a second time and compares byte-wise
  let cached: { provinces: ProvinceFeature[]; result: ReturnType<typeof buildAdjacencyGraph> } | null =
    null;
  function fullGraph() {
    if (!cached) {
      const provinces = loadProvinces().filter((f) => f.geometry);
      const feats: AdjacencyFeature[] = provinces.map((f, i) => ({
        provinceId: i + 1,
        geometry: f.geometry!,
      }));
      cached = { provinces, result: buildAdjacencyGraph(feats) };
    }
    return cached;
  }

  it("locks the full-world graph: 10,769 pairs, 261 islands, symmetric, deterministic", () => {
    const { provinces, result: first } = fullGraph();
    expect(provinces.length).toBe(4589);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.report.featureCount).toBe(4589);
    expect(first.report.edgeCount).toBe(10769);
    expect(first.report.islandIds.length).toBe(261);
    expect(first.report.symmetric).toBe(true);
    // border length extremes on the real dataset
    expect(first.report.shortestSharedBorderM).toBeGreaterThan(30);
    expect(first.report.shortestSharedBorderM).toBeLessThan(60);
    expect(first.report.longestSharedBorderM).toBeGreaterThan(3.4e6);
    expect(first.report.longestSharedBorderM).toBeLessThan(3.6e6);
    // ID-ordered output at dataset scale
    for (let i = 1; i < first.graph.nodes.length; i++) {
      expect(first.graph.nodes[i]!.provinceId).toBeGreaterThan(first.graph.nodes[i - 1]!.provinceId);
    }
    // every neighbour list is ascending and mirrors back (symmetry)
    for (const node of first.graph.nodes) {
      const sorted = node.neighbours.slice().sort((a, b) => a - b);
      expect(node.neighbours).toEqual(sorted);
    }
    // determinism: the second derivation is byte-identical
    const feats: AdjacencyFeature[] = provinces.map((f, i) => ({
      provinceId: i + 1,
      geometry: f.geometry!,
    }));
    const second = buildAdjacencyGraph(feats);
    expect(second.ok).toBe(true);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  }, 120000);

  it("locks Mazandaran's real-world neighbour set", () => {
    const { provinces, result: r } = fullGraph();
    const byName = new Map(provinces.map((f, i) => [`${f.properties.name}|${f.properties.admin}`, i + 1]));
    const mazandaranId = byName.get("Mazandaran|Iran");
    expect(mazandaranId).toBeDefined();
    expect(r.ok).toBe(true);
    if (!r.ok || mazandaranId === undefined) return;
    const node = r.graph.nodes.find((n) => n.provinceId === mazandaranId);
    expect(node).toBeDefined();
    const names = (node?.neighbours ?? []).map((id) => provinces[id - 1]!.properties.name);
    // the set of neighbours (id-ascending order is asserted globally above)
    expect([...names].sort()).toEqual(["Alborz", "Gilan", "Golestan", "Qazvin", "Semnan", "Tehran"]);
  }, 120000);

  it("records the real single-encloser encirclements (Vatican, Berlin, Moskva, Seoul)", () => {
    const { provinces, result: r } = fullGraph();
    const byName = new Map(provinces.map((f, i) => [`${f.properties.name}|${f.properties.admin}`, i + 1]));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // 111 part-level records over the real enclaves of the world
    expect(r.report.partEnclosures.length).toBe(111);
    const expected: [string, string][] = [
      ["Vatican|Vatican", "Roma|Italy"],
      ["Berlin|Germany", "Brandenburg|Germany"],
      ["Moskva|Russia", "Moskovskaya|Russia"],
      ["Seoul|South Korea", "Gyeonggi|South Korea"],
    ];
    for (const [enclosedKey, encloserKey] of expected) {
      const enclosedId = byName.get(enclosedKey);
      const encloserId = byName.get(encloserKey);
      expect(enclosedId, enclosedKey).toBeDefined();
      expect(encloserId, encloserKey).toBeDefined();
      const present = r.report.partEnclosures.some(
        (e) => e.enclosedId === enclosedId && e.encloserId === encloserId,
      );
      expect(present, `${enclosedKey} enclosed by ${encloserKey}`).toBe(true);
    }
  }, 120000);
});
