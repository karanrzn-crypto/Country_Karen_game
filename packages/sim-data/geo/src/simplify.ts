/**
 * simplify.ts — shared-edge-preserving geometry simplification (WBS-008019).
 *
 * Reduces the vertex count of province polygons with a per-call tolerance
 * while keeping shared borders IDENTICAL between neighbours — the planned
 * risk "independent simplification opens slivers between provinces"
 * (RISK-013 context) is prevented BY CONSTRUCTION, not by post-repair:
 *
 *   1. Every ring is decomposed, on the SAME snapped vertex identity the
 *      topology validator uses (vertexToleranceDeg, default 1e-9 deg), into
 *      ARCS that end where the sharing structure changes: a ring position
 *      is a split point iff the set of facing RING-SIDES of the incoming
 *      edge differs from that of the outgoing edge (ring-sensitive, not
 *      feature-sensitive: a neighbour that borders us from two parts of
 *      its own geometry — main + exclave — keeps one feature id but two
 *      ring sides, and the border must split where the facing ring
 *      changes). Interior of an arc has a constant facing ring pair, so a
 *      whole shared border chain between two rings is exactly one arc
 *      (GEO.017's "shared borders show 0 mismatches" invariant).
 *   2. Each arc is simplified ONCE (iterative Douglas-Peucker in a
 *      per-arc locally-metric plane) and the result is REUSED by every
 *      ring that references the arc — the second neighbour traverses the
 *      identical simplified polyline (reversed), never its own copy.
 *   3. Rings are rebuilt by concatenating simplified arcs; consecutive
 *      arcs share the junction vertex, which is emitted once.
 *
 * Douglas-Peucker details (documented, deterministic): the working plane
 * scales longitudes by cos(mean arc latitude) (clamped to >= 1e-6 near the
 * poles) so the perpendicular distance is metric to first order; the
 * tolerance is a band half-width in KILOMETRES converted with the frozen
 * constant KM_PER_DEGREE_LATITUDE (111.195 km per degree of latitude on a
 * 6371.0088 km sphere). Distances are point-to-CHORD-SEGMENT (robust for
 * the zero-length chords of closed anchors). A closed ring that is one
 * single arc (an island, an enclave) is anchored on position 0 plus the
 * position farthest from it (lowest index on ties) and both halves are
 * simplified; if the result would fall below 3 distinct vertices the ring
 * keeps its full input path (ringsKeptFullCount — tiny islands never
 * collapse to a line).
 *
 * Inputs are validated strictly: rings must be explicitly closed and
 * non-degenerate (same rules as the topology validator); violations refuse
 * with typed errors. Consecutive positions that coincide within the vertex
 * tolerance (the committed dataset carries 50 such zero-length edges) are
 * dropped from the walk and counted — this is the only input change beyond
 * arc substitution. Null geometry passes through untouched.
 *
 * Chord-coincidence REPAIR PASS: at coarse tolerances a simplified chord
 * (spanning removed vertices) can coincide with an unrelated existing edge
 * — observed only in tiny-municipality regions — and the shared undirected
 * edge key then gathers >= 3 ring-sides (an overlap-form finding). The
 * repair restores the offending arc to its FULL path (deterministic choice:
 * smallest canonical arc key among the arcs whose simplified path contains
 * the edge) and re-checks until stable; an arc at full path is never
 * repaired again, so the pass is bounded. After repair the simplified
 * dataset has 0 edges with >= 3 sides, 0 two-sided same-feature edges,
 * 0 fabricated neighbour pairs and 0 lost source borders — the full
 * acceptance property (see verifySharedEdgeIntegrity).
 *
 * Determinism: no clock, no entropy, no Map/Set ITERATION — collection
 * keys are pushed to plain arrays, canonically sorted, then walked
 * (LINT-DET-DATE/RAND/ORDER). Two calls on equal inputs return
 * byte-identical feature geometry.
 *
 * Boundary note (honest limitation): the guarantee proven here is shared-
 * border identity (see verifySharedEdgeIntegrity — 0 mismatches), NOT
 * self-intersection freedom of the simplified rings themselves; the
 * property-level invariant sweep over simplified subsets is WBS-008037.
 */
import type { GeoJsonPolygon, GeoJsonPolygonGeometry } from "./measure.ts";

/** Mean kilometres per degree of latitude (2*pi*R/360, R = 6371.0088 km). */
export const KM_PER_DEGREE_LATITUDE = 111.195;

/** Feature input: optional display label + polygon geometry (or null). */
export interface SimplifyFeature {
  name?: string;
  geometry: GeoJsonPolygonGeometry | null;
}

/** Simplification options. */
export interface SimplifyOptions {
  /**
   * Douglas-Peucker band half-width in kilometres (perpendicular distance
   * to the chord; a vertex survives when it exceeds this).
   */
  toleranceKm: number;
  /**
   * Vertex snapping tolerance in degrees for edge identity — the same
   * contract as the topology validator (default 1e-9 deg ~ 0.1 mm).
   */
  vertexToleranceDeg?: number;
}

/** Typed simplification error codes (named codes, CS-09). */
export type SimplifyErrorCode =
  | "GEO-SIMPLIFY-TOLERANCE-KM"
  | "GEO-SIMPLIFY-VERTEX-TOLERANCE"
  | "GEO-SIMPLIFY-RING-OPEN"
  | "GEO-SIMPLIFY-RING-DEGENERATE";

