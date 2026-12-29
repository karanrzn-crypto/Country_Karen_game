/**
 * probe-chokepoints.mjs — P05 wave 6 pre-implementation probe.
 * Where do the 14 committed chokepoints fall relative to the provinces?
 * Uses the committed spatial index (WBS-008050) as the measurement stick.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

const V2 = "/home/z/my-project/game-v2";
const geo = await import(join(V2, "packages/sim-data/geo/src/index.ts"));

const provDoc = JSON.parse(
  brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"),
);
const cpDoc = JSON.parse(readFileSync(join(V2, "data/geo/chokepoints.json"), "utf8"));

const features = provDoc.features
  .filter((f) => f.geometry)
  .map((f) => ({ provinceId: f.properties.neId, geometry: f.geometry }));
const t0 = Date.now();
const idx = geo.buildSpatialIndex(features);
console.log("index built in", Date.now() - t0, "ms");
const nameById = new Map(
  provDoc.features.map((f) => [f.properties.neId, f.properties.name + " | " + f.properties.admin]),
);
let onLand = 0;
for (const cp of cpDoc.chokepoints) {
  const q = idx.index.queryProvinceAt(cp.lon, cp.lat);
  if (!q.ok) throw new Error(q.error.detail);
  const where = q.provinceId === null ? "WATER" : `LAND: ${nameById.get(q.provinceId)}`;
  if (q.provinceId !== null) onLand++;
  console.log(`${cp.id} (${cp.lon}, ${cp.lat}) -> ${where}`);
}
console.log("on-land chokepoints:", onLand, "of", cpDoc.chokepoints.length);
