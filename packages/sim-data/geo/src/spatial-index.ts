/**
 * spatial-index.ts — province spatial index (WBS-008050).
 *
 * A uniform-grid index over province polygons answering the two GEO data
 * queries of the settlement pipeline:
 *
 *  - POINT-IN-PROVINCE: `queryProvinceAt(lon, lat)` returns THE province
 *    whose area contains the coordinate, or null at sea / outside the data
 *    extent. Provinces do not overlap (topology coverage, WBS-008018); a
 *    query point that lies exactly on a shared border can be reported by
 *    more than one province by the even-odd test — the DETERMINISTIC
 *    TIE-BREAK of the picking rules applies: the smallest provinceId wins
 *    (GEO#picking rule 2). The nearest-province fallback for points at sea
 *    is deliberately NOT implemented (task boundary of WBS-008050).
 *  - BBOX QUERY: `queryProvincesIntersecting([west, south, east, north])`
 *    returns every province whose CLOSED area intersects the CLOSED box,
 *    ascending by provinceId (the ID-ordered list the task mandates).
 *    Intersection semantics (documented, deterministic): a province
 *    intersects the box iff (a) any ring edge (outer or hole) intersects
 *    the closed box, or (b) any box corner lies inside the closed province
 *    area. (a) covers "polygon reaches into the box" and "polygon entirely
 *    inside the box"; (b) covers "box entirely inside the province" and
 *    "box encloses the province without touching any edge… which (a)
 *    already catches via in-box vertices; (b) is still required for the
 *    box-inside-area case". Hole rings participate in (a) because every
 *    point of a hole boundary is a boundary point of the province area
 *    (closed set); a box entirely inside a hole intersects nothing.
 *
 * GRID: a uniform cell raster over the FULL WGS84 longitude domain
 * [-180, 180] and the data latitude extent. Every province part (polygon
 * with holes) is inserted into every cell its bounding box touches, so a
 * cell list is a conservative SUPERSET of the provinces that can reach
 * into that cell; the exact predicates above run only on the candidates
 * of the one (point) or few (bbox) cells a query touches. Per-part bboxes
 * avoid the antimeridian problem for the world dataset (Natural Earth
 * rings are split at ±180); a part whose RAW longitude span exceeds 180
 * degrees (a wrapped ring) is inserted into the wrapped cell ranges
 * [east..180] and [-180..west] — the same antimeridian frame rule as the
 * derived bbox (WBS-008051). A query bbox with west > east is the wrapped
 * (antimeridian-crossing) form and is answered as the union of the two
 * sub-boxes [west..180] and [-180..east].
 *
 * Determinism: no clock, no entropy, no Map/Set iteration — the grid is a
 * plain array in raster order, cell lists are built by ascending-id
 * insertion and re-sorted/deduplicated, and every output list is walked in
 * index order (LINT-DET-DATE/RAND/ORDER; ADR-0004 spirit).
 */
import type { GeoJsonPolygon, GeoJsonPolygonGeometry } from "./measure.ts";

/** A province for indexing: stable id + polygonal geometry. */
export interface SpatialIndexFeature {
  provinceId: number;
  geometry: GeoJsonPolygonGeometry;
}

/** Options of the index build. */
export interface SpatialIndexOptions {
  /** Grid cell size in degrees (default 1). Smaller cells -> more cells,
   *  shorter candidate lists, slower build; larger cells -> the opposite. */
  cellSizeDeg?: number;
}

/** Default grid cell size (degrees) — a world admin-1 dataset balances
 *  build time and candidate-list length near 1 degree. */
export const DEFAULT_SPATIAL_CELL_SIZE_DEG = 1;

/** WGS84 longitude domain (degrees). */
export const LON_DOMAIN = 180;
/** WGS84 latitude domain (degrees). */
export const LAT_DOMAIN = 90;

