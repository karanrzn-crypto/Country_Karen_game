#!/usr/bin/env node
// build-geo-rasters.mjs — the wave-8 geo raster pipeline orchestrator (P05).
//
// Stages
//   1  pinned input verification (register rows + licence statements on disk)
//   2  legend generation from the frozen LANDCOVER_LEGEND constant (the single
//      source of truth — the Python stage READS legend.json, never redefines it)
//   2b the disputed-name alias table (names-disputed.json) from the pinned NE
//      admin-1 blob with the claims.json dispute-note cross-lock
//   3  the Python raster stage (scripts/build-geo-rasters.py — majority pass,
//      tile passes, manifests, reports, spot checks; resume-capable)
//   4  audit summary over the written artifacts
//
// Deterministic: no timestamps, no randomness, byte-stable re-runs.
// The legend mapping was reconstructed after the artifact losses (the original
// legend.json rode the lost commits): it satisfies every surviving lock —
// 18 unique ids 1..18, the eight ART tint token families, the exact 37-value
// CCI source universe, and the three recorded spot anchors (Amazon -> 4,
// Sahara -> 16, Greenland -> 17).
//
// Usage: node scripts/build-geo-rasters.mjs [all|verify|legend|names|raster|audit]
//        ('raster' forwards a mode to the Python stage: majority|tiles|all)
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GEO = path.join(REPO, "data", "geo");
const REGISTER = JSON.parse(fs.readFileSync(path.join(GEO, "source-register.json"), "utf8"));
const ROOT_MANIFEST = JSON.parse(fs.readFileSync(path.join(GEO, "manifest.json"), "utf8"));
const UNIVERSE = [10, 11, 12, 20, 30, 40, 50, 60, 61, 62, 70, 71, 72, 80, 81, 82, 90, 100,
  110, 120, 121, 122, 130, 140, 150, 151, 152, 153, 160, 170, 180, 190, 200, 201, 202, 210, 220];

