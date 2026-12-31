/**
 * base-map-view.ts — the base world map view assembly (WBS-008058, P05
 * wave 13).
 *
 * WHAT THIS MODULE IS. The assembly step of the base world map: it wires
 * the three honest pieces together — the BOUND engine port of a real
 * MapLibre map (bind-maplibre-engine.ts), the committed map-config
 * families (data/geo/map-config.json, WBS-008034: layerRegistry for the
 * registry limits, picking for the hover tolerances, zoom for the
 * class↔continuous bands) and the validated base layers
 * (base-map-data.ts) — into the MapLibre adapter (WBS-008057) and applies
 * the initial camera. The returned view is a thin handle: the adapter
 * itself (the full RenderMap contract + the domain event hub), the
 * tracked camera, and nothing else — every semantic stays where it
 * already lives, so the assembly adds zero logic and zero tuning values
 * (the config values are REQUIRED options; nothing defaults inside).
 *
 * THE ONE BATCHED RECOLOUR (the acceptance's core number). The view
 * registers the province-fill layer with 4,589 features and the country
 * border line layer above it; the recolour itself is the caller's single
 * scripted update through adapter.setLayerColors — the batched protocol
 * the registry validates ATOMICALLY and the adapter applies as one
 * guarded run of engine setFeatureState calls (ADR-0007 gate 3 measured
 * 0.6 ms for 4,500 provinces; per-feature calls are contractually
 * forbidden, rendermap-interface rule 3). The view deliberately offers
 * no per-province convenience: one update, all provinces, one call.
 *
 * CAMERA TRACKING. The view subscribes to the adapter's camera-changed
 * events and keeps the last SETTLED camera (centre + GEO zoom class) —
 * the same published payload the keyboard path tracks — seeded with the
 * initial camera it applies at assembly. Pointer drags, wheel zooms,
 * keyboard moves and programmatic setCamera all converge on this one
 * truth (the engine settles every move through 'moveend').
 *
 * FAILURE DISCIPLINE. A malformed layer (the registry's RM-LAYER-*
 * refusals) or a misconfigured adapter (RM-AD-BAD-CONFIG) rejects the
 * assembly with the typed error passed through verbatim — the view never
 * wraps, never retries, never renders a partial map. setCamera
 * refusals surface through the render-error event channel exactly like
 * any other adapter failure (observable, never silent).
 *
 * WHAT THIS MODULE IS NOT. It is not the engine binding, not the data
 * pipeline, not input handling (the three modules it composes), not
 * panels or overlays (UIX owns everything beyond the map canvas), not
 * style content (ART) and not a second state store — the adapter and
 * its registry are the single layer-state store (GEO-R11 ownership).
 */
import type {
  CameraSpec,
  LayerRegistryOptions,
  LayerSpec,
  LonLat,
  MapLibreAdapter,
  MapLibreEngine,
  MapZoomBands,
  PickTolerances,
} from "@farmandeh/render-map/src/index.ts";
import { createMapLibreAdapter } from "@farmandeh/render-map/src/index.ts";

// ---- public types -----------------------------------------------------------------

/** The typed refusal codes of the view assembly (CS-09 discipline). */
export type BaseMapViewErrorCode =
  /** the options object is malformed (missing engine/config/layers/camera) */
  | "DESKTOP-MAP-VIEW-BAD-CONFIG"
  /** a layer registration was refused by the registry or adapter (RM-LAYER-* and RM-AD-* families) */
  | "DESKTOP-MAP-VIEW-LAYER-REFUSED";

export interface BaseMapViewError {
  ok: false;
  error: { code: BaseMapViewErrorCode; message: string };
}

export interface BaseMapView {
  ok: true;
  /** the assembled adapter — the full RenderMap contract + the domain event hub */
  map: MapLibreAdapter;
  /** the last settled camera (centre + GEO zoom class), seeded with the initial camera */
  camera(): { center: LonLat; zoomClass: number };
}

export interface BaseMapViewOptions {
  /** the bound engine port of a real MapLibre map (bind-maplibre-engine.ts) */
  engine: MapLibreEngine;
  /** the committed map-config families the adapter requires (WBS-008034) */
  config: {
    registry: LayerRegistryOptions;
    picking: PickTolerances;
    zoom: MapZoomBands;
  };
  /** the validated base layers (buildBaseMapLayers) in draw order */
  layers: ReadonlyArray<LayerSpec>;
  /** the boot camera (centre + GEO zoom class + animation length) */
  initialCamera: CameraSpec;
}

