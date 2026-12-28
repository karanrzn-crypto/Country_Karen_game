/**
 * topology.ts — geometry topology validator (WBS-008018).
 *
 * Validates the province coverage on four axes (spec GEO#failure-modes
 * rows 1-2; repairing geometry is a SEPARATE task, WBS-008027):
 *
 *  1. RING CLOSURE — every ring must be explicitly closed (first position
 *     == last position, both coordinates). The committed dataset has
 *     8,497 closed rings and 0 open ones, so the rule is strict.
 *  2. RING DEGENERACY — a ring needs >= 4 positions and >= 3 distinct
 *     positions (a closed triangle); anything less can not bound an area.
 *  3. SELF-INTERSECTION — two non-adjacent segments of the same ring may
 *     not properly cross (strict orientation-sign crossing; endpoint
 *     touches and collinear overlaps are NOT flagged here — identical-edge
 *     multiplicity covers the shared-edge form). Segments are bucketed on
 *     a power-of-two grid derived from the ring's own bbox, so cell keys
 *     are exact and the pair order is input-deterministic.
 *  4. COVERAGE between neighbouring polygons, within the documented
 *     tolerance (vertexToleranceDeg, default 1e-9 degrees):
 *       - OVERLAP (a) identical undirected edge used by >= 3 ring-sides,
 *         or by 2 ring-sides of the SAME feature;
 *       - OVERLAP (b) a proper segment crossing between two different
 *         features (grid-bucketed like the self-test, deduplicated to one
 *         issue per offending feature pair);
 *       - OVERLAP (c) full containment: every outer-ring vertex of B lies
 *         inside A (hole-aware ray cast, bbox-prefiltered pairs);
 *       - GAP — an undirected edge used by exactly ONE ring-side whose
 *         BOTH endpoint vertices are junctions (each endpoint touched by
 *         edges of >= 2 distinct features). Sea coasts fail the junction
 *         test and are not gaps; a sliver between provinces passes it.
 *         On the committed dataset this rule finds 71 gap edges — real
 *         Natural Earth slivers the repair task will have to treat.
 *
 * Every issue is a typed record (code + feature/ring/segment indices +
 * deterministic detail string); the report's issue list is canonically
 * sorted (featureIndex, counterpartIndex, code, partIndex, ringIndex,
 * detail). The module never throws and never mutates its inputs.
 *
 * Determinism: no clock, no entropy, no Map/Set ITERATION — collection
 * keys are pushed to plain arrays, canonically sorted, then walked
 * (LINT-DET-DATE/RAND/ORDER).
 */
import type { GeoJsonPolygon, GeoJsonPolygonGeometry } from "./measure.ts";

/** Typed topology error codes (named codes, CS-09). */
export type TopologyErrorCode =
  | "GEO-TOPO-RING-OPEN"
  | "GEO-TOPO-RING-DEGENERATE"
  | "GEO-TOPO-RING-SELF-INTERSECT"
  | "GEO-TOPO-FEATURES-OVERLAP"
  | "GEO-TOPO-COVERAGE-GAP";

/** One validator finding; indices address the input array / ring paths. */
export interface TopologyIssue {
  code: TopologyErrorCode;
  /** Index of the (primary) feature in the input array. */
  featureIndex: number;
  /** Cross-feature counterpart index; -1 when the issue is single-feature. */
  counterpartIndex: number;
  /** Polygon part index of the affected ring; -1 when ring-less. */
  partIndex: number;
  /** Ring index inside the part; -1 when ring-less. */
  ringIndex: number;
  /** Deterministic human-readable detail (indices, coordinates, counts). */
  detail: string;
}

/** A feature to validate: optional label + its geometry. */
export interface TopologyFeature {
  name?: string;
  geometry: GeoJsonPolygonGeometry | null;
}

/** Options of the coverage validation. */
export interface TopologyOptions {
  /**
   * Vertex snapping tolerance in degrees for edge identity (default
   * 1e-9 ≈ 0.1 mm). Two vertices within this tolerance are the SAME
   * junction; an edge is identified by its snapped endpoint pair.
   */
  vertexToleranceDeg?: number;
}

/** Default vertex snapping tolerance (degrees). */
export const DEFAULT_VERTEX_TOLERANCE_DEG = 1e-9;

