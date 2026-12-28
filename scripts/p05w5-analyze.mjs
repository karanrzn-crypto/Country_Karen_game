#!/usr/bin/env node
/**
 * p05w5-analyze.mjs — ground-truth analysis for WBS-008027 (borders + claims).
 * Read-only: loads the committed provinces dataset + raw admin-1 and reports:
 *   1. distinct admin (country) values + counts
 *   2. edge classification (interior same-country / border different-country / single-use)
 *   3. gap edges (single-use, junction endpoints): components, closed cycles?, adjacent admins
 *   4. antimeridian / lon extremes per feature
 *   5. ring winding (signed-area sign distribution)
 *   6. raw admin-1 property fields + disputed/claim markers (iso '~', featurecla, admin set)
 */
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { join } from "node:path";

const V2 = "/home/z/my-project/game-v2";
const prov = JSON.parse(
  brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"),
);
const raw = JSON.parse(readFileSync(join(V2, "data/geo/raw/ne_10m_admin_1_states_provinces.geojson"), "utf8"));

const feats = prov.features;
console.log("committed provinces:", feats.length);

// ---- 1. admins ----
const adminCount = new Map();
const adminFirstNe = new Map();
for (const f of feats) {
  const a = f.properties.admin;
  adminCount.set(a, (adminCount.get(a) ?? 0) + 1);
  if (!adminFirstNe.has(a)) adminFirstNe.set(a, f.properties.neId);
}
const admins = [...adminCount.keys()].sort();
console.log("distinct admins:", admins.length);
console.log("first 12:", JSON.stringify(admins.slice(0, 12)));
console.log("last 12:", JSON.stringify(admins.slice(-12)));

// ---- geometry helpers ----
function partsOf(g) { return g.type === "Polygon" ? [g.coordinates] : g.coordinates; }
const TOL = 1e-9, SCALE = 1 / TOL;
const snap = (v) => Math.round(v * SCALE);
const key = (p) => `${snap(p[0])},${snap(p[1])}`;

// ---- 2/3. edge uses ----
const edgeUses = new Map(); // ekey -> {sides, features:[], admins:Set-as-array, ringDir:[]}
const vertexFeat = new Map(); // vkey -> Set of feature idx (as sorted array later)
let ringCount = 0;
let openRings = 0;
let cwOuter = 0, ccwOuter = 0;
let lonMin = Infinity, lonMax = -Infinity, latMin = Infinity, latMax = -Infinity;
const antimeridianFeatures = [];

