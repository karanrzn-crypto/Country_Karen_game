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
 *   ne_10m_populated_places_simple.geojson   (Natural Earth v5.1.2, WBS-008047)
 *
 * Outputs (data/geo/):
 *   provinces.geojson + provinces.geojson.br     (WBS-008016; only .br in git)
 *   hydrography.geojson + hydrography.geojson.br (WBS-008022; only .br in git)
 *   chokepoints.json                             (WBS-008023; in git)
 *   settlements.geojson + settlements.geojson.br (WBS-008048; only .br in git)
 *   borders.geojson + borders.geojson.br       (WBS-008027; only .br in git)
 *   claims.json                                 (WBS-008027; in git)
 *   names-disputed.json                         (WBS-008028; in git)
 *   reports/provinces-validation.json            (WBS-008016 audit)
 *   reports/hydrography-validation.json          (WBS-008022 audit)
 *   reports/settlements-validation.json          (WBS-008048 audit)
 *   reports/borders-validation.json              (WBS-008027 audit + gap ledger)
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
 *   R6  Settlement parents are assigned ONLY by the point-in-province
 *       query of the WBS-008050 spatial index over the committed provinces
 *       (provinceId = neId, the stable source identity). Points resolving
 *       no parent (offshore/outline points) are EXCLUDED from the dataset
 *       with a per-row ledger in the validation report — the at-sea
 *       nearest-province fallback is out of scope (WBS-008050 boundary) and
 *       a parentless row would violate the 0-without-parent acceptance.
 *       The whole kept batch must pass the WBS-008049 record validator
 *       (exactly-one parent, known province ids) before it is written.
 *   R7  Country border polygons (WBS-008027) are DERIVED by dissolve-by-admin
 *       shared-edge cancellation over the same snapped edge identity: an
 *       edge shared by two provinces of the same country is interior and
 *       cancelled; two countries keep one half-edge each; coastlines stay.
 *       Vertices are byte-untouched source coordinates (first-seen raw pair
 *       per junction); ring assembly, winding (RFC 7946) and hole placement
 *       are derived. The 71-edge gap work-list of the topology validator is
 *       discharged with a per-row evidence ledger — every flagged edge is
 *       classified by its empty side and NO land is fabricated over water.
 *       Antarctica is excluded per spec GEO#edge-cases row 6 (display-only
 *       land, ASM-GEO-01). The claims table is a source-marker registry
 *       (iso-tilde + dispute-note) with per-row evidence; claimant
 *       identification stays with TER/SCN scenario data.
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

// ---- 4b. settlements dataset (WBS-008048) --------------------------------
console.log("== 4b. settlements dataset (parent assignment) ==");
// licence-audit-before-load rule: the approved source record gates the read
const settlementSourceRecord = readJson(join(GEO, "settlements-source.json"));
const sSrc = settlementSourceRecord.settlementSources?.[0];
if (!sSrc) fail("settlements-source.json lists no settlement source");
if (sSrc.audit?.result !== "approved" || sSrc.audit?.compatible !== true) {
  fail(`settlement source ${sSrc.dataset} is not licence-approved (audit ${sSrc.audit?.auditId}: ${sSrc.audit?.result}) — load refused (ADR-0010)`);
}
if (sSrc.sha256 !== inputs[RAW_FILES.settlements].sha256) {
  fail("settlements-source.json sha256 disagrees with the verified raw blob");
}
// the geo package (workspace source; the same loader pattern as build-geo-tiers.mjs)
const {
  buildSpatialIndex,
  validateSettlementBatch,
  dissolveProvincesByCountry,
  collectIntercountryBorderEdges,
  validateSharedBorders,
  validateBorderDataset,
  deriveClaimMarkers,
  validateClaimsTable,
  deriveDisputedNames,
  validateNamesTable,
} = await import(
  "../packages/sim-data/geo/src/index.ts"
);
// R6: the index over the committed provinces; provinceId = neId
const indexFeatures = provinceFeatures.map((f) => ({
  provinceId: f.properties.neId,
  geometry: f.geometry,
}));
const indexBuilt = buildSpatialIndex(indexFeatures);
if (!indexBuilt.ok) fail(`spatial index build failed: ${indexBuilt.error.code} ${indexBuilt.error.detail}`);

