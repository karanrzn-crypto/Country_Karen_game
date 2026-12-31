/**
 * map/index.ts — the public entry of the desktop-edge map modules
 * (WBS-008058, P05 wave 13).
 *
 * The desktop edge is where the real MapLibre GL JS map enters the game:
 * the engine binding (dumb arg-shuffling to the port), the base-map data
 * pipeline (the committed datasets as validated layers), the view
 * assembly (adapter + config + layers + boot camera) and the keyboard
 * camera path. Panels and overlays beyond the map are owned by UIX;
 * engine semantics live in @farmandeh/render-map; this package composes,
 * it never duplicates.
 */
export {
  bindMapLibreEngine,
  type MapLibreMapLike,
} from "./bind-maplibre-engine.ts";
export {
  buildBaseMapLayers,
  PROVINCE_LAYER_ID,
  COUNTRY_BORDER_LAYER_ID,
  type BaseMapDataInput,
  type BaseMapDataResult,
  type BaseMapDataError,
  type BaseMapDataErrorCode,
} from "./base-map-data.ts";
export {
  createBaseMapView,
  type BaseMapViewOptions,
  type BaseMapViewResult,
  type BaseMapView,
  type BaseMapViewError,
  type BaseMapViewErrorCode,
} from "./base-map-view.ts";
export {
  createKeyboardCameraController,
  type KeyboardCameraOptions,
  type KeyboardCameraController,
  type KeyboardEventLike,
  type KeyboardEventTargetLike,
  type KeyboardPanSteps,
} from "./keyboard-camera.ts";
