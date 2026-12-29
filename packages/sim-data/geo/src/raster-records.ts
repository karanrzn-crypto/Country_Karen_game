/**
 * raster-records.ts — the terrain/land-cover raster record contract
 * (WBS-008024/WBS-008025, P05 wave 8).
 *
 * WHAT THIS MODULE IS. The typed contract of the two committed raster
 * products built by scripts/build-geo-rasters.py:
 *
 *  - ELEVATION TILES (WBS-008024, shaded-relief input): land-clipped
 *    30 arc-second int16 metres from the audited ETOPO 2022 pin
 *    (LA-2026-006), stored as a 72x36 grid of 5-degree tiles (600x600
 *    cells each), zlib-deflate-6 bodies behind a 20-byte versioned
 *    header. Cells outside the province extent carry the -32768
 *    sentinel; no bathymetry is stored (the relief layer is land).
 *  - LAND-COVER TILES (WBS-008025, map-tint input): the same tile grid
 *    and codec carrying uint8 GAME-CLASS ids of the FIXED 18-class
 *    legend below. Source classes (Copernicus ESA CCI lccs_class,
 *    LA-2026-007) are mapped BEFORE the 3x3 exact-block majority so the
 *    stored value is legend-stable across source versions — the planned
 *    risk "legend stability across source versions" is answered by
 *    never storing source codes. Sentinel 0 = outside province extent
 *    (documented in the legend's noData field, NOT a tint class).
 *
 * THE LEGEND IS FROZEN (GEO.024 contract): ids are never reused, new
 * classes only ever append. The eight colour tokens reference the ART
 * tint families of the ART#map-illustration recipe (ART.013 recipe
 * work); they resolve to concrete theme tokens when the ART theme
 * module (WBS-009016) lands — the token STRINGS are the stable part.
 *
 * WHAT THIS MODULE IS NOT. It is not a sampler: point/province-extent
 * queries are WBS-008053 (they read these artifacts). It computes no
 * hillshade (ART.013 recipe work, WBS-009040) and maps no gameplay
 * effects (owning domains, per the WBS-008025 boundary).
 *
 * Every rejection is TYPED (named codes, CS-09) and names the offending
 * record (tile id / index). The module never throws and never mutates
 * its inputs. Determinism: no clock, no entropy, no Map/Set iteration
 * (LINT-DET-DATE/RAND/ORDER).
 */
import { inflateSync } from "node:zlib";

// ---- shared grid constants (the committed tile grid) ---------------------

/** The committed raster tile grid: 72x36 tiles of 5 degrees, 600x600 cells. */
export const RASTER_TILE_GRID: Readonly<{
  tileRows: number;
  tileCols: number;
  tileHeightCells: number;
  tileWidthCells: number;
  cellSizeArcSec: number;
}> = Object.freeze({
  tileRows: 36,
  tileCols: 72,
  tileHeightCells: 600,
  tileWidthCells: 600,
  /** Cell size in arc seconds (30" ~ 928 m equatorial — inside the spec's proposed 0.25-1 km band). */
  cellSizeArcSec: 30,
});

/** Header size in bytes of the versioned tile container. */
export const RASTER_TILE_HEADER_BYTES = 20;

/** Elevation sentinel (int16 min; outside province extent). */
export const ELEVATION_NO_DATA = -32768;

// ---- land-cover legend (FROZEN — see module doc) --------------------------

/** The eight ART tint-family colour tokens (ART#map-illustration palette). */
export const LANDCOVER_COLOUR_TOKENS: readonly string[] = [
  "art.tint.landcover.water",
  "art.tint.landcover.forest",
  "art.tint.landcover.grass-shrub",
  "art.tint.landcover.cropland",
  "art.tint.landcover.desert-bare",
  "art.tint.landcover.snow-ice",
  "art.tint.landcover.wetland",
  "art.tint.landcover.urban",
];

/** Land-cover sentinel: outside province extent (a legend no-data field, never a tint class). */
export const LANDCOVER_NO_DATA = 0;