/** One typed refusal; indices address the input feature array / ring path. */
export interface SimplifyError {
  code: SimplifyErrorCode;
  featureIndex: number;
  partIndex: number;
  ringIndex: number;
  detail: string;
}

/** Aggregate statistics of one simplification pass. */
export interface SimplifyStats {
  featureCount: number;
  nullGeometryCount: number;
  ringCount: number;
  /** Distinct ring vertices of the input (closing repeat and within-tolerance duplicates excluded). */
  inputVertexCount: number;
  /** Distinct ring vertices of the output (same definition). */
  outputVertexCount: number;
  /** Consecutive duplicate positions dropped from the input walk. */
  droppedDuplicatePositions: number;
  /** Distinct arcs in the global registry. */
  arcCount: number;
  /** Arcs shared by exactly 2 distinct features (shared borders). */
  sharedArcCount: number;
  /** Arcs used by a single feature (coastline and interior detail). */
  singleFeatureArcCount: number;
  /** Closed rings that kept their full path (degenerate Douglas-Peucker result). */
  ringsKeptFullCount: number;
  /** Arcs restored to their full path by the chord-coincidence repair pass. */
  repairedArcCount: number;
}

export type SimplifyResult =
  | { ok: true; features: SimplifyFeature[]; stats: SimplifyStats }
  | { ok: false; error: SimplifyError };

// ---------------------------------------------------------------------------
// shared edge-identity machinery (mirrors topology.ts; point lookups only)
// ---------------------------------------------------------------------------

interface EdgeUse {
  sides: number;
  features: number[];
  /** Sorted unique ring-side ids using this edge (the split rule is
   * ring-sensitive: a neighbour bordering us from two different parts of
   * ITS geometry — main + exclave — must split our ring where the facing
   * ring changes, even though the feature id stays the same). */
  sideIds: number[];
}

interface EdgeIdentity {
  /** undirected edge key -> use record (point lookups only, never iterated). */
  edgeUses: Map<string, EdgeUse>;
  /** every key inserted into edgeUses, in a caller-sorted canonical array. */
  edgeKeys: string[];
  /** ordered feature-pair keys "a-b" (a < b) of every shared border edge. */
  pairKeys: Map<string, 1>;
  pairKeyList: string[];
  totalSides: number;
}

function undirectedEdgeKey(a: string, b: string): string {
  return a < b ? `${a}~${b}` : `${b}~${a}`;
}

function insertSortedUnique(list: number[], value: number): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]! < value) lo = mid + 1;
    else hi = mid;
  }
  if (list.length > lo && list[lo] === value) return;
  list.splice(lo, 0, value);
}

/** Build the snapped edge identity of a feature list (no Map iteration).
 * Ring-side ids are assigned in enumeration order (feature, part, ring). */
function buildEdgeIdentity(
  features: readonly SimplifyFeature[],
  scale: number,
  skipDegenerate: boolean,
): EdgeIdentity {
  const identity: EdgeIdentity = {
    edgeUses: new Map<string, EdgeUse>(),
    edgeKeys: [],
    pairKeys: new Map<string, 1>(),
    pairKeyList: [],
    totalSides: 0,
  };
  const snap = (v: number): number => Math.round(v * scale);
  let sideIdCounter = 0;
  for (let fi = 0; fi < features.length; fi++) {
    const geometry = features[fi]!.geometry;
    if (!geometry) continue;
    const parts: GeoJsonPolygon[] =
      geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
    for (const part of parts) {
      for (const ring of part) {
        const mySideId = sideIdCounter;
        sideIdCounter += 1;
        const n = ring.length;
        if (skipDegenerate && n < 4) continue;
        if (skipDegenerate && (ring[0]![0] !== ring[n - 1]![0] || ring[0]![1] !== ring[n - 1]![1])) continue;
        const m = n - 1;
        for (let i = 0; i < m; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % m]!;
          const ka = `${snap(p[0]!)},${snap(p[1]!)}`;
          const kb = `${snap(q[0]!)},${snap(q[1]!)}`;
          if (ka === kb) continue; // zero-length edge: not part of identity
          const key = undirectedEdgeKey(ka, kb);
          let use = identity.edgeUses.get(key);
          if (!use) {
            use = { sides: 0, features: [], sideIds: [] };
            identity.edgeUses.set(key, use);
            identity.edgeKeys.push(key);
          }
          use.sides += 1;
          insertSortedUnique(use.sideIds, mySideId);
          const before = use.features.length;
          insertSortedUnique(use.features, fi);
          if (use.features.length === 2 && before === 1) {
            const pairKey = `${use.features[0]!}-${use.features[1]!}`;
            if (!identity.pairKeys.has(pairKey)) {
              identity.pairKeys.set(pairKey, 1);
              identity.pairKeyList.push(pairKey);
            }
          }
          identity.totalSides += 1;
        }
      }
    }
  }
  return identity;
}

// ---------------------------------------------------------------------------
// ring walk: deduplicated (key, position) sequence
// ---------------------------------------------------------------------------

interface RingWalkItem {
  key: string;
  point: number[];
}

