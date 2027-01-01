# GEO render-map Module Documentation (@farmandeh/render-map)

> Task WBS-008063 (P05 wave 18). Scope: the public API, consumed file
> formats and driver/validator commands of the map rendering package
> `packages/render-map` (`@farmandeh/render-map`) - the engine-free
> foundation of the RenderMap contract (tile cache, layer/style
> registry, GEO.013 picking, map event hub, zoom transition controller)
> and the MapLibre GL JS adapter behind a project-owned plain engine
> port. This file documents what IS in the repository. The frozen
> design rationale (the RenderMap interface contract, zoom transition
> rules, picking rules) stays in `docs/spec/GEO.md` (### RenderMap
> interface, ### Zoom transitions, ### Picking); the data side
> (`@farmandeh/geo`) has its own page at
> `docs/modules/geo-sim-data.md`.

## 1. Purpose

`@farmandeh/render-map` implements the render side of the RenderMap
contract: everything the desktop edge draws on the world map goes
through this package, and the engine is swappable behind it
(`docs/adr/0007-map-engine.md`; the final engine verdict is measured on
the AUTO-058 reference machine, the sandbox runs are advisory only).
The package owns ALL engine-specific code in the repo (single-package
engine ownership, rule GEO-R11): zero `maplibre-gl` imports anywhere
else - the adapter talks to a project-owned PLAIN engine port
(`MapLibreEngine`) that the desktop edge binds to the real engine.

The foundation is engine-free and pure: the vector/tile cache with
keyed invalidation (WBS-008030), the layer/style registry as the single
layer-state store (WBS-008031), the GEO.013 picking hit-test (WBS-
008032), the map event hub with the three stable-map events (WBS-
008033), and the zoom transition controller that maps continuous camera
zoom to the four GEO zoom classes with the hysteresis arc and the
switch-rate cap, emitting tier-changed without ever touching a province
identity (WBS-008059). The MapLibre adapter (WBS-008057) implements the
RenderMap interface - exactly six methods (`addLayer`, `setLayerColors`,
`setSymbols`, `pick`, `setCamera`, `on`) and the five RenderMap events
(`layer-ready`, `camera-changed`, `pick-hover`, `render-error`,
`frame-stats`) - over that foundation; the base world view binds it at
the desktop edge (WBS-008058). Every parameter the package consumes
comes from the committed map tuning file (`MAP_CONFIG` of
`@farmandeh/geo`) - zero hard-coded tuning values in the package
source.

## 2. The public API list (complete census)

The anchor `packages/render-map/src/index.ts` exposes exactly the names
below - derived mechanically from the anchor's export blocks, so it is
the complete public surface (0 public functions missing is the
WBS-008063 acceptance; the wave-18 review re-derives the census
independently and cross-checks every name).

| Home module | Public values (functions / constants) | Types |
|---|---|---|
| `../cache/tile-cache.ts` | `createTileCache` | `TileCache`, `TileCacheCounters`, `TileCacheError`, `TileCacheErrorCode`, `TileCacheInvalidateResult`, `TileCacheInvalidationOk`, `TileCacheKey`, `TileCacheOptions`, `TileCachePutOk`, `TileCachePutResult`, `TileCacheStats`, `TileTier` |
| `./layer-api.ts` | `createLayerRegistry` | `ColorApplyOk`, `ColorUpdate`, `FeatureId`, `GeoJsonGeometry`, `LayerApiError`, `LayerApiErrorCode`, `LayerFeature`, `LayerHandleOk`, `LayerId`, `LayerKind`, `LayerRegistry`, `LayerRegistryOptions`, `LayerRegistryStats`, `LayerSnapshot`, `LayerSpec`, `LonLat`, `QueryLayerResult`, `RegisterLayerResult`, `RenderSnapshot`, `SetLayerColorsResult`, `SetSymbolsResult`, `SymbolSpec`, `UnregisterLayerResult` |
| `./picking.ts` | `pick`, `rectSelect` | `PickOutcome`, `PickQuery`, `PickResult`, `PickTolerances`, `PickingProvince`, `PickingSymbol`, `PickingWorld`, `PixelPoint`, `RectSelectBox`, `RectSelectResult` |
| `./events.ts` | `createMapEventHub` | `EmitResult`, `MapEvent`, `MapEventError`, `MapEventErrorCode`, `MapEventHandler`, `MapEventHub`, `MapEventType`, `ProvinceId`, `SubscribeResult`, `Unsubscribe`, `ViewCenter` |
| `./zoom-controller.ts` | `createZoomController` | `TierChangeEvent`, `TierChangeSubscribeResult`, `TierName`, `ZoomBandFamily`, `ZoomClass`, `ZoomController`, `ZoomControllerError`, `ZoomControllerErrorCode`, `ZoomControllerOptions`, `ZoomSnapshot`, `ZoomSnapshotResult`, `ZoomUpdateResult` |
| `./maplibre-adapter.ts` | `createMapLibreAdapter` | `AdapterError`, `AdapterErrorCode`, `CameraSpec`, `EngineFeature`, `EngineFeatureCollection`, `EngineGeoJsonSource`, `EngineLngLat`, `EngineStyleLayer`, `LayerHandle`, `MapLibreAdapter`, `MapLibreAdapterOptions`, `MapLibreEngine`, `MapZoomBands`, `RenderMap`, `RenderMapEvent`, `RenderMapEventType` |

Census: **7 public values + 84 public types = 91 public names** across
the 6 source modules.

The seven public entry points by responsibility:

- `createTileCache` - the vector/tile cache with keyed invalidation
  (tier-keyed tile entries, LRU eviction, the put/invalidate counters).
- `createLayerRegistry` - the single layer-state store: layer
  registration with (zIndex, id) canonical order, batched colour
  updates, symbol sets, snapshots and query.
- `pick` / `rectSelect` - the pure GEO.013 hit-test (point pick with
  tolerances over provinces and symbols; rectangle selection).
- `createMapEventHub` - the map event hub carrying the three stable-map
  events (`map-click`, `map-move`, `map-zoom`); the adapter is its
  producer and UIX consumes `province-selected` on it per the
  composition rule.
- `createZoomController` - the zoom transition controller: continuous
  zoom in, the four GEO zoom classes out, with the hysteresis arc and
  the switch-rate cap; `tier-changed` never changes a province
  identity.
- `createMapLibreAdapter` - the RenderMap implementation over the real
  MapLibre GL JS engine (all six methods, all five events, the typed
  `RM-AD-*` refusal family, engine throws healed by the next
  `addLayer` re-sync; the misconfigured adapter is the always-refusing
  adapter with a fully functional event channel).

The behavioural lock of this surface is the 35-test adapter contract
suite (TC-0447) plus the picking, cache, registry, hub and controller
suites under `packages/render-map/tests/`, and the composition-edge
contract cases of TC-0452 at
`apps/desktop/tests/geo-api-contract.test.ts`.

## 3. Consumed and owned file formats

The package consumes - and never re-parses on its own:

- **The map tuning file** `data/geo/map-config.json`
  (`farmandeh/geo-map-config@1`, mirrored as `MAP_CONFIG` of
  `@farmandeh/geo`): every zoom band, tolerance and camera constant the
  package uses; the audit that zero tuning values are hard-coded in the
  package source is part of the committed wave-11 evidence.
- **The LOD tier geometry** produced by `generateLodTiers` of
  `@farmandeh/geo` (the four zoom-class tiers over the real province
  geometry; the tier artifacts and their size report live in the geo
  data tier).
- **The canonical vector records** (provinces world tier + country
  borders + settlements) through the adapter's engine sources, always
  loaded via `@farmandeh/geo` validated records.

The package OWNS one committed evidence artifact format:

- **The zoom-identity evidence** at
  `packages/render-map/tests/artifacts/zoom-identity/` - `session.json`
  (the 5-field machine report of the WBS-008060 sweep: the identity
  census 20 of 20 provinces x 4 zoom classes, the screenshot census,
  the outline rule, the tier chain and the environment honesty block)
  and `shots/` with exactly 80 PNGs, one per scene, named by the frozen
  scene-id format `zi-<neId>-c<class>-<seed>` (800x500 clips, scene-id
  overlay inside, sha256 + byte count recorded per file and re-verified
  by the lock suite `packages/render-map/tests/zoom-identity-lock.test.ts`).
- **The base-map session evidence** of the desktop edge
  (WBS-008058) written by its driver, and the **world-gates spike
  artifact** `packages/render-map/spikes/maplibre/artifacts/world-gates.json`
  (the PRF 5-field report of the ADR-0007 gates 1-4 runs; the sandbox
  environment label is advisory - final verdicts need the AUTO-058
  reference machine).

## 4. Driver and validator commands

All commands run from the repo root of the game workspace.

| Command | What it does |
|---|---|
| `node scripts/verify.mjs` | The 6-stage verify chain (type-check, lint, boundary, unit, fast-test, coverage) - includes this package's suites (the adapter contract, picking, cache, registry, hub, controller and the zoom-identity artifact lock). |
| `node packages/render-map/tests/zoom-identity.e2e.ts [--quick]` | The WBS-008060 zoom-identity sweep DRIVER: drives the session page (`apps/desktop/scripts/zoom-identity.html`) - the real MapLibre map on SwiftShader, the real zoom controller and the real adapter pick path over the committed datasets - through the acceptance script and refreshes the evidence artifact. |
| `node apps/desktop/scripts/base-map-session.mjs [--quick]` | The WBS-008058 base-map scripted session DRIVER: boot with the one batched recolour and full feature-state readback, the Playwright pointer and keyboard paths, and the seeded 5-minute session loop with window-error collection. |
| `node packages/render-map/spikes/maplibre/world-gates.ts [--quick] [--no-soak]` | The ADR-0007 world render-gate spike (gates 1-4 + the WBS-038032 recolour protocol measurement); writes the PRF 5-field artifact. Sandbox runs are advisory only. |

## 5. Standard checklist (WBS-008063)

- [x] Purpose section - the package's single responsibility (the
      RenderMap implementation side, single-package engine ownership
      GEO-R11, the ADR-0007 / AUTO-058 engine decision context)
- [x] API list complete - the 6-module table above with the census
      **7 public values + 84 public types = 91 public names**, derived
      mechanically from the anchor (0 public functions missing)
- [x] File formats section - the consumed map tuning file, LOD tier
      geometry and canonical vector records; the owned zoom-identity
      evidence artifact (session.json + 80 frozen-format PNGs) and the
      session / world-gates artifacts
- [x] Commands section - the verify chain, the zoom-identity sweep
      driver, the base-map session driver and the ADR-0007 world-gates
      spike
- [x] Design rationale stays in `docs/spec/GEO.md` (this page documents
      what IS in the repository, not why it was designed so)
- [x] All backticked repo paths resolve - the docs link checker
      (`scripts/check-docs-links.mjs`, part of the verify unit stage)
      runs green over this page