const settlementsRaw = readJson(join(RAW, RAW_FILES.settlements));
const settlementInputs = [];
const settlementFeatures = [];
const unassignedRows = [];
const featureClassCounts = {};
let settlementSeq = 0;
for (const f of settlementsRaw.features) {
  const p = f.properties ?? {};
  const coords = f.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    unassignedRows.push({
      neId: p.ne_id ?? null, name: p.name ?? null, admin: p.adm0name ?? null,
      featureClass: p.featurecla ?? null, lon: null, lat: null,
      reason: "no Point geometry",
    });
    continue;
  }
  const lon = coords[0];
  const lat = coords[1];
  const q = indexBuilt.index.queryProvinceAt(lon, lat);
  if (!q.ok) fail(`point query refused for ${p.name}: ${q.error.code} ${q.error.detail}`);
  if (q.provinceId === null) {
    unassignedRows.push({
      neId: p.ne_id ?? null, name: p.name ?? null, admin: p.adm0name ?? null,
      featureClass: p.featurecla ?? null, lon, lat,
      reason: "point-in-province resolved no parent (offshore/outline point); the at-sea nearest-province fallback is out of scope (WBS-008050 boundary)",
    });
    continue;
  }
  settlementSeq += 1;
  const featureClass = p.featurecla ?? null;
  if (featureClass !== null) featureClassCounts[featureClass] = (featureClassCounts[featureClass] ?? 0) + 1;
  const nameKey = `settlement.ne.${p.ne_id}`;
  settlementInputs.push({
    settlementId: settlementSeq,
    nameKey,
    class: "city", // documented: size-class differentiation needs POP-owned values (GEO.043)
    point: { lon, lat },
    parentProvinceIds: [q.provinceId],
  });
  settlementFeatures.push({
    type: "Feature",
    properties: {
      settlementId: settlementSeq,
      nameKey,
      class: "city",
      parentProvinceId: q.provinceId,
      source: { dataset: sSrc.dataset, version: sSrc.version, neId: p.ne_id, featureClass },
      confidence: sSrc.confidence, // "documented" — traceable to the pinned blob (AUTO-044)
      name: p.name,
      admin0: p.adm0name ?? null,
      admin1: p.adm1name ?? null,
    },
    geometry: f.geometry, // R1: byte-untouched
  });
}
// the model gate: the whole kept batch must pass the WBS-008049 validator
const knownProvinceIds = provinceFeatures.map((f) => f.properties.neId);
const batch = validateSettlementBatch(settlementInputs, { knownProvinceIds });
if (!batch.ok) {
  fail(`settlement batch rejected by the record model at index ${batch.index}: ${batch.error.code} — ${batch.error.detail}`);
}
// acceptance audits
const withoutParent = settlementFeatures.filter((f) => f.properties.parentProvinceId == null).length;
const withoutSource = settlementFeatures.filter((f) => !f.properties.source?.dataset || !f.properties.source?.version || f.properties.source?.neId == null).length;
const withoutConfidence = settlementFeatures.filter((f) => typeof f.properties.confidence !== "string" || f.properties.confidence.length === 0).length;
if (withoutParent !== 0) fail(`${withoutParent} settlement rows without a parent province id`);
if (withoutSource !== 0) fail(`${withoutSource} settlement rows without a complete source field`);
if (withoutConfidence !== 0) fail(`${withoutConfidence} settlement rows without a confidence field`);
const distinctParents = new Set(settlementFeatures.map((f) => f.properties.parentProvinceId)).size;
console.log(
  `  ${settlementFeatures.length} settlements assigned to ${distinctParents} provinces ` +
  `(source ${settlementsRaw.features.length}; excluded ${unassignedRows.length} unassignable; ` +
  `0 without parent; 0 without source/confidence)`,
);

