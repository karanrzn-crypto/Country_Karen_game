/**
 * cli.ts — the diagnostics COMMAND (WBS-008041): load the committed GEO
 * artifacts (brotli blobs, manifest sha256-verified), generate the
 * diagnostics report and write it as a JSON file for the lab/build.
 *
 * Usage (from the repo root, Node >= 24 runs TS directly):
 *   node packages/tools/geo/src/cli.ts [outputPath] [--geo-dir <dir>]
 *
 * Default output: data/geo/reports/diagnostics.json
 *
 * Determinism: the report contains NO timestamps and NO environment
 * data — repeated runs over the same committed artifacts write the
 * byte-identical file (the acceptance's "3 of 3 repeated runs give
 * identical output"); the load path verifies every blob's sha256 against
 * the dataset manifest before it is measured.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateGeoDiagnostics, serializeGeoDiagnostics } from "./diagnostics.ts";
import { loadProvinceFeatures, loadTierSources } from "./loader.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const args = process.argv.slice(2);
const geoDirFlag = args.indexOf("--geo-dir");
const geoDir = geoDirFlag >= 0 ? args[geoDirFlag + 1]! : join(REPO_ROOT, "data", "geo");
// positional args = everything except the --geo-dir flag and its value
const positional = args.filter((_, i) => !(geoDirFlag >= 0 && (i === geoDirFlag || i === geoDirFlag + 1)));
const outputDir = positional[0] ?? join(geoDir, "reports", "diagnostics.json");

// ---- the committed sources ------------------------------------------------
const provinces = loadProvinceFeatures(geoDir);
const tiers = loadTierSources(geoDir);

// ---- generate + write -------------------------------------------------------
const report = generateGeoDiagnostics({ provinces, tiers });
const json = serializeGeoDiagnostics(report);
mkdirSync(dirname(outputDir), { recursive: true });
writeFileSync(outputDir, json, "utf8");
console.log(`geo-diagnostics: wrote ${outputDir} (${provinces.length} provinces, ${report.adjacency.edgeCount} adjacency edges)`);
