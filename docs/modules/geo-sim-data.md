# GEO sim-data Module Documentation (@farmandeh/geo)

> Task WBS-008063 (P05 wave 18). Scope: the public API, data file
> formats and validator/build commands of the geography data package
> `packages/sim-data/geo` (`@farmandeh/geo`) - the province, settlement
> and border record model over the real Natural Earth v5.1.2 geometry,
> the frozen stable-ID lifecycle, the topology / adjacency /
> simplification / LOD pipeline, the terrain and land-cover rasters with
> the sampling query, and the published query API. This file documents
> what IS in the repository. The frozen design rationale (coordinate
> systems, ID lifecycle rules, zoom transitions, the RenderMap contract,
> data licensing) stays in `docs/spec/GEO.md`; the render side
> (`@farmandeh/render-map`) has its own page at
> `docs/modules/geo-render-map.md`.

## 1. Purpose

`@farmandeh/geo` is the single owner of the game's real-world geography
DATA (ADR-0002): everything the simulation reads about provinces,
settlements, borders, claims, terrain and land cover comes from this
package's validated records, and every other domain consumes them
through the published query API - never by re-parsing the source files.
The package is a LEAF: it imports no workspace package and no external
dependency, so nothing in the repo can break it from below. Its anchor
`packages/sim-data/geo/src/index.ts` stamps the contract version
`GEO_API_VERSION = 1`; adding exports is backward compatible, changing a
published shape bumps the version and is recorded in the workbook
ledger.

The pipeline the package owns end to end: pinned Natural Earth sources
-> canonical GeoJSON records with strict typed loaders -> topology
validation -> adjacency graph -> shared-edge-preserving simplification
-> the four zoom-class LOD tiers -> the raster sampling over the
committed terrain/land-cover tile grids, plus the stable-ID allocator
and the mutable-state serializers (territory layers, the id-mapping
ledger) that plug into the SAV container.

## 2. The public API list (complete census)

The anchor `packages/sim-data/geo/src/index.ts` exposes exactly the
names below - the table was derived mechanically from the anchor's
import/export blocks, so it is the complete public surface (0 public
functions missing is the WBS-008063 acceptance; the wave-18 review
re-derives the census independently and cross-checks every name).

