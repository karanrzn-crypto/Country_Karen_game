#!/usr/bin/env node
/**
 * p06w6-review.mjs — P05-RV-6 independent review cross-checks for wave 6
 * (WBS-008052 / WBS-008056 / WBS-008040 / WBS-008026 / WBS-008037).
 *
 * Every check recomputes a wave-6 acceptance number with an INDEPENDENT
 * implementation and compares:
 *
 * R1. HOP DISTANCE (WBS-008052): a bidirectional BFS (different algorithm
 *     from the unidirectional BFS of the query index) over the committed
 *     adjacency graph — 100 seeded pairs + the 7 real-world spot locks
 *     (Tehran->Alborz 1, ->Gilan 2, ->Mazandaran 1, Berlin->Brandenburg 1,
 *     Tehran->Roma 30, ->Beijing 12, ->Ankara 11).
 * R2. HYDRO (WBS-008056): an independent even-odd brute-force scan (not
 *     the spatial index) decides on-water for the 14 committed
 *     chokepoints -> 12 water + 2 canals exempt; the coastline closure
 *     census recomputed in the review (1,428 features / 1,404 closed
 *     marks / 24 open marks / 0 lying marks in BOTH directions).
 * R3. LOADERS (WBS-008040): a python-free independent re-census of the
 *     committed datasets against the loader rules — unique neIds,
 *     non-empty names, closed rings, complete border sources, claims
 *     markers/confidence — 0 violations expected on all 4,589 + 252 + 196
 *     records.
 * R4. TERRITORY ROUND-TRIP (WBS-008026): a 1,000-record seeded batch
 *     (5x the suite's 200) validates, serialises and re-validates with
 *     byte-identical JSON in 100% of cases; plus the independence spot:
 *     legal != controller states occur (the occupation signal).
 * R5. INVARIANTS SWEEP (WBS-008037): a 1,000-case independent sweep with
 *     a DIFFERENT generator (xorshift32, not mulberry32) over Iran's
 *     provinces -> 0 invariant failures (subset of the suite's 10,000).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

const V2 = "/home/z/my-project/game-v2";
const geo = await import(join(V2, "packages/sim-data/geo/src/index.ts"));

const provDoc = JSON.parse(
  brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"),
);
const provinces = provDoc.features.filter((f) => f.geometry);
const idByName = new Map(provDoc.features.map((f) => [`${f.properties.name}|${f.properties.admin}`, f.properties.neId]));

// xorshift32 — deliberately NOT the test-utils mulberry32
function xorshift32(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
  if (!ok) failures++;
};

// ---------------------------------------------------------------- R1
console.log("== R1: hop distance (bidirectional BFS vs query index) ==");
const features = provinces.map((f) => ({ provinceId: f.properties.neId, geometry: f.geometry }));
const adj = geo.buildAdjacencyGraph(features);
if (!adj.ok) throw new Error(adj.error.detail);
const idx = geo.buildGraphQueryIndex(adj.graph);
if (!idx.ok) throw new Error(idx.error.detail);
const nbOf = new Map(adj.graph.nodes.map((n) => [n.provinceId, n.neighbours]));

function bdbfs(a, b) {
  if (a === b) return 0;
  let da = new Map([[a, 0]]);
  let db = new Map([[b, 0]]);
  let qa = [a];
  let qb = [b];
  for (let round = 0; round < 200; round++) {
    // expand the smaller frontier (bidirectional discipline)
    if (qa.length <= qb.length) {
      const next = [];
      for (const cur of qa) {
        const d = da.get(cur);
        for (const nb of nbOf.get(cur)) {
          if (da.has(nb)) continue;
          if (db.has(nb)) return d + 1 + db.get(nb);
          da.set(nb, d + 1);
          next.push(nb);
        }
      }
      if (next.length === 0) return null;
      qa = next;
    } else {
      const next = [];
      for (const cur of qb) {
        const d = db.get(cur);
        for (const nb of nbOf.get(cur)) {
          if (db.has(nb)) continue;
          if (da.has(nb)) return d + 1 + da.get(nb);
          db.set(nb, d + 1);
          next.push(nb);
        }
      }
      if (next.length === 0) return null;
      qb = next;
    }
  }
  return null;
}

let hopMatch = 0;
let hopNull = 0;
const rnd = xorshift32(0x5eed06);
const nodeIds = adj.graph.nodes.map((n) => n.provinceId);
for (let i = 0; i < 100; i++) {
  const a = nodeIds[Math.floor(rnd() * nodeIds.length)];
  const b = nodeIds[Math.floor(rnd() * nodeIds.length)];
  const expected = bdbfs(a, b);
  const q = idx.index.hopDistance(a, b);
  if (!q.ok) throw new Error(q.error.detail);
  if (q.hops === expected) hopMatch++;
  if (expected === null) hopNull++;
}
check("R1a 100 seeded pairs: query == bidirectional BFS", hopMatch === 100, `${hopMatch}/100 agree, ${hopNull} unreachable`);

const REAL = [
  ["Tehran|Iran", "Alborz|Iran", 1],
  ["Tehran|Iran", "Gilan|Iran", 2],
  ["Tehran|Iran", "Mazandaran|Iran", 1],
  ["Berlin|Germany", "Brandenburg|Germany", 1],
  ["Tehran|Iran", "Roma|Italy", 30],
  ["Tehran|Iran", "Beijing|China", 12],
  ["Tehran|Iran", "Ankara|Turkey", 11],
];
let realOk = 0;
for (const [a, b, want] of REAL) {
  const ia = idByName.get(a);
  const ib = idByName.get(b);
  const q = idx.index.hopDistance(ia, ib);
  if (q.ok && q.hops === want) realOk++;
  else console.log(`  real-world mismatch: ${a} -> ${b}: got ${q.ok ? q.hops : "?"}, want ${want}`);
}
check("R1b 7 real-world spot locks", realOk === 7, `${realOk}/7`);
check("R1c edge census: 10,769 undirected pairs, 261 islands", idx.index.report.edgeCount === 10769 && idx.index.report.islandIds.length === 261, `edges=${idx.index.report.edgeCount} islands=${idx.index.report.islandIds.length}`);

// ---------------------------------------------------------------- R2
console.log("== R2: hydro (independent even-odd + census) ==");
// independent even-odd containment (own formulation, per-part bbox prefilter)
function containsPoint(geom, lon, lat) {
  const parts = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
  let inside = false;
  for (const part of parts) {
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    for (const ring of part) for (const p of ring) {
      if (p[0] < w) w = p[0]; if (p[0] > e) e = p[0];
      if (p[1] < s) s = p[1]; if (p[1] > n) n = p[1];
    }
    if (lon < w || lon > e || lat < s || lat > n) continue;
    for (const ring of part) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const yi = ring[i][1], yj = ring[j][1];
        if ((yi > lat) !== (yj > lat)) {
          const xCross = ring[j][0] + ((lat - yj) / (yi - yj)) * (ring[i][0] - ring[j][0]);
          if (lon < xCross) inside = !inside;
        }
      }
    }
  }
  return inside;
}
const cpDoc = JSON.parse(readFileSync(join(V2, "data/geo/chokepoints.json"), "utf8"));
let straitsWater = 0, canals = 0, straitsLand = 0;
for (const cp of cpDoc.chokepoints) {
  let onLand = false;
  for (const f of provinces) {
    if (containsPoint(f.geometry, cp.lon, cp.lat)) { onLand = true; break; }
  }
  if (cp.class === "canal") { canals++; if (!onLand) console.log(`  NOTE: canal ${cp.id} measured on water`); }
  else { onLand ? straitsLand++ : straitsWater++; }
}
check("R2a committed chokepoints: 12 straits on water, 0 on land, 2 canals", straitsWater === 12 && straitsLand === 0 && canals === 2, `water=${straitsWater} land=${straitsLand} canals=${canals}`);

const hydroDoc = JSON.parse(
  brotliDecompressSync(readFileSync(join(V2, "data/geo/hydrography.geojson.br"))).toString("utf8"),
);
const coast = hydroDoc.features.filter((f) => f.properties.class === "coastline");
let closedMarks = 0, openMarks = 0, lyingClosed = 0, lyingOpen = 0;
for (const f of coast) {
  const g = f.geometry;
  const lines = g.type === "LineString" ? [g.coordinates] : g.coordinates;
  const allClosed = lines.every((ln) => ln[0][0] === ln[ln.length - 1][0] && ln[0][1] === ln[ln.length - 1][1]);
  if (f.properties.closed) { closedMarks++; if (!allClosed) lyingClosed++; }
  else { openMarks++; if (allClosed) lyingOpen++; }
}
check("R2b coastline census: 1,428 features, 1,404 closed marks, 24 open, 0 lying either way",
  coast.length === 1428 && closedMarks === 1404 && openMarks === 24 && lyingClosed === 0 && lyingOpen === 0,
  `features=${coast.length} closed=${closedMarks} open=${openMarks} lyingClosed=${lyingClosed} lyingOpen=${lyingOpen}`);

// ---------------------------------------------------------------- R3
console.log("== R3: loader rules re-census on committed data ==");
let badNeId = 0, badName = 0, badRing = 0, dupNeId = 0;
const seenNe = new Set();
for (const f of provinces) {
  if (!Number.isInteger(f.properties.neId) || f.properties.neId < 1) badNeId++;
  if (!String(f.properties.name).trim()) badName++;
  if (seenNe.has(f.properties.neId)) dupNeId++;
  seenNe.add(f.properties.neId);
  const parts = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const part of parts) for (const ring of part) {
    if (ring.length < 4 || ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) badRing++;
  }
}
check("R3a provinces: 4,589 clean (0 id/name/ring/duplicate violations)",
  provinces.length === 4589 && badNeId === 0 && badName === 0 && badRing === 0 && dupNeId === 0,
  `n=${provinces.length} badId=${badNeId} badName=${badName} badRing=${badRing} dup=${dupNeId}`);

const bordersDoc = JSON.parse(
  brotliDecompressSync(readFileSync(join(V2, "data/geo/borders.geojson.br"))).toString("utf8"),
);
let badKey = 0, badSource = 0, badBorderGeom = 0;
for (const f of bordersDoc.features) {
  const p = f.properties;
  if (!p.countryKey || !p.name || !Number.isInteger(p.provinceCount) || p.provinceCount < 1) badKey++;
  if (!p.source?.dataset || !p.source?.version || !p.source?.auditId || !p.source?.derivation || !p.confidence) badSource++;
  const g = f.geometry;
  if (!g) { badBorderGeom++; continue; }
  const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  for (const part of parts) for (const ring of part) {
    if (ring.length < 4 || ring[0][0] !== ring[ring.length - 1][0] || ring[0][1] !== ring[ring.length - 1][1]) badBorderGeom++;
  }
}
check("R3b borders: 252 clean (0 key/source/geometry violations)",
  bordersDoc.features.length === 252 && badKey === 0 && badSource === 0 && badBorderGeom === 0,
  `n=${bordersDoc.features.length} badKey=${badKey} badSource=${badSource} badGeom=${badBorderGeom}`);

const claimsDoc = JSON.parse(readFileSync(join(V2, "data/geo/claims.json"), "utf8"));
let badMarkers = 0, badConfidence = 0, badIdentity = 0;
for (const row of claimsDoc.rows) {
  if (!Array.isArray(row.markers) || row.markers.length === 0 ||
      row.markers.some((m) => m !== "iso-tilde" && m !== "dispute-note")) badMarkers++;
  if (row.confidence !== "documented") badConfidence++;
  if (row.neId == null && !row.name) badIdentity++;
}
check("R3c claims: 196 clean (0 markers/confidence/identity violations)",
  claimsDoc.rows.length === 196 && badMarkers === 0 && badConfidence === 0 && badIdentity === 0,
  `n=${claimsDoc.rows.length} badMarkers=${badMarkers} badConfidence=${badConfidence} badIdentity=${badIdentity}`);

// ---------------------------------------------------------------- R4
console.log("== R4: territory round-trip (1,000 seeded records) ==");
const KNOWN_COUNTRIES = [364, 792, 840, 1_000_003, 1_000_017];
const opts = { knownCountryIds: KNOWN_COUNTRIES };
let rtOk = 0, rtTotal = 0, legalDiffers = 0;
const rnd4 = xorshift32(0x4ea7);
for (let i = 0; i < 1000; i++) {
  const legal = KNOWN_COUNTRIES[Math.floor(rnd4() * KNOWN_COUNTRIES.length)];
  const controller = rnd4() < 0.3 ? null : KNOWN_COUNTRIES[Math.floor(rnd4() * KNOWN_COUNTRIES.length)];
  const claimants = [];
  const cn = Math.floor(rnd4() * 3);
  for (let c = 0; c < cn; c++) {
    const id = KNOWN_COUNTRIES[Math.floor(rnd4() * KNOWN_COUNTRIES.length)];
    if (!claimants.includes(id)) claimants.push(id);
  }
  const v = geo.validateTerritoryLayers(
    { provinceId: 5000 + i, legalSovereignId: legal, controllerId: controller, claimantIds: claimants },
    opts,
  );
  if (!v.ok) { console.log("  validation failed:", JSON.stringify(v.error)); continue; }
  rtTotal++;
  const rt = geo.roundTripTerritoryRecord(v.record, opts);
  if (rt.ok && JSON.stringify(geo.serializeTerritoryRecord(rt.record)) === JSON.stringify(geo.serializeTerritoryRecord(v.record))) rtOk++;
  if (v.record.legalSovereignId !== v.record.controllerId) legalDiffers++;
}
check("R4 1,000 seeded records: 100% validate + byte-identical round trip", rtOk === 1000 && rtTotal === 1000, `${rtOk}/${rtTotal} round trips identical; legal!=controller in ${legalDiffers}`);

// ---------------------------------------------------------------- R5
console.log("== R5: invariants sweep (xorshift32, 1,000 cases) ==");
const pool = provinces
  .filter((f) => f.properties.admin === "Iran")
  .map((f) => ({ provinceId: f.properties.neId, name: f.properties.name, geometry: f.geometry }));
let invFail = 0, withEdges = 0;
const rnd5 = xorshift32(0x1a5e);
for (let c = 0; c < 1000; c++) {
  const k = 2 + Math.floor(rnd5() * 5);
  const subset = [];
  const used = new Set();
  while (subset.length < k) {
    const f = pool[Math.floor(rnd5() * pool.length)];
    if (used.has(f.provinceId)) continue;
    used.add(f.provinceId);
    subset.push(f);
  }
  const simp = geo.simplifyFeatures(subset.map((f) => ({ name: f.name, geometry: f.geometry })), { toleranceKm: 10 });
  if (!simp.ok) { invFail++; continue; }
  const feats = [];
  for (let i = 0; i < simp.features.length; i++) {
    if (simp.features[i].geometry === null) { invFail++; continue; }
    feats.push({ provinceId: subset[i].provinceId, geometry: simp.features[i].geometry });
  }
  const topo = geo.validateTopology(feats.map((f, i) => ({ name: `f${i}`, geometry: f.geometry })));
  const a = geo.buildAdjacencyGraph(feats);
  const ok = topo.counts["GEO-TOPO-FEATURES-OVERLAP"] === 0 && a.ok && a.report.symmetric;
  if (!ok) invFail++;
  if (a.ok && a.report.edgeCount > 0) withEdges++;
}
check("R5 1,000 xorshift-sampled subsets: 0 invariant failures", invFail === 0, `failures=${invFail}, cases with shared borders=${withEdges}/1000`);

console.log("");
console.log(failures === 0 ? "P05-RV-6: ALL CHECKS PASS" : `P05-RV-6: ${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
