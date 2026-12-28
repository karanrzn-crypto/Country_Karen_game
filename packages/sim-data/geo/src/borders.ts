/**
 * borders.ts — country border polygons by dissolve + the GEO.017 shared-border
 * consistency check (WBS-008027, P05 wave 5).
 *
 * The country border dataset is DERIVED from the committed province dataset
 * (rule R7 of the build pipeline): every country-level polygon is the union of
 * its provinces' polygons, computed by shared-edge cancellation on the same
 * snapped edge identity the topology validator uses (vertexToleranceDeg,
 * default 1e-9 degrees). No new coordinates are introduced — every output
 * vertex is a byte-untouched source coordinate (the first-seen raw pair of its
 * snapped junction); ring ASSEMBLY and winding normalisation are the only
 * derived structure.
 *
 * ALGORITHM (deterministic, documented):
 *   1. EDGE PASS — every province ring-side registers a use of its undirected
 *      snapped edge. An edge with 2 ring-sides of two provinces of the SAME
 *      country is INTERIOR (cancelled); 2 sides of DIFFERENT countries is a
 *      LAND BORDER (kept, one half-edge per country); 1 side is COAST (kept,
 *      one country half-edge + one water half-edge). Sides > 2, a same-feature
 *      double use, or two provinces walking a shared edge in the SAME
 *      direction are typed errors (the committed dataset is locked clean by
 *      the topology validator, so these are defensive refusals).
 *   2. FACE STITCHING — at every vertex the outgoing half-edges are sorted by
 *      atan2 angle (ties broken by destination key). The right-face walk rule
 *      next(h) = the CCW predecessor of twin(h) traces, for every half-edge
 *      exactly once, the face on its RIGHT: land half-edges (walked in the
 *      province-ring direction — NE winding puts territory consistently on
 *      the right) trace country faces; water half-edges trace water faces.
 *      A land walk with negative shoelace area is an OUTER ring, positive a
 *      HOLE (an enclave or interior water pocket of the same country); holes
 *      are attached to the smallest containing outer ring of the same country.
 *   3. WINDING NORMALISATION — output rings are normalised to RFC 7946
 *      (outer CCW, holes CW). Vertices stay byte-untouched; only ring order
 *      and direction are derived.
 *   4. GAP LEDGER (the WBS-008027 repair work-list) — the topology gap rule
 *      (a single-use edge whose BOTH endpoints are junctions) flags the
 *      Natural Earth sliver candidates. Each flagged edge is classified by
 *      its EMPTY side: the side of the edge inside no province. The empty
 *      side is located against the connected single-use cycle the edge
 *      belongs to — OUTSIDE that cycle the water is ocean/estuary-connected
 *      (kept as coastline, nothing is fabricated over water); INSIDE it the
 *      water is an enclosed pocket, confirmed as water by the committed
 *      hydrography (a lake polygon covering it, or a coastline/river/lake
 *      feature tracing vertices inside it — the enclosed Caspian shoreline
 *      is such a row on the committed dataset) and kept as coastline; a
 *      small evidence-less pocket (<= POCKET_SLIVER_MAX_KM2, e.g. the
 *      Uruguay-river channel quad between Brazil and Uruguay) is kept as an
 *      unowned channel sliver — water, with no ownership fabricated; a
 *      LARGER evidence-less pocket is returned with disposition
 *      REQUIRES-RULE and the build refuses to pass — an honest failure
 *      instead of a silent guess. On the committed dataset all 71 flagged
 *      edges classify as water and none requires a rule.
 *
 * The module never throws and never mutates its inputs; every refusal is a
 * typed record (code + detail, CS-09).
 *
 * Determinism: no clock, no entropy, no Map/Set ITERATION — collection keys
 * are pushed to plain arrays, canonically sorted, then walked
 * (LINT-DET-DATE/RAND/ORDER).
 */
import { authalicPolygonAreaKm2, type GeoJsonMultiPolygon, type GeoJsonPolygon, type GeoJsonPolygonGeometry } from "./measure.ts";
import { validateFeatureRings } from "./topology.ts";

/**
 * Upper bound (km²) for an evidence-less enclosed pocket to be kept as an
 * unowned channel sliver (rule of the WBS-008027 gap ledger): a strip this
 * small between two neighbouring countries is a river-channel artifact of
 * the source coverage, and keeping it as water fabricates nothing — while
 * assigning it to a country would fabricate ownership the source does not
 * support. A LARGER evidence-less pocket is not a plausible channel sliver
 * and refuses the build (REQUIRES-RULE) for human classification.
 */
export const POCKET_SLIVER_MAX_KM2 = 100;

/** A province for the dissolve: stable id + its administering country key. */
export interface BorderProvinceFeature {
  provinceId: number;
  name: string;
  /** Country key — the administering entity (Natural Earth `admin`). */
  country: string;
  geometry: GeoJsonPolygonGeometry | null;
}

/** Country polygon geometry: Polygon or MultiPolygon (RFC 7946 winding). */
export type CountryGeometry =
  | { type: "Polygon"; coordinates: GeoJsonPolygon }
  | { type: "MultiPolygon"; coordinates: GeoJsonMultiPolygon };

/** One country border feature of the derived dataset. */
export interface CountryBorderFeature {
  /** Country key = the administering entity string (join key for CTY/TER). */
  countryKey: string;
  name: string;
  provinceCount: number;
  geometry: CountryGeometry;
}

