/**
 * lod.ts — level-of-detail geometry tiers and deterministic tier selection
 * (WBS-008020).
 *
 * Produces one simplified geometry tier per zoom class of the GEO zoom-
 * transition design (WBS-008008, spec GEO#zoom-transitions) and the pure
 * deterministic selector that maps a continuous cartographic zoom to
 * exactly one tier:
 *
 *   class 1  world     zoom [0, 5)      tolerance 10 km (proposed)
 *   class 2  regional  zoom [5, 8)      tolerance  5 km (proposed)
 *   class 3  province  zoom [8, 11)     tolerance  2 km (proposed)
 *   class 4  city      zoom [11, 22]    tolerance  0.5 km (proposed)
 *
 * Every tier is a full simplifyFeatures pass over the same source feature
 * list with the tier's tolerance, so the shared-edge guarantee of
 * WBS-008019 holds per tier: neighbours always see the identical simplified
 * border inside one tier. Identity rule (GEO.003 / GEO-R12): the entity key
 * is the provinceId at every zoom; tier geometry is only a different VIEW of
 * the same entity, and generateLodTiers preserves the input feature ORDER so
 * consumers join tier geometry back to province records by array index (the
 * geometryTierRefs column of the entity model).
 *
 * Tolerances and zoom boundaries are the ASM-GEO-06 proposals ("values are
 * proposals until P28 tuning"): as of WBS-008034 they DERIVE from the
 * committed map tuning parameter file (MAP_CONFIG — data/geo/map-config.json,
 * the single source; P28 re-tunes the file, never this code) and they can
 * still be overridden per call through the options object. The measured
 * effect of the defaults on the committed 4,589-province dataset is locked
 * in the tests (TC-0419) and recorded in data/geo/reports/lod-tiers.json.
 *
 * Tier "files": buildTierJson serialises a tier as a deterministic GeoJSON
 * FeatureCollection (feature order = source order; property key order fixed
 * by construction). scripts/build-geo-tiers.mjs writes these as the
 * committed data/geo/tiers/<tier>.geojson(.br) artifacts with manifest
 * sha256 pinning; sizes are reported in MB (1 MB = 1e6 bytes, decimal —
 * matching the manifest byte counts).
 *
 * Determinism: no clock, no entropy, no Map/Set ITERATION; out-of-range or
 * non-finite zoom/class values refuse with typed errors instead of clamping
 * silently (CS-09).
 */
import {
  simplifyFeatures,
  type SimplifyError,
  type SimplifyFeature,
  type SimplifyOptions,
  type SimplifyStats,
} from "./simplify.ts";
import { MAP_CONFIG } from "./map-config.ts";

/** The four zoom classes of the GEO zoom-transition design (spec order). */
export type LodZoomClass = 1 | 2 | 3 | 4;

/** Tier names, one per zoom class (spec GEO#zoom-transitions). */
export type LodTierName = "world" | "regional" | "province" | "city";

/**
 * Inclusive continuous-zoom domain of the selector — DERIVED from the
 * committed map-config (WBS-008034; proposed until P28 re-measures).
 */
export const LOD_ZOOM_MIN = MAP_CONFIG.zoom.min.value;
export const LOD_ZOOM_MAX = MAP_CONFIG.zoom.max.value;

/**
 * Exclusive upper zoom boundaries of the three lower classes (the fourth
 * extends to LOD_ZOOM_MAX). DERIVED from the committed map-config
 * (WBS-008034; the ASM-GEO-06 proposals — P28 re-measures from frame time).
 */
export const LOD_ZOOM_CLASS_BOUNDARIES: {
  /** zoom < worldMaxExclusive is the world class. */
  worldMaxExclusive: number;
  /** worldMaxExclusive <= zoom < regionalMaxExclusive is the regional class. */
  regionalMaxExclusive: number;
  /** regionalMaxExclusive <= zoom < provinceMaxExclusive is the province class. */
  provinceMaxExclusive: number;
} = {
  worldMaxExclusive: MAP_CONFIG.zoom.classBoundaries.worldMaxExclusive.value,
  regionalMaxExclusive: MAP_CONFIG.zoom.classBoundaries.regionalMaxExclusive.value,
  provinceMaxExclusive: MAP_CONFIG.zoom.classBoundaries.provinceMaxExclusive.value,
};

/**
 * Douglas-Peucker tolerance per tier in kilometres — DERIVED from the
 * committed map-config (WBS-008034; the ASM-GEO-06 proposals; P28
 * re-measures); the coarsest tier comfortably clears the "vertex count
 * reduced by at least 50% at the coarse tier" acceptance (measured 90.6%
 * on the committed dataset at 10 km).
 */
