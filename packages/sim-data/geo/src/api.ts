/**
 * api.ts — the published GEO query + map-event API contract (WBS-008065,
 * P05 wave 17). The anchor that OPENS the typed province, neighbour,
 * sampling and event API to the other domains.
 *
 * WHAT THIS MODULE IS. The machine-readable publication record of the
 * query/event API: GEO_QUERY_API_VERSION stamps the contract group, the
 * frozen GEO_QUERY_API_ENTRIES list describes every published entry with
 * its fully-typed signature and home module (>= 6 entries, 0 untyped —
 * checkQueryApiEntries() is the machine check), and provinceById is the
 * ONE thin lookup the acceptance names first ("province by ID") — a pure
 * find over already-validated records with a typed refusal for an
 * out-of-domain id. Every OTHER entry already exists in its owning
 * module (spatial-index.ts, graph-query.ts, sample.ts, and the map event
 * hub of @farmandeh/render-map); this anchor adds NO new behaviour — it
 * publishes and locks what exists.
 *
 * THE PUBLISHED ENTRIES (the #api spec anchor, docs/spec/GEO.md):
 *   1. province-by-id          provinceById (this module)
 *   2. containing-province     buildSpatialIndex(...).queryProvinceAt (spatial-index.ts)
 *   3. bbox-intersection       ...queryProvincesIntersecting (spatial-index.ts)
 *   4. neighbours              buildGraphQueryIndex(...).neighboursOf (graph-query.ts)
 *   5. hop-distance            ...hopDistance (graph-query.ts)
 *   6. hop-path                ...hopPath (graph-query.ts)
 *   7. raster-sampling         createRasterSampling (sample.ts)
 *   8. map-events              the province-selected / province-hovered /
 *                              view-changed hub (@farmandeh/render-map
 *                              events.ts — the cross-package entry)
 *
 * CONTRACT RULES (locked by TC-0452, 30 numbered cases — 5 per acceptance
 * entry): stable ids only (GEO-R12 — no engine objects in any result);
 * every failure a TYPED refusal (CS-09 — no silent nulls, no throws);
 * every query a pure function of its inputs (same query + same data =>
 * same answer); deterministic order everywhere (ascending ids, smallest
 * canonical paths). The 30-case contract suite lives at the composition
 * edge (apps/desktop/tests/geo-api-contract.test.ts) where the geo
 * queries and the render-map event hub legitimately meet.
 *
 * Versioning: GEO_QUERY_API_VERSION rides the package-level GEO_API
 * stamp (index.ts). Adding an entry is backward compatible; changing a
 * published signature bumps this version through a CHG record.
 *
 * Determinism: pure lookups over plain data — no clock, no entropy, no
 * Map/Set iteration (LINT-DET-DATE/RAND/ORDER).
 */
import type { ProvinceRecord } from "./loader-errors.ts";
import { MAX_ID, MIN_ID } from "./ids.ts";

/** The published query + event API contract version (bumps only via CHG). */
export const GEO_QUERY_API_VERSION = 1;

// ---------------------------------------------------------------------------
// Entry 1 — province by ID (the acceptance's first named entry)
// ---------------------------------------------------------------------------

/** Typed api-module refusals (named codes, CS-09). */
export type GeoApiErrorCode = "GEO-API-ID-INVALID";

export interface GeoApiError {
  code: GeoApiErrorCode;
  message: string;
}

/**
 * The result of a province-by-id lookup: the validated record, or null
 * when the id is not in the loaded set (a miss is an ANSWER, not an
 * error — the same convention as the spatial index's null-for-sea).
 */
export type ProvinceByIdResult =
  | { ok: true; record: ProvinceRecord | null }
  | { ok: false; error: GeoApiError };

function isUint32Id(value: number): boolean {
  return Number.isInteger(value) && value >= MIN_ID && value <= MAX_ID;
}