/** One discharged row of the gap repair work-list (the 71-rule rows). */
export interface GapDispositionRow {
  /** Canonical snapped undirected edge key ("a~b", a<b). */
  edgeKey: string;
  /** Raw midpoint of the first-seen endpoints (lon, lat). */
  midpoint: [number, number];
  ownerProvinceId: number;
  ownerProvinceName: string;
  ownerCountry: string;
  /** Distinct provinces touching the edge endpoints (junction evidence). */
  junctionFeatureCounts: [number, number];
  edgeLengthDeg: number;
  /** Where the empty side of the edge lies. */
  emptyFace:
    | "ocean-connected-water"
    | "enclosed-lake"
    | "enclosed-hydro-water"
    | "enclosed-channel-sliver"
    | "enclosed-pocket";
  /** Lake srcId covering the empty side (enclosed-lake rows only). */
  lakeSrcId: string | null;
  /** Hydro features with vertices inside the pocket (enclosed-hydro-water rows). */
  pocketHydroSrcIds: string[];
  disposition: "kept-as-coastline" | "REQUIRES-RULE";
  evidence: string;
}

/** A country excluded from the dataset with a documented reason. */
export interface ExcludedCountryRow {
  countryKey: string;
  reason: string;
}

export interface DissolveStats {
  provinceCount: number;
  countryCount: number;
  edgeCount: number;
  interiorEdgeCount: number;
  borderEdgeCount: number;
  coastEdgeCount: number;
  landRingCount: number;
  holeRingCount: number;
  waterFaceCount: number;
  gapEdgeCount: number;
  keptAsCoastlineCount: number;
  requiresRuleCount: number;
}

export interface DissolveResult {
  ok: true;
  countries: CountryBorderFeature[];
  gapLedger: GapDispositionRow[];
  excludedCountries: ExcludedCountryRow[];
  stats: DissolveStats;
}

export type DissolveErrorCode =
  | "GEO-BORDERS-EMPTY-COUNTRY"
  | "GEO-BORDERS-NULL-GEOMETRY"
  | "GEO-BORDERS-RING-INVALID"
  | "GEO-BORDERS-MULTI-USE"
  | "GEO-BORDERS-SELF-EDGE"
  | "GEO-BORDERS-DIR-CONFLICT"
  | "GEO-BORDERS-WALK-OPEN"
  | "GEO-BORDERS-FACE-MIXED"
  | "GEO-BORDERS-RING-DEGENERATE"
  | "GEO-BORDERS-HOLE-UNPLACED"
  | "GEO-BORDERS-EMPTY-SIDE-UNRESOLVED"
  | "GEO-BORDERS-GAP-COVERED";

export interface DissolveError {
  code: DissolveErrorCode;
  detail: string;
}

export interface DissolveOptions {
  /** Vertex snapping tolerance in degrees (default 1e-9, as in topology). */
  vertexToleranceDeg?: number;
  /** Countries excluded from the dataset with documented reasons. */
  excludedCountries?: Record<string, string>;
  /**
   * The committed hydrography, for the enclosed-pocket water evidence: lake
   * polygons covering the empty side, and any hydro feature whose vertices
   * lie inside the pocket (coastline tracing an enclosed sea, a river
   * tracing the river channel between two provinces). Every feature carries
   * its srcId, class and geometry; the build passes the committed dataset.
   */
  hydrography?: readonly { srcId: string; class: string; geometry: unknown }[];
}

/** Water half-edge sentinel country (never a real country key). */
const WATER = "\u0000water";

type Ring = number[][];

function partsOf(geometry: GeoJsonPolygonGeometry): GeoJsonPolygon[] {
  return geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
}

function shoelaceArea(ring: Ring): number {
  let a = 0;
  const n = ring.length - 1;
  for (let i = 0; i < n; i++) a += ring[i]![0]! * ring[i + 1]![1]! - ring[i + 1]![0]! * ring[i]![1]!;
  return a / 2;
}

