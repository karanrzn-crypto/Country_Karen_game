/**
 * maplibre-adapter.ts — the MapLibre GL JS adapter behind the RenderMap
 * interface (WBS-008057, P05 wave 12).
 *
 * WHAT THIS MODULE IS. The one concrete engine adapter of the map stack:
 * it implements EVERY RenderMap method of the spec (GEO#rendermap-
 * interface, WBS-008010 — exactly six: addLayer, setLayerColors,
 * setSymbols, pick, setCamera, on) plus the five RenderMap events
 * (layer-ready, camera-changed, pick-hover, render-error, frame-stats)
 * over a MapLibre-SHAPED engine port. The wave-10 foundation does the
 * work under it: the layer/style registry (WBS-008031) is the adapter's
 * single layer-state store, the GEO.013 hit-test (WBS-008032) answers
 * pick, and the map event hub (WBS-008033) carries the three stable-
 * payload domain events (the adapter owns its producer side — exposed
 * as `mapEvents`; UIX emits province-selected on it per its click
 * policy, WBS-008061).
 *
 * THE ENGINE PORT (the engine-types-inside rule, acceptance item 3).
 * `MapLibreEngine` is a project-owned STRUCTURAL port with plain types
 * only — numbers, strings and arrays; this module never imports the
 * maplibre-gl package, so NO engine-package type can appear in any
 * public signature (the contract suite locks this with a source scan
 * plus JSON round-trips of every public output). The desktop edge binds
 * a real MapLibre GL JS map to the port with dumb arg-shuffling and
 * zero game logic (WBS-008058); the contract suite binds a recording
 * fake. Port contract: the engine reports failures through
 * onEngineError and is expected not to throw — the adapter still guards
 * every engine run, converting a throw into the typed RM-AD-ENGINE-
 * ERROR render-error; because addLayer re-syncs the FULL engine content
 * on every call, a partial state left by a mid-sync throw is healed by
 * the next addLayer.
 *
 * WHAT THIS MODULE IS NOT. It is not style content (WBS-008057 excludes
 * it: palettes, line widths and icon art belong to ART / WBS-008058 —
 * the engine documents built here are purely functional: fill and line
 * colour read the per-feature state with a `transparent` fallback,
 * symbols carry iconId/sizePx/z as plain feature properties). It is not
 * the PixiJS fallback (AUTO-053; a later wave behind the same
 * interface) and not the tile slicer — the vector/tile cache
 * (WBS-008030) stays unwired on purpose: this adapter renders whole-
 * layer GeoJSON sources (the spike-verified MapLibre path), and tiling
 * plus cache consumption land with the base world view (WBS-008058) or
 * the P28 optimisation, which own the slicing scheme the cache keys
 * assume. It never reads the filesystem, never mints engine ids into
 * public results (rule 4 — the caller's stable ids are the only ids in
 * handles, events and pick results) and never lets display values flow
 * back into game state (rule 5 — every output is plain data).
 *
 * CONTRACT RULES IMPLEMENTED (spec GEO#rendermap-interface, rules 1..6):
 *  - every method is typed in and out; zero `any` (rule 1);
 *  - pick is synchronous and pure per (query, camera) — the picking
 *    world is rebuilt only when the registry mutated structurally or
 *    the engine camera signature changed, and the pure GEO.013
 *    hit-test does the rest (rule 2 + picking rule 3); a colour batch
 *    does NOT dirty the world — colours are not pick inputs;
 *  - setLayerColors is the batch path: the registry validates ATOMICALLY
 *    and the adapter applies the batch as one guarded run of engine
 *    setFeatureState calls — feature-state is exactly the batched
 *    recolour protocol the ADR-0007 gate-3 spike measured at 0.6 ms for
 *    4,500 provinces (rule 3);
 *  - failures never pass silently (rule 6): every typed refusal — the
 *    registry's RM-LAYER-*, the pick RM-PICK-* and the adapter's own
 *    RM-AD-* — surfaces as a `render-error` event with the named code
 *    (the event payload is exactly the spec triple type/code/
 *    recoverable; richer detail rides the addLayer rejection, which
 *    carries the full typed registry error).
 *
 * CAMERA UNITS. The RenderMap contract speaks GEO zoom CLASSES (1..4,
 * spec #zoom-transitions); MapLibre runs CONTINUOUS zoom (0..22). The
 * adapter owns the mapping, derived ONLY from the injected zoom family
 * of the committed map-config (WBS-008034 — no hard-coded numbers):
 * class -> the LOWER bound of its continuous band (zoomOfClass), and
 * continuous -> class by the half-open bands [min, worldMaxExclusive),
 * [worldMaxExclusive, regionalMaxExclusive), [regionalMaxExclusive,
 * provinceMaxExclusive), [provinceMaxExclusive, max] (classOfZoom).
 * animateMs = 0 jumps (no animation); animateMs > 0 eases over exactly
 * that duration — deterministic animation, no engine defaults. A camera
 * settle emits camera-changed (and the hub's view-changed) only when
 * the PAYLOAD changes — centre or zoom class: a continuous zoom inside
 * one class with a fixed centre is invisible to the contract and
 * therefore emits nothing. Engine longitudes are CANONICALISED into
 * [-180, 180) before anything else (a real MapLibre camera keeps an
 * unwrapped longitude during long pans; the payloads and the hub both
 * speak WGS84 degrees).
 *
 * HOVER. pick-hover fires when the picked TARGET identity (kind + id)
 * changes — engine pointer moves drive it, and a camera settle OR a
 * structural change (a successful addLayer / setSymbols — the world
 * moves under a possibly static cursor) re-picks; repeat moves over the
 * same target are deduped. The adapter's own hover picks use the
 * injected GEO.013 tolerances (the map-config picking family); external
 * pick() calls use the tolerances the CALLER carries in the query. The
 * domain hub's province-hovered follows pick-hover: the province id
 * when the pick is a province, else null.
 *
 * DETERMINISM. No clock, no entropy (the LINT-DET discipline by
 * convention — this package is outside the rule's file scope). The
 * engine draw order is the registry snapshot order (zIndex asc, id
 * asc): addLayer re-syncs engine content fully in that order (remove
 * tracked style layers and sources newest-first, then re-add in
 * canonical order and re-apply the live colour assignments — a fresh
 * source starts with empty feature states, so colours MUST ride the
 * re-sync or a replaced layer would lose them). Event delivery follows
 * the hub discipline: handlers run in subscription order over a
 * snapshot of the subscriber list — a handler unsubscribing mid-emit
 * still receives the in-flight event, one subscribed mid-emit waits for
 * the next; unsubscribe is idempotent.
 *
 * LIMITS. Every tuning value arrives as a REQUIRED option (the
 * committed map-config file is the single source — WBS-008034; the
 * wiring injects, nothing defaults inside). A MISCONFIGURED adapter (a
 * missing engine or registry object, bad tolerances, a non-ascending
 * zoom band) is the always-refusing adapter — the refused-cache
 * pattern: construction never throws, but addLayer rejects with
 * RM-AD-BAD-CONFIG, the void methods and pick answer through the
 * RM-AD-BAD-CONFIG render-error (recoverable: false — only
 * reconstruction fixes it) while the event channel stays fully
 * functional (subscriptions are not data — they are the only
 * observability into the refusals); a misconfigured REGISTRY (bad
 * ceiling / inverted z band) refuses per-operation with the registry's
 * own typed RM-LAYER-BAD-CONFIG refusals (recoverable: true — the
 * caller can fix the input).
 */

