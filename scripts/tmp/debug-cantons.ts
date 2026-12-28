// دیباگ ۸: هندسهٔ مستقیم Basel-Landschaft و Jura
import { simplifyFeatures, type SimplifyFeature } from "../../game-v2/packages/sim-data/geo/src/simplify.ts";
import { loadProvinces } from "../../game-v2/packages/sim-data/geo/tests/geo-data-helper.ts";

const provinces = loadProvinces();
const features: SimplifyFeature[] = provinces.map((f) => ({ name: f.properties.name, geometry: f.geometry }));
const A = 770;
const B = 777;

// ورودی
for (const idx of [A, B]) {
  const g = features[idx]!.geometry!;
  const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  parts.forEach((part, pi) => {
    part.forEach((ring, ri) => {
      console.log(`ورودی [${features[idx]!.name}] بخش${pi} حلقه${ri}: ${ring.length - 1} رأس`);
    });
  });
}

// رئوس مشترک دو فیچر در مبدأ (تقریبی با ۴ رقم اعشار)
function ringVertices(idx: number): string[] {
  const out: string[] = [];
  const g = features[idx]!.geometry!;
  const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  for (const part of parts) for (const ring of part) {
    for (let i = 0; i < ring.length - 1; i++) out.push(ring[i]!.map((v) => v.toFixed(6)).join(","));
  }
  return out;
}
const va = new Set(ringVertices(A));
const vb = new Set(ringVertices(B));
const common: string[] = [];
for (const v of va) if (vb.has(v)) common.push(v);
common.sort();
console.log("\nرئوس مشترک مبدأ (هم‌مکان در هر دو):", common.length);
common.forEach((v) => console.log("  ", v));

// خروجی در تلورانس‌های مختلف
for (const tol of [2, 5, 10]) {
  const r = simplifyFeatures([features[A]!, features[B]!], { toleranceKm: tol });
  if (!r.ok) continue;
  // توجه: این اجرا فقط با دو فیچر است — جفت‌ها همان دو فیچر
  const outA = r.features[0]!.geometry!;
  const outB = r.features[1]!.geometry!;
  const partsA = outA.type === "Polygon" ? [outA.coordinates] : outA.coordinates;
  const partsB = outB.type === "Polygon" ? [outB.coordinates] : outB.coordinates;
  console.log(`\n--- خروجی دو-فیچری ${tol}km ---`);
  partsA.forEach((p, i) => console.log(`  A بخش${i}: ${p.map((r2) => r2.length - 1).join("/")} رأس`));
  partsB.forEach((p, i) => console.log(`  B بخش${i}: ${p.map((r2) => r2.length - 1).join("/")} رأس`));
  console.log("  کمان‌ها:", r.stats.arcCount, "مشترک:", r.stats.sharedArcCount, "سرایت:", r.stats.repairedArcCount, "فروپاشی:", r.stats.ringsKeptFullCount);
}
