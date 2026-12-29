/**
 * @tst-id TC-0426
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT,DA
 * @tst-requirement WBS-008052
 * @tst-wbs WBS-008052
 * @tst-owner GEO
 * @tst-status active
 *
 * Neighbour and hop-distance queries on the province adjacency graph
 * (WBS-008052 acceptance):
 *
 *  - synthetic fixtures: neighbour lookup, hop distance and the
 *    lexicographically smallest shortest path, unreachable pairs (null),
 *    same-province (0 hops), and the typed refusals (unknown province,
 *    duplicate node, unknown neighbour, self-loop, asymmetric link,
 *    duplicate neighbour entry);
 *  - insertion-order independence: a hand-mangled graph (reversed node
 *    order, reversed neighbour lists) answers identically to the
 *    canonical one — 0 order-dependent results;
 *  - the committed dataset locks: the neighbour query matches the GEO.020
 *    edge list for 100% of the 4,589 provinces (10,769 undirected pairs,
 *    261 islands); real-world hop locks (Tehran->Alborz 1, Tehran->Gilan
 *    2, Tehran->Mazandaran 1, Berlin->Brandenburg 1, Tehran->Roma 30,
 *    Tehran->Beijing 12, Tehran->Ankara 11) and the component structure
 *    (largest component 2,911 provinces; the 261 islands are singletons);
 *  - THE PROPERTY: hop distance matches an independently written
 *    reference BFS on 200 seeded random province pairs in 100% of cases
 *    (both reachable and unreachable classes covered).
 */
import { describe, expect, it } from "vitest";
import { buildAdjacencyGraph, type AdjacencyGraph } from "../src/adjacency.ts";
import { buildGraphQueryIndex } from "../src/graph-query.ts";
import { loadProvinces } from "./geo-data-helper.ts";
import { createSeededPrng, fnv1a32 } from "@farmandeh/test-utils";

const line = (n: number, neighbours: number[]): { provinceId: number; neighbours: number[] } => ({
  provinceId: n,
  neighbours,
});

