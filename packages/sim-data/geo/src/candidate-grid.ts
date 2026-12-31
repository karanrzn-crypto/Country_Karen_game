/**
 * candidate-grid.ts — the per-province candidate lattice (WBS-008029, P05
 * wave 9).
 *
 * WHAT THIS MODULE IS. The geometric substrate for provincial candidate
 * placement (the cells provinces offer to the URB districting and the POP
 * settlement systems downstream): for one province, a geographically
 * UNIFORM lattice of candidate cell CENTRES at the proposed 5 km spacing —
 *
 *  - the LATITUDE step is 5 km along the meridian (the constant
 *    KM_PER_DEGREE_LATITUDE of the measurement module);
 *  - the LONGITUDE step is recomputed at each row's own latitude
 *    (5 km along that parallel), so the spacing holds at any latitude —
 *    a square degree is not a square kilometre, and the lattice never
 *    compresses toward the poles;
 *  - cells are the lattice positions whose CENTRE falls inside the
 *    province polygon (the same cell-centre rule the raster build used,
 *    re-implemented as an even-odd scanline — no third-party geometry
 *    dependency in the leaf geo package);
 *  - a province whose bbox is non-degenerate but too small to catch a
 *    centre still yields exactly ONE candidate (its first ring vertex —
 *    a point that is ON the province by construction), so every walkable
 *    province offers at least one candidate; a DEGENERATE (zero-size)
 *    bbox is a typed refusal, never an empty grid masquerading as data.
 *
 * Cells carry stable canonical ids — "g<provinceId>r<row>c<col>" — lattice
 * indices, never a sequence: the id survives regeneration and cache
 * eviction, and two provinces can never mint the same id.
 *
 * WHAT THIS MODULE IS NOT. It is not the districting itself (URB owns the
 * rules) and not a placement policy (POP owns which candidates activate);
 * it never decides WHY a cell is a candidate, only WHERE cells can be. It
 * never reads the filesystem: the geometry is handed in per query.
 *
 * The lattice generates LAZILY on the first query per province and caches
 * (the cache is this module's own WBS-008029 mandate): repeated queries
 * return the IDENTICAL list object (object identity — a downstream diff
 * stays O(1)), with generatedNow true only on the generating call.
 *
 * Every rejection is TYPED (named codes, CS-09) and names the offending
 * province. The module never throws and never mutates its inputs.
 * Determinism: no clock, no entropy, no Map/Set ITERATION
 * (LINT-DET-DATE/RAND/ORDER) — rows walk ascending, cols walk ascending,
 * cells are emitted row-major.
 */
import { KM_PER_DEGREE_LATITUDE } from "./simplify.ts";
import { MAP_CONFIG } from "./map-config.ts";

// ---- public types -------------------------------------------------------------

/** Typed refusal codes (CS-09): named, documented, never a bare throw. */
export type CandidateGridErrorCode =
  /** geometry is null/absent/not a polygon geometry — nothing to lattice */
  | "GEO-GRID-NO-GEOMETRY"
  /** geometry present but its bbox has zero extent — no lattice domain */
  | "GEO-GRID-EMPTY-BBOX";

export interface CandidateGridError {
  ok: false;
  error: { code: CandidateGridErrorCode; provinceId: number; message: string };
}

/** One candidate cell: a lattice position whose centre is on the province. */
export interface CandidateCell {
  /** stable canonical id: g<provinceId>r<row>c<col> (lattice indices, never a sequence) */
  id: string;
  provinceId: number;
  /** lattice row, 0 at the south edge of the bbox, ascending northward */
  row: number;
  /** lattice column, 0 at the west edge of the bbox, ascending eastward */
  col: number;
  /** cell-centre longitude (degrees, WGS84) */
  lon: number;
  /** cell-centre latitude (degrees, WGS84) */
  lat: number;
}

export interface CandidateGridCellsResult {
  ok: true;
  /** row-major (row asc, then col asc); the SAME array object on every repeat */
  cells: CandidateCell[];
  /** true only on the call that generated the lattice; false on cache hits */
  generatedNow: boolean;
}

export type CandidateGridResult = CandidateGridCellsResult | CandidateGridError;

/** The query input: the province's stable id and its polygon geometry. */
export interface CandidateGridQuery {
  provinceId: number;
  geometry:
    | { type: "Polygon" | "MultiPolygon"; coordinates: unknown }
    | null
    | undefined;
}

export interface CandidateGridOptions {
  /** lattice spacing along the meridian/parallel in km (default 5, the proposed spacing) */
  spacingKm?: number;
}

export interface CandidateGrid {
  /** Lazy per-province lattice: first call generates, repeats hit the cache. */
  cellsOfProvince(query: CandidateGridQuery): CandidateGridResult;
}

// ---- scanline geometry helpers (no geometry dependency in the leaf) -----------

type Ring = number[][]; // [[lon, lat], ...]
type Edge = { x1: number; y1: number; x2: number; y2: number };

function collectRings(geometry: { type: string; coordinates: unknown }): Ring[] {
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
 * Sorted x-crossings of the edges with the latitude y (half-open rule: an
 * edge contributes iff it strictly straddles y, so vertices are counted
 * exactly once). Even-odd pairing of the sorted crossings decides inside.
 */
function crossingsAt(edges: Edge[], y: number): number[] {
  const xs: number[] = [];
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]!;
    const y1 = e.y1;
    const y2 = e.y2;
    if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
      xs.push(e.x1 + ((y - y1) * (e.x2 - e.x1)) / (y2 - y1));
    }
  }
  xs.sort((a, b) => a - b);
  return xs;
}

