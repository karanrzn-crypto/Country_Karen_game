#!/usr/bin/env node
/**
 * p05w5-debug-pocket.mjs — debug the 3 enclosed-pocket rows: component ring
 * size/bbox/degree profile, nearest hydrography features, hydro vertices
 * inside the ring.
 */
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { join } from "node:path";

const V2 = "/home/z/my-project/game-v2";
const prov = JSON.parse(brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"));
const hydro = JSON.parse(brotliDecompressSync(readFileSync(join(V2, "data/geo/hydrography.geojson.br"))).toString("utf8"));

function partsOf(g) { return g.type === "Polygon" ? [g.coordinates] : g.coordinates; }
const TOL = 1e-9, SCALE = 1 / TOL;
const snap = (v) => Math.round(v * SCALE);
const vkey = (p) => `${snap(p[0])},${snap(p[1])}`;

// rebuild single-use structure
const edgeSeen = new Map();
const edgeOwner = new Map();
for (let fi = 0; fi < prov.features.length; fi++) {
  const f = prov.features[fi];
  if (!f.geometry) continue;
  for (const part of partsOf(f.geometry)) for (const ring of part) {
    const m = ring.length - 1;
    for (let i = 0; i < m; i++) {
      const p = ring[i], q = ring[(i + 1) % m];
      const ka = vkey(p), kb = vkey(q);
      if (ka === kb) continue;
      const ek = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
      const s = (edgeSeen.get(ek) ?? 0) + 1;
      edgeSeen.set(ek, s);
      if (s === 1) edgeOwner.set(ek, { fi, p, q });
    }
  }
}
const vertFeats = new Map();
for (let fi = 0; fi < prov.features.length; fi++) {
  const f = prov.features[fi];
  if (!f.geometry) continue;
  const seen = new Set();
  for (const part of partsOf(f.geometry)) for (const ring of part) for (const p of ring) {
    const k = vkey(p);
    if (seen.has(k)) continue;
    seen.add(k);
    if (!vertFeats.has(k)) vertFeats.set(k, new Set());
    vertFeats.get(k).add(fi);
  }
}
const targets = ["-57602793000,-30190517000~-57611698000,-30182963000", "-57602793000,-30190517000~-57642466000,-30193092000", "48863433000,38747945000~48868500000,38602498000"];

const sAdj = new Map();
for (const [ek, s] of edgeSeen) if (s === 1) {
  const [va, vb] = ek.split("~");
  if (!sAdj.has(va)) sAdj.set(va, []);
  if (!sAdj.has(vb)) sAdj.set(vb, []);
  sAdj.get(va).push(vb); sAdj.get(vb).push(va);
}

function pipRing(pt, ring) {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

for (const tk of targets) {
  const [va] = tk.split("~");
  // component
  const seenV = new Set();
  const stack = [va];
  const vs = [];
  while (stack.length) {
    const x = stack.pop();
    if (seenV.has(x)) continue;
    seenV.add(x); vs.push(x);
    for (const o of sAdj.get(x) ?? []) if (!seenV.has(o)) stack.push(o);
  }
  vs.sort();
  const degs = vs.map((v) => sAdj.get(v).length);
  const degDist = {};
  for (const d of degs) degDist[d] = (degDist[d] ?? 0) + 1;
  const edgesInComp = new Set();
  for (const v of vs) for (const o of sAdj.get(v)) edgesInComp.add(v < o ? `${v}~${o}` : `${o}~${v}`);
  // bbox
  let w = Infinity, s = Infinity, e = -Infinity, n2 = -Infinity;
  for (const v of vs) { const [x, y] = v.split(",").map((t) => Number(t) / SCALE); w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n2 = Math.max(n2, y); }
  const owner = prov.features[edgeOwner.get(tk).fi].properties.name;
  console.log(`\n=== ${owner} comp: verts=${vs.length} edges=${edgesInComp.size} degDist=${JSON.stringify(degDist)} bbox=[${w.toFixed(2)},${s.toFixed(2)},${e.toFixed(2)},${n2.toFixed(2)}]`);
  // gap edges in this component
  const gapEdgesInComp = [];
  for (const ek of edgesInComp) {
    const [a, b] = ek.split("~");
    if ((vertFeats.get(a)?.size ?? 0) >= 2 && (vertFeats.get(b)?.size ?? 0) >= 2) gapEdgesInComp.push(ek);
  }
  console.log(`   gap-rule edges in component: ${gapEdgesInComp.length}`);
  // hydro features with vertices in bbox
  let hydroInBbox = 0, hydroInRing = 0;
  const samples = [];
  function walk(c, cb) { if (!Array.isArray(c)) return; if (typeof c[0] === "number") { cb(c); return; } for (const x of c) walk(x, cb); }
  const ringSet = vs; // ring polygon = the component cycle; for degree-2 comps, walk it
  // walk the cycle (all degree 2?)
  const allDeg2 = degs.every((d) => d === 2);
  let ring = null;
  if (allDeg2) {
    const start = vs[0];
    const ringPts = [start];
    let cur = start, prev = null;
    while (true) {
      let next = null;
      for (const o of sAdj.get(cur)) if (o !== prev) { next = o; break; }
      if (next === null || next === start) break;
      ringPts.push(next); prev = cur; cur = next;
    }
    ring = ringPts.map((k) => k.split(",").map((t) => Number(t) / SCALE));
    ring.push(ring[0]);
    console.log(`   cycle walk: ${ringPts.length} vertices, closed=${ringPts[ringPts.length - 1] === start || sAdj.get(cur).includes(start)}`);
  } else {
    console.log("   NOT all degree 2 — figure-eight present");
  }
  for (const hf of hydro.features) {
    if (!hf.geometry) continue;
    let inBbox = false;
    walk(hf.geometry.coordinates, (pt) => { if (pt[0] >= w && pt[0] <= e && pt[1] >= s && pt[1] <= n2) inBbox = true; });
    if (!inBbox) continue;
    hydroInBbox++;
    if (ring) {
      let inside = false;
      walk(hf.geometry.coordinates, (pt) => { if (!inside && pt[0] >= w && pt[0] <= e && pt[1] >= s && pt[1] <= n2 && pipRing(pt, ring)) inside = true; });
      if (inside) { hydroInRing++; if (samples.length < 5) samples.push(`${hf.properties.srcId}/${hf.properties.class}`); }
    }
  }
  console.log(`   hydro features bbox=${hydroInBbox} insideRing=${hydroInRing} ${JSON.stringify(samples)}`);
}