/** One fixed class of the game land-cover legend. */
export interface LandCoverClass {
  /** Stable id (1..18); never reused, new classes only append. */
  id: number;
  /** Stable machine key. */
  key: string;
  nameEn: string;
  nameFa: string;
  /** One of LANDCOVER_COLOUR_TOKENS (the ART tint family). */
  colourToken: string;
  /** The source lccs_class values folded into this class (documented mapping, reviewable). */
  sourceClasses: readonly number[];
}

/**
 * The documented Copernicus ESA CCI lccs_class value universe (UNFCCC
 * legend of the v2.x series, 37 values). The legend's sourceClasses
 * must cover it EXACTLY: a source value outside the universe aborts the
 * build (the "0 unlisted pixels" guarantee starts upstream).
 */
export const CCI_LCCS_CLASS_UNIVERSE: readonly number[] = [
  10, 11, 12, 20, 30, 40,
  50, 60, 61, 62, 70, 71, 72, 80, 81, 82, 90, 100,
  110, 120, 121, 122, 130, 140, 150, 151, 152, 153,
  160, 170, 180, 190, 200, 201, 202, 210, 220,
];

/** The FROZEN 18-class game legend (GEO.024). */
export const LANDCOVER_LEGEND: readonly LandCoverClass[] = [
  { id: 1, key: "cropland-rainfed", nameEn: "Cropland, rainfed", nameFa: "زمین کشاورزی دیم", colourToken: "art.tint.landcover.cropland", sourceClasses: [10, 11, 12] },
  { id: 2, key: "cropland-irrigated", nameEn: "Cropland, irrigated or post-flooding", nameFa: "زمین کشاورزی آبی", colourToken: "art.tint.landcover.cropland", sourceClasses: [20] },
  { id: 3, key: "cropland-mosaic", nameEn: "Cropland / natural vegetation mosaic", nameFa: "مرکب کشاورزی و پوشش طبیعی", colourToken: "art.tint.landcover.cropland", sourceClasses: [30, 40] },
  { id: 4, key: "forest-evergreen-broadleaf", nameEn: "Forest, broadleaved, evergreen", nameFa: "جنگل پهن‌برگ همیشه‌سبز", colourToken: "art.tint.landcover.forest", sourceClasses: [50] },
  { id: 5, key: "forest-deciduous-broadleaf", nameEn: "Forest, broadleaved, deciduous", nameFa: "جنگل پهن‌برگ خزان‌دار", colourToken: "art.tint.landcover.forest", sourceClasses: [60, 61, 62] },
  { id: 6, key: "forest-evergreen-needleleaf", nameEn: "Forest, needleleaved, evergreen", nameFa: "جنگل سوزنی‌برگ همیشه‌سبز", colourToken: "art.tint.landcover.forest", sourceClasses: [70, 71, 72] },
  { id: 7, key: "forest-deciduous-needleleaf", nameEn: "Forest, needleleaved, deciduous", nameFa: "جنگل سوزنی‌برگ خزان‌دار", colourToken: "art.tint.landcover.forest", sourceClasses: [80, 81, 82] },
  { id: 8, key: "forest-mixed", nameEn: "Forest, mixed leaf type", nameFa: "جنگل آمیخته", colourToken: "art.tint.landcover.forest", sourceClasses: [90] },
  { id: 9, key: "forest-shrub-mosaic", nameEn: "Mosaic tree and shrub / herbaceous", nameFa: "مرکب درخت‌درختچه و علفی", colourToken: "art.tint.landcover.forest", sourceClasses: [100] },
  { id: 10, key: "grassland", nameEn: "Grassland / herbaceous mosaic", nameFa: "مرتع علفی", colourToken: "art.tint.landcover.grass-shrub", sourceClasses: [110, 130] },
  { id: 11, key: "shrubland", nameEn: "Shrubland", nameFa: "درختچه‌زار", colourToken: "art.tint.landcover.grass-shrub", sourceClasses: [120, 121, 122] },
  { id: 12, key: "lichen-moss", nameEn: "Lichens and mosses", nameFa: "گلسنگ و خزه‌زار", colourToken: "art.tint.landcover.grass-shrub", sourceClasses: [140] },
  { id: 13, key: "sparse-vegetation", nameEn: "Sparse vegetation (<15% cover)", nameFa: "پوشش کم‌تراکم", colourToken: "art.tint.landcover.desert-bare", sourceClasses: [150, 151, 152, 153] },
  { id: 14, key: "wetland-flooded", nameEn: "Flooded / wetland vegetation and water", nameFa: "تالاب و پوشش آب‌گرفته", colourToken: "art.tint.landcover.wetland", sourceClasses: [160, 170, 180] },
  { id: 15, key: "urban-builtup", nameEn: "Urban and built-up", nameFa: "شهری و ساخته‌شده", colourToken: "art.tint.landcover.urban", sourceClasses: [190] },
  { id: 16, key: "bare", nameEn: "Bare areas", nameFa: "زمین لخت و بیابان", colourToken: "art.tint.landcover.desert-bare", sourceClasses: [200, 201, 202] },
  { id: 17, key: "snow-ice", nameEn: "Permanent snow and ice", nameFa: "برف و یخ دائمی", colourToken: "art.tint.landcover.snow-ice", sourceClasses: [220] },
  { id: 18, key: "water", nameEn: "Water bodies (inland water inside the province extent)", nameFa: "پهنه‌های آبی (آب‌های داخلی)", colourToken: "art.tint.landcover.water", sourceClasses: [210] },
];