// ---- 4c. borders + claims dataset (WBS-008027) ---------------------------
console.log("== 4c. borders + claims dataset ==");
// R7: country polygons are DERIVED by dissolve-by-admin on the committed
// provinces (same snapped edge identity); vertices byte-untouched, ring
// assembly + RFC 7946 winding normalised, gap work-list discharged with a
// per-row evidence ledger (water is never fabricated over).
const borderInput = provinceFeatures.map((f) => ({
  provinceId: f.properties.neId,
  name: f.properties.name,
  country: f.properties.admin,
  geometry: f.geometry,
}));
const dissolved = dissolveProvincesByCountry(borderInput, {
  excludedCountries: {
    Antarctica:
      "spec GEO#edge-cases row 6 (DEC-007, ASM-GEO-01): Antarctica is display-only land without province/country — not a country border feature",
  },
  hydrography: hydroFeatures.map((f) => ({ srcId: f.properties.srcId, class: f.properties.class, geometry: f.geometry })),
});
if (!dissolved.ok) fail(`borders dissolve refused: ${dissolved.error.code} — ${dissolved.error.detail}`);
if (dissolved.stats.requiresRuleCount !== 0) {
  fail(`borders dissolve: ${dissolved.stats.requiresRuleCount} gap-ledger rows require a documented rule (see the ledger in this build)`);
}
const admin1AuditRow = register.audits.find((a) => a.source.sourceClass === "admin-1");
if (!admin1AuditRow) fail("source register carries no admin-1 audit row");
const borderSourceRecord = {
  dataset: "ne_10m_admin_1_states_provinces",
  version: "5.1.2",
  auditId: admin1AuditRow.auditId,
  derivation: "dissolve-by-admin shared-edge cancellation (rule R7): vertices byte-untouched source coordinates, ring assembly + RFC 7946 winding derived",
};
const borderFeaturesOut = dissolved.countries.map((c) => ({
  type: "Feature",
  properties: {
    countryKey: c.countryKey,
    name: c.name,
    provinceCount: c.provinceCount,
    source: borderSourceRecord,
    confidence: "documented",
  },
  geometry: c.geometry,
}));
// acceptance 1: 100% of border features carry a source record (0 without)
const borderAudit = validateBorderDataset(borderFeaturesOut.map((f) => ({ ...f.properties, geometry: f.geometry })));
if (!borderAudit.pass) fail(`borders dataset audit failed: ${JSON.stringify(borderAudit)}`);
// acceptance 3 (GEO.017): shared borders show 0 mismatches against the
// province-level inter-country border edge set
const expectedBorderEdges = collectIntercountryBorderEdges(borderInput);
const geo017 = validateSharedBorders(borderFeaturesOut.map((f) => ({ countryKey: f.properties.countryKey, geometry: f.geometry })), expectedBorderEdges);
if (!geo017.pass) fail(`GEO.017 shared-border check failed: ${geo017.mismatchCount} mismatches (${geo017.samples.slice(0, 3).join("; ")})`);
// topology re-run on the country dataset: 0 overlaps; residual gap edges
// must each trace back to a province-level gap ledger row
const { validateTopology } = await import("../packages/sim-data/geo/src/index.ts");
const countryTopology = validateTopology(borderFeaturesOut.map((f) => ({ name: f.properties.countryKey, geometry: f.geometry })));
if (countryTopology.counts["GEO-TOPO-RING-OPEN"] !== 0 || countryTopology.counts["GEO-TOPO-RING-DEGENERATE"] !== 0 || countryTopology.counts["GEO-TOPO-RING-SELF-INTERSECT"] !== 0 || countryTopology.counts["GEO-TOPO-FEATURES-OVERLAP"] !== 0) {
  fail(`country dataset topology re-run found issues: ${JSON.stringify(countryTopology.counts)}`);
}
// country-level gap edges (the same single-use + junction rule over the
// country features) must be a subset of the province gap ledger keys
const ledgerKeys = new Set(dissolved.gapLedger.map((r) => r.edgeKey));
const bScale = 1 / 1e-9;
const bKey = (p) => `${Math.round(p[0] * bScale)},${Math.round(p[1] * bScale)}`;
const cEdgeSides = new Map();
const cVertexFeats = new Map();
const cEdgeKeys = [];
const bPartsOf = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);
for (let cfi = 0; cfi < borderFeaturesOut.length; cfi++) {
  const cf = borderFeaturesOut[cfi];
  const seen = new Set();
  for (const part of bPartsOf(cf.geometry)) for (const ring of part) {
    const m = ring.length - 1;
    for (let i = 0; i < m; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % m];
      const ka = bKey(p);
      const kb = bKey(q);
      if (!seen.has(ka)) { seen.add(ka); if (!cVertexFeats.has(ka)) cVertexFeats.set(ka, new Set()); cVertexFeats.get(ka).add(cfi); }
      if (!seen.has(kb)) { seen.add(kb); if (!cVertexFeats.has(kb)) cVertexFeats.set(kb, new Set()); cVertexFeats.get(kb).add(cfi); }
      if (ka === kb) continue;
      const ek = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
      const prev = cEdgeSides.get(ek);
      if (prev === undefined) cEdgeKeys.push(ek);
      cEdgeSides.set(ek, (prev ?? 0) + 1);
    }
  }
}
const countryGapKeys = [];
for (const ek of cEdgeKeys) {
  if (cEdgeSides.get(ek) !== 1) continue;
  const [va, vb] = ek.split("~");
  if ((cVertexFeats.get(va)?.size ?? 0) >= 2 && (cVertexFeats.get(vb)?.size ?? 0) >= 2) countryGapKeys.push(ek);
}
countryGapKeys.sort();
const untraceable = countryGapKeys.filter((k) => !ledgerKeys.has(k));
if (untraceable.length !== 0) {
  fail(`country dataset has ${untraceable.length} gap-rule edges with no province gap-ledger row (${untraceable.slice(0, 3).join("; ")})`);
}
// claims table (source-marker registry)
const claimInput = adminSrc.features.map((f) => ({
  neId: f.properties.ne_id ?? null,
  name: f.properties.name ?? null,
  admin: f.properties.admin ?? null,
  isoCode: f.properties.iso_3166_2 ?? null,
  note: f.properties.note ?? null,
  sovA3: f.properties.sov_a3 ?? null,
  adm0A3: f.properties.adm0_a3 ?? null,
}));
const claimsDerived = deriveClaimMarkers(claimInput, {
  dataset: "ne_10m_admin_1_states_provinces",
  version: "5.1.2",
  knownProvinceNeIds: provinceFeatures.map((f) => f.properties.neId),
});
if (!claimsDerived.ok) fail(`claims derivation refused: ${claimsDerived.error.code} — ${claimsDerived.error.detail}`);
// floor guard: an empty table would make the per-row acceptance vacuously
// true — the pinned blob carries 188 tilde + 9 dispute-note markers, so a
// collapse below 100 rows means the derivation lost the source fields
if (claimsDerived.stats.rowCount < 100 || claimsDerived.stats.tildeCount < 150) {
  fail(`claims derivation collapsed: ${claimsDerived.stats.rowCount} rows / ${claimsDerived.stats.tildeCount} tilde (the pinned blob carries 188 tilde + 9 dispute-note markers) — check the source field mapping`);
}
// acceptance 2: a source or the value none in every row
const claimsAudit = validateClaimsTable(claimsDerived.rows);
if (!claimsAudit.pass) fail(`claims table audit failed: ${JSON.stringify(claimsAudit)}`);
console.log(
  `  ${dissolved.countries.length} country features (${dissolved.stats.interiorEdgeCount.toLocaleString("en-US")} interior edges cancelled, ` +
    `${geo017.sharedBorderEdgeCount.toLocaleString("en-US")} shared-border edges, 0 mismatches); ` +
    `gap ledger ${dissolved.gapLedger.length} rows — ${dissolved.stats.keptAsCoastlineCount} kept-as-coastline, ${dissolved.stats.requiresRuleCount} REQUIRES-RULE; ` +
    `country topology re-run: 0 overlaps, ${countryGapKeys.length} residual gap edges (all traced); ` +
    `claims ${claimsDerived.stats.rowCount} rows (${claimsDerived.stats.tildeCount} tilde, ${claimsDerived.stats.disputeNoteCount} dispute-note)`,
);