function pointInRing(pt: readonly number[], ring: Ring): boolean {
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

function pointInFeature(pt: readonly number[], geometry: GeoJsonPolygonGeometry): boolean {
  for (const part of partsOf(geometry)) {
    if (part.length === 0 || !pointInRing(pt, part[0]!)) continue;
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

function insertSortedUnique(arr: number[], value: number): void {
  let at = 0;
  while (at < arr.length && arr[at]! < value) at++;
  if (arr[at] === value) return;
  arr.splice(at, 0, value);
}

interface HalfEdge {
  from: string;
  to: string;
  /** Country key, or the WATER sentinel. */
  country: string;
  ownerFeature: number;
}

/**
 * Dissolve a province collection into country border polygons.
 * Pure and deterministic; every refusal is a typed error record.
 */
export function dissolveProvincesByCountry(
  features: readonly BorderProvinceFeature[],
  options: DissolveOptions = {},
): DissolveResult | { ok: false; error: DissolveError } {
  const tolerance = options.vertexToleranceDeg ?? 1e-9;
  const scale = 1 / tolerance;
  const snap = (v: number): number => Math.round(v * scale);
  const vkey = (p: readonly number[]): string => `${snap(p[0]!)},${snap(p[1]!)}`;

  // ---- input validation -----------------------------------------------------
  for (let fi = 0; fi < features.length; fi++) {
    const f = features[fi]!;
    if (typeof f.country !== "string" || f.country.length === 0 || f.country === WATER) {
      return {
        ok: false,
        error: {
          code: "GEO-BORDERS-EMPTY-COUNTRY",
          detail: `province ${f.provinceId} (${f.name}) has no country key — every province must carry its administering entity`,
        },
      };
    }
    if (!f.geometry) {
      return {
        ok: false,
        error: {
          code: "GEO-BORDERS-NULL-GEOMETRY",
          detail: `province ${f.provinceId} (${f.name}) has null geometry (the committed dataset locks 0 null geometries)`,
        },
      };
    }
    const ringIssues = validateFeatureRings(f.geometry);
    if (ringIssues.length > 0) {
      return {
        ok: false,
        error: {
          code: "GEO-BORDERS-RING-INVALID",
          detail: `province ${f.provinceId} (${f.name}) fails ring validation: ${ringIssues[0]!.code} — ${ringIssues[0]!.detail}`,
        },
      };
    }
    // winding contract: the face stitching walks ring sides with territory on
    // the RIGHT (the Natural Earth convention — outer rings CW, holes CCW).
    // Wrong winding would silently flip the faces, so it is a typed refusal.
    const parts = partsOf(f.geometry);
    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi]!;
      for (let ri = 0; ri < part.length; ri++) {
        const area = shoelaceArea(part[ri]!);
        if (ri === 0 && area >= 0) {
          return {
            ok: false,
            error: {
              code: "GEO-BORDERS-RING-INVALID",
              detail: `province ${f.provinceId} (${f.name}) part ${pi}: outer ring winding is CCW/flat (shoelace ${area}) — the dissolve requires the Natural Earth convention (outer CW, holes CCW)`,
            },
          };
        }
        if (ri > 0 && area <= 0) {
          return {
            ok: false,
            error: {
              code: "GEO-BORDERS-RING-INVALID",
              detail: `province ${f.provinceId} (${f.name}) part ${pi} ring ${ri}: hole winding is CW/flat (shoelace ${area}) — the dissolve requires the Natural Earth convention (outer CW, holes CCW)`,
            },
          };
        }
      }
    }
  }

  // ---- edge pass ------------------------------------------------------------
  interface EdgeUse {
    sides: number;
    features: number[];
    /** Ring-side uses: direction as walked by the province ring. */
    uses: { feature: number; from: string; to: string; p: readonly number[]; q: readonly number[] }[];
  }
  const edgeUses = new Map<string, EdgeUse>();
  const edgeKeys: string[] = [];
  const vertexFeatures = new Map<string, number[]>();
  const vertexKeys: string[] = [];
  const vertexCoord = new Map<string, [number, number]>();
  const noteVertex = (k: string, raw: readonly number[]): void => {
    if (!vertexCoord.has(k)) vertexCoord.set(k, [raw[0]!, raw[1]!]);
    if (!vertexFeatures.has(k)) {
      vertexFeatures.set(k, []);
      vertexKeys.push(k);
    }
  };

  for (let fi = 0; fi < features.length; fi++) {
    const f = features[fi]!;
    // non-null: the input validation pass above refused every null geometry
    const parts = partsOf(f.geometry!);
    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi]!;
      for (let ri = 0; ri < part.length; ri++) {
        const ring = part[ri]!;
        const m = ring.length - 1; // closed (validated above)
        for (let i = 0; i < m; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % m]!;
          const ka = vkey(p);
          const kb = vkey(q);
          noteVertex(ka, p);
          noteVertex(kb, q);
          insertSortedUnique(vertexFeatures.get(ka)!, fi);
          insertSortedUnique(vertexFeatures.get(kb)!, fi);
          if (ka === kb) continue; // snapped zero-length edge (counted by topology)
          const ek = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
          let use = edgeUses.get(ek);
          if (!use) {
            use = { sides: 0, features: [], uses: [] };
            edgeUses.set(ek, use);
            edgeKeys.push(ek);
          }
          use.sides += 1;
          insertSortedUnique(use.features, fi);
          use.uses.push({ feature: fi, from: ka, to: kb, p, q });
        }
      }
    }
  }
  edgeKeys.sort();

  // classify edges + build half-edges
  const halfEdges: HalfEdge[] = [];
  let interiorEdgeCount = 0;
  let borderEdgeCount = 0;
  let coastEdgeCount = 0;
  const coastEdges: { key: string; from: string; to: string; p: readonly number[]; q: readonly number[]; feature: number }[] = [];
  for (const ek of edgeKeys) {
    const use = edgeUses.get(ek)!;
    if (use.sides > 2) {
      return {
        ok: false,
        error: {
          code: "GEO-BORDERS-MULTI-USE",
          detail: `edge ${ek} is used by ${use.sides} ring-sides — the topology validator locks this to 0`,
        },
      };
    }
    if (use.sides === 2 && use.features.length === 1) {
      return {
        ok: false,
        error: {
          code: "GEO-BORDERS-SELF-EDGE",
          detail: `edge ${ek} is used twice by feature ${use.features[0]} (self-overlap)`,
        },
      };
    }
    if (use.sides === 2) {
      const [ua, ub] = use.uses;
      const fa = features[ua!.feature]!;
      const fb = features[ub!.feature]!;
      if (ua!.from === ub!.from) {
        return {
          ok: false,
          error: {
            code: "GEO-BORDERS-DIR-CONFLICT",
            detail: `edge ${ek} is walked in the SAME direction by ${fa.name} and ${fb.name} — shared edges must be walked in opposite directions`,
          },
        };
      }
      if (fa.country === fb.country) {
        interiorEdgeCount += 1; // cancelled: interior to the merged country polygon
        continue;
      }
      borderEdgeCount += 1;
      halfEdges.push({ from: ua!.from, to: ua!.to, country: fa.country, ownerFeature: ua!.feature });
      halfEdges.push({ from: ub!.from, to: ub!.to, country: fb.country, ownerFeature: ub!.feature });
    } else {
      coastEdgeCount += 1;
      const ua = use.uses[0]!;
      const owner = features[ua.feature]!;
      halfEdges.push({ from: ua.from, to: ua.to, country: owner.country, ownerFeature: ua.feature });
      // water twin (reverse direction): right face = water
      halfEdges.push({ from: ua.to, to: ua.from, country: WATER, ownerFeature: ua.feature });
      coastEdges.push({ key: ek, from: ua.from, to: ua.to, p: ua.p, q: ua.q, feature: ua.feature });
    }
  }

  // ---- face stitching ---------------------------------------------------------
  // outgoing half-edges per vertex, sorted by atan2 angle (CCW), ties by dest key
  const out = new Map<string, number[]>();
  const outKeys: string[] = [];
  for (let hi = 0; hi < halfEdges.length; hi++) {
    const h = halfEdges[hi]!;
    if (!out.has(h.from)) {
      out.set(h.from, []);
      outKeys.push(h.from);
    }
    out.get(h.from)!.push(hi);
  }
  outKeys.sort();
  const angleOf = (hi: number): number => {
    const h = halfEdges[hi]!;
    const a = vertexCoord.get(h.from)!;
    const b = vertexCoord.get(h.to)!;
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  };
  const twinIndex = new Map<string, number>(); // "from>to" -> half-edge index
  const twinKeys: string[] = [];
  for (let hi = 0; hi < halfEdges.length; hi++) {
    const h = halfEdges[hi]!;
    const k = `${h.from}>${h.to}`;
    twinIndex.set(k, hi);
    twinKeys.push(k);
  }
  for (const vk of outKeys) {
    const list = out.get(vk)!;
    list.sort((a, b) => {
      const aa = angleOf(a);
      const ab = angleOf(b);
      if (aa !== ab) return aa - ab;
      const da = halfEdges[a]!.to;
      const db = halfEdges[b]!.to;
      return da < db ? -1 : da > db ? 1 : 0;
    });
  }
  // next(h) = CCW successor of twin(h) in the outgoing list at head(h).
  // (Right-face rule, verified on a degree-3 coastline corner: a land
  // half-edge A->B with territory south continues on the edge sweeping the
  // territory-side sector CCW from twin(B->A) — the successor, not the
  // predecessor; degree-2 squares cannot distinguish the two.)
  const nextOf = (hi: number): number => {
    const h = halfEdges[hi]!;
    const list = out.get(h.to)!;
    const ti = twinIndex.get(`${h.to}>${h.from}`)!;
    const at = list.indexOf(ti);
    return list[(at + 1) % list.length]!;
  };

  const used = new Array<boolean>(halfEdges.length).fill(false);
  interface FaceWalk {
    country: string;
    vertices: [number, number][];
    area: number;
  }
  const walks: FaceWalk[] = [];
  for (let start = 0; start < halfEdges.length; start++) {
    if (used[start]) continue;
    const country = halfEdges[start]!.country;
    const vertices: [number, number][] = [];
    let cur = start;
    let steps = 0;
    while (steps <= halfEdges.length) {
      if (used[cur]) {
        return {
          ok: false,
          error: {
            code: "GEO-BORDERS-WALK-OPEN",
            detail: `face walk from half-edge ${start} revisits half-edge ${cur} before closing (structure error)`,
          },
        };
      }
      used[cur] = true;
      const h = halfEdges[cur]!;
      if (h.country !== country) {
        return {
          ok: false,
          error: {
            code: "GEO-BORDERS-FACE-MIXED",
            detail: `face walk mixes countries ${country} and ${h.country} (structure error)`,
          },
        };
      }
      const coord = vertexCoord.get(h.from)!;
      if (vertices.length === 0 || vertices[vertices.length - 1]![0] !== coord[0] || vertices[vertices.length - 1]![1] !== coord[1]) {
        vertices.push(coord);
      }
      cur = nextOf(cur);
      if (cur === start) break;
      steps += 1;
    }
    if (steps > halfEdges.length) {
      return {
        ok: false,
        error: { code: "GEO-BORDERS-WALK-OPEN", detail: `face walk from half-edge ${start} exceeds the half-edge count (unclosed)` },
      };
    }
    if (vertices.length < 3) {
      return {
        ok: false,
        error: { code: "GEO-BORDERS-RING-DEGENERATE", detail: `face walk from half-edge ${start} yields ${vertices.length} distinct vertices` },
      };
    }
    vertices.push(vertices[0]!); // close
    const area = shoelaceArea(vertices);
    if (area === 0) {
      return {
        ok: false,
        error: { code: "GEO-BORDERS-RING-DEGENERATE", detail: `face walk from half-edge ${start} yields a zero-area ring (collinear)` },
      };
    }
    walks.push({ country, vertices, area });
  }

  // ---- assemble countries ------------------------------------------------------
  interface LandRing {
    vertices: [number, number][];
    areaAbs: number;
    minKey: string;
    isHole: boolean;
  }
  const byCountry = new Map<string, { outers: LandRing[]; holes: LandRing[] }>();
  const countryKeys: string[] = [];
  let waterFaceCount = 0;
  for (const w of walks) {
    if (w.country === WATER) {
      waterFaceCount += 1;
      continue;
    }
    let entry = byCountry.get(w.country);
    if (!entry) {
      entry = { outers: [], holes: [] };
      byCountry.set(w.country, entry);
      countryKeys.push(w.country);
    }
    const isHole = w.area > 0;
    const ring: LandRing = {
      vertices: w.vertices,
      areaAbs: Math.abs(w.area),
      minKey: w.vertices.reduce((m, v) => (vkey(v) < m ? vkey(v) : m), vkey(w.vertices[0]!)),
      isHole,
    };
    if (isHole) entry.holes.push(ring);
    else entry.outers.push(ring);
  }
  countryKeys.sort();

  // province counts per country
  const provinceCountByCountry = new Map<string, number>();
  for (const f of features) {
    provinceCountByCountry.set(f.country, (provinceCountByCountry.get(f.country) ?? 0) + 1);
  }

  const excluded = options.excludedCountries ?? {};
  const excludedCountries: ExcludedCountryRow[] = [];
  const countries: CountryBorderFeature[] = [];
  let landRingCount = 0;
  let holeRingCount = 0;
  for (const key of countryKeys) {
    if (Object.prototype.hasOwnProperty.call(excluded, key)) {
      excludedCountries.push({ countryKey: key, reason: excluded[key]! });
      continue;
    }
    const entry = byCountry.get(key)!;
    if (entry.outers.length === 0) {
      return {
        ok: false,
        error: {
          code: "GEO-BORDERS-RING-DEGENERATE",
          detail: `country ${key} has ${entry.holes.length} hole rings but no outer ring`,
        },
      };
    }
    entry.outers.sort((a, b) => (a.minKey < b.minKey ? -1 : a.minKey > b.minKey ? 1 : 0));
    entry.holes.sort((a, b) => (a.minKey < b.minKey ? -1 : a.minKey > b.minKey ? 1 : 0));
    const partsOut: GeoJsonPolygon[] = entry.outers.map((outer) => [outer.vertices.slice().reverse()] as GeoJsonPolygon); // CW walk -> CCW outer (RFC 7946)
    // attach every hole to its DIRECT container (the smallest containing outer ring)
    const placedHoles = new Set<number>();
    for (let oi = 0; oi < entry.outers.length; oi++) {
      const outer = entry.outers[oi]!;
      const part = partsOut[oi]!;
      for (let hi = 0; hi < entry.holes.length; hi++) {
        if (placedHoles.has(hi)) continue;
        const hole = entry.holes[hi]!;
        const probe = hole.vertices[0]!;
        const containers = entry.outers.filter((o) => pointInRing(probe, o.vertices));
        if (containers.length === 0) {
          return {
            ok: false,
            error: { code: "GEO-BORDERS-HOLE-UNPLACED", detail: `country ${key}: a hole ring lies inside no outer ring` },
          };
        }
        const direct = containers.reduce((best, o) => (o.areaAbs < best.areaAbs ? o : best), containers[0]!);
        if (direct === outer) {
          part.push(hole.vertices.slice().reverse()); // CCW walk -> CW hole (RFC 7946)
          placedHoles.add(hi);
        }
      }
    }
    if (placedHoles.size !== entry.holes.length) {
      return {
        ok: false,
        error: { code: "GEO-BORDERS-HOLE-UNPLACED", detail: `country ${key}: ${entry.holes.length - placedHoles.size} hole rings could not be placed` },
      };
    }
    landRingCount += entry.outers.length;
    holeRingCount += entry.holes.length;
    countries.push({
      countryKey: key,
      name: key,
      provinceCount: provinceCountByCountry.get(key) ?? 0,
      geometry: partsOut.length === 1
        ? { type: "Polygon", coordinates: partsOut[0]! }
        : { type: "MultiPolygon", coordinates: partsOut },
    });
  }
  excludedCountries.sort((a, b) => (a.countryKey < b.countryKey ? -1 : 1));

  // ---- gap ledger ----------------------------------------------------------------
  const hydro = options.hydrography ?? [];
  const lakePolygons = hydro
    .filter((h) => h.class === "lake" && h.geometry != null && (h.geometry as GeoJsonPolygonGeometry).type !== undefined)
    .map((h) => ({ srcId: h.srcId, class: h.class, geometry: h.geometry as GeoJsonPolygonGeometry }));
  function walkVertices(coords: unknown, cb: (pt: readonly number[]) => void): void {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === "number") {
      cb(coords as readonly number[]);
      return;
    }
    for (const c of coords) walkVertices(c, cb);
  }
  const coordinatesOf = (geometry: unknown): unknown => {
    if (geometry == null || typeof geometry !== "object") return null;
    const c = (geometry as { coordinates?: unknown }).coordinates;
    return c ?? null;
  };
  // hydro features with at least one vertex inside the pocket ring (bbox-prefiltered)
  function pocketHydroEvidence(pocket: Ring): { srcId: string; class: string }[] {
    let w = Infinity;
    let s = Infinity;
    let e = -Infinity;
    let n2 = -Infinity;
    for (const pt of pocket) {
      if (pt[0]! < w) w = pt[0]!;
      if (pt[0]! > e) e = pt[0]!;
      if (pt[1]! < s) s = pt[1]!;
      if (pt[1]! > n2) n2 = pt[1]!;
    }
    const hits: { srcId: string; class: string }[] = [];
    for (const h of hydro) {
      const coords = coordinatesOf(h.geometry);
      if (coords == null) continue;
      let found = false;
      walkVertices(coords, (pt) => {
        if (found) return;
        if (pt[0]! < w || pt[0]! > e || pt[1]! < s || pt[1]! > n2) return;
        if (pointInRing(pt, pocket)) found = true;
      });
      if (found) hits.push({ srcId: h.srcId, class: h.class });
    }
    hits.sort((a, b) => (a.srcId < b.srcId ? -1 : a.srcId > b.srcId ? 1 : 0));
    return hits;
  }
  // authalic area of a pocket ring (geodesic, from measure.ts)
  function pocketAreaKm2(pocket: Ring): number {
    const result = authalicPolygonAreaKm2({ type: "Polygon", coordinates: [pocket] as GeoJsonPolygon });
    return result.ok ? result.value : -1;
  }
  // single-use subgraph (coast cycles) for the empty-face classification
  const coastAdj = new Map<string, string[]>();
  const coastAdjKeys: string[] = [];
  for (const ce of coastEdges) {
    for (const [a, b] of [[ce.from, ce.to], [ce.to, ce.from]] as const) {
      if (!coastAdj.has(a)) {
        coastAdj.set(a, []);
        coastAdjKeys.push(a);
      }
      coastAdj.get(a)!.push(b);
    }
  }
  coastAdjKeys.sort();
  for (const k of coastAdjKeys) coastAdj.get(k)!.sort();
  const compOfVertex = new Map<string, number>();
  const compVertices: string[][] = [];
  for (const v of coastAdjKeys) {
    if (compOfVertex.has(v)) continue;
    const stack = [v];
    const vs: string[] = [];
    compOfVertex.set(v, compVertices.length);
    while (stack.length > 0) {
      const x = stack.pop()!;
      vs.push(x);
      for (const nb of coastAdj.get(x)!) {
        if (!compOfVertex.has(nb)) {
          compOfVertex.set(nb, compVertices.length);
          stack.push(nb);
        }
      }
    }
    vs.sort();
    compVertices.push(vs);
  }
  // deterministic cycle ring per component (smallest-start, smallest-next walk)
  const compRingCache = new Map<number, Ring>();
  function componentRing(comp: number): Ring {
    const cached = compRingCache.get(comp);
    if (cached) return cached;
    const verts = compVertices[comp]!;
    const usedPair = new Set<string>();
    const ring: Ring = [];
    const start = verts[0]!;
    let cur = start;
    let prev: string | null = null;
    ring.push(vertexCoord.get(cur)!);
    while (true) {
      let next: string | null = null;
      for (const nb of coastAdj.get(cur)!) {
        const k1 = `${cur}>${nb}`;
        const k2 = `${nb}>${cur}`;
        if (usedPair.has(k1) || usedPair.has(k2)) continue;
        if (nb === prev && coastAdj.get(cur)!.length > 1) continue; // no immediate backtrack while alternatives exist
        next = nb;
        break;
      }
      if (next === null) {
        for (const nb of coastAdj.get(cur)!) {
          const k1 = `${cur}>${nb}`;
          const k2 = `${nb}>${cur}`;
          if (usedPair.has(k1) || usedPair.has(k2)) continue;
          next = nb;
          break;
        }
      }
      if (next === null) break;
      usedPair.add(`${cur}>${next}`);
      ring.push(vertexCoord.get(next)!);
      prev = cur;
      cur = next;
      if (cur === start) break;
    }
    compRingCache.set(comp, ring);
    return ring;
  }

  // province bboxes for the point-in-any-province assertion
  const boxes: ([number, number, number, number] | null)[] = features.map((f) => {
    if (!f.geometry) return null;
    let w = Infinity;
    let s = Infinity;
    let e = -Infinity;
    let n2 = -Infinity;
    for (const part of partsOf(f.geometry)) {
      for (const ring of part) {
        for (const pt of ring) {
          if (pt[0]! < w) w = pt[0]!;
          if (pt[0]! > e) e = pt[0]!;
          if (pt[1]! < s) s = pt[1]!;
          if (pt[1]! > n2) n2 = pt[1]!;
        }
      }
    }
    return [w, s, e, n2];
  });

  const gapLedger: GapDispositionRow[] = [];
  for (const ce of coastEdges) {
    const ja = vertexFeatures.get(ce.from)!.length;
    const jb = vertexFeatures.get(ce.to)!.length;
    if (ja < 2 || jb < 2) continue; // not a gap-rule edge (coastline)
    const owner = features[ce.feature]!;
    const mx = (ce.p[0]! + ce.q[0]!) / 2;
    const my = (ce.p[1]! + ce.q[1]!) / 2;
    const dx = ce.q[0]! - ce.p[0]!;
    const dy = ce.q[1]! - ce.p[1]!;
    const len = Math.hypot(dx, dy);
    const eps = Math.min(len / 1000, 1e-7);
    const perpA: [number, number] = [mx - (dy / len) * eps, my + (dx / len) * eps];
    const perpB: [number, number] = [mx + (dy / len) * eps, my - (dx / len) * eps];
    let empty: [number, number] | null = null;
    const ownerGeom = owner.geometry as GeoJsonPolygonGeometry;
    if (pointInFeature(perpA, ownerGeom)) empty = perpB;
    else if (pointInFeature(perpB, ownerGeom)) empty = perpA;
    if (empty === null) {
      return {
        ok: false,
        error: {
          code: "GEO-BORDERS-EMPTY-SIDE-UNRESOLVED",
          detail: `gap edge ${ce.key} (${owner.name}): neither side of the midpoint lies inside the owner province (spike/degenerate edge)`,
        },
      };
    }
    // the empty side must lie in NO province (coverage invariant)
    for (let i = 0; i < features.length; i++) {
      const b = boxes[i]!;
      if (empty[0] < b[0] || empty[0] > b[2] || empty[1] < b[1] || empty[1] > b[3]) continue;
      if (i === ce.feature) continue;
      if (pointInFeature(empty, features[i]!.geometry!)) {
        return {
          ok: false,
          error: {
            code: "GEO-BORDERS-GAP-COVERED",
            detail: `gap edge ${ce.key}: its empty side lies inside ${features[i]!.name} — the "gap" is covered (overlap)`,
          },
        };
      }
    }
    // enclosed pocket vs ocean-connected: inside the coast cycle of the edge?
    const comp = compOfVertex.get(ce.from)!;
    const ring = componentRing(comp);
    const insideCycle = pointInRing(empty, ring);
    let emptyFace: GapDispositionRow["emptyFace"];
    let lakeSrcId: string | null = null;
    let pocketHydroSrcIds: string[] = [];
    let disposition: GapDispositionRow["disposition"];
    let evidence: string;
    if (!insideCycle) {
      emptyFace = "ocean-connected-water";
      disposition = "kept-as-coastline";
      evidence = `empty side [${empty[0].toFixed(6)}, ${empty[1].toFixed(6)}] lies in no province and outside its coast cycle — ocean/estuary-connected water`;
    } else {
      let lake: string | null = null;
      for (const l of lakePolygons) {
        if (pointInFeature(empty, l.geometry)) {
          lake = l.srcId;
          break;
        }
      }
      if (lake !== null) {
        emptyFace = "enclosed-lake";
        lakeSrcId = lake;
        disposition = "kept-as-coastline";
        evidence = `empty side [${empty[0].toFixed(6)}, ${empty[1].toFixed(6)}] lies inside its coast cycle and inside lake ${lake} of the committed hydrography — enclosed lake water`;
      } else {
        const hydroHits = pocketHydroEvidence(ring);
        if (hydroHits.length > 0) {
          emptyFace = "enclosed-hydro-water";
          pocketHydroSrcIds = hydroHits.map((h) => h.srcId);
          disposition = "kept-as-coastline";
          evidence =
            `empty side [${empty[0].toFixed(6)}, ${empty[1].toFixed(6)}] lies inside its coast cycle; the committed hydrography traces this pocket ` +
            `(${hydroHits.map((h) => `${h.srcId}/${h.class}`).join(", ")}) — enclosed sea/river/lake water`;
        } else {
          const areaKm2 = pocketAreaKm2(ring);
          if (areaKm2 >= 0 && areaKm2 <= POCKET_SLIVER_MAX_KM2) {
            emptyFace = "enclosed-channel-sliver";
            disposition = "kept-as-coastline";
            evidence =
              `empty side [${empty[0].toFixed(6)}, ${empty[1].toFixed(6)}] lies inside a ${areaKm2.toFixed(2)} km² enclosed pocket no committed hydrography ` +
              `feature traces (<= ${POCKET_SLIVER_MAX_KM2} km² rule) — kept as an unowned channel sliver; assigning it to a country would fabricate ownership the source does not support`;
          } else {
            emptyFace = "enclosed-pocket";
            disposition = "REQUIRES-RULE";
            evidence =
              `empty side [${empty[0].toFixed(6)}, ${empty[1].toFixed(6)}] lies inside a ${areaKm2 < 0 ? "(unmeasurable)" : areaKm2.toFixed(0) + " km²"} enclosed pocket ` +
              `no committed hydrography feature traces — exceeds the ${POCKET_SLIVER_MAX_KM2} km² channel-sliver rule; a documented rule is required`;
          }
        }
      }
    }
    gapLedger.push({
      edgeKey: ce.key,
      midpoint: [mx, my],
      ownerProvinceId: owner.provinceId,
      ownerProvinceName: owner.name,
      ownerCountry: owner.country,
      junctionFeatureCounts: [ja, jb],
      edgeLengthDeg: len,
      emptyFace,
      lakeSrcId,
      pocketHydroSrcIds,
      disposition,
      evidence,
    });
  }
  gapLedger.sort((a, b) => (a.edgeKey < b.edgeKey ? -1 : a.edgeKey > b.edgeKey ? 1 : 0));
  const keptAsCoastlineCount = gapLedger.filter((r) => r.disposition === "kept-as-coastline").length;
  const requiresRuleCount = gapLedger.length - keptAsCoastlineCount;

  return {
    ok: true,
    countries,
    gapLedger,
    excludedCountries,
    stats: {
      provinceCount: features.length,
      countryCount: countries.length,
      edgeCount: edgeKeys.length,
      interiorEdgeCount,
      borderEdgeCount,
      coastEdgeCount,
      landRingCount,
      holeRingCount,
      waterFaceCount,
      gapEdgeCount: gapLedger.length,
      keptAsCoastlineCount,
      requiresRuleCount,
    },
  };
}

