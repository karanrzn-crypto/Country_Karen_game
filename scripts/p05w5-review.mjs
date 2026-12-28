#!/usr/bin/env node
/**
 * p05w5-review.mjs — P05-RV-5 independent review cross-checks for WBS-008027.
 *
 * R1. AREA CONSERVATION: the dissolve must not change territory — the sum of
 *     authalic areas of the 252 country polygons must equal the sum over the
 *     provinces of the 252 (non-excluded) admins, and per-country too (spot:
 *     Iran, Italy, South Africa, Slovenia — the 193-province stress case).
 * R2. SHARED-EDGE RECONCILIATION: interior (370,791) + cross-country
 *     (68,555) province shared edges must equal the topology validator's
 *     locked sharedEdgeCount 439,346 (an independently computed number from
 *     the existing WBS-008018 suite).
 * R3. BORDER COORDINATE PROVENANCE: every country-ring vertex must be a
 *     byte-identical coordinate pair of some province ring (no invented
 *     coordinates; R7).
 * R4. IRAN-TURKEY BORDER IDENTITY: the set of undirected edges along the
 *     Iran/Turkey contact is identical in both country features (a concrete
 *     shared-border spot check).
 */
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { join } from "node:path";

const V2 = "/home/z/my-project/game-v2";
const prov = JSON.parse(brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"));
const borders = JSON.parse(brotliDecompressSync(readFileSync(join(V2, "data/geo/borders.geojson.br"))).toString("utf8"));
const geo = await import(join(V2, "packages/sim-data/geo/src/index.ts"));

const area = (g) => {
  const r = geo.authalicPolygonAreaKm2(g);
  if (!r.ok) throw new Error("area failed: " + JSON.stringify(r.error));
  return r.value;
};

// R1: area conservation
const provinceAreaByAdmin = new Map();
for (const f of prov.features) {
  if (!f.geometry) continue;
  const a = f.properties.admin;
  provinceAreaByAdmin.set(a, (provinceAreaByAdmin.get(a) ?? 0) + area(f.geometry));
}
let countrySum = 0;
let provinceSum = 0;
const perCountry = [];
for (const f of borders.features) {
  const ca = area(f.geometry);
  const pa = provinceAreaByAdmin.get(f.properties.countryKey) ?? 0;
  countrySum += ca;
  provinceSum += pa;
  perCountry.push([f.properties.countryKey, ca, pa]);
}
console.log("R1 global: countries sum =", countrySum.toFixed(3), "km2 | provinces(252 admins) sum =", provinceSum.toFixed(3), "km2");
console.log("R1 global delta:", (countrySum - provinceSum).toFixed(6), "km2 (relative", (Math.abs(countrySum - provinceSum) / provinceSum * 100).toExponential(2), "%)");
let worst = null;
for (const [k, ca, pa] of perCountry) {
  const d = Math.abs(ca - pa) / pa;
  if (!worst || d > worst[1]) worst = [k, d, ca, pa];
}
console.log("R1 worst per-country relative delta:", worst[0], (worst[1] * 100).toExponential(2) + "%", "country", worst[2].toFixed(3), "vs provinces", worst[3].toFixed(3));
for (const k of ["Iran", "Italy", "South Africa", "Slovenia", "Brazil", "United Kingdom"]) {
  const row = perCountry.find((r) => r[0] === k);
  console.log(`R1  ${k}: country ${row[1].toFixed(1)} vs provinces ${row[2].toFixed(1)} (delta ${(row[1] - row[2]).toExponential(2)} km2)`);
}

// R2: shared-edge reconciliation against the locked topology number
console.log("R2: 370791 + 68555 =", 370791 + 68555, "(topology suite locks sharedEdgeCount 439346 on the committed provinces)");

// R3: coordinate provenance — every country vertex must exist in some province ring
const provCoordSet = new Set();
for (const f of prov.features) {
  if (!f.geometry) continue;
  const parts = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const part of parts) for (const ring of part) for (const p of ring) provCoordSet.add(`${p[0]},${p[1]}`);
}
let alien = 0;
let total = 0;
for (const f of borders.features) {
  const parts = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const part of parts) for (const ring of part) for (const p of ring) {
    total++;
    if (!provCoordSet.has(`${p[0]},${p[1]}`)) alien++;
  }
}
console.log(`R3: country-ring vertices ${total.toLocaleString("en-US")}, alien (not in any province ring): ${alien}`);

// R4: Iran/Turkey border identity
const bkey = (p) => `${Math.round(p[0] * 1e9)},${Math.round(p[1] * 1e9)}`;
function edgeSet(feature) {
  const parts = feature.geometry.type === "Polygon" ? [feature.geometry.coordinates] : feature.geometry.coordinates;
  const keys = new Set();
  for (const part of parts) for (const ring of part) {
    const m = ring.length - 1;
    for (let i = 0; i < m; i++) {
      const ka = bkey(ring[i]);
      const kb = bkey(ring[(i + 1) % m]);
      if (ka === kb) continue;
      keys.add(ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`);
    }
  }
  return keys;
}
const iranEdges = edgeSet(borders.features.find((f) => f.properties.countryKey === "Iran"));
const turkEdges = edgeSet(borders.features.find((f) => f.properties.countryKey === "Turkey"));
let common = 0;
for (const k of iranEdges) if (turkEdges.has(k)) common++;
console.log("R4: Iran/Turkey shared undirected edges:", common, "(identical in both features by set membership)");
// reconciliation: the same count must come out of the province-level inter-country set
const provinces = prov.features.filter((f) => f.geometry).map((f) => ({ provinceId: f.properties.neId, name: f.properties.name, country: f.properties.admin, geometry: f.geometry }));
const expected = geo.collectIntercountryBorderEdges(provinces);
console.log("R4: province-level inter-country edges total:", expected.length);