| Home module | Public values (functions / constants) | Types |
|---|---|---|
| `./measure.ts` | `WGS84_AUTHALIC_RADIUS_M`, `WGS84_FLATTENING`, `WGS84_INVERSE_FLATTENING`, `WGS84_SEMI_MAJOR_M`, `WGS84_SEMI_MINOR_M`, `authalicLatitude`, `authalicPolygonAreaKm2`, `vincentyDistanceKm` | `GeoJsonMultiPolygon`, `GeoJsonPolygon`, `GeoJsonPolygonGeometry`, `LonLat`, `MeasureError`, `MeasureResult` |
| `./derive.ts` | `deriveProvinceAttributes` | `DeriveResult`, `DerivedProvinceAttributes` |
| `./ids.ts` | `COUNTRY_ISO_MAX`, `COUNTRY_RESERVED_BASE`, `IdAllocator`, `MAX_ID`, `MIN_ID`, `SHARE_WEIGHT_SUM_TOLERANCE`, `MappingRecordWriter`, `checkMappingConsistency`, `formatStableId`, `parseStableId` | `IdAllocatorState`, `IdError`, `IdNamespace`, `IdResult`, `MappingError`, `MappingEventType`, `MappingRecord`, `MappingRecordInput`, `MappingResult` |
| `./topology.ts` | `DEFAULT_VERTEX_TOLERANCE_DEG`, `validateFeatureRings`, `validateTopology` | `TopologyErrorCode`, `TopologyFeature`, `TopologyIssue`, `TopologyOptions`, `TopologyReport` |
| `./adjacency.ts` | `buildAdjacencyGraph` | `AdjacencyError`, `AdjacencyFeature`, `AdjacencyGraph`, `AdjacencyNode`, `AdjacencyOptions`, `AdjacencyReport`, `AdjacencyResult` |
| `./simplify.ts` | `KM_PER_DEGREE_LATITUDE`, `simplifyFeatures`, `verifySharedEdgeIntegrity` | `SharedEdgeIntegrityReport`, `SimplifyError`, `SimplifyErrorCode`, `SimplifyFeature`, `SimplifyOptions`, `SimplifyResult`, `SimplifyStats` |
| `./lod.ts` | `LOD_TIER_BY_CLASS`, `LOD_TIER_TOLERANCES_KM`, `LOD_ZOOM_CLASS_BOUNDARIES`, `LOD_ZOOM_MAX`, `LOD_ZOOM_MIN`, `buildTierJson`, `generateLodTiers`, `lodTierNameOfClass`, `lodZoomClassOfZoom`, `selectLodTier`, `utf8ByteLength` | `LodClassResult`, `LodError`, `LodErrorCode`, `LodGenerationOptions`, `LodGenerationResult`, `LodTier`, `LodTierName`, `LodTierResult`, `LodTierSizeRow`, `LodZoomClass` |
| `./spatial-index.ts` | `DEFAULT_SPATIAL_CELL_SIZE_DEG`, `LAT_DOMAIN`, `LON_DOMAIN`, `buildSpatialIndex` | `SpatialBboxResult`, `SpatialIndex`, `SpatialIndexError`, `SpatialIndexFeature`, `SpatialIndexOptions`, `SpatialIndexReport`, `SpatialIndexResult`, `SpatialPointResult` |
| `./settlement.ts` | `SETTLEMENT_CLASSES`, `validateSettlementBatch`, `validateSettlementRecord` | `SettlementBatchResult`, `SettlementClass`, `SettlementError`, `SettlementFlags`, `SettlementFlagsInput`, `SettlementFootprintInput`, `SettlementGeometry`, `SettlementPointInput`, `SettlementRecord`, `SettlementRecordInput`, `SettlementValidationOptions`, `SettlementValidationResult` |
| `./borders.ts` | `POCKET_SLIVER_MAX_KM2`, `collectIntercountryBorderEdges`, `dissolveProvincesByCountry`, `validateBorderDataset`, `validateSharedBorders` | `BorderDatasetReport`, `BorderProvinceFeature`, `BorderSourceRecord`, `CountryBorderDatasetFeature`, `CountryBorderFeature`, `CountryGeometry`, `DissolveError`, `DissolveErrorCode`, `DissolveOptions`, `DissolveResult`, `DissolveStats`, `ExcludedCountryRow`, `GapDispositionRow`, `SharedBorderFeature`, `SharedBorderReport` |
| `./claims.ts` | `DISPUTE_NOTE_VALUES`, `deriveClaimMarkers`, `validateClaimsTable` | `ClaimDerivationError`, `ClaimDerivationOptions`, `ClaimDerivationResult`, `ClaimMarker`, `ClaimRow`, `ClaimSourceFeature`, `ClaimsTableReport` |
| `./graph-query.ts` | `buildGraphQueryIndex` | `GraphQueryError`, `GraphQueryErrorCode`, `GraphQueryIndex`, `GraphQueryIndexReport`, `GraphQueryIndexResult`, `HopPathResult`, `HopResult`, `NeighbourResult` |
| `./hydro-validate.ts` | `validateHydrography` | `HydroCensus`, `HydroChokepointRecord`, `HydroCoastlineRecord`, `HydroErrorCode`, `HydroIssue`, `HydroLandProvince`, `HydroValidationOptions`, `HydroValidationReport` |
| `./loader-errors.ts` | `loadBorderRecords`, `loadClaimRecords`, `loadProvinceRecords`, `validateBorderRecord`, `validateClaimRecord`, `validateProvinceRecord` | `BorderRecord`, `ClaimTableRecord`, `LoaderBatchResult`, `LoaderError`, `LoaderErrorCode`, `LoaderSingleResult`, `ProvinceRecord` |
| `./territory-layers.ts` | `roundTripTerritoryRecord`, `serializeTerritoryRecord`, `validateTerritoryBatch`, `validateTerritoryLayers` | `TerritoryBatchResult`, `TerritoryError`, `TerritoryErrorCode`, `TerritoryLayerInput`, `TerritoryLayerRecord`, `TerritoryValidationOptions`, `TerritoryValidationResult` |
| `./schema.ts` | `BORDER_RECORD_VERSION`, `GEO_RECORD_KINDS`, `GEO_RECORD_SCHEMA`, `GEO_SCHEMA_CONTRACT`, `GEO_SCHEMA_VERSION`, `PROVINCE_RECORD_VERSION`, `SETTLEMENT_RECORD_VERSION`, `checkSchemaContract`, `checkSchemaDocument`, `recordVersionOf`, `validateGeoRecord` | `GeoRecordKind`, `GeoRecordSchema`, `GeoSchemaContract`, `GeoSchemaDocument`, `GeoSchemaError`, `GeoSchemaErrorCode`, `GeoSchemaField`, `GeoSchemaValidationOptions`, `GeoValidatedRecord`, `SchemaContractMutableStateEntry`, `SchemaContractRecordType`, `SchemaContractSerializerEntry`, `SchemaContractStatus`, `SchemaContractValidatorEntry`, `SchemaPrimitive`, `SchemaType` |
| `./api.ts` | `GEO_QUERY_API_ENTRIES`, `GEO_QUERY_API_VERSION`, `checkQueryApiEntries`, `provinceById` | `GeoApiError`, `GeoApiErrorCode`, `ProvinceByIdResult`, `QueryApiEntry` |
| `./serialize.ts` | `GEO_MAPPING_CHUNK_ID`, `GEO_TERRITORY_CHUNK_ID`, `MAPPING_LEDGER_PAYLOAD_VERSION`, `TERRITORY_LAYERS_PAYLOAD_VERSION`, `buildMappingChunkRegistration`, `buildTerritoryChunkRegistration`, `deserializeMappingLedger`, `deserializeTerritoryLayers`, `serializeMappingLedger`, `serializeTerritoryLayers` | `GeoChunkRegistration`, `MappingChunkSink`, `MappingChunkSource`, `MappingLedgerState`, `SerializeError`, `SerializeErrorCode`, `SerializeResult`, `TerritoryChunkSink`, `TerritoryChunkSource` |
| `./raster-records.ts` | `CCI_LCCS_CLASS_UNIVERSE`, `ELEVATION_NO_DATA`, `LANDCOVER_COLOUR_TOKENS`, `LANDCOVER_LEGEND`, `LANDCOVER_LEGEND_VERSION`, `LANDCOVER_NO_DATA`, `RASTER_TILE_GRID`, `RASTER_TILE_HEADER_BYTES`, `decodeRasterTileHeader`, `inflateElevationTile`, `inflateLandCoverTile`, `validateLandCoverLegendFile`, `validateRasterManifest` | `LandCoverClass`, `LandCoverLegendAudit`, `RasterErrorCode`, `RasterManifestAudit`, `RasterManifestTileRow`, `RasterTile`, `RasterTileHeader` |
| `./names.ts` | `deriveDisputedNames`, `validateNamesTable` | `DisputedNameRow`, `DisputedNameSourceFeature`, `DisputedNamesError`, `DisputedNamesOptions`, `DisputedNamesResult`, `DisputedNamesTable`, `NameAlias`, `NamesTableReport` |
| `./sample.ts` | `createRasterSampling` | `ElevationSample`, `LandCoverClassRef`, `LandCoverSample`, `LandCoverShare`, `PointSample`, `ProvinceAggregateInput`, `ProvinceElevationStats`, `ProvinceRasterAggregate`, `RasterSampling`, `RasterSamplingInputs`, `RasterTileReader`, `SampleError`, `SampleErrorCode` |
| `./candidate-grid.ts` | `CANDIDATE_GRID_SPACING_KM`, `buildCandidateGrid`, `generateCandidateCells` | `CandidateCell`, `CandidateGrid`, `CandidateGridCellsResult`, `CandidateGridError`, `CandidateGridErrorCode`, `CandidateGridOptions`, `CandidateGridQuery`, `CandidateGridResult` |
| `./districts-decision.ts` | `DISTRICTS_SOURCE_DECISION`, `validateDistrictsDecision` | `DistrictsDecisionIssue`, `DistrictsDecisionReport`, `DistrictsSourceBaseline`, `DistrictsSourceCandidate`, `DistrictsSourceClass`, `DistrictsSourceDecision`, `DistrictsSourceVerdict` |
| `./map-config.ts` | `MAP_CONFIG`, `validateMapConfig` | `MapConfig`, `MapConfigIssue`, `MapConfigParameter`, `MapConfigReport`, `MapConfigSimplification`, `MapConfigUnit`, `MapConfigZoom` |
| `(index.ts)` | `GEO_API_VERSION` | — |

