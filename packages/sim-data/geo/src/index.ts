/**
 * @farmandeh/geo — public anchor (P05 waves 1-2).
 *
 * The geo data package exposes exactly five public groups (ADR-0002
 * amendment 2026-12-28; owner GEO):
 *
 *  - MEASUREMENT — geodesic distance (inverse Vincenty) and authalic
 *    equal-area polygon area on the WGS84 ellipsoid, every result carrying
 *    its unit and method label (WBS-008035, GEO#coordinate-systems).
 *  - DERIVATION — per-province derived attributes (area, area-weighted
 *    centroid, antimeridian-aware bbox) computed from source geometry
 *    (WBS-008051, rule D4: computed only, never eyeballed).
 *  - IDENTITY — the frozen stable-ID format (ASM-GEO-02, frozen by
 *    WBS-008017): per-namespace monotonic uint32 counters with permanent
 *    retirement gravestones (GEO.007 never-recycle) and the append-only
 *    mapping-record writer of the split/merge/transfer lifecycle ledger.
 *  - TOPOLOGY — the geometry topology validator (WBS-008018): ring
 *    closure, ring degeneracy, self-intersection and the coverage checks
 *    (identical-edge multiplicity, proper crossings, containment, gaps)
 *    with a typed, canonically ordered issue list.
 *  - ADJACENCY — the province adjacency graph from shared borders
 *    (WBS-008021): ID-ordered neighbour lists, symmetry validation,
 *    island report and the single-encloser encirclement records.
 *  - SIMPLIFICATION — shared-edge-preserving geometry simplification
 *    (WBS-008019): rings decomposed into junction-to-junction arcs on
 *    the topology edge identity, each arc simplified once (iterative
 *    Douglas-Peucker in a per-arc locally-metric plane) and reused by
 *    every referencing ring, plus the independent shared-edge integrity
 *    verifier of the acceptance property.
 *  - LOD — the four zoom-class geometry tiers and the deterministic
 *    tier selector (WBS-008020): proposed per-tier tolerances, the pure
 *    continuous-zoom selector over [0, 22] with typed refusals, tier
 *    generation over a source feature list and the tier size report
 *    in decimal MB.
 *  - SPATIAL INDEX — the uniform-grid province index (WBS-008050):
 *    point-in-province queries with the smallest-id shared-border
 *    tie-break and bounding-box intersection queries, every output
 *    ID-ordered; the antimeridian frame rules of the grid cover are
 *    documented in the module header.
 *  - SETTLEMENT — the GEO.043 settlement record model and validator
 *    (WBS-008049): point-or-footprint geometry (exactly one), the
 *    exactly-one-parent rule with typed refusals for 0/2+ candidates,
 *    mandatory footprint bounding boxes, the POP/URB field-ownership
 *    guard and the monotonic-id batch invariant.
 *  - BORDERS — the country border polygons by dissolve (WBS-008027):
 *    shared-edge cancellation over the topology edge identity, angular
 *    face stitching with RFC 7946 winding normalisation, the gap-repair
 *    work-list ledger (every flagged sliver classified by its empty side
 *    with evidence — water is never fabricated over) and the GEO.017
 *    shared-border consistency check against the province-level border
 *    edge set.
 *  - CLAIMS — the claim/status marker table of the audited source
 *    (WBS-008027): the iso-tilde and dispute-note markers with verbatim
 *    notes, the note-value census for review and the per-row source
 *    acceptance audit.
 *  - GRAPH QUERY — neighbour lookup and hop distance over the adjacency
 *    graph (WBS-008052): ascending neighbour lists by province id, the
 *    unweighted shortest-path hop count and the lexicographically
 *    smallest shortest path (ID-ordered tie-breaking); structural
 *    breaches (duplicates, unknown neighbours, self-loops, asymmetry)
 *    are typed refusals, ordering is normalised.
 *  - HYDRO VALIDATION — the chokepoint on-water and coastline-closure
 *    validator (WBS-008056): strait positions outside all land provinces
 *    within a documented shore tolerance (the WBS-008050 index decides
 *    containment; canals are exempt by rule and census-counted), and the
 *    closed-mark-vs-geometry coastline closure check with typed errors.
 *  - LOADER ERRORS — strict typed loaders for the committed province,
 *    border and claims records (WBS-008040): every rejection names the
 *    record id and the broken rule; batches are all-or-nothing so a
 *    malformed record can never load silently.
 *  - TERRITORY LAYERS — the per-province legal/control/claims layer
 *    references (WBS-008026): three independent fields by stable country
 *    id with field-presence, id-domain and known-id gates, duplicate-free
 *    ascending claimant sets and a zero-field-loss round-trip contract.
 *  - SCHEMA — the frozen, versioned GEO record schema (WBS-008055):
 *    the consolidated document over the province / settlement / border
 *    record shapes (one version field each, 0 untyped fields), its
 *    structural self-check and the uniform per-record validator with the
 *    version and kind gates (GEO-SCHEMA-*); PLUS the signed-off schema
 *    CONTRACT (WBS-008064): every record type's validator + serializer
 *    status (3 of 3 ready, 0 open schema items) behind the machine check
 *    checkSchemaContract — the anchor that opens the schema to other
 *    domains, adding no new behaviour.
 *  - SERIALIZE — the byte-stable payload serializer of the mutable geo
 *    state (WBS-008039): the territory layers and the id-mapping ledger
 *    as u32-version-prefixed canonical JSON payloads, the typed decode
 *    refusals (GEO-SER-*) and the structurally SAV-compatible chunk
 *    registrations (the composition hooks of the WBS-008062 round-trip).
 *  - SAMPLING — the elevation/land-cover sampling query (WBS-008053,
 *    P05 wave 9): point queries over the committed terrain/land-cover
 *    tiles (explicit unknowns with reasons — never silent nulls; typed
 *    out-of-grid refusals) and per-province mean/min/max elevation plus
 *    land-cover class shares over exactly the cell centres inside the
 *    province polygon (even-odd scanline, the raster build's own rule).
 *  - API — the published query + map-event API contract (WBS-008065,
 *    P05 wave 17): the frozen GEO_QUERY_API_ENTRIES publication record
 *    (8 typed entries, 0 untyped — checkQueryApiEntries is the machine
 *    check) and the thin provinceById lookup (miss-as-answer, typed
 *    bad-id refusals). The #api spec anchor (docs/spec/GEO.md) is the
 *    human-readable mirror; the 30-case contract suite locks it at the
 *    composition edge (apps/desktop/tests).
 *
 * Version stamp: GEO_API_VERSION=1. Adding exports is backward compatible;
 * changing a published shape bumps this version and is recorded in the
 * workbook ledger. The package is a LEAF: it imports no workspace package
 * and no external dependency.
 */