// ---- public types: the RenderMap contract (spec GEO#rendermap-interface) -------

import {
  createLayerRegistry,
  type LayerRegistry,
  type LayerRegistryOptions,
  type LayerId,
  type LayerSpec,
  type ColorUpdate,
  type SymbolSpec,
  type GeoJsonGeometry,
  type LonLat,
  type LayerSnapshot,
} from "./layer-api.ts";
import {
  pick as geoPick,
  type PickQuery,
  type PickResult,
  type PickTolerances,
  type PixelPoint,
  type PickingWorld,
  type PickOutcome,
} from "./picking.ts";
import { createMapEventHub, type MapEventHub, type Unsubscribe } from "./events.ts";

/** A camera move: storage-CRS centre, GEO zoom class 1..4, exact animation length. */
export interface CameraSpec {
  center: LonLat;
  /** GEO zoom class (1 world, 2 regional, 3 province, 4 city — spec #zoom-transitions) */
  zoom: number;
  /** 0 = jump (no animation); > 0 = ease over exactly this many ms */
  animateMs: number;
}

/** The opaque layer reference handed back by addLayer (usable for nothing outside RenderMap). */
export interface LayerHandle {
  id: LayerId;
}

/** The five RenderMap event payloads (spec GEO#rendermap-interface). */
export type RenderMapEvent =
  | { type: "layer-ready"; layerId: LayerId }
  | { type: "camera-changed"; center: LonLat; zoom: number }
  | { type: "pick-hover"; result: PickResult }
  | { type: "render-error"; code: string; recoverable: boolean }
  | { type: "frame-stats"; fps: number; frameMs: number };

export type RenderMapEventType = RenderMapEvent["type"];

/** The engine-independent map contract every adapter satisfies (the six mandatory methods). */
export interface RenderMap {
  addLayer(layer: LayerSpec): Promise<LayerHandle>;
  setLayerColors(updates: ReadonlyArray<ColorUpdate>): void;
  setSymbols(layerId: LayerId, symbols: ReadonlyArray<SymbolSpec>): void;
  pick(q: PickQuery): PickResult;
  setCamera(camera: CameraSpec): void;
  on(event: RenderMapEventType, handler: (e: RenderMapEvent) => void): Unsubscribe;
}