Census: **113 public values + 197 public types = 310 public names**
across the 24 source modules of `packages/sim-data/geo/src/`.

The functional entry points by responsibility (the constants and types
sit beside them in the table above):

- **Measurement** - `vincentyDistanceKm` (inverse Vincenty geodesic
  distance), `authalicPolygonAreaKm2` (authalic equal-area polygon
  area), `authalicLatitude` - every result carries its unit and method
  label.
- **Derivation** - `deriveProvinceAttributes` (area, area-weighted
  centroid, antimeridian-aware bbox; computed only, never eyeballed).
- **Identity** - `IdAllocator` (per-namespace monotonic uint32 counters
  with permanent retirement gravestones, never recycle),
  `MappingRecordWriter` (the append-only split/merge/transfer ledger),
  `formatStableId` / `parseStableId`, `checkMappingConsistency`.
- **Topology / adjacency / simplification / LOD** -
  `validateFeatureRings`, `validateTopology`, `buildAdjacencyGraph`,
  `simplifyFeatures` with `verifySharedEdgeIntegrity`,
  `generateLodTiers`, `selectLodTier`, `lodZoomClassOfZoom`,
  `buildTierJson`.
- **Queries** - `buildSpatialIndex` (point-in-province with the
  smallest-id shared-border tie-break, bbox intersection),
  `buildGraphQueryIndex` (neighbours, hop distance, hop path),
  `createRasterSampling` (elevation/land-cover point queries and
  per-province aggregates), `provinceById` (the thin published lookup).
