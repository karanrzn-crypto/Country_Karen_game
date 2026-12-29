/**
 * probe-hops.mjs — P05 wave 6 pre-implementation probe (WBS-008052).
 * Real-world hop-distance locks over the committed adjacency graph.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

const V2 = "/home/z/my-project/game-v2";
const geo = await import(join(V2, "packages/sim-data/geo/src/index.ts"));

const provDoc = JSON.parse(
  brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"),
);
const feats = provDoc.features
  .filter((f) => f.geometry)
  .map((f) => ({ provinceId: f.properties.neId, geometry: f.geometry }));
const byName = new Map(
  provDoc.features.map((f) => [f.properties.name + "|" + f.properties.admin, f.properties.neId]),
);

const t0 = Date.now();
const adj = geo.buildAdjacencyGraph(feats);
console.log("graph built in", Date.now() - t0, "ms; edges:", adj.report.edgeCount);
const nodes = new Map(adj.graph.nodes.map((n) => [n.provinceId, n]));

function hops(a, b) {
  const dist = new Map([[a, 0]]);
  const queue = [a];
  for (let h = 0; h < queue.length; h++) {
    const cur = queue[h];
    if (cur === b) return dist.get(cur);
    for (const nb of nodes.get(cur).neighbours) {
      if (!dist.has(nb)) {
        dist.set(nb, dist.get(cur) + 1);
        queue.push(nb);
      }
    }
  }
  return null;
}

const pairs = [
  ["Tehran|Iran", "Alborz|Iran"],
  ["Tehran|Iran", "Gilan|Iran"],
  ["Tehran|Iran", "Mazandaran|Iran"],
  ["Roma|Italy", "Vatican|Italy"],
  ["Moskva|Russia", "Moskovskaya oblast|Russia"],
  ["Berlin|Germany", "Brandenburg|Germany"],
  ["Seoul|South Korea", "Gyeonggi-do|South Korea"],
  ["Tehran|Iran", "Roma|Italy"],
  ["Tehran|Iran", "Beijing|China"],
  ["Tehran|Iran", "Ankara|Turkey"],  // hmm — Ankara admin name?
];
for (const [a, b] of pairs) {
  const ia = byName.get(a);
  const ib = byName.get(b);
  if (ia == null || ib == null) {
    console.log(`${a} -> ${b}: NAME NOT FOUND (${ia == null ? "a" : "b"})`);
    continue;
  }
  console.log(`${a} -> ${b}: ${hops(ia, ib)} hops`);
}

// reachable-pair characterization: how many of the provinces are in the
// largest connected component (for the 200-random-pairs test design)
const comp = new Map();
let next = 0;
for (const n of adj.graph.nodes) {
  if (comp.has(n.provinceId)) continue;
  const queue = [n.provinceId];
  comp.set(n.provinceId, next);
  for (let h = 0; h < queue.length; h++) {
    for (const nb of nodes.get(queue[h]).neighbours) {
      if (!comp.has(nb)) {
        comp.set(nb, next);
        queue.push(nb);
      }
    }
  }
  next++;
}
const size = new Map();
for (const c of comp.values()) size.set(c, (size.get(c) ?? 0) + 1);
const sizes = [...size.values()].sort((x, y) => y - x);
console.log("components:", sizes.length, "; largest:", sizes[0], "; singletons:", sizes.filter((s) => s === 1).length);
// island check: islands (261) are singletons?
const islands = adj.report.islandIds.length;
console.log("island provinces:", islands);
