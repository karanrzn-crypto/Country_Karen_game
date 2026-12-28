/**
 * adjacency.ts — province adjacency graph from shared borders (WBS-008021).
 *
 * Derives the land-neighbour graph of a province collection:
 *
 *  - SHARED BORDER: two provinces are adjacent iff the total geodesic
 *    length of their shared border reaches minSharedBorderMeters. A shared
 *    border is the set of undirected edges (vertex identity snapped at
 *    vertexToleranceDeg, default 1e-9 degrees — the same identity the
 *    topology validator uses) used by a ring-side of each province. The
 *    length of one shared edge is the inverse-Vincenty distance of its
 *    first-seen raw endpoints; pair totals are accumulated in canonical
 *    order (pairs ascending (idLo, idHi), edges in canonical key order)
 *    so the float sum is input-deterministic. Default tolerance 0 m keeps
 *    every shared edge: on the committed dataset the shortest shared
 *    border is ~37 m and the longest ~3,492 km.
 *  - POINT TOUCH: provinces meeting at a single vertex share no edge and
 *    are NOT adjacent (documented rule).
 *  - SYMMETRY: pairs are recorded undirected and the built graph is
 *    re-validated — every a->b link must have its b->a mirror; a breach
 *    returns the typed GEO-ADJ-ASYMMETRY error (defensive self-check).
 *  - ISLANDS: provinces with zero land neighbours are reported in
 *    islandIds (ascending) — on the committed dataset that is 261 island
 *    provinces. Sea lanes and strait links are LOG's domain (AUTO-034)
 *    and are deliberately NOT added here.
 *  - ENCIRCLEMENT (spec GEO#edge-cases row 2 — "the adjacency graph
 *    records the encirclement relation"): partEnclosures lists multipolygon
 *    parts whose EVERY edge is shared with ONE single other province
 *    (single-encloser enclave parts). Being landlocked is NOT encirclement
 *    (an interior province of a large country has no coast but many
 *    neighbours), so no-boundary-edge alone is deliberately not used.
 *
 * Output graph is the ID-ORDERED LIST the task mandates: nodes sorted by
 * provinceId ascending, each neighbour list ascending.
 *
 * Determinism: no clock, no entropy, no Map/Set ITERATION — keys are
 * collected into plain arrays, canonically sorted, then walked
 * (LINT-DET-DATE/RAND/ORDER).
 */
import { vincentyDistanceKm, type GeoJsonPolygon, type GeoJsonPolygonGeometry } from "./measure.ts";

/** A province for graph derivation: stable id + geometry. */
export interface AdjacencyFeature {
  provinceId: number;
  geometry: GeoJsonPolygonGeometry;
}

/** Options of the graph derivation. */
export interface AdjacencyOptions {
  /** Vertex snapping tolerance in degrees (default 1e-9, as in topology). */
  vertexToleranceDeg?: number;
  /**
   * Minimum total shared-border length in METERS for adjacency
   * (default 0 = any shared edge with positive snapped length).
   */
  minSharedBorderMeters?: number;
}

/** Default vertex snapping tolerance (degrees). */
export const DEFAULT_VERTEX_TOLERANCE_DEG = 1e-9;

/** Typed adjacency errors (named codes, CS-09). */
export type AdjacencyError =
  | { code: "GEO-ADJ-ID-INVALID"; detail: string }
  | { code: "GEO-ADJ-DUPLICATE-ID"; detail: string }
  | { code: "GEO-ADJ-NULL-GEOMETRY"; detail: string }
  | { code: "GEO-ADJ-ASYMMETRY"; detail: string };

/** One graph node: the province and its land neighbours (both ascending). */
export interface AdjacencyNode {
  provinceId: number;
  neighbours: number[];
}

/** The adjacency graph — nodes sorted by provinceId (the ID-ordered list). */
export interface AdjacencyGraph {
  nodes: AdjacencyNode[];
}

/** Derivation report + validation findings. */
export interface AdjacencyReport {
  featureCount: number;
  /** Undirected neighbour pairs (graph edge count). */
  edgeCount: number;
  /** Provinces with zero land neighbours, ascending. */
  islandIds: number[];
  /** Single-encloser enclave parts (the encirclement relation). */
  partEnclosures: { enclosedId: number; encloserId: number }[];
  /** Shortest total shared border among adjacent pairs (meters). */
  shortestSharedBorderM: number;
  /** Longest total shared border among adjacent pairs (meters). */
  longestSharedBorderM: number;
  /** Applied options (documented tolerances). */
  minSharedBorderMeters: number;
  vertexToleranceDeg: number;
  /** Symmetry validation result (must be true; the error path is typed). */
  symmetric: boolean;
}

