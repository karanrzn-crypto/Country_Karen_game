// دیباگ ۷: سرنوشت لبه‌های مرز Basel-Landschaft <-> Jura
import { simplifyFeatures, type SimplifyFeature } from "../../game-v2/packages/sim-data/geo/src/simplify.ts";
import { loadProvinces } from "../../game-v2/packages/sim-data/geo/tests/geo-data-helper.ts";

const provinces = loadProvinces();
const features: SimplifyFeature[] = provinces.map((f) => ({ name: f.properties.name, geometry: f.geometry }));
const A = 770; // Basel-Landschaft
const B = 777; // Jura

const result = simplifyFeatures(features, { toleranceKm: 10 });
if (!result.ok) process.exit(1);

const scale = 1 / 1e-9;
const snap = (v: number): number => Math.round(v * scale);
const ekey = (a: string, b: string): string => (a < b ? `${a}~${b}` : `${b}~${a}`);
const keyOf = (p: number[]) => `${snap(p[0]!)},${snap(p[1]!)}`;

// لبه‌های مشترک مبدأ این جفت
const srcShared = new Map<string, string>();
for (const [fi, feats] of [[A, features], [B, features]] as [number, SimplifyFeature[]][]) {
  const g = feats[fi]!.geometry!;
  const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  for (const part of parts) {
    for (const ring of part) {
      const m = ring.length - 1;
      for (let i = 0; i < m; i++) {
        const p = ring[i]!;
        const q = ring[(i + 1) % m]!;
        if (keyOf(p) === keyOf(q)) continue;
        srcShared.set(ekey(keyOf(p), keyOf(q)), `${fi}`);
      }
    }
  }
}
// دو طرفی‌ها
const bothSided = new Map<string, string[]>();
for (const [k, fi] of srcShared) {
  const arr = bothSided.get(k) ?? [];
  arr.push(fi);
  bothSided.set(k, arr);
}
const borderKeys = [...bothSided.entries()].filter(([, v]) => new Set(v).size === 2).map(([k]) => k);
console.log("لبه‌های مرز مبدأ:", borderKeys.length);

// در خروجی: آیا این کلیدها هستند؟ و لبه‌های دوطرفهٔ جدید این جفت چیست؟
const outEdges = new Map<string, { count: number; fs: number[] }>();
for (let fi = 0; fi < result.features.length; fi++) {
  const g = result.features[fi]!.geometry;
  if (!g) continue;
  const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  for (const part of parts) {
    for (const ring of part) {
      const m = ring.length - 1;
      for (let i = 0; i < m; i++) {
        const p = ring[i]!;
        const q = ring[(i + 1) % m]!;
        if (keyOf(p) === keyOf(q)) continue;
        const key = ekey(keyOf(p), keyOf(q));
        let e = outEdges.get(key);
        if (!e) { e = { count: 0, fs: [] }; outEdges.set(key, e); }
        e.count += 1;
        if (!e.fs.includes(fi)) e.fs.push(fi);
      }
    }
  }
}
let survived = 0;
for (const k of borderKeys) {
  const e = outEdges.get(k);
  if (e && e.count >= 2) survived++;
}
console.log("لبه‌های مرز که هنوز دوطرفه‌اند:", survived);

// حلقه‌های خروجی دو فیچر — مقایسه نقطه‌به‌نقطه
for (const idx of [A, B]) {
  const g = result.features[idx]!.geometry!;
  const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  parts.forEach((part, pi) => {
    part.forEach((ring, ri) => {
      console.log(`خروجی ${features[idx]!.name} بخش${pi} حلقه${ri}: ${ring.length} رأس`);
    });
  });
}
// رئوس مرزی مبدأ کجا هستند؟
console.log("\nنمونهٔ لبهٔ مرز اول:", borderKeys[0]?.slice(0, 80));
// آیا رئوس آن لبه در خروجی A یا B هستند؟
const outVertices = new Set<number[]>();
for (const idx of [A, B]) {
  const g = result.features[idx]!.geometry!;
  const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
  for (const part of parts) for (const ring of part) for (const p of ring) outVertices.add(p);
}
if (borderKeys[0]) {
  const [ka, kb] = borderKeys[0].split("~");
  console.log("سرهای لبه:", ka, "|", kb);
}
