/**
 * @tst-id TC-0429
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence PT,UT
 * @tst-requirement WBS-008037
 * @tst-wbs WBS-008037
 * @tst-owner GEO
 * @tst-status active
 *
 * Geometry invariants over random subsets of the province dataset after
 * simplification (WBS-008037 acceptance):
 *
 *  - THE PROPERTY: 10,000 seeded random subsets (2..6 provinces each,
 *    drawn from Iran's 31 committed provinces — the pool where shared
 *    borders are dense) are simplified at the 10 km tier tolerance and
 *    checked on all FOUR invariants: unique IDs, closed rings, no
 *    feature overlap, symmetric adjacency. 0 failing invariants; the
 *    seed is logged and derived from the suite id.
 *  - The adjacency check is meaningful: a large fraction of the cases
 *    contains at least one shared border (characterization floor).
 *  - MUTATION DETECTION: 20 of 20 seeded runs that flip/remove exactly
 *    one adjacency edge of a case graph are detected (the symmetry
 *    detector flags the breach; an independent in-test scan confirms
 *    the mutation really broke symmetry).
 */
import { describe, expect, it } from "vitest";
import { buildAdjacencyGraph, type AdjacencyGraph } from "../src/adjacency.ts";
import { simplifyFeatures } from "../src/simplify.ts";
import { validateTopology } from "../src/topology.ts";
import { buildGraphQueryIndex } from "../src/graph-query.ts";
import { loadProvinces } from "./geo-data-helper.ts";
import { createSeededPrng, fnv1a32 } from "@farmandeh/test-utils";

const POOL_ADMIN = "Iran";
const TOLERANCE_KM = 10;
const CASES = 10_000;