/** Typed adapter refusal codes (CS-09; registry and pick codes pass through under their own names). */
export type AdapterErrorCode =
  /** the adapter was constructed with invalid options — every operation refuses */
  | "RM-AD-BAD-CONFIG"
  /** on(): unknown RenderMap event type name */
  | "RM-AD-EVENT-UNKNOWN-TYPE"
  /** on(): handler is not a function */
  | "RM-AD-EVENT-BAD-HANDLER"
  /** setCamera: centre outside WGS84 degree bounds */
  | "RM-AD-CAMERA-BAD-CENTER"
  /** setCamera: zoom not an integer GEO zoom class 1..4 */
  | "RM-AD-CAMERA-BAD-ZOOM"
  /** setCamera: negative or non-finite animation length */
  | "RM-AD-CAMERA-BAD-ANIMATION"
  /** the engine threw, was unreadable, or reported an error */
  | "RM-AD-ENGINE-ERROR"
  /** the engine reported unusable frame statistics */
  | "RM-AD-BAD-FRAME-STATS";

/** The adapter's typed rejection payload (addLayer rejections; full detail, unlike the event). */
export interface AdapterError {
  ok: false;
  error: { code: AdapterErrorCode | string; message: string };
}

// ---- public types: the engine port (plain, project-owned) -----------------------

/** MapLibre's LngLat shape as a plain structural type (degrees). */
export interface EngineLngLat {
  lng: number;
  lat: number;
}

/** A GeoJSON feature handed to the engine; properties.id is the stable game id (promoteId: "id"). */
export interface EngineFeature {
  type: "Feature";
  geometry: GeoJsonGeometry;
  properties: { id: string } & Record<string, string | number>;
}

/** A GeoJSON feature collection as the adapter builds it (fixed key order, plain data). */
export interface EngineFeatureCollection {
  type: "FeatureCollection";
  features: EngineFeature[];
}

/** The GeoJSON source the adapter adds per registered layer. */
export interface EngineGeoJsonSource {
  type: "geojson";
  data: EngineFeatureCollection;
  /** the feature property promoted to the feature-state key — the caller's stable id */
  promoteId: "id";
}

/** An engine style layer: an opaque plain document only the engine interprets. */
export interface EngineStyleLayer {
  id: string;
  type: "fill" | "line" | "symbol";
  source: string;
  layout: Record<string, unknown>;
  paint?: Record<string, unknown>;
}

/**
 * The MapLibre-shaped engine port — every method plain-typed, no engine
 * package import. A real MapLibre GL JS map is bound to this port at the
 * desktop edge (WBS-008058) with dumb arg-shuffling; the contract suite
 * binds a recording fake. The engine reports failures through
 * onEngineError and is expected not to throw; the adapter guards anyway.
 */
export interface MapLibreEngine {
  /** Add a GeoJSON source (id = the stable layer id). */
  addSource(id: string, source: EngineGeoJsonSource): void;
  /** Remove a source (the adapter removes its style layers first). */
  removeSource(id: string): void;
  /** Append a style layer to the draw stack (the adapter adds in canonical draw order). */
  addStyleLayer(layer: EngineStyleLayer): void;
  /** Remove a style layer. */
  removeStyleLayer(id: string): void;
  /** Replace the GeoJSON data of a source (the batched symbol-set path). */
  setGeoJsonData(sourceId: string, data: EngineFeatureCollection): void;
  /** Set the per-feature state — the batched recolour protocol (ADR-0007 gate 3). */
  setFeatureState(args: { source: string; id: string; state: { color: string } }): void;
  /** Move the camera without animation (continuous zoom). */
  jumpTo(options: { center: EngineLngLat; zoom: number }): void;
  /** Move the camera with an animation of exactly duration ms (continuous zoom). */
  easeTo(options: { center: EngineLngLat; zoom: number; duration: number }): void;
  /** The current camera centre (WGS84 degrees). */
  getCenter(): EngineLngLat;
  /** The current continuous zoom. */
  getZoom(): number;
  /** Project storage WGS84 degrees to CSS pixels relative to the top-left corner. */
  project(lngLat: EngineLngLat): PixelPoint;
  /** The camera stopped moving (programmatic or user move). */
  onCameraSettled(callback: () => void): void;
  /** The pointer moved over the map (CSS pixels). */
  onPointerMove(callback: (point: PixelPoint) => void): void;
  /** The engine failed (the port never throws for engine failures). */
  onEngineError(callback: (error: { message: string }) => void): void;
  /** Per-frame telemetry (the engine may never call this; frame-stats is telemetry only). */
  onFrameStats(callback: (stats: { fps: number; frameMs: number }) => void): void;
}