// names-disputed table (WBS-008028) — the dispute-note marker class with
// the source's own standard names and aliases. Same raw features, the
// name-carrying fields (never hand-typed, D4).
const nameInput = adminSrc.features.map((f) => ({
  neId: f.properties.ne_id ?? null,
  name: f.properties.name ?? null,
  nameAlt: f.properties.name_alt ?? null,
  nameEn: f.properties.name_en ?? null,
  gnName: f.properties.gn_name ?? null,
  gnsName: f.properties.gns_name ?? null,
  woeName: f.properties.woe_name ?? null,
  nameFa: f.properties.name_fa ?? null,
  note: f.properties.note ?? null,
  admin: f.properties.admin ?? null,
  isoCode: f.properties.iso_3166_2 ?? null,
}));
const namesDerived = deriveDisputedNames(nameInput, {
  dataset: "ne_10m_admin_1_states_provinces",
  version: "5.1.2",
});
if (!namesDerived.ok) fail(`names-disputed derivation refused: ${namesDerived.error.code} — ${namesDerived.error.detail}`);
// floor guard: the pinned blob carries exactly 9 dispute-note features — a
// collapse below 5 means the alias/name field mapping lost the source fields
if (namesDerived.stats.disputeNoteFeatureCount < 5 || namesDerived.stats.rowsWithoutAlias > 0) {
  fail(
    `names-disputed derivation collapsed: ${namesDerived.stats.disputeNoteFeatureCount} dispute-note features, ` +
    `${namesDerived.stats.rowsWithoutAlias} rows without an alias (the pinned blob carries 9, each with aliases) — check the source field mapping`,
  );
}
const namesAudit = validateNamesTable(namesDerived.table);
if (!namesAudit.pass) fail(`names-disputed table audit failed: ${JSON.stringify(namesAudit)}`);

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

