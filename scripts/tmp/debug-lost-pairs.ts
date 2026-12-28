// دیباگ ۵: جفت‌های گم‌شده در ردهٔ world (۱۰ کیلومتر)
import { simplifyFeatures, type SimplifyFeature } from "../../game-v2/packages/sim-data/geo/src/simplify.ts";
import { loadProvinces } from "../../game-v2/packages/sim-data/geo/tests/geo-data-helper.ts";

const provinces = loadProvinces();
const features: SimplifyFeature[] = provinces.map((f) => ({ name: f.properties.name, geometry: f.geometry }));

const result = simplifyFeatures(features, { toleranceKm: 10 });
if (!result.ok) {
  console.log("خطا:", result.error);
  process.exit(1);
}

const scale = 1 / 1e-9;
const snap = (v: number): number => Math.round(v * scale);
const ekey = (a: string, b: string): string => (a < b ? `${a}~${b}` : `${b}~${a}`);

function pairsOf(feats: SimplifyFeature[]) {
  const pairs = new Map<string, { count: number; edges: string[] }>();
  for (let fi = 0; fi < feats.length; fi++) {
    const g = feats[fi]!.geometry;
    if (!g) continue;
    const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    for (const part of parts) {
      for (const ring of part) {
        const m = ring.length - 1;
        for (let i = 0; i < m; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % m]!;
          const ka = `${snap(p[0]!)},${snap(p[1]!)}`;
          const kb = `${snap(q[0]!)},${snap(q[1]!)}`;
          if (ka === kb) continue;
          const key = ekey(ka, kb);
          let e = pairs.get(key);
          if (!e) {
            e = { count: 0, edges: [] };
            pairs.set(key, e);
          }
          e.count += 1;
          e.edges.push(`${fi}`);
        }
      }
    }
  }
  // زوج‌ها: فقط لبه‌های دوطرفه با دو فیچر متمایز
  const srcPairs = new Map<string, number>();
  for (const [key, e] of pairs) {
    const fs = [...new Set(e.edges)];
    if (e.count === 2 && fs.length === 2) {
      const pk = `${fs[0]}-${fs[1]}`;
      srcPairs.set(pk, (srcPairs.get(pk) ?? 0) + 1);
    }
  }
  return srcPairs;
}

const srcPairs = pairsOf(features);
const outPairs = pairsOf(result.features);
console.log("جفت‌های مبدأ:", srcPairs.size, "| جفت‌های خروجی:", outPairs.size);

let n = 0;
for (const [pk, count] of srcPairs) {
  if ((outPairs.get(pk) ?? 0) > 0) continue;
  n++;
  const [a, b] = pk.split("-").map(Number);
  const fa = features[a]!;
  const fb = features[b]!;
  console.log(`\nگم‌شده #${n}: ${fa.name ?? "?"}(${a}) <-> ${fb.name ?? "?"}(${b}) — لبه‌های مشترک مبدأ: ${count}`);
  if (n >= 6) break;
}
console.log("\nمجموع گم‌شده:", n);