interface RingWalk {
  items: RingWalkItem[];
  droppedDuplicates: number;
}

/**
 * Walk one closed ring into its distinct snapped-key sequence: consecutive
 * positions with the same snapped key collapse to the FIRST occurrence
 * (zero-length edges drop out). Returns null when the ring is degenerate
 * (fewer than 3 distinct keys).
 */
function walkRing(ring: number[][], scale: number): RingWalk | null {
  const snap = (v: number): number => Math.round(v * scale);
  const items: RingWalkItem[] = [];
  let dropped = 0;
  const n = ring.length;
  const m = n - 1; // exclude the closing repeat
  for (let i = 0; i < m; i++) {
    const p = ring[i]!;
    const key = `${snap(p[0]!)},${snap(p[1]!)}`;
    const last = items[items.length - 1];
    if (last && last.key === key) {
      dropped += 1;
      continue;
    }
    items.push({ key, point: p });
  }
  // cyclic duplicate: first == last distinct key (e.g. [..., k, k0] with k0 == items[0].key)
  while (items.length > 1 && items[0]!.key === items[items.length - 1]!.key) {
    items.pop();
    dropped += 1;
  }
  // a ring needs >= 3 DISTINCT snapped vertices to bound an area
  const distinctKeys = new Map<string, 1>();
  for (const item of items) {
    if (!distinctKeys.has(item.key)) distinctKeys.set(item.key, 1);
  }
  if (distinctKeys.size < 3) return null;
  return { items, droppedDuplicates: dropped };
}

// ---------------------------------------------------------------------------
// Douglas-Peucker in the per-arc locally-metric plane (iterative, exact)
// ---------------------------------------------------------------------------

interface PlanePoint {
  x: number;
  y: number;
}

function arcPlane(points: readonly number[][]): PlanePoint[] {
  let latSum = 0;
  for (const p of points) latSum += p[1]!;
  const latMid = latSum / points.length;
  let scaleX = Math.cos((latMid * Math.PI) / 180);
  if (!(scaleX > 1e-6)) scaleX = 1e-6; // polar guard: longitude loses meaning
  const plane: PlanePoint[] = [];
  for (const p of points) plane.push({ x: p[0]! * scaleX, y: p[1]! });
  return plane;
}

/** Squared point-to-segment distance in the plane (degenerate segment = point distance). */
function squaredSegmentDistance(q: PlanePoint, a: PlanePoint, b: PlanePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) {
    const ex = q.x - a.x;
    const ey = q.y - a.y;
    return ex * ex + ey * ey;
  }
  let t = ((q.x - a.x) * dx + (q.y - a.y) * dy) / lengthSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const ex = q.x - (a.x + t * dx);
  const ey = q.y - (a.y + t * dy);
  return ex * ex + ey * ey;
}

/**
 * Iterative Douglas-Peucker over plane[lo..hi]: marks kept[lo..hi] with both
 * endpoints kept. Deterministic: the scanning maximum takes the lowest index
 * on ties; the explicit stack order cannot change the kept set.
 */
