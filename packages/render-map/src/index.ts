/**
 * @farmandeh/render-map — public entry (strict base per WBS-001044).
 *
 * P05 wave 10 (WBS-008030..008033): the engine-free foundation of the
 * RenderMap contract — the vector/tile cache with keyed invalidation, the
 * layer/style registry, the GEO.013 picking hit-test and the map event
 * hub. The MapLibre adapter (WBS-008057) and the base world view
 * (WBS-008058) build on these; engine-specific code stays inside this
 * package (single-package ownership, GEO-R11).
 */
export {
  createTileCache,
  TILE_CACHE_DEFAULT_MAX_ENTRIES,
  type TileCache,
  type TileCacheKey,
  type TileTier,
  type TileCacheErrorCode,
  type TileCacheError,
  type TileCacheCounters,
  type TileCacheStats,
  type TileCachePutResult,
  type TileCachePutOk,
  type TileCacheInvalidateResult,
  type TileCacheInvalidationOk,
} from "../cache/tile-cache.ts";

export {
  createLayerRegistry,
  LAYER_Z_INDEX_MIN,
  LAYER_Z_INDEX_MAX,
  SYMBOL_SET_LIMIT,
  type LayerRegistry,
  type LayerId,
  type FeatureId,
  type LayerKind,
  type GeoJsonGeometry,
  type LayerFeature,
  type LayerSpec,
  type ColorUpdate,
  type LonLat,
  type SymbolSpec,
  type LayerApiErrorCode,
  type LayerApiError,
  type LayerHandleOk,
  type ColorApplyOk,
  type LayerSnapshot,
  type LayerRegistryStats,
  type RenderSnapshot,
  type RegisterLayerResult,
  type SetLayerColorsResult,
  type SetSymbolsResult,
  type UnregisterLayerResult,
  type QueryLayerResult,
} from "./layer-api.ts";

export {
  pick,
  rectSelect,
  type PixelPoint,
  type PickTolerances,
  type PickQuery,
  type PickingSymbol,
  type PickingProvince,
  type PickingWorld,
  type PickResult,
  type PickOutcome,
  type RectSelectBox,
  type RectSelectResult,
} from "./picking.ts";

export {
  createMapEventHub,
  type MapEventHub,
  type ProvinceId,
  type MapEventType,
  type ViewCenter,
  type MapEvent,
  type MapEventHandler,
  type Unsubscribe,
  type MapEventErrorCode,
  type MapEventError,
  type EmitResult,
  type SubscribeResult,
} from "./events.ts";
