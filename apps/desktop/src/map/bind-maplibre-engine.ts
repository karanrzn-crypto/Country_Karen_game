/**
 * bind-maplibre-engine.ts — the desktop-edge binding of a REAL MapLibre GL
 * JS map to the engine port (WBS-008058, P05 wave 13).
 *
 * WHAT THIS MODULE IS. The one place the real map engine enters the game:
 * `bindMapLibreEngine(map)` takes a real `maplibregl.Map` (described by the
 * structural `MapLibreMapLike` slice below — plain project-owned types, no
 * maplibre-gl import needed HERE) and returns the `MapLibreEngine` port the
 * MapLibre adapter (WBS-008057) consumes. The binding is DUMB
 * ARG-SHUFFLING and ZERO GAME LOGIC by contract: every port method forwards
 * its arguments to the real map as-is (or copies a return value into plain
 * data); no validation, no state, no ids, no colours, no camera math. All
 * semantics — draw order, batching, class↔continuous zoom, picking — live
 * in the adapter and the wave-10 foundation; this file must never grow any.
 *
 * FAILURE DISCIPLINE (the port contract, maplibre-adapter.ts §engine port).
 * The engine reports failures through onEngineError and is expected not to
 * throw: every MUTATING port method below wraps the real call so a
 * synchronous MapLibre throw is converted into an engine-error report
 * instead of escaping (the adapter still guards every run with
 * RM-AD-ENGINE-ERROR as defense in depth — a healed state is one addLayer
 * away because the adapter re-syncs the full engine content). The read
 * methods (getCenter/getZoom/project) are NOT wrapped: the port gives them
 * no failure shape to return, and the adapter already try/catches every
 * engine read itself (RM-AD-ENGINE-ERROR on an unreadable camera). The
 * 'error' event of the real map is routed to the onEngineError channel
 * from construction, so source/style failures during async GeoJSON load
 * surface exactly like sync ones.
 *
 * EVENT WIRING. onCameraSettled → the map's 'moveend' (fires for
 * programmatic AND user camera moves — pointer drags, wheel zooms, eased
 * setCamera). onPointerMove → 'mousemove' with e.point (CSS pixels from
 * the top-left corner — the port's PixelPoint). onEngineError → the
 * onEngineError listener list PLUS the map's 'error' events. onFrameStats
 * accepts the callback but NEVER subscribes: MapLibre GL JS exposes no
 * per-frame telemetry hook, and the port documents frame-stats as
 * telemetry-only that the engine may never emit — the callback is honoured
 * by keeping the channel (no throw, no silent contract break), it simply
 * never fires under this engine.
 *
 * WHAT THIS MODULE IS NOT. It is not the view assembly (base-map-view.ts),
 * not the data pipeline (base-map-data.ts) and not input handling
 * (keyboard-camera.ts) — those compose ON TOP of the bound port. It never
 * imports the maplibre-gl package: the structural `MapLibreMapLike` type
 * is satisfied by the real map (checked where the real map is created —
 * the session entry / the app shell), and by the recording fakes of the
 * test suite, which is what keeps this file testable without a WebGL
 * context.
 */
import type {
  MapLibreEngine,
  EngineGeoJsonSource,
  EngineFeatureCollection,
  EngineStyleLayer,
  EngineLngLat,
} from "@farmandeh/render-map/src/index.ts";

// ---- public types: the structural slice of a real maplibregl.Map -----------------

/**
 * The structural slice of a real `maplibregl.Map` the engine port needs —
 * plain method shapes only, satisfied by the real map object (verified at
 * the call site where the map is constructed) and by test fakes. `on`
 * takes `unknown` events (MapLibre's payloads are engine-owned documents;
 * the binding narrows them defensively below) and `getSource` returns
 * `unknown` (the real map's Source union mixes GeoJSON, image, raster and
 * video sources — only some carry setData; the binding narrows at run
 * time and reports a non-GeoJSON source through the engine-error channel
 * instead of pretending the type system can know).
 */
export interface MapLibreMapLike {
  /** Add a source with the given id (the port passes a GeoJSON spec with promoteId). */
  addSource(id: string, source: unknown): void;
  /** Remove a source by id (the adapter removes its style layers first). */
  removeSource(id: string): void;
  /** Append a style layer to the draw stack. */
  addLayer(layer: unknown): void;
  /** Remove a style layer by id. */
  removeLayer(id: string): void;
  /** Look up a source by id (undefined when absent; the kind is narrowed at run time). */
  getSource(id: string): unknown;
  /** Set the per-feature state (the batched recolour protocol, ADR-0007 gate 3). */
  setFeatureState(target: { source: string; id: string | number }, state: { color: string }): void;
  /** Move the camera without animation. */
  jumpTo(options: { center: EngineLngLat; zoom: number }): void;
  /** Move the camera with an animation of exactly duration ms. */
  easeTo(options: { center: EngineLngLat; zoom: number; duration: number }): void;
  /** The current camera centre (WGS84 degrees). */
  getCenter(): EngineLngLat;
  /** The current continuous zoom. */
  getZoom(): number;
  /** Project WGS84 degrees to CSS pixels relative to the top-left corner. */
  project(lngLat: EngineLngLat): { x: number; y: number };
  /** Subscribe to an engine event ('moveend', 'mousemove', 'error', ...). */
  on(type: string, listener: (event: unknown) => void): unknown;
}