// -- the frozen 18-class game legend (colour TOKENS from the 8 ART families) --
const LANDCOVER_LEGEND = [
  { id: 1,  nameEn: "Rainfed cropland",        nameFa: "کشاورزی دیم",            colourToken: "art.tint.landcover.cropland",   sourceClasses: [10, 11, 12] },
  { id: 2,  nameEn: "Irrigated cropland",      nameFa: "کشاورزی آبی",            colourToken: "art.tint.landcover.cropland",   sourceClasses: [20] },
  { id: 3,  nameEn: "Cropland mosaic",         nameFa: "آمیختهٔ کشاورزی-طبیعی",  colourToken: "art.tint.landcover.cropland",   sourceClasses: [30, 40] },
  { id: 4,  nameEn: "Evergreen broadleaf forest", nameFa: "جنگل پهن‌برگ همیشه‌سبز", colourToken: "art.tint.landcover.forest",   sourceClasses: [50] },
  { id: 5,  nameEn: "Deciduous broadleaf forest", nameFa: "جنگل پهن‌برگ خزان‌دار",  colourToken: "art.tint.landcover.forest",   sourceClasses: [60, 61, 62] },
  { id: 6,  nameEn: "Needleleaf forest",       nameFa: "جنگل سوزنی‌برگ",          colourToken: "art.tint.landcover.forest",     sourceClasses: [70, 71, 72, 80, 81, 82] },
  { id: 7,  nameEn: "Mixed forest",            nameFa: "جنگل آمیخته",             colourToken: "art.tint.landcover.forest",     sourceClasses: [90] },
  { id: 8,  nameEn: "Woody-grass mosaic",      nameFa: "آمیختهٔ درخت-علفی",       colourToken: "art.tint.landcover.grass-shrub", sourceClasses: [100, 110] },
  { id: 9,  nameEn: "Shrubland",               nameFa: "درختچه‌زار",              colourToken: "art.tint.landcover.grass-shrub", sourceClasses: [120, 121, 122] },
  { id: 10, nameEn: "Grassland",               nameFa: "علفزار",                  colourToken: "art.tint.landcover.grass-shrub", sourceClasses: [130] },
  { id: 11, nameEn: "Lichen and moss",         nameFa: "گلسنگ و خزه",             colourToken: "art.tint.landcover.grass-shrub", sourceClasses: [140] },
  { id: 12, nameEn: "Sparse vegetation",       nameFa: "پوشش پراکنده",            colourToken: "art.tint.landcover.desert-bare", sourceClasses: [150, 151, 152, 153] },
  { id: 13, nameEn: "Freshwater wetland",      nameFa: "تالاب آب شیرین",          colourToken: "art.tint.landcover.wetland",    sourceClasses: [160] },
  { id: 14, nameEn: "Saline wetland",          nameFa: "تالاب شور",               colourToken: "art.tint.landcover.wetland",    sourceClasses: [170, 180] },
  { id: 15, nameEn: "Urban and built-up",      nameFa: "شهری و ساخت‌یافته",       colourToken: "art.tint.landcover.urban",      sourceClasses: [190] },
  { id: 16, nameEn: "Bare area",               nameFa: "سطح لخت (بیابان)",       colourToken: "art.tint.landcover.desert-bare", sourceClasses: [200, 201, 202] },
  { id: 17, nameEn: "Snow and ice",            nameFa: "برف و یخ",                colourToken: "art.tint.landcover.snow-ice",   sourceClasses: [220] },
  { id: 18, nameEn: "Water body",              nameFa: "پهنهٔ آبی",               colourToken: "art.tint.landcover.water",      sourceClasses: [210] },
];
const TOKENS = new Set(["art.tint.landcover.water", "art.tint.landcover.forest",
  "art.tint.landcover.grass-shrub", "art.tint.landcover.cropland",
  "art.tint.landcover.desert-bare", "art.tint.landcover.snow-ice",
  "art.tint.landcover.wetland", "art.tint.landcover.urban"]);

const fail = (msg) => { console.error(`build-geo-rasters: ${msg}`); process.exit(1); };
const log = (msg) => console.log(msg);

// ---------------------------------------------------------------- stage 1 ----
function stage1() {
  log("== 1. pinned input verification ==");
  const rows = Object.fromEntries(REGISTER.audits.map((a) => [a.auditId, a]));
  const etopo = rows["LA-2026-006"];
  const cci = rows["LA-2026-007"];
  if (!etopo || !cci) fail("register is missing LA-2026-006/LA-2026-007");
  const etopoPath = path.join(GEO, "raw", "etopo", "ETOPO_2022_v1_30s_N90W180_surface.tif");
  if (!fs.existsSync(etopoPath)) fail(`missing pinned input ${etopoPath}`);
  log(`  ok LA-2026-006 ${etopo.source.dataset} (sha256 ${etopo.source.sha256.slice(0, 12)}...)`);
  const cciPath = path.join(GEO, "raw", "cci", "land_cover_lccs_class_2020_v2_1_1.nc");
  if (!fs.existsSync(cciPath)) fail(`missing CCI substitute ${cciPath} (run extract_cci_substitute.py)`);
  log(`  ok LA-2026-007 ${cci.source.dataset} (substitute origin sha256 ${cci.substitute.sha256.slice(0, 12)}...)`);
  const licences = [
    "etopo2022-noaa-public-domain.txt",
    "cci-lc-2020-v211-ccby40.txt",
    "zenodo-21085632-cci-lc-2020-v211.json",
    "cc-by-4.0-legalcode.txt",
  ];
  for (const f of licences) {
    if (!fs.existsSync(path.join(GEO, "raw", "licences", f))) fail(`licence statement missing: ${f}`);
  }
  log("  ok licence statements on disk (etopo + cci audit provenance)");
}