describe("TC-0429 geometry invariants — 10,000-case property (WBS-008037)", () => {
  const provinces = loadProvinces();
  const pool = provinces
    .filter((f) => f.geometry && f.properties.admin === POOL_ADMIN)
    .map((f) => ({ provinceId: f.properties.neId, name: f.properties.name, geometry: f.geometry }));
  // pool lock: Iran contributes 31 provinces to the committed dataset
  expect(pool.length).toBe(31);

  /** One case: subset -> simplify -> the 4 invariant checks. */
  interface CaseOutcome {
    caseIndex: number;
    subsetIds: number[];
    uniqueIds: boolean;
    ringsClosed: boolean;
    noOverlap: boolean;
    adjacencySymmetric: boolean;
    sharedBorderPairs: number;
  }

  const runCase = (subset: typeof pool, caseIndex: number): CaseOutcome => {
    // 1. unique IDs
    const ids = subset.map((f) => f.provinceId);
    const uniqueIds = new Set(ids).size === ids.length;

    // simplify the subset (shared edges inside the subset are simplified
    // once and reused by every referencing ring — the wave-3 guarantee
    // this property re-locks on random subsets)
    const simp = simplifyFeatures(
      subset.map((f) => ({ name: f.name, geometry: f.geometry })),
      { toleranceKm: TOLERANCE_KM },
    );
    expect(simp.ok).toBe(true);
    if (!simp.ok) throw new Error(simp.error.detail);
    const features: { provinceId: number; geometry: NonNullable<(typeof subset)[number]["geometry"]> }[] = [];
    for (let i = 0; i < simp.features.length; i++) {
      const g = simp.features[i]!.geometry;
      if (g === null) throw new Error(`simplification produced null geometry for ${subset[i]!.name}`);
      features.push({ provinceId: subset[i]!.provinceId, geometry: g });
    }

    // 2. closed rings (every simplified ring repeats its first position;
    // the topology validator's ring checks must also be clean of
    // RING-OPEN / RING-DEGENERATE findings)
    let ringsClosed = true;
    for (const f of features) {
      if (!f.geometry) {
        ringsClosed = false;
        continue;
      }
      const parts = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
      for (const part of parts) {
        for (const ring of part) {
          const first = ring[0]!;
          const last = ring[ring.length - 1]!;
          if (first[0] !== last[0] || first[1] !== last[1]) ringsClosed = false;
        }
      }
    }
    const topo = validateTopology(features.map((f, i) => ({ name: `f${i}`, geometry: f.geometry })));
    if (topo.counts["GEO-TOPO-RING-OPEN"]! > 0 || topo.counts["GEO-TOPO-RING-DEGENERATE"]! > 0) {
      ringsClosed = false;
    }

    // 3. no feature overlap (coverage GAPS are legitimate for a subset —
    // excluded neighbours leave open space; only OVERLAP is an error)
    const noOverlap = topo.counts["GEO-TOPO-FEATURES-OVERLAP"]! === 0;

    // 4. symmetric adjacency over the simplified subset
    const adj = buildAdjacencyGraph(features);
    const adjacencySymmetric = adj.ok && adj.report.symmetric;
    const sharedBorderPairs = adj.ok ? adj.report.edgeCount : 0;

    return {
      caseIndex,
      subsetIds: ids,
      uniqueIds,
      ringsClosed,
      noOverlap,
      adjacencySymmetric,
      sharedBorderPairs,
    };
  };

  it("PROPERTY: 10,000 seeded subsets pass all 4 invariants after simplification", () => {
    const seed = fnv1a32("TC-0429-geo-invariants-10k");
    const rng = createSeededPrng(seed);
    console.log(`[TC-0429][PT] seed=${seed} pool=${pool.length} provinces of ${POOL_ADMIN} tolerance=${TOLERANCE_KM}km cases=${CASES}`);
    let failures = 0;
    let casesWithSharedBorder = 0;
    const invariantStats = { uniqueIds: 0, ringsClosed: 0, noOverlap: 0, adjacencySymmetric: 0 };
    for (let c = 0; c < CASES; c++) {
      const k = 2 + rng.int(5); // 2..6
      const pick = rng.shuffle(pool).slice(0, k);
      const outcome = runCase(pick, c);
      if (outcome.uniqueIds) invariantStats.uniqueIds++;
      if (outcome.ringsClosed) invariantStats.ringsClosed++;
      if (outcome.noOverlap) invariantStats.noOverlap++;
      if (outcome.adjacencySymmetric) invariantStats.adjacencySymmetric++;
      if (outcome.sharedBorderPairs > 0) casesWithSharedBorder++;
      if (!outcome.uniqueIds || !outcome.ringsClosed || !outcome.noOverlap || !outcome.adjacencySymmetric) {
        failures++;
        if (failures <= 5) {
          console.error(`[TC-0429] FAIL case ${c}: ${JSON.stringify(outcome)}`);
        }
      }
    }
    expect(failures).toBe(0);
    expect(invariantStats.uniqueIds).toBe(CASES);
    expect(invariantStats.ringsClosed).toBe(CASES);
    expect(invariantStats.noOverlap).toBe(CASES);
    expect(invariantStats.adjacencySymmetric).toBe(CASES);
    // characterization: the adjacency check is not vacuous — most cases
    // contain at least one shared border
    console.log(
      `[TC-0429][PT] cases with >= 1 shared border: ${casesWithSharedBorder}/${CASES}`,
    );
    expect(casesWithSharedBorder).toBeGreaterThanOrEqual(Math.floor(CASES * 0.5));
  }, 600000);

  it("MUTATION: 1 flipped adjacency edge is detected in 20 of 20 seeded runs", () => {
    const rng = createSeededPrng(fnv1a32("TC-0429-mutation-20"));
    let detected = 0;
    for (let run = 0; run < 20; run++) {
      // build a real simplified case graph
      const k = 3 + rng.int(3);
      const subset = rng.shuffle(pool).slice(0, k);
      const simp = simplifyFeatures(
        subset.map((f) => ({ name: f.name, geometry: f.geometry })),
        { toleranceKm: TOLERANCE_KM },
      );
      expect(simp.ok).toBe(true);
      if (!simp.ok) return;
      const features: { provinceId: number; geometry: NonNullable<(typeof subset)[number]["geometry"]> }[] = [];
      for (let i = 0; i < simp.features.length; i++) {
        const g = simp.features[i]!.geometry;
        if (g === null) throw new Error("simplification produced null geometry");
        features.push({ provinceId: subset[i]!.provinceId, geometry: g });
      }
      const adj = buildAdjacencyGraph(features);
      expect(adj.ok).toBe(true);
      if (!adj.ok) return;
      // the mutation needs at least one edge; Iran subsets almost always
      // have one — otherwise draw again (the retry graph REPLACES the
      // case graph so the edge list and the mutated graph stay coherent)
      let active = adj.graph;
      let edges: [number, number][] = [];
      for (const node of active.nodes) {
        for (const nb of node.neighbours) {
          if (node.provinceId < nb) edges.push([node.provinceId, nb]);
        }
      }
      let attempts = 0;
      while (edges.length === 0 && attempts < 10) {
        const retry = rng.shuffle(pool).slice(0, 8);
        const simp2 = simplifyFeatures(
          retry.map((f) => ({ name: f.name, geometry: f.geometry })),
          { toleranceKm: TOLERANCE_KM },
        );
        if (!simp2.ok) break;
        const f2: { provinceId: number; geometry: NonNullable<(typeof retry)[number]["geometry"]> }[] = [];
        for (let i = 0; i < simp2.features.length; i++) {
          const g = simp2.features[i]!.geometry;
          if (g === null) break;
          f2.push({ provinceId: retry[i]!.provinceId, geometry: g });
        }
        const adj2 = buildAdjacencyGraph(f2);
        if (!adj2.ok) break;
        active = adj2.graph;
        edges = [];
        for (const node of active.nodes) {
          for (const nb of node.neighbours) {
            if (node.provinceId < nb) edges.push([node.provinceId, nb]);
          }
        }
        attempts++;
      }
      expect(edges.length).toBeGreaterThan(0);
      if (edges.length === 0) return;

      // flip ONE edge: remove the a->b direction only (asymmetry)
      const [a, b] = rng.pick(edges);
      const mutated: AdjacencyGraph = {
        nodes: active.nodes.map((n) => ({
          provinceId: n.provinceId,
          neighbours:
            n.provinceId === a ? n.neighbours.filter((x) => x !== b) : [...n.neighbours],
        })),
      };
      // independent sanity: the mutation really broke symmetry
      const nodeA = mutated.nodes.find((n) => n.provinceId === a)!;
      const nodeB = mutated.nodes.find((n) => n.provinceId === b)!;
      expect(nodeB.neighbours.includes(a)).toBe(true);
      expect(nodeA.neighbours.includes(b)).toBe(false);
      // the detector must flag it (typed GEO-GQ-ASYMMETRY)
      const q = buildGraphQueryIndex(mutated);
      if (!q.ok && q.error.code === "GEO-GQ-ASYMMETRY") detected++;
      else {
        console.error(`[TC-0429] mutation run ${run} NOT detected: ${JSON.stringify(q)}`);
      }
    }
    expect(detected).toBe(20);
  }, 120000);
});