/** Version of the frozen legend (append-only changes bump this). */
export const LANDCOVER_LEGEND_VERSION = 1;

// ---- typed error codes -----------------------------------------------------

export type RasterErrorCode =
  | "GEO-RAS-MAGIC"
  | "GEO-RAS-TRUNCATED"
  | "GEO-RAS-BODY-INVALID"
  | "GEO-RAS-DIMS"
  | "GEO-RAS-GRID"
  | "GEO-RAS-CELLSIZE"
  | "GEO-RAS-NODATA"
  | "GEO-RAS-CLASS-UNLISTED";

/** The decoded 20-byte tile header. */
export interface RasterTileHeader {
  kind: "elevation" | "land-cover";
  /** Container version (baked into the magic; currently 1). */
  version: number;
  tileRow: number;
  tileCol: number;
  height: number;
  width: number;
  /** Cell size in milli arc seconds (30000 = 30"). */
  cellSizeMilliArcSec: number;
  /** Elevation: -32768. Land cover: 0. */
  noDataValue: number;
}

const ELEVATION_MAGIC = [0x47, 0x45, 0x4c, 0x31]; // "GEL1"
const LANDCOVER_MAGIC = [0x47, 0x43, 0x4c, 0x31]; // "GCL1"

/** Byte view helper over the fixed 20-byte header (definite reads). */
function headerView(buf: Uint8Array): DataView {
  return new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
}

/**
 * Decode and structurally validate the 20-byte versioned tile header.
 * Rejects: bad magic, truncated buffer, zero dims, out-of-grid tile
 * coordinates, wrong cell size, wrong no-data sentinel for the kind.
 */