// settlements.geojson (+ brotli)
const settlementsDoc = JSON.stringify({ type: "FeatureCollection", features: settlementFeatures });
const setStats = writeText(join(GEO, "settlements.geojson"), settlementsDoc);
const setBr = brotli(settlementsDoc);
writeFileSync(join(GEO, "settlements.geojson.br"), setBr);
if (brotliDecompressSync(setBr).toString("utf8") !== settlementsDoc) fail("settlements brotli round-trip mismatch");
outputs["settlements.geojson"] = { ...setStats, features: settlementFeatures.length };
outputs["settlements.geojson.br"] = { sha256: sha256(setBr), bytes: setBr.length, decompressesTo: "settlements.geojson" };
console.log(`  settlements.geojson ${(setStats.bytes / 1e6).toFixed(1)} MB -> .br ${(setBr.length / 1e6).toFixed(1)} MB`);

// borders.geojson (+ brotli) — WBS-008027
const bordersDoc = JSON.stringify({ type: "FeatureCollection", features: borderFeaturesOut });
const borStats = writeText(join(GEO, "borders.geojson"), bordersDoc);
const borBr = brotli(bordersDoc);
writeFileSync(join(GEO, "borders.geojson.br"), borBr);
if (brotliDecompressSync(borBr).toString("utf8") !== bordersDoc) fail("borders brotli round-trip mismatch");
outputs["borders.geojson"] = { ...borStats, features: borderFeaturesOut.length, stats: dissolved.stats };
outputs["borders.geojson.br"] = { sha256: sha256(borBr), bytes: borBr.length, decompressesTo: "borders.geojson" };
console.log(`  borders.geojson ${(borStats.bytes / 1e6).toFixed(1)} MB -> .br ${(borBr.length / 1e6).toFixed(1)} MB`);

