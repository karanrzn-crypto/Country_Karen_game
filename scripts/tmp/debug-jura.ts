// دیباگ ۱۰: exclave و سمت Jura
import { loadProvinces } from "../../game-v2/packages/sim-data/geo/tests/geo-data-helper.ts";

const provinces = loadProvinces();
const A = 770;
const B = 777;

const gA = provinces[A]!.geometry!;
const partsA = gA.type === "Polygon" ? [gA.coordinates] : gA.coordinates;
console.log("=== exclave (بخش ۱ A) — همهٔ رئوس ===");
const exclave = partsA[1]![0]!;
for (let i = 0; i < exclave.length - 1; i++) console.log(`  X[${i}] = ${exclave[i]!.map((v) => v.toFixed(6)).join(",")}`);

// حلقهٔ Jura و رئوس مشترک با A (هم اصلی هم exclave)
const gB = provinces[B]!.geometry!;
const ringB = gB.type === "Polygon" ? gB.coordinates[0]! : gB.coordinates[0]![0]!;
const setA = new Set<string>();
for (const part of partsA) {
  for (const ring of part) {
    for (let i = 0; i < ring.length - 1; i++) setA.add(ring[i]!.map((v) => v.toFixed(6)).join(","));
  }
}
console.log("\n=== حلقهٔ Jura — رئوس مشترک با A علامت‌دار ===");
const m = ringB.length;
const commonB: number[] = [];
for (let i = 0; i < m - 1; i++) {
  const k = ringB[i]!.map((v) => v.toFixed(6)).join(",");
  if (setA.has(k)) commonB.push(i);
}
console.log("اندیس‌های مشترک در Jura:", commonB.join(", "), `(مجموع ${commonB.length})`);
for (let i = 0; i < m - 1; i++) {
  const k = ringB[i]!.map((v) => v.toFixed(6)).join(",");
  if (setA.has(k)) console.log(`* B[${i}] = ${k}`);
}
// توالی مشترک‌ها
let contiguousRuns: string[] = [];
let runStart = commonB[0] ?? 0;
for (let k = 1; k <= commonB.length; k++) {
  const prev = commonB[k - 1]!;
  const cur = commonB[k];
  if (cur === undefined || (prev + 1) % (m - 1) !== cur) {
    contiguousRuns.push(`${runStart}..${prev}`);
    if (cur !== undefined) runStart = cur;
  }
}
console.log("دنباله‌های متوالی مشترک در Jura:", contiguousRuns.join(" | "));