- **Validators** - `validateSettlementRecord` / `validateSettlementBatch`,
  `validateBorderDataset` / `validateSharedBorders`, `validateClaimsTable`,
  `validateHydrography`, `validateTerritoryLayers` / `validateTerritoryBatch`,
  `validateNamesTable`, `validateDistrictsDecision`, `validateMapConfig`,
  `validateRasterManifest`, `validateLandCoverLegendFile`, and the
  uniform record gate `validateGeoRecord` with the schema contract
  checkers `checkSchemaDocument` / `checkSchemaContract` and the API
  publication check `checkQueryApiEntries`.
- **Loaders and serializers** - `loadProvinceRecords`,
  `loadBorderRecords`, `loadClaimRecords` (strict, all-or-nothing,
  every rejection names the record id and the broken rule);
  `serializeTerritoryLayers` / `deserializeTerritoryLayers`,
  `serializeMappingLedger` / `deserializeMappingLedger` (byte-stable
  u32-version-prefixed canonical JSON) and the SAV chunk registrations
  `buildTerritoryChunkRegistration` / `buildMappingChunkRegistration`.
- **Raster decode** - `decodeRasterTileHeader`, `inflateElevationTile`,
  `inflateLandCoverTile` over the committed tile grids.
- **Border dissolve** - `dissolveProvincesByCountry`,
  `collectIntercountryBorderEdges`.

