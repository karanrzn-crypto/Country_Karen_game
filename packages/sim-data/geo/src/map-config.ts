/**
 * map-config.ts — the single map tuning parameter table (WBS-008034, P05
 * wave 11).
 *
 * WHAT THIS MODULE IS. The one committed source of every map tuning
 * parameter: zoom thresholds, simplification tolerances, the candidate-grid
 * spacing, the tile-cache cap, the picking tolerances and the layer-registry
 * limits — each with its UNIT and its PROPOSED value. Until P28 re-measures
 * them from frame time, these proposed values are the ones the whole tree
 * runs on; after P28 they are re-tuned by editing THIS TABLE (and the
 * committed JSON), never by editing consumers.
 *
 * The committed artifact data/geo/map-config.json is the EXACT
 * serialization of the MAP_CONFIG constant below (the single source of
 * truth; JSON.stringify(MAP_CONFIG, null, 1) + "\n" must be byte-equal to
 * the committed file — locked by the TC-0445 suite).
 *
 * CONSUMPTION MODEL (the package boundary, MONO-E01..E138):
 *  - the sim-data/geo package is the data owner and imports MAP_CONFIG
 *    directly (lod.ts derives its zoom domain, class boundaries and tier
 *    tolerances; candidate-grid.ts derives the lattice spacing);
 *  - the render-map package may NOT depend on sim-data (boundary matrix:
 *    render-map -> contracts only), so its modules take every tuning value
 *    as a REQUIRED constructor option (tile-cache maxEntries; layer
 *    registry symbolSetLimit + z-index band) and NEVER default one — the
 *    adapter (WBS-008057) reads this committed file at init and injects;
 *    the picking tolerances were already per-query options (GEO.013);
 *  - consequence, locked by the parameter audit: ZERO tuning values are
 *    hard-coded in consumer source — the literals live here and nowhere
 *    else.
 *
 * WHAT THIS MODULE IS NOT. It is not a policy file — only numbers with
 * units; rules, styles and colours are not parameters and never come here
 * (the unknown-key guard refuses them). It never reads the filesystem (the
 * JSON file is the serialization OF this constant, verified byte-equal by
 * the suite, not an input the module loads) and never decides anything at
 * runtime — consumers read values, the validator only CHECKS shape.
 *
 * Determinism: frozen data — no clock, no entropy, fixed key order
 * (LINT-DET-DATE/RAND/ORDER). The validator is pure, never throws, and
 * lists every issue it finds.
 */

// ---- public types -------------------------------------------------------------

/** The canonical units of the map tuning parameters (closed set). */
export type MapConfigUnit = "zoom-level" | "km" | "px" | "entries" | "symbols" | "z-band";

/** One tuning parameter: its proposed value and its unit. */
export interface MapConfigParameter {
  /** the PROPOSED value (P28 re-measures from frame time) */
  value: number;
  /** the canonical unit of this parameter */
  unit: MapConfigUnit;
}

/** The continuous-zoom domain and the four GEO zoom-class thresholds. */
export interface MapConfigZoom {
  /** inclusive lower end of the zoom domain */
  min: MapConfigParameter;
  /** inclusive upper end of the zoom domain */
  max: MapConfigParameter;
  /** exclusive upper zoom of the three lower classes (the 4th extends to max) */
  classBoundaries: {
    worldMaxExclusive: MapConfigParameter;
    regionalMaxExclusive: MapConfigParameter;
    provinceMaxExclusive: MapConfigParameter;
  };
}

/** Douglas-Peucker tolerance per LOD tier (spec GEO#zoom-transitions). */
export interface MapConfigSimplification {
  toleranceKm: {
    world: MapConfigParameter;
    regional: MapConfigParameter;
    province: MapConfigParameter;
    city: MapConfigParameter;
  };
}

export interface MapConfig {
  type: "farmandeh/geo-map-config@1";
  zoom: MapConfigZoom;
  simplification: MapConfigSimplification;
  candidateGrid: { spacingKm: MapConfigParameter };
  tileCache: { maxEntries: MapConfigParameter };
  picking: { dynamicSymbolPx: MapConfigParameter; citySymbolPx: MapConfigParameter };
  layerRegistry: {
    symbolSetLimit: MapConfigParameter;
    zIndexMin: MapConfigParameter;
    zIndexMax: MapConfigParameter;
  };
}

export interface MapConfigIssue {
  check: string;
  message: string;
}

export interface MapConfigReport {
  pass: boolean;
  /** how many parameters the census found (unit + value each) */
  parameterCount: number;
  issues: MapConfigIssue[];
}

// ---- the frozen parameter table (single source of truth) ------------------------

