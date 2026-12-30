/**
 * sample.ts — the elevation/land-cover sampling query (WBS-008053, P05
 * wave 9).
 *
 * WHAT THIS MODULE IS. The read side of the two committed raster products
 * (the GEO.023 terrain tiles and the GEO.024 land-cover tiles of P05 wave
 * 8, WBS-008024/008025):
 *
 *  - POINT QUERY — one coordinate returns the elevation (int16 metres, the
 *    rint of ETOPO 2022) AND the land-cover class (frozen 18-class legend,
 *    with key/names/colour token). The query is cell-centre based on the
 *    shared 30-arcsecond grid: lon/lat -> global cell -> 5-degree tile ->
 *    value. Coordinates are NEVER answered with a silent null: an in-world
 *    coordinate whose tile does not exist (all-water tile) or whose cell
 *    carries the sentinel (outside the province extent — e.g. the Caspian,
 *    an international sea inside no province) returns an EXPLICIT unknown
 *    with its reason; a coordinate outside the world domain is a typed
 *    refusal (acceptance: "100% of coordinates outside raster extent
 *    return an explicit unknown; 0 silent nulls").
 *
 *  - PROVINCE AGGREGATE — per-province summary statistics over the SAME
 *    rasters: the mean/min/max elevation over the province's land cells
 *    and the land-cover class shares, both computed over exactly the cells
 *    whose CENTRE falls inside the province polygon (the same cell-centre
 *    rule the raster build used, re-implemented here as an even-odd
 *    scanline fill — no third-party geometry dependency in the leaf geo
 *    package). Gameplay effects of land cover are NOT part of this module
 *    (owning domains, per the WBS-008025 boundary).
 *
 * WHAT THIS MODULE IS NOT. It is not a cache (the tile cache is WBS-008030;
 * the candidate-grid cache is WBS-008029) and it does no hillshade/tint
 * work (ART.013). It never reads the filesystem: the caller injects a tile
 * reader (the hermetic tests inject the committed artifacts via the test
 * helper; the runtime injects its loader), so the module stays a pure,
 * dependency-free leaf. A tile the reader cannot serve is reported as
 * tile-absent — never as data.
 *
 * Every rejection is TYPED (named codes, CS-09) and names the offending
 * input. The module never throws and never mutates its inputs.
 * Determinism: no clock, no entropy, no Map/Set ITERATION
 * (LINT-DET-DATE/RAND/ORDER) — tiles are visited in row-major order,
 * shares are rounded to 6 decimals and sorted by (share desc, classId asc).
 */
import {
  ELEVATION_NO_DATA,
  LANDCOVER_NO_DATA,
  LANDCOVER_LEGEND,
  RASTER_TILE_GRID,
  inflateElevationTile,
  inflateLandCoverTile,
  type RasterManifestTileRow,
} from "./raster-records.ts";

// ---- injected dependencies ---------------------------------------------------

/**
 * Reads the raw bytes of a committed raster tile file (e.g.
 * "tiles/r09c46.bin"); null when the file does not exist.
 */
export type RasterTileReader = (
  product: "terrain" | "landcover",
  tileFile: string,
) => Uint8Array | null;

/** The manifest tile ledgers of the two committed raster products. */
export interface RasterSamplingInputs {
  readTile: RasterTileReader;
  terrainTiles: readonly RasterManifestTileRow[];
  landcoverTiles: readonly RasterManifestTileRow[];
}

// ---- typed error codes -------------------------------------------------------

export type SampleErrorCode =
  | "GEO-SAMPLE-OUT-OF-GRID"
  | "GEO-SAMPLE-NO-TILES"
  | "GEO-SAMPLE-NO-GEOMETRY"
  | "GEO-SAMPLE-EMPTY-GEOMETRY"
  | "GEO-SAMPLE-NO-LAND-CELLS";

export interface SampleError {
  code: SampleErrorCode;
  detail: string;
}

// ---- point query -------------------------------------------------------------

export interface LandCoverClassRef {
  classId: number;
  key: string;
  nameEn: string;
  nameFa: string;
  colourToken: string;
}

/** The land-cover value of a point sample. */
export type LandCoverSample =
  | ({ status: "sampled" } & LandCoverClassRef)
  | { status: "unknown"; reason: "tile-absent" | "sentinel-cell" };

/** The elevation value of a point sample. */
export type ElevationSample =
  | { status: "sampled"; valueM: number }
  | { status: "unknown"; reason: "tile-absent" | "sentinel-cell" };