import {
  authalicLatitude,
  authalicPolygonAreaKm2,
  vincentyDistanceKm,
  WGS84_AUTHALIC_RADIUS_M,
  WGS84_FLATTENING,
  WGS84_INVERSE_FLATTENING,
  WGS84_SEMI_MAJOR_M,
  WGS84_SEMI_MINOR_M,
  type GeoJsonMultiPolygon,
  type GeoJsonPolygon,
  type GeoJsonPolygonGeometry,
  type LonLat,
  type MeasureError,
  type MeasureResult,
} from "./measure.ts";
import { deriveProvinceAttributes, type DerivedProvinceAttributes, type DeriveResult } from "./derive.ts";
import {
  COUNTRY_ISO_MAX,
  COUNTRY_RESERVED_BASE,
  IdAllocator,
  MappingRecordWriter,
  MAX_ID,
  MIN_ID,
  SHARE_WEIGHT_SUM_TOLERANCE,
  checkMappingConsistency,
  formatStableId,
  parseStableId,
  type IdAllocatorState,
  type IdError,
  type IdNamespace,
  type IdResult,
  type MappingError,
  type MappingEventType,
  type MappingRecord,
  type MappingRecordInput,
  type MappingResult,
} from "./ids.ts";
import {
  DEFAULT_VERTEX_TOLERANCE_DEG,
  validateFeatureRings,
  validateTopology,
  type TopologyErrorCode,
  type TopologyFeature,
  type TopologyIssue,
  type TopologyOptions,
  type TopologyReport,
} from "./topology.ts";
import {
  buildAdjacencyGraph,
  type AdjacencyError,
  type AdjacencyFeature,
  type AdjacencyGraph,
  type AdjacencyNode,
  type AdjacencyOptions,
  type AdjacencyReport,
  type AdjacencyResult,
} from "./adjacency.ts";
import {
  KM_PER_DEGREE_LATITUDE,
  simplifyFeatures,
  verifySharedEdgeIntegrity,
  type SharedEdgeIntegrityReport,
  type SimplifyError,
  type SimplifyErrorCode,
  type SimplifyFeature,
  type SimplifyOptions,
  type SimplifyResult,
  type SimplifyStats,
} from "./simplify.ts";
import {
  buildTierJson,
  generateLodTiers,
  lodTierNameOfClass,
  lodZoomClassOfZoom,
  selectLodTier,
  utf8ByteLength,
  LOD_TIER_BY_CLASS,
  LOD_TIER_TOLERANCES_KM,
  LOD_ZOOM_CLASS_BOUNDARIES,
  LOD_ZOOM_MAX,
  LOD_ZOOM_MIN,
  type LodClassResult,
  type LodError,
  type LodErrorCode,
  type LodGenerationOptions,
  type LodGenerationResult,
  type LodTier,
  type LodTierName,
  type LodTierResult,
  type LodTierSizeRow,
  type LodZoomClass,
} from "./lod.ts";
import {
  buildSpatialIndex,
  DEFAULT_SPATIAL_CELL_SIZE_DEG,
  LAT_DOMAIN,
  LON_DOMAIN,
  type SpatialBboxResult,
  type SpatialIndex,
  type SpatialIndexError,
  type SpatialIndexFeature,
  type SpatialIndexOptions,
  type SpatialIndexReport,
  type SpatialIndexResult,
  type SpatialPointResult,
} from "./spatial-index.ts";
import {
  SETTLEMENT_CLASSES,
  validateSettlementBatch,
  validateSettlementRecord,
  type SettlementClass,
  type SettlementError,
  type SettlementFlags,
  type SettlementFlagsInput,
  type SettlementFootprintInput,
  type SettlementGeometry,
  type SettlementPointInput,
  type SettlementRecord,
  type SettlementRecordInput,
  type SettlementValidationOptions,
  type SettlementValidationResult,
  type SettlementBatchResult,
} from "./settlement.ts";
import {
  collectIntercountryBorderEdges,
  dissolveProvincesByCountry,
  POCKET_SLIVER_MAX_KM2,
  validateBorderDataset,
  validateSharedBorders,
  type BorderDatasetReport,
  type BorderProvinceFeature,
  type BorderSourceRecord,
  type CountryBorderDatasetFeature,
  type CountryBorderFeature,
  type CountryGeometry,
  type DissolveError,
  type DissolveErrorCode,
  type DissolveOptions,
  type DissolveResult,
  type DissolveStats,
  type ExcludedCountryRow,
  type GapDispositionRow,
  type SharedBorderFeature,
  type SharedBorderReport,
} from "./borders.ts";
import {
  deriveClaimMarkers,
  DISPUTE_NOTE_VALUES,
  validateClaimsTable,
  type ClaimDerivationError,
  type ClaimDerivationOptions,
  type ClaimDerivationResult,
  type ClaimMarker,
  type ClaimRow,
  type ClaimSourceFeature,
  type ClaimsTableReport,
} from "./claims.ts";
import {
  buildGraphQueryIndex,
  type GraphQueryError,
  type GraphQueryErrorCode,
  type GraphQueryIndex,
  type GraphQueryIndexReport,
  type GraphQueryIndexResult,
  type HopPathResult,
  type HopResult,
  type NeighbourResult,
} from "./graph-query.ts";
import {
  validateHydrography,
  type HydroChokepointRecord,
  type HydroCoastlineRecord,
  type HydroCensus,
  type HydroErrorCode,
  type HydroIssue,
  type HydroLandProvince,
  type HydroValidationOptions,
  type HydroValidationReport,
} from "./hydro-validate.ts";
import {
  loadBorderRecords,
  loadClaimRecords,
  loadProvinceRecords,
  validateBorderRecord,
  validateClaimRecord,
  validateProvinceRecord,
  type BorderRecord,
  type ClaimTableRecord,
  type LoaderBatchResult,
  type LoaderError,
  type LoaderErrorCode,
  type LoaderSingleResult,
  type ProvinceRecord,
} from "./loader-errors.ts";
import {
  roundTripTerritoryRecord,
  serializeTerritoryRecord,
  validateTerritoryBatch,
  validateTerritoryLayers,
  type TerritoryBatchResult,
  type TerritoryError,
  type TerritoryErrorCode,
  type TerritoryLayerInput,
  type TerritoryLayerRecord,
  type TerritoryValidationOptions,
  type TerritoryValidationResult,
} from "./territory-layers.ts";
import {
  BORDER_RECORD_VERSION,
  GEO_RECORD_KINDS,
  GEO_RECORD_SCHEMA,
  GEO_SCHEMA_CONTRACT,
  GEO_SCHEMA_VERSION,
  PROVINCE_RECORD_VERSION,
  SETTLEMENT_RECORD_VERSION,
  checkSchemaContract,
  checkSchemaDocument,
  recordVersionOf,
  validateGeoRecord,
  type GeoRecordKind,
  type GeoRecordSchema,
  type GeoSchemaContract,
  type GeoSchemaDocument,
  type GeoSchemaError,
  type GeoSchemaErrorCode,
  type GeoSchemaField,
  type GeoSchemaValidationOptions,
  type GeoValidatedRecord,
  type SchemaContractMutableStateEntry,
  type SchemaContractRecordType,
  type SchemaContractSerializerEntry,
  type SchemaContractStatus,
  type SchemaContractValidatorEntry,
  type SchemaPrimitive,
  type SchemaType,
} from "./schema.ts";
import {
  GEO_QUERY_API_ENTRIES,
  GEO_QUERY_API_VERSION,
  checkQueryApiEntries,
  provinceById,
  type GeoApiError,
  type GeoApiErrorCode,
  type ProvinceByIdResult,
  type QueryApiEntry,
} from "./api.ts";
import {
  GEO_MAPPING_CHUNK_ID,
  GEO_TERRITORY_CHUNK_ID,
  MAPPING_LEDGER_PAYLOAD_VERSION,
  TERRITORY_LAYERS_PAYLOAD_VERSION,
  buildMappingChunkRegistration,
  buildTerritoryChunkRegistration,
  deserializeMappingLedger,
  deserializeTerritoryLayers,
  serializeMappingLedger,
  serializeTerritoryLayers,
  type GeoChunkRegistration,
  type MappingChunkSink,
  type MappingChunkSource,
  type MappingLedgerState,
  type SerializeError,
  type SerializeErrorCode,
  type SerializeResult,
  type TerritoryChunkSink,
  type TerritoryChunkSource,
} from "./serialize.ts";
// P05 wave 8 (WBS-008024/008025/WBS-008028)
import {
  CCI_LCCS_CLASS_UNIVERSE,
  ELEVATION_NO_DATA,
  LANDCOVER_COLOUR_TOKENS,
  LANDCOVER_LEGEND,
  LANDCOVER_LEGEND_VERSION,
  LANDCOVER_NO_DATA,
  RASTER_TILE_GRID,
  RASTER_TILE_HEADER_BYTES,
  decodeRasterTileHeader,
  inflateElevationTile,
  inflateLandCoverTile,
  validateLandCoverLegendFile,
  validateRasterManifest,
  type LandCoverClass,
  type LandCoverLegendAudit,
  type RasterErrorCode,
  type RasterManifestAudit,
  type RasterManifestTileRow,
  type RasterTile,
  type RasterTileHeader,
} from "./raster-records.ts";
import { deriveDisputedNames, validateNamesTable, type DisputedNameRow, type DisputedNameSourceFeature, type DisputedNamesError, type DisputedNamesOptions, type DisputedNamesResult, type DisputedNamesTable, type NameAlias, type NamesTableReport } from "./names.ts";
import {
  createRasterSampling,
  type ElevationSample,
  type LandCoverClassRef,
  type LandCoverSample,
  type LandCoverShare,
  type PointSample,
  type ProvinceAggregateInput,
  type ProvinceElevationStats,
  type ProvinceRasterAggregate,
  type RasterSampling,
  type RasterSamplingInputs,
  type RasterTileReader,
  type SampleError,
  type SampleErrorCode,
} from "./sample.ts";
import {
  buildCandidateGrid,
  CANDIDATE_GRID_SPACING_KM,
  generateCandidateCells,
  type CandidateCell,
  type CandidateGrid,
  type CandidateGridCellsResult,
  type CandidateGridError,
  type CandidateGridErrorCode,
  type CandidateGridOptions,
  type CandidateGridQuery,
  type CandidateGridResult,
} from "./candidate-grid.ts";
import {
  DISTRICTS_SOURCE_DECISION,
  validateDistrictsDecision,
  type DistrictsDecisionIssue,
  type DistrictsDecisionReport,
  type DistrictsSourceBaseline,
  type DistrictsSourceCandidate,
  type DistrictsSourceClass,
  type DistrictsSourceDecision,
  type DistrictsSourceVerdict,
} from "./districts-decision.ts";
import {
  MAP_CONFIG,
  validateMapConfig,
  type MapConfig,
  type MapConfigIssue,
  type MapConfigParameter,
  type MapConfigReport,
  type MapConfigSimplification,
  type MapConfigUnit,
  type MapConfigZoom,
} from "./map-config.ts";