/** The full validator report. */
export interface TopologyReport {
  /** Canonically sorted findings (empty = clean). */
  issues: TopologyIssue[];
  /** Per-code issue counts (all five codes always present). */
  counts: Record<TopologyErrorCode, number>;
  featureCount: number;
  /** Features skipped because geometry is null. */
  nullGeometryCount: number;
  ringCount: number;
  /** Unique undirected edges after snapping. */
  edgeCount: number;
  /** Edges used by exactly 2 ring-sides of 2 features (shared borders). */
  sharedEdgeCount: number;
  /** Edges used by exactly 1 ring-side (coastline + gap candidates). */
  boundaryEdgeCount: number;
  /** Edges used by >= 3 ring-sides (overlap form (a)). */
  multiUseEdgeCount: number;
  /** Edges whose snapped endpoints coincide (skipped from edge identity). */
  snappedZeroLengthEdgeCount: number;
  /** Vertex tolerance actually applied (degrees). */
  vertexToleranceDeg: number;
}

// ---------------------------------------------------------------------------
// shared geometry helpers
// ---------------------------------------------------------------------------

type Ring = number[][];

function partsOf(geometry: GeoJsonPolygonGeometry): GeoJsonPolygon[] {
  return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
}

/** Strict orientation sign of (p, q, r) in the lon/lat plane. */
function orient(p: Ring[number], q: Ring[number], r: Ring[number]): number {
  return (q[0]! - p[0]!) * (r[1]! - p[1]!) - (q[1]! - p[1]!) * (r[0]! - p[0]!);
}

/** Do segments p1p2 and p3p4 PROPERLY cross (strict interior crossing)? */
function properlyCross(
  p1: Ring[number],
  p2: Ring[number],
  p3: Ring[number],
  p4: Ring[number],
): boolean {
  const d1 = orient(p3, p4, p1);
  const d2 = orient(p3, p4, p2);
  const d3 = orient(p1, p2, p3);
  const d4 = orient(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/**
 * Power-of-two cell size targeting ~sqrt(n) cells per axis for n
 * segments over the given span (exact binary division, so
 * floor(coord / cell) is stable and collision-free as a key basis).
 */
function powTwoCellSize(span: number, segmentCount: number): number {
  if (!(span > 0) || !Number.isFinite(span)) return 1;
  const target = span / Math.sqrt(Math.max(1, segmentCount));
  if (!(target > 0) || !Number.isFinite(target)) return 1;
  return Math.pow(2, Math.ceil(Math.log2(target)));
}

interface SegmentRef {
  feature: number;
  part: number;
  ring: number;
  index: number;
  p: Ring[number];
  q: Ring[number];
}

/** Bucket segments into a power-of-two grid; return cells in sorted key
 * order with their segment lists in insertion (input) order. */
function bucketSegments(
  segments: readonly SegmentRef[],
  cellSize: number,
): { key: string; items: number[] }[] {
  const cells = new Map<string, number[]>();
  const keys: string[] = [];
  for (let si = 0; si < segments.length; si++) {
    const s = segments[si]!;
    const x0 = Math.floor(Math.min(s.p[0]!, s.q[0]!) / cellSize);
    const x1 = Math.floor(Math.max(s.p[0]!, s.q[0]!) / cellSize);
    const y0 = Math.floor(Math.min(s.p[1]!, s.q[1]!) / cellSize);
    const y1 = Math.floor(Math.max(s.p[1]!, s.q[1]!) / cellSize);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = `${x}|${y}`;
        let list = cells.get(key);
        if (!list) {
          list = [];
          cells.set(key, list);
          keys.push(key);
        }
        list.push(si);
      }
    }
  }
  keys.sort();
  const out: { key: string; items: number[] }[] = [];
  for (const key of keys) {
    out.push({ key, items: cells.get(key)! });
  }
  return out;
}

// ---------------------------------------------------------------------------
// per-feature ring validation (closure, degeneracy, self-intersection)
// ---------------------------------------------------------------------------

/**
 * Validate one feature's rings: closure, degeneracy, self-intersection.
 * Returns issues with featureIndex/counterpartIndex set to -1; the caller
 * (validateTopology) rewrites the feature index.
 */