// ---------------------------------------------------------------------------
// inter-country border edge collection + the GEO.017 consistency check
// ---------------------------------------------------------------------------

/** A country feature for the shared-border check (geometry only). */
export interface SharedBorderFeature {
  countryKey: string;
  geometry: CountryGeometry | GeoJsonPolygonGeometry | null;
}

function allParts(geometry: SharedBorderFeature["geometry"]): GeoJsonPolygon[] {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  return [];
}

/**
 * The canonical set of undirected inter-country border edge keys of a
 * province collection (the edges two provinces of DIFFERENT countries
 * share) — the reference set of the GEO.017 check.
 */
export function collectIntercountryBorderEdges(
  features: readonly BorderProvinceFeature[],
  options: { vertexToleranceDeg?: number } = {},
): string[] {
  const tolerance = options.vertexToleranceDeg ?? 1e-9;
  const scale = 1 / tolerance;
  const vkey = (p: readonly number[]): string => `${Math.round(p[0]! * scale)},${Math.round(p[1]! * scale)}`;
  const uses = new Map<string, string[]>(); // ek -> countries (with repeats for sides)
  const keys: string[] = [];
  for (const f of features) {
    if (!f.geometry) continue;
    for (const part of partsOf(f.geometry)) {
      for (const ring of part) {
        const m = ring.length - 1;
        for (let i = 0; i < m; i++) {
          const ka = vkey(ring[i]!);
          const kb = vkey(ring[(i + 1) % m]!);
          if (ka === kb) continue;
          const ek = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
          let list = uses.get(ek);
          if (!list) {
            list = [];
            uses.set(ek, list);
            keys.push(ek);
          }
          list.push(f.country);
        }
      }
    }
  }
  keys.sort();
  const outKeys2: string[] = [];
  for (const k of keys) {
    const countries = uses.get(k)!;
    // 2 ring-sides of 2 distinct countries (same-country pairs are interior)
    if (countries.length === 2 && countries[0] !== countries[1]) outKeys2.push(k);
  }
  return outKeys2;
}