export const GEO_API_VERSION = 1;

// ---- measurement group (WBS-008035) ------------------------------------
export {
  authalicLatitude,
  authalicPolygonAreaKm2,
  vincentyDistanceKm,
  WGS84_AUTHALIC_RADIUS_M,
  WGS84_FLATTENING,
  WGS84_INVERSE_FLATTENING,
  WGS84_SEMI_MAJOR_M,
  WGS84_SEMI_MINOR_M,
};
export type { GeoJsonMultiPolygon, GeoJsonPolygon, GeoJsonPolygonGeometry, LonLat, MeasureError, MeasureResult };

// ---- derivation group (WBS-008051) --------------------------------------
export { deriveProvinceAttributes };
export type { DerivedProvinceAttributes, DeriveResult };

// ---- identity group (WBS-008017) -----------------------------------------
export {
  COUNTRY_ISO_MAX,
  COUNTRY_RESERVED_BASE,
  IdAllocator,
  MappingRecordWriter,
  MAX_ID,
  MIN_ID,
  SHARE_WEIGHT_SUM_TOLERANCE,
  checkMappingConsistency,
  formatStableId,
  parseStableId,
};
export type {
  IdAllocatorState,
  IdError,
  IdNamespace,
  IdResult,
  MappingError,
  MappingEventType,
  MappingRecord,
  MappingRecordInput,
  MappingResult,
};

