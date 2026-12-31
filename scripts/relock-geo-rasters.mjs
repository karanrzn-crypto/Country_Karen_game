#!/usr/bin/env node
// relock-geo-rasters.mjs — deterministic re-lock of the wave-8 raster JSON
// artifacts WITHOUT re-running the heavy raster work:
//   * data/geo/landcover/legend.json        (from the frozen constant)
//   * data/geo/names-disputed.json          (from the pinned NE blob + claims)
//   * data/geo/terrain/manifest.json        (re-emitted from the tile files)
//   * data/geo/landcover/manifest.json      (re-emitted from the tile files)
// A clean re-run must leave every file byte-identical (R8 reproducibility).
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GEO = path.join(REPO, "data", "geo");

const before = {};
for (const rel of ["landcover/legend.json", "names-disputed.json",
  "terrain/manifest.json", "landcover/manifest.json"]) {
  before[rel] = fs.existsSync(path.join(GEO, rel)) ? fs.readFileSync(path.join(GEO, rel)) : null;
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: "inherit", cwd: REPO });
  if (r.status !== 0) { console.error(`relock-geo-rasters: ${cmd} ${args} failed`); process.exit(1); }
}

run("node", [path.join(REPO, "scripts", "build-geo-rasters.mjs"), "legend"]);
run("node", [path.join(REPO, "scripts", "build-geo-rasters.mjs"), "names"]);
run("python3", [path.join(REPO, "scripts", "build-geo-rasters.py"), "relock"]);

let stable = true;
for (const rel of Object.keys(before)) {
  const after = fs.readFileSync(path.join(GEO, rel));
  if (before[rel] !== null && !before[rel].equals(after)) {
    console.error(`relock-geo-rasters: ${rel} is NOT byte-stable`);
    stable = false;
  }
}
if (!stable) process.exit(1);
console.log("relock-geo-rasters: all four JSON artifacts byte-identical on the re-lock");