/** The zoom family of the committed map-config (WBS-008034) — the class↔continuous mapping. */
export interface MapZoomBands {
  /** inclusive lower end of the continuous zoom domain */
  min: number;
  /** inclusive upper end of the continuous zoom domain */
  max: number;
  /** exclusive upper continuous zoom of the world class (class 1) */
  worldMaxExclusive: number;
  /** exclusive upper continuous zoom of the regional class (class 2) */
  regionalMaxExclusive: number;
  /** exclusive upper continuous zoom of the province class (class 3) */
  provinceMaxExclusive: number;
}

/**
 * The adapter options — every tuning value REQUIRED, straight from the
 * committed map tuning parameter file (data/geo/map-config.json,
 * WBS-008034): the layerRegistry family, the picking family (the
 * adapter's own hover picks) and the zoom family. Nothing defaults
 * inside — no value can drift from the file.
 */
export interface MapLibreAdapterOptions {
  /** the MapLibre-shaped engine port (a real map binds at the desktop edge; tests inject a fake) */
  engine: MapLibreEngine;
  /** the layerRegistry family of the committed map-config (symbol ceiling + z band) */
  registry: LayerRegistryOptions;
  /** the picking family of the committed map-config — the adapter's own hover tolerances */
  picking: PickTolerances;
  /** the zoom family of the committed map-config — GEO classes ↔ continuous zoom */
  zoom: MapZoomBands;
}

/** The adapter: the full RenderMap contract plus the domain event hub (producer side owned here). */
export type MapLibreAdapter = RenderMap & { readonly mapEvents: MapEventHub };

// ---- internal helpers -----------------------------------------------------------

const RENDER_MAP_EVENT_TYPES: readonly RenderMapEventType[] = [
  "layer-ready", "camera-changed", "pick-hover", "render-error", "frame-stats",
];

function isRenderMapEventType(type: string): type is RenderMapEventType {
  return (RENDER_MAP_EVENT_TYPES as readonly string[]).includes(type);
}

/** The engine style-layer id suffix per layer kind (one namespace, no collisions). */
const STYLE_SUFFIX: Record<LayerSnapshot["kind"], string> = {
  "province-fill": "::fill",
  "province-border": "::line",
  "country-border": "::line",
  "city-symbol": "::symbol",
  "dynamic-symbol": "::symbol",
  "route-line": "::line",
  overlay: "::fill",
};

/** The colour expression every colourable kind paints with (feature-state, transparent fallback). */
const FEATURE_STATE_COLOR: readonly unknown[] = Object.freeze([
  "coalesce",
  Object.freeze(["feature-state", "color"]),
  "transparent",
]);

/** A projected symbol candidate of the picking world. */
interface WorldSymbol {
  id: string;
  at: PixelPoint;
  visible: boolean;
}

/** A projected province target of the picking world (rings: outer boundary then holes). */
interface WorldProvince {
  id: string;
  rings: PixelPoint[][];
  visible: boolean;
}

/** Build the engine style layers of one registered layer — purely functional documents. */
function styleLayersFor(layer: LayerSnapshot): EngineStyleLayer[] {
  const visibility = layer.visible ? "visible" : "none";
  const kind = layer.kind;
  if (kind === "city-symbol" || kind === "dynamic-symbol") {
    return [{
      id: layer.id + STYLE_SUFFIX[kind],
      type: "symbol",
      source: layer.id,
      layout: { visibility, "icon-image": ["get", "iconId"] },
    }];
  }
  const isFill = kind === "province-fill" || kind === "overlay";
  return [{
    id: layer.id + STYLE_SUFFIX[kind],
    type: isFill ? "fill" : "line",
    source: layer.id,
    layout: { visibility },
    paint: { [isFill ? "fill-color" : "line-color"]: FEATURE_STATE_COLOR },
  }];
}

/** The engine feature collection of a symbol set: one point per symbol, the stable id promoted. */
function symbolCollection(symbols: ReadonlyArray<SymbolSpec>): EngineFeatureCollection {
  return {
    type: "FeatureCollection",
    features: symbols.map((symbol) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [symbol.at.lon, symbol.at.lat] as const },
      properties: { id: symbol.id, iconId: symbol.iconId, sizePx: symbol.sizePx, z: symbol.z },
    })),
  };
}

/** The engine feature collection of a layer's registered features (the stable ids promoted). */
function featureCollection(layer: LayerSnapshot): EngineFeatureCollection {
  return {
    type: "FeatureCollection",
    features: layer.features.map((feature) => ({
      type: "Feature" as const,
      geometry: feature.geometry,
      properties: { id: feature.id },
    })),
  };
}

/** The engine feature collection of a layer: symbols for symbol kinds, registered features for the rest. */
function collectionFor(layer: LayerSnapshot): EngineFeatureCollection {
  return layer.kind === "city-symbol" || layer.kind === "dynamic-symbol"
    ? symbolCollection(layer.symbols)
    : featureCollection(layer);
}