// ---- topology group (WBS-008018) -----------------------------------------
export { DEFAULT_VERTEX_TOLERANCE_DEG, validateFeatureRings, validateTopology };
export type { TopologyErrorCode, TopologyFeature, TopologyIssue, TopologyOptions, TopologyReport };

// ---- adjacency group (WBS-008021) ----------------------------------------
export { buildAdjacencyGraph };
export type {
  AdjacencyError,
  AdjacencyFeature,
  AdjacencyGraph,
  AdjacencyNode,
  AdjacencyOptions,
  AdjacencyReport,
  AdjacencyResult,
};

// ---- simplification group (WBS-008019) ------------------------------------
export { KM_PER_DEGREE_LATITUDE, simplifyFeatures, verifySharedEdgeIntegrity };
export type {
  SharedEdgeIntegrityReport,
  SimplifyError,
  SimplifyErrorCode,
  SimplifyFeature,
  SimplifyOptions,
  SimplifyResult,
  SimplifyStats,
};

// ---- lod group (WBS-008020) ------------------------------------------------
export {
  buildTierJson,
  generateLodTiers,
  lodTierNameOfClass,
  lodZoomClassOfZoom,
  selectLodTier,
  utf8ByteLength,
  LOD_TIER_BY_CLASS,
  LOD_TIER_TOLERANCES_KM,
  LOD_ZOOM_CLASS_BOUNDARIES,
  LOD_ZOOM_MAX,
  LOD_ZOOM_MIN,
};
export type {
  LodClassResult,
  LodError,
  LodErrorCode,
  LodGenerationOptions,
  LodGenerationResult,
  LodTier,
  LodTierName,
  LodTierResult,
  LodTierSizeRow,
  LodZoomClass,
};

