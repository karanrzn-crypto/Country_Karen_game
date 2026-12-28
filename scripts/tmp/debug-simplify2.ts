// دیباگ ۲: صحت Booth + محصوره + کلید کمان مشترک
import {
  simplifyFeatures,
  verifySharedEdgeIntegrity,
  type SimplifyFeature,
} from "../../game-v2/packages/sim-data/geo/src/simplify.ts";

const square = (x0: number, y0: number, x1: number, y1: number): number[][][] => [
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]],
];

// ۱) دو مربع با لبهٔ مشترک
const twoSquares: SimplifyFeature[] = [
  { name: "A", geometry: { type: "Polygon", coordinates: square(0, 0, 10, 10) } },
  { name: "B", geometry: { type: "Polygon", coordinates: square(10, 0, 20, 10) } },
];
const r = simplifyFeatures(twoSquares, { toleranceKm: 50 });
if (r.ok) {
  console.log("دو مربع — کمان:", r.stats.arcCount, "مشترک:", r.stats.sharedArcCount, "انتظار: کمان ۴، مشترک ۱");
  const integ = verifySharedEdgeIntegrity(twoSquares, r.features);
  console.log("یکپارچگی:", JSON.stringify(integ));
} else console.log("خطا:", r.error);

// ۲) محصوره: A درون B (حلقهٔ بستهٔ مشترک کامل + چرخش متفاوت)
const enclave: SimplifyFeature[] = [
  {
    name: "A", // شروع از (2,2) جهت ساعتگرد
    geometry: { type: "Polygon", coordinates: [[[2, 2], [4, 2], [4, 4], [2, 4], [2, 2]]] },
  },
  {
    name: "B", // حلقه با حفره؛ حفره همان چرخه ولی از (4,4) شروع و خلاف جهت
    geometry: {
      type: "Polygon",
      coordinates: [
        square(0, 0, 6, 6)[0]!,
        [[4, 4], [4, 2], [2, 2], [2, 4], [4, 4]], // چرخش‌یافته + معکوس
      ],
    },
  },
];
const r2 = simplifyFeatures(enclave, { toleranceKm: 3000 });
if (r2.ok) {
  console.log("\nمحصوره — کمان:", r2.stats.arcCount, "مشترک:", r2.stats.sharedArcCount, "انتظار: کمان ۲، مشترک ۱");
  console.log("حلقهٔ A:", JSON.stringify(r2.features[0]!.geometry!.coordinates[0]));
  console.log("حفرهٔ B:", JSON.stringify(r2.features[1]!.geometry!.coordinates[1]));
  const integ2 = verifySharedEdgeIntegrity(enclave, r2.features);
  console.log("یکپارچگی محصوره:", JSON.stringify(integ2));
} else console.log("خطا:", r2.error);

// ۳) صحت Booth در برابر minimal rotation ساده
{
  const naive = (seq: string[]): string => {
    let best = seq.join(">");
    for (let r = 1; r < seq.length; r++) {
      const cand = seq.slice(r).concat(seq.slice(0, r)).join(">");
      if (cand < best) best = cand;
    }
    return best;
  };
  // بازتولید minimalRotationJoin از طریق canonicalArcKey با مسیر بسته
  // (تست غیرمستقیم: کلید دو پیمایش چرخش‌یافتهٔ یک چرخه باید یکی باشد)
  const cycleA = ["b", "a", "c", "a"];
  const cycleB = ["a", "c", "a", "b"]; // چرخش
  const kA = `${cycleA.join(">")}|CLOSED`;
  console.log("\nچرخهٔ A:", kA);
  console.log("naive(A):", naive(cycleA), "naive(B):", naive(cycleB));
}
