#!/usr/bin/env node
/**
 * p05w5-smoke.mjs — smoke run of dissolveProvincesByCountry on the committed
 * dataset + the GEO.017 shared-border check + gap ledger summary.
 */
import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { join } from "node:path";

const V2 = "/home/z/my-project/game-v2";
const prov = JSON.parse(brotliDecompressSync(readFileSync(join(V2, "data/geo/provinces.geojson.br"))).toString("utf8"));
const hydro = JSON.parse(brotliDecompressSync(readFileSync(join(V2, "data/geo/hydrography.geojson.br"))).toString("utf8"));

const geo = await import(join(V2, "packages/sim-data/geo/src/index.ts"));
// index.ts does not re-export borders yet — import the module directly
const borders = await import(join(V2, "packages/sim-data/geo/src/borders.ts"));

const features = prov.features.map((f) => ({
  provinceId: f.properties.neId,
  name: f.properties.name,
  country: f.properties.admin,
  geometry: f.geometry,
}));

console.time("dissolve");
const res = borders.dissolveProvincesByCountry(features, {
  excludedCountries: {
    Antarctica: "spec GEO#edge-cases row 6 (DEC-007, ASM-GEO-01): Antarctica is display-only land without province/country — not a country border feature",
  },
  hydrography: hydro.features.map((f) => ({ srcId: f.properties.srcId, class: f.properties.class, geometry: f.geometry })),
});
console.timeEnd("dissolve");

if (!res.ok) {
  console.error("DISSOLVE FAILED:", res.error.code, res.error.detail);
  process.exit(1);
}
console.log("stats:", JSON.stringify(res.stats, null, 1));
console.log("excluded:", JSON.stringify(res.excludedCountries));
const gapByClass = {};
for (const g of res.gapLedger) gapByClass[g.emptyFace] = (gapByClass[g.emptyFace] ?? 0) + 1;
console.log("gap ledger:", res.gapLedger.length, JSON.stringify(gapByClass));
console.log("requires-rule rows:", res.gapLedger.filter((g) => g.disposition === "REQUIRES-RULE").length);
for (const g of res.gapLedger.filter((r) => r.disposition !== "kept-as-coastline")) console.log("  !!", JSON.stringify(g));
for (const g of res.gapLedger.filter((r) => r.emptyFace.startsWith("enclosed"))) console.log("  enclosed:", g.ownerCountry, g.ownerProvinceName, "@", JSON.stringify(g.midpoint), g.lakeSrcId ?? "", JSON.stringify(g.pocketHydroSrcIds));

console.time("collect-expected");
const expected = borders.collectIntercountryBorderEdges(features);
console.timeEnd("collect-expected");
console.log("expected inter-country border edges:", expected.length);

console.time("geo017");
const report = borders.validateSharedBorders(res.countries, expected);
console.timeEnd("geo017");
console.log("GEO.017:", JSON.stringify({ ...report, samples: report.samples.slice(0, 5) }));

// spot checks
const iran = res.countries.find((c) => c.countryKey === "Iran");
console.log("Iran parts:", iran?.geometry.type === "MultiPolygon" ? iran.geometry.coordinates.length : 1, "provinceCount:", iran?.provinceCount);
const sa = res.countries.find((c) => c.countryKey === "South Africa");
const les = res.countries.find((c) => c.countryKey === "Lesotho");
console.log("South Africa parts:", sa?.geometry.type, sa?.geometry.type === "MultiPolygon" ? sa.geometry.coordinates.length : "", "holes:", countHoles(sa), "| Lesotho parts:", les?.geometry.type);
function countHoles(c) {
  if (!c) return -1;
  const parts = c.geometry.type === "Polygon" ? [c.geometry.coordinates] : c.geometry.coordinates;
  return parts.reduce((s, p) => s + p.length - 1, 0);
}
// Italy holes (Vatican + San Marino)
const italy = res.countries.find((c) => c.countryKey === "Italy");
console.log("Italy holes:", countHoles(italy), "(expect 2: Vatican + San Marino)");
// determinism: second run byte-equal
console.time("dissolve2");
const res2 = borders.dissolveProvincesByCountry(features, {
  excludedCountries: { Antarctica: "spec GEO#edge-cases row 6 (DEC-007, ASM-GEO-01): Antarctica is display-only land without province/country — not a country border feature" },
  hydrography: hydro.features.map((f) => ({ srcId: f.properties.srcId, class: f.properties.class, geometry: f.geometry })),
});
console.timeEnd("dissolve2");
console.log("determinism (JSON equal):", JSON.stringify(res.countries) === JSON.stringify(res2.ok && res2.countries));
console.log("first 6 countries:", res.countries.slice(0, 6).map((c) => c.countryKey).join(", "));
console.log("country count:", res.countries.length);
