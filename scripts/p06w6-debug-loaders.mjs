/**
 * p06w6-debug-loaders.mjs — wave-6 bring-up: why do the committed provinces
 * fail the strict loader, and which coastline row breaks the mark census?
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

const V2 = "/home/z/my-project/game-v2";
const geo = await import(join(V2, "packages/sim-data/geo/src/index.ts"));

// ---- 1. provinces through the strict loader --------------------------------
const provDoc = JSON.parse(
  brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"),
);
const r = geo.loadProvinceRecords(provDoc.features);
console.log("provinces load ok:", r.ok);
if (!r.ok) {
  console.log("first error:", JSON.stringify(r.error, null, 1).slice(0, 600));
  console.log("row index:", r.error.index);
  const bad = provDoc.features[r.error.index];
  console.log("bad row neId/name:", bad?.properties?.neId, bad?.properties?.name);
  const g = bad?.geometry;
  if (g) {
    const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    console.log("geometry type:", g.type, "parts:", parts.length);
    let ringNo = 0;
    for (const part of parts) {
      for (const ring of part) {
        ringNo++;
        if (ring.length < 4) {
          console.log("  SHORT ring #" + ringNo, "len", ring.length, JSON.stringify(ring).slice(0, 120));
        } else {
          const f = ring[0], l = ring[ring.length - 1];
          if (f[0] !== l[0] || f[1] !== l[1]) {
            console.log("  OPEN ring #" + ringNo, "first", f, "last", l);
          }
        }
      }
    }
  }
}
// census of all ring violations across the whole dataset
let shortRings = 0, openRings = 0, emptyParts = 0, threePos = 0;
for (const f of provDoc.features) {
  if (!f.geometry) continue;
  const parts = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  if (parts.length === 0) emptyParts++;
  for (const part of parts) {
    if (!Array.isArray(part) || part.length === 0) { emptyParts++; continue; }
    for (const ring of part) {
      if (ring.length < 4) { shortRings++; if (ring.length === 3) threePos++; continue; }
      const f2 = ring[0], l = ring[ring.length - 1];
      if (f2[0] !== l[0] || f2[1] !== l[1]) openRings++;
    }
  }
}
console.log("dataset census: shortRings:", shortRings, "(3-pos:", threePos, ") openRings:", openRings, "emptyParts:", emptyParts);

// ---- 2. coastline mark census row by row ------------------------------------
const hydroDoc = JSON.parse(
  brotliDecompressSync(readFileSync(join(V2, "data/geo/hydrography.geojson.br"))).toString("utf8"),
);
const coast = hydroDoc.features.filter((f) => f.properties.class === "coastline");
for (const f of coast) {
  const g = f.geometry;
  const lines = g === null ? null : g.type === "LineString" ? [g.coordinates] : g.coordinates;
  if (lines === null) { console.log("null geom:", f.properties.srcId); continue; }
  let allClosed = true, anyClosed = false;
  for (const ln of lines) {
    const closed = ln[0][0] === ln[ln.length - 1][0] && ln[0][1] === ln[ln.length - 1][1];
    if (closed) anyClosed = true; else allClosed = false;
  }
  const matches = f.properties.closed ? allClosed : !anyClosed;
  if (!matches) {
    console.log("MISMATCH:", f.properties.srcId, "markedClosed:", f.properties.closed, "allClosed:", allClosed, "anyClosed:", anyClosed, "geomType:", g.type, "lines:", lines.length);
    for (const ln of lines) {
      console.log("   line len", ln.length, "first", ln[0], "last", ln[ln.length - 1]);
    }
  }
}
console.log("coast census done:", coast.length, "features");