export const LOD_TIER_TOLERANCES_KM: Record<LodTierName, number> = {
  world: MAP_CONFIG.simplification.toleranceKm.world.value,
  regional: MAP_CONFIG.simplification.toleranceKm.regional.value,
  province: MAP_CONFIG.simplification.toleranceKm.province.value,
  city: MAP_CONFIG.simplification.toleranceKm.city.value,
};

/** Tier name per zoom class (spec table order). */
export const LOD_TIER_BY_CLASS: Record<LodZoomClass, LodTierName> = {
  1: "world",
  2: "regional",
  3: "province",
  4: "city",
};

/** Typed LOD error codes (named codes, CS-09). */
export type LodErrorCode =
  | "GEO-LOD-ZOOM-OUT-OF-RANGE"
  | "GEO-LOD-CLASS-OUT-OF-RANGE"
  | "GEO-LOD-TOLERANCE";

export interface LodError {
  code: LodErrorCode;
  detail: string;
}

export type LodClassResult =
  | { ok: true; zoomClass: LodZoomClass }
  | { ok: false; error: LodError };

export type LodTierResult =
  | { ok: true; tier: LodTierName; zoomClass: LodZoomClass }
  | { ok: false; error: LodError };

/**
 * The deterministic continuous-zoom -> class selector: exactly one class for
 * every zoom in [0, 22] with no gaps (lower-inclusive class bands).
 */
export function lodZoomClassOfZoom(zoom: number): LodClassResult {
  if (!Number.isFinite(zoom) || zoom < LOD_ZOOM_MIN || zoom > LOD_ZOOM_MAX) {
    return {
      ok: false,
      error: {
        code: "GEO-LOD-ZOOM-OUT-OF-RANGE",
        detail: `zoom must be finite within [${LOD_ZOOM_MIN}, ${LOD_ZOOM_MAX}], got ${zoom}`,
      },
    };
  }
  if (zoom < LOD_ZOOM_CLASS_BOUNDARIES.worldMaxExclusive) return { ok: true, zoomClass: 1 };
  if (zoom < LOD_ZOOM_CLASS_BOUNDARIES.regionalMaxExclusive) return { ok: true, zoomClass: 2 };
  if (zoom < LOD_ZOOM_CLASS_BOUNDARIES.provinceMaxExclusive) return { ok: true, zoomClass: 3 };
  return { ok: true, zoomClass: 4 };
}

/** The deterministic CameraSpec class -> tier-name mapping (spec: zoom 1..4). */
export function lodTierNameOfClass(zoomClass: number): LodTierResult {
  if (zoomClass !== 1 && zoomClass !== 2 && zoomClass !== 3 && zoomClass !== 4) {
    return {
      ok: false,
      error: {
        code: "GEO-LOD-CLASS-OUT-OF-RANGE",
        detail: `zoom class must be one of 1..4 (CameraSpec), got ${zoomClass}`,
      },
    };
  }
  const cls = zoomClass as LodZoomClass;
  return { ok: true, tier: LOD_TIER_BY_CLASS[cls], zoomClass: cls };
}

/**
 * The acceptance selector: continuous cartographic zoom -> exactly one tier
 * (WBS-008020 acceptance: the zoom sweep 0..22 returns exactly 1 tier with
 * 0 gaps).
 */
export function selectLodTier(zoom: number): LodTierResult {
  const cls = lodZoomClassOfZoom(zoom);
  if (!cls.ok) return cls;
  return lodTierNameOfClass(cls.zoomClass);
}

/** One generated tier: its features (source order) and simplification stats. */
export interface LodTier {
  tier: LodTierName;
  zoomClass: LodZoomClass;
  toleranceKm: number;
  features: SimplifyFeature[];
  stats: SimplifyStats;
}

/** One row of the tier size report (the "file sizes logged in MB" record). */
export interface LodTierSizeRow {
  tier: LodTierName;
  zoomClass: LodZoomClass;
  toleranceKm: number;
  featureCount: number;
  inputVertexCount: number;
  outputVertexCount: number;
  /** Reduction vs the SOURCE vertices in percent, 2 decimals (e.g. 90.61). */
  reductionPct: number;
  /** UTF-8 bytes of the tier's FeatureCollection JSON (buildTierJson). */
  jsonBytes: number;
  /** jsonBytes in decimal MB (1 MB = 1e6 bytes). */
  jsonMB: number;
}

export type LodGenerationResult =
  | {
      ok: true;
      /** The four tiers in zoom-class order 1..4. */
      tiers: LodTier[];
      /** One size row per tier, same order. */
      sizeReport: LodTierSizeRow[];
    }
  | {
      ok: false;
      error: LodError;
      /** The tier that failed (its own tolerance pass refused). */
      tier: LodTierName;
      simplifyError: SimplifyError;
    };

