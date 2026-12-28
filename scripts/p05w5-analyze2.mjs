#!/usr/bin/env node
/**
 * p05w5-analyze2.mjs — round 2 for WBS-008027.
 * 1. classify the 71 gap edges: enclosed sliver (empty side closes among
 *    single-use edges without reaching the outer ocean) vs opens-to-water.
 *    Method: full half-edge face trace over ALL edges (province rings) with
 *    angular order at vertices; the face on the empty side of each gap edge
 *    is identified; sliver faces = faces containing no province interior
 *    point (they are holes/uncovered), ocean faces are the ones touching the
 *    world bbox boundary. Simpler robust proxy: walk the empty side from the
 *    gap edge following single-use edges only (angularly tightest turn);
 *    if the walk returns to start without ever needing a 2-use edge, it is an
 *    enclosed sliver cycle; if it hits a vertex where the empty side
 *    continues on a 2-use edge (crossing a shared border is impossible) or
 *    the chain ends at a non-junction boundary (degree-1 in single-use graph,
 *    i.e. coast) it opens to water. In practice: follow connected component
 *    of single-use edges around the empty side; if the component containing
 *    the gap edge touches the "outer boundary" of the single-use graph
 *    (vertices of degree 1 in single-use subgraph => coastline tips), it
 *    opens to water. (A closed cycle component = enclosed sliver.)
 * 2. Antarctica + full admin list + counts.
 * 3. tilde iso features by admin; note values; FCLASS_* non-null counts.
 * 4. antimeridian 3 features geometry type.
 * 5. hole rings (enclaves).
 */
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { join } from "node:path";