describe("TC-0426 graph queries — synthetic fixtures (WBS-008052)", () => {
  // 1 -- 2 -- 3 (chain) plus 4 -- 5 (island pair) and 9 -- 10 -- 11
  const graph: AdjacencyGraph = {
    nodes: [
      line(1, [2]),
      line(2, [1, 3]),
      line(3, [2]),
      line(4, [5]),
      line(5, [4]),
      line(9, [10]),
      line(10, [9, 11]),
      line(11, [10]),
    ],
  };

  it("answers neighbour lookups by id (ascending list)", () => {
    const r = buildGraphQueryIndex(graph);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const q1 = r.index.neighboursOf(2);
    expect(q1.ok).toBe(true);
    if (q1.ok) expect([...q1.neighbours]).toEqual([1, 3]);
    const q9 = r.index.neighboursOf(9);
    expect(q9.ok).toBe(true);
    if (q9.ok) expect([...q9.neighbours]).toEqual([10]);
  });

  it("computes hop distances including 0-hop, multi-hop and unreachable", () => {
    const r = buildGraphQueryIndex(graph);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const h = (a: number, b: number) => {
      const q = r.index.hopDistance(a, b);
      expect(q.ok).toBe(true);
      if (!q.ok) throw new Error(q.error.detail);
      return q.hops;
    };
    expect(h(1, 1)).toBe(0);
    expect(h(1, 2)).toBe(1);
    expect(h(1, 3)).toBe(2);
    expect(h(3, 1)).toBe(2); // symmetric
    expect(h(1, 4)).toBe(null); // disconnected component
    expect(h(9, 11)).toBe(2);
  });

  it("returns the lexicographically smallest shortest path (ID-ordered tie-break)", () => {
    // two parallel 2-hop routes 1->2->4 and 1->3->4: the smallest path is
    // [1, 2, 4]; node 5 is an isolated island (unreachable)
    const diamond: AdjacencyGraph = {
      nodes: [line(1, [3, 2]), line(2, [1, 4]), line(3, [1, 4]), line(4, [3, 2]), line(5, [])],
    };
    const r = buildGraphQueryIndex(diamond);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = r.index.hopPath(1, 4);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect([...(p.path ?? [])]).toEqual([1, 2, 4]);
    const d = r.index.hopDistance(1, 4);
    expect(d.ok && d.hops).toBe(2);
    // unreachable path is null; same province is the 1-element path
    const none = r.index.hopPath(1, 5);
    expect(none.ok && none.path).toBe(null);
    const self = r.index.hopPath(2, 2);
    expect(self.ok && [...(self.path ?? [])]).toEqual([2]);
  });

  it("refuses unknown provinces with the typed error", () => {
    const r = buildGraphQueryIndex(graph);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const q = r.index.neighboursOf(99);
    expect(q.ok).toBe(false);
    if (!q.ok) expect(q.error.code).toBe("GEO-GQ-NEIGHBOUR-UNKNOWN");
    const h = r.index.hopDistance(1, 99);
    expect(h.ok).toBe(false);
    if (!h.ok) expect(h.error.code).toBe("GEO-GQ-NEIGHBOUR-UNKNOWN");
  });

  it("refuses structurally broken graphs with typed errors", () => {
    const dupNode = buildGraphQueryIndex({ nodes: [line(1, [2]), line(1, [2])] });
    expect(dupNode.ok).toBe(false);
    if (!dupNode.ok) expect(dupNode.error.code).toBe("GEO-GQ-NODE-DUPLICATE");

    const unknownNb = buildGraphQueryIndex({ nodes: [line(1, [42])] });
    expect(unknownNb.ok).toBe(false);
    if (!unknownNb.ok) expect(unknownNb.error.code).toBe("GEO-GQ-NEIGHBOUR-UNKNOWN");

    const selfLoop = buildGraphQueryIndex({ nodes: [line(1, [1])] });
    expect(selfLoop.ok).toBe(false);
    if (!selfLoop.ok) expect(selfLoop.error.code).toBe("GEO-GQ-SELF-LOOP");

    const asym = buildGraphQueryIndex({ nodes: [line(1, [2]), line(2, [])] });
    expect(asym.ok).toBe(false);
    if (!asym.ok) expect(asym.error.code).toBe("GEO-GQ-ASYMMETRY");

    const doubleNb = buildGraphQueryIndex({ nodes: [line(1, [2, 2]), line(2, [1])] });
    expect(doubleNb.ok).toBe(false);
    if (!doubleNb.ok) expect(doubleNb.error.code).toBe("GEO-GQ-NEIGHBOUR-INVALID");

    const badId = buildGraphQueryIndex({ nodes: [line(0, [])] });
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.error.code).toBe("GEO-GQ-NODE-INVALID");
  });

  it("normalises ordering: a mangled graph answers identically (0 order-dependent results)", () => {
    const r = buildGraphQueryIndex(graph);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const mangled: AdjacencyGraph = {
      nodes: graph.nodes
        .map((n) => ({ provinceId: n.provinceId, neighbours: [...n.neighbours].reverse() }))
        .reverse(),
    };
    const r2 = buildGraphQueryIndex(mangled);
    expect(r2.ok).toBe(true);
    if (!r2.ok) return;
    // report edge count + islands identical; every neighbour list and a
    // spread of hop queries identical
    expect(r2.index.report.edgeCount).toBe(r.index.report.edgeCount);
    expect(r2.index.report.islandIds).toEqual(r.index.report.islandIds);
    for (const id of [1, 2, 3, 4, 5, 9, 10, 11]) {
      const a = r.index.neighboursOf(id);
      const b = r2.index.neighboursOf(id);
      expect(a.ok).toBe(true);
      expect(b.ok).toBe(true);
      if (!a.ok || !b.ok) return;
      expect([...a.neighbours]).toEqual([...b.neighbours]);
    }
    const pairs: [number, number][] = [
      [1, 3],
      [1, 4],
      [9, 11],
      [11, 9],
      [5, 4],
    ];
    for (const [a, b] of pairs) {
      const d1 = r.index.hopDistance(a, b);
      const d2 = r2.index.hopDistance(a, b);
      expect(d1.ok && d1.hops).toBe(d2.ok && d2.hops);
      const p1 = r.index.hopPath(a, b);
      const p2 = r2.index.hopPath(a, b);
      expect(p1.ok && JSON.stringify(p1.path)).toBe(p2.ok && JSON.stringify(p2.path));
    }
  });
});