export function decodeRasterTileHeader(
  buf: Uint8Array,
): { ok: true; header: RasterTileHeader } | { ok: false; code: RasterErrorCode; detail: string } {
  if (buf.length < RASTER_TILE_HEADER_BYTES) {
    return { ok: false, code: "GEO-RAS-TRUNCATED", detail: `buffer of ${buf.length} bytes is shorter than the ${RASTER_TILE_HEADER_BYTES}-byte header` };
  }
  const view = headerView(buf);
  const magic = [view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)];
  let kind: RasterTileHeader["kind"];
  if (magic[0] === ELEVATION_MAGIC[0] && magic[1] === ELEVATION_MAGIC[1] && magic[2] === ELEVATION_MAGIC[2] && magic[3] === ELEVATION_MAGIC[3]) kind = "elevation";
  else if (magic[0] === LANDCOVER_MAGIC[0] && magic[1] === LANDCOVER_MAGIC[1] && magic[2] === LANDCOVER_MAGIC[2] && magic[3] === LANDCOVER_MAGIC[3]) kind = "land-cover";
  else return { ok: false, code: "GEO-RAS-MAGIC", detail: `unknown magic ${magic.map((v) => v.toString(16).padStart(2, "0")).join(" ")} (expected "GEL1" or "GCL1")` };

  const tileRow = view.getUint16(4, true);
  const tileCol = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  const width = view.getUint16(10, true);
  const cellSizeMilliArcSec = view.getUint32(12, true);
  const nd = view.getInt32(16, true); // sentinel (fits in 16 bits by construction)

  if (height === 0 || width === 0) {
    return { ok: false, code: "GEO-RAS-DIMS", detail: `zero dimension (height ${height}, width ${width})` };
  }
  if (tileRow >= RASTER_TILE_GRID.tileRows || tileCol >= RASTER_TILE_GRID.tileCols) {
    return { ok: false, code: "GEO-RAS-GRID", detail: `tile coordinates r${tileRow}c${tileCol} outside the ${RASTER_TILE_GRID.tileRows}x${RASTER_TILE_GRID.tileCols} grid` };
  }
  if (cellSizeMilliArcSec !== RASTER_TILE_GRID.cellSizeArcSec * 1000) {
    return { ok: false, code: "GEO-RAS-CELLSIZE", detail: `cell size ${cellSizeMilliArcSec} mas does not match the grid constant ${RASTER_TILE_GRID.cellSizeArcSec * 1000} mas` };
  }
  const expectedNoData = kind === "elevation" ? ELEVATION_NO_DATA : LANDCOVER_NO_DATA;
  if (nd !== expectedNoData) {
    return { ok: false, code: "GEO-RAS-NODATA", detail: `no-data sentinel ${nd} does not match the ${kind} constant ${expectedNoData}` };
  }
  return {
    ok: true,
    header: { kind, version: 1, tileRow, tileCol, height, width, cellSizeMilliArcSec, noDataValue: nd },
  };
}

/** An inflated tile: header + row-major values. */
export interface RasterTile<T extends Int16Array | Uint8Array> {
  header: RasterTileHeader;
  values: T;
}

/**
 * Inflate and validate an elevation tile body. Rejects zlib corruption
 * and a decompressed size that disagrees with the header dims.
 */
export function inflateElevationTile(
  buf: Uint8Array,
): { ok: true; tile: RasterTile<Int16Array> } | { ok: false; code: RasterErrorCode; detail: string } {
  const h = decodeRasterTileHeader(buf);
  if (!h.ok) return h;
  const { header } = h;
  const expected = header.height * header.width * 2;
  let body: Buffer;
  try {
    body = inflateSync(buf.subarray(RASTER_TILE_HEADER_BYTES));
  } catch (err) {
    return { ok: false, code: "GEO-RAS-BODY-INVALID", detail: `zlib inflate failed for tile r${header.tileRow}c${header.tileCol}: ${(err as Error).message}` };
  }
  if (body.length !== expected) {
    return { ok: false, code: "GEO-RAS-BODY-INVALID", detail: `tile r${header.tileRow}c${header.tileCol} body inflates to ${body.length} bytes, expected ${expected} (${header.height}x${header.width} int16)` };
  }
  const values = new Int16Array(header.height * header.width);
  for (let i = 0; i < values.length; i++) {
    const raw = body.readUInt16LE(i * 2); // u16 LE
    values[i] = raw >= 0x8000 ? raw - 0x10000 : raw;
  }
  return { ok: true, tile: { header, values } };
}

/**
 * Inflate and validate a land-cover tile body. Additionally rejects the
 * FIRST pixel carrying a class value outside {sentinel} U legend ids —
 * the acceptance's "0 raster pixels carry an unlisted class value",
 * enforced at load time, not only at build time.
 */
