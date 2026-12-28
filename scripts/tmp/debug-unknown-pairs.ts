// دیباگ ۳: یافتن لبه‌های با جفت ناشناخته در ۵ کیلومتر
import {
  simplifyFeatures,
  type SimplifyFeature,
} from "../../game-v2/packages/sim-data/geo/src/simplify.ts";
import { loadProvinces } from "../../game-v2/packages/sim-data/geo/tests/geo-data-helper.ts";

const provinces = loadProvinces();
const features: SimplifyFeature[] = provinces.map((f) => ({ name: f.properties.name, geometry: f.geometry }));

const result = simplifyFeatures(features, { toleranceKm: 5 });
if (!result.ok) {
  console.log("خطا:", result.error);
  process.exit(1);
}

// بازتولید منطق بررسی‌کننده با جزئیات
const scale = 1 / 1e-9;
const snap = (v: number): number => Math.round(v * scale);
const ekey = (a: string, b: string): string => (a < b ? `${a}~${b}` : `${b}~${a}`);

function buildIdentity(feats: SimplifyFeature[]) {
  const edgeUses = new Map<string, { sides: number; features: number[] }>();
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
          let use = edgeUses.get(key);
          if (!use) {
            use = { sides: 0, features: [] };
            edgeUses.set(key, use);
          }
          use.sides += 1;
          let lo = 0;
          let hi = use.features.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (use.features[mid]! < fi) lo = mid + 1;
            else hi = mid;
          }
          if (!(use.features.length > lo && use.features[lo] === fi)) use.features.splice(lo, 0, fi);
        }
      }
    }
  }
  return edgeUses;
}

const srcUses = buildIdentity(features);
const outUses = buildIdentity(result.features);

// جفت‌های مبدأ
const srcPairs = new Set<string>();
for (const [key, use] of srcUses) {
  if (use.features.length === 2) srcPairs.add(`${use.features[0]!}-${use.features[1]!}`);
}

let found = 0;
for (const [key, use] of outUses) {
  if (use.sides !== 2 || use.features.length !== 2) continue;
  const pair = `${use.features[0]!}-${use.features[1]!}`;
  if (!srcPairs.has(pair)) {
    found++;
    const [ka, kb] = key.split("~");
    const fa = features[use.features[0]!]!;
    const fb = features[use.features[1]!]!;
    console.log(`جفت ناشناخته #${found}: ${fa.name ?? "?"} (#${use.features[0]}) <-> ${fb.name ?? "?"} (#${use.features[1]})`);
    console.log(`  لبه: ${ka} | ${kb}`);
    // آیا لبهٔ معکوس در مبدأ هست؟
    console.log(`  لبه در مبدأ: ${srcUses.has(key) ? "بله" : "نه (وتری جدید)"}`);
    if (found >= 5) break;
  }
}
console.log("مجموع:", found);