function dpMark(plane: PlanePoint[], lo: number, hi: number, tolSq: number, kept: boolean[]): void {
  if (hi - lo < 2) return;
  const stack: number[][] = [[lo, hi]];
  while (stack.length > 0) {
    const range = stack.pop()!;
    const a = range[0]!;
    const b = range[1]!;
    if (b - a < 2) continue;
    const pa = plane[a]!;
    const pb = plane[b]!;
    let bestIdx = -1;
    let bestDist = -1;
    for (let i = a + 1; i < b; i++) {
      const d = squaredSegmentDistance(plane[i]!, pa, pb);
      if (d > bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    if (bestDist > tolSq && bestIdx > 0) {
      kept[bestIdx] = true;
      stack.push([a, bestIdx]);
      stack.push([bestIdx, b]);
    }
  }
}

/**
 * Simplify one arc's point path (open arcs: points[0] and points[len-1] are
 * distinct keys; closed single arcs: first == last). Always keeps at least
 * the two anchor endpoints; a closed arc whose result would fall below 3
 * distinct vertices returns null (caller falls back to the full path).
 */
function simplifyArcPath(points: number[][], toleranceKm: number): number[][] | null {
  const plane = arcPlane(points);
  const tol = toleranceKm / KM_PER_DEGREE_LATITUDE;
  const tolSq = tol * tol;
  const n = points.length;
  const closed = points[0]![0] === points[n - 1]![0] && points[0]![1] === points[n - 1]![1];
  const kept: boolean[] = new Array<boolean>(n).fill(false);
  kept[0] = true;
  kept[n - 1] = true;
  if (closed && n >= 4) {
    // anchor pair: position 0 and the position farthest from it (lowest tie index)
    let far = 1;
    let farDist = -1;
    for (let i = 1; i < n - 1; i++) {
      const d = squaredSegmentDistance(plane[i]!, plane[0]!, plane[0]!);
      if (d > farDist) {
        farDist = d;
        far = i;
      }
    }
    kept[far] = true;
    dpMark(plane, 0, far, tolSq, kept);
    dpMark(plane, far, n - 1, tolSq, kept);
    const out: number[][] = [];
    for (let i = 0; i < n; i++) if (kept[i]) out.push(points[i]!);
    // count distinct vertices (first == last by construction)
    let distinct = 0;
    for (let i = 0; i < out.length - 1; i++) {
      let dup = false;
      for (let j = 0; j < i; j++) {
        if (out[j]![0] === out[i]![0] && out[j]![1] === out[i]![1]) {
          dup = true;
          break;
        }
      }
      if (!dup) distinct += 1;
    }
    if (distinct < 3) return null; // would collapse to a line — caller keeps the full ring
    return out;
  }
  dpMark(plane, 0, n - 1, tolSq, kept);
  const out: number[][] = [];
  for (let i = 0; i < n; i++) if (kept[i]) out.push(points[i]!);
  return out;
}

// ---------------------------------------------------------------------------
// global arc registry
// ---------------------------------------------------------------------------

interface ArcRecord {
  /** Full input path as FIRST seen (orientation of the first-encountering ring). */
  points: number[][];
  /** Encountered forward join (canonical orientation marker). */
  forwardJoin: string;
  /** Simplified path in the first-seen orientation (filled in the canonical pass). */
  simplified: number[][] | null;
  /** Sorted unique feature indices referencing this arc. */
  features: number[];
  /** How many ring encounters reference this arc. */
  uses: number;
}

/**
 * Canonical registry key of an undirected key path. OPEN paths (distinct
 * endpoints): the join oriented so the lexicographically smaller endpoint
 * comes first — both traversals of one shared border chain map to the SAME
 * key. CLOSED paths (first key == last key, a whole ring with no split
 * points — an island or an enclave): the key is the lexicographically
 * minimal ROTATION of the cycle over BOTH directions (Booth's least
 * rotation), because the same cycle is encountered from any starting
 * position and either direction; a plain endpoint tie-break would not
 * normalise rotation and the two neighbours of an enclave would register
 * two different arcs for the same border.
 */
function canonicalArcKey(keys: readonly string[]): { key: string; forward: boolean } {
  const joined = keys.join(">");
  const lastIdx = keys.length - 1;
  if (keys[0]! < keys[lastIdx]!) return { key: joined, forward: true };
  if (keys[0]! > keys[lastIdx]!) {
    const revJoined = keys.slice().reverse().join(">");
    return { key: revJoined, forward: false };
  }
  // closed cycle: minimal rotation over the forward and the reversed cycle
  const head = keys.slice(0, lastIdx); // cycle without the closing repeat
  const forwardJoin = minimalRotationJoin(head);
  const reverseJoin = minimalRotationJoin(head.slice().reverse());
  return forwardJoin <= reverseJoin
    ? { key: forwardJoin, forward: true }
    : { key: reverseJoin, forward: false };
}

/**
 * Booth's least-rotation algorithm (O(n)) over a string sequence: returns
 * the join of the lexicographically minimal rotation of the cycle. The
 * reconstruction (naive all-rotations comparison) is cross-checked in the
 * unit tests on small cycles.
 */
function minimalRotationJoin(cycle: readonly string[]): string {
  const n = cycle.length;
  if (n === 0) return "";
  if (n === 1) return cycle[0]!;
  const s = cycle.concat(cycle);
  const f: number[] = new Array<number>(s.length).fill(-1);
  let k = 0;
  for (let j = 1; j < s.length; j++) {
    const sj = s[j]!;
    let i = f[j - k - 1] ?? -1;
    while (i !== -1 && sj !== s[k + i + 1]!) {
      if (sj < s[k + i + 1]!) k = j - i - 1;
      i = f[i] ?? -1;
    }
    if (i === -1 && sj !== s[k + 0]!) {
      if (sj < s[k + 0]!) k = j;
      f[j - k] = -1;
    } else {
      f[j - k] = i + 1;
    }
  }
  // join the winning rotation (k in 0..n-1 after modular wrap)
  const start = k % n;
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(s[(start + i) % n]!);
  return out.join(">");
}

// ---------------------------------------------------------------------------
// main entry
// ---------------------------------------------------------------------------

function partsOf(geometry: GeoJsonPolygonGeometry): GeoJsonPolygon[] {
  return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
}

/**
 * Simplify a province feature list with the shared-edge guarantee (header).
 * The output feature ORDER matches the input order (consumers join tier
 * geometry back to province records by array index — GEO entity model's
 * geometryTierRefs).
 */
export function simplifyFeatures(
  features: readonly SimplifyFeature[],
  options: SimplifyOptions,
): SimplifyResult {
  const toleranceKm = options.toleranceKm;
  if (!Number.isFinite(toleranceKm) || toleranceKm <= 0) {
    return {
      ok: false,
      error: {
        code: "GEO-SIMPLIFY-TOLERANCE-KM",
        featureIndex: -1,
        partIndex: -1,
        ringIndex: -1,
        detail: `toleranceKm must be finite and > 0, got ${toleranceKm}`,
      },
    };
  }
  const vertexToleranceDeg = options.vertexToleranceDeg ?? 1e-9;
  if (!Number.isFinite(vertexToleranceDeg) || vertexToleranceDeg <= 0) {
    return {
      ok: false,
      error: {
        code: "GEO-SIMPLIFY-VERTEX-TOLERANCE",
        featureIndex: -1,
        partIndex: -1,
        ringIndex: -1,
        detail: `vertexToleranceDeg must be finite and > 0, got ${vertexToleranceDeg}`,
      },
    };
  }

  // ---- phase A: strict input validation + ring walks -----------------------
  interface WalkedRing {
    items: RingWalkItem[];
    splitIndices: number[];
  }
  interface WalkedFeature {
    /** parts -> rings (the GeoJSON part/ring structure is preserved end to end). */
    parts: WalkedRing[][];
    nullGeometry: boolean;
  }
  const walked: WalkedFeature[] = [];
  let nullGeometryCount = 0;
  let ringCount = 0;
  let droppedDuplicatePositions = 0;
  let inputVertexCount = 0;
  const scale = 1 / vertexToleranceDeg;
  for (let fi = 0; fi < features.length; fi++) {
    const geometry = features[fi]!.geometry;
    if (!geometry) {
      walked.push({ parts: [], nullGeometry: true });
      nullGeometryCount += 1;
      continue;
    }
    const parts = partsOf(geometry);
    const walkedParts: WalkedRing[][] = [];
    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi]!;
      const rings: WalkedRing[] = [];
      for (let ri = 0; ri < part.length; ri++) {
        const ring = part[ri]!;
        const n = ring.length;
        if (n < 4) {
          return {
            ok: false,
            error: {
              code: "GEO-SIMPLIFY-RING-DEGENERATE",
              featureIndex: fi,
              partIndex: pi,
              ringIndex: ri,
              detail: `ring has ${n} positions; a closed area needs >= 4`,
            },
          };
        }
        if (ring[0]![0] !== ring[n - 1]![0] || ring[0]![1] !== ring[n - 1]![1]) {
          return {
            ok: false,
            error: {
              code: "GEO-SIMPLIFY-RING-OPEN",
              featureIndex: fi,
              partIndex: pi,
              ringIndex: ri,
              detail: `first [${ring[0]![0]}, ${ring[0]![1]}] != last [${ring[n - 1]![0]}, ${ring[n - 1]![1]}] — rings must be explicitly closed`,
            },
          };
        }
        const walk = walkRing(ring, scale);
        if (!walk) {
          return {
            ok: false,
            error: {
              code: "GEO-SIMPLIFY-RING-DEGENERATE",
              featureIndex: fi,
              partIndex: pi,
              ringIndex: ri,
              detail: `ring has fewer than 3 distinct vertices within the ${vertexToleranceDeg} degree vertex tolerance`,
            },
          };
        }
        droppedDuplicatePositions += walk.droppedDuplicates;
        inputVertexCount += walk.items.length;
        ringCount += 1;
        rings.push({ items: walk.items, splitIndices: [] });
      }
      walkedParts.push(rings);
    }
    walked.push({ parts: walkedParts, nullGeometry: false });
  }

  // ---- phase B: global edge identity ---------------------------------------
  const identity = buildEdgeIdentity(features, scale, true);

  // ---- phase C: split points per ring (sharing-structure changes) ----------
  for (let fi = 0; fi < features.length; fi++) {
    const wf = walked[fi]!;
    if (wf.nullGeometry) continue;
    for (const part of wf.parts) {
      for (const ring of part) {
      const items = ring.items;
      const m = items.length;
      for (let i = 0; i < m; i++) {
        const prev = items[(i - 1 + m) % m]!;
        const next = items[(i + 1) % m]!;
        const prevKey = undirectedEdgeKey(prev.key, items[i]!.key);
        const nextKey = undirectedEdgeKey(items[i]!.key, next.key);
        const prevUse = identity.edgeUses.get(prevKey);
        const nextUse = identity.edgeUses.get(nextKey);
        // ring-sensitive sharing comparison: the chain continues through i
        // only when the facing RING-SIDE set is constant across i (a feature
        // that borders us from two parts of its geometry — main + exclave —
        // has one feature id but two ring sides, and the border MUST split
        // where the facing ring changes, or the neighbour would own one long
        // arc while our side owns two short ones and the two would simplify
        // independently)
        let same = false;
        if (prevUse !== undefined && nextUse !== undefined) {
          const prevSides = prevUse.sideIds;
          const nextSides = nextUse.sideIds;
          same = prevSides.length === nextSides.length;
          if (same) {
            for (let k = 0; k < prevSides.length; k++) {
              if (prevSides[k] !== nextSides[k]) {
                same = false;
                break;
              }
            }
          }
        }
        if (!same) ring.splitIndices.push(i);
      }
      }
    }
  }

  // ---- phase D: arc registry (first-seen orientation wins) ------------------
  interface RingArcRef {
    record: ArcRecord;
    forward: boolean;
  }
  const registry = new Map<string, ArcRecord>();
  const registryKeys: string[] = [];
  const ringArcs: RingArcRef[][][][] = []; // [feature][part][ring] -> arc refs in ring order
  for (let fi = 0; fi < features.length; fi++) {
    const wf = walked[fi]!;
    const perFeature: RingArcRef[][][] = [];
    if (wf.nullGeometry) {
      ringArcs.push(perFeature);
      continue;
    }
    for (const part of wf.parts) {
      const perRing: RingArcRef[][] = [];
      for (const ring of part) {
      const items = ring.items;
      const m = items.length;
      const refs: RingArcRef[] = [];
      const s = ring.splitIndices.length;
      if (s === 0) {
        // one closed arc: the whole ring (start == end at position 0)
        const keys: string[] = [];
        for (const item of items) keys.push(item.key);
        keys.push(items[0]!.key);
        const points: number[][] = [];
        for (const item of items) points.push(item.point);
        points.push(items[0]!.point);
        const canonical = canonicalArcKey(keys);
        let record = registry.get(canonical.key);
        if (!record) {
          record = { points, forwardJoin: keys.join(">"), simplified: null, features: [], uses: 0 };
          registry.set(canonical.key, record);
          registryKeys.push(canonical.key);
        }
        const forward = keys.join(">") === record.forwardJoin;
        insertSortedUnique(record.features, fi);
        record.uses += 1;
        refs.push({ record, forward });
      } else {
        for (let j = 0; j < s; j++) {
          const startIdx = ring.splitIndices[j]!;
          const endIdx = ring.splitIndices[(j + 1) % s]!;
          // modular path from startIdx to endIdx inclusive (both endpoints)
          const keys: string[] = [];
          const points: number[][] = [];
          let i = startIdx;
          for (let guard = 0; guard <= m; guard++) {
            keys.push(items[i]!.key);
            points.push(items[i]!.point);
            if (i === endIdx) break;
            i = (i + 1) % m;
          }
          const canonical = canonicalArcKey(keys);
          let record = registry.get(canonical.key);
          if (!record) {
            record = { points, forwardJoin: keys.join(">"), simplified: null, features: [], uses: 0 };
            registry.set(canonical.key, record);
            registryKeys.push(canonical.key);
          }
          const forward = keys.join(">") === record.forwardJoin;
          insertSortedUnique(record.features, fi);
          record.uses += 1;
          refs.push({ record, forward });
        }
      }
      perRing.push(refs);
      }
      perFeature.push(perRing);
    }
    ringArcs.push(perFeature);
  }

  // ---- phase E: simplify every arc exactly once, canonical key order -------
  registryKeys.sort();
  let sharedArcCount = 0;
  let singleFeatureArcCount = 0;
  for (const key of registryKeys) {
    const record = registry.get(key)!;
    if (record.features.length >= 2) sharedArcCount += 1;
    else singleFeatureArcCount += 1;
    record.simplified = simplifyArcPath(record.points, toleranceKm);
  }

  /**
   * Does this arc's CURRENT simplified path contain the given undirected
   * edge key (snapped with the same identity scale)?
   */
  const snapValue = (v: number): number => Math.round(v * scale);
  function simplifiedPathHasEdge(record: ArcRecord, edgeKey: string): boolean {
    const path = record.simplified;
    if (!path) return false;
    for (let i = 0; i < path.length - 1; i++) {
      const p = path[i]!;
      const q = path[i + 1]!;
      const ka = `${snapValue(p[0]!)},${snapValue(p[1]!)}`;
      const kb = `${snapValue(q[0]!)},${snapValue(q[1]!)}`;
      if (ka === kb) continue;
      const key = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
      if (key === edgeKey) return true;
    }
    return false;
  }

  /**
   * Count distinct vertices of a closed output ring (closing repeat
   * excluded; O(v^2) distinct scan — output rings are small by construction).
   */
  function distinctClosedRingVertices(ring: number[][]): number {
    let distinct = 0;
    for (let i = 0; i < ring.length - 1; i++) {
      let dup = false;
      for (let j = 0; j < i; j++) {
        if (ring[j]![0] === ring[i]![0] && ring[j]![1] === ring[i]![1]) {
          dup = true;
          break;
        }
      }
      if (!dup) distinct += 1;
    }
    return distinct;
  }

  /** Rebuild all features from the current arc registry (pure re-run).
   * Rings whose arc-based emission would collapse below 3 distinct vertices
   * are emitted with their FULL original path and their arc references are
   * reported back so the caller can restore those arcs (collapse
   * contagion: the neighbours must then emit the same full border). */
  function rebuildFeatures(): {
    features: SimplifyFeature[];
    outputVertexCount: number;
    ringsKeptFullCount: number;
    collapsedRingRefs: RingArcRef[][];
  } {
    const rebuilt: SimplifyFeature[] = [];
    let outVertices = 0;
    let keptFull = 0;
    const collapsedRingRefs: RingArcRef[][] = [];
    for (let fi = 0; fi < features.length; fi++) {
      const input = features[fi]!;
      const wf = walked[fi]!;
      if (wf.nullGeometry) {
        const passthrough: SimplifyFeature = { geometry: null };
        if (input.name !== undefined) passthrough.name = input.name;
        rebuilt.push(passthrough);
        continue;
      }
      const outParts: GeoJsonPolygon[] = [];
      for (let pi = 0; pi < wf.parts.length; pi++) {
        const part = wf.parts[pi]!;
        const outRings: number[][][] = [];
        for (let ri = 0; ri < part.length; ri++) {
          const refs = ringArcs[fi]![pi]![ri]!;
          const outRing: number[][] = [];
          // assemble the ring from the arcs as they currently stand (a
          // single closed arc — an island / enclave ring — is reused as
          // stored: ring rotation and winding are informationally
          // equivalent cyclic properties, the source mixes CW/CCW anyway)
          if (refs.length === 1) {
            const record = refs[0]!.record;
            const simplified = record.simplified;
            if (simplified === null) {
              // the closed arc would collapse below 3 distinct vertices:
              // keep the full original path (every ring referencing this
              // record sees the same null and emits its own full path —
              // the cycle is identical, so the pair stays consistent)
              for (const item of part[ri]!.items) outRing.push(item.point);
              outRing.push(part[ri]!.items[0]!.point);
              if (!collapsedOnce[fi]![pi]![ri]) {
                collapsedOnce[fi]![pi]![ri] = true;
                keptFull += 1;
              }
            } else {
              for (const p of simplified) outRing.push(p);
            }
          } else {
            for (let a = 0; a < refs.length; a++) {
              const ref = refs[a]!;
              const simplified = ref.record.simplified;
              const path = simplified === null ? ref.record.points : simplified;
              const oriented = ref.forward ? path : path.slice().reverse();
              const offset = a === 0 ? 0 : 1; // drop the duplicated junction vertex
              for (let k = offset; k < oriented.length; k++) outRing.push(oriented[k]!);
            }
          }
          if (distinctClosedRingVertices(outRing) < 3) {
            // the ring would collapse below 3 distinct vertices: emit the
            // full original path AND report the ring's arcs for collapse
            // contagion (every referencing neighbour must emit the same
            // full border — a lone fallback would desynchronise the pair)
            outRing.length = 0;
            for (const item of part[ri]!.items) outRing.push(item.point);
            outRing.push(part[ri]!.items[0]!.point);
            if (!collapsedOnce[fi]![pi]![ri]) {
              collapsedOnce[fi]![pi]![ri] = true;
              keptFull += 1;
            }
            collapsedRingRefs.push(refs);
          }
          outVertices += distinctClosedRingVertices(outRing);
          outRings.push(outRing);
        }
        outParts.push(outRings);
      }
      const outFeature: SimplifyFeature = { geometry: null };
      if (input.name !== undefined) outFeature.name = input.name;
      const firstGeometry = input.geometry!;
      outFeature.geometry =
        firstGeometry.type === "Polygon"
          ? { type: "Polygon", coordinates: outParts[0] === undefined ? [] : outParts[0]! }
          : { type: "MultiPolygon", coordinates: outParts };
      rebuilt.push(outFeature);
    }
    return {
      features: rebuilt,
      outputVertexCount: outVertices,
      ringsKeptFullCount: keptFull,
      collapsedRingRefs,
    };
  }

  // ---- phase F: rebuild + collapse-contagion + chord-coincidence repair ----
  // Two deterministic repair mechanisms, applied to convergence:
  //
  // (1) COLLAPSE CONTAGION: a ring whose arcs all reduce to endpoints can
  //     fall below 3 distinct vertices (tiny municipalities at coarse
  //     tolerances). The ring keeps its full path — and every arc it
  //     references is restored to the FULL path too, so the neighbouring
  //     ring emits the identical full border instead of the simplified
  //     chord (a lone per-ring fallback would desynchronise the two sides
  //     of the border and drop the pair's shared edges).
  // (2) CHORD COINCIDENCE: a simplified chord can coincide with an
  //     unrelated existing edge (tiny-municipality regions), gathering
  //     >= 3 ring-sides on one undirected edge key; the offending arc is
  //     restored to its full path (smallest canonical arc key wins).
  //
  // Both mechanisms only ever restore arcs to full paths (adding
  // vertices), so a ring never re-collapses after restoration and an arc
  // is never restored twice — the loop is bounded by the arc count. After
  // convergence the simplified dataset has 0 edges with >= 3 sides, 0
  // two-sided same-feature edges, 0 fabricated neighbour pairs and 0 lost
  // source borders — the full acceptance property.
  const collapsedOnce: boolean[][][] = [];
  for (const wf of walked) {
    const perFeature: boolean[][] = [];
    for (const part of wf.parts) {
      const perPart: boolean[] = [];
      for (let ri = 0; ri < part.length; ri++) perPart.push(false);
      perFeature.push(perPart);
    }
    collapsedOnce.push(perFeature);
  }
  // the repair loop below always executes its first pass, so these are
  // definitely assigned before any read (definite-assignment assertions —
  // initialising them to zeros would be a useless assignment)
  let outFeatures!: SimplifyFeature[];
  let outputVertexCount!: number;
  let ringsKeptFullCount!: number;
  let repairedArcCount = 0;
  for (let attempt = 0; ; attempt++) {
    const rebuilt = rebuildFeatures();
    outFeatures = rebuilt.features;
    outputVertexCount = rebuilt.outputVertexCount;
    ringsKeptFullCount = rebuilt.ringsKeptFullCount;

    // (1) collapse contagion — restore every arc of every collapsed ring
    let restoredThisPass = 0;
    for (const refs of rebuilt.collapsedRingRefs) {
      for (const ref of refs) {
        const record = ref.record;
        if (record.simplified !== null && record.simplified !== record.points) {
          record.simplified = record.points;
          repairedArcCount += 1;
          restoredThisPass += 1;
        }
      }
    }
    if (restoredThisPass > 0) continue; // re-run with the restored borders

    // (2) chord coincidence — restore one arc per >= 3-side edge
    const outIdentity = buildEdgeIdentity(outFeatures, scale, true);
    const multiUseKeys: string[] = [];
    for (const k of outIdentity.edgeKeys) {
      if (outIdentity.edgeUses.get(k)!.sides >= 3) multiUseKeys.push(k);
    }
    if (multiUseKeys.length === 0) break;
    multiUseKeys.sort();
    let chordRestored = 0;
    for (const edgeKey of multiUseKeys) {
      for (const arcKey of registryKeys) {
        const record = registry.get(arcKey)!;
        if (record.simplified === null) continue;
        if (record.simplified === record.points) continue; // already restored
        if (simplifiedPathHasEdge(record, edgeKey)) {
          record.simplified = record.points; // full restoration (deterministic)
          repairedArcCount += 1;
          chordRestored += 1;
          break; // one arc per offending edge per pass
        }
      }
    }
    if (chordRestored === 0) break; // defensive: irreducible coincidence
    if (attempt > registryKeys.length * 2 + 8) break; // defensive bound
  }

  return {
    ok: true,
    features: outFeatures,
    stats: {
      featureCount: features.length,
      nullGeometryCount,
      ringCount,
      inputVertexCount,
      outputVertexCount,
      droppedDuplicatePositions,
      arcCount: registryKeys.length,
      sharedArcCount,
      singleFeatureArcCount,
      ringsKeptFullCount,
      repairedArcCount,
    },
  };
}