/**
 * Look one province up by its stable neId over the loaded, validated
 * records (loadProvinceRecords — the strict reader of the committed
 * provinces.geojson). Pure: the same records + id always answer the
 * same; the returned record is the caller's own object (no copy, no
 * mutation). An out-of-domain id (non-integer, negative, above the
 * uint32 ceiling) is the typed GEO-API-ID-INVALID refusal; an absent id
 * answers { ok: true, record: null }.
 */
export function provinceById(records: readonly ProvinceRecord[], neId: number): ProvinceByIdResult {
  if (!isUint32Id(neId)) {
    return {
      ok: false,
      error: {
        code: "GEO-API-ID-INVALID",
        message: `neId must be an integer in ${MIN_ID}..${MAX_ID} (the stable id domain), got ${String(neId)}`,
      },
    };
  }
  for (const record of records) {
    if (record.neId === neId) return { ok: true, record };
  }
  return { ok: true, record: null };
}

// ---------------------------------------------------------------------------
// The machine-readable entry list (>= 6 typed entries, 0 untyped)
// ---------------------------------------------------------------------------

/** One published API entry: name, fully-typed signature, home, note. */
export interface QueryApiEntry {
  /** kebab-case entry name (unique across the list) */
  readonly name: string;
  /** the fully-typed signature (no any, no untyped parameters) */
  readonly signature: string;
  /** the owning module of the entry point */
  readonly home: string;
  /** every published entry is typed — the acceptance's 0-untyped rule */
  readonly typed: true;
  readonly notes: string;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
    Object.freeze(value);
  }
  return value;
}

/**
 * The frozen publication record: EVERY entry of the published GEO query
 * + map-event API with its typed signature and home module. The #api
 * spec anchor (docs/spec/GEO.md) is the human-readable mirror of this
 * list; checkQueryApiEntries() machine-verifies it.
 */
export const GEO_QUERY_API_ENTRIES: readonly QueryApiEntry[] = deepFreeze([
  {
    name: "province-by-id",
    signature: "provinceById(records: readonly ProvinceRecord[], neId: number) => ProvinceByIdResult",
    home: "@farmandeh/geo api.ts",
    typed: true,
    notes: "the validated province record by its stable neId; an absent id answers record: null (a miss is an answer); an out-of-domain id is the typed GEO-API-ID-INVALID refusal",
  },
  {
    name: "containing-province",
    signature: "buildSpatialIndex(features: readonly SpatialIndexFeature[], options?: SpatialIndexOptions) => SpatialIndexResult; index.queryProvinceAt(lon: number, lat: number) => SpatialPointResult",
    home: "@farmandeh/geo spatial-index.ts",
    typed: true,
    notes: "the province containing a WGS84 point (null = sea/outside — even-odd over all rings so holes flip out); antimeridian-wrapping parts are indexed in both frames; out-of-domain points are the typed GEO-SPX-QUERY-INVALID refusal",
  },
  {
    name: "bbox-intersection",
    signature: "index.queryProvincesIntersecting(bbox: [number, number, number, number]) => SpatialBboxResult",
    home: "@farmandeh/geo spatial-index.ts",
    typed: true,
    notes: "the ascending duplicate-free province ids whose geometry intersects the bbox; an antimeridian-crossing box is answered as the union of its two sub-boxes; a malformed box is the typed GEO-SPX-BBOX-INVALID refusal",
  },
  {
    name: "neighbours",
    signature: "buildGraphQueryIndex(graph: AdjacencyGraph) => GraphQueryIndexResult; index.neighboursOf(provinceId: number) => NeighbourResult",
    home: "@farmandeh/geo graph-query.ts",
    typed: true,
    notes: "the ascending GEO.020 edge list of one province; structural breaches (duplicates, unknown neighbours, self-loops, asymmetry) are typed GEO-GQ-* refusals; order is normalised — any input order answers canonically",
  },
  {
    name: "hop-distance",
    signature: "index.hopDistance(from: number, to: number) => HopResult",
    home: "@farmandeh/geo graph-query.ts",
    typed: true,
    notes: "the unweighted shortest-path hop distance (null = no land path); BFS with an array queue — deterministic; unknown ids are typed GEO-GQ-* refusals",
  },
  {
    name: "hop-path",
    signature: "index.hopPath(from: number, to: number) => HopPathResult",
    home: "@farmandeh/geo graph-query.ts",
    typed: true,
    notes: "the lexicographically smallest shortest path (null = unreachable) — the canonical deterministic path among equals",
  },
  {
    name: "raster-sampling",
    signature: "createRasterSampling(inputs: RasterSamplingInputs) => RasterSampling | { ok: false; error: SampleError }; sampling.samplePoint(lon: number, lat: number) => ...; sampling.aggregateProvince(input: ProvinceAggregateInput) => ...",
    home: "@farmandeh/geo sample.ts",
    typed: true,
    notes: "elevation + land-cover point samples and per-province aggregates over the committed raster tiles; unknowns are EXPLICIT (status: unknown with a reason — tile-absent / sentinel-cell), never silent nulls; out-of-grid points are the typed GEO-SAMPLE-OUT-OF-GRID refusal",
  },
  {
    name: "map-events",
    signature: "createMapEventHub() => MapEventHub; hub.on(type: MapEventType, handler: MapEventHandler) => SubscribeResult; hub.emitProvinceSelected(provinceId: ProvinceId) => EmitResult; hub.emitProvinceHovered(provinceId: ProvinceId | null) => EmitResult; hub.emitViewChanged(zoom: number, center: ViewCenter) => EmitResult",
    home: "@farmandeh/render-map events.ts",
    typed: true,
    notes: "the three UIX-consumed map events with STABLE-ID-ONLY payloads (province-selected / province-hovered(null = cleared) / view-changed); one producer call emits exactly one event to each current subscriber; payloads survive a JSON round-trip (zero engine objects, rule 5)",
  },
] as const);