// claims.json — WBS-008027
const claimsDoc = JSON.stringify(
  {
    type: "farmandeh/geo-claims@1",
    semantics:
      "source-marker registry of the pinned Natural Earth admin-1 blob: every row is a feature carrying the iso-tilde and/or dispute-note marker, with the evidence fields cited per row; claimant identification (who claims what) is TER/SCN scenario data and deliberately NOT interpreted here",
    markerRules: {
      "iso-tilde": "iso_3166_2 ends with '~' — Natural Earth's unassigned/claimed-area marker (the reading the wave-1 province build documents)",
      "dispute-note": `note value referencing administration by/for another geopolitical unit — the complete set of the pinned blob: ${claimsDerived.noteCensus.filter((c) => c.note.includes("Nagorno") || c.note.includes("Golan")).map((c) => JSON.stringify(c.note)).join(", ")}`,
      "sov-adm0-not-a-marker": "the sov_a3 != adm0_a3 comparison is deliberately NOT a marker: 675 features of the pinned blob disagree and the pattern is Natural Earth's internal 'X1' subordinate-sovereignty coding (GB1/FR1/US1/CH1...), not a dispute statement",
    },
    rows: claimsDerived.rows,
  },
  null,
  1,
);
outputs["claims.json"] = { ...writeText(join(GEO, "claims.json"), claimsDoc + "\n"), rows: claimsDerived.rows.length };
console.log(`  claims.json ${outputs["claims.json"].bytes} B (${claimsDerived.rows.length} rows)`);

// names-disputed.json — WBS-008028 (the committed table object as derived;
// the policy block records the open OQ-004 status without deciding it)
const namesDoc = JSON.stringify(namesDerived.table);
outputs["names-disputed.json"] = { ...writeText(join(GEO, "names-disputed.json"), namesDoc + "\n"), rows: namesDerived.table.rows.length };
console.log(`  names-disputed.json ${outputs["names-disputed.json"].bytes} B (${namesDerived.table.rows.length} rows, ${namesDerived.stats.aliasFieldCensus.filter((c) => c.count > 0).length} alias fields in use)`);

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

const settlementsReport = {
  type: "farmandeh/geo-settlements-validation@1",
  acceptance: {
    sourceFeatureCount: settlementsRaw.features.length,
    datasetFeatureCount: settlementFeatures.length,
    withoutParentProvinceId: 0,
    withoutSourceField: 0,
    withoutConfidenceField: 0,
    modelBatchValidation: "the whole kept batch passes the WBS-008049 record validator (exactly-one parent, known province ids, monotonic ids)",
    parentCrossCheck: "parents are assigned by the WBS-008050 spatial index over the committed provinces (provinceId = neId); the hermetic lock TC-0423 re-queries every row against a freshly built index",
    pass: true,
  },
  source: {
    publisher: "Natural Earth",
    dataset: sSrc.dataset,
    version: sSrc.version,
    tag: NE_TAG,
    licence: sSrc.licence.name,
    auditId: sSrc.audit.auditId,
    confidenceLayer: sSrc.confidence,
  },
  idRules: {
    settlementId: "monotonic 1..N over the KEPT rows in source order (assigned after exclusion; GEO#id-lifecycle, never recycled)",
    parentProvinceId: "the containing province's neId (the stable source identity of the committed provinces dataset)",
    nameKey: "settlement.ne.<ne_id> (unique, traceable to the pinned source blob)",
  },
  classRule: "every row carries class='city' — the {city, town, village} differentiation needs POP-owned values and is deliberately not guessed from non-ingested columns (GEO.043)",
  fieldOwnership: "population/economic columns of the source are NOT ingested (POP/URB own settlement values; WBS-008049 ownership guard)",
  geometryRule: "Point coordinates pass through byte-untouched (R1)",
  excludedUnassigned: unassignedRows,
  stats: {
    assigned: settlementFeatures.length,
    excludedUnassigned: unassignedRows.length,
    distinctParentProvinces: distinctParents,
    bySourceFeatureClass: featureClassCounts,
  },
};
outputs["reports/settlements-validation.json"] = writeText(join(REPORTS, "settlements-validation.json"), JSON.stringify(settlementsReport, null, 1) + "\n");