// ---------------------------------------------------------------------------
// independent shared-edge integrity verification (acceptance helper)
// ---------------------------------------------------------------------------

/** Integrity findings of the simplified coverage against its source. */
export interface SharedEdgeIntegrityReport {
  /** Simplified undirected edges used by exactly 2 distinct features. */
  sharedEdgeCount: number;
  /** Edges used by >= 3 ring-sides (an overlap-form mismatch). */
  multiUseEdgeCount: number;
  /** Edges used by 2 ring-sides of the SAME feature (a self-overlap mismatch). */
  sameFeatureBothSidesCount: number;
  /** Shared edges whose feature pair shared NO edge in the source (a fabricated adjacency). */
  unknownNeighbourPairCount: number;
  /** Source neighbour pairs that lost EVERY shared edge in the simplified output (a dropped/duplicated border). */
  lostBorderPairCount: number;
  /** Distinct undirected edges of the simplified dataset. */
  simplifiedEdgeCount: number;
  /** Distinct undirected edges of the source dataset. */
  sourceEdgeCount: number;
  /** Neighbour pairs of the source dataset. */
  sourcePairCount: number;
}

/**
 * Independently verify the shared-border acceptance property: every
 * simplified edge used by two sides must belong to two DISTINCT features
 * that already shared a border edge in the source, and every source
 * neighbour pair must still own at least one shared edge (a shared arc
 * always keeps its two junction endpoints, so a pair can never legitimately
 * lose its whole border). All four mismatch counters must be 0 for a
 * compliant simplification (used by the WBS-008019 acceptance tests and
 * reusable by the WBS-008037 property sweep).
 */