/** Typed spatial-index errors (named codes, CS-09). */
export type SpatialIndexError =
  | { code: "GEO-SPX-ID-INVALID"; detail: string }
  | { code: "GEO-SPX-DUPLICATE-ID"; detail: string }
  | { code: "GEO-SPX-NULL-GEOMETRY"; detail: string }
  | { code: "GEO-SPX-CELL-INVALID"; detail: string }
  | { code: "GEO-SPX-QUERY-INVALID"; detail: string }
  | { code: "GEO-SPX-BBOX-INVALID"; detail: string };

/** Build report + grid characterization (no timing: determinism). */
export interface SpatialIndexReport {
  /** Indexed provinces. */
  featureCount: number;
  /** Applied cell size (degrees). */
  cellSizeDeg: number;
  /** Grid dimensions: width (x / longitude) and height (y / latitude). */
  gridWidth: number;
  gridHeight: number;
  /** Total grid cells (width * height). */
  gridCellCount: number;
  /** Cells holding at least one candidate. */
  populatedCellCount: number;
  /** Province insertions before dedup (sum of per-part cell coverage). */
  totalEntries: number;
  /** Province entries after dedup (sum of cell list lengths). */
  uniqueEntries: number;
  /** Longest cell candidate list (the p95 query driver). */
  maxCandidatesPerCell: number;
  /** Data extent [west, south, east, north] actually covered by parts. */
  dataExtent: [number, number, number, number];
  /** Parts skipped as degenerate (outer ring with < 3 distinct vertices). */
  degenerateParts: number;
}

/** Result of a point query: the containing province or null (sea/outside). */
export type SpatialPointResult =
  | { ok: true; provinceId: number | null }
  | { ok: false; error: SpatialIndexError };

/** Result of a bbox query: the intersecting province ids, ascending. */
export type SpatialBboxResult =
  | { ok: true; provinceIds: number[] }
  | { ok: false; error: SpatialIndexError };

export type SpatialIndexResult =
  | { ok: true; index: SpatialIndex }
  | { ok: false; error: SpatialIndexError };

/** The built index: evidence surfaces (report, cells) + the two queries. */
export interface SpatialIndex {
  readonly report: SpatialIndexReport;
  /**
   * Cell candidate lists in raster order (index = cellY * gridWidth + cellX).
   * Every non-null list is sorted ascending and duplicate-free — the
   * machine-checkable "0 unordered results" evidence of the acceptance.
   */
  readonly cells: (readonly number[] | null)[];
  /** The indexed provinces, ascending by id (evidence surface). */
  readonly provinceIds: readonly number[];
  queryProvinceAt(lon: number, lat: number): SpatialPointResult;
  queryProvincesIntersecting(bbox: [number, number, number, number]): SpatialBboxResult;
}

/** One indexed polygon part: rings (outer first, then holes) + bbox in
 *  the raw frame and the antimeridian (+360 west) frame. */
interface IndexedPart {
  rings: number[][][];
  west: number;
  south: number;
  east: number;
  north: number;
  wrappedWest: number;
  wrappedEast: number;
}

/** One indexed province (its parts, ascending id order in the array). */
interface IndexedProvince {
  provinceId: number;
  parts: IndexedPart[];
}

const MAX_ID = 4_294_967_295;

function partsOf(geometry: GeoJsonPolygonGeometry): GeoJsonPolygon[] {
  return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
}

/** Even-odd point-in-ring test on raw WGS84 coordinates (closed set:
 *  boundary points classify by the crossing parity, deterministic for a
 *  given ring+point — the same rule the brute-force reference uses). */
function ringContains(ring: number[][], lon: number, lat: number): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const pi = ring[i]!;
    const pj = ring[j]!;
    const yi = pi[1]!;
    const yj = pj[1]!;
    if ((yi > lat) !== (yj > lat)) {
      const xi = pi[0]!;
      const xj = pj[0]!;
      // x of the ring edge at y = lat
      const xAtLat = ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
      if (lon < xAtLat) inside = !inside;
    }
  }
  return inside;
}

/** Closed province-area containment: inside an outer ring of some part and
 *  inside no hole of that part (bbox-prefiltered per part). */