// ---- spatial-index group (WBS-008050) --------------------------------------
export { buildSpatialIndex, DEFAULT_SPATIAL_CELL_SIZE_DEG, LAT_DOMAIN, LON_DOMAIN };
export type {
  SpatialBboxResult,
  SpatialIndex,
  SpatialIndexError,
  SpatialIndexFeature,
  SpatialIndexOptions,
  SpatialIndexReport,
  SpatialIndexResult,
  SpatialPointResult,
};

// ---- settlement group (WBS-008049) -----------------------------------------
export { SETTLEMENT_CLASSES, validateSettlementBatch, validateSettlementRecord };
export type {
  SettlementClass,
  SettlementError,
  SettlementFlags,
  SettlementFlagsInput,
  SettlementFootprintInput,
  SettlementGeometry,
  SettlementPointInput,
  SettlementRecord,
  SettlementRecordInput,
  SettlementValidationOptions,
  SettlementValidationResult,
  SettlementBatchResult,
};

// ---- borders group (WBS-008027) ---------------------------------------------
export { collectIntercountryBorderEdges, dissolveProvincesByCountry, POCKET_SLIVER_MAX_KM2, validateBorderDataset, validateSharedBorders };
export type {
  BorderDatasetReport,
  BorderProvinceFeature,
  BorderSourceRecord,
  CountryBorderDatasetFeature,
  CountryBorderFeature,
  CountryGeometry,
  DissolveError,
  DissolveErrorCode,
  DissolveOptions,
  DissolveResult,
  DissolveStats,
  ExcludedCountryRow,
  GapDispositionRow,
  SharedBorderFeature,
  SharedBorderReport,
};

