// scripts/tmp/measure-simplify.ts — اندازه‌گیری تجربی کاهش رأس در تلورانس‌های کاندید
// اجرا: npx tsx scripts/tmp/measure-simplify.ts  (از ریشهٔ game-v2)
import { simplifyFeatures, verifySharedEdgeIntegrity, type SimplifyFeature } from "../../game-v2/packages/sim-data/geo/src/simplify.ts";
import { loadProvinces } from "../../game-v2/packages/sim-data/geo/tests/geo-data-helper.ts";

const provinces = loadProvinces();
const features: SimplifyFeature[] = provinces.map((f) => ({ name: f.properties.name, geometry: f.geometry }));
const inputVertices = features.reduce((acc, f) => {
  if (!f.geometry) return acc;
  const parts = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
  for (const part of parts) for (const ring of part) acc += ring.length - 1;
  return acc;
}, 0);
console.log(`استان‌ها: ${features.length}، رأس ورودی: ${inputVertices}`);

for (const tol of [0.5, 1, 2, 5, 10, 20, 30, 50]) {
  const t0 = Date.now();
  const result = simplifyFeatures(features, { toleranceKm: tol });
  if (!result.ok) {
    console.log(`${tol} km: خطا ${result.error.code} ${result.error.detail}`);
    continue;
  }
  const integrity = verifySharedEdgeIntegrity(features, result.features);
  const reduction = ((1 - result.stats.outputVertexCount / result.stats.inputVertexCount) * 100).toFixed(1);
  const jsonBytes = Buffer.byteLength(JSON.stringify({ type: "FeatureCollection", features: result.features }));
  console.log(
    `${tol} km: رأس ${result.stats.inputVertexCount}→${result.stats.outputVertexCount} (کاهش ${reduction}٪)` +
      ` | کمان ${result.stats.arcCount} (مشترک ${result.stats.sharedArcCount})` +
      ` | ناهمخوانی ${integrity.multiUseEdgeCount}/${integrity.sameFeatureBothSidesCount}/${integrity.unknownNeighbourPairCount}` +
      ` | JSON ${(jsonBytes / 1e6).toFixed(1)} MB | ${((Date.now() - t0) / 1000).toFixed(1)}s`,
  );
}