export function verifySharedEdgeIntegrity(
  source: readonly SimplifyFeature[],
  simplified: readonly SimplifyFeature[],
  options?: { vertexToleranceDeg?: number },
): SharedEdgeIntegrityReport {
  const vertexToleranceDeg = options?.vertexToleranceDeg ?? 1e-9;
  const scale = 1 / vertexToleranceDeg;
  const sourceIdentity = buildEdgeIdentity(source, scale, true);
  const simplifiedIdentity = buildEdgeIdentity(simplified, scale, true);
  const keys = simplifiedIdentity.edgeKeys.slice().sort();
  const simplifiedPairCounts = new Map<string, number>();
  let sharedEdgeCount = 0;
  let multiUseEdgeCount = 0;
  let sameFeatureBothSidesCount = 0;
  let unknownNeighbourPairCount = 0;
  for (const key of keys) {
    const use = simplifiedIdentity.edgeUses.get(key)!;
    if (use.sides >= 3) {
      multiUseEdgeCount += 1;
      continue;
    }
    if (use.sides <= 1) continue; // coastline / boundary edge
    if (use.features.length === 1) {
      sameFeatureBothSidesCount += 1;
      continue;
    }
    sharedEdgeCount += 1;
    const pairKey = `${use.features[0]!}-${use.features[1]!}`;
    simplifiedPairCounts.set(pairKey, (simplifiedPairCounts.get(pairKey) ?? 0) + 1);
    if (!sourceIdentity.pairKeys.has(pairKey)) unknownNeighbourPairCount += 1;
  }
  let lostBorderPairCount = 0;
  for (const pairKey of sourceIdentity.pairKeyList) {
    if ((simplifiedPairCounts.get(pairKey) ?? 0) === 0) lostBorderPairCount += 1;
  }
  return {
    sharedEdgeCount,
    multiUseEdgeCount,
    sameFeatureBothSidesCount,
    unknownNeighbourPairCount,
    lostBorderPairCount,
    simplifiedEdgeCount: keys.length,
    sourceEdgeCount: sourceIdentity.edgeKeys.length,
    sourcePairCount: sourceIdentity.pairKeyList.length,
  };
}