function provinceContains(province: IndexedProvince, lon: number, lat: number): boolean {
  for (let k = 0; k < province.parts.length; k++) {
    const part = province.parts[k]!;
    if (lon < part.west || lon > part.east || lat < part.south || lat > part.north) continue;
    const rings = part.rings;
    const outer = rings[0]!;
    if (!ringContains(outer, lon, lat)) continue;
    let inHole = false;
    for (let h = 1; h < rings.length; h++) {
      if (ringContains(rings[h]!, lon, lat)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

/** Liang–Barsky clip test: does the CLOSED segment (a,b) intersect the
 *  CLOSED axis-aligned box? Touching counts as intersecting. */
function segmentIntersectsBox(
  ax: number, ay: number, bx: number, by: number,
  minLon: number, minLat: number, maxLon: number, maxLat: number,
): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  let t0 = 0;
  let t1 = 1;
  // (p, q) pairs: left, right, bottom, top slabs
  const ps = [-dx, dx, -dy, dy];
  const qs = [ax - minLon, maxLon - ax, ay - minLat, maxLat - ay];
  for (let i = 0; i < 4; i++) {
    const p = ps[i]!;
    const q = qs[i]!;
    if (p === 0) {
      if (q < 0) return false; // parallel to the slab and strictly outside
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return true;
}

/** Does the CLOSED province area intersect the CLOSED non-wrapped box? */
function provinceIntersectsBox(
  province: IndexedProvince,
  west: number, south: number, east: number, north: number,
): boolean {
  for (let k = 0; k < province.parts.length; k++) {
    const part = province.parts[k]!;
    if (part.east < west || part.west > east || part.north < south || part.south > north) {
      continue;
    }
    // (a) any ring edge of this part intersects the closed box
    for (let r = 0; r < part.rings.length; r++) {
      const ring = part.rings[r]!;
      const n = ring.length;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const pi = ring[i]!;
        const pj = ring[j]!;
        if (
          segmentIntersectsBox(pj[0]!, pj[1]!, pi[0]!, pi[1]!, west, south, east, north)
        ) {
          return true;
        }
      }
    }
  }
  // (b) any box corner inside the closed province area (box-inside-area)
  return (
    provinceContains(province, west, south) ||
    provinceContains(province, east, south) ||
    provinceContains(province, west, north) ||
    provinceContains(province, east, north)
  );
}

/**
 * Longitude cell ranges covered by a part. A part with a raw longitude
 * span > 180 degrees is AMBIGUOUS and is classified by the antimeridian
 * frame rule (WBS-008051): shift west-hemisphere longitudes by +360 and
 * compare spans —
 *   - GENUINE WRAP (wrapped span < 180): the part hugs the antimeridian;
 *     its covered raw ranges are [wrappedWest..180] and
 *     [-180..wrappedEast-360]. (The exact predicates still evaluate RAW
 *     coordinates — the documented limitation; zero genuine wraps exist
 *     in the committed dataset, verified by TC-0421.)
 *   - POLE-SPANNING BAND (wrapped span >= 180, e.g. the Antarctica
 *     feature): the part reaches every longitude; the conservative cover
 *     is the FULL domain [-180..180].
 */
function lonCoverRanges(
  west: number,
  east: number,
  wrappedWest: number,
  wrappedEast: number,
): [number, number][] {
  if (east - west <= LON_DOMAIN) return [[west, east]];
  if (wrappedEast - wrappedWest < LON_DOMAIN) {
    return [
      [wrappedWest, LON_DOMAIN],
      [-LON_DOMAIN, wrappedEast - 2 * LON_DOMAIN],
    ];
  }
  return [[-LON_DOMAIN, LON_DOMAIN]];
}

interface GridGeometry {
  cellSize: number;
  /** Latitude origin = data south (cells span the data lat extent). */
  south: number;
  north: number;
  width: number;
  height: number;
}

function cellXOf(geometry: GridGeometry, lon: number): number {
  const raw = Math.floor((lon + LON_DOMAIN) / geometry.cellSize);
  return raw < 0 ? 0 : raw >= geometry.width ? geometry.width - 1 : raw;
}

function cellYOf(geometry: GridGeometry, lat: number): number {
  const raw = Math.floor((lat - geometry.south) / geometry.cellSize);
  return raw < 0 ? 0 : raw >= geometry.height ? geometry.height - 1 : raw;
}

/** Collect the candidate cell indexes of a longitude range. */
function cellXRange(geometry: GridGeometry, fromLon: number, toLon: number): number[] {
  const xs: number[] = [];
  const x0 = cellXOf(geometry, fromLon);
  const x1 = cellXOf(geometry, toLon);
  for (let x = x0; x <= x1; x++) xs.push(x);
  return xs;
}

/** Sort a cell list ascending and remove duplicates in place (a province
 *  with several parts in one cell is inserted once per part). */
function sortDedup(list: number[]): number[] {
  list.sort((a, b) => a - b);
  let w = 0;
  for (let r = 0; r < list.length; r++) {
    if (w === 0 || list[r]! > list[w - 1]!) {
      list[w] = list[r]!;
      w++;
    }
  }
  list.length = w;
  return list;
}

/**
 * Build the spatial index over a province collection.
 *
 * Input order is irrelevant: provinces are indexed ascending by
 * provinceId and every output list is ID-ordered. Duplicate ids, invalid
 * ids (non-uint32, zero), null geometries and non-positive cell sizes are
 * refused with typed errors.
 */
export function buildSpatialIndex(
  features: SpatialIndexFeature[],
  options?: SpatialIndexOptions,
): SpatialIndexResult {
  const cellSize = options?.cellSizeDeg ?? DEFAULT_SPATIAL_CELL_SIZE_DEG;
  if (!Number.isFinite(cellSize) || cellSize <= 0) {
    return {
      ok: false,
      error: {
        code: "GEO-SPX-CELL-INVALID",
        detail: `cellSizeDeg must be a finite number > 0, got ${cellSize}`,
      },
    };
  }

  // ---- validation + ascending-id ordering --------------------------------
  const ordered: SpatialIndexFeature[] = features.slice();
  ordered.sort((a, b) => a.provinceId - b.provinceId);
  for (let i = 0; i < ordered.length; i++) {
    const f = ordered[i]!;
    if (!Number.isInteger(f.provinceId) || f.provinceId < 1 || f.provinceId > MAX_ID) {
      return {
        ok: false,
        error: {
          code: "GEO-SPX-ID-INVALID",
          detail: `provinceId must be an integer in 1..${MAX_ID}, got ${f.provinceId}`,
        },
      };
    }
    if (i > 0 && ordered[i - 1]!.provinceId === f.provinceId) {
      return {
        ok: false,
        error: {
          code: "GEO-SPX-DUPLICATE-ID",
          detail: `provinceId ${f.provinceId} appears more than once`,
        },
      };
    }
    if (f.geometry === null || f.geometry === undefined) {
      return {
        ok: false,
        error: {
          code: "GEO-SPX-NULL-GEOMETRY",
          detail: `province ${f.provinceId} has null geometry`,
        },
      };
    }
  }

  // ---- per-province part indexing ----------------------------------------
  let degenerateParts = 0;
  const provinces: IndexedProvince[] = [];
  let south = Infinity;
  let north = -Infinity;
  for (let i = 0; i < ordered.length; i++) {
    const f = ordered[i]!;
    const parts: IndexedPart[] = [];
    for (const rawPart of partsOf(f.geometry)) {
      // skip degenerate parts: an outer ring with < 3 distinct vertices
      // can never contain a point nor carry an edge that spans area
      const outer = rawPart[0] ?? [];
      if (outer.length < 4) {
        degenerateParts++;
        continue;
      }
      let w = Infinity, s = Infinity, e = -Infinity, n2 = -Infinity;
      let ww = Infinity, we = -Infinity; // antimeridian frame (west-hemisphere lons +360)
      for (const ring of rawPart) {
        for (const p of ring) {
          const lon = p[0]!;
          const lat = p[1]!;
          if (lon < w) w = lon;
          if (lon > e) e = lon;
          if (lat < s) s = lat;
          if (lat > n2) n2 = lat;
          const wrappedLon = lon < 0 ? lon + 2 * LON_DOMAIN : lon;
          if (wrappedLon < ww) ww = wrappedLon;
          if (wrappedLon > we) we = wrappedLon;
        }
      }
      if (!Number.isFinite(w)) {
        degenerateParts++;
        continue;
      }
      if (s < south) south = s;
      if (n2 > north) north = n2;
      parts.push({
        rings: rawPart,
        west: w,
        south: s,
        east: e,
        north: n2,
        wrappedWest: ww,
        wrappedEast: we,
      });
    }
    provinces.push({ provinceId: f.provinceId, parts });
  }

  // ---- grid geometry ------------------------------------------------------
  let geometry: GridGeometry;
  if (!Number.isFinite(south) || !Number.isFinite(north) || north < south) {
    // no usable part at all: a degenerate 1-cell grid answers null/[]
    geometry = { cellSize, south: -LAT_DOMAIN, north: LAT_DOMAIN, width: 1, height: 1 };
    south = -LAT_DOMAIN;
    north = LAT_DOMAIN;
  } else {
    const width = Math.max(1, Math.ceil((2 * LON_DOMAIN) / cellSize));
    const height = Math.max(1, Math.ceil((north - south) / cellSize));
    geometry = { cellSize, south, north, width, height };
  }

  // ---- insertion (ascending province id => cell lists come out sorted) ----
  const cells: (number[] | null)[] = new Array(geometry.width * geometry.height).fill(null);
  let totalEntries = 0;
  for (let p = 0; p < provinces.length; p++) {
    const province = provinces[p]!;
    for (let k = 0; k < province.parts.length; k++) {
      const part = province.parts[k]!;
      const y0 = cellYOf(geometry, part.south);
      const y1 = cellYOf(geometry, part.north);
      const lonRanges = lonCoverRanges(part.west, part.east, part.wrappedWest, part.wrappedEast);
      for (const [fromLon, toLon] of lonRanges) {
        const xs = cellXRange(geometry, fromLon, toLon);
        for (let y = y0; y <= y1; y++) {
          const rowBase = y * geometry.width;
          for (let xi = 0; xi < xs.length; xi++) {
            const cellIndex = rowBase + xs[xi]!;
            let list = cells[cellIndex];
            if (!list) {
              list = [];
              cells[cellIndex] = list;
            }
            list.push(province.provinceId);
            totalEntries++;
          }
        }
      }
    }
  }

  // sort + dedup every populated cell (defensive: input is ascending, but
  // duplicates from multi-part provinces must collapse)
  let populatedCellCount = 0;
  let uniqueEntries = 0;
  let maxCandidatesPerCell = 0;
  for (let c = 0; c < cells.length; c++) {
    const list = cells[c];
    if (!list) continue;
    sortDedup(list);
    populatedCellCount++;
    uniqueEntries += list.length;
    if (list.length > maxCandidatesPerCell) maxCandidatesPerCell = list.length;
  }

  const index: SpatialIndex = {
    report: {
      featureCount: provinces.length,
      cellSizeDeg: cellSize,
      gridWidth: geometry.width,
      gridHeight: geometry.height,
      gridCellCount: geometry.width * geometry.height,
      populatedCellCount,
      totalEntries,
      uniqueEntries,
      maxCandidatesPerCell,
      // the grid spans the full WGS84 longitude domain and the data
      // latitude extent (documented grid geometry)
      dataExtent: [-LON_DOMAIN, south, LON_DOMAIN, north],
      degenerateParts,
    },
    cells,
    provinceIds: provinces.map((p) => p.provinceId),
    queryProvinceAt(lon: number, lat: number): SpatialPointResult {
      if (
        !Number.isFinite(lon) || !Number.isFinite(lat) ||
        lon < -LON_DOMAIN || lon > LON_DOMAIN || lat < -LAT_DOMAIN || lat > LAT_DOMAIN
      ) {
        return {
          ok: false,
          error: {
            code: "GEO-SPX-QUERY-INVALID",
            detail: `query coordinate must be finite and inside WGS84, got (${lon}, ${lat})`,
          },
        };
      }
      if (provinces.length === 0) return { ok: true, provinceId: null };
      if (lat < south || lat > north) return { ok: true, provinceId: null };
      const list = cells[cellYOf(geometry, lat) * geometry.width + cellXOf(geometry, lon)];
      if (!list) return { ok: true, provinceId: null };
      // candidates are ascending: the FIRST containment hit is the smallest
      // id — the deterministic shared-border tie-break of GEO#picking
      for (let i = 0; i < list.length; i++) {
        const id = list[i]!;
        const province = provinces[ordinalOf(provinces, id)];
        if (province && provinceContains(province, lon, lat)) {
          return { ok: true, provinceId: id };
        }
      }
      return { ok: true, provinceId: null };
    },
    queryProvincesIntersecting(bbox: [number, number, number, number]): SpatialBboxResult {
      const [west, southB, east, northB] = bbox;
      if (
        !Number.isFinite(west) || !Number.isFinite(southB) ||
        !Number.isFinite(east) || !Number.isFinite(northB) ||
        southB > northB ||
        west < -LON_DOMAIN || east > LON_DOMAIN ||
        southB < -LAT_DOMAIN || northB > LAT_DOMAIN
      ) {
        return {
          ok: false,
          error: {
            code: "GEO-SPX-BBOX-INVALID",
            detail:
              `bbox must be [west, south, east, north] with finite WGS84 values and ` +
              `south <= north (west > east is the antimeridian-wrap form), got [${west}, ${southB}, ${east}, ${northB}]`,
          },
        };
      }
      if (provinces.length === 0) return { ok: true, provinceIds: [] };
      if (southB > north || northB < south) return { ok: true, provinceIds: [] };
      // wrapped boxes split into [west..180] and [-180..east]; the plain
      // form is a single range
      const lonRanges: [number, number][] =
        west > east
          ? [[west, LON_DOMAIN], [-LON_DOMAIN, east]]
          : [[west, east]];
      // candidate collection over the covered cells (plain array marks,
      // ordinal walk => ascending output, 0 unordered results)
      const seen = new Uint8Array(provinces.length);
      const y0 = cellYOf(geometry, Math.max(southB, south));
      const y1 = cellYOf(geometry, Math.min(northB, north));
      for (const [fromLon, toLon] of lonRanges) {
        const xs = cellXRange(geometry, fromLon, toLon);
        for (let y = y0; y <= y1; y++) {
          const rowBase = y * geometry.width;
          for (let xi = 0; xi < xs.length; xi++) {
            const list = cells[rowBase + xs[xi]!];
            if (!list) continue;
            for (let i = 0; i < list.length; i++) {
              const ord = ordinalOf(provinces, list[i]!);
              if (ord >= 0) seen[ord] = 1;
            }
          }
        }
      }
      // exact predicate per candidate, ascending id order
      const result: number[] = [];
      for (let p = 0; p < provinces.length; p++) {
        if (seen[p] !== 1) continue;
        const province = provinces[p]!;
        let hit = false;
        for (const [fromLon, toLon] of lonRanges) {
          if (provinceIntersectsBox(province, fromLon, southB, toLon, northB)) {
            hit = true;
            break;
          }
        }
        if (hit) result.push(province.provinceId);
      }
      return { ok: true, provinceIds: result };
    },
  };
  return { ok: true, index };
}

/** Ordinal of a province id inside the ascending provinces array. */
function ordinalOf(provinces: IndexedProvince[], id: number): number {
  // provinces are sorted ascending by id; binary search
  let lo = 0;
  let hi = provinces.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const midId = provinces[mid]!.provinceId;
    if (midId === id) return mid;
    if (midId < id) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}
