#!/usr/bin/env node
/**
 * scripts/relock-geo-rasters.mjs — stage 4 of the raster pipeline on its own
 * (P05 wave 8). When the tiles/manifests/reports are already materialised
 * (the build finished in an earlier run), re-running the whole Python stage
 * only to reach the TS re-lock wastes ~15 minutes and RAM. This entry runs
 * exactly the stage-4 block of scripts/build-geo-rasters.mjs: legend
 * validation + both manifest validators over the committed artifacts.
 *
 * Usage: node scripts/relock-geo-rasters.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  validateLandCoverLegendFile,
  validateRasterManifest,
} from "../packages/sim-data/geo/src/index.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const GEO = join(HERE, "..", "data", "geo");

function fail(msg) {
  console.error(`relock-geo-rasters: ${msg}`);
  process.exit(1);
}

const legend = JSON.parse(readFileSync(join(GEO, "landcover", "legend.json"), "utf8"));
const legendRelock = validateLandCoverLegendFile(legend);
if (!legendRelock.pass) fail(`committed legend.json fails the validator: ${JSON.stringify(legendRelock)}`);
const terrManifest = JSON.parse(readFileSync(join(GEO, "terrain", "manifest.json"), "utf8"));
const lcManifest = JSON.parse(readFileSync(join(GEO, "landcover", "manifest.json"), "utf8"));
const terrRelock = validateRasterManifest(terrManifest, "elevation");
const lcRelock = validateRasterManifest(lcManifest, "land-cover");
if (!terrRelock.pass) fail(`terrain manifest fails the validator: ${JSON.stringify(terrRelock)}`);
if (!lcRelock.pass) fail(`land-cover manifest fails the validator: ${JSON.stringify(lcRelock)}`);
console.log(`  legend: ${legendRelock.classCount} classes — validator PASS`);
console.log(`  terrain manifest: ${terrRelock.tileCount} tiles, ${terrRelock.storedMB} MB (budget pass ${terrRelock.sizeBudgetPass}) — validator PASS`);
console.log(`  land-cover manifest: ${lcRelock.tileCount} tiles, ${lcRelock.storedMB} MB, census keys all listed — validator PASS`);
console.log("relock-geo-rasters: ALL AUDITS PASS");