export function inflateLandCoverTile(
  buf: Uint8Array,
): { ok: true; tile: RasterTile<Uint8Array> } | { ok: false; code: RasterErrorCode; detail: string } {
  const h = decodeRasterTileHeader(buf);
  if (!h.ok) return h;
  const { header } = h;
  const expected = header.height * header.width;
  let body: Buffer;
  try {
    body = inflateSync(buf.subarray(RASTER_TILE_HEADER_BYTES));
  } catch (err) {
    return { ok: false, code: "GEO-RAS-BODY-INVALID", detail: `zlib inflate failed for tile r${header.tileRow}c${header.tileCol}: ${(err as Error).message}` };
  }
  if (body.length !== expected) {
    return { ok: false, code: "GEO-RAS-BODY-INVALID", detail: `tile r${header.tileRow}c${header.tileCol} body inflates to ${body.length} bytes, expected ${expected} (${header.height}x${header.width} uint8)` };
  }
  const listed = new Set<number>([LANDCOVER_NO_DATA]);
  for (const c of LANDCOVER_LEGEND) listed.add(c.id);
  for (let i = 0; i < body.length; i++) {
    const v = body.readUInt8(i);
    if (!listed.has(v)) {
      return { ok: false, code: "GEO-RAS-CLASS-UNLISTED", detail: `tile r${header.tileRow}c${header.tileCol} pixel ${i} (row ${Math.floor(i / header.width)}, col ${i % header.width}) carries unlisted class value ${v}` };
    }
  }
  return { ok: true, tile: { header, values: Uint8Array.from(body) } };
}

// ---- legend / manifest acceptance audits ----------------------------------

/** Acceptance audit of a legend document (the committed legend.json shape). */
export interface LandCoverLegendAudit {
  classCount: number;
  uniqueIds: number;
  classesBelowMinimum: boolean;
  idsOutsidePositive: number;
  duplicateIds: number;
  emptyNames: number;
  unknownTokens: number;
  sourceClassesOutsideUniverse: number;
  duplicateSourceClasses: number;
  universeCoverageComplete: boolean;
  noDataMatches: boolean;
  versionMatches: boolean;
  pass: boolean;
}

/**
 * The WBS-008025 legend acceptance as a typed audit: >= 8 classes
 * (proposed floor), unique positive ids, non-empty names, colour token
 * references from the eight ART tint families, a source-class mapping
 * that is disjoint and covers the documented CCI universe EXACTLY, the
 * no-data sentinel 0, and the frozen version stamp.
 */
export function validateLandCoverLegendFile(legend: unknown): LandCoverLegendAudit {
  const doc = legend as {
    version?: unknown; noDataValue?: unknown; classes?: unknown;
  };
  const classes = Array.isArray(doc?.classes) ? (doc.classes as LandCoverClass[]) : [];
  const seenIds = new Set<number>();
  const seenSource = new Set<number>();
  let duplicateIds = 0;
  let idsOutsidePositive = 0;
  let emptyNames = 0;
  let unknownTokens = 0;
  let sourceClassesOutsideUniverse = 0;
  let duplicateSourceClasses = 0;
  const universe = new Set<number>(CCI_LCCS_CLASS_UNIVERSE);
  const tokens = new Set<string>(LANDCOVER_COLOUR_TOKENS);
  const covered = new Set<number>();
  for (const c of classes) {
    if (typeof c.id !== "number" || !Number.isInteger(c.id) || c.id <= 0) idsOutsidePositive += 1;
    else if (seenIds.has(c.id)) duplicateIds += 1;
    else seenIds.add(c.id);
    if (typeof c.nameEn !== "string" || c.nameEn.length === 0 || typeof c.nameFa !== "string" || c.nameFa.length === 0) emptyNames += 1;
    if (typeof c.colourToken !== "string" || !tokens.has(c.colourToken)) unknownTokens += 1;
    if (Array.isArray(c.sourceClasses)) {
      for (const s of c.sourceClasses) {
        if (!universe.has(s)) sourceClassesOutsideUniverse += 1;
        if (seenSource.has(s)) duplicateSourceClasses += 1;
        seenSource.add(s);
        covered.add(s);
      }
    }
  }
  // coverage check without Set iteration (LINT-DET-ORDER): CCI_LCCS_CLASS_UNIVERSE
  // is the fixed canonical order — every universe value must be covered and
  // the covered count must equal the universe size (no extras possible: the
  // seenSource duplicate/universe checks above already reject them)
  let uncoveredUniverseValues = 0;
  for (let i = 0; i < CCI_LCCS_CLASS_UNIVERSE.length; i++) {
    if (!covered.has(CCI_LCCS_CLASS_UNIVERSE[i]!)) uncoveredUniverseValues += 1;
  }
  const coverage = uncoveredUniverseValues === 0 && covered.size === universe.size;
  const classCount = classes.length;
  const uniqueIds = seenIds.size;
  const pass =
    classCount >= 8 &&
    duplicateIds === 0 &&
    idsOutsidePositive === 0 &&
    emptyNames === 0 &&
    unknownTokens === 0 &&
    sourceClassesOutsideUniverse === 0 &&
    duplicateSourceClasses === 0 &&
    coverage &&
    doc?.noDataValue === LANDCOVER_NO_DATA &&
    doc?.version === LANDCOVER_LEGEND_VERSION;
  return {
    classCount,
    uniqueIds,
    classesBelowMinimum: classCount < 8,
    idsOutsidePositive,
    duplicateIds,
    emptyNames,
    unknownTokens,
    sourceClassesOutsideUniverse,
    duplicateSourceClasses,
    universeCoverageComplete: coverage,
    noDataMatches: doc?.noDataValue === LANDCOVER_NO_DATA,
    versionMatches: doc?.version === LANDCOVER_LEGEND_VERSION,
    pass,
  };
}