export interface PointSample {
  lon: number;
  lat: number;
  /** Global 30-arcsecond cell coordinates (row 0 = 90N, col 0 = 180W). */
  cellRow: number;
  cellCol: number;
  /** The 5-degree tile id (e.g. "r09c46"). */
  tileId: string;
  elevation: ElevationSample;
  landCover: LandCoverSample;
}

const CELLS_PER_DEG = 3600 / RASTER_TILE_GRID.cellSizeArcSec; // 120
const GLOBAL_ROWS = RASTER_TILE_GRID.tileRows * RASTER_TILE_GRID.tileHeightCells; // 21600
const GLOBAL_COLS = RASTER_TILE_GRID.tileCols * RASTER_TILE_GRID.tileWidthCells; // 43200

function legendRefOf(classId: number): LandCoverClassRef {
  for (const c of LANDCOVER_LEGEND) {
    if (c.id === classId) {
      return { classId: c.id, key: c.key, nameEn: c.nameEn, nameFa: c.nameFa, colourToken: c.colourToken };
    }
  }
  // unreachable for committed tiles: inflateLandCoverTile rejects unlisted ids
  return { classId, key: `unknown-${classId}`, nameEn: `unknown class ${classId}`, nameFa: `کلاس ناشناخته ${classId}`, colourToken: "" };
}

// ---- the sampling service ----------------------------------------------------

export interface RasterSampling {
  /** One coordinate -> elevation + land cover (explicit unknowns, never null). */
  samplePoint(lon: number, lat: number): { ok: true; result: PointSample } | { ok: false; error: SampleError };
  /** Per-province mean/min/max elevation + land-cover class shares. */
  aggregateProvince(province: ProvinceAggregateInput): { ok: true; aggregate: ProvinceRasterAggregate } | { ok: false; error: SampleError };
}

/** A province for aggregation: its stable id and its GeoJSON geometry. */
export interface ProvinceAggregateInput {
  provinceId: number;
  name: string;
  geometry: { type: "Polygon" | "MultiPolygon"; coordinates: unknown } | null;
}

export interface ProvinceElevationStats {
  meanM: number;
  minM: number;
  maxM: number;
  cells: number;
}

export interface LandCoverShare {
  classId: number;
  key: string;
  nameEn: string;
  nameFa: string;
  colourToken: string;
  cells: number;
  /** Share of the province's sampled land-cover cells, rounded to 6 decimals. */
  share: number;
}

export interface ProvinceRasterAggregate {
  provinceId: number;
  name: string;
  /** Cells whose centre falls inside the province polygon (even-odd rule). */
  geometryCells: number;
  /** Geometry cells the terrain raster actually answered (non-sentinel). */
  elevationCells: number;
  /** Geometry cells the land-cover raster actually answered (non-sentinel). */
  landCoverCells: number;
  /** Geometry cells whose raster value was the sentinel (disagreement count). */
  sentinelDisagreementCells: number;
  tilesRead: number;
  elevation: ProvinceElevationStats | null;
  /** Sorted by share descending, tie by classId ascending; only non-zero. */
  landCoverShares: LandCoverShare[];
}

/**
 * Build the sampling service over the injected tile reader and manifest
 * ledgers. The ledgers decide tile existence (a tile absent from the
 * committed product IS the "outside raster extent" answer for its area).
 */