// ---- the binding ------------------------------------------------------------------

/**
 * Bind a real MapLibre GL JS map to the `MapLibreEngine` port — dumb
 * arg-shuffling, zero game logic, failures reported (never thrown) through
 * the engine-error channel (WBS-008058).
 */
export function bindMapLibreEngine(map: MapLibreMapLike): MapLibreEngine {
  // the engine-error listener list — live from construction, BEFORE any
  // port method can run, so async load failures are never lost
  const engineErrorListeners: Array<(error: { message: string }) => void> = [];

  function reportEngineError(message: string): void {
    // snapshot: a listener that unsubscribes mid-report still receives the
    // in-flight report (the hub delivery discipline)
    for (const listener of [...engineErrorListeners]) listener({ message });
  }

  // the real map's own failures (source/style/worker errors — many arrive
  // asynchronously, after addSource returns) route into the same channel
  map.on("error", (event: unknown) => {
    const payload = event as { error?: { message?: unknown } } | null;
    const raw = payload?.error;
    const message =
      typeof raw === "object" && raw !== null && typeof raw.message === "string"
        ? raw.message
        : raw instanceof Error
          ? raw.message
          : String(raw);
    reportEngineError(message);
  });

  /** Run one mutating engine interaction; a synchronous throw becomes an engine-error report. */
  function guard(op: () => void): void {
    try {
      op();
    } catch (err) {
      reportEngineError(err instanceof Error ? err.message : String(err));
    }
  }

  return {
    addSource(id: string, source: EngineGeoJsonSource): void {
      guard(() => map.addSource(id, source));
    },

    removeSource(id: string): void {
      guard(() => map.removeSource(id));
    },

    addStyleLayer(layer: EngineStyleLayer): void {
      guard(() => map.addLayer(layer));
    },

    removeStyleLayer(id: string): void {
      guard(() => map.removeLayer(id));
    },

    setGeoJsonData(sourceId: string, data: EngineFeatureCollection): void {
      guard(() => {
        const source: unknown = map.getSource(sourceId);
        if (source === undefined || source === null) {
          // a missing source is an engine failure, not a throw — report it
          // through the channel and leave the engine state untouched
          reportEngineError(`setGeoJsonData: source "${sourceId}" not found`);
          return;
        }
        const setData: unknown = (source as { setData?: unknown }).setData;
        if (typeof setData !== "function") {
          // the real map's Source union carries image/raster/video sources
          // too — a source without setData is a wrong-kind failure, reported
          reportEngineError(`setGeoJsonData: source "${sourceId}" has no setData (not a GeoJSON source)`);
          return;
        }
        (source as { setData: (d: unknown) => void }).setData(data);
      });
    },

    setFeatureState(args: { source: string; id: string; state: { color: string } }): void {
      guard(() => map.setFeatureState({ source: args.source, id: args.id }, args.state));
    },

    jumpTo(options: { center: EngineLngLat; zoom: number }): void {
      guard(() => map.jumpTo(options));
    },

    easeTo(options: { center: EngineLngLat; zoom: number; duration: number }): void {
      guard(() => map.easeTo(options));
    },

    getCenter(): EngineLngLat {
      // copy into plain data — the port speaks plain shapes, never engine
      // objects (the engine-types-inside rule)
      const center = map.getCenter();
      return { lng: center.lng, lat: center.lat };
    },

    getZoom(): number {
      return map.getZoom();
    },

    project(lngLat: EngineLngLat): { x: number; y: number } {
      const point = map.project(lngLat);
      return { x: point.x, y: point.y };
    },

    onCameraSettled(callback: () => void): void {
      // 'moveend' fires for programmatic AND user camera moves — the
      // pointer path (drag/wheel) settles through here exactly like the
      // keyboard path's setCamera jumps/eases
      map.on("moveend", () => callback());
    },

    onPointerMove(callback: (point: { x: number; y: number }) => void): void {
      map.on("mousemove", (event: unknown) => {
        const payload = event as { point?: { x?: unknown; y?: unknown } } | null;
        const point = payload?.point;
        if (
          typeof point === "object" && point !== null
          && typeof point.x === "number" && typeof point.y === "number"
        ) {
          callback({ x: point.x, y: point.y });
        }
      });
    },

    onEngineError(callback: (error: { message: string }) => void): void {
      engineErrorListeners.push(callback);
    },

    onFrameStats(_callback: (stats: { fps: number; frameMs: number }) => void): void {
      // MapLibre GL JS exposes no per-frame telemetry hook. The port
      // documents frame-stats as telemetry the engine MAY never emit; the
      // channel is accepted (never a throw) and simply stays silent under
      // this engine — the adapter treats a missing frame-stats exactly the
      // same way it treats a present one (telemetry only, rule 5).
    },
  };
}