export interface LodGenerationOptions {
  /** Per-tier tolerance overrides (km); missing tiers keep the proposed default. */
  tolerancesKm?: Partial<Record<LodTierName, number>>;
  /** Vertex snapping tolerance (degrees) forwarded to simplifyFeatures. */
  vertexToleranceDeg?: number;
}

/**
 * Generate the four LOD tiers from one source feature list. Each tier is an
 * independent simplifyFeatures pass with the tier's tolerance; on any typed
 * refusal the failing tier and its simplify error are returned verbatim.
 * The output is deterministic: equal inputs produce byte-equal tiers.
 */
export function generateLodTiers(
  features: readonly SimplifyFeature[],
  options?: LodGenerationOptions,
): LodGenerationResult {
  const tolerances: Record<LodTierName, number> = {
    world: options?.tolerancesKm?.world ?? LOD_TIER_TOLERANCES_KM.world,
    regional: options?.tolerancesKm?.regional ?? LOD_TIER_TOLERANCES_KM.regional,
    province: options?.tolerancesKm?.province ?? LOD_TIER_TOLERANCES_KM.province,
    city: options?.tolerancesKm?.city ?? LOD_TIER_TOLERANCES_KM.city,
  };
  const tierNames: LodTierName[] = ["world", "regional", "province", "city"];
  for (const tier of tierNames) {
    const tol = tolerances[tier];
    if (!Number.isFinite(tol) || tol <= 0) {
      return {
        ok: false,
        tier,
        simplifyError: {
          code: "GEO-SIMPLIFY-TOLERANCE-KM",
          featureIndex: -1,
          partIndex: -1,
          ringIndex: -1,
          detail: `tier tolerance for ${tier} must be finite and > 0, got ${tol}`,
        },
        error: {
          code: "GEO-LOD-TOLERANCE",
          detail: `tier tolerance for ${tier} must be finite and > 0, got ${tol}`,
        },
      };
    }
  }
  const tiers: LodTier[] = [];
  for (let i = 0; i < tierNames.length; i++) {
    const tier = tierNames[i]!;
    const zoomClass = (i + 1) as LodZoomClass;
    const simplifyOptions: SimplifyOptions = { toleranceKm: tolerances[tier] };
    if (options?.vertexToleranceDeg !== undefined) {
      simplifyOptions.vertexToleranceDeg = options.vertexToleranceDeg;
    }
    const result = simplifyFeatures(features, simplifyOptions);
    if (!result.ok) {
      return {
        ok: false,
        tier,
        simplifyError: result.error,
        error: {
          code: "GEO-LOD-TOLERANCE",
          detail: `simplification of tier ${tier} refused: ${result.error.code} — ${result.error.detail}`,
        },
      };
    }
    tiers.push({
      tier,
      zoomClass,
      toleranceKm: tolerances[tier],
      features: result.features,
      stats: result.stats,
    });
  }
  const sizeReport: LodTierSizeRow[] = [];
  for (const tier of tiers) {
    const json = buildTierJson(tier);
    const jsonBytes = utf8ByteLength(json);
    sizeReport.push({
      tier: tier.tier,
      zoomClass: tier.zoomClass,
      toleranceKm: tier.toleranceKm,
      featureCount: tier.features.length,
      inputVertexCount: tier.stats.inputVertexCount,
      outputVertexCount: tier.stats.outputVertexCount,
      reductionPct:
        tier.stats.inputVertexCount === 0
          ? 0
          : Math.round((1 - tier.stats.outputVertexCount / tier.stats.inputVertexCount) * 10000) / 100,
      jsonBytes,
      jsonMB: Math.round((jsonBytes / 1e6) * 100) / 100,
    });
  }
  return { ok: true, tiers, sizeReport };
}

/**
 * Serialise one tier as its deterministic GeoJSON FeatureCollection (the
 * tier-file content written by scripts/build-geo-tiers.mjs): feature order
 * is the source order, property key order is fixed by construction.
 */
export function buildTierJson(tier: LodTier): string {
  const features: unknown[] = [];
  for (const f of tier.features) {
    features.push({
      type: "Feature",
      properties: f.name !== undefined ? { name: f.name } : {},
      geometry: f.geometry,
    });
  }
  return JSON.stringify({ type: "FeatureCollection", tier: tier.tier, features });
}

/** UTF-8 byte length of a JS string without Node/DOM APIs (pure ES2022). */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)!;
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1; // surrogate pair consumed
        continue;
      }
      bytes += 3; // unpaired surrogate: encoded as U+FFFD by JSON anyway
    } else bytes += 3;
  }
  return bytes;
}