export type AdjacencyResult =
  | { ok: true; graph: AdjacencyGraph; report: AdjacencyReport }
  | { ok: false; error: AdjacencyError };

type Ring = number[][];

function partsOf(geometry: GeoJsonPolygonGeometry): GeoJsonPolygon[] {
  return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
}

interface EdgeUse {
  /** Distinct province ids using this edge (ascending). */
  users: number[];
  /** First-seen raw endpoints for the geodesic length (deterministic). */
  p: Ring[number];
  q: Ring[number];
}

function insertSortedUnique(arr: number[], value: number): void {
  let at = 0;
  while (at < arr.length && arr[at]! < value) at++;
  if (arr[at] === value) return;
  arr.splice(at, 0, value);
}

/**
 * Derive the province adjacency graph from shared borders.
 *
 * Refuses (typed): non-uint32 ids, duplicate ids, null geometries.
 * Never throws; never mutates the input.
 */
export function buildAdjacencyGraph(
  features: readonly AdjacencyFeature[],
  options: AdjacencyOptions = {},
): AdjacencyResult {
  const tolerance = options.vertexToleranceDeg ?? DEFAULT_VERTEX_TOLERANCE_DEG;
  const minMeters = options.minSharedBorderMeters ?? 0;
  const scale = 1 / tolerance;
  const snap = (v: number): number => Math.round(v * scale);

  // ---- input validation ----------------------------------------------------
  const seenIds = new Set<number>();
  for (const f of features) {
    if (!Number.isInteger(f.provinceId) || f.provinceId < 1 || f.provinceId > 4_294_967_295) {
      return {
        ok: false,
        error: {
          code: "GEO-ADJ-ID-INVALID",
          detail: `provinceId ${String(f.provinceId)} is not a uint32 integer in [1, 4294967295]`,
        },
      };
    }
    if (seenIds.has(f.provinceId)) {
      return {
        ok: false,
        error: {
          code: "GEO-ADJ-DUPLICATE-ID",
          detail: `provinceId ${f.provinceId} appears more than once`,
        },
      };
    }
    seenIds.add(f.provinceId);
    if (!f.geometry) {
      return {
        ok: false,
        error: {
          code: "GEO-ADJ-NULL-GEOMETRY",
          detail: `provinceId ${f.provinceId} has null geometry — the graph is derived from shared borders and needs geometry for every feature`,
        },
      };
    }
  }

  // ---- pass 1: snapped edge identity (ALL features first) -------------------
  const edgeUses = new Map<string, EdgeUse>();
  const edgeKeys: string[] = []; // collected at insert; sorted in pass 3
  const featureIds: number[] = [];
  for (const f of features) {
    featureIds.push(f.provinceId);
    const parts = partsOf(f.geometry);
    for (const part of parts) {
      for (const ring of part) {
        const n = ring.length;
        if (n < 4) continue;
        const first = ring[0]!;
        const last = ring[n - 1]!;
        if (first[0] !== last[0] || first[1] !== last[1]) continue; // topology's problem
        const m = n - 1;
        for (let i = 0; i < m; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % m]!;
          const ka = `${snap(p[0]!)},${snap(p[1]!)}`;
          const kb = `${snap(q[0]!)},${snap(q[1]!)}`;
          if (ka === kb) continue; // zero length after snapping
          const key = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
          let use = edgeUses.get(key);
          if (!use) {
            use = { users: [], p, q };
            edgeUses.set(key, use);
            edgeKeys.push(key);
          }
          insertSortedUnique(use.users, f.provinceId);
        }
      }
    }
  }
  featureIds.sort((a, b) => a - b);

  // ---- pass 2: per-part encirclement (COMPLETE edge table now available) ---
  const partEnclosures: { enclosedId: number; encloserId: number }[] = [];
  for (const f of features) {
    const parts = partsOf(f.geometry);
    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi]!;
      // every edge of this part shared, and every partner the same single
      // other province => single-encloser enclave part
      let edges = 0;
      const partners: number[] = []; // ascending unique
      let enclosed = true;
      for (const ring of part) {
        const n = ring.length;
        if (n < 4) continue;
        const first = ring[0]!;
        const last = ring[n - 1]!;
        if (first[0] !== last[0] || first[1] !== last[1]) continue;
        const m = n - 1;
        for (let i = 0; i < m; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % m]!;
          const ka = `${snap(p[0]!)},${snap(p[1]!)}`;
          const kb = `${snap(q[0]!)},${snap(q[1]!)}`;
          if (ka === kb) continue;
          edges++;
          const key = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
          const use = edgeUses.get(key)!;
          if (use.users.length < 2) {
            enclosed = false; // own boundary edge (coast or dataset edge)
            break;
          }
          for (const u of use.users) {
            if (u !== f.provinceId) insertSortedUnique(partners, u);
          }
        }
        if (!enclosed) break;
      }
      if (enclosed && edges > 0 && partners.length === 1 && partners[0] !== f.provinceId) {
        partEnclosures.push({ enclosedId: f.provinceId, encloserId: partners[0]! });
      }
    }
  }
  partEnclosures.sort((a, b) => a.enclosedId - b.enclosedId || a.encloserId - b.encloserId);

  // ---- pair shared-border lengths (canonical order) --------------------------
  edgeKeys.sort();
  const pairLengths = new Map<string, number>();
  const pairKeys: string[] = [];
  for (const key of edgeKeys) {
    const use = edgeUses.get(key)!;
    if (use.users.length < 2) continue;
    for (let i = 0; i < use.users.length; i++) {
      for (let j = i + 1; j < use.users.length; j++) {
        const lo = use.users[i]!;
        const hi = use.users[j]!;
        const pairKey = `${lo}|${hi}`;
        let len = pairLengths.get(pairKey);
        if (len === undefined) {
          len = 0;
          pairLengths.set(pairKey, len);
          pairKeys.push(pairKey);
        }
        const d = vincentyDistanceKm(
          { lon: use.p[0]!, lat: use.p[1]! },
          { lon: use.q[0]!, lat: use.q[1]! },
        );
        // a non-convergent Vincenty refusal on a shared edge contributes 0
        // length (near-antipodal micro edges do not exist in this data);
        // the graph stays conservative rather than throwing
        if (d.ok) len += d.value * 1000;
        pairLengths.set(pairKey, len);
      }
    }
  }
  pairKeys.sort();

  // ---- graph assembly (undirected pairs -> symmetric adjacency) -------------
  const neighbours = new Map<number, number[]>();
  for (const id of featureIds) neighbours.set(id, []);
  let shortest = Infinity;
  let longest = 0;
  let edgeCount = 0;
  for (const pairKey of pairKeys) {
    const len = pairLengths.get(pairKey)!;
    if (len < minMeters) continue;
    const sep = pairKey.indexOf("|");
    const lo = Number(pairKey.slice(0, sep));
    const hi = Number(pairKey.slice(sep + 1));
    neighbours.get(lo)!.push(hi);
    neighbours.get(hi)!.push(lo);
    edgeCount++;
    if (len < shortest) shortest = len;
    if (len > longest) longest = len;
  }

  const nodes: AdjacencyNode[] = [];
  const islandIds: number[] = [];
  for (const id of featureIds) {
    const list = (neighbours.get(id) ?? []).sort((a, b) => a - b);
    nodes.push({ provinceId: id, neighbours: list });
    if (list.length === 0) islandIds.push(id);
  }

  // ---- symmetry validation (defensive self-check) ----------------------------
  for (const node of nodes) {
    for (const nb of node.neighbours) {
      const back = neighbours.get(nb);
      if (!back || !back.includes(node.provinceId)) {
        return {
          ok: false,
          error: {
            code: "GEO-ADJ-ASYMMETRY",
            detail: `asymmetric link ${node.provinceId} -> ${nb} without the mirror ${nb} -> ${node.provinceId}`,
          },
        };
      }
    }
  }

  return {
    ok: true,
    graph: { nodes },
    report: {
      featureCount: features.length,
      edgeCount,
      islandIds,
      partEnclosures,
      shortestSharedBorderM: edgeCount > 0 ? shortest : 0,
      longestSharedBorderM: longest,
      minSharedBorderMeters: minMeters,
      vertexToleranceDeg: tolerance,
      symmetric: true,
    },
  };
}
