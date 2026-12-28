#!/usr/bin/env node
/**
 * scripts/build-geo-tiers.mjs — the LOD tier artifact pipeline (P05 wave 3:
 * WBS-008020 support; the size-report half of its acceptance criteria runs
 * HERE and lands in the committed report, while the hermetic repo tests
 * re-lock the same invariants).
 *
 * Deterministic: no timestamps, no randomness, fixed key order, fixed brotli
 * parameters (identical to scripts/build-geo-data.mjs). Re-running on the
 * committed source blob reproduces byte-identical outputs (the manifest
 * sha256 entries pin them).
 *
 * Input (committed, licence-audited by P05 wave 1):
 *   data/geo/provinces.geojson.br   (4,589 provinces, manifest sha256-verified)
 *
 * Outputs (data/geo/):
 *   tiers/world.geojson + .br       (class 1, tolerance 10 km proposed)
 *   tiers/regional.geojson + .br    (class 2, tolerance 5 km proposed)
 *   tiers/province.geojson + .br    (class 3, tolerance 2 km proposed)
 *   tiers/city.geojson + .br        (class 4, tolerance 0.5 km proposed)
 *   reports/lod-tiers.json          (size report in MB + integrity + reduction)
 *   manifest.json                   (extended with the tier entries)
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, brotliDecompressSync, constants as zconst } from "node:zlib";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const GEO = join(ROOT, "data", "geo");
const TIERS = join(GEO, "tiers");
const REPORTS = join(GEO, "reports");

function fail(message) {
  console.error(`build-geo-tiers: ${message}`);
  process.exit(1);
}

function sha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function brotli(text) {
  return brotliCompressSync(Buffer.from(text, "utf8"), {
    params: {
      // fixed, deterministic parameters (quality 11, window 22, text mode)
      [zconst.BROTLI_PARAM_QUALITY]: 11,
      [zconst.BROTLI_PARAM_LGWIN]: 22,
      [zconst.BROTLI_PARAM_MODE]: zconst.BROTLI_MODE_TEXT,
    },
  });
}

// ---- 1. load and verify the committed source blob --------------------------
console.log("== 1. source blob verification ==");
const manifest = JSON.parse(readFileSync(join(GEO, "manifest.json"), "utf8"));
const sourceEntry = manifest.outputs["provinces.geojson"];
if (!sourceEntry?.sha256) fail("manifest has no sha256 for provinces.geojson");
const sourceText = brotliDecompressSync(readFileSync(join(GEO, "provinces.geojson.br"))).toString("utf8");
if (sha256(Buffer.from(sourceText, "utf8")) !== sourceEntry.sha256) {
  fail("provinces.geojson.br decompressed sha256 mismatch — rebuild with scripts/build-geo-data.mjs");
}
const sourceDoc = JSON.parse(sourceText);
const sourceFeatures = sourceDoc.features.map((f) => ({
  name: f.properties?.name,
  geometry: f.geometry,
}));
console.log(`  provinces: ${sourceFeatures.length}`);

// ---- 2. import the geo package (workspace source, tsx-free plain JS via ts) --
// The repo runs TypeScript directly in tests via vitest; for this build
// script we use the installed tsx loader if present, else fail with a hint.
const { generateLodTiers, buildTierJson, verifySharedEdgeIntegrity } = await import(
  "../packages/sim-data/geo/src/index.ts"
);

// ---- 3. generate the four tiers ---------------------------------------------
console.log("== 2. tier generation ==");
const generation = generateLodTiers(sourceFeatures);
if (!generation.ok) {
  fail(`tier generation refused: ${generation.error.code} — ${generation.error.detail}`);
}

// ---- 4. integrity verification per tier (acceptance re-lock) ----------------
console.log("== 3. shared-edge integrity per tier ==");
const integrityRows = [];
for (const tier of generation.tiers) {
  const report = verifySharedEdgeIntegrity(sourceFeatures, tier.features);
  integrityRows.push({ tier: tier.tier, ...report });
  const bad =
    report.multiUseEdgeCount + report.sameFeatureBothSidesCount + report.unknownNeighbourPairCount + report.lostBorderPairCount;
  console.log(
    `  ${tier.tier.padEnd(9)} shared=${report.sharedEdgeCount} multiUse=${report.multiUseEdgeCount} ` +
      `sameFeature=${report.sameFeatureBothSidesCount} unknownPair=${report.unknownNeighbourPairCount} ` +
      `lostPair=${report.lostBorderPairCount}${bad === 0 ? "" : "  << FAIL"}`,
  );
  if (bad !== 0) fail(`tier ${tier.tier} failed the shared-edge acceptance property`);
}

// ---- 5. write the tier files (.geojson + .br) and the report ----------------
console.log("== 4. tier artifacts ==");
mkdirSync(TIERS, { recursive: true });
mkdirSync(REPORTS, { recursive: true });
const outputs = { ...manifest.outputs };
for (const tier of generation.tiers) {
  const json = buildTierJson(tier);
  const name = `tiers/${tier.tier}.geojson`;
  const textBuf = Buffer.from(json, "utf8");
  const br = brotli(json);
  if (brotliDecompressSync(br).toString("utf8") !== json) fail(`${name}: brotli round-trip mismatch`);
  writeFileSync(join(GEO, `${name}.br`), br);
  outputs[name] = {
    sha256: sha256(textBuf),
    bytes: textBuf.length,
    tier: tier.tier,
    zoomClass: tier.zoomClass,
    toleranceKm: tier.toleranceKm,
    decompressesTo: name,
  };
  outputs[`${name}.br`] = {
    sha256: sha256(br),
    bytes: br.length,
    decompressesTo: name,
  };
  console.log(
    `  ${name}: ${(textBuf.length / 1e6).toFixed(2)} MB (brotli ${(br.length / 1e6).toFixed(2)} MB)`,
  );
}

const sizeReport = {
  type: "farmandeh/geo-lod-tiers@1",
  tierOrder: generation.tiers.map((t) => t.tier),
  rows: generation.sizeReport,
  integrity: integrityRows,
};
outputs["reports/lod-tiers.json"] = (function writeReport() {
  const text = JSON.stringify(sizeReport, null, 1) + "\n";
  writeFileSync(join(REPORTS, "lod-tiers.json"), text, "utf8");
  const buf = Buffer.from(text, "utf8");
  return { sha256: sha256(buf), bytes: buf.length };
})();

// ---- 6. manifest update ------------------------------------------------------
const updated = { ...manifest, outputs };
writeFileSync(join(GEO, "manifest.json"), JSON.stringify(updated, null, 1) + "\n", "utf8");
console.log("== 5. manifest updated ==");
console.log("build-geo-tiers: OK");