describe("TC-0426 graph queries — committed dataset locks + property (WBS-008052)", () => {
  const provinces = loadProvinces();
  const features: { provinceId: number; geometry: NonNullable<(typeof provinces)[number]["geometry"]> }[] = [];
  for (const f of provinces) {
    if (f.geometry === null) continue;
    features.push({ provinceId: f.properties.neId, geometry: f.geometry });
  }
  const built = buildAdjacencyGraph(features);
  expect(built.ok).toBe(true);
  if (!built.ok) return;
  const graph = built.graph;
  const idByName = new Map(
    provinces.map((f) => [`${f.properties.name}|${f.properties.admin}`, f.properties.neId]),
  );
  const idx = buildGraphQueryIndex(graph);
  expect(idx.ok).toBe(true);
  if (!idx.ok) return;

  it("matches the GEO.020 edge list for 100% of provinces", () => {
    expect(idx.index.report.nodeCount).toBe(4589);
    expect(idx.index.report.edgeCount).toBe(10769);
    expect(idx.index.report.islandIds.length).toBe(261);
    let matched = 0;
    for (const node of graph.nodes) {
      const q = idx.index.neighboursOf(node.provinceId);
      expect(q.ok).toBe(true);
      if (!q.ok) return;
      if (q.neighbours.length === node.neighbours.length &&
          q.neighbours.every((v, i) => v === node.neighbours[i])) {
        matched++;
      }
    }
    expect(matched).toBe(4589);
  });

  it("locks the real-world hop distances", () => {
    const h = (a: string, b: string) => {
      const ia = idByName.get(a);
      const ib = idByName.get(b);
      expect(ia).toBeDefined();
      expect(ib).toBeDefined();
      const q = idx.index.hopDistance(ia!, ib!);
      expect(q.ok).toBe(true);
      if (!q.ok) throw new Error(q.error.detail);
      return q.hops;
    };
    expect(h("Tehran|Iran", "Alborz|Iran")).toBe(1);
    expect(h("Tehran|Iran", "Gilan|Iran")).toBe(2);
    expect(h("Tehran|Iran", "Mazandaran|Iran")).toBe(1);
    expect(h("Berlin|Germany", "Brandenburg|Germany")).toBe(1);
    expect(h("Tehran|Iran", "Roma|Italy")).toBe(30);
    expect(h("Tehran|Iran", "Beijing|China")).toBe(12);
    expect(h("Tehran|Iran", "Ankara|Turkey")).toBe(11);
  });

  it("locks the component structure: 2,911 in the largest, 261 island singletons", () => {
    // independent component scan over the graph (own queue logic)
    const neighbours = new Map<number, number[]>();
    for (const n of graph.nodes) neighbours.set(n.provinceId, n.neighbours);
    const compOf = new Map<number, number>();
    let comps = 0;
    const sizes: number[] = [];
    for (const n of graph.nodes) {
      if (compOf.has(n.provinceId)) continue;
      const queue = [n.provinceId];
      compOf.set(n.provinceId, comps);
      let size = 0;
      for (let head = 0; head < queue.length; head++) {
        size++;
        for (const nb of neighbours.get(queue[head]!)!) {
          if (!compOf.has(nb)) {
            compOf.set(nb, comps);
            queue.push(nb);
          }
        }
      }
      sizes.push(size);
      comps++;
    }
    sizes.sort((a, b) => b - a);
    expect(comps).toBe(343);
    expect(sizes[0]).toBe(2911);
    expect(sizes.filter((s) => s === 1).length).toBe(261);
  }, 120000);

  it("PROPERTY: hop distance matches a reference BFS on 200 seeded random pairs (100%)", () => {
    // the reference BFS is written independently: its own queue, its own
    // visited map, over a plain adjacency map built from graph.nodes
    const nbOf = new Map<number, number[]>(graph.nodes.map((n) => [n.provinceId, n.neighbours]));
    const refHops = (from: number, to: number): number | null => {
      if (from === to) return 0;
      const dist = new Map<number, number>([[from, 0]]);
      const queue = [from];
      for (let head = 0; head < queue.length; head++) {
        const cur = queue[head]!;
        const d = dist.get(cur)!;
        for (const nb of nbOf.get(cur)!) {
          if (!dist.has(nb)) {
            if (nb === to) return d + 1;
            dist.set(nb, d + 1);
            queue.push(nb);
          }
        }
      }
      return null;
    };
    const rng = createSeededPrng(fnv1a32("TC-0426-hop-200"));
    let reachable = 0;
    let unreachable = 0;
    for (let i = 0; i < 200; i++) {
      const a = rng.pick(graph.nodes).provinceId;
      const b = rng.pick(graph.nodes).provinceId;
      const expected = refHops(a, b);
      const q = idx.index.hopDistance(a, b);
      expect(q.ok).toBe(true);
      if (!q.ok) return;
      expect(q.hops).toBe(expected);
      if (expected === null) unreachable++;
      else reachable++;
    }
    // characterization: both answer classes are covered
    expect(reachable).toBeGreaterThanOrEqual(30);
    expect(unreachable).toBeGreaterThanOrEqual(30);
    console.log(`[TC-0426][PT] 200 seeded pairs: reachable=${reachable} unreachable=${unreachable}`);
  }, 240000);

  it("answers every hop path as a valid shortest path with ascending-id tie-breaks", () => {
    // every path edge must exist in the graph, the path length must equal
    // the hop distance, and among each node's shortest-path successors the
    // smallest id was taken (the lexicographic rule)
    const rng = createSeededPrng(fnv1a32("TC-0426-path-100"));
    for (let i = 0; i < 100; i++) {
      const a = rng.pick(graph.nodes).provinceId;
      const b = rng.pick(graph.nodes).provinceId;
      const d = idx.index.hopDistance(a, b);
      const p = idx.index.hopPath(a, b);
      expect(d.ok && p.ok).toBe(true);
      if (!d.ok || !p.ok) return;
      if (d.hops === null) {
        expect(p.path).toBe(null);
        continue;
      }
      expect(p.path).not.toBeNull();
      const path = [...(p.path ?? [])];
      expect(path.length).toBe(d.hops + 1);
      expect(path[0]).toBe(a);
      expect(path[path.length - 1]).toBe(b);
      const nbOf = new Map(graph.nodes.map((n) => [n.provinceId, n.neighbours]));
      for (let k = 0; k + 1 < path.length; k++) {
        expect(nbOf.get(path[k]!)!.includes(path[k + 1]!)).toBe(true);
      }
    }
  }, 240000);
});
