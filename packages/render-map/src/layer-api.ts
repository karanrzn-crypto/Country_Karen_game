/**
 * layer-api.ts — the map layer and style API for domains (WBS-008031,
 * P05 wave 10).
 *
 * WHAT THIS MODULE IS. The typed, engine-free state store behind the
 * RenderMap layer methods (spec GEO#rendermap-interface): domains register
 * layers (add / full-replace), set per-province COLOURS in batches, set
 * SYMBOL sets by stable id, unregister and query. A concrete engine
 * adapter (WBS-008057) renders the deterministic snapshot this registry
 * produces; this module never renders and knows no engine types.
 *
 * WHAT THIS MODULE IS NOT. It is not the RenderMap implementation itself
 * (the adapter owns camera, picking and event plumbing) and not a style
 * system (ART owns visual style content; colours here are opaque
 * "#RRGGBB" / "transparent" strings handed in by the domains). It never
 * reads the filesystem and never mutates caller inputs — registered specs
 * are deep-copied to FROZEN private copies on register (mutating the
 * caller's geometry or symbol objects afterwards — or a snapshot's — can
 * never corrupt the registry; locked by the isolation cases of TC-0442).
 *
 * CONTRACT RULES IMPLEMENTED (spec GEO#rendermap-interface, rules 1..6):
 *  - every method is typed in and out; zero `any` (rule 1);
 *  - setLayerColors is BATCH-only and ATOMIC: one unknown id refuses the
 *    whole update and nothing is applied — no partial colour state (rule 3);
 *  - ids are the CALLER's stable game ids; this module never mints or
 *    leaks an engine id (rule 4);
 *  - nothing display-side flows back into game state — every output is a
 *    plain snapshot (rule 5);
 *  - every failure is a typed refusal with a named code (rule 6 pattern);
 *    the module never throws and never fails silently.
 *
 * DETERMINISM. No clock, no entropy. The render snapshot is ordered by
 * (zIndex ascending, then layer id ascending) so two equal z-indices have
 * a stable, id-addressable draw order independent of registration order.
 * Symbol sets and colour maps are stored in canonical (sorted) key order.
 * Per-layer `version` counters increment on every mutation, so an adapter
 * can cheaply detect which layers changed.
 *
 * LIMITS (the committed map tuning parameter file, WBS-008034 — the single
 * source of the proposed values; P28 re-tunes the FILE): the symbol-set
 * ceiling and the z-index band (ADR-0007 gate 2) arrive as REQUIRED
 * registry options and are enforced here as typed refusals — this module
 * carries no tuning default that could drift from the file, and a
 * MISCONFIGURED registry (bad ceiling / inverted band) is the
 * always-refusing RM-LAYER-BAD-CONFIG registry (the refused-cache pattern:
 * construction never throws, but nothing can be registered on it).
 */
// ---- public types -------------------------------------------------------------

/** Stable layer id — minted and owned by the calling domain (GEO-R12). */
export type LayerId = string;
/** Stable feature id — provinceId / cityId, never an engine id (GEO-R12). */
export type FeatureId = string;

/** Layer kinds of the spec (GEO#rendermap-interface LayerKind). */
export type LayerKind =
  | "province-fill"
  | "province-border"
  | "country-border"
  | "city-symbol"
  | "dynamic-symbol"
  | "route-line"
  | "overlay";

/** Minimal structural GeoJSON geometry (WGS84 degrees, storage CRS). */
export type GeoJsonGeometry =
  | { type: "Point"; coordinates: readonly [number, number] }
  | { type: "LineString"; coordinates: ReadonlyArray<readonly [number, number]> }
  | { type: "Polygon"; coordinates: ReadonlyArray<ReadonlyArray<readonly [number, number]>> }
  | { type: "MultiPolygon"; coordinates: ReadonlyArray<ReadonlyArray<ReadonlyArray<readonly [number, number]>>> };

export interface LayerFeature {
  id: FeatureId;
  geometry: GeoJsonGeometry;
}