// ---- claims group (WBS-008027) ----------------------------------------------
export { deriveClaimMarkers, DISPUTE_NOTE_VALUES, validateClaimsTable };
export type {
  ClaimDerivationError,
  ClaimDerivationOptions,
  ClaimDerivationResult,
  ClaimMarker,
  ClaimRow,
  ClaimSourceFeature,
  ClaimsTableReport,
};

// ---- graph-query group (WBS-008052) ------------------------------------------
export { buildGraphQueryIndex };
export type {
  GraphQueryError,
  GraphQueryErrorCode,
  GraphQueryIndex,
  GraphQueryIndexReport,
  GraphQueryIndexResult,
  HopPathResult,
  HopResult,
  NeighbourResult,
};

// ---- hydro-validation group (WBS-008056) --------------------------------------
export { validateHydrography };
export type {
  HydroChokepointRecord,
  HydroCoastlineRecord,
  HydroCensus,
  HydroErrorCode,
  HydroIssue,
  HydroLandProvince,
  HydroValidationOptions,
  HydroValidationReport,
};

// ---- loader-errors group (WBS-008040) -----------------------------------------
export {
  loadBorderRecords,
  loadClaimRecords,
  loadProvinceRecords,
  validateBorderRecord,
  validateClaimRecord,
  validateProvinceRecord,
};
export type {
  BorderRecord,
  ClaimTableRecord,
  LoaderBatchResult,
  LoaderError,
  LoaderErrorCode,
  LoaderSingleResult,
  ProvinceRecord,
};

// ---- territory-layers group (WBS-008026) ---------------------------------------
export { roundTripTerritoryRecord, serializeTerritoryRecord, validateTerritoryBatch, validateTerritoryLayers };
export type {
  TerritoryBatchResult,
  TerritoryError,
  TerritoryErrorCode,
  TerritoryLayerInput,
  TerritoryLayerRecord,
  TerritoryValidationOptions,
  TerritoryValidationResult,
};

// ---- schema group (WBS-008055 + the WBS-008064 contract anchor) -------------------
export {
  BORDER_RECORD_VERSION,
  GEO_RECORD_KINDS,
  GEO_RECORD_SCHEMA,
  GEO_SCHEMA_CONTRACT,
  GEO_SCHEMA_VERSION,
  PROVINCE_RECORD_VERSION,
  SETTLEMENT_RECORD_VERSION,
  checkSchemaContract,
  checkSchemaDocument,
  recordVersionOf,
  validateGeoRecord,
};
export type {
  GeoRecordKind,
  GeoRecordSchema,
  GeoSchemaContract,
  GeoSchemaDocument,
  GeoSchemaError,
  GeoSchemaErrorCode,
  GeoSchemaField,
  GeoSchemaValidationOptions,
  GeoValidatedRecord,
  SchemaContractMutableStateEntry,
  SchemaContractRecordType,
  SchemaContractSerializerEntry,
  SchemaContractStatus,
  SchemaContractValidatorEntry,
  SchemaPrimitive,
  SchemaType,
};

