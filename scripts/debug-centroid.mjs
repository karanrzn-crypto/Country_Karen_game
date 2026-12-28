// debug-centroid.mjs — find which province's centroid falls outside its bbox
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { deriveProvinceAttributes } from "/home/z/my-project/game-v2/packages/sim-data/geo/src/derive.ts";

const doc = JSON.parse(brotliDecompressSync(readFileSync("/home/z/my-project/game-v2/data/geo/provinces.geojson.br")).toString("utf8"));
let fails = 0;
for (const f of doc.features) {
  if (!f.geometry) continue;
  const r = deriveProvinceAttributes(f.geometry);
  if (!r.ok) { console.log("DERIVE FAIL", f.properties.name); fails++; continue; }
  const [w, s, e, n] = r.value.bbox;
  const { lon, lat } = r.value.centroidLonLat;
  const inBox = lon >= w - 1e-9 && lon <= e + 1e-9 && lat >= s - 1e-9 && lat <= n + 1e-9;
  if (!inBox) {
    fails++;
    if (fails <= 6) {
      console.log(`${f.properties.name} (${f.properties.admin}): centroid (${lon.toFixed(3)}, ${lat.toFixed(3)}) bbox [${w.toFixed(2)}, ${s.toFixed(2)}, ${e.toFixed(2)}, ${n.toFixed(2)}]`);
    }
  }
}
console.log(fails, "of", doc.features.length, "outside bbox");