export interface SharedBorderReport {
  /** Undirected edges used by exactly 2 distinct country features. */
  sharedBorderEdgeCount: number;
  /** Province-level inter-country edges missing from the country dataset. */
  missingCount: number;
  /** Country-level shared edges not present in the province-level set. */
  extraCount: number;
  /** Edges used twice by the SAME country feature. */
  selfPairCount: number;
  /** Edges used by 3+ ring-sides. */
  multiUseCount: number;
  /** GEO.017 mismatch total (must be 0). */
  mismatchCount: number;
  pass: boolean;
  /** Up to 20 sample mismatching edge keys (deterministic, for the report). */
  samples: string[];
}

/**
 * GEO.017 — shared-border consistency: every land border between two
 * countries must appear IDENTICALLY (the same snapped undirected edge, used
 * by exactly the two neighbouring country features) in the dissolved
 * dataset. `expectedEdges` is the province-level reference set
 * (collectIntercountryBorderEdges); the check reports 0 mismatches when the
 * country dataset reproduces it exactly.
 */
export function validateSharedBorders(
  countryFeatures: readonly SharedBorderFeature[],
  expectedEdges: readonly string[],
  options: { vertexToleranceDeg?: number } = {},
): SharedBorderReport {
  const tolerance = options.vertexToleranceDeg ?? 1e-9;
  const scale = 1 / tolerance;
  const vkey = (p: readonly number[]): string => `${Math.round(p[0]! * scale)},${Math.round(p[1]! * scale)}`;
  interface Use {
    sides: number;
    features: number[];
    countries: string[];
  }
  const uses = new Map<string, Use>();
  const keys: string[] = [];
  for (let fi = 0; fi < countryFeatures.length; fi++) {
    const f = countryFeatures[fi]!;
    for (const part of allParts(f.geometry)) {
      for (const ring of part) {
        const m = ring.length - 1;
        for (let i = 0; i < m; i++) {
          const ka = vkey(ring[i]!);
          const kb = vkey(ring[(i + 1) % m]!);
          if (ka === kb) continue;
          const ek = ka < kb ? `${ka}~${kb}` : `${kb}~${ka}`;
          let use = uses.get(ek);
          if (!use) {
            use = { sides: 0, features: [], countries: [] };
            uses.set(ek, use);
            keys.push(ek);
          }
          use.sides += 1;
          insertSortedUnique(use.features, fi);
          if (!use.countries.includes(f.countryKey)) use.countries.push(f.countryKey);
        }
      }
    }
  }
  keys.sort();
  let sharedBorderEdgeCount = 0;
  let selfPairCount = 0;
  let multiUseCount = 0;
  const samples: string[] = [];
  const expected = new Set(expectedEdges);
  const found: string[] = [];
  for (const k of keys) {
    const use = uses.get(k)!;
    if (use.sides === 2 && use.features.length === 2 && use.countries.length === 2) {
      sharedBorderEdgeCount += 1;
      if (expected.has(k)) found.push(k);
      else if (samples.length < 20) samples.push(`${k} (extra)`);
    } else if (use.sides === 2 && use.features.length === 1) {
      selfPairCount += 1;
      if (samples.length < 20) samples.push(`${k} (self-pair)`);
    } else if (use.sides >= 3) {
      multiUseCount += 1;
      if (samples.length < 20) samples.push(`${k} (multi-use ${use.sides})`);
    }
  }
  const foundSet = new Set(found);
  const missing: string[] = [];
  for (const k of expectedEdges) {
    if (!foundSet.has(k)) {
      missing.push(k);
      if (samples.length < 20) samples.push(`${k} (missing)`);
    }
  }
  const extraCount = sharedBorderEdgeCount - found.length;
  const mismatchCount = missing.length + extraCount + selfPairCount + multiUseCount;
  return {
    sharedBorderEdgeCount,
    missingCount: missing.length,
    extraCount,
    selfPairCount,
    multiUseCount,
    mismatchCount,
    pass: mismatchCount === 0,
    samples,
  };
}

