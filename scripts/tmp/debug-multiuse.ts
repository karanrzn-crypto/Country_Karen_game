// دیباگ ۴: کالبدشکافی لبه‌های چندکاربردی (sides>=3) در ۱۰ کیلومتر
import { simplifyFeatures, type SimplifyFeature } from "../../game-v2/packages/sim-data/geo/src/simplify.ts";
import { loadProvinces } from "../../game-v2/packages/sim-data/geo/tests/geo-data-helper.ts";

const provinces = loadProvinces();
const features: SimplifyFeature[] = provinces.map((f) => ({ name: f.properties.name, geometry: f.geometry }));

const result = simplifyFeatures(features, { toleranceKm: 10 });
if (!result.ok) {
  console.log("خطا:", result.error);
  process.exit(1);
}
console.log("ringsKeptFull:", result.stats.ringsKeptFullCount);

const scale = 1 / 1e-9;
const snap = (v: number): number => Math.round(v * scale);
const ekey = (a: string, b: string): string => (a < b ? `${a}~${b}` : `${b}~${a}`);

function analyze(feats: SimplifyFeature[]) {
  // کلید لبه -> فهرست (فیچر، بخش، حلقه، اندیس)
  const uses = new Map<string, { sides: number; where: [number, number, number, number][] }>();
  for (let fi = 0; fi < feats.length; fi++) {
    const g = feats[fi]!.geometry;
    if (!g) continue;
    const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    for (let pi = 0; pi < parts.length; pi++) {
      for (let ri = 0; ri < parts[pi]!.length; ri++) {
        const ring = parts[pi]![ri]!;
        const m = ring.length - 1;
        for (let i = 0; i < m; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % m]!;
          const ka = `${snap(p[0]!)},${snap(p[1]!)}`;
          const kb = `${snap(q[0]!)},${snap(q[1]!)}`;
          if (ka === kb) continue;
          const key = ekey(ka, kb);
          let use = uses.get(key);
          if (!use) {
            use = { sides: 0, where: [] };
            uses.set(key, use);
          }
          use.sides += 1;
          use.where.push([fi, pi, ri, i]);
        }
      }
    }
  }
  return uses;
}

const outUses = analyze(result.features);
let found = 0;
for (const [key, use] of outUses) {
  if (use.sides < 3) continue;
  found++;
  const feats = [...new Set(use.where.map((w) => w[0]))];
  console.log(`\nچندکاربردی #${found}: sides=${use.sides} فیچرها=${feats.map((f) => `${features[f]!.name ?? "?"}(${f})`).join(", ")}`);
  for (const w of use.where) {
    const g = result.features[w[0]]!.geometry!;
    const parts = g.type === "Polygon" ? [g.coordinates] : g.coordinates;
    const ring = parts[w[1]]![w[2]]!;
    const p = ring[w[3]]!;
    console.log(`  فیچر ${w[0]} بخش ${w[1]} حلقه ${w[2]} اندیس ${w[3]}: [${p[0]}, ${p[1]}] (طول حلقه ${ring.length})`);
  }
  if (found >= 4) break;
}
console.log("\nمجموع چندکاربردی:", found);