/** Even-odd inside test of a longitude against the row's sorted crossings. */
function lonInsideCrossings(lon: number, xs: number[]): boolean {
  // inside iff lon falls strictly within an even-odd pair (xs is sorted)
  for (let k = 0; k + 1 < xs.length; k += 2) {
    if (lon > xs[k]! && lon < xs[k + 1]!) return true;
  }
  return false;
}

// ---- the lattice generator -----------------------------------------------------

/**
 * The default lattice spacing (km) — DERIVED from the committed map-config
 * (WBS-008034; the WBS-008029 acceptance proposal; P28 re-tunes the file).
 */
export const CANDIDATE_GRID_SPACING_KM = MAP_CONFIG.candidateGrid.spacingKm.value;

/**
 * Generates the lattice cells for one province (pure — no cache, no state):
 * rows ascend from the south bbox edge, per-row longitude steps follow the
 * row's own parallel, cells emit row-major with canonical
 * g<provinceId>r<row>c<col> ids. A non-degenerate bbox that catches no
 * centre yields exactly ONE fallback cell at the first ring vertex (a point
 * on the province), so every walkable province offers a candidate.
 */
export function generateCandidateCells(
  query: CandidateGridQuery,
  spacingKm: number = CANDIDATE_GRID_SPACING_KM,
): CandidateCell[] {
  const geometry = query.geometry;
  if (!geometry || typeof geometry !== "object") return [];
  const rings = collectRings(geometry as { type: string; coordinates: unknown });
  if (rings.length === 0) return [];
  const bbox = bboxOfRings(rings);
  if (bbox === null) return [];
  const { west, south, east, north } = bbox;

  const latStep = spacingKm / KM_PER_DEGREE_LATITUDE;
  const edges = edgesOfRings(rings);
  const cells: CandidateCell[] = [];

  let row = 0;
  for (let lat = south + latStep / 2; lat <= north; lat += latStep) {
    // 5 km along THIS row's parallel: the degree step scales with 1/cos(lat)
    const cosLat = Math.cos((lat * Math.PI) / 180);
    const lonStep = cosLat > 1e-9 ? latStep / cosLat : Number.POSITIVE_INFINITY;
    const xs = crossingsAt(edges, lat);
    let col = 0;
    for (let lon = west + lonStep / 2; lon <= east; lon += lonStep) {
      if (lonInsideCrossings(lon, xs)) {
        cells.push({ id: `g${query.provinceId}r${row}c${col}`, provinceId: query.provinceId, row, col, lon, lat });
      }
      col += 1;
    }
    row += 1;
  }

  // Fallback: a bbox too small to catch a centre still offers ONE candidate
  // at the first ring vertex — a point ON the province by construction. The
  // lattice indices locate that point in the same r/c coordinate frame
  // (clamped non-negative), so the id stays canonical.
  if (cells.length === 0 && rings[0] !== undefined) {
    const v = rings[0]![0]!;
    const latStepV = latStep;
    const cosLatV = Math.cos((v[1]! * Math.PI) / 180);
    const lonStepV = cosLatV > 1e-9 ? latStepV / cosLatV : latStepV;
    const rowV = Math.max(0, Math.floor((v[1]! - south) / latStepV));
    const colV = Math.max(0, Math.floor((v[0]! - west) / lonStepV));
    cells.push({
      id: `g${query.provinceId}r${rowV}c${colV}`,
      provinceId: query.provinceId,
      row: rowV,
      col: colV,
      lon: v[0]!,
      lat: v[1]!,
    });
  }
  return cells;
}

// ---- the cached grid -----------------------------------------------------------

/**
 * Builds a candidate grid: the lazy per-province lattice cache (this
 * module's own WBS-008029 mandate). The first cellsOfProvince call per
 * province generates the lattice (generatedNow: true); every later call
 * with the same provinceId returns the IDENTICAL cells array object
 * (object identity, generatedNow: false). The cache is keyed by province
 * id alone — geometry is the caller's responsibility to keep stable for a
 * given id (the committed dataset guarantees it).
 */
export function buildCandidateGrid(options: CandidateGridOptions = {}): CandidateGrid {
  const spacingKm = options.spacingKm ?? CANDIDATE_GRID_SPACING_KM;
  const cache = new Map<number, CandidateCell[]>();
  return {
    cellsOfProvince(query: CandidateGridQuery): CandidateGridResult {
      if (!query.geometry || typeof query.geometry !== "object") {
        return {
          ok: false,
          error: {
            code: "GEO-GRID-NO-GEOMETRY",
            provinceId: query.provinceId,
            message: `province ${query.provinceId} has no geometry to lattice`,
          },
        };
      }
      const rings = collectRings(query.geometry as { type: string; coordinates: unknown });
      const bbox = rings.length === 0 ? null : bboxOfRings(rings);
      if (bbox === null || (bbox.east === bbox.west && bbox.north === bbox.south)) {
        return {
          ok: false,
          error: {
            code: "GEO-GRID-EMPTY-BBOX",
            provinceId: query.provinceId,
            message: `province ${query.provinceId} has a degenerate (zero-extent) bbox`,
          },
        };
      }
      const cached = cache.get(query.provinceId);
      if (cached !== undefined) return { ok: true, cells: cached, generatedNow: false };
      const cells = generateCandidateCells(query, spacingKm);
      cache.set(query.provinceId, cells);
      return { ok: true, cells, generatedNow: true };
    },
  };
}