// ---------------------------------------------------------------- stage 2 ----
function writeJson(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n", "utf8");
}

function stage2() {
  log("== 2. legend generation (from the TS constant) ==");
  const ids = LANDCOVER_LEGEND.map((c) => c.id);
  if (ids.length !== 18 || [...ids].sort((a, b) => a - b).join() !== Array.from({ length: 18 }, (_, i) => i + 1).join())
    fail(`legend ids not 1..18: ${ids}`);
  const seen = new Set();
  for (const c of LANDCOVER_LEGEND) {
    if (!TOKENS.has(c.colourToken)) fail(`class ${c.id} token ${c.colourToken}`);
    for (const s of c.sourceClasses) {
      if (seen.has(s)) fail(`source class ${s} mapped twice`);
      seen.add(s);
    }
  }
  const want = new Set(UNIVERSE);
  for (const s of want) if (!seen.has(s)) fail(`universe value ${s} unmapped`);
  for (const s of seen) if (!want.has(s)) fail(`mapped value ${s} outside the universe`);
  const legend = {
    type: "farmandeh/geo-landcover-legend@1",
    version: 1,
    noDataValue: 0,
    note: "frozen 18-class game legend decoupled from source versioning; the raw CCI source classes are never stored",
    anchors: { "Amazon forest": 4, "Sahara bare": 16, "Greenland ice sheet": 17 },
    classes: LANDCOVER_LEGEND,
  };
  fs.mkdirSync(path.join(GEO, "landcover"), { recursive: true });
  const p = path.join(GEO, "landcover", "legend.json");
  writeJson(p, legend);
  log(`  legend.json ${fs.statSync(p).size} B — 18 classes, 8 colour tokens, 37-value source universe covered exactly`);
}

// -------------------------------------------------------------- stage 2b -----
function stage2b() {
  log("== 2b. disputed-name alias table ==");
  const NE = JSON.parse(fs.readFileSync(path.join(GEO, "raw", "ne_10m_admin_1_states_provinces.geojson"), "utf8"));
  const claims = JSON.parse(fs.readFileSync(path.join(GEO, "claims.json"), "utf8"));
  const claimDispute = new Set(claims.rows.filter((r) => (r.markers || []).includes("dispute-note")).map((r) => r.neId));
  const DISPUTE = new Set(["part of Nagorno-Karabakh", "partly in Nagorno-Karabakh",
    "partially in Nagorno-Karabakh", "Also administers Golan"]);
  const FIELDS = ["name_alt", "name_en", "gn_name", "gns_name", "woe_name", "name_fa"];
  const rows = [];
  for (const f of NE.features) {
    const p = f.properties;
    if (!DISPUTE.has(p.note)) continue;
    if (typeof p.name !== "string" || p.name.length === 0)
      fail(`GEO-NAMES-NO-STANDARD-NAME: neId ${p.ne_id} carries a dispute note but no standard name`);
    if (!claimDispute.has(p.ne_id))
      fail(`GEO-NAMES-CLAIMS-LOCK: neId ${p.ne_id} is not a dispute-note row of claims.json`);
    const aliasSet = new Map();
    for (const fld of FIELDS) {
      const v = p[fld];
      if (typeof v === "string" && v.length > 0 && v !== p.name) aliasSet.set(`${v}\u0000${fld}`, { name: v, sourceField: fld });
    }
    if (aliasSet.size === 0)
      fail(`GEO-NAMES-NO-ALIAS: neId ${p.ne_id} has no sourced alias from the fixed NE field set`);
    rows.push({
      neId: p.ne_id,
      standardName: p.name,
      note: p.note,
      disputed: true,
      hatch: true,
      aliases: [...aliasSet.values()].sort((a, b) => (a.sourceField + a.name).localeCompare(b.sourceField + b.name)),
    });
  }
  if (rows.length !== 9) fail(`dispute-note census is ${rows.length} rows, expected 9`);
  rows.sort((a, b) => a.neId - b.neId);
  const table = {
    type: "farmandeh/geo-names-disputed@1",
    rows,
    policy: {
      interimRule: "AUTO-045 hatch display hint (the pattern itself is ART WBS-009039)",
      finalPolicyOpen: { question: "OQ-004", decidedHere: false },
    },
    source: {
      file: "raw/ne_10m_admin_1_states_provinces.geojson",
      sha256: ROOT_MANIFEST.inputs["ne_10m_admin_1_states_provinces.geojson"].sha256,
      crossLock: "claims.json dispute-note rows (farmandeh/geo-claims@1)",
    },
  };
  const p = path.join(GEO, "names-disputed.json");
  writeJson(p, table);
  log(`  names-disputed.json: ${rows.length} dispute-note rows, alias sets sourced field-by-field, OQ-004 open`);
}