/** A tile ledger row of a raster manifest (terrain or land-cover). */
export interface RasterManifestTileRow {
  id: string;
  file: string;
  row: number;
  col: number;
  cells: number;
  landCells: number;
  bytes: number;
  sha256: string;
  resolutionM: { x: number; y: number };
  source: { auditId: string; dataset: string };
}

/** Acceptance audit of a raster product manifest (terrain or land-cover). */
export interface RasterManifestAudit {
  typeMatches: boolean;
  gridMatches: boolean;
  tileCount: number;
  uniqueTileIds: number;
  duplicateTileIds: number;
  tilesOutsideGrid: number;
  tilesWithoutSource: number;
  tilesWithoutResolution: number;
  badSha256: number;
  badFileNames: number;
  totalsConsistent: boolean;
  sizeBudgetPass: boolean;
  storedMB: number;
  landCells: number;
  minElevationM: number | null;
  maxElevationM: number | null;
  classCensusComplete: boolean;
  pass: boolean;
}

/**
 * The WBS-008024/WBS-008025 manifest acceptance as a typed audit: correct
 * product type, the shared grid constants, unique in-grid tile ids, a
 * source record and a metre resolution on EVERY tile, well-formed
 * sha256/file fields, totals that re-add, and the 1500 MB size budget
 * (proposed) on the stored artifact. For land-cover manifests the class
 * census must list only legend ids plus the sentinel.
 */
