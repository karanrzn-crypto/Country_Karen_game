// دیباگ: دو مربع همسایه + زیرمجموعهٔ ایران
import { simplifyFeatures, verifySharedEdgeIntegrity, type SimplifyFeature } from "../../game-v2/packages/sim-data/geo/src/simplify.ts";

const square = (x0: number, y0: number, x1: number, y1: number): number[][][] => [
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]],
];

const twoSquares: SimplifyFeature[] = [
  { name: "A", geometry: { type: "Polygon", coordinates: square(0, 0, 10, 10) } },
  { name: "B", geometry: { type: "Polygon", coordinates: square(10, 0, 20, 10) } },
];

const r = simplifyFeatures(twoSquares, { toleranceKm: 50 });
if (!r.ok) {
  console.log("خطا:", r.error);
} else {
  console.log("آمار دو مربع:", JSON.stringify(r.stats, null, 1));
  console.log("هندسهٔ A:", JSON.stringify(r.features[0]!.geometry!.coordinates[0]!.slice(0, 8)));
  console.log("هندسهٔ B:", JSON.stringify(r.features[1]!.geometry!.coordinates[0]!.slice(0, 8)));
  const integ = verifySharedEdgeIntegrity(twoSquares, r.features);
  console.log("یکپارچگی:", JSON.stringify(integ));
}

// حالت حلقهٔ چرخیده: A و B با نقطهٔ شروع متفاوت
const rotated: SimplifyFeature[] = [
  { name: "A", geometry: { type: "Polygon", coordinates: [[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]] } },
  { name: "B", geometry: { type: "Polygon", coordinates: [[[0, 0], [0, 10], [-10, 10], [-10, 0], [0, 0]]] } },
];
const r2 = simplifyFeatures(rotated, { toleranceKm: 5000 });
if (r2.ok) {
  console.log("\nآمار چرخیده:", JSON.stringify(r2.stats));
  const integ2 = verifySharedEdgeIntegrity(rotated, r2.features);
  console.log("یکپارچگی چرخیده:", JSON.stringify(integ2));
}
