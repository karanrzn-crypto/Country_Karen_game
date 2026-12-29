/**
 * tests/geo-data-helper.ts — shared loader for the committed GEO base-data
 * artifacts (P05 wave 1). Not a test suite (no *.test.ts name).
 *
 * The two big datasets are committed as brotli blobs (FND P5: the repo keeps
 * the compressed versioned artifact; the plain .geojson materialisations and
 * the raw pinned downloads stay out of git). Loading decompresses with
 * node:zlib (built-in — zero dependencies) and verifies the manifest sha256
 * of the DECOMPRESSED text, so a corrupted or stale blob can never silently
 * feed a test.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync } from "node:zlib";
import type { GeoJsonPolygonGeometry } from "../src/measure.ts";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const GEO_DIR = join(REPO_ROOT, "data", "geo");

export interface GeoDatasetManifest {
  type: string;
  naturalEarthTag: string;
  inputs: Record<string, { sha256: string; bytes: number }>;
  outputs: Record<string, { sha256?: string; bytes: number; decompressesTo?: string }>;
}

export interface ProvinceFeature {
  type: "Feature";
  properties: { neId: number; name: string; admin: string | null };
  geometry: GeoJsonPolygonGeometry | null;
}

export interface HydroFeature {
  type: "Feature";
  properties:
    | { class: "coastline"; srcId: string; closed: boolean }
    | { class: "river" | "lake"; srcId: string; name?: string };
  geometry: { type: string; coordinates: unknown } | null;
}

export interface ChokepointRow {
  id: string;
  name: string;
  class: "strait" | "canal";
  lat: number;
  lon: number;
  source: { kind: string; entity: string; revision: number };
  confidence: string;
}

/** One settlement row of the committed dataset (WBS-008048). */
export interface SettlementFeature {
  type: "Feature";
  properties: {
    settlementId: number;
    nameKey: string;
    class: "city" | "town" | "village";
    parentProvinceId: number;
    source: { dataset: string; version: string; neId: number; featureClass: string | null };
    confidence: string;
    name: string;
    admin0: string | null;
    admin1: string | null;
  };
  geometry: { type: "Point"; coordinates: [number, number] } | null;
}