export function validateFeatureRings(
  geometry: GeoJsonPolygonGeometry | null,
): Omit<TopologyIssue, "featureIndex" | "counterpartIndex">[] {
  const issues: Omit<TopologyIssue, "featureIndex" | "counterpartIndex">[] = [];
  if (!geometry) return issues;
  const parts = partsOf(geometry);
  for (let pi = 0; pi < parts.length; pi++) {
    const part = parts[pi]!;
    for (let ri = 0; ri < part.length; ri++) {
      const ring = part[ri]!;
      const n = ring.length;
      if (n < 4) {
        issues.push({
          code: "GEO-TOPO-RING-DEGENERATE",
          partIndex: pi,
          ringIndex: ri,
          detail: `ring has ${n} positions; a closed area needs >= 4`,
        });
        continue;
      }
      const first = ring[0]!;
      const last = ring[n - 1]!;
      if (first[0] !== last[0] || first[1] !== last[1]) {
        issues.push({
          code: "GEO-TOPO-RING-OPEN",
          partIndex: pi,
          ringIndex: ri,
          detail: `first [${first[0]}, ${first[1]}] != last [${last[0]}, ${last[1]}] — rings must be explicitly closed`,
        });
        continue;
      }
      // distinct-vertex count (ignoring the closing repeat)
      const m = n - 1;
      let distinct = 1;
      for (let i = 1; i < m; i++) {
        let seen = false;
        for (let j = 0; j < i; j++) {
          if (ring[j]![0] === ring[i]![0] && ring[j]![1] === ring[i]![1]) {
            seen = true;
            break;
          }
        }
        if (!seen) distinct++;
      }
      if (distinct < 3) {
        issues.push({
          code: "GEO-TOPO-RING-DEGENERATE",
          partIndex: pi,
          ringIndex: ri,
          detail: `ring has only ${distinct} distinct positions; an area needs >= 3`,
        });
        continue;
      }
      // self-intersection: grid-bucketed strict crossing of non-adjacent
      // segments (adjacent = consecutive indices + the 0/(m-1) wrap pair)
      const segs: SegmentRef[] = [];
      for (let i = 0; i < m; i++) {
        segs.push({
          feature: -1,
          part: pi,
          ring: ri,
          index: i,
          p: ring[i]!,
          q: ring[(i + 1) % m]!,
        });
      }
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const s of segs) {
        if (s.p[0]! < minX) minX = s.p[0]!;
        if (s.p[0]! > maxX) maxX = s.p[0]!;
        if (s.p[1]! < minY) minY = s.p[1]!;
        if (s.p[1]! > maxY) maxY = s.p[1]!;
      }
      const cellSize = powTwoCellSize(Math.max(maxX - minX, maxY - minY), segs.length);
      const buckets = bucketSegments(segs, cellSize);
      for (const cell of buckets) {
        const items = cell.items;
        for (let a = 0; a < items.length; a++) {
          for (let b = a + 1; b < items.length; b++) {
            const sa = segs[items[a]!]!;
            const sb = segs[items[b]!]!;
            const gap = Math.abs(sa.index - sb.index);
            if (gap <= 1 || (sa.index === 0 && sb.index === m - 1)) continue;
            if (properlyCross(sa.p, sa.q, sb.p, sb.q)) {
              issues.push({
                code: "GEO-TOPO-RING-SELF-INTERSECT",
                partIndex: pi,
                ringIndex: ri,
                detail: `segments ${sa.index} and ${sb.index} properly cross (cell ${cell.key})`,
              });
            }
          }
        }
      }
    }
  }
  return issues;
}

// ---------------------------------------------------------------------------
// collection coverage validation
// ---------------------------------------------------------------------------

interface EdgeUse {
  sides: number;
  /** Distinct feature indices using this edge (ascending). */
  features: number[];
  /** First segment reference (for the detail string). */
  first: { feature: number; part: number; ring: number; index: number };
  /** Snapped endpoints (quantized ints) and raw midpoint, for details. */
  keyA: string;
  keyB: string;
  midpoint: [number, number];
}

interface VertexUse {
  /** Distinct feature indices touching this vertex (ascending). */
  features: number[];
}

function insertSortedUnique(arr: number[], value: number): void {
  let at = 0;
  while (at < arr.length && arr[at]! < value) at++;
  if (arr[at] === value) return;
  arr.splice(at, 0, value);
}

/** Hole-aware point-in-feature via ray cast (half-open rule). */
function featureContainsPoint(parts: readonly GeoJsonPolygon[], pt: Ring[number]): boolean {
  for (const part of parts) {
    if (part.length === 0) continue;
    if (!pointInRing(pt, part[0]!)) continue;
    let inHole = false;
    for (let h = 1; h < part.length; h++) {
      if (pointInRing(pt, part[h]!)) {
        inHole = true;
        break;
      }
    }
    if (!inHole) return true;
  }
  return false;
}