export function createRasterSampling(inputs: RasterSamplingInputs): RasterSampling | { ok: false; error: SampleError } {
  if (!Array.isArray(inputs.terrainTiles) || inputs.terrainTiles.length === 0 ||
    !Array.isArray(inputs.landcoverTiles) || inputs.landcoverTiles.length === 0) {
    return {
      ok: false,
      error: { code: "GEO-SAMPLE-NO-TILES", detail: "the raster manifest ledgers are empty — the sampling query needs the committed terrain/land-cover tile sets" },
    };
  }
  const terrainByTileId = new Map<string, RasterManifestTileRow>();
  for (const t of inputs.terrainTiles) terrainByTileId.set(t.id, t);
  const landcoverByTileId = new Map<string, RasterManifestTileRow>();
  for (const t of inputs.landcoverTiles) landcoverByTileId.set(t.id, t);

  function samplePoint(lon: number, lat: number): { ok: true; result: PointSample } | { ok: false; error: SampleError } {
    if (typeof lon !== "number" || !Number.isFinite(lon) || typeof lat !== "number" || !Number.isFinite(lat) ||
      lon < -180 || lon >= 180 || lat <= -90 || lat >= 90) {
      return {
        ok: false,
        error: {
          code: "GEO-SAMPLE-OUT-OF-GRID",
          detail: `coordinate (${lon}, ${lat}) is outside the world domain lon [-180, 180), lat (-90, 90) of the 30-arcsecond grid`,
        },
      };
    }
    const cellRow = Math.floor((90 - lat) * CELLS_PER_DEG);
    const cellCol = Math.floor((lon + 180) * CELLS_PER_DEG);
    const tileRow = Math.floor(cellRow / RASTER_TILE_GRID.tileHeightCells);
    const tileCol = Math.floor(cellCol / RASTER_TILE_GRID.tileWidthCells);
    // manifest ledger ids are the zero-padded build format r01c15 (build-geo-rasters-py tid)
    const tileId = `r${String(tileRow).padStart(2, "0")}c${String(tileCol).padStart(2, "0")}`;
    const inRow = cellRow % RASTER_TILE_GRID.tileHeightCells;
    const inCol = cellCol % RASTER_TILE_GRID.tileWidthCells;
    const cellIndex = inRow * RASTER_TILE_GRID.tileWidthCells + inCol;

    let elevation: ElevationSample;
    const terrainRow = terrainByTileId.get(tileId);
    const terrainBytes = terrainRow === undefined ? null : inputs.readTile("terrain", terrainRow.file);
    if (terrainBytes === null) {
      elevation = { status: "unknown", reason: "tile-absent" };
    } else {
      const dec = inflateElevationTile(terrainBytes);
      if (!dec.ok) {
        elevation = { status: "unknown", reason: "tile-absent" };
      } else {
        const v = dec.tile.values[cellIndex]!;
        elevation = v === ELEVATION_NO_DATA ? { status: "unknown", reason: "sentinel-cell" } : { status: "sampled", valueM: v };
      }
    }

    let landCover: LandCoverSample;
    const lcRow = landcoverByTileId.get(tileId);
    const lcBytes = lcRow === undefined ? null : inputs.readTile("landcover", lcRow.file);
    if (lcBytes === null) {
      landCover = { status: "unknown", reason: "tile-absent" };
    } else {
      const dec = inflateLandCoverTile(lcBytes);
      if (!dec.ok) {
        landCover = { status: "unknown", reason: "tile-absent" };
      } else {
        const v = dec.tile.values[cellIndex]!;
        landCover = v === LANDCOVER_NO_DATA ? { status: "unknown", reason: "sentinel-cell" } : { status: "sampled", ...legendRefOf(v) };
      }
    }

    return {
      ok: true,
      result: { lon, lat, cellRow, cellCol, tileId, elevation, landCover },
    };
  }

  function aggregateProvince(
    province: ProvinceAggregateInput,
  ): { ok: true; aggregate: ProvinceRasterAggregate } | { ok: false; error: SampleError } {
    if (province.geometry == null) {
      return {
        ok: false,
        error: { code: "GEO-SAMPLE-NO-GEOMETRY", detail: `province ${province.provinceId} (${province.name}) carries null geometry — nothing to aggregate` },
      };
    }
    const rings = collectRings(province.geometry);
    if (rings.length === 0) {
      return {
        ok: false,
        error: { code: "GEO-SAMPLE-EMPTY-GEOMETRY", detail: `province ${province.provinceId} (${province.name}) carries no rings` },
      };
    }
    const bbox = bboxOfRings(rings);
    if (bbox === null) {
      return {
        ok: false,
        error: { code: "GEO-SAMPLE-EMPTY-GEOMETRY", detail: `province ${province.provinceId} (${province.name}) rings carry no vertices` },
      };
    }
    const rowStart = clampInt(Math.floor((90 - bbox.north) * CELLS_PER_DEG), 0, GLOBAL_ROWS - 1);
    const rowEnd = clampInt(Math.ceil((90 - bbox.south) * CELLS_PER_DEG), 0, GLOBAL_ROWS);
    const colStart = clampInt(Math.floor((bbox.west + 180) * CELLS_PER_DEG), 0, GLOBAL_COLS - 1);
    const colEnd = clampInt(Math.ceil((bbox.east + 180) * CELLS_PER_DEG), 0, GLOBAL_COLS);
    if (rowEnd <= rowStart || colEnd <= colStart) {
      return {
        ok: false,
        error: { code: "GEO-SAMPLE-NO-LAND-CELLS", detail: `province ${province.provinceId} (${province.name}) covers no grid cell centres` },
      };
    }

    // even-odd scanline: for every cell row, the x-crossings of every ring
    // edge with the row's cell-centre latitude, sorted; cells between
    // crossing pairs are inside (the same cell-centre rule the raster build
    // used — holes included via even-odd counting). Crossings are computed
    // ONCE per row, before the tile loop.
    const edges = edgesOfRings(rings);
    const rowCrossings: number[][] = new Array(rowEnd - rowStart);
    for (let r = rowStart; r < rowEnd; r++) {
      const latC = 90 - (r + 0.5) / CELLS_PER_DEG;
      rowCrossings[r - rowStart] = crossingsAt(edges, latC);
    }

    let elevationSum = 0;
    let elevationCells = 0;
    let elevationMin = Number.POSITIVE_INFINITY;
    let elevationMax = Number.NEGATIVE_INFINITY;
    let landCoverCells = 0;
    let sentinelDisagreementCells = 0;
    let tilesRead = 0;
    const classCells = new Array<number>(LANDCOVER_LEGEND.length).fill(0);
    const classIndexOf = new Map<number, number>();
    for (let i = 0; i < LANDCOVER_LEGEND.length; i++) classIndexOf.set(LANDCOVER_LEGEND[i]!.id, i);
    let geometryCells = 0;

    // iterate the tiles that intersect the bbox, row-major; each tile is
    // read at most once
    const tileRowStart = Math.floor(rowStart / RASTER_TILE_GRID.tileHeightCells);
    const tileRowEnd = Math.ceil(rowEnd / RASTER_TILE_GRID.tileHeightCells);
    const tileColStart = Math.floor(colStart / RASTER_TILE_GRID.tileWidthCells);
    const tileColEnd = Math.ceil(colEnd / RASTER_TILE_GRID.tileWidthCells);
    for (let tr = tileRowStart; tr < tileRowEnd; tr++) {
      for (let tc = tileColStart; tc < tileColEnd; tc++) {
        const tileId = `r${String(tr).padStart(2, "0")}c${String(tc).padStart(2, "0")}`;
        const terrainRow = terrainByTileId.get(tileId);
        const lcRow = landcoverByTileId.get(tileId);
        const terrainBytes = terrainRow === undefined ? null : inputs.readTile("terrain", terrainRow.file);
        const lcBytes = lcRow === undefined ? null : inputs.readTile("landcover", lcRow.file);
        let terrainValues: Int16Array | null = null;
        if (terrainBytes !== null) {
          const dec = inflateElevationTile(terrainBytes);
          if (dec.ok) terrainValues = dec.tile.values;
        }
        let lcValues: Uint8Array | null = null;
        if (lcBytes !== null) {
          const dec = inflateLandCoverTile(lcBytes);
          if (dec.ok) lcValues = dec.tile.values;
        }
        if (terrainValues === null && lcValues === null) continue; // an all-water tile
        tilesRead += 1;

        const localRowStart = Math.max(rowStart, tr * RASTER_TILE_GRID.tileHeightCells);
        const localRowEnd = Math.min(rowEnd, (tr + 1) * RASTER_TILE_GRID.tileHeightCells);
        const localColStart = Math.max(colStart, tc * RASTER_TILE_GRID.tileWidthCells);
        const localColEnd = Math.min(colEnd, (tc + 1) * RASTER_TILE_GRID.tileWidthCells);
        for (let r = localRowStart; r < localRowEnd; r++) {
          const crossings = rowCrossings[r - rowStart]!;
          if (crossings.length === 0) continue;
          let inside = false;
          let runStart = 0;
          for (let ci = 0; ci <= crossings.length; ci++) {
            const x = ci === crossings.length ? Number.POSITIVE_INFINITY : crossings[ci]!;
            if (inside) {
              // cells whose centre lies in [runStart, x)
              const cFrom = Math.max(localColStart, Math.ceil((runStart + 180) * CELLS_PER_DEG - 0.5));
              const cTo = Math.min(localColEnd, Math.ceil((x + 180) * CELLS_PER_DEG - 0.5));
              for (let c = cFrom; c < cTo; c++) {
                geometryCells += 1;
                const cellIndex = (r % RASTER_TILE_GRID.tileHeightCells) * RASTER_TILE_GRID.tileWidthCells + (c % RASTER_TILE_GRID.tileWidthCells);
                if (terrainValues !== null) {
                  const v = terrainValues[cellIndex]!;
                  if (v === ELEVATION_NO_DATA) {
                    sentinelDisagreementCells += 1;
                  } else {
                    elevationSum += v;
                    elevationCells += 1;
                    if (v < elevationMin) elevationMin = v;
                    if (v > elevationMax) elevationMax = v;
                  }
                }
                if (lcValues !== null) {
                  const v = lcValues[cellIndex]!;
                  if (v === LANDCOVER_NO_DATA) {
                    sentinelDisagreementCells += 1;
                  } else {
                    landCoverCells += 1;
                    const idx = classIndexOf.get(v);
                    if (idx !== undefined) classCells[idx] = (classCells[idx] ?? 0) + 1;
                  }
                }
              }
              inside = false;
            } else if (ci < crossings.length) {
              inside = true;
              runStart = x;
            }
          }
        }
      }
    }

    if (geometryCells === 0) {
      return {
        ok: false,
        error: { code: "GEO-SAMPLE-NO-LAND-CELLS", detail: `province ${province.provinceId} (${province.name}) covers no grid cell centres` },
      };
    }
    const elevation: ProvinceElevationStats | null =
      elevationCells > 0
        ? {
            meanM: Math.round((elevationSum / elevationCells) * 1000) / 1000,
            minM: elevationMin,
            maxM: elevationMax,
            cells: elevationCells,
          }
        : null;
    const shares: LandCoverShare[] = [];
    for (let i = 0; i < LANDCOVER_LEGEND.length; i++) {
      const cells = classCells[i]!;
      if (cells === 0) continue;
      const c = LANDCOVER_LEGEND[i]!;
      shares.push({
        classId: c.id,
        key: c.key,
        nameEn: c.nameEn,
        nameFa: c.nameFa,
        colourToken: c.colourToken,
        cells,
        share: Math.round((cells / landCoverCells) * 1e6) / 1e6,
      });
    }
    shares.sort((a, b) => (b.share !== a.share ? b.share - a.share : a.classId - b.classId));
    return {
      ok: true,
      aggregate: {
        provinceId: province.provinceId,
        name: province.name,
        geometryCells,
        elevationCells,
        landCoverCells,
        sentinelDisagreementCells,
        tilesRead,
        elevation,
        landCoverShares: shares,
      },
    };
  }

  return { samplePoint, aggregateProvince };
}