function sha256(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

function loadBrotliJson(name: string): unknown {
  const compressed = readFileSync(join(GEO_DIR, `${name}.br`));
  const text = brotliDecompressSync(compressed).toString("utf8");
  const manifest = JSON.parse(
    readFileSync(join(GEO_DIR, "manifest.json"), "utf8"),
  ) as GeoDatasetManifest;
  const entry = manifest.outputs[name];
  if (!entry?.sha256) throw new Error(`manifest has no sha256 for ${name}`);
  const digest = sha256(text);
  if (digest !== entry.sha256) {
    throw new Error(
      `${name}: decompressed sha256 ${digest} does not match the manifest ${entry.sha256} — rebuild with scripts/build-geo-data.mjs`,
    );
  }
  return JSON.parse(text);
}

let provincesCache: ProvinceFeature[] | null = null;
/** All province features (4589) — decompressed once, shared across suites. */
export function loadProvinces(): ProvinceFeature[] {
  if (provincesCache) return provincesCache;
  const doc = loadBrotliJson("provinces.geojson") as { features: ProvinceFeature[] };
  provincesCache = doc.features;
  return provincesCache;
}

let hydroCache: HydroFeature[] | null = null;
/** All hydrography features (coastline / river / lake). */
export function loadHydrography(): HydroFeature[] {
  if (hydroCache) return hydroCache;
  const doc = loadBrotliJson("hydrography.geojson") as { features: HydroFeature[] };
  hydroCache = doc.features;
  return hydroCache;
}

/** The chokepoint rows (plain committed JSON). */
export function loadChokepoints(): ChokepointRow[] {
  const doc = JSON.parse(readFileSync(join(GEO_DIR, "chokepoints.json"), "utf8")) as {
    chokepoints: ChokepointRow[];
  };
  return doc.chokepoints;
}

let settlementsCache: SettlementFeature[] | null = null;
/** All settlement features (7,321, WBS-008048) — manifest sha256-verified. */
export function loadSettlements(): SettlementFeature[] {
  if (settlementsCache) return settlementsCache;
  const doc = loadBrotliJson("settlements.geojson") as { features: SettlementFeature[] };
  settlementsCache = doc.features;
  return settlementsCache;
}

/** The committed validation/accuracy reports. */
export function loadReport(
  name:
    | "provinces-validation"
    | "hydrography-validation"
    | "projection-accuracy"
    | "lod-tiers"
    | "settlements-validation"
    | "borders-validation",
): unknown {
  return JSON.parse(readFileSync(join(GEO_DIR, "reports", `${name}.json`), "utf8"));
}

export interface LodTierDocument {
  type: "FeatureCollection";
  tier: string;
  features: { type: "Feature"; properties: { name?: string }; geometry: unknown }[];
}

/** A committed LOD tier artifact (P05 wave 3), manifest sha256-verified. */
export function loadLodTier(tier: "world" | "regional" | "province" | "city"): LodTierDocument {
  return loadBrotliJson(`tiers/${tier}.geojson`) as LodTierDocument;
}

/** One country border feature of the committed dataset (WBS-008027). */
export interface BorderFeature {
  type: "Feature";
  properties: {
    countryKey: string;
    name: string;
    provinceCount: number;
    source: { dataset: string; version: string; auditId: string; derivation: string };
    confidence: string;
  };
  geometry:
    | { type: "Polygon"; coordinates: number[][][] }
    | { type: "MultiPolygon"; coordinates: number[][][][] }
    | null;
}

let bordersCache: BorderFeature[] | null = null;
/** All country border features (252, WBS-008027) — manifest sha256-verified. */
export function loadBorders(): BorderFeature[] {
  if (bordersCache) return bordersCache;
  const doc = loadBrotliJson("borders.geojson") as { features: BorderFeature[] };
  bordersCache = doc.features;
  return bordersCache;
}

/** One claims-table row of the committed dataset (WBS-008027). */
export interface ClaimsRow {
  neId: number | null;
  name: string | null;
  admin: string | null;
  isoCode: string | null;
  markers: string[];
  note: string | null;
  sovA3: string | null;
  adm0A3: string | null;
  inProvinceDataset: boolean;
  source: { dataset: string; version: string; neId: number | null; fields: string[] };
  confidence: string;
}

let claimsCache: ClaimsRow[] | null = null;
/**
 * The committed claims rows (196, WBS-008027) — the plain JSON file carries
 * its own manifest sha256 (verified like the brotli blobs).
 */
export function loadClaims(): ClaimsRow[] {
  if (claimsCache) return claimsCache;
  const text = readFileSync(join(GEO_DIR, "claims.json"), "utf8");
  const manifest = JSON.parse(
    readFileSync(join(GEO_DIR, "manifest.json"), "utf8"),
  ) as GeoDatasetManifest;
  const entry = manifest.outputs["claims.json"];
  if (!entry?.sha256) throw new Error("manifest has no sha256 for claims.json");
  const digest = sha256(text);
  if (digest !== entry.sha256) {
    throw new Error(
      `claims.json: sha256 ${digest} does not match the manifest ${entry.sha256} — rebuild with scripts/build-geo-data.mjs`,
    );
  }
  claimsCache = (JSON.parse(text) as { rows: ClaimsRow[] }).rows;
  return claimsCache;
}

/** Generic manifest-verified JSON loader for the wave-8 raster products. */
function loadManifestVerifiedJson<T>(relPath: string, manifestKey: string, rebuildHint: string): T {
  const text = readFileSync(join(GEO_DIR, relPath), "utf8");
  const manifest = JSON.parse(
    readFileSync(join(GEO_DIR, "manifest.json"), "utf8"),
  ) as GeoDatasetManifest;
  const entry = (manifest.outputs as Record<string, { sha256?: string }>)[manifestKey];
  if (!entry?.sha256) throw new Error(`manifest has no sha256 for ${manifestKey}`);
  const digest = sha256(text);
  if (digest !== entry.sha256) {
    throw new Error(`${relPath}: sha256 ${digest} does not match the manifest ${entry.sha256} — ${rebuildHint}`);
  }
  return JSON.parse(text) as T;
}

let namesDisputedCache: unknown = null;
/** The committed disputed-names table (9 rows, WBS-008028). */
export function loadNamesDisputed(): { type: string; policy: unknown; rows: unknown[] } {
  if (namesDisputedCache) return namesDisputedCache as { type: string; policy: unknown; rows: unknown[] };
  namesDisputedCache = loadManifestVerifiedJson("names-disputed.json", "names-disputed.json", "rebuild with scripts/build-geo-data.mjs");
  return namesDisputedCache as { type: string; policy: unknown; rows: unknown[] };
}

let legendCache: unknown = null;
/** The committed land-cover legend (18 classes, WBS-008025). */
export function loadLandCoverLegend(): unknown {
  if (legendCache) return legendCache;
  legendCache = loadManifestVerifiedJson("landcover/legend.json", "landcover/legend.json", "rebuild with scripts/build-geo-rasters.mjs");
  return legendCache;
}

let terrainManifestCache: unknown = null;
/** The committed terrain manifest (the per-tile ledger, WBS-008024). */
export function loadTerrainManifest(): unknown {
  if (terrainManifestCache) return terrainManifestCache;
  terrainManifestCache = loadManifestVerifiedJson("terrain/manifest.json", "terrain/manifest.json", "rebuild with scripts/build-geo-rasters.mjs");
  return terrainManifestCache;
}

let landcoverManifestCache: unknown = null;
/** The committed land-cover manifest (the per-tile ledger, WBS-008025). */
export function loadLandCoverManifest(): unknown {
  if (landcoverManifestCache) return landcoverManifestCache;
  landcoverManifestCache = loadManifestVerifiedJson("landcover/manifest.json", "landcover/manifest.json", "rebuild with scripts/build-geo-rasters.mjs");
  return landcoverManifestCache;
}

/** Read a committed raster tile file raw (land-cover tiles are in git; terrain tiles exist wherever the build was run). */
export function readTileBytes(product: "terrain" | "landcover", tileFile: string): Uint8Array {
  return new Uint8Array(readFileSync(join(GEO_DIR, product, tileFile)));
}

/** Whether the untracked terrain tile files are materialised on this machine. */
export function terrainTilesMaterialised(): boolean {
  return existsSync(join(GEO_DIR, "terrain", "tiles"));
}