/** A layer registration: add, or full-replace when the id already exists. */
export interface LayerSpec {
  id: LayerId;
  kind: LayerKind;
  features: ReadonlyArray<LayerFeature>;
  /** the z-index draw band (ADR-0007 gate 2; the bounds come from the map-config) — ties draw in ascending id order */
  zIndex: number;
  visible: boolean;
}

/** One colour assignment. Colour is "#RRGGBB" or the literal "transparent". */
export interface ColorUpdate {
  layerId: LayerId;
  featureId: FeatureId;
  color: string;
}

export interface LonLat {
  lon: number;
  lat: number;
}

/** A dynamic/city symbol placed by the domain (GEO#rendermap-interface). */
export interface SymbolSpec {
  id: FeatureId;
  at: LonLat;
  iconId: string;
  z: number;
  sizePx: number;
}

/** Typed refusal codes (CS-09). */
export type LayerApiErrorCode =
  /** empty layer id — ids are stable keys, "" is not addressable */
  | "RM-LAYER-EMPTY-ID"
  /** unknown layer kind — only the seven spec kinds exist */
  | "RM-LAYER-BAD-KIND"
  /** zIndex outside the configured band (ADR-0007 gate 2) */
  | "RM-LAYER-BAD-Z-INDEX"
  /** a feature carries no valid GeoJSON geometry (deep position check) */
  | "RM-LAYER-BAD-GEOMETRY"
  /** duplicate feature id inside one layer — identity must be unique */
  | "RM-LAYER-DUP-FEATURE"
  /** unknown layer id */
  | "RM-LAYER-UNKNOWN"
  /** feature id not registered in that layer (colour/symbol target) */
  | "RM-LAYER-UNKNOWN-FEATURE"
  /** colour neither "#RRGGBB" nor "transparent" */
  | "RM-LAYER-BAD-COLOR"
  /** the symbol-set ceiling (2,000, proposed) was exceeded */
  | "RM-LAYER-SYMBOL-LIMIT"
  /** symbols set on a non-symbol layer kind */
  | "RM-LAYER-NOT-SYMBOL-LAYER"
  /** malformed symbol (empty id/icon, non-finite numbers, out-of-range coords) */
  | "RM-LAYER-BAD-SYMBOL"
  /** the registry was constructed with invalid options — every operation refuses */
  | "RM-LAYER-BAD-CONFIG";

export interface LayerApiError {
  ok: false;
  error: {
    code: LayerApiErrorCode;
    message: string;
    /** for batch colour updates: the 0-based indices of the offending updates */
    offending?: number[];
  };
}

// ---- results -------------------------------------------------------------------

export interface LayerHandleOk {
  ok: true;
  handle: { id: LayerId };
  /** true when an existing layer with this id was fully replaced */
  replaced: boolean;
}

export interface ColorApplyOk {
  ok: true;
  /** colour assignments now live across EVERY layer this batch touched (after the batch) */
  applied: number;
}

export interface LayerSnapshot {
  id: LayerId;
  kind: LayerKind;
  zIndex: number;
  visible: boolean;
  /** canonical ascending feature ids of this layer */
  featureIds: FeatureId[];
  /** feature geometry by id — the registry's FROZEN private copy (a mutation attempt throws; the registry can never be corrupted through a snapshot) */
  features: Array<{ id: FeatureId; geometry: GeoJsonGeometry }>;
  /** live colour assignments, canonical ascending by featureId */
  colors: Array<{ featureId: FeatureId; color: string }>;
  /** the full symbol set when this is a symbol layer, else empty (frozen private copies) */
  symbols: SymbolSpec[];
  /** 1 at registration, +1 on every mutation (full replace; per applied colour update; symbol-set replace) */
  version: number;
}

export interface LayerRegistryStats {
  layers: number;
  features: number;
  symbolLayers: number;
  symbols: number;
  colorAssignments: number;
}

/** The engine-facing ordered snapshot: (zIndex asc, id asc) — deterministic. */
export interface RenderSnapshot {
  layers: LayerSnapshot[];
}