export type BaseMapViewResult = BaseMapView | BaseMapViewError;

// ---- the assembly -------------------------------------------------------------------

/** Assemble the base world map view (WBS-008058). */
export async function createBaseMapView(options: BaseMapViewOptions): Promise<BaseMapViewResult> {
  const engine = options?.engine;
  const config = options?.config;
  const layers = options?.layers;
  const initialCamera = options?.initialCamera;
  // the boot camera is validated HERE, not just by setCamera: a malformed
  // camera would refuse the engine move but still poison the tracked seed
  const bootCameraValid =
    typeof initialCamera === "object" && initialCamera !== null
    && typeof initialCamera.center?.lon === "number" && Number.isFinite(initialCamera.center.lon)
    && initialCamera.center.lon >= -180 && initialCamera.center.lon <= 180
    && typeof initialCamera.center?.lat === "number" && Number.isFinite(initialCamera.center.lat)
    && initialCamera.center.lat >= -90 && initialCamera.center.lat <= 90
    && Number.isInteger(initialCamera.zoom) && initialCamera.zoom >= 1 && initialCamera.zoom <= 4
    && typeof initialCamera.animateMs === "number" && Number.isFinite(initialCamera.animateMs) && initialCamera.animateMs >= 0;
  if (
    typeof engine !== "object" || engine === null
    || typeof config !== "object" || config === null
    || typeof config.registry !== "object" || config.registry === null
    || typeof config.picking !== "object" || config.picking === null
    || typeof config.zoom !== "object" || config.zoom === null
    || !Array.isArray(layers)
    || !bootCameraValid
  ) {
    return {
      ok: false,
      error: {
        code: "DESKTOP-MAP-VIEW-BAD-CONFIG",
        message:
          "view options must carry the bound engine, the three map-config families, the layers array and a valid initial camera (centre within WGS84 bounds, integer GEO zoom class 1..4, finite non-negative animation)",
      },
    };
  }

  const map = createMapLibreAdapter({
    engine,
    registry: config.registry,
    picking: config.picking,
    zoom: config.zoom,
  });

  // register every base layer — a typed refusal aborts the whole assembly
  for (const layer of layers) {
    try {
      await map.addLayer(layer);
    } catch (rejection) {
      const detail = rejection as { error?: { code?: unknown; message?: unknown } } | null;
      const code = typeof detail?.error?.code === "string" ? detail.error.code : "RM-LAYER-UNKNOWN";
      const message = typeof detail?.error?.message === "string" ? detail.error.message : String(rejection);
      return {
        ok: false,
        error: {
          code: "DESKTOP-MAP-VIEW-LAYER-REFUSED",
          message: `layer "${String((layer as { id?: unknown })?.id)}" refused: ${code} — ${message}`,
        },
      };
    }
  }

  // the tracked camera — seeded with the boot camera, then following the
  // adapter's published camera-changed payloads (the one truth)
  let tracked: { center: LonLat; zoomClass: number } = {
    center: { lon: initialCamera.center.lon, lat: initialCamera.center.lat },
    zoomClass: initialCamera.zoom,
  };
  map.on("camera-changed", (event) => {
    if (event.type !== "camera-changed") return;
    const center = event.center;
    const zoom = event.zoom;
    if (
      typeof center?.lon === "number" && Number.isFinite(center.lon)
      && typeof center?.lat === "number" && Number.isFinite(center.lat)
      && Number.isInteger(zoom) && zoom >= 1 && zoom <= 4
    ) {
      tracked = { center: { lon: center.lon, lat: center.lat }, zoomClass: zoom };
    }
  });

  // apply the boot camera (a jump, not an ease — the session's scripted
  // world view starts deterministically)
  map.setCamera({ center: initialCamera.center, zoom: initialCamera.zoom, animateMs: initialCamera.animateMs });

  return {
    ok: true,
    map,
    camera(): { center: LonLat; zoomClass: number } {
      return { center: { lon: tracked.center.lon, lat: tracked.center.lat }, zoomClass: tracked.zoomClass };
    },
  };
}