export function validateRasterManifest(
  manifest: unknown,
  kind: "elevation" | "land-cover",
): RasterManifestAudit {
  const m = manifest as {
    type?: unknown;
    grid?: unknown;
    totals?: {
      tileCount?: unknown; landCells?: unknown; storedBytes?: unknown; storedMB?: unknown;
      sizeBudgetMB?: unknown; budgetPass?: unknown; minElevationM?: unknown; maxElevationM?: unknown;
    };
    tiles?: RasterManifestTileRow[];
    classCensus?: Record<string, unknown>;
  };
  const expectedType = kind === "elevation" ? "farmandeh/geo-terrain-manifest@1" : "farmandeh/geo-landcover-manifest@1";
  const typeMatches = m?.type === expectedType;
  const g = m?.grid as typeof RASTER_TILE_GRID | undefined;
  const gridMatches = g != null &&
    g.tileRows === RASTER_TILE_GRID.tileRows && g.tileCols === RASTER_TILE_GRID.tileCols &&
    g.tileHeightCells === RASTER_TILE_GRID.tileHeightCells && g.tileWidthCells === RASTER_TILE_GRID.tileWidthCells &&
    g.cellSizeArcSec === RASTER_TILE_GRID.cellSizeArcSec;

  const tiles = Array.isArray(m?.tiles) ? (m.tiles as RasterManifestTileRow[]) : [];
  const seen = new Set<string>();
  let duplicateTileIds = 0;
  let tilesOutsideGrid = 0;
  let tilesWithoutSource = 0;
  let tilesWithoutResolution = 0;
  let badSha256 = 0;
  let badFileNames = 0;
  let storedBytes = 0;
  let landCells = 0;
  const expectedPrefix = kind === "elevation" ? "tiles/" : "tiles/";
  for (const t of tiles) {
    if (seen.has(t.id)) duplicateTileIds += 1;
    seen.add(t.id);
    if (typeof t.row !== "number" || typeof t.col !== "number" ||
      t.row < 0 || t.row >= RASTER_TILE_GRID.tileRows || t.col < 0 || t.col >= RASTER_TILE_GRID.tileCols) tilesOutsideGrid += 1;
    if (t.source == null || typeof t.source.auditId !== "string" || t.source.auditId.length === 0 ||
      typeof t.source.dataset !== "string" || t.source.dataset.length === 0) tilesWithoutSource += 1;
    if (t.resolutionM == null || typeof t.resolutionM.x !== "number" || !(t.resolutionM.x > 0) ||
      typeof t.resolutionM.y !== "number" || !(t.resolutionM.y > 0)) tilesWithoutResolution += 1;
    if (typeof t.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(t.sha256)) badSha256 += 1;
    if (typeof t.file !== "string" || !t.file.startsWith(expectedPrefix) || !t.file.endsWith(".bin")) badFileNames += 1;
    storedBytes += typeof t.bytes === "number" ? t.bytes : 0;
    landCells += typeof t.landCells === "number" ? t.landCells : 0;
  }
  const totals = m?.totals ?? {};
  const tileCount = Array.isArray(tiles) ? tiles.length : 0;
  const totalsConsistent =
    totals.tileCount === tileCount &&
    totals.landCells === landCells &&
    totals.storedBytes === storedBytes;
  const sizeBudgetMB = typeof totals.sizeBudgetMB === "number" ? totals.sizeBudgetMB : 1500;
  const storedMB = typeof totals.storedMB === "number" ? totals.storedMB : Number.POSITIVE_INFINITY;
  const sizeBudgetPass = totals.budgetPass === true && storedMB <= sizeBudgetMB;

  let classCensusComplete = true;
  if (kind === "land-cover") {
    const listed = new Set<number>([LANDCOVER_NO_DATA]);
    for (const c of LANDCOVER_LEGEND) listed.add(c.id);
    const census = m?.classCensus ?? {};
    classCensusComplete = Object.keys(census).every((k) => listed.has(Number(k)));
  }

  const pass =
    typeMatches && gridMatches &&
    duplicateTileIds === 0 && tilesOutsideGrid === 0 && tilesWithoutSource === 0 &&
    tilesWithoutResolution === 0 && badSha256 === 0 && badFileNames === 0 &&
    totalsConsistent && sizeBudgetPass && classCensusComplete && tileCount > 0;

  return {
    typeMatches,
    gridMatches,
    tileCount,
    uniqueTileIds: seen.size,
    duplicateTileIds,
    tilesOutsideGrid,
    tilesWithoutSource,
    tilesWithoutResolution,
    badSha256,
    badFileNames,
    totalsConsistent,
    sizeBudgetPass,
    storedMB: typeof totals.storedMB === "number" ? totals.storedMB : -1,
    landCells,
    minElevationM: typeof totals.minElevationM === "number" ? totals.minElevationM : null,
    maxElevationM: typeof totals.maxElevationM === "number" ? totals.maxElevationM : null,
    classCensusComplete,
    pass,
  };
}
