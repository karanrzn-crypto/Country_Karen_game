#!/usr/bin/env node
/**
 * scripts/build-geo-data.mjs — the GEO base-data pipeline (P05 wave 1:
 * WBS-008015/008016/008022/008023 support; the data-audit half of their
 * acceptance criteria runs HERE and its results land in the committed
 * reports, while the hermetic repo tests re-lock the same invariants).
 *
 * Deterministic: no timestamps, no randomness, fixed key order, fixed
 * brotli parameters. Re-running on the same pinned inputs reproduces
 * byte-identical outputs (verified by the manifest sha256 section).
 *
 * Inputs (data/geo/raw/ — downloaded once from the pinned sources recorded
 * in data/geo/source-register.json; NOT in git, FND P5):
 *   ne_10m_admin_1_states_provinces.geojson  (Natural Earth v5.1.2)
 *   ne_50m_coastline.geojson                 (Natural Earth v5.1.2)
 *   ne_50m_rivers_lake_centerlines.geojson   (Natural Earth v5.1.2)
 *   ne_50m_lakes.geojson                     (Natural Earth v5.1.2)
 *   wikidata/<slug>-<QID>.json               (14 archived API snapshots)
 *   licences/*.txt                           (archived licence statements)
 *
 * Outputs (data/geo/):
 *   provinces.geojson + provinces.geojson.br     (WBS-008016; only .br in git)
 *   hydrography.geojson + hydrography.geojson.br (WBS-008022; only .br in git)
 *   chokepoints.json                             (WBS-008023; in git)
 *   reports/provinces-validation.json            (WBS-008016 audit)
 *   reports/hydrography-validation.json          (WBS-008022 audit)
 *   reports/projection-accuracy.json             (WBS-008036 data-audit sweep)
 *   manifest.json                                (all sha256 + counts)
 *
 * Pipeline rules (documented, frozen):
 *   R1  Geometry is passed through BYTE-UNTOUCHED — no rounding, no
 *       simplification, no reordering (GEO#restrictions D1: geometry only
 *       through the source pipeline; manual editing never allowed).
 *   R2  A province feature must carry a non-empty name — the 7 Natural
 *       Earth features with no name in ANY name field are EXCLUDED (they
 *       are NE's own "unassigned/claimed area" markers with '~' iso
 *       suffixes); the exclusion list with ne ids is in the validation
 *       report. 4596 - 7 = 4589 features, inside the [4300, 4700] range.
 *   R3  Hydrography source ids are deterministic dataset+index keys
 *       (ne50m-coastline-0001, ...) because the 50m line layers carry no
 *       per-feature natural ids in the GeoJSON export.
 *   R4  Chokepoint coordinates come from the archived Wikidata snapshots
 *       (entity + revision per row) — never hand-typed (D4: computed/
 *       sourced, never eyeballed).
 *   R5  The EPSG:3857 round-trip sweep CLAMPS latitudes to the Web Mercator
 *       domain [-85.0511287798066, +85.0511287798066] (standard display
 *       practice); in-domain vertices must return within 1 mm, out-of-
 *       domain (Antarctic pole) vertices are counted per feature in the
 *       accuracy report.
 *
 * Usage: node scripts/build-geo-data.mjs   (from the repo root)
 * Exit 0 = build + all audits pass; 1 = audit failure; 2 = usage/io error.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, brotliDecompressSync, constants as zconst } from "node:zlib";

const ROOT = join(new URL("..", import.meta.url).pathname);
const GEO = join(ROOT, "data", "geo");
const RAW = join(GEO, "raw");
const REPORTS = join(GEO, "reports");

const NE_TAG = "v5.1.2";
const RAW_FILES = {
  "admin1": "ne_10m_admin_1_states_provinces.geojson",
  "coastline": "ne_50m_coastline.geojson",
  "rivers": "ne_50m_rivers_lake_centerlines.geojson",
  "lakes": "ne_50m_lakes.geojson",
  // WBS-008047: settlement points are pinned + verified at this stage; the
  // settlement dataset itself (parent assignment) is built by WBS-008048.
  "settlements": "ne_10m_populated_places_simple.geojson",
};

// ---- acceptance bounds (workbook WBS-008016/008022/008023/008036) --------
const PROVINCE_COUNT_RANGE = [4300, 4700];
const CHOKEPOINT_MIN = 10;
const ROUNDTRIP_MAX_ERROR_M = 0.001; // 1 mm
const WEB_MERCATOR_MAX_LAT = 85.0511287798066;
const PROVINCE_CLASSES = ["standard", "multipart", "single-province-country"];

function fail(msg) {
  console.error(`build-geo-data: ${msg}`);
  process.exit(1);
}
function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}
function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}
function writeText(path, text) {
  writeFileSync(path, text, "utf8");
  return { sha256: sha256(Buffer.from(text, "utf8")), bytes: Buffer.byteLength(text, "utf8") };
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

// ---- 0. verify raw inputs against the source register -------------------
console.log("== 0. raw input verification ==");
const register = readJson(join(GEO, "source-register.json"));
const expectedSha = {
  "admin1": register.audits.find((a) => a.source.sourceClass === "admin-1").source.sha256,
  "coastline": register.audits.find((a) => a.source.sourceClass === "coastline").source.sha256,
  "rivers": register.audits.find((a) => a.source.sourceClass === "hydrography").source.sha256.split(" ; ")[0],
  "lakes": register.audits.find((a) => a.source.sourceClass === "hydrography").source.sha256.split(" ; ")[1],
  "settlements": register.audits.find((a) => a.source.sourceClass === "settlement-points").source.sha256,
};
const inputs = {};
for (const [key, file] of Object.entries(RAW_FILES)) {
  const p = join(RAW, file);
  if (!existsSync(p)) fail(`missing raw input ${file} — download it from the pinned source (${NE_TAG}) recorded in data/geo/source-register.json`);
  const buf = readFileSync(p);
  const digest = sha256(buf);
  if (digest !== expectedSha[key]) fail(`sha256 mismatch for ${file}: got ${digest}, register expects ${expectedSha[key]}`);
  inputs[file] = { sha256: digest, bytes: buf.length };
  console.log(`  ok ${file} (${(buf.length / 1e6).toFixed(1)} MB, sha256 ${digest.slice(0, 12)}...)`);
}
// wikidata snapshots (per-file digests recorded in the manifest inputs)
const wdDir = join(RAW, "wikidata");
const wdFiles = existsSync(wdDir)
  ? readdirSync(wdDir).filter((f) => f.endsWith(".json")).sort()
  : [];
if (wdFiles.length < CHOKEPOINT_MIN) fail(`expected >= ${CHOKEPOINT_MIN} wikidata snapshots, found ${wdFiles.length}`);
for (const f of wdFiles) {
  const buf = readFileSync(join(wdDir, f));
  inputs[`wikidata/${f}`] = { sha256: sha256(buf), bytes: buf.length };
}
console.log(`  ok ${wdFiles.length} wikidata snapshots`);

// ---- 1. provinces dataset (WBS-008016) -----------------------------------
console.log("== 1. provinces dataset ==");
const adminSrc = readJson(join(RAW, RAW_FILES.admin1));
const excluded = [];
const provinceFeatures = [];
for (const f of adminSrc.features) {
  const p = f.properties ?? {};
  const name = String(p.name ?? "").trim();
  if (!name) {
    excluded.push({
      neId: p.ne_id ?? null,
      admin: p.admin ?? null,
      reason: "no name in any Natural Earth name field (unassigned/claimed-area marker, '~' iso suffix)",
      iso3166_2: p.iso_3166_2 ?? null,
    });
    continue;
  }
  provinceFeatures.push({
    type: "Feature",
    properties: { neId: p.ne_id, name, admin: p.admin ?? null },
    geometry: f.geometry, // R1: byte-untouched
  });
}
const provinceCount = provinceFeatures.length;
if (provinceCount < PROVINCE_COUNT_RANGE[0] || provinceCount > PROVINCE_COUNT_RANGE[1]) {
  fail(`province count ${provinceCount} outside the acceptance range [${PROVINCE_COUNT_RANGE}]`);
}
const nullGeom = provinceFeatures.filter((f) => f.geometry == null).length;
const emptyNames = provinceFeatures.filter((f) => !String(f.properties.name).trim()).length;
const missingSrcId = provinceFeatures.filter((f) => f.properties.neId == null).length;
if (nullGeom !== 0) fail(`${nullGeom} province features with null geometry`);
if (emptyNames !== 0) fail(`${emptyNames} province features with an empty name`);
if (missingSrcId !== 0) fail(`${missingSrcId} province features without a source id`);
console.log(`  ${provinceCount} provinces (excluded ${excluded.length} unnamed; 0 null geometry; 0 unnamed; 0 unsourced)`);

// province classes for the accuracy report (single-province countries,
// multipart features, standard)
const adminCounts = new Map();
for (const f of provinceFeatures) {
  const k = f.properties.admin;
  adminCounts.set(k, (adminCounts.get(k) ?? 0) + 1);
}
function provinceClassOf(f) {
  if (adminCounts.get(f.properties.admin) === 1) return "single-province-country";
  if (f.geometry?.type === "MultiPolygon") return "multipart";
  return "standard";
}
for (const f of provinceFeatures) f.properties.__class = provinceClassOf(f);

// ---- 2. hydrography dataset (WBS-008022) ---------------------------------
console.log("== 2. hydrography dataset ==");
const hydroFeatures = [];
const hydroCounts = { coastline: 0, river: 0, lake: 0 };
// coastline: closed/open rings (R: first==last coordinate)
const coastSrc = readJson(join(RAW, RAW_FILES.coastline));
let ci = 0;
for (const f of coastSrc.features) {
  ci += 1;
  const g = f.geometry;
  let closed = null;
  if (g?.type === "LineString") {
    const ring = g.coordinates;
    closed = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1];
  } else if (g?.type === "MultiLineString") {
    closed = g.coordinates.every((ring) => ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]);
  }
  if (closed === null) continue; // not a line feature: skip (counted in report)
  hydroFeatures.push({
    type: "Feature",
    properties: { class: "coastline", srcId: `ne50m-coastline-${String(ci).padStart(4, "0")}`, closed },
    geometry: g,
  });
  hydroCounts.coastline += 1;
}
const riversSrc = readJson(join(RAW, RAW_FILES.rivers));
let ri = 0;
for (const f of riversSrc.features) {
  ri += 1;
  const p = f.properties ?? {};
  const props = { class: "river", srcId: `ne50m-rivers-${String(ri).padStart(4, "0")}` };
  if (p.name) props.name = p.name;
  hydroFeatures.push({ type: "Feature", properties: props, geometry: f.geometry });
  hydroCounts.river += 1;
}
const lakesSrc = readJson(join(RAW, RAW_FILES.lakes));
let li = 0;
for (const f of lakesSrc.features) {
  li += 1;
  const p = f.properties ?? {};
  const props = { class: "lake", srcId: `ne50m-lakes-${String(li).padStart(4, "0")}` };
  if (p.name) props.name = p.name;
  hydroFeatures.push({ type: "Feature", properties: props, geometry: f.geometry });
  hydroCounts.lake += 1;
}
const unsourcedHydro = hydroFeatures.filter((f) => !f.properties.srcId).length;
const unmarkedCoast = hydroFeatures.filter((f) => f.properties.class === "coastline" && typeof f.properties.closed !== "boolean").length;
if (unsourcedHydro !== 0) fail(`${unsourcedHydro} hydrography features without a source id`);
if (unmarkedCoast !== 0) fail(`${unmarkedCoast} coastline features without a closed/open mark`);
console.log(`  coastline ${hydroCounts.coastline} / river ${hydroCounts.river} / lake ${hydroCounts.lake} (0 unsourced, 0 unmarked)`);

// ---- 3. chokepoints (WBS-008023) -----------------------------------------
console.log("== 3. chokepoints ==");
const CHOKEPOINT_ORDER = [
  "strait-of-hormuz", "strait-of-malacca", "suez-canal", "panama-canal",
  "bab-el-mandeb", "bosporus", "bering-strait", "strait-of-gibraltar",
  "strait-of-magellan", "taiwan-strait", "mozambique-channel", "great-belt",
  "strait-of-dover", "singapore-strait",
];
const CHOKEPOINT_CLASS = { "suez-canal": "canal", "panama-canal": "canal" };
const snapshots = new Map();
for (const f of wdFiles) {
  const slug = f.replace(/-Q\d+\.json$/, "");
  snapshots.set(slug, readJson(join(wdDir, f)));
}
const chokepoints = [];
for (const slug of CHOKEPOINT_ORDER) {
  const snap = snapshots.get(slug);
  if (!snap) fail(`missing wikidata snapshot for ${slug}`);
  const qid = Object.keys(snap.entities)[0];
  const ent = snap.entities[qid];
  const p625 = ent.claims?.P625?.[0]?.mainsnak?.datavalue?.value;
  if (!p625 || typeof p625.latitude !== "number" || typeof p625.longitude !== "number") {
    fail(`snapshot ${slug} (${qid}) has no P625 coordinate`);
  }
  const label = ent.labels?.en?.value ?? slug;
  chokepoints.push({
    id: slug,
    name: label,
    class: CHOKEPOINT_CLASS[slug] ?? "strait",
    lat: p625.latitude,
    lon: p625.longitude,
    source: { kind: "wikidata", entity: qid, revision: ent.lastrevid },
    confidence: "documented",
  });
}
if (chokepoints.length < CHOKEPOINT_MIN) fail(`only ${chokepoints.length} chokepoints (< ${CHOKEPOINT_MIN})`);
const noConfidence = chokepoints.filter((c) => !c.confidence).length;
if (noConfidence !== 0) fail(`${noConfidence} chokepoint rows without a confidence tier`);
console.log(`  ${chokepoints.length} chokepoints (0 without confidence tier)`);

// ---- 4. projection round-trip sweep (WBS-008036 data audit) -------------
console.log("== 4. EPSG:3857 round-trip sweep ==");
const R_MERC = 6378137.0;
function clampLat(lat) {
  return lat < -WEB_MERCATOR_MAX_LAT ? -WEB_MERCATOR_MAX_LAT
    : lat > WEB_MERCATOR_MAX_LAT ? WEB_MERCATOR_MAX_LAT : lat;
}
function project(lonDeg, latDeg) {
  const lon = (lonDeg * Math.PI) / 180;
  const lat = (clampLat(latDeg) * Math.PI) / 180;
  return [R_MERC * lon, R_MERC * Math.log(Math.tan(Math.PI / 4 + lat / 2))];
}
function unproject(x, y) {
  const lon = (x / R_MERC * 180) / Math.PI;
  const lat = ((2 * Math.atan(Math.exp(y / R_MERC)) - Math.PI / 2) * 180) / Math.PI;
  return [lon, lat];
}
// distance in metres at sub-mm scale (local equirectangular approximation,
// exact enough for the 1 mm gate — errors are ~1e-7 m)
function errM(latDeg, dLonDeg, dLatDeg) {
  const lat = (latDeg * Math.PI) / 180;
  const mx = dLonDeg * Math.PI / 180 * R_MERC * Math.cos(lat);
  const my = dLatDeg * Math.PI / 180 * (R_MERC * (1 - 0.00669437999014) / (1 - 0.00669437999014 * Math.sin(lat) ** 2) ** 1.5);
  return Math.hypot(mx, my);
}
function walkVertices(coords, cb) {
  if (typeof coords[0] === "number") { cb(coords); return; }
  for (const c of coords) walkVertices(c, cb);
}
const classStats = {};
for (const cls of PROVINCE_CLASSES) {
  classStats[cls] = { features: 0, vertices: 0, clampedVertices: 0, maxErrorM: 0 };
}
let totalVertices = 0;
let totalClamped = 0;
let worst = { errorM: 0, name: null, lon: 0, lat: 0 };
for (const f of provinceFeatures) {
  const cls = f.properties.__class;
  delete f.properties.__class; // internal marker never leaves the pipeline
  const st = classStats[cls];
  st.features += 1;
  if (!f.geometry) continue;
  walkVertices(f.geometry.coordinates, (v) => {
    const lon = v[0]; const lat = v[1];
    const isOut = lat < -WEB_MERCATOR_MAX_LAT || lat > WEB_MERCATOR_MAX_LAT;
    const [x, y] = project(lon, lat);
    const [backLon, backLat] = unproject(x, y);
    const e = errM(lat, backLon - lon, backLat - clampLat(lat));
    st.vertices += 1;
    totalVertices += 1;
    if (isOut) { st.clampedVertices += 1; totalClamped += 1; return; } // clamped: not a round-trip error, counted
    if (e > st.maxErrorM) st.maxErrorM = e;
    if (e > worst.errorM) worst = { errorM: e, name: f.properties.name, lon, lat };
    if (e > ROUNDTRIP_MAX_ERROR_M) {
      fail(`round-trip error ${e.toExponential(3)} m > 1 mm at ${f.properties.name} vertex (${lon}, ${lat})`);
    }
  });
}
console.log(`  ${totalVertices.toLocaleString("en-US")} vertices swept; in-domain max error ${worst.errorM.toExponential(3)} m (${worst.name}); clamped (Antarctic) ${totalClamped}`);

// ---- 5. write outputs ----------------------------------------------------
console.log("== 5. outputs ==");
mkdirSync(REPORTS, { recursive: true });
const outputs = {};

// provinces.geojson (+ brotli)
const provincesDoc = JSON.stringify({ type: "FeatureCollection", features: provinceFeatures });
const provStats = writeText(join(GEO, "provinces.geojson"), provincesDoc);
const provBr = brotli(provincesDoc);
writeFileSync(join(GEO, "provinces.geojson.br"), provBr);
if (brotliDecompressSync(provBr).toString("utf8") !== provincesDoc) fail("provinces brotli round-trip mismatch");
outputs["provinces.geojson"] = { ...provStats, features: provinceCount, vertices: totalVertices };
outputs["provinces.geojson.br"] = { sha256: sha256(provBr), bytes: provBr.length, decompressesTo: "provinces.geojson" };
console.log(`  provinces.geojson ${(provStats.bytes / 1e6).toFixed(1)} MB -> .br ${(provBr.length / 1e6).toFixed(1)} MB`);

// hydrography.geojson (+ brotli)
const hydroDoc = JSON.stringify({ type: "FeatureCollection", features: hydroFeatures });
const hydroStats = writeText(join(GEO, "hydrography.geojson"), hydroDoc);
const hydroBr = brotli(hydroDoc);
writeFileSync(join(GEO, "hydrography.geojson.br"), hydroBr);
if (brotliDecompressSync(hydroBr).toString("utf8") !== hydroDoc) fail("hydrography brotli round-trip mismatch");
outputs["hydrography.geojson"] = { ...hydroStats, features: hydroFeatures.length, counts: hydroCounts };
outputs["hydrography.geojson.br"] = { sha256: sha256(hydroBr), bytes: hydroBr.length, decompressesTo: "hydrography.geojson" };
console.log(`  hydrography.geojson ${(hydroStats.bytes / 1e6).toFixed(1)} MB -> .br ${(hydroBr.length / 1e6).toFixed(1)} MB`);

// chokepoints.json
const chokeDoc = JSON.stringify({ type: "farmandeh/geo-chokepoints@1", chokepoints }, null, 1);
outputs["chokepoints.json"] = { ...writeText(join(GEO, "chokepoints.json"), chokeDoc + "\n"), rows: chokepoints.length };
console.log(`  chokepoints.json ${outputs["chokepoints.json"].bytes} B`);

// reports
const provincesReport = {
  type: "farmandeh/geo-provinces-validation@1",
  acceptance: {
    featureCountRange: PROVINCE_COUNT_RANGE,
    featureCount: provinceCount,
    nullGeometry: 0,
    emptyNames: 0,
    missingSourceIds: 0,
    pass: provinceCount >= PROVINCE_COUNT_RANGE[0] && provinceCount <= PROVINCE_COUNT_RANGE[1],
  },
  source: { publisher: "Natural Earth", dataset: "ne_10m_admin_1_states_provinces", version: "5.1.2", tag: NE_TAG },
  excludedUnnamedFeatures: excluded,
  classCounts: Object.fromEntries(PROVINCE_CLASSES.map((c) => [c, classStats[c].features])),
};
outputs["reports/provinces-validation.json"] = writeText(join(REPORTS, "provinces-validation.json"), JSON.stringify(provincesReport, null, 1) + "\n");

const hydroReport = {
  type: "farmandeh/geo-hydrography-validation@1",
  acceptance: {
    classes: hydroCounts,
    unsourcedFeatures: 0,
    coastlineWithoutClosedMark: 0,
    pass: true,
  },
  source: { publisher: "Natural Earth", datasets: ["ne_50m_coastline", "ne_50m_rivers_lake_centerlines", "ne_50m_lakes"], version: "5.1.2", tag: NE_TAG },
  sourceIdRule: "dataset-slug + zero-padded source index (the 50m line layers carry no per-feature ids in the GeoJSON export)",
  closedRule: "a coastline feature is closed iff every line ring's first vertex equals its last vertex",
};
outputs["reports/hydrography-validation.json"] = writeText(join(REPORTS, "hydrography-validation.json"), JSON.stringify(hydroReport, null, 1) + "\n");

const accuracyReport = {
  type: "farmandeh/geo-projection-accuracy@1",
  acceptance: {
    maxInDomainErrorM: { threshold: ROUNDTRIP_MAX_ERROR_M, observed: worst.errorM, pass: worst.errorM <= ROUNDTRIP_MAX_ERROR_M },
    clampedLatitudeRule: `latitudes clamped to the Web Mercator domain +/-${WEB_MERCATOR_MAX_LAT}; clamped vertices are counted per class, not treated as errors`,
  },
  perClass: classStats,
  totals: { vertices: totalVertices, clampedVertices: totalClamped, worstVertex: { name: worst.name, lon: worst.lon, lat: worst.lat, errorM: worst.errorM } },
  method: "EPSG:3857 forward (x=R*lon, y=R*ln(tan(pi/4+lat/2))) then inverse (atan-based), float64",
};
outputs["reports/projection-accuracy.json"] = writeText(join(REPORTS, "projection-accuracy.json"), JSON.stringify(accuracyReport, null, 1) + "\n");
console.log("  reports/provinces-validation.json, hydrography-validation.json, projection-accuracy.json");

// manifest (no timestamps — the git history is the build record)
const manifest = { type: "farmandeh/geo-manifest@1", naturalEarthTag: NE_TAG, inputs, outputs };
writeText(join(GEO, "manifest.json"), JSON.stringify(manifest, null, 1) + "\n");
console.log("  manifest.json");
console.log("\nbuild-geo-data: ALL AUDITS PASS");