export const MAP_CONFIG: MapConfig = {
  type: "farmandeh/geo-map-config@1",
  zoom: {
    min: { value: 0, unit: "zoom-level" },
    max: { value: 22, unit: "zoom-level" },
    classBoundaries: {
      worldMaxExclusive: { value: 5, unit: "zoom-level" },
      regionalMaxExclusive: { value: 8, unit: "zoom-level" },
      provinceMaxExclusive: { value: 11, unit: "zoom-level" },
    },
  },
  simplification: {
    toleranceKm: {
      world: { value: 10, unit: "km" },
      regional: { value: 5, unit: "km" },
      province: { value: 2, unit: "km" },
      city: { value: 0.5, unit: "km" },
    },
  },
  candidateGrid: {
    spacingKm: { value: 5, unit: "km" },
  },
  tileCache: {
    maxEntries: { value: 2048, unit: "entries" },
  },
  picking: {
    dynamicSymbolPx: { value: 12, unit: "px" },
    citySymbolPx: { value: 8, unit: "px" },
  },
  layerRegistry: {
    symbolSetLimit: { value: 2000, unit: "symbols" },
    zIndexMin: { value: 0, unit: "z-band" },
    zIndexMax: { value: 23, unit: "z-band" },
  },
};

// ---- the structural validator ---------------------------------------------------

const UNITS: readonly MapConfigUnit[] = ["zoom-level", "km", "px", "entries", "symbols", "z-band"];
/** canonical report order for the parameter census (no Set iteration — LINT-DET-ORDER) */
const CANONICAL_UNITS = ["zoom-level", "km", "px", "entries", "symbols", "z-band"];
const ALLOWED_TOP_LEVEL_KEYS = ["type", "zoom", "simplification", "candidateGrid", "tileCache", "picking", "layerRegistry"];

function checkParameter(
  issues: MapConfigIssue[],
  path: string,
  node: unknown,
): number {
  const record = (node ?? {}) as Partial<MapConfigParameter> & Record<string, unknown>;
  if (typeof record.value !== "number" || !Number.isFinite(record.value)) {
    issues.push({ check: "parameter-value", message: `${path}.value must be a finite number, got ${String(record.value)}` });
  }
  if (typeof record.unit !== "string" || !(UNITS as readonly string[]).includes(record.unit)) {
    issues.push({ check: "parameter-unit", message: `${path}.unit must be one of ${CANONICAL_UNITS.join("/")}, got ${String(record.unit)}` });
  }
  return typeof record.value === "number" && Number.isFinite(record.value) ? 1 : 0;
}

/**
 * Structural + semantic validation of a map-config document. Checks every
 * parameter for a finite value and a canonical unit (the census), the zoom
 * band arithmetic (min < boundaries strictly ascending < max), the
 * positivity of tolerances/spacings/caps and the z-index band order — and
 * refuses unknown keys (this file is numbers only, never policy). Pure: no
 * filesystem, never throws; the report lists every issue it found.
 */
