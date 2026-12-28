// دیباگ ۶: آخرین جفت گم‌شده در world (۱۰ کیلومتر)
import { simplifyFeatures, verifySharedEdgeIntegrity, type SimplifyFeature } from "../../game-v2/packages/sim-data/geo/src/simplify.ts";
import { loadProvinces } from "../../game-v2/packages/sim-data/geo/tests/geo-data-helper.ts";

const provinces = loadProvinces();
const features: SimplifyFeature[] = provinces.map((f) => ({ name: f.properties.name, geometry: f.geometry }));

const result = simplifyFeatures(features, { toleranceKm: 10 });
if (!result.ok) process.exit(1);
const integ = verifySharedEdgeIntegrity(features, result.features);
console.log("یکپارچگی:", JSON.stringify(integ));

// یافتن جفت گم‌شده — بازتولید شمارش جفت‌ها
const scale = 1 / 1e-9;
const snap = (v: number): number => Math.round(v * scale);
const ekey = (a: string, b: string): string => (a < b ? `${a}~${b}` : `${b}~${a}`);
function pairsOf(feats: SimplifyFeature[]) {
  const edges = new Map<string, { count: number; fs: number[] }>();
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
          let e = edges.get(key);
          if (!e) { e = { count: 0, fs: [] }; edges.set(key, e); }
          e.count += 1;
          if (!e.fs.includes(fi)) e.fs.push(fi);
        }
      }
    }
  }
  const pairs = new Map<string, number>();
  for (const [, e] of edges) {
    if (e.count === 2 && e.fs.length === 2) {
      const pk = `${Math.min(e.fs[0]!, e.fs[1]!)}-${Math.max(e.fs[0]!, e.fs[1]!)}`;
      pairs.set(pk, (pairs.get(pk) ?? 0) + 1);
    }
  }
  return pairs;
}
const srcPairs = pairsOf(features);
const outPairs = pairsOf(result.features);
for (const [pk, count] of srcPairs) {
  if ((outPairs.get(pk) ?? 0) > 0) continue;
  const [a, b] = pk.split("-").map(Number);
  console.log(`\nجفت گم‌شده: ${features[a]!.name}(${a}) <-> ${features[b]!.name}(${b}) — لبه‌های مبدأ: ${count}`);
  // هندسهٔ ورودی هر دو
  for (const idx of [a, b]) {
    const g = features[idx]!.geometry!;
    const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    console.log(`  ورودی ${features[idx]!.name}: ${g.type} با ${parts.length} بخش، حلقه‌ها: ${parts.map((p) => p.length).join("/")}`);
    const og = result.features[idx]!.geometry!;
    const oparts = og.type === "Polygon" ? [og.coordinates] : og.coordinates;
    console.log(`  خروجی: ${og.type} با ${oparts.length} بخش، حلقه‌ها: ${oparts.map((p) => p.length).join("/")}`);
  }
}
