#!/usr/bin/env node
/**
 * scripts/build-geo-rasters.mjs — the terrain/land-cover raster pipeline
 * (P05 wave 8: WBS-008024/WBS-008025; the data-audit half of their
 * acceptance criteria runs in the Python stage and its results land in
 * the committed reports, while the hermetic repo tests re-lock the same
 * invariants).
 *
 * Deterministic: no timestamps, no randomness, fixed key order. The
 * heavy raster stage (rasterio/h5py) lives in
 * scripts/build-geo-rasters-py.py — the Python toolchain, like
 * verify_specs.py; this entry script owns what belongs to the TS world:
 *
 *   1. verify the pinned raster inputs against the source register
 *      (LA-2026-006 ETOPO / LA-2026-007 CCI) BEFORE the long run;
 *   2. generate data/geo/landcover/legend.json from the FROZEN TS
 *      constant LANDCOVER_LEGEND (single source of truth — the Python
 *      stage reads the legend file, never redefines it);
 *   3. run the Python stage (tiles + manifests + reports + root-manifest
 *      merge);
 *   4. re-lock the written artifacts with the package validators
 *      (validateLandCoverLegendFile + validateRasterManifest both kinds)
 *      — the build re-audits its own outputs before declaring success.
 *
 * Usage: node scripts/build-geo-rasters.mjs
 * Exit 0 = all audits pass; non-zero = first failure.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const GEO = join(ROOT, "data", "geo");

function fail(msg) {
  console.error(`build-geo-rasters: ${msg}`);
  process.exit(1);
}
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

// ---- 1. pinned input verification (fast fail before the long run) --------
console.log("== 1. pinned input verification ==");
const register = JSON.parse(readFileSync(join(GEO, "source-register.json"), "utf8"));
const audits = new Map(register.audits.map((a) => [a.auditId, a]));
const etopo = audits.get("LA-2026-006");
const cci = audits.get("LA-2026-007");
if (!etopo || !cci) fail("source register is missing LA-2026-006/LA-2026-007");
const inputs = [
  [join(GEO, "raw", "etopo", "ETOPO_2022_v1_30s_N90W180_surface.tif"), etopo],
  [join(GEO, "raw", "cci", "land_cover_lccs_class_2020_v2_1_1.nc"), cci],
];
for (const [path, audit] of inputs) {
  if (!existsSync(path)) fail(`missing pinned input ${path} — download it from the register origin (${audit.source.origin})`);
  const digest = sha256(readFileSync(path));
  if (digest !== audit.source.sha256) fail(`sha256 mismatch for ${path}: got ${digest}, register pins ${audit.source.sha256}`);
  console.log(`  ok ${audit.auditId} ${audit.source.dataset} (${(audit.source.bytes ? "" : "")}sha256 ${digest.slice(0, 12)}...)`);
}

// ---- 2. legend generation from the frozen TS constant ----------------------
console.log("== 2. legend generation (from the TS constant) ==");
const {
  LANDCOVER_LEGEND,
  LANDCOVER_LEGEND_VERSION,
  LANDCOVER_NO_DATA,
  LANDCOVER_COLOUR_TOKENS,
  CCI_LCCS_CLASS_UNIVERSE,
  validateLandCoverLegendFile,
  validateRasterManifest,
} = await import("../packages/sim-data/geo/src/index.ts");

const legendDoc = {
  type: "farmandeh/geo-landcover-legend@1",
  version: LANDCOVER_LEGEND_VERSION,
  noDataValue: LANDCOVER_NO_DATA,
  noDataMeaning: "0 = cell center outside the province extent (a legend no-data field, never a tint class)",
  frozen: "the legend is FROZEN: ids are never reused, new classes only ever append (the version bumps)",
  majorityRule: "3x3 exact-block majority of game classes (map each source cell to its game class first, then count over the 9 cells); ties break to the lowest class id; the 129600/3 and 8100/3 divisions are exact so blocks never straddle source chunk boundaries",
  colourTokenDoc: "the eight colour tokens reference the ART tint families of the ART#map-illustration recipe (the ART.013 recipe work of the WBS table); they resolve to concrete theme tokens when the ART theme module (WBS-009016) lands — the token strings are the stable part",
  sourceLegend: {
    dataset: "Copernicus ESA CCI lccs_class v2.1.1 (2020), audit LA-2026-007",
    note: "sourceClasses lists the raw lccs_class values folded into each game class; raw source codes are never stored in the raster (legend stability across source versions)",
  },
  classes: LANDCOVER_LEGEND.map((c) => ({
    id: c.id,
    key: c.key,
    nameEn: c.nameEn,
    nameFa: c.nameFa,
    colourToken: c.colourToken,
    sourceClasses: [...c.sourceClasses],
  })),
};
const legendAudit = validateLandCoverLegendFile(legendDoc);
if (!legendAudit.pass) fail(`generated legend fails its own audit: ${JSON.stringify(legendAudit)}`);
mkdirSync(join(GEO, "landcover"), { recursive: true });
const legendText = JSON.stringify(legendDoc) + "\n";
writeFileSync(join(GEO, "landcover", "legend.json"), legendText);
console.log(`  legend.json ${Buffer.byteLength(legendText)} B — ${legendAudit.classCount} classes, ${LANDCOVER_COLOUR_TOKENS.length} colour tokens, ${CCI_LCCS_CLASS_UNIVERSE.length}-value source universe covered exactly`);

// ---- 3. the Python raster stage ---------------------------------------------
console.log("== 3. python raster stage ==");
const py = spawnSync("python3", [join(HERE, "build-geo-rasters-py.py")], { stdio: "inherit" });
if (py.status !== 0) fail(`python stage failed with exit ${py.status}`);

// ---- 4. TS re-lock of the written artifacts ---------------------------------
console.log("== 4. TS re-lock ==");
const writtenLegend = JSON.parse(readFileSync(join(GEO, "landcover", "legend.json"), "utf8"));
const legendRelock = validateLandCoverLegendFile(writtenLegend);
if (!legendRelock.pass) fail(`committed legend.json fails the validator: ${JSON.stringify(legendRelock)}`);
const terrManifest = JSON.parse(readFileSync(join(GEO, "terrain", "manifest.json"), "utf8"));
const lcManifest = JSON.parse(readFileSync(join(GEO, "landcover", "manifest.json"), "utf8"));
const terrRelock = validateRasterManifest(terrManifest, "elevation");
const lcRelock = validateRasterManifest(lcManifest, "land-cover");
if (!terrRelock.pass) fail(`terrain manifest fails the validator: ${JSON.stringify(terrRelock)}`);
if (!lcRelock.pass) fail(`land-cover manifest fails the validator: ${JSON.stringify(lcRelock)}`);
console.log(
  `  terrain manifest: ${terrRelock.tileCount} tiles, ${terrRelock.storedMB} MB (budget pass ${terrRelock.sizeBudgetPass}) — validator PASS`,
);
console.log(
  `  land-cover manifest: ${lcRelock.tileCount} tiles, ${lcRelock.storedMB} MB, census keys all listed — validator PASS`,
);
console.log("\nbuild-geo-rasters: ALL AUDITS PASS");