const V2 = "/home/z/my-project/game-v2";
const prov = JSON.parse(brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"));
const raw = JSON.parse(readFileSync(join(V2, "data/geo/raw/ne_10m_admin_1_states_provinces.geojson"), "utf8"));
const feats = prov.features;

function partsOf(g) { return g.type === "Polygon" ? [g.coordinates] : g.coordinates; }
const TOL = 1e-9, SCALE = 1 / TOL;
const snap = (v) => Math.round(v * SCALE);
const vkey = (p) => `${snap(p[0])},${snap(p[1])}`;

// ---- single-use edge graph ----
const edgeUse = new Map(); // ek -> sides
const vertFeatCount = new Map();
for (let fi = 0; fi < feats.length; fi++) {
  const f = feats[fi];
  if (!f.geometry) continue;
  for (const part of partsOf(f.geometry)) for (const ring of part) {
    const n = ring.length;
    if (n < 4) continue;
    if (ring[0][0] !== ring[n - 1][0] || ring[0][1] !== ring[n - 1][1]) continue;
    const m = n - 1;
    for (let i = 0; i < m; i++) {
      const p = ring[i], q = ring[(i + 1) % m];
      const ka = vkey(p), kb = vkey(q);
      for (const k of [ka, kb]) vertFeatCount.set(k, (vertFeatCount.get(k) ?? 0) + 1); // count touches (approx; distinct feats slightly less)
      if (ka === kb) continue;
      const ek = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
      edgeUse.set(ek, (edgeUse.get(ek) ?? 0) + 1);
    }
  }
}
// distinct features per vertex (proper junction test)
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

const singleEdges = [];
const gapInfo = [];
for (const [ek, sides] of edgeUse) {
  if (sides !== 1) continue;
  singleEdges.push(ek);
  const [va, vb] = ek.split("~");
  const ja = vertFeats.get(va)?.size ?? 0, jb = vertFeats.get(vb)?.size ?? 0;
  if (ja >= 2 && jb >= 2) gapInfo.push({ ek, va, vb, ja, jb });
}
console.log("single-use edges:", singleEdges.length, "| gap edges:", gapInfo.length);

// single-use graph components; a component is CLOSED iff every vertex has even degree(>=2)
const sAdj = new Map();
for (const ek of singleEdges) {
  const [va, vb] = ek.split("~");
  if (!sAdj.has(va)) sAdj.set(va, []);
  if (!sAdj.has(vb)) sAdj.set(vb, []);
  sAdj.get(va).push(vb); sAdj.get(vb).push(va);
}
const seenV = new Set();
const comps = [];
for (const v of [...sAdj.keys()].sort()) {
  if (seenV.has(v)) continue;
  const stack = [v]; seenV.add(v);
  const vs = [];
  while (stack.length) {
    const x = stack.pop(); vs.push(x);
    for (const o of sAdj.get(x)) if (!seenV.has(o)) { seenV.add(o); stack.push(o); }
  }
  vs.sort();
  const degs = vs.map((x) => sAdj.get(x).length);
  const closed = degs.every((d) => d >= 2 && d % 2 === 0);
  comps.push({ vs, closed, size: vs.length, deg1: degs.filter((d) => d === 1).length });
}
const closedComps = comps.filter((c) => c.closed);
console.log("single-use components:", comps.length, "| closed-cycle components:", closedComps.length);
// which components contain gap edges?
const gapByComp = new Map();
for (const c of comps) for (const v of c.vs) gapByComp.set(v, c);
let gapInClosed = 0, gapInOpen = 0;
for (const g of gapInfo) {
  const c = gapByComp.get(g.va);
  if (c?.closed) gapInClosed++; else gapInOpen++;
}
console.log("gap edges in closed components:", gapInClosed, "| in open (sea-reaching) components:", gapInOpen);
for (const c of closedComps) console.log("  closed comp size:", c.size, JSON.stringify(c.vs.slice(0, 6)));

// ---- admins ----
const adminCount = new Map();
for (const f of feats) adminCount.set(f.properties.admin, (adminCount.get(f.properties.admin) ?? 0) + 1);
const admins = [...adminCount.entries()].sort((a, b) => a[0].localeCompare(b[0]));
console.log("\nadmins (" + admins.length + "):");
console.log(admins.map(([a, c]) => `${a}(${c})`).join(", "));
const ant = feats.filter((f) => f.properties.admin === "Antarctica");
console.log("\nAntarctica provinces:", ant.length, JSON.stringify(ant.map((f) => f.properties.name)));

// ---- tilde / notes / FCLASS ----
const tildeByAdmin = new Map();
for (const f of raw.features) {
  const iso = String(f.properties.iso_3166_2 ?? "");
  if (iso.includes("~")) tildeByAdmin.set(f.properties.admin, (tildeByAdmin.get(f.properties.admin) ?? 0) + 1);
}
console.log("\ntilde features by admin:", JSON.stringify([...tildeByAdmin.entries()].sort((a, b) => b[1] - a[1])));
const notes = new Map();
for (const f of raw.features) {
  const n = String(f.properties.note ?? "").trim();
  if (n) notes.set(n, (notes.get(n) ?? 0) + 1);
}
console.log("note values:", JSON.stringify([...notes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)));
let fclassNonNull = 0; const fclassCols = {};
for (const f of raw.features) for (const [k, v] of Object.entries(f.properties)) {
  if (k.startsWith("FCLASS_") && v != null && v !== "") { fclassNonNull++; fclassCols[k] = (fclassCols[k] ?? 0) + 1; }
}
console.log("FCLASS non-null total:", fclassNonNull, "by col:", JSON.stringify(Object.entries(fclassCols).sort((a, b) => b[1] - a[1]).slice(0, 8)));

// ---- antimeridian features ----
for (const f of feats) {
  if (["Antarctica", "Chukchi Autonomous Okrug", "Northern"].includes(f.properties.name)) {
    let mn = Infinity, mx = -Infinity;
    for (const part of partsOf(f.geometry)) for (const ring of part) for (const p of ring) { mn = Math.min(mn, p[0]); mx = Math.max(mx, p[0]); }
    console.log(`antimeridian? ${f.properties.name} (${f.properties.admin}) type=${f.geometry.type} lon ${mn.toFixed(3)}..${mx.toFixed(3)}`);
  }
}

// ---- holes ----
let holes = 0;
const holeSamples = [];
for (const f of feats) {
  for (const part of partsOf(f.geometry)) for (let ri = 1; ri < part.length; ri++) {
    holes++;
    if (holeSamples.length < 8) holeSamples.push(f.properties.name + "/" + f.properties.admin);
  }
}
console.log("\nhole rings:", holes, JSON.stringify(holeSamples));