// ---- api group (WBS-008065, the published query + event API anchor) --------------
export {
  GEO_QUERY_API_ENTRIES,
  GEO_QUERY_API_VERSION,
  checkQueryApiEntries,
  provinceById,
};
export type {
  GeoApiError,
  GeoApiErrorCode,
  ProvinceByIdResult,
  QueryApiEntry,
};

// ---- serialize group (WBS-008039) ------------------------------------------------
export {
  GEO_MAPPING_CHUNK_ID,
  GEO_TERRITORY_CHUNK_ID,
  MAPPING_LEDGER_PAYLOAD_VERSION,
  TERRITORY_LAYERS_PAYLOAD_VERSION,
  buildMappingChunkRegistration,
  buildTerritoryChunkRegistration,
  deserializeMappingLedger,
  deserializeTerritoryLayers,
  serializeMappingLedger,
  serializeTerritoryLayers,
};
export type {
  GeoChunkRegistration,
  MappingChunkSink,
  MappingChunkSource,
  MappingLedgerState,
  SerializeError,
  SerializeErrorCode,
  SerializeResult,
  TerritoryChunkSink,
  TerritoryChunkSource,
};

// ---- raster records group (WBS-008024/WBS-008025, P05 wave 8) --------------------
export {
  CCI_LCCS_CLASS_UNIVERSE,
  ELEVATION_NO_DATA,
  LANDCOVER_COLOUR_TOKENS,
  LANDCOVER_LEGEND,
  LANDCOVER_LEGEND_VERSION,
  LANDCOVER_NO_DATA,
  RASTER_TILE_GRID,
  RASTER_TILE_HEADER_BYTES,
  decodeRasterTileHeader,
  inflateElevationTile,
  inflateLandCoverTile,
  validateLandCoverLegendFile,
  validateRasterManifest,
};
export type {
  LandCoverClass,
  LandCoverLegendAudit,
  RasterErrorCode,
  RasterManifestAudit,
  RasterManifestTileRow,
  RasterTile,
  RasterTileHeader,
};

// ---- disputed names group (WBS-008028, P05 wave 8) --------------------------------
export { deriveDisputedNames, validateNamesTable };
export type {
  DisputedNameRow,
  DisputedNameSourceFeature,
  DisputedNamesError,
  DisputedNamesOptions,
  DisputedNamesResult,
  DisputedNamesTable,
  NameAlias,
  NamesTableReport,
};

// ---- sampling group (WBS-008053, P05 wave 9) --------------------------------------
export { createRasterSampling };
export type {
  ElevationSample,
  LandCoverClassRef,
  LandCoverSample,
  LandCoverShare,
  PointSample,
  ProvinceAggregateInput,
  ProvinceElevationStats,
  ProvinceRasterAggregate,
  RasterSampling,
  RasterSamplingInputs,
  RasterTileReader,
  SampleError,
  SampleErrorCode,
};

// ---- candidate grid (WBS-008029, P05 wave 9) --------------------------------------
export { buildCandidateGrid, CANDIDATE_GRID_SPACING_KM, generateCandidateCells };
export type {
  CandidateCell,
  CandidateGrid,
  CandidateGridCellsResult,
  CandidateGridError,
  CandidateGridErrorCode,
  CandidateGridOptions,
  CandidateGridQuery,
  CandidateGridResult,
};

// ---- districts source decision (WBS-008054, P05 wave 9) ---------------------------
export { DISTRICTS_SOURCE_DECISION, validateDistrictsDecision };
export type {
  DistrictsDecisionIssue,
  DistrictsDecisionReport,
  DistrictsSourceBaseline,
  DistrictsSourceCandidate,
  DistrictsSourceClass,
  DistrictsSourceDecision,
  DistrictsSourceVerdict,
};

// ---- map tuning parameter file (WBS-008034, P05 wave 11) --------------------------
export { MAP_CONFIG, validateMapConfig };
export type {
  MapConfig,
  MapConfigIssue,
  MapConfigParameter,
  MapConfigReport,
  MapConfigSimplification,
  MapConfigUnit,
  MapConfigZoom,
};