const bordersReport = {
  type: "farmandeh/geo-borders-validation@1",
  acceptance: {
    borderFeatureCount: borderFeaturesOut.length,
    withoutSourceRecord: borderAudit.withoutSource,
    claimsRowCount: claimsDerived.stats.rowCount,
    claimsWithoutSourceOrNone: claimsAudit.withoutSourceOrNone,
    sharedBorderEdgeCount: geo017.sharedBorderEdgeCount,
    sharedBorderMismatches: geo017.mismatchCount,
    geo017Pass: geo017.pass,
    pass:
      borderAudit.pass && claimsAudit.pass && geo017.pass && dissolved.stats.requiresRuleCount === 0,
  },
  derivation: {
    rule: "R7 — dissolve-by-admin shared-edge cancellation over the topology edge identity (1e-9 deg snap)",
    sourceRecord: borderSourceRecord,
    winding: "RFC 7946 normalised (outer CCW, holes CW); vertices are byte-untouched source coordinates",
    excludedCountries: dissolved.excludedCountries,
  },
  stats: dissolved.stats,
  geo017: {
    sharedBorderEdgeCount: geo017.sharedBorderEdgeCount,
    missingCount: geo017.missingCount,
    extraCount: geo017.extraCount,
    selfPairCount: geo017.selfPairCount,
    multiUseCount: geo017.multiUseCount,
    mismatchCount: geo017.mismatchCount,
  },
  countryTopologyRerun: {
    counts: countryTopology.counts,
    note: "0 overlaps required; the residual gap-rule edges are the coastal/estuarine notches of the ledger below that stay single-use between two countries — each traced to a province-level ledger row",
    residualGapEdgeCount: countryGapKeys.length,
    allResidualTraced: untraceable.length === 0,
  },
  gapLedger: dissolved.gapLedger,
  gapLedgerRule: {
    "ocean-connected-water": "empty side lies outside its coast cycle — ocean/estuary-connected; kept as coastline (nothing fabricated over water)",
    "enclosed-lake": "empty side covered by a committed lake polygon — kept as coastline",
    "enclosed-hydro-water": "pocket traced by committed hydrography vertices (coastline/river/lake) — kept as coastline",
    "enclosed-channel-sliver": `pocket of <= ${dissolved.gapLedger.length ? "100" : "100"} km² with no hydrography evidence — kept as an unowned channel sliver (water; assigning it would fabricate ownership)`,
    "enclosed-pocket": "larger evidence-less pocket — REQUIRES-RULE, the build refuses",
  },
  claims: {
    stats: claimsDerived.stats,
    audit: claimsAudit,
    noteCensus: claimsDerived.noteCensus,
    disputeNoteValues: [
      "part of Nagorno-Karabakh",
      "partly in Nagorno-Karabakh",
      "partially in Nagorno-Karabakh",
      "Also administers Golan",
    ],
  },
};
outputs["reports/borders-validation.json"] = writeText(join(REPORTS, "borders-validation.json"), JSON.stringify(bordersReport, null, 1) + "\n");
console.log("  reports/borders-validation.json");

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
console.log("  reports/provinces-validation.json, hydrography-validation.json, settlements-validation.json, projection-accuracy.json");

// manifest (no timestamps — the git history is the build record).
// The manifest is a SHARED artifact: output entries owned by other
// builders (e.g. the LOD tiers of scripts/build-geo-tiers.mjs) are
// PRESERVED so the pipeline order never destroys their pins; this
// script owns and overwrites exactly its own entries.
const manifestPath = join(GEO, "manifest.json");
let manifest = { type: "farmandeh/geo-manifest@1", naturalEarthTag: NE_TAG, inputs, outputs };
if (existsSync(manifestPath)) {
  const prev = readJson(manifestPath);
  if (prev?.type === manifest.type && prev.outputs && typeof prev.outputs === "object") {
    const merged = { ...prev.outputs };
    for (const [key, value] of Object.entries(outputs)) merged[key] = value;
    manifest = { ...prev, naturalEarthTag: NE_TAG, inputs, outputs: merged };
    console.log("  manifest.json (preserved foreign entries: " +
      Object.keys(prev.outputs).filter((k) => !Object.hasOwn(outputs, k)).length + ")");
  }
}
writeText(manifestPath, JSON.stringify(manifest, null, 1) + "\n");
console.log("  manifest.json");
console.log("\nbuild-geo-data: ALL AUDITS PASS");