function pointInRing(pt: Ring[number], ring: Ring): boolean {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i]![0]!;
    const yi = ring[i]![1]!;
    const xj = ring[j]![0]!;
    const yj = ring[j]![1]!;
    if (yi > pt[1]! !== yj > pt[1]! && pt[0]! < ((xj - xi) * (pt[1]! - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

/** Canonical issue order (documented in the module header). */
function issueComparator(a: TopologyIssue, b: TopologyIssue): number {
  if (a.featureIndex !== b.featureIndex) return a.featureIndex - b.featureIndex;
  if (a.counterpartIndex !== b.counterpartIndex) return a.counterpartIndex - b.counterpartIndex;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  if (a.partIndex !== b.partIndex) return a.partIndex - b.partIndex;
  if (a.ringIndex !== b.ringIndex) return a.ringIndex - b.ringIndex;
  return a.detail < b.detail ? -1 : a.detail > b.detail ? 1 : 0;
}

function emptyCounts(): Record<TopologyErrorCode, number> {
  return {
    "GEO-TOPO-RING-OPEN": 0,
    "GEO-TOPO-RING-DEGENERATE": 0,
    "GEO-TOPO-RING-SELF-INTERSECT": 0,
    "GEO-TOPO-FEATURES-OVERLAP": 0,
    "GEO-TOPO-COVERAGE-GAP": 0,
  };
}

/**
 * Full topology validation of a feature collection: per-feature ring
 * checks (closure, degeneracy, self-intersection) plus the coverage
 * checks between features (identical-edge multiplicity, proper
 * crossings, containment, gaps) — one canonically sorted issue list and
 * a counting report. Pure: never throws, never mutates the input.
 */
export function validateTopology(
  features: readonly TopologyFeature[],
  options: TopologyOptions = {},
): TopologyReport {
  const tolerance = options.vertexToleranceDeg ?? DEFAULT_VERTEX_TOLERANCE_DEG;
  const counts = emptyCounts();
  const issues: TopologyIssue[] = [];

  let nullGeometryCount = 0;
  let ringCount = 0;

  // ---- pass 1: per-feature ring validation --------------------------------
  for (let fi = 0; fi < features.length; fi++) {
    const f = features[fi]!;
    if (!f.geometry) {
      nullGeometryCount++;
      continue;
    }
    const ringIssues = validateFeatureRings(f.geometry);
    for (const part of partsOf(f.geometry)) ringCount += part.length;
    for (const issue of ringIssues) {
      counts[issue.code] += 1;
      issues.push({
        code: issue.code,
        featureIndex: fi,
        counterpartIndex: -1,
        partIndex: issue.partIndex,
        ringIndex: issue.ringIndex,
        detail: f.name !== undefined ? `${f.name}: ${issue.detail}` : issue.detail,
      });
    }
  }

  // ---- pass 2: snapped edge identity (multiplicity + gaps) -----------------
  const scale = 1 / tolerance;
  const snap = (v: number): number => Math.round(v * scale);
  const edgeUses = new Map<string, EdgeUse>();
  const edgeKeys: string[] = [];
  const vertexUses = new Map<string, VertexUse>();
  const vertexKeys: string[] = [];
  let snappedZeroLengthEdgeCount = 0;

  for (let fi = 0; fi < features.length; fi++) {
    const f = features[fi]!;
    if (!f.geometry) continue;
    const parts = partsOf(f.geometry);
    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi]!;
      for (let ri = 0; ri < part.length; ri++) {
        const ring = part[ri]!;
        const n = ring.length;
        if (n < 4) continue; // already flagged degenerate
        const first = ring[0]!;
        const last = ring[n - 1]!;
        if (first[0] !== last[0] || first[1] !== last[1]) continue; // flagged open
        const m = n - 1;
        for (let i = 0; i < m; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % m]!;
          const ka = `${snap(p[0]!)},${snap(p[1]!)}`;
          const kb = `${snap(q[0]!)},${snap(q[1]!)}`;
          // vertex bookkeeping (distinct features per snapped vertex)
          for (const k of [ka, kb]) {
            let vu = vertexUses.get(k);
            if (!vu) {
              vu = { features: [] };
              vertexUses.set(k, vu);
              vertexKeys.push(k);
            }
            insertSortedUnique(vu.features, fi);
          }
          if (ka === kb) {
            snappedZeroLengthEdgeCount++;
            continue;
          }
          const key = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
          let use = edgeUses.get(key);
          if (!use) {
            use = {
              sides: 0,
              features: [],
              first: { feature: fi, part: pi, ring: ri, index: i },
              keyA: ka,
              keyB: kb,
              midpoint: [(p[0]! + q[0]!) / 2, (p[1]! + q[1]!) / 2],
            };
            edgeUses.set(key, use);
            edgeKeys.push(key);
          }
          use.sides++;
          insertSortedUnique(use.features, fi);
        }
      }
    }
  }
  edgeKeys.sort();
  vertexKeys.sort();

  let sharedEdgeCount = 0;
  let boundaryEdgeCount = 0;
  let multiUseEdgeCount = 0;
  for (const key of edgeKeys) {
    const use = edgeUses.get(key)!;
    if (use.sides === 1) {
      boundaryEdgeCount++;
      // gap rule: both endpoints are junctions (>= 2 distinct features each)
      const va = vertexUses.get(use.keyA)!;
      const vb = vertexUses.get(use.keyB)!;
      if (va.features.length >= 2 && vb.features.length >= 2) {
        counts["GEO-TOPO-COVERAGE-GAP"] += 1;
        issues.push({
          code: "GEO-TOPO-COVERAGE-GAP",
          featureIndex: use.first.feature,
          counterpartIndex: -1,
          partIndex: use.first.part,
          ringIndex: use.first.ring,
          detail: `single-use edge near [${use.midpoint[0].toFixed(6)}, ${use.midpoint[1].toFixed(6)}] has junction endpoints (${va.features.length} and ${vb.features.length} distinct features) — uncovered sliver between provinces`,
        });
      }
    } else if (use.sides === 2) {
      if (use.features.length === 1) {
        // the same feature on both sides of its own edge
        counts["GEO-TOPO-FEATURES-OVERLAP"] += 1;
        issues.push({
          code: "GEO-TOPO-FEATURES-OVERLAP",
          featureIndex: use.features[0]!,
          counterpartIndex: use.features[0]!,
          partIndex: use.first.part,
          ringIndex: use.first.ring,
          detail: `edge near [${use.midpoint[0].toFixed(6)}, ${use.midpoint[1].toFixed(6)}] is used twice by the SAME feature (self-overlap)`,
        });
      } else {
        sharedEdgeCount++;
      }
    } else {
      multiUseEdgeCount++;
      counts["GEO-TOPO-FEATURES-OVERLAP"] += 1;
      issues.push({
        code: "GEO-TOPO-FEATURES-OVERLAP",
        featureIndex: use.features[0]!,
        counterpartIndex: use.features[1]!,
        partIndex: use.first.part,
        ringIndex: use.first.ring,
        detail: `edge near [${use.midpoint[0].toFixed(6)}, ${use.midpoint[1].toFixed(6)}] is used by ${use.sides} ring-sides of ${use.features.length} features [${use.features.join(", ")}]`,
      });
    }
  }

  // ---- pass 3: proper crossings between features ---------------------------
  const segments: SegmentRef[] = [];
  const featureParts: (GeoJsonPolygon[] | null)[] = [];
  const featureBoxes: ([number, number, number, number] | null)[] = [];
  for (let fi = 0; fi < features.length; fi++) {
    const f = features[fi]!;
    if (!f.geometry) {
      featureParts.push(null);
      featureBoxes.push(null);
      continue;
    }
    const parts = partsOf(f.geometry);
    featureParts.push(parts);
    let w = Infinity;
    let s = Infinity;
    let e = -Infinity;
    let n2 = -Infinity;
    for (const part of parts) {
      for (const ring of part) {
        for (const pt of ring) {
          if (pt[0]! < w) w = pt[0]!;
          if (pt[0]! > e) e = pt[0]!;
          if (pt[1]! < s) s = pt[1]!;
          if (pt[1]! > n2) n2 = pt[1]!;
        }
      }
    }
    featureBoxes.push([w, s, e, n2]);
    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi]!;
      for (let ri = 0; ri < part.length; ri++) {
        const ring = part[ri]!;
        const n = ring.length;
        if (n < 4) continue;
        const first = ring[0]!;
        const last = ring[n - 1]!;
        if (first[0] !== last[0] || first[1] !== last[1]) continue;
        const m = n - 1;
        for (let i = 0; i < m; i++) {
          segments.push({
            feature: fi,
            part: pi,
            ring: ri,
            index: i,
            p: ring[i]!,
            q: ring[(i + 1) % m]!,
          });
        }
      }
    }
  }
  if (segments.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of segments) {
      if (s.p[0]! < minX) minX = s.p[0]!;
      if (s.p[0]! > maxX) maxX = s.p[0]!;
      if (s.p[1]! < minY) minY = s.p[1]!;
      if (s.p[1]! > maxY) maxY = s.p[1]!;
    }
    const cellSize = powTwoCellSize(Math.max(maxX - minX, maxY - minY), segments.length);
    const buckets = bucketSegments(segments, cellSize);
    const reportedPairs = new Set<string>();
    for (const cell of buckets) {
      const items = cell.items;
      for (let a = 0; a < items.length; a++) {
        for (let b = a + 1; b < items.length; b++) {
          const sa = segments[items[a]!]!;
          const sb = segments[items[b]!]!;
          if (sa.feature === sb.feature) continue; // self-intersection is pass 1
          const lo = sa.feature < sb.feature ? sa.feature : sb.feature;
          const hi = sa.feature < sb.feature ? sb.feature : sa.feature;
          const pairKey = `${lo}|${hi}`;
          if (reportedPairs.has(pairKey)) continue;
          // feature bboxes must overlap for a crossing to be possible
          const ba = featureBoxes[sa.feature]!;
          const bb = featureBoxes[sb.feature]!;
          if (ba[2] < bb[0] || bb[2] < ba[0] || ba[3] < bb[1] || bb[3] < ba[1]) continue;
          if (properlyCross(sa.p, sa.q, sb.p, sb.q)) {
            reportedPairs.add(pairKey);
            counts["GEO-TOPO-FEATURES-OVERLAP"] += 1;
            issues.push({
              code: "GEO-TOPO-FEATURES-OVERLAP",
              featureIndex: lo,
              counterpartIndex: hi,
              partIndex: -1,
              ringIndex: -1,
              detail: `segments properly cross: feature ${lo} part ${sa.part} ring ${sa.ring} seg ${sa.index} x feature ${hi} part ${sb.part} ring ${sb.ring} seg ${sb.index} (cell ${cell.key})`,
            });
          }
        }
      }
    }
  }

  // ---- pass 4: containment (bbox-nested, all outer vertices inside) -------
  for (let a = 0; a < features.length; a++) {
    const boxA = featureBoxes[a];
    if (!boxA) continue;
    for (let b = 0; b < features.length; b++) {
      if (a === b) continue;
      const boxB = featureBoxes[b];
      if (!boxB) continue;
      if (!(boxB[0] >= boxA[0] && boxB[1] >= boxA[1] && boxB[2] <= boxA[2] && boxB[3] <= boxA[3])) {
        continue;
      }
      // every outer-ring vertex of b must lie inside a (hole-aware)
      const partsB = featureParts[b]!;
      let covered = true;
      let checked = 0;
      outer: for (const part of partsB) {
        if (part.length === 0) continue;
        const ring = part[0]!;
        const n = ring.length;
        const closed = n > 0 && ring[0]![0] === ring[n - 1]![0] && ring[0]![1] === ring[n - 1]![1];
        const m = closed ? n - 1 : n;
        for (let i = 0; i < m; i++) {
          checked++;
          if (!featureContainsPoint(featureParts[a]!, ring[i]!)) {
            covered = false;
            break outer;
          }
        }
      }
      if (checked > 0 && covered) {
        counts["GEO-TOPO-FEATURES-OVERLAP"] += 1;
        issues.push({
          code: "GEO-TOPO-FEATURES-OVERLAP",
          featureIndex: a,
          counterpartIndex: b,
          partIndex: -1,
          ringIndex: -1,
          detail: `feature ${b} lies fully inside feature ${a} without a hole (${checked} outer vertices checked) — coverage overlap`,
        });
      }
    }
  }

  issues.sort(issueComparator);
  return {
    issues,
    counts,
    featureCount: features.length,
    nullGeometryCount,
    ringCount,
    edgeCount: edgeKeys.length,
    sharedEdgeCount,
    boundaryEdgeCount,
    multiUseEdgeCount,
    snappedZeroLengthEdgeCount,
    vertexToleranceDeg: tolerance,
  };
}