export type RegisterLayerResult = LayerHandleOk | LayerApiError;
export type SetLayerColorsResult = ColorApplyOk | LayerApiError;
export type SetSymbolsResult = { ok: true; count: number } | LayerApiError;
export type UnregisterLayerResult = { ok: true } | LayerApiError;
export type QueryLayerResult = { ok: true; layer: LayerSnapshot } | LayerApiError;

// ---- registry options (the map-config values, WBS-008034) ------------------------

/**
 * The registry limits — REQUIRED, from the committed map tuning parameter
 * file (data/geo/map-config.json, layerRegistry family); this module never
 * defaults them (the adapter injects; no value can drift from the file).
 */
export interface LayerRegistryOptions {
  /** the symbol-set ceiling per symbol layer (map-config layerRegistry.symbolSetLimit) */
  symbolSetLimit: number;
  /** the lower end of the z-index draw band (map-config layerRegistry.zIndexMin) */
  zIndexMin: number;
  /** the upper end of the z-index draw band (map-config layerRegistry.zIndexMax) */
  zIndexMax: number;
}

/** The layer registry (the object shape createLayerRegistry builds). */
export interface LayerRegistry {
  /** Register a layer (add, or full-replace when the id exists). */
  registerLayer(spec: LayerSpec): RegisterLayerResult;
  /** Batch colour update — ATOMIC (rule 3). */
  setLayerColors(updates: ReadonlyArray<ColorUpdate>): SetLayerColorsResult;
  /** Replace the full symbol set of a symbol layer. */
  setSymbols(layerId: LayerId, symbols: ReadonlyArray<SymbolSpec>): SetSymbolsResult;
  /** Remove a layer. */
  unregisterLayer(layerId: LayerId): UnregisterLayerResult;
  /** Full snapshot of one layer (a defensive copy). */
  queryLayer(layerId: LayerId): QueryLayerResult;
  /** The engine-facing ordered snapshot. */
  getSnapshot(): RenderSnapshot;
  /** Registry-wide counters. */
  stats(): LayerRegistryStats;
}

const COLOR_HEX = /^#[0-9A-Fa-f]{6}$/;
const LITERAL_TRANSPARENT = "transparent";

function isLayerKind(kind: string): kind is LayerKind {
  return (
    kind === "province-fill" || kind === "province-border" || kind === "country-border"
    || kind === "city-symbol" || kind === "dynamic-symbol" || kind === "route-line"
    || kind === "overlay"
  );
}

/** A position is exactly a finite [lon, lat] pair (the declared tuple type). */
function isPosition(p: unknown): boolean {
  return Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
}

/** Positions at every nesting level (Point pair / line / rings / polygons). */
function allPositions(coords: readonly unknown[], depth: number): boolean {
  if (depth === 0) return isPosition(coords);
  return coords.length > 0 && coords.every((child) => Array.isArray(child) && allPositions(child, depth - 1));
}

function isGeometry(g: GeoJsonGeometry): boolean {
  if (g === null || typeof g !== "object") return false;
  const type = (g as { type?: unknown }).type;
  const coords = (g as { coordinates?: unknown }).coordinates;
  if (!Array.isArray(coords) || coords.length === 0) return false;
  if (type === "Point") return allPositions(coords, 0);
  if (type === "LineString") return allPositions(coords, 1);
  if (type === "Polygon") return allPositions(coords, 2);
  if (type === "MultiPolygon") return allPositions(coords, 3);
  return false;
}

type Position = readonly [number, number];

function clonePosition(p: Position): Position {
  return [p[0], p[1]];
}

/**
 * Deep copy of a plain GeoJSON geometry. The registry stores PRIVATE,
 * FROZEN copies (deepFreeze below): mutating the caller's object after
 * registration can never corrupt the registry, and snapshots can share
 * the frozen private copies safely (a mutation attempt throws).
 */