// ---- scanline geometry helpers (no geometry dependency in the leaf) ----------

type Ring = number[][]; // [[lon, lat], ...]
type Edge = { x1: number; y1: number; x2: number; y2: number };

function collectRings(geometry: { type: "Polygon" | "MultiPolygon"; coordinates: unknown }): Ring[] {
  const rings: Ring[] = [];
  const walkPolygon = (polygon: unknown): void => {
    if (!Array.isArray(polygon)) return;
    for (const ring of polygon) {
      if (!Array.isArray(ring)) continue;
      const pts: number[][] = [];
      for (const p of ring) {
        if (Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number") pts.push([p[0], p[1]]);
      }
      if (pts.length >= 3) rings.push(pts);
    }
  };
  if (geometry.type === "Polygon") {
    walkPolygon(geometry.coordinates);
  } else if (geometry.type === "MultiPolygon" && Array.isArray(geometry.coordinates)) {
    for (const polygon of geometry.coordinates) walkPolygon(polygon);
  }
  return rings;
}

function bboxOfRings(rings: Ring[]): { west: number; south: number; east: number; north: number } | null {
  let west = Number.POSITIVE_INFINITY;
  let south = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  let seen = 0;
  for (const ring of rings) {
    for (const p of ring) {
      seen += 1;
      if (p[0]! < west) west = p[0]!;
      if (p[0]! > east) east = p[0]!;
      if (p[1]! < south) south = p[1]!;
      if (p[1]! > north) north = p[1]!;
    }
  }
  if (seen === 0) return null;
  return { west, south, east, north };
}

function edgesOfRings(rings: Ring[]): Edge[] {
  const edges: Edge[] = [];
  for (const ring of rings) {
    const m = ring.length;
    for (let i = 0; i < m; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % m]!;
      if (a[1] === b[1]) continue; // horizontal edge: no crossing contribution
      edges.push({ x1: a[0]!, y1: a[1]!, x2: b[0]!, y2: b[1]! });
    }
  }
  return edges;
}

/**
 * Sorted x-crossings of the edges with the latitude y (half-open rule:
 * an edge contributes iff it strictly straddles y, so vertices are counted
 * exactly once). Even-odd pairing of the sorted crossings decides inside.
 */
function crossingsAt(edges: Edge[], y: number): number[] {
  const xs: number[] = [];
  for (const e of edges) {
    const y1 = e.y1;
    const y2 = e.y2;
    if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
      xs.push(e.x1 + ((y - y1) * (e.x2 - e.x1)) / (y2 - y1));
    }
  }
  xs.sort((a, b) => a - b);
  return xs;
}

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : Math.floor(v);
}
