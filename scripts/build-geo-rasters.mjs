#!/usr/bin/env node
/**
 * scripts/build-geo-rasters.mjs — the terrain/land-cover raster pipeline
 * (P05 wave 8: WBS-008024/WBS-008025; the data-audit half of their
 * acceptance criteria runs in the Python stage and its results land in
 * the committed reports, while the hermetic repo tests re-lock the same
 * invariants).
 *
 * PROVENANCE (reconciliation commit, 2026-12-31): this entry script merges
 * the two surviving post-loss lines:
 *   - the resume-capable driver structure + the pinned-input verification
 *     with the CCI substitute-origin support from the wave-8 data-half
 *     recovery branch (recovery-datahalf-20261231), whose
 *     scripts/build-geo-rasters.py stage (committed alongside) is the code
 *     that actually produced the restored artifacts; and
 *   - the FROZEN-legend single-source-of-truth architecture of the original
 *     wave-8 script (v2 branch): the legend is IMPORTED from the TS constant
 *     (packages/sim-data/geo/src, LANDCOVER_LEGEND) and emitted in the
 *     committed legend.json format, and stage 2b re-emits names-disputed.json
 *     in the committed wave-8 format. The recovery branch's embedded
 *     reconstructed legend mapping is DISCARDED here — it diverged from the
 *     frozen TS constant (classes 6..14) and its tiles were superseded by the
 *     authentic wave-8 land-cover raster kept on the v2 branch.
 * KNOWN FOLLOW-UP: build-geo-rasters.py still emits its manifests in the
 * recovery-era schema (grid/encoding/resampling keys); the committed
 * manifests on this branch keep the original wave-8 schema that
 * validateRasterManifest locks. Aligning the Python manifest emission with
 * the committed schema is deferred until the CCI input is next re-fetched
 * (the alignment is untestable without it).
 *
 * Deterministic: no timestamps, no randomness, fixed key order. The
 * heavy raster stage (rasterio/netCDF4) lives in scripts/build-geo-rasters.py
 * — resume-capable at band and tile-row granularity.
 *
 *   1. verify the pinned raster inputs against the source register
 *      (LA-2026-006 ETOPO / LA-2026-007 CCI, incl. the substitute origin)
 *      BEFORE the long run;
 *   2. generate data/geo/landcover/legend.json from the FROZEN TS constant
 *      LANDCOVER_LEGEND (single source of truth — the Python stage reads
 *      the legend file, never redefines it);
 *  2b. regenerate data/geo/names-disputed.json (the dispute-note alias
 *      table, cross-locked against claims.json);
 *   3. run the Python stage (tiles + manifests + reports);
 *   4. re-lock the written artifacts with the package validators
 *      (validateLandCoverLegendFile + validateRasterManifest both kinds)
 *      plus the file-level byte audits.
 *
 * Usage: node scripts/build-geo-rasters.mjs [all|verify|legend|names|raster|audit]
 *        (raster mode forwards argv[3] to the Python stage: all|majority|raster)
 * Exit 0 = all audits pass; non-zero = first failure.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const GEO = path.join(REPO, "data", "geo");
const REGISTER = JSON.parse(fs.readFileSync(path.join(GEO, "source-register.json"), "utf8"));
const ROOT_MANIFEST = JSON.parse(fs.readFileSync(path.join(GEO, "manifest.json"), "utf8"));

const fail = (msg) => { console.error(`build-geo-rasters: ${msg}`); process.exit(1); };
const log = (msg) => console.log(msg);
const sha256Buf = (buf) => createHash("sha256").update(buf).digest("hex");
const sha256File = (p) => sha256Buf(fs.readFileSync(p));

// ---------------------------------------------------------------- stage 1 ----
function stage1() {
  log("== 1. pinned input verification ==");
  const rows = Object.fromEntries(REGISTER.audits.map((a) => [a.auditId, a]));
  const etopo = rows["LA-2026-006"];
  const cci = rows["LA-2026-007"];
  if (!etopo || !cci) fail("register is missing LA-2026-006/LA-2026-007");
  const etopoPath = path.join(GEO, "raw", "etopo", "ETOPO_2022_v1_30s_N90W180_surface.tif");
  if (!fs.existsSync(etopoPath)) fail(`missing pinned input ${etopoPath}`);
  const d1 = sha256File(etopoPath);
  if (d1 !== etopo.source.sha256) fail(`ETOPO sha256 mismatch: ${d1} != register pin`);
  log(`  ok LA-2026-006 ${etopo.source.dataset} (sha256 ${d1.slice(0, 12)}...)`);
  const cciPath = path.join(GEO, "raw", "cci", "land_cover_lccs_class_2020_v2_1_1.nc");
  if (!fs.existsSync(cciPath)) fail(`missing CCI substitute ${cciPath} (run extract_cci_substitute.py)`);
  const d2 = sha256File(cciPath);
  if (cci.substitute && d2 !== cci.substitute.sha256)
    fail(`CCI substitute sha256 mismatch: ${d2} != register pin ${cci.substitute.sha256}`);
  else if (!cci.substitute && d2 !== cci.source.sha256)
    fail(`CCI sha256 mismatch: ${d2} != register pin ${cci.source.sha256}`);
  log(`  ok LA-2026-007 ${cci.source.dataset} (substitute origin sha256 ${d2.slice(0, 12)}...)`);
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
async function stage2() {
  log("== 2. legend generation (from the TS constant) ==");
  const {
    LANDCOVER_LEGEND,
    LANDCOVER_LEGEND_VERSION,
    LANDCOVER_NO_DATA,
    LANDCOVER_COLOUR_TOKENS,
    CCI_LCCS_CLASS_UNIVERSE,
    validateLandCoverLegendFile,
  } = await import(path.join(REPO, "packages", "sim-data", "geo", "src", "index.ts"));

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
  fs.mkdirSync(path.join(GEO, "landcover"), { recursive: true });
  const legendText = JSON.stringify(legendDoc) + "\n";
  fs.writeFileSync(path.join(GEO, "landcover", "legend.json"), legendText);
  log(`  legend.json ${Buffer.byteLength(legendText)} B — ${legendAudit.classCount} classes, ${LANDCOVER_COLOUR_TOKENS.length} colour tokens, ${CCI_LCCS_CLASS_UNIVERSE.length}-value source universe covered exactly`);
}

// --------------------------------------------------------------- stage 2b ----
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
    const aliases = [];
    const used = [];
    for (const fld of FIELDS) {
      const v = p[fld];
      if (typeof v === "string" && v.length > 0 && v !== p.name) {
        aliases.push({ name: v, sourceField: fld });
        used.push(fld);
      }
    }
    if (aliases.length === 0)
      fail(`GEO-NAMES-NO-ALIAS: neId ${p.ne_id} has no sourced alias from the fixed NE field set`);
    rows.push({
      neId: p.ne_id,
      standardName: p.name,
      aliases,
      disputed: true,
      hatch: true,
      note: p.note,
      markerClass: "dispute-note",
      admin: p.admin,
      isoCode: p.iso_3166_2,
      source: {
        dataset: "ne_10m_admin_1_states_provinces",
        version: "5.1.2",
        neId: p.ne_id,
        fields: ["name", "note", ...used],
      },
      confidence: "documented",
    });
  }
  if (rows.length !== 9) fail(`dispute-note census is ${rows.length} rows, expected 9`);
  rows.sort((a, b) => a.neId - b.neId);
  const table = {
    type: "farmandeh/geo-names-disputed@1",
    policy: {
      interim: "AUTO-045 — standard international name + hatch pattern + note + the claims layer (interim)",
      finalPolicyOpen: {
        question: "OQ-004",
        status: "open — the final naming policy for contested areas is not decided; this table records source data rows only and decides no policy wording",
        decidedHere: false,
      },
      nameFieldRule: "standardName is the map source's own standard name (NE name); aliases are recorded verbatim from the fixed NE field set [name_alt, name_en, gn_name, gns_name, woe_name, name_fa], each with its evidence field — never hand-typed (D4 computed/sourced, never eyeballed)",
      hatchRule: "every row carries hatch=true — the AUTO-045 display hint implemented by the ART hatch patterns (WBS-009039); the flag is data, the pattern is ART's",
    },
    rows,
  };
  fs.writeFileSync(path.join(GEO, "names-disputed.json"), JSON.stringify(table) + "\n");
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
async function stage4() {
  log("== 4. audits ==");
  const {
    validateLandCoverLegendFile,
    validateRasterManifest,
  } = await import(path.join(REPO, "packages", "sim-data", "geo", "src", "index.ts"));

  // TS re-lock of the committed artifacts (the package validators)
  const writtenLegend = JSON.parse(fs.readFileSync(path.join(GEO, "landcover", "legend.json"), "utf8"));
  const legendRelock = validateLandCoverLegendFile(writtenLegend);
  if (!legendRelock.pass) fail(`committed legend.json fails the validator: ${JSON.stringify(legendRelock)}`);
  const terrManifest = JSON.parse(fs.readFileSync(path.join(GEO, "terrain", "manifest.json"), "utf8"));
  const lcManifest = JSON.parse(fs.readFileSync(path.join(GEO, "landcover", "manifest.json"), "utf8"));
  const terrRelock = validateRasterManifest(terrManifest, "elevation");
  const lcRelock = validateRasterManifest(lcManifest, "land-cover");
  if (!terrRelock.pass) fail(`terrain manifest fails the validator: ${JSON.stringify(terrRelock)}`);
  if (!lcRelock.pass) fail(`land-cover manifest fails the validator: ${JSON.stringify(lcRelock)}`);
  log(
    `  terrain manifest: ${terrRelock.tileCount} tiles, ${terrRelock.storedMB} MB (budget pass ${terrRelock.sizeBudgetPass}) — validator PASS`,
  );
  log(
    `  land-cover manifest: ${lcRelock.tileCount} tiles, ${lcRelock.storedMB} MB, census keys all listed — validator PASS`,
  );

  // file-level byte audits against both tile grids
  for (const prod of ["terrain", "landcover"]) {
    const m = JSON.parse(fs.readFileSync(path.join(GEO, prod, "manifest.json"), "utf8"));
    const tilesDir = path.join(GEO, prod, "tiles");
    if (!fs.existsSync(tilesDir)) fail(`${prod}: tiles directory missing (${tilesDir})`);
    const files = fs.readdirSync(tilesDir).filter((f) => f.endsWith(".bin"));
    if (files.length !== m.tiles.length) fail(`${prod}: ${files.length} tile files vs ${m.tiles.length} manifest rows`);
    let total = 0;
    for (const t of m.tiles) total += t.bytes;
    if (total !== m.totals.storedBytes) fail(`${prod}: re-added bytes ${total} != ${m.totals.storedBytes}`);
    // three deterministic fresh tile hashes (first / mid / last)
    for (const idx of [0, Math.floor(m.tiles.length / 2), m.tiles.length - 1]) {
      const t = m.tiles[idx];
      if (sha256File(path.join(GEO, prod, t.file)) !== t.sha256) fail(`${prod}/${t.id}: sha mismatch`);
    }
    log(`  ${prod}: ${m.tiles.length} tile files on disk, ${m.totals.storedMB} MB stored, byte audits OK (${m.type})`);
  }
  const names = JSON.parse(fs.readFileSync(path.join(GEO, "names-disputed.json"), "utf8"));
  if (names.rows.length !== 9 || names.policy.finalPolicyOpen.question !== "OQ-004") fail("names walk failed");
  log("  names re-walk: 9 rows, OQ-004 open");
  log("build-geo-rasters: ALL AUDITS PASS");
}

const mode = process.argv[2] || "all";
if (mode === "verify") { stage1(); }
else if (mode === "legend") { await stage2(); }
else if (mode === "names") { stage2b(); }
else if (mode === "raster") { stage1(); stage3(process.argv[3] || "all"); }
else if (mode === "audit") { await stage4(); }
else if (mode === "all") { stage1(); await stage2(); stage2b(); stage3("all"); await stage4(); }
else fail(`unknown mode ${mode}`);