function cloneGeometry(g: GeoJsonGeometry): GeoJsonGeometry {
  if (g.type === "Point") return { type: "Point", coordinates: clonePosition(g.coordinates) };
  if (g.type === "LineString") return { type: "LineString", coordinates: g.coordinates.map(clonePosition) };
  if (g.type === "Polygon") return { type: "Polygon", coordinates: g.coordinates.map((r) => r.map(clonePosition)) };
  return { type: "MultiPolygon", coordinates: g.coordinates.map((p) => p.map((r) => r.map(clonePosition))) };
}

/** Freezes plain data deeply (arrays + objects) — the stored copies are immutable by construction. */
function deepFreeze<T>(value: T): T {
  if (Array.isArray(value)) {
    for (const child of value) deepFreeze(child);
    Object.freeze(value);
    return value;
  }
  if (value !== null && typeof value === "object") {
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
    Object.freeze(value);
  }
  return value;
}

function validSymbol(s: SymbolSpec): boolean {
  return (
    typeof s.id === "string" && s.id !== ""
    && typeof s.iconId === "string" && s.iconId !== ""
    && Number.isFinite(s.at?.lon) && s.at.lon >= -180 && s.at.lon <= 180
    && Number.isFinite(s.at?.lat) && s.at.lat >= -90 && s.at.lat <= 90
    && Number.isFinite(s.z)
    && Number.isFinite(s.sizePx) && s.sizePx > 0
  );
}

interface LiveLayer {
  id: LayerId;
  kind: LayerKind;
  zIndex: number;
  visible: boolean;
  featureIds: FeatureId[]; // canonical ascending
  features: Map<FeatureId, GeoJsonGeometry>;
  colors: Map<FeatureId, string>;
  symbols: SymbolSpec[];
  version: number;
}

/**
 * A registry whose construction was refused: every operation that CAN
 * carry an error is the typed RM-LAYER-BAD-CONFIG refusal; the error-free
 * result shapes (getSnapshot, stats) answer empty — nothing can ever be
 * registered on a misconfigured registry.
 */
function refusedRegistry(message: string): LayerRegistry {
  const refusal = (): LayerApiError => ({ ok: false, error: { code: "RM-LAYER-BAD-CONFIG", message } });
  return {
    registerLayer: refusal,
    setLayerColors: refusal,
    setSymbols: refusal,
    unregisterLayer: refusal,
    queryLayer: refusal,
    getSnapshot: () => ({ layers: [] }),
    stats: () => ({ layers: 0, features: 0, symbolLayers: 0, symbols: 0, colorAssignments: 0 }),
  };
}

/**
 * Build the layer/style registry. The limits are REQUIRED options whose
 * values come from the committed map-config (WBS-008034) — see
 * LayerRegistryOptions. A misconfigured cap/band yields the
 * always-refusing registry instead of a throw.
 */