/** The raw engine camera, the identity of the cached picking world. */
interface CameraSignature {
  lng: number;
  lat: number;
  zoom: number;
}

/** The screen-space picking world cache — rebuilt only on structural or camera change. */
interface WorldCache {
  signature: CameraSignature | null;
  world: PickingWorld;
}

/** A finite number guard (the config fields arrive unvalidated from the caller). */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// ---- the refused adapter (misconfigured options) ----------------------------------

/**
 * The always-refusing adapter: construction with invalid options never
 * throws — addLayer rejects with RM-AD-BAD-CONFIG, the void methods and
 * pick answer through the RM-AD-BAD-CONFIG render-error (recoverable:
 * false — only reconstruction fixes it). The event channel stays FULLY
 * functional (the refused-cache pattern for data; subscriptions are not
 * data): it is the only observability into the refusals, so a caller
 * that subscribes render-error before driving a misconfigured adapter
 * hears every typed refusal (the refused-cache pattern, adapted).
 */
function refusedAdapter(badConfig: AdapterError): MapLibreAdapter {
  const subscribers = new Map<RenderMapEventType, Array<(e: RenderMapEvent) => void>>();
  for (const type of RENDER_MAP_EVENT_TYPES) subscribers.set(type, []);
  const emitRenderError = (code: AdapterErrorCode, recoverable: boolean): void => {
    const snapshot = [...(subscribers.get("render-error") as Array<(e: RenderMapEvent) => void>)];
    for (const handler of snapshot) handler({ type: "render-error", code, recoverable });
  };
  const refuse = (): void => {
    emitRenderError("RM-AD-BAD-CONFIG", false);
  };
  return {
    mapEvents: createMapEventHub(),
    addLayer: () => {
      refuse();
      return Promise.reject(badConfig);
    },
    setLayerColors: refuse,
    setSymbols: refuse,
    pick: () => {
      refuse();
      return { kind: "none" };
    },
    setCamera: refuse,
    on: (event: RenderMapEventType, handler: (e: RenderMapEvent) => void): Unsubscribe => {
      if (!isRenderMapEventType(event)) {
        emitRenderError("RM-AD-EVENT-UNKNOWN-TYPE", true);
        return () => {};
      }
      if (typeof handler !== "function") {
        emitRenderError("RM-AD-EVENT-BAD-HANDLER", true);
        return () => {};
      }
      const list = subscribers.get(event) as Array<(e: RenderMapEvent) => void>;
      list.push(handler);
      let active = true;
      return () => {
        if (!active) return; // idempotent unsubscribe
        active = false;
        const index = list.indexOf(handler);
        if (index >= 0) list.splice(index, 1);
      };
    },
  };
}

// ---- the adapter ----------------------------------------------------------------

/**
 * Build the MapLibre adapter (WBS-008057). The tuning values are REQUIRED
 * options from the committed map-config (see MapLibreAdapterOptions); a
 * misconfigured adapter never throws — it is the always-refusing adapter
 * (RM-AD-BAD-CONFIG), the refused-cache pattern.
 */