The published query + map-event contract (wave 17) is the frozen list
`GEO_QUERY_API_ENTRIES` (8 typed entries, 0 untyped) with
`checkQueryApiEntries()` as the machine check; its human-readable mirror
is the `### API` section of `docs/spec/GEO.md` and its 30-case
behavioural lock lives at `apps/desktop/tests/geo-api-contract.test.ts`
(the composition edge where this package and `@farmandeh/render-map`
legitimately meet).

## 3. Data file formats

Everything the package reads is committed under `data/geo/` with a
versioned `type` discriminator and manifest pins (sha256 + bytes). The
input pin set - every Natural Earth source file the build consumes - is
`data/geo/manifest.json` (`farmandeh/geo-manifest@1`).

**Vector records.** The canonical committed form of the four vector
record families is brotli-compressed GeoJSON with RFC 7946 winding:
`data/geo/provinces.geojson.br`, `data/geo/borders.geojson.br`,
`data/geo/settlements.geojson.br` and `data/geo/hydrography.geojson.br`
(the uncompressed `.geojson` twins sit beside them). The schema
contract's serializer status rows pin each canonical form's sha256 and
byte count (`GEO_SCHEMA_CONTRACT` in `packages/sim-data/geo/src/schema.ts`).

**Raster tile grids.** `data/geo/terrain/` (elevation, ETOPO 2022
30-arc-sec) and `data/geo/landcover/` (Copernicus ESA CCI 2020,
resampled by exact 3x3 block majority) each hold 1,433 land-clipped
tiles on the shared 5-degree grid (`RASTER_TILE_GRID`). A tile is a
20-byte versioned header (`RASTER_TILE_HEADER_BYTES`) followed by a
deflate-6 body: magic `GEL1` + int16 metres for elevation, magic `GCL1`
+ uint8 frozen-legend class for land cover; the header carries version,
tileRow, tileCol, height, width, cellSizeMilliArcSec (30000 = 30") and
the kind's no-data sentinel (`ELEVATION_NO_DATA` = -32768,
`LANDCOVER_NO_DATA` = 0). The per-tile manifests are
`farmandeh/geo-terrain-manifest@1` / `farmandeh/geo-landcover-manifest@1`
with a sha256 per tile; the tile files themselves are untracked (the
manifests are the byte anchors, rebuildable from the pinned register
sources). The frozen 18-class game legend (`LANDCOVER_LEGEND`,
`LANDCOVER_LEGEND_VERSION`) covers the 37-value CCI source universe
exactly (`CCI_LCCS_CLASS_UNIVERSE`); raw source class codes are never
stored.

**Decision and config tables.** `data/geo/districts-source-decision.json`
(`farmandeh/geo-districts-source-decision@1` - the locked districts
source decision), `data/geo/map-config.json`
(`farmandeh/geo-map-config@1` - the single source of every map tuning
value, mirrored as `MAP_CONFIG`), `data/geo/names-disputed.json`
(`farmandeh/geo-names-disputed@1` - the 9-row dispute-note census with
sourced aliases), `data/geo/claims.json`, `data/geo/chokepoints.json`,
`data/geo/source-register.json` (the data licence register,
LA-2026-006/LA-2026-007 with their allowlist levels) and
`data/geo/settlements-source.json`.