export function validateMapConfig(doc: unknown): MapConfigReport {
  const issues: MapConfigIssue[] = [];
  const record = (doc ?? {}) as Partial<MapConfig> & Record<string, unknown>;
  let parameterCount = 0;

  if (record.type !== "farmandeh/geo-map-config@1") {
    issues.push({ check: "type", message: "type must be farmandeh/geo-map-config@1" });
  }
  for (const key of Object.keys(record)) {
    if (!ALLOWED_TOP_LEVEL_KEYS.includes(key)) {
      issues.push({ check: "no-policy", message: `unknown top-level key "${key}" — the config carries tuning numbers only, never rules or styles` });
    }
  }

  const zoom = (record.zoom ?? {}) as Partial<MapConfigZoom>;
  parameterCount += checkParameter(issues, "zoom.min", zoom.min);
  parameterCount += checkParameter(issues, "zoom.max", zoom.max);
  const boundaries = (zoom.classBoundaries ?? {}) as Partial<MapConfigZoom["classBoundaries"]>;
  parameterCount += checkParameter(issues, "zoom.classBoundaries.worldMaxExclusive", boundaries.worldMaxExclusive);
  parameterCount += checkParameter(issues, "zoom.classBoundaries.regionalMaxExclusive", boundaries.regionalMaxExclusive);
  parameterCount += checkParameter(issues, "zoom.classBoundaries.provinceMaxExclusive", boundaries.provinceMaxExclusive);

  const zoomMin = (zoom.min as Partial<MapConfigParameter>)?.value;
  const zoomMax = (zoom.max as Partial<MapConfigParameter>)?.value;
  const bWorld = (boundaries.worldMaxExclusive as Partial<MapConfigParameter>)?.value;
  const bRegional = (boundaries.regionalMaxExclusive as Partial<MapConfigParameter>)?.value;
  const bProvince = (boundaries.provinceMaxExclusive as Partial<MapConfigParameter>)?.value;
  if (
    typeof zoomMin === "number" && typeof zoomMax === "number"
    && typeof bWorld === "number" && typeof bRegional === "number" && typeof bProvince === "number"
  ) {
    if (!(zoomMin < bWorld && bWorld < bRegional && bRegional < bProvince && bProvince < zoomMax)) {
      issues.push({
        check: "zoom-band",
        message: `zoom thresholds must be strictly ascending inside the domain: ${zoomMin} < ${bWorld} < ${bRegional} < ${bProvince} < ${zoomMax}`,
      });
    }
  }

  const simplification = (record.simplification ?? {}) as Partial<MapConfigSimplification>;
  const toleranceKm = (simplification.toleranceKm ?? {}) as Partial<MapConfigSimplification["toleranceKm"]>;
  const tiers = ["world", "regional", "province", "city"] as const;
  for (const tier of tiers) {
    parameterCount += checkParameter(issues, `simplification.toleranceKm.${tier}`, toleranceKm[tier]);
    const value = (toleranceKm[tier] as Partial<MapConfigParameter>)?.value;
    if (typeof value === "number" && Number.isFinite(value) && value <= 0) {
      issues.push({ check: "tolerance-positive", message: `simplification.toleranceKm.${tier} must be > 0 km, got ${value}` });
    }
  }

  const spacingKm = ((record.candidateGrid ?? {}) as Partial<MapConfig["candidateGrid"]>).spacingKm;
  parameterCount += checkParameter(issues, "candidateGrid.spacingKm", spacingKm);
  const spacingValue = (spacingKm as Partial<MapConfigParameter>)?.value;
  if (typeof spacingValue === "number" && Number.isFinite(spacingValue) && spacingValue <= 0) {
    issues.push({ check: "spacing-positive", message: `candidateGrid.spacingKm must be > 0 km, got ${spacingValue}` });
  }

  const maxEntries = ((record.tileCache ?? {}) as Partial<MapConfig["tileCache"]>).maxEntries;
  parameterCount += checkParameter(issues, "tileCache.maxEntries", maxEntries);
  const entriesValue = (maxEntries as Partial<MapConfigParameter>)?.value;
  if (typeof entriesValue === "number" && Number.isFinite(entriesValue) && (!Number.isInteger(entriesValue) || entriesValue < 1)) {
    issues.push({ check: "cache-cap", message: `tileCache.maxEntries must be an integer >= 1, got ${entriesValue}` });
  }

  const picking = (record.picking ?? {}) as Partial<MapConfig["picking"]>;
  parameterCount += checkParameter(issues, "picking.dynamicSymbolPx", picking.dynamicSymbolPx);
  parameterCount += checkParameter(issues, "picking.citySymbolPx", picking.citySymbolPx);
  const dynPx = (picking.dynamicSymbolPx as Partial<MapConfigParameter>)?.value;
  const cityPx = (picking.citySymbolPx as Partial<MapConfigParameter>)?.value;
  if (typeof dynPx === "number" && Number.isFinite(dynPx) && dynPx < 0) {
    issues.push({ check: "picking-tolerance", message: `picking.dynamicSymbolPx must be >= 0 px, got ${dynPx}` });
  }
  if (typeof cityPx === "number" && Number.isFinite(cityPx) && cityPx < 0) {
    issues.push({ check: "picking-tolerance", message: `picking.citySymbolPx must be >= 0 px, got ${cityPx}` });
  }

  const layerRegistry = (record.layerRegistry ?? {}) as Partial<MapConfig["layerRegistry"]>;
  parameterCount += checkParameter(issues, "layerRegistry.symbolSetLimit", layerRegistry.symbolSetLimit);
  parameterCount += checkParameter(issues, "layerRegistry.zIndexMin", layerRegistry.zIndexMin);
  parameterCount += checkParameter(issues, "layerRegistry.zIndexMax", layerRegistry.zIndexMax);
  const symbolLimit = (layerRegistry.symbolSetLimit as Partial<MapConfigParameter>)?.value;
  const zMin = (layerRegistry.zIndexMin as Partial<MapConfigParameter>)?.value;
  const zMax = (layerRegistry.zIndexMax as Partial<MapConfigParameter>)?.value;
  if (typeof symbolLimit === "number" && Number.isFinite(symbolLimit) && (!Number.isInteger(symbolLimit) || symbolLimit < 1)) {
    issues.push({ check: "symbol-limit", message: `layerRegistry.symbolSetLimit must be an integer >= 1, got ${symbolLimit}` });
  }
  if (typeof zMin === "number" && Number.isFinite(zMin) && typeof zMax === "number" && Number.isFinite(zMax)) {
    if (!Number.isInteger(zMin) || !Number.isInteger(zMax) || !(zMin <= zMax)) {
      issues.push({ check: "z-band", message: `layerRegistry z band must be integers with zIndexMin <= zIndexMax, got ${zMin}..${zMax}` });
    }
  }

  return { pass: issues.length === 0, parameterCount, issues };
}