export function createMapLibreAdapter(options: MapLibreAdapterOptions): MapLibreAdapter {
  const engine = options?.engine;
  const registryOptions = options?.registry;
  const picking = options?.picking;
  const bands = options?.zoom;
  const symbolPxRaw: unknown = picking?.symbolPx;
  const cityPxRaw: unknown = picking?.cityPx;
  const zoomMin: unknown = bands?.min;
  const zoomMax: unknown = bands?.max;
  const worldMax: unknown = bands?.worldMaxExclusive;
  const regionalMax: unknown = bands?.regionalMaxExclusive;
  const provinceMax: unknown = bands?.provinceMaxExclusive;

  const configValid =
    typeof engine === "object" && engine !== null
    && typeof registryOptions === "object" && registryOptions !== null
    && isFiniteNumber(symbolPxRaw) && symbolPxRaw >= 0
    && isFiniteNumber(cityPxRaw) && cityPxRaw >= 0
    && isFiniteNumber(zoomMin) && isFiniteNumber(zoomMax)
    && isFiniteNumber(worldMax) && isFiniteNumber(regionalMax) && isFiniteNumber(provinceMax)
    && zoomMin < worldMax && worldMax < regionalMax && regionalMax < provinceMax && provinceMax < zoomMax;
  if (
    !configValid
    || engine === undefined || registryOptions === undefined || picking === undefined || bands === undefined
  ) {
    return refusedAdapter({
      ok: false,
      error: {
        code: "RM-AD-BAD-CONFIG",
        message: `adapter options invalid: the engine and registry must be objects; tolerances finite >= 0; the zoom band strictly ascending min < worldMaxExclusive < regionalMaxExclusive < provinceMaxExclusive < max — got symbolPx=${String(symbolPxRaw)}, cityPx=${String(cityPxRaw)}, zoom=${String(zoomMin)}<${String(worldMax)}<${String(regionalMax)}<${String(provinceMax)}<${String(zoomMax)} (the committed map-config values, WBS-008034)`,
      },
    });
  }
  const symbolPx = picking.symbolPx;
  const cityPx = picking.cityPx;

  // -- configured state ------------------------------------------------------------
  const registry: LayerRegistry = createLayerRegistry(registryOptions);
  const mapEvents = createMapEventHub();

  // -- the five RenderMap event channels (the hub delivery discipline) ---------------
  const subscribers = new Map<RenderMapEventType, Array<(e: RenderMapEvent) => void>>();
  for (const type of RENDER_MAP_EVENT_TYPES) subscribers.set(type, []);

  function emit(type: RenderMapEventType, event: RenderMapEvent): void {
    const snapshot = [...(subscribers.get(type) as Array<(e: RenderMapEvent) => void>)];
    for (const handler of snapshot) handler(event);
  }

  function emitRenderError(code: AdapterErrorCode | string, recoverable: boolean): void {
    emit("render-error", { type: "render-error", code, recoverable });
  }

  /** Run one engine interaction; a throw becomes the typed RM-AD-ENGINE-ERROR render-error. */
  function runEngine(op: () => void): boolean {
    try {
      op();
      return true;
    } catch {
      emitRenderError("RM-AD-ENGINE-ERROR", true);
      return false;
    }
  }

  // -- engine sync (addLayer: full deterministic re-sync in snapshot order) -----------
  let syncedStyleLayerIds: string[] = [];
  let syncedSourceIds: string[] = [];

  function syncEngine(): void {
    // remove what the adapter previously put on the engine — style layers
    // first (an engine refuses removing a source with live layers), in
    // the exact reverse of the add order
    for (const id of [...syncedStyleLayerIds].reverse()) engine.removeStyleLayer(id);
    for (const id of [...syncedSourceIds].reverse()) engine.removeSource(id);
    // re-add every registered layer in the canonical snapshot order
    // (zIndex asc, id asc) and re-apply the live colour assignments —
    // a fresh source starts with empty feature states, so colours MUST
    // ride the re-sync or a replaced layer would lose them
    const snapshot = registry.getSnapshot();
    const styleIds: string[] = [];
    const sourceIds: string[] = [];
    for (const layer of snapshot.layers) {
      engine.addSource(layer.id, { type: "geojson", data: collectionFor(layer), promoteId: "id" });
      sourceIds.push(layer.id);
      for (const def of styleLayersFor(layer)) {
        engine.addStyleLayer(def);
        styleIds.push(def.id);
      }
      for (const assignment of layer.colors) {
        engine.setFeatureState({ source: layer.id, id: assignment.featureId, state: { color: assignment.color } });
      }
    }
    syncedStyleLayerIds = styleIds;
    syncedSourceIds = sourceIds;
  }

  // -- the screen-space picking world (cached per structural + camera change) ---------
  let worldDirty = true;
  let worldCache: WorldCache = { signature: null, world: { dynamicSymbols: [], citySymbols: [], provinces: [] } };

  /** Wrap a longitude into the WGS84 canonical band [-180, 180) — a real MapLibre camera keeps an UNWRAPPED longitude during long pans. */
  function wrapLng(lng: number): number {
    return (((lng + 180) % 360) + 360) % 360 - 180;
  }

  /** The engine camera, canonicalised; null (with a render-error emitted) when the engine is unreadable. */
  function engineCamera(): CameraSignature | null {
    try {
      const center = engine.getCenter();
      const zoom = engine.getZoom();
      if (
        !isFiniteNumber(center?.lng) || !isFiniteNumber(center?.lat) || !isFiniteNumber(zoom)
        || center.lat < -90 || center.lat > 90
      ) {
        emitRenderError("RM-AD-ENGINE-ERROR", true);
        return null;
      }
      return { lng: wrapLng(center.lng), lat: center.lat, zoom };
    } catch {
      emitRenderError("RM-AD-ENGINE-ERROR", true);
      return null;
    }
  }

  /** Project the whole registry into screen space (engine projection, current camera). */
  function buildWorld(): PickingWorld {
    const dynamicSymbols: WorldSymbol[] = [];
    const citySymbols: WorldSymbol[] = [];
    const provinces: WorldProvince[] = [];
    for (const layer of registry.getSnapshot().layers) {
      if (!layer.visible) continue; // invisible layers never pick (GEO.013 rule 5)
      if (layer.kind === "dynamic-symbol" || layer.kind === "city-symbol") {
        const into = layer.kind === "dynamic-symbol" ? dynamicSymbols : citySymbols;
        for (const symbol of layer.symbols) {
          into.push({ id: symbol.id, at: engine.project({ lng: symbol.at.lon, lat: symbol.at.lat }), visible: true });
        }
        continue;
      }
      if (layer.kind !== "province-fill") continue; // only filled provinces are pick targets (GEO.013)
      for (const feature of layer.features) {
        const rings: PixelPoint[][] = [];
        const geometry = feature.geometry;
        if (geometry.type === "Polygon") {
          for (const ring of geometry.coordinates) {
            rings.push(ring.map((position) => engine.project({ lng: position[0], lat: position[1] })));
          }
        } else if (geometry.type === "MultiPolygon") {
          for (const polygon of geometry.coordinates) {
            for (const ring of polygon) {
              rings.push(ring.map((position) => engine.project({ lng: position[0], lat: position[1] })));
            }
          }
        }
        if (rings.length > 0) provinces.push({ id: feature.id, rings, visible: true });
      }
    }
    return { dynamicSymbols, citySymbols, provinces };
  }

  /** The guarded pick: rebuild the world on structural/camera change, then the pure GEO.013 hit-test. */
  function pickWithWorld(query: PickQuery): PickOutcome {
    const signature = engineCamera();
    if (signature === null) return { kind: "none" };
    const cached = worldCache;
    const sameCamera = cached.signature !== null
      && cached.signature.lng === signature.lng
      && cached.signature.lat === signature.lat
      && cached.signature.zoom === signature.zoom;
    if (worldDirty || !sameCamera) {
      try {
        worldCache = { signature, world: buildWorld() };
        worldDirty = false;
      } catch {
        emitRenderError("RM-AD-ENGINE-ERROR", true);
        return { kind: "none" };
      }
    }
    return geoPick(query, worldCache.world);
  }

  // -- hover (pick-hover + province-hovered, deduped on the target identity) -----------
  let lastPointer: PixelPoint | null = null;
  let lastHoverIdentity: string | null = null;

  function rePickHover(): void {
    if (lastPointer === null) return;
    const outcome = pickWithWorld({ at: lastPointer, tolerancesPx: { symbolPx, cityPx } });
    if ("error" in outcome) {
      emitRenderError(outcome.error.code, true);
      return;
    }
    const identity = outcome.kind === "none" ? "none" : `${outcome.kind}:${outcome.id}`;
    if (identity === lastHoverIdentity) return;
    lastHoverIdentity = identity;
    emit("pick-hover", { type: "pick-hover", result: outcome });
    mapEvents.emitProvinceHovered(outcome.kind === "province" ? outcome.id : null);
  }

  // -- camera settle (camera-changed + view-changed, payload dedupe, hover re-pick) ----
  /** GEO zoom class (1..4) -> the LOWER bound of its continuous band (the map-config zoom family). */
  function zoomOfClass(klass: number): number {
    if (klass === 1) return bands.min;
    if (klass === 2) return bands.worldMaxExclusive;
    if (klass === 3) return bands.regionalMaxExclusive;
    return bands.provinceMaxExclusive;
  }

  /** continuous zoom -> GEO zoom class by the half-open map-config bands. */
  function classOfZoom(continuous: number): number {
    if (continuous < bands.worldMaxExclusive) return 1;
    if (continuous < bands.regionalMaxExclusive) return 2;
    if (continuous < bands.provinceMaxExclusive) return 3;
    return 4;
  }

  /** the last camera payload handed out (centre + class); the baseline is the construction camera */
  let lastEmittedPayload: { lng: number; lat: number; klass: number } | null = null;

  function onSettled(): void {
    const camera = engineCamera();
    if (camera === null) return; // the render-error was emitted inside engineCamera
    const klass = classOfZoom(camera.zoom);
    const reference = lastEmittedPayload;
    const changed = reference === null
      || reference.lng !== camera.lng || reference.lat !== camera.lat || reference.klass !== klass;
    if (!changed) return; // a settle without a payload change emits nothing
    lastEmittedPayload = { lng: camera.lng, lat: camera.lat, klass };
    const center: LonLat = { lon: camera.lng, lat: camera.lat };
    emit("camera-changed", { type: "camera-changed", center, zoom: klass });
    mapEvents.emitViewChanged(klass, center);
    rePickHover(); // the world moved under a possibly static cursor
  }

  // -- engine wiring (guarded; a broken engine leaves a deaf but working adapter) ------
  runEngine(() => {
    engine.onCameraSettled(onSettled);
    engine.onPointerMove((point) => {
      lastPointer = { x: point.x, y: point.y };
      rePickHover();
    });
    engine.onEngineError(() => {
      emitRenderError("RM-AD-ENGINE-ERROR", true);
    });
    engine.onFrameStats((stats) => {
      if (!isFiniteNumber(stats?.fps) || stats.fps < 0 || !isFiniteNumber(stats?.frameMs) || stats.frameMs < 0) {
        emitRenderError("RM-AD-BAD-FRAME-STATS", true);
        return;
      }
      emit("frame-stats", { type: "frame-stats", fps: stats.fps, frameMs: stats.frameMs });
    });
  });
  { // the baseline the first settle is measured against (the construction camera)
    const camera = engineCamera();
    if (camera !== null) lastEmittedPayload = { lng: camera.lng, lat: camera.lat, klass: classOfZoom(camera.zoom) };
  }

  // -- the public adapter --------------------------------------------------------------
  const adapter: MapLibreAdapter = {
    mapEvents,

    /** Register a layer (add, or full-replace) and re-sync the engine in canonical draw order. */
    addLayer(layer: LayerSpec): Promise<LayerHandle> {
      return new Promise<LayerHandle>((resolve, reject) => {
        const result = registry.registerLayer(layer);
        if (!result.ok) {
          emitRenderError(result.error.code, true);
          reject(result);
          return;
        }
        worldDirty = true;
        if (!runEngine(syncEngine)) {
          reject({
            ok: false as const,
            error: {
              code: "RM-AD-ENGINE-ERROR",
              message: "the engine threw while syncing the layer (the registry accepted it; the next addLayer re-syncs and heals partial engine state)",
            },
          });
          return;
        }
        emit("layer-ready", { type: "layer-ready", layerId: layer.id });
        resolve({ id: layer.id });
        rePickHover(); // the structural change can move the target under a static cursor
      });
    },

    /** Batch colour update — registry-atomic, applied as one guarded setFeatureState run. */
    setLayerColors(updates: ReadonlyArray<ColorUpdate>): void {
      const result = registry.setLayerColors(updates);
      if (!result.ok) {
        emitRenderError(result.error.code, true);
        return;
      }
      // colours are not pick inputs — the picking world stays clean (no dirty flag)
      runEngine(() => {
        for (const update of updates) {
          engine.setFeatureState({ source: update.layerId, id: update.featureId, state: { color: update.color } });
        }
      });
    },

    /** Replace a symbol layer's full symbol set — one guarded engine data replace. */
    setSymbols(layerId: LayerId, symbols: ReadonlyArray<SymbolSpec>): void {
      const result = registry.setSymbols(layerId, symbols);
      if (!result.ok) {
        emitRenderError(result.error.code, true);
        return;
      }
      worldDirty = true;
      runEngine(() => {
        engine.setGeoJsonData(layerId, symbolCollection(symbols));
      });
      rePickHover(); // the structural change can move the target under a static cursor
    },

    /** The synchronous hit test — pure per (query, camera); refusals surface as render-error + none. */
    pick(query: PickQuery): PickResult {
      const outcome = pickWithWorld(query);
      if ("error" in outcome) {
        emitRenderError(outcome.error.code, true);
        return { kind: "none" };
      }
      return outcome;
    },

    /** Move the camera — GEO zoom class -> continuous band lower bound; 0 jumps, > 0 eases. */
    setCamera(camera: CameraSpec): void {
      const center = camera?.center;
      if (
        !isFiniteNumber(center?.lon) || center.lon < -180 || center.lon > 180
        || !isFiniteNumber(center?.lat) || center.lat < -90 || center.lat > 90
      ) {
        emitRenderError("RM-AD-CAMERA-BAD-CENTER", true);
        return;
      }
      if (!Number.isInteger(camera?.zoom) || camera.zoom < 1 || camera.zoom > 4) {
        emitRenderError("RM-AD-CAMERA-BAD-ZOOM", true);
        return;
      }
      if (!isFiniteNumber(camera?.animateMs) || camera.animateMs < 0) {
        emitRenderError("RM-AD-CAMERA-BAD-ANIMATION", true);
        return;
      }
      const target = { center: { lng: center.lon, lat: center.lat }, zoom: zoomOfClass(camera.zoom) };
      if (camera.animateMs === 0) {
        runEngine(() => engine.jumpTo(target));
      } else {
        runEngine(() => engine.easeTo({ center: target.center, zoom: target.zoom, duration: camera.animateMs }));
      }
    },

    /** Subscribe to a RenderMap event; unknown types and non-functions are typed refusals. */
    on(event: RenderMapEventType, handler: (e: RenderMapEvent) => void): Unsubscribe {
      if (!isRenderMapEventType(event)) {
        emitRenderError("RM-AD-EVENT-UNKNOWN-TYPE", true);
        return () => {};
      }
      if (typeof handler !== "function") {
        emitRenderError("RM-AD-EVENT-BAD-HANDLER", true);
        return () => {};
      }
      const list = subscribers.get(event) as Array<(e: RenderMapEvent) => void>;
      list.push(handler);
      let active = true;
      return () => {
        if (!active) return; // idempotent unsubscribe
        active = false;
        const index = list.indexOf(handler);
        if (index >= 0) list.splice(index, 1);
      };
    },
  };
  return adapter;
}