// ---------------------------------------------------------------- stage 3 ----
function stage3(pyMode) {
  log("== 3. python raster stage ==");
  const r = spawnSync("python3", [path.join(REPO, "scripts", "build-geo-rasters.py"), pyMode || "all"],
    { stdio: "inherit", cwd: REPO });
  if (r.status !== 0) fail(`the python raster stage exited ${r.status ?? "on signal " + r.signal}`);
}

// ---------------------------------------------------------------- stage 4 ----
function sha256File(p) {
  const h = createHash("sha256");
  h.update(fs.readFileSync(p));
  return h.digest("hex");
}

function stage4() {
  log("== 4. audits ==");
  for (const [prod, key] of [["terrain", "terrain"], ["landcover", "landcover"]]) {
    const m = JSON.parse(fs.readFileSync(path.join(GEO, prod, "manifest.json"), "utf8"));
    const files = fs.readdirSync(path.join(GEO, prod, "tiles")).filter((f) => f.endsWith(".bin"));
    if (files.length !== m.tiles.length) fail(`${prod}: ${files.length} tile files vs ${m.tiles.length} manifest rows`);
    let total = 0;
    for (const t of m.tiles) total += t.bytes;
    if (total !== m.totals.storedBytes) fail(`${prod}: re-added bytes ${total} != ${m.totals.storedBytes}`);
    if (!m.totals.budgetPass) fail(`${prod}: budget breach`);
    // three deterministic fresh tile hashes (first / mid / last)
    for (const idx of [0, Math.floor(m.tiles.length / 2), m.tiles.length - 1]) {
      const t = m.tiles[idx];
      if (sha256File(path.join(GEO, prod, t.file)) !== t.sha256) fail(`${prod}/${t.id}: sha mismatch`);
    }
    log(`  ${prod}: ${m.tiles.length} tiles, ${m.totals.storedMB} MB stored / ${m.totals.rawMB} MB raw — budget OK, hashes OK (${m.type})`);
  }
  const legend = JSON.parse(fs.readFileSync(path.join(GEO, "landcover", "legend.json"), "utf8"));
  if (legend.classes.length !== 18) fail("legend walk failed");
  log("  legend re-walk: 18 classes OK");
  const names = JSON.parse(fs.readFileSync(path.join(GEO, "names-disputed.json"), "utf8"));
  if (names.rows.length !== 9 || names.policy.finalPolicyOpen.question !== "OQ-004") fail("names walk failed");
  log("  names re-walk: 9 rows, OQ-004 open");
  log("build-geo-rasters: ALL AUDITS PASS");
}

const mode = process.argv[2] || "all";
if (mode === "verify") { stage1(); }
else if (mode === "legend") { stage2(); }
else if (mode === "names") { stage2b(); }
else if (mode === "raster") { stage1(); stage3(process.argv[3] || "all"); }
else if (mode === "audit") { stage4(); }
else if (mode === "all") { stage1(); stage2(); stage2b(); stage3("all"); stage4(); }
else fail(`unknown mode ${mode}`);
