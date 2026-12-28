#!/usr/bin/env node
/**
 * p05w5-analyze3.mjs — round 3: classify each of the 71 gap edges.
 * Method (per gap edge):
 *   owner province P (the single ring-side user), admin A.
 *   empty-side offset point E = midpoint +/- tiny perpendicular offset;
 *   the side NOT inside P is the empty side (assert: inside no province).
 *   The single-use component cycle C containing the edge is the boundary of
 *   the empty face. If E is inside polygon(C) the empty face is a bounded
 *   POCKET (interior of C); else it is the OCEAN side (exterior).
 *   Pocket subclass: E (and more samples) inside a committed lake polygon ->
 *   "water-pocket/lake"; else pocket area: tiny -> "sliver (repair
 *   candidate)"; large -> "exception".
 *   Ocean side -> "coastal notch (ocean)".
 * Also: big-water coverage probes (Caspian, Great Lakes, Dead Sea) and all
 * 53 gap components with locations.
 */
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { join } from "node:path";

const V2 = "/home/z/my-project/game-v2";
const prov = JSON.parse(brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"));
const hydro = JSON.parse(brotliDecompressSync(readFileSync(join(V2, "data/geo/hydrography.geojson.br"))).toString("utf8"));
const feats = prov.features;
const lakes = hydro.features.filter((f) => f.properties.class === "lake");

function partsOf(g) { return g.type === "Polygon" ? [g.coordinates] : g.coordinates; }
const TOL = 1e-9, SCALE = 1 / TOL;
const snap = (v) => Math.round(v * SCALE);
const vkey = (p) => `${snap(p[0])},${snap(p[1])}`;

function pipRing(pt, ring) {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function pipFeature(pt, geometry) {
  for (const part of partsOf(geometry)) {
    if (!part.length || !pipRing(pt, part[0])) continue;
    let inHole = false;
    for (let h = 1; h < part.length; h++) if (pipRing(pt, part[h])) { inHole = true; break; }
    if (!inHole) return true;
  }
  return false;
}
// province bbox index for fast point-in-any-province
const boxes = feats.map((f) => {
  let w = Infinity, s = Infinity, e = -Infinity, n2 = -Infinity;
  if (f.geometry) for (const part of partsOf(f.geometry)) for (const ring of part) for (const p of ring) {
    if (p[0] < w) w = p[0]; if (p[0] > e) e = p[0];
    if (p[1] < s) s = p[1]; if (p[1] > n2) n2 = p[1];
  }
  return [w, s, e, n2];
});
function anyProvinceContains(pt) {
  for (let i = 0; i < feats.length; i++) {
    const b = boxes[i];
    if (pt[0] < b[0] || pt[0] > b[2] || pt[1] < b[1] || pt[1] > b[3]) continue;
    if (pipFeature(pt, feats[i].geometry)) return i;
  }
  return -1;
}
function anyLakeContains(pt) {
  for (const f of lakes) {
    if (!f.geometry) continue;
    if (pipFeature(pt, f.geometry)) return f.properties.srcId;
  }
  return null;
}

// ---- big water probes ----
const probes = [
  ["Caspian mid", [51.0, 42.0]], ["Lake Huron", [-82.4, 44.8]], ["Dead Sea", [35.5, 31.5]],
  ["Lake Victoria", [33.0, -1.0]], ["Laguna Merin", [-53.5, -32.7]], ["Siachen area", [77.0, 35.4]],
];
console.log("== big-water probes: inside any committed province? any lake? ==");
for (const [label, pt] of probes) {
  const pi = anyProvinceContains(pt);
  const li = anyLakeContains(pt);
  console.log(`  ${label}: province=${pi >= 0 ? feats[pi].properties.name + "/" + feats[pi].properties.admin : "none"} lake=${li ?? "none"}`);
}

// ---- edges ----
const edgeOwner = new Map(); // ek -> {fi, p, q}
const edgeSeen = new Map(); // ek -> sides
for (let fi = 0; fi < feats.length; fi++) {
  const f = feats[fi];
  if (!f.geometry) continue;
  for (const part of partsOf(f.geometry)) for (const ring of part) {
    const n = ring.length;
    if (n < 4) continue;
    const m = n - 1;
    for (let i = 0; i < m; i++) {
      const p = ring[i], q = ring[(i + 1) % m];
      const ka = vkey(p), kb = vkey(q);
      if (ka === kb) continue;
      const ek = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
      const sides = (edgeSeen.get(ek) ?? 0) + 1;
      edgeSeen.set(ek, sides);
      if (sides === 1) edgeOwner.set(ek, { fi, p, q });
    }
  }
}
// distinct features per vertex
const vertFeats = new Map();
for (let fi = 0; fi < feats.length; fi++) {
  const f = feats[fi];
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
const gapEdges = [];
for (const [ek, sides] of edgeSeen) {
  if (sides !== 1) continue;
  const [va, vb] = ek.split("~");
  if ((vertFeats.get(va)?.size ?? 0) >= 2 && (vertFeats.get(vb)?.size ?? 0) >= 2) {
    gapEdges.push({ ek, ...edgeOwner.get(ek) });
  }
}
console.log("\ngap edges:", gapEdges.length);

// single-use components
const sAdj = new Map();
for (const [ek] of edgeSeen) if (edgeSeen.get(ek) === 1) {
  const [va, vb] = ek.split("~");
  if (!sAdj.has(va)) sAdj.set(va, []);
  if (!sAdj.has(vb)) sAdj.set(vb, []);
  sAdj.get(va).push(vb); sAdj.get(vb).push(va);
}
const compOf = new Map(); // vkey -> comp id
const compEdges = [];
let compId = 0;
for (const v of [...sAdj.keys()].sort()) {
  if (compOf.has(v)) continue;
  const stack = [v], vs = [];
  compOf.set(v, compId);
  while (stack.length) {
    const x = stack.pop(); vs.push(x);
    for (const o of sAdj.get(x)) if (!compOf.has(o)) { compOf.set(o, compId); stack.push(o); }
  }
  compEdges.push({ id: compId, verts: vs.sort() });
  compId++;
}
// build cycle polygon per component: order verts into a ring via adjacency walk
function cycleRing(comp) {
  // walk: start at smallest vertex, take smallest unused neighbor, continue
  const adj = new Map();
  for (const v of comp.verts) adj.set(v, [...sAdj.get(v)].sort());
  const start = comp.verts[0];
  const ring = [start];
  const used = new Set();
  let prev = null, cur = start;
  while (true) {
    const nbrs = adj.get(cur).filter((x) => !(prev !== null && x === prev && false) && !used.has(`${cur}>${x}`) && !used.has(`${x}>${cur}`));
    let next = null;
    for (const x of adj.get(cur)) {
      const k1 = `${cur}>${x}`, k2 = `${x}>${cur}`;
      if (used.has(k1) || used.has(k2)) continue;
      if (x === prev && adj.get(cur).length > 1) {
        // avoid immediate backtrack when other options exist
        const others = adj.get(cur).filter((y) => { const a1 = `${cur}>${y}`, a2 = `${y}>${cur}`; return !used.has(a1) && !used.has(a2) && y !== prev; });
        if (others.length) continue;
      }
      next = x; break;
    }
    if (next == null) break;
    used.add(`${cur}>${next}`);
    ring.push(next);
    prev = cur; cur = next;
    if (cur === start) break;
  }
  return ring;
}
function unkey(k) { return k.split(",").map(Number); }
function ringArea(ringPts) {
  let a = 0;
  for (let i = 0; i < ringPts.length - 1; i++) a += ringPts[i][0] * ringPts[i + 1][1] - ringPts[i + 1][0] * ringPts[i][1];
  return a / 2;
}

// classify each gap edge
const rows = [];
for (const g of gapEdges) {
  const P = feats[g.fi];
  const mx = (g.p[0] + g.q[0]) / 2, my = (g.p[1] + g.q[1]) / 2;
  const dx = g.q[0] - g.p[0], dy = g.q[1] - g.p[1];
  const len = Math.hypot(dx, dy);
  const eps = Math.min(len / 100, 1e-6);
  const perp1 = [mx - (dy / len) * eps, my + (dx / len) * eps];
  const perp2 = [mx + (dy / len) * eps, my - (dx / len) * eps];
  let E = null, S = null;
  for (const [a, b] of [[perp1, perp2], [perp2, perp1]]) {
    if (pipFeature(a, P.geometry)) { S = a; E = b; break; }
  }
  if (!E) { rows.push({ mid: [mx, my], owner: P.properties.name, admin: P.properties.admin, len, class: "NO-EMPTY-SIDE??", comp: compOf.get(g.ek.split("~")[0]) }); continue; }
  const inAny = anyProvinceContains(E);
  const comp = compOf.get(g.ek.split("~")[0]);
  const compV = compEdges[comp];
  // pocket test: E inside the component cycle polygon?
  const ring = cycleRing(compV).map(unkey);
  ring.push(ring[0]);
  const insideCycle = pipRing(E, ring);
  let cls;
  if (!insideCycle) cls = "ocean-side";
  else {
    const lake = anyLakeContains(E);
    if (lake) cls = `pocket/lake(${lake})`;
    else {
      const areaDeg = Math.abs(ringArea(ring));
      const km2 = areaDeg * 111.32 * 111.32 * Math.cos((my * Math.PI) / 180);
      cls = km2 < 10 ? `pocket/sliver(~${km2.toFixed(2)}km2)` : `pocket/LARGE(~${km2.toFixed(0)}km2)`;
    }
  }
  rows.push({ mid: [mx, my], owner: P.properties.name, admin: P.properties.admin, len, class: cls, comp, inAny, E });
}
// aggregate
const byClass = new Map();
for (const r of rows) byClass.set(r.class.replace(/\(.*\)/, ""), (byClass.get(r.class.replace(/\(.*\)/, "")) ?? 0) + 1);
console.log("classification histogram:", JSON.stringify([...byClass.entries()]));
console.log("\nall gap edges:");
for (const r of rows.sort((a, b) => a.class.localeCompare(b.class) || b.len - a.len)) {
  console.log(`  ${r.class.padEnd(28)} len=${r.len.toFixed(4)}deg ${r.admin}/${r.owner} @ [${r.mid[0].toFixed(3)}, ${r.mid[1].toFixed(3)}]${r.inAny >= 0 ? " !!!E-in-province " + r.inAny : ""}`);
}