export function createLayerRegistry(options: LayerRegistryOptions): LayerRegistry {
  const symbolSetLimit = options.symbolSetLimit;
  const zIndexMin = options.zIndexMin;
  const zIndexMax = options.zIndexMax;
  if (
    !Number.isInteger(symbolSetLimit) || symbolSetLimit < 1
    || !Number.isInteger(zIndexMin) || !Number.isInteger(zIndexMax) || !(zIndexMin <= zIndexMax)
  ) {
    return refusedRegistry(
      `registry options invalid: symbolSetLimit must be an integer >= 1 and the z band integers with zIndexMin <= zIndexMax, got symbolSetLimit=${symbolSetLimit}, zIndexMin=${zIndexMin}, zIndexMax=${zIndexMax} (the committed map-config values, WBS-008034)`,
    );
  }
  const layers = new Map<LayerId, LiveLayer>();

  function snapshotOf(layer: LiveLayer): LayerSnapshot {
    return {
      id: layer.id,
      kind: layer.kind,
      zIndex: layer.zIndex,
      visible: layer.visible,
      featureIds: [...layer.featureIds],
      features: layer.featureIds.map((id) => ({ id, geometry: layer.features.get(id) as GeoJsonGeometry })),
      colors: [...layer.colors.keys()].sort().map((featureId) => ({ featureId, color: layer.colors.get(featureId) as string })),
      symbols: [...layer.symbols],
      version: layer.version,
    };
  }

  return {
    /** Register a layer (add, or full-replace when the id exists). */
    registerLayer(spec: LayerSpec): RegisterLayerResult {
      if (typeof spec.id !== "string" || spec.id === "") {
        return { ok: false, error: { code: "RM-LAYER-EMPTY-ID", message: "layer id must be a non-empty string (stable key, GEO-R12)" } };
      }
      if (!isLayerKind(spec.kind)) {
        return { ok: false, error: { code: "RM-LAYER-BAD-KIND", message: `unknown layer kind "${String(spec.kind)}" (the seven spec kinds only)` } };
      }
      if (!Number.isInteger(spec.zIndex) || spec.zIndex < zIndexMin || spec.zIndex > zIndexMax) {
        return { ok: false, error: { code: "RM-LAYER-BAD-Z-INDEX", message: `zIndex must be an integer ${zIndexMin}..${zIndexMax} (ADR-0007 gate 2, the map-config band), got ${spec.zIndex}` } };
      }
      const seen = new Set<FeatureId>();
      for (const feature of spec.features) {
        if (typeof feature.id !== "string" || feature.id === "") {
          return { ok: false, error: { code: "RM-LAYER-EMPTY-ID", message: "feature ids must be non-empty strings" } };
        }
        if (seen.has(feature.id)) {
          return { ok: false, error: { code: "RM-LAYER-DUP-FEATURE", message: `duplicate feature id "${feature.id}" in layer "${spec.id}" — feature identity must be unique inside a layer` } };
        }
        if (!isGeometry(feature.geometry)) {
          return { ok: false, error: { code: "RM-LAYER-BAD-GEOMETRY", message: `feature "${feature.id}" has no valid GeoJSON geometry (Point/LineString/Polygon/MultiPolygon with finite [lon, lat] positions at every level)` } };
        }
        seen.add(feature.id);
      }
      const replaced = layers.has(spec.id);
      const live: LiveLayer = {
        id: spec.id,
        kind: spec.kind,
        zIndex: spec.zIndex,
        visible: spec.visible,
        featureIds: [...seen].sort(),
        features: new Map<FeatureId, GeoJsonGeometry>(),
        colors: new Map<FeatureId, string>(),
        symbols: [],
        version: replaced ? (layers.get(spec.id) as LiveLayer).version + 1 : 1,
      };
      for (const feature of spec.features) live.features.set(feature.id, deepFreeze(cloneGeometry(feature.geometry)));
      layers.set(spec.id, live);
      return { ok: true, handle: { id: spec.id }, replaced };
    },

    /**
     * Batch colour update — ATOMIC: every update is validated first; one
     * unknown layer/feature or malformed colour refuses the whole batch and
     * nothing is applied (rule 3: batch-only, no partial state).
     */
    setLayerColors(updates: ReadonlyArray<ColorUpdate>): SetLayerColorsResult {
      const offending: number[] = [];
      const messages: string[] = [];
      updates.forEach((update, index) => {
        const layer = layers.get(update.layerId);
        if (!layer) {
          offending.push(index);
          messages.push(`update #${index}: unknown layer "${update.layerId}"`);
          return;
        }
        if (!layer.features.has(update.featureId)) {
          offending.push(index);
          messages.push(`update #${index}: feature "${update.featureId}" is not registered in layer "${update.layerId}"`);
          return;
        }
        if (update.color !== LITERAL_TRANSPARENT && !COLOR_HEX.test(update.color)) {
          offending.push(index);
          messages.push(`update #${index}: colour must be "#RRGGBB" or "transparent", got "${update.color}"`);
        }
      });
      if (offending.length > 0) {
        return { ok: false, error: { code: "RM-LAYER-UNKNOWN", message: messages.join("; "), offending } };
      }
      const touched: LayerId[] = []; // first-seen order over the batch (deterministic; no Set iteration)
      const seenLayerIds = new Set<LayerId>();
      for (const update of updates) {
        const layer = layers.get(update.layerId) as LiveLayer;
        if (!seenLayerIds.has(update.layerId)) {
          seenLayerIds.add(update.layerId);
          touched.push(update.layerId);
        }
        layer.colors.set(update.featureId, update.color);
        layer.version += 1;
      }
      let applied = 0;
      for (const id of touched) applied += (layers.get(id) as LiveLayer).colors.size;
      return { ok: true, applied };
    },

    /** Replace the full symbol set of a symbol layer (the configured ceiling). */
    setSymbols(layerId: LayerId, symbols: ReadonlyArray<SymbolSpec>): SetSymbolsResult {
      const layer = layers.get(layerId);
      if (!layer) {
        return { ok: false, error: { code: "RM-LAYER-UNKNOWN", message: `unknown layer "${layerId}"` } };
      }
      if (layer.kind !== "city-symbol" && layer.kind !== "dynamic-symbol") {
        return { ok: false, error: { code: "RM-LAYER-NOT-SYMBOL-LAYER", message: `layer "${layerId}" is kind "${layer.kind}" — symbols are only set on city-symbol/dynamic-symbol layers` } };
      }
      if (symbols.length > symbolSetLimit) {
        return { ok: false, error: { code: "RM-LAYER-SYMBOL-LIMIT", message: `symbol set of ${symbols.length} exceeds the configured ceiling of ${symbolSetLimit} (spec GEO#rendermap-interface; the map-config value, P28 re-tunes)` } };
      }
      const seen = new Set<FeatureId>();
      for (const symbol of symbols) {
        if (!validSymbol(symbol)) {
          return { ok: false, error: { code: "RM-LAYER-BAD-SYMBOL", message: `malformed symbol (id "${String(symbol?.id)}"): needs non-empty id+iconId, finite z, sizePx > 0, lon -180..180, lat -90..90` } };
        }
        if (seen.has(symbol.id)) {
          return { ok: false, error: { code: "RM-LAYER-BAD-SYMBOL", message: `duplicate symbol id "${symbol.id}" in layer "${layerId}"` } };
        }
        seen.add(symbol.id);
      }
      // PRIVATE frozen copies — mutating the caller's symbol objects after
      // setSymbols can never corrupt the registry
      layer.symbols = deepFreeze(symbols.map((s) => ({ ...s, at: { ...s.at } })) as SymbolSpec[]);
      layer.version += 1;
      return { ok: true, count: layer.symbols.length };
    },

    /** Remove a layer. Unknown ids are a typed refusal. */
    unregisterLayer(layerId: LayerId): UnregisterLayerResult {
      if (!layers.has(layerId)) {
        return { ok: false, error: { code: "RM-LAYER-UNKNOWN", message: `unknown layer "${layerId}"` } };
      }
      layers.delete(layerId);
      return { ok: true };
    },

    /** Full snapshot of one layer (a defensive copy). */
    queryLayer(layerId: LayerId): QueryLayerResult {
      const layer = layers.get(layerId);
      if (!layer) {
        return { ok: false, error: { code: "RM-LAYER-UNKNOWN", message: `unknown layer "${layerId}"` } };
      }
      return { ok: true, layer: snapshotOf(layer) };
    },

    /**
     * The engine-facing render snapshot: every layer in (zIndex asc, id asc)
     * order — the deterministic draw order; two layers with one z-index
     * always draw in ascending id order regardless of registration order.
     */
    getSnapshot(): RenderSnapshot {
      const ordered = [...layers.values()].sort((a, b) =>
        a.zIndex !== b.zIndex ? a.zIndex - b.zIndex : (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
      return { layers: ordered.map(snapshotOf) };
    },

    /** Registry-wide counters. */
    stats(): LayerRegistryStats {
      let features = 0, symbolLayers = 0, symbols = 0, colorAssignments = 0;
      for (const layer of layers.values()) {
        features += layer.features.size;
        colorAssignments += layer.colors.size;
        if (layer.kind === "city-symbol" || layer.kind === "dynamic-symbol") {
          symbolLayers += 1;
          symbols += layer.symbols.length;
        }
      }
      return { layers: layers.size, features, symbolLayers, symbols, colorAssignments };
    },
  };
}