// ---------------------------------------------------------------------------
// dataset acceptance audit
// ---------------------------------------------------------------------------

export interface BorderSourceRecord {
  dataset: string;
  version: string;
  auditId: string;
  derivation: string;
}

/** A country feature with its source record, as written to borders.geojson. */
export interface CountryBorderDatasetFeature {
  countryKey: string;
  name: string;
  provinceCount: number;
  source: BorderSourceRecord;
  confidence: string;
  geometry: CountryGeometry;
}

export interface BorderDatasetReport {
  featureCount: number;
  withoutSource: number;
  withoutConfidence: number;
  nullGeometry: number;
  openRings: number;
  wrongWinding: number;
  duplicateCountryKeys: number;
  pass: boolean;
}

/**
 * Acceptance audit of the borders dataset: every feature carries a complete
 * source record (dataset, version, audit id, derivation) and a confidence
 * tier; geometry is non-null, explicitly closed and RFC 7946 wound; country
 * keys are unique.
 */
export function validateBorderDataset(
  features: readonly CountryBorderDatasetFeature[],
): BorderDatasetReport {
  const seen = new Set<string>();
  let withoutSource = 0;
  let withoutConfidence = 0;
  let nullGeometry = 0;
  let openRings = 0;
  let wrongWinding = 0;
  let duplicateCountryKeys = 0;
  for (const f of features) {
    if (!f.source || !f.source.dataset || !f.source.version || !f.source.auditId || !f.source.derivation) withoutSource += 1;
    if (typeof f.confidence !== "string" || f.confidence.length === 0) withoutConfidence += 1;
    if (!f.geometry) {
      nullGeometry += 1;
      continue;
    }
    if (seen.has(f.countryKey)) duplicateCountryKeys += 1;
    seen.add(f.countryKey);
    for (const part of allParts(f.geometry)) {
      for (let ri = 0; ri < part.length; ri++) {
        const ring = part[ri]!;
        const n = ring.length;
        if (n < 4 || ring[0]![0] !== ring[n - 1]![0] || ring[0]![1] !== ring[n - 1]![1]) {
          openRings += 1;
          continue;
        }
        const area = shoelaceArea(ring);
        if (ri === 0 && area <= 0) wrongWinding += 1; // outer must be CCW (positive)
        if (ri > 0 && area >= 0) wrongWinding += 1; // hole must be CW (negative)
      }
    }
  }
  const pass = withoutSource === 0 && withoutConfidence === 0 && nullGeometry === 0 && openRings === 0 && wrongWinding === 0 && duplicateCountryKeys === 0;
  return { featureCount: features.length, withoutSource, withoutConfidence, nullGeometry, openRings, wrongWinding, duplicateCountryKeys, pass };
}