**Validation reports.** `data/geo/reports/` holds the machine-checked
build evidence, each with its versioned type:
`provinces-validation.json`
(`farmandeh/geo-provinces-validation@1`),
`borders-validation.json` (`farmandeh/geo-borders-validation@1`),
`settlements-validation.json`
(`farmandeh/geo-settlements-validation@1`),
`hydrography-validation.json`
(`farmandeh/geo-hydrography-validation@1`),
`terrain-validation.json` (`farmandeh/geo-terrain-validation@1`),
`landcover-validation.json` (`farmandeh/geo-landcover-validation@1`),
plus `lod-tiers.json` (`farmandeh/geo-lod-tiers@1`),
`projection-accuracy.json`
(`farmandeh/geo-projection-accuracy@1`) and `diagnostics.json`
(`farmandeh/geo-diagnostics@1` - the fixed-shape report the
`@farmandeh/geotools` member writes: 4,589 provinces, 71 documented
gaps, 10,769 edges / 261 islands).

**Mutable-state payloads (SAV shape).** The territory layers and the
id-mapping ledger serialize as u32-version-prefixed canonical JSON
payloads (`TERRITORY_LAYERS_PAYLOAD_VERSION` = 1,
`MAPPING_LEDGER_PAYLOAD_VERSION` = 1) and register as the SAV chunks
`GEO/territory-layers` and `GEO/id-mapping`
(`buildTerritoryChunkRegistration` / `buildMappingChunkRegistration`);
the decode path never accepts an unparsed half-validated body and the
id-mapping ledger loader enforces the no-resurrection rule.

## 4. Validator and build commands

All commands run from the repo root of the game workspace.

| Command | What it does |
|---|---|
| `node scripts/verify.mjs` | The 6-stage verify chain: type-check, lint, boundary (dependency-cruiser), unit (includes the docs link checker), fast-test (time-budgeted Vitest) and coverage (per-package gate). |
| `node scripts/build-geo-data.mjs` | Deterministic geo data build from the pinned Natural Earth sources (vector records, decisions, reports). |
| `node scripts/build-geo-tiers.mjs` | LOD tier generation over the source geometry (the four zoom-class tiers + the size report). |
| `node scripts/build-geo-rasters.mjs` | The deterministic raster build pipeline (elevation + land-cover tiles, manifests, validation reports); `scripts/build-geo-rasters.py` is the python half of the same pipeline. |
| `node scripts/relock-geo-rasters.mjs` | The raster audit relock: re-validates the legend (18 classes) and both manifests (1,433 tiles each) against the committed tiles - the post-restore sanity gate that must end `ALL AUDITS PASS`. |
| `python3 scripts/make_sample_reference.py` | The INDEPENDENT sample-reference fixture generator (rasterio windowed reads, CCI 3x3 majority recomputed in python) - never reads the committed tiles or the TS sampler. |
| `node packages/tools/geo/...` | The `@farmandeh/geotools` diagnostics member - the fixed-shape `farmandeh/geo-diagnostics@1` report writer; its unit suite proves the CLI writes the same report the generator produces. |

The package's own behavioural lock is its test suite under
`packages/sim-data/geo/tests/` (254+ tests across the suites registered
as TC-0431..TC-0452 in the workbook's test catalog), run by the
fast-test and coverage stages of the verify chain.

## 5. Standard checklist (WBS-008063)

- [x] Purpose section - the package's single responsibility (real-world
      geography data, leaf package, `GEO_API_VERSION = 1` stamp)
- [x] API list complete - the 24-module table above with the census
      **113 public values + 197 public types = 310 public names**,
      derived mechanically from the anchor (0 public functions missing)
- [x] File formats section - the manifest, the four canonical vector
      forms, the raster tile grids (GEL1/GCL1 20-byte header + deflate),
      the decision/config tables, the nine validation reports and the
      SAV-shape payload versions
- [x] Commands section - the verify chain, the three deterministic
      builds, the raster audit relock, the independent reference
      generator and the geotools diagnostics member
- [x] Design rationale stays in `docs/spec/GEO.md` (this page documents
      what IS in the repository, not why it was designed so)
- [x] All backticked repo paths resolve - the docs link checker
      (`scripts/check-docs-links.mjs`, part of the verify unit stage)
      runs green over this page