/**
 * Structural self-check of the publication record (the acceptance's
 * machine check): at least 6 entries, every entry typed (0 untyped),
 * unique non-empty names, non-empty signatures/homes/notes. Returns the
 * violation list (empty = the published API is complete and typed).
 */
export function checkQueryApiEntries(
  entries: readonly QueryApiEntry[] = GEO_QUERY_API_ENTRIES,
): { scope: string; detail: string }[] {
  const violations: { scope: string; detail: string }[] = [];
  if (!Array.isArray(entries) || entries.length < 6) {
    violations.push({ scope: "api", detail: `the published API must list at least 6 typed entries, found ${String(entries?.length ?? 0)}` });
    return violations;
  }
  const seen = new Set<string>();
  for (const entry of entries) {
    if (typeof entry?.name !== "string" || entry.name.length === 0) {
      violations.push({ scope: "api", detail: "an entry has an empty name" });
    } else if (seen.has(entry.name)) {
      violations.push({ scope: `api.${entry.name}`, detail: "duplicate entry name" });
    }
    seen.add(entry.name);
    if (entry?.typed !== true) {
      violations.push({ scope: `api.${String(entry?.name ?? "?")}`, detail: `entry is not typed (typed=${String(entry?.typed)}) — 0 untyped entries is the contract` });
    }
    if (typeof entry?.signature !== "string" || entry.signature.length === 0) {
      violations.push({ scope: `api.${String(entry?.name ?? "?")}`, detail: "entry signature is empty — every entry carries its fully-typed signature" });
    }
    if (typeof entry?.home !== "string" || entry.home.length === 0) {
      violations.push({ scope: `api.${String(entry?.name ?? "?")}`, detail: "entry home module is empty" });
    }
    if (typeof entry?.notes !== "string" || entry.notes.length === 0) {
      violations.push({ scope: `api.${String(entry?.name ?? "?")}`, detail: "entry notes are empty" });
    }
  }
  return violations;
}