function signedArea(ring) {
  let a = 0;
  const n = ring.length - 1;
  for (let i = 0; i < n; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return a / 2;
}

for (let fi = 0; fi < feats.length; fi++) {
  const f = feats[fi];
  if (!f.geometry) continue;
  const parts = partsOf(f.geometry);
  let fLonMin = Infinity, fLonMax = -Infinity;
  for (const part of parts) for (const ring of part) for (const p of ring) {
    if (p[0] < lonMin) lonMin = p[0];
    if (p[0] > lonMax) lonMax = p[0];
    if (p[1] < latMin) latMin = p[1];
    if (p[1] > latMax) latMax = p[1];
    if (p[0] < fLonMin) fLonMin = p[0];
    if (p[0] > fLonMax) fLonMax = p[0];
  }
  if (fLonMin < -179.9 && fLonMax > 179.9) antimeridianFeatures.push(f.properties.name);
  for (let pi = 0; pi < parts.length; pi++) {
    const part = parts[pi];
    for (let ri = 0; ri < part.length; ri++) {
      const ring = part[ri];
      ringCount++;
      const n = ring.length;
      if (ring[0][0] !== ring[n - 1][0] || ring[0][1] !== ring[n - 1][1]) { openRings++; continue; }
      if (ri === 0) { if (signedArea(ring) > 0) ccwOuter++; else cwOuter++; }
      const m = n - 1;
      for (let i = 0; i < m; i++) {
        const p = ring[i], q = ring[(i + 1) % m];
        const ka = key(p), kb = key(q);
        for (const k of [ka, kb]) {
          let s = vertexFeat.get(k);
          if (!s) { s = new Set(); vertexFeat.set(k, s); }
          s.add(fi);
        }
        if (ka === kb) continue;
        const ek = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
        let u = edgeUses.get(ek);
        if (!u) { u = { sides: 0, feats: [], admins: [], dirs: [], mid: [(p[0]+q[0])/2, (p[1]+q[1])/2], len: Math.hypot(q[0]-p[0], q[1]-p[1]) }; edgeUses.set(ek, u); }
        u.sides++;
        if (!u.feats.includes(fi)) u.feats.push(fi);
        const a = f.properties.admin;
        if (!u.admins.includes(a)) u.admins.push(a);
        u.dirs.push({ fi, from: ka, to: kb });
      }
    }
  }
}
console.log("rings:", ringCount, "open:", openRings, "| outer winding cw/cww:", cwOuter, "/", ccwOuter);
console.log("lon range:", lonMin.toFixed(4), lonMax.toFixed(4), "lat:", latMin.toFixed(4), latMax.toFixed(4));
console.log("features spanning antimeridian (lon<-179.9 && >179.9):", antimeridianFeatures.length, JSON.stringify(antimeridianFeatures.slice(0, 8)));

let interior = 0, border = 0, single = 0, multi = 0, selfTwice = 0;
const gapEdges = [];
for (const [ek, u] of edgeUses) {
  if (u.sides === 1) {
    single++;
    const [va, vb] = ek.split("~");
    const ja = vertexFeat.get(va).size, jb = vertexFeat.get(vb).size;
    if (ja >= 2 && jb >= 2) gapEdges.push({ ek, u, ja, jb });
  } else if (u.sides === 2) {
    if (u.feats.length === 1) selfTwice++;
    else if (u.admins.length === 1) interior++;
    else border++;
  } else multi++;
}
console.log("edges total:", edgeUses.size, "| interior(same-country):", interior, "| border(diff-country):", border, "| single-use:", single, "| multi:", multi, "| self-twice:", selfTwice);
console.log("gap edges (single-use, both endpoints junction):", gapEdges.length);

// ---- gap components ----
const gapAdj = new Map(); // vkey -> [{ek, other}]
for (const g of gapEdges) {
  const [va, vb] = g.ek.split("~");
  if (!gapAdj.has(va)) gapAdj.set(va, []);
  if (!gapAdj.has(vb)) gapAdj.set(vb, []);
  gapAdj.get(va).push({ ek: g.ek, other: vb });
  gapAdj.get(vb).push({ ek: g.ek, other: va });
}
const visitedV = new Set();
const components = [];
for (const v of [...gapAdj.keys()].sort()) {
  if (visitedV.has(v)) continue;
  const stack = [v], comp = { verts: [], edges: [] };
  visitedV.add(v);
  while (stack.length) {
    const x = stack.pop();
    comp.verts.push(x);
    for (const { ek, other } of gapAdj.get(x)) {
      if (!comp.edges.includes(ek)) comp.edges.push(ek);
      if (!visitedV.has(other)) { visitedV.add(other); stack.push(other); }
    }
  }
  comp.verts.sort(); comp.edges.sort();
  components.push(comp);
}
console.log("gap components:", components.length);
for (const c of components.slice(0, 40)) {
  const degs = c.verts.map((v) => gapAdj.get(v).length);
  const allDeg2 = degs.every((d) => d === 2);
  const adminsInvolved = [...new Set(c.edges.flatMap((ek) => gapEdges.find((g) => g.ek === ek).u.admins))].sort();
  const featsInvolved = [...new Set(c.edges.flatMap((ek) => gapEdges.find((g) => g.ek === ek).u.feats))].sort();
  const totalLen = c.edges.reduce((s, ek) => s + gapEdges.find((g) => g.ek === ek).u.len, 0);
  console.log(`  comp verts=${c.verts.length} edges=${c.edges.length} allDeg2=${allDeg2} len=${totalLen.toFixed(6)}deg admins=${JSON.stringify(adminsInvolved)} feats=${featsInvolved.length}`);
}

// ---- 6. raw admin-1 fields + claim markers ----
const propKeys = Object.keys(raw.features[0].properties);
console.log("\nraw admin-1 property keys:", propKeys.length);
console.log(JSON.stringify(propKeys));
// disputed markers
const tilde = raw.features.filter((f) => String(f.properties.iso_3166_2 ?? "").includes("~"));
console.log("features with '~' iso:", tilde.length);
const byAdmin = new Map();
for (const f of raw.features) {
  const a = f.properties.admin;
  if (!byAdmin.has(a)) byAdmin.set(a, []);
  byAdmin.get(a).push(f.properties);
}
const rawAdmins = [...byAdmin.keys()].sort();
console.log("raw distinct admins:", rawAdmins.length);
// admins in raw but with all features excluded from committed set
const committedAdmins = new Set(feats.map((f) => f.properties.admin));
const onlyRaw = rawAdmins.filter((a) => !committedAdmins.has(a));
console.log("raw admins absent from committed (all features excluded):", JSON.stringify(onlyRaw));
// featurecla / type distribution
const typeDist = new Map();
for (const f of raw.features) {
  const t = `${f.properties.featurecla ?? ""}|${f.properties.type ?? ""}`;
  typeDist.set(t, (typeDist.get(t) ?? 0) + 1);
}
console.log("featurecla|type distribution:", JSON.stringify([...typeDist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)));
// sample of tilde features
for (const f of tilde.slice(0, 10)) {
  const p = f.properties;
  console.log(`  ~ ${p.ne_id} admin=${p.admin} name=${p.name} iso=${p.iso_3166_2} type=${p.type} fcla=${p.featurecla}`);
}
