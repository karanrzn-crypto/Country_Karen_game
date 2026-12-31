/**
 * base-map-data.ts — the committed geography datasets as base-map layers
 * (WBS-008058, P05 wave 13).
 *
 * WHAT THIS MODULE IS. The data step of the base world map view: it takes
 * the two committed GeoJSON artefacts — data/geo/provinces.geojson (4,589
 * admin-1 provinces, the GEO-R01 simulation unit) and
 * data/geo/borders.geojson (252 administering entities, derived by the
 * rule-R7 dissolve) — plus the z band of the committed map-config, and
 * produces the two `LayerSpec`s the view registers:
 *
 *   - "provinces"        (kind "province-fill",   features id = String(neId))
 *   - "country-borders"  (kind "country-border",  features id = countryKey)
 *
 * DATA HYGIENE (rule 6 of the project discipline: no silent acceptance).
 * The rows are NOT trusted: each collection is validated end-to-end by the
 * geo package's frozen batch loaders (loadProvinceRecords /
 * loadBorderRecords — all-or-nothing with named refusals, WBS-008040), so
 * a malformed, duplicated or short row refuses the whole build instead of
 * rendering a half map. On top of the loaders, the geometry coordinates
 * are converted to the render-map readonly-pair shape ONE VERTEX AT A
 * TIME with per-vertex validation (exactly two finite numbers) — the geo
 * records speak plain number[] arrays, and the narrowing is real work,
 * not a cast: a [lon] or [lon, lat, altitude, "x"] vertex refuses the
 * build with the offending path named.
 *
 * LAYER PLACEMENT. The two layers draw inside the z band of the committed
 * map-config (layerRegistry.zIndexMin/Max, WBS-008034): province fills at
 * the band floor, country border lines one slot above them — the base map
 * reads through the fills to the borders. The band must offer two
 * DISTINCT slots (min < max); a degenerate single-slot band is a typed
 * refusal, not a silent tie broken by layer id.
 *
 * WHAT THIS MODULE IS NOT. It is not a file reader (the caller — the app
 * shell or the session — reads the bytes and hands the parsed documents
 * over as unknown; this module owns validation, never I/O), not the view
 * assembly (base-map-view.ts registers what this module returns) and not
 * style content — palettes and line widths belong to ART; the colour of
 * every province arrives later through the ONE batched setLayerColors
 * update (acceptance: 100% of provinces in 1 scripted update), never
 * baked into the data.
 */
import {
  loadBorderRecords,
  loadProvinceRecords,
} from "@farmandeh/geo/src/loader-errors.ts";
import type { LayerSpec } from "@farmandeh/render-map/src/index.ts";

// ---- public types -----------------------------------------------------------------

/** The typed refusal codes of the base-map data build (CS-09 discipline). */
export type BaseMapDataErrorCode =
  /** the provinces document is not a FeatureCollection with a features array */
  | "DESKTOP-MAP-DATA-PROVINCES-SHAPE"
  /** the provinces rows failed the geo package's batch loader */
  | "DESKTOP-MAP-DATA-PROVINCES-RECORDS"
  /** the borders document is not a FeatureCollection with a features array */
  | "DESKTOP-MAP-DATA-BORDERS-SHAPE"
  /** the borders rows failed the geo package's batch loader */
  | "DESKTOP-MAP-DATA-BORDERS-RECORDS"
  /** a vertex is not exactly two finite numbers (the path names it) */
  | "DESKTOP-MAP-DATA-VERTEX"
  /** the z band does not offer two distinct slots (min < max) */
  | "DESKTOP-MAP-DATA-Z-BAND";

export interface BaseMapDataError {
  ok: false;
  error: { code: BaseMapDataErrorCode; message: string };
}

export interface BaseMapDataResult {
  ok: true;
  /** exactly two layers, draw order provinces-then-borders (z band floor, floor + 1) */
  layers: [LayerSpec, LayerSpec];
  counts: { provinces: number; countries: number };
}

export interface BaseMapDataInput {
  /** the parsed data/geo/provinces.geojson document (untrusted) */
  provincesFeatureCollection: unknown;
  /** the parsed data/geo/borders.geojson document (untrusted) */
  bordersFeatureCollection: unknown;
  /** the z band of the committed map-config (layerRegistry.zIndexMin/Max) */
  zBand: { min: number; max: number };
}

/** The stable layer ids of the base map (public: sessions and tests lock them). */
export const PROVINCE_LAYER_ID = "provinces";
export const COUNTRY_BORDER_LAYER_ID = "country-borders";

// ---- internal helpers --------------------------------------------------------------

/** Extract the features array of a GeoJSON FeatureCollection (unknown in, typed out). */
function featureRows(
  document: unknown,
  what: string,
  code: BaseMapDataErrorCode,
): { ok: true; rows: unknown[] } | BaseMapDataError {
  if (typeof document !== "object" || document === null) {
    return { ok: false, error: { code, message: `${what}: not an object` } };
  }
  const type = (document as { type?: unknown }).type;
  const features = (document as { features?: unknown }).features;
  if (type !== "FeatureCollection" || !Array.isArray(features)) {
    return {
      ok: false,
      error: {
        code,
        message: `${what}: expected a GeoJSON FeatureCollection with a features array (got type=${String(type)}, features=${typeof features})`,
      },
    };
  }
  return { ok: true, rows: features as unknown[] };
}

/** A validated lon/lat pair in the render-map readonly shape. */
type VertexPair = readonly [number, number];

/**
 * Convert + validate one coordinate array to a vertex pair — exactly two
 * finite numbers, nothing else. The path names the offender in the refusal.
 */
function vertexPair(raw: unknown, path: string): { ok: true; pair: VertexPair } | BaseMapDataError {
  if (!Array.isArray(raw) || raw.length !== 2) {
    return {
      ok: false,
      error: { code: "DESKTOP-MAP-DATA-VERTEX", message: `${path}: not a [lon, lat] pair (length ${String(Array.isArray(raw) ? raw.length : -1)})` },
    };
  }
  const lon = raw[0];
  const lat = raw[1];
  if (typeof lon !== "number" || !Number.isFinite(lon) || typeof lat !== "number" || !Number.isFinite(lat)) {
    return {
      ok: false,
      error: { code: "DESKTOP-MAP-DATA-VERTEX", message: `${path}: lon/lat must be finite numbers (got ${String(lon)}, ${String(lat)})` },
    };
  }
  return { ok: true, pair: [lon, lat] as VertexPair };
}

/** Convert + validate one ring (a closed coordinate loop). */
function ring(rawRing: unknown, path: string): { ok: true; ring: VertexPair[] } | BaseMapDataError {
  if (!Array.isArray(rawRing)) {
    return { ok: false, error: { code: "DESKTOP-MAP-DATA-VERTEX", message: `${path}: ring is not an array` } };
  }
  const out: VertexPair[] = [];
  for (let i = 0; i < rawRing.length; i++) {
    const v = vertexPair(rawRing[i], `${path}[${String(i)}]`);
    if (!v.ok) return v;
    out.push(v.pair);
  }
  return { ok: true, ring: out };
}

/** Convert + validate one polygon (outer ring first, then holes). */
function polygon(rawPolygon: unknown, path: string): { ok: true; polygon: VertexPair[][] } | BaseMapDataError {
  if (!Array.isArray(rawPolygon)) {
    return { ok: false, error: { code: "DESKTOP-MAP-DATA-VERTEX", message: `${path}: polygon is not an array` } };
  }
  const out: VertexPair[][] = [];
  for (let i = 0; i < rawPolygon.length; i++) {
    const r = ring(rawPolygon[i], `${path}[${String(i)}]`);
    if (!r.ok) return r;
    out.push(r.ring);
  }
  return { ok: true, polygon: out };
}

/**
 * Convert + validate a validated record geometry (Polygon | MultiPolygon,
 * plain number[] arrays) into the render-map readonly-pair shape.
 */
function toLayerGeometry(
  geometry: { type: "Polygon"; coordinates: number[][][] } | { type: "MultiPolygon"; coordinates: number[][][][] },
  path: string,
): { ok: true; geometry: LayerSpec["features"][number]["geometry"] } | BaseMapDataError {
  if (geometry.type === "Polygon") {
    const rings: VertexPair[][] = [];
    for (let i = 0; i < geometry.coordinates.length; i++) {
      const r = ring(geometry.coordinates[i], `${path}.coordinates[${String(i)}]`);
      if (!r.ok) return r;
      rings.push(r.ring);
    }
    return { ok: true, geometry: { type: "Polygon", coordinates: rings } };
  }
  const parts: VertexPair[][][] = [];
  for (let i = 0; i < geometry.coordinates.length; i++) {
    const p = polygon(geometry.coordinates[i], `${path}.coordinates[${String(i)}]`);
    if (!p.ok) return p;
    parts.push(p.polygon);
  }
  return { ok: true, geometry: { type: "MultiPolygon", coordinates: parts } };
}

// ---- the build ---------------------------------------------------------------------

/** Build the two base-map LayerSpecs from the committed datasets (WBS-008058). */
export function buildBaseMapLayers(input: BaseMapDataInput): BaseMapDataResult | BaseMapDataError {
  // the z band: two distinct slots, integers, inside the registry's range
  const zMin = input?.zBand?.min;
  const zMax = input?.zBand?.max;
  if (
    typeof zMin !== "number" || !Number.isInteger(zMin)
    || typeof zMax !== "number" || !Number.isInteger(zMax)
    || zMin < 0 || zMax <= zMin
  ) {
    return {
      ok: false,
      error: {
        code: "DESKTOP-MAP-DATA-Z-BAND",
        message: `z band must be integers with 0 <= min < max for the two base layers (got min=${String(zMin)}, max=${String(zMax)})`,
      },
    };
  }

  // -- provinces: shape, then the frozen batch loader, then vertex conversion ------
  const provinceRows = featureRows(input.provincesFeatureCollection, "provinces", "DESKTOP-MAP-DATA-PROVINCES-SHAPE");
  if (!provinceRows.ok) return provinceRows;
  const provinceLoad = loadProvinceRecords(provinceRows.rows);
  if (!provinceLoad.ok) {
    return {
      ok: false,
      error: {
        code: "DESKTOP-MAP-DATA-PROVINCES-RECORDS",
        message: `provinces failed the geo batch loader: ${provinceLoad.error.code} ${provinceLoad.error.rule} (record ${provinceLoad.error.recordId}, row ${String(provinceLoad.error.index)}) — ${provinceLoad.error.detail}`,
      },
    };
  }
  const provinceFeatures: LayerSpec["features"][number][] = [];
  for (let i = 0; i < provinceLoad.records.length; i++) {
    const record = provinceLoad.records[i]!;
    const geometry = toLayerGeometry(record.geometry, `provinces[${String(i)}](neId ${String(record.neId)})`);
    if (!geometry.ok) return geometry;
    provinceFeatures.push({ id: String(record.neId), geometry: geometry.geometry });
  }

  // -- country borders: same three steps --------------------------------------------
  const borderRows = featureRows(input.bordersFeatureCollection, "borders", "DESKTOP-MAP-DATA-BORDERS-SHAPE");
  if (!borderRows.ok) return borderRows;
  const borderLoad = loadBorderRecords(borderRows.rows);
  if (!borderLoad.ok) {
    return {
      ok: false,
      error: {
        code: "DESKTOP-MAP-DATA-BORDERS-RECORDS",
        message: `borders failed the geo batch loader: ${borderLoad.error.code} ${borderLoad.error.rule} (record ${borderLoad.error.recordId}, row ${String(borderLoad.error.index)}) — ${borderLoad.error.detail}`,
      },
    };
  }
  const borderFeatures: LayerSpec["features"][number][] = [];
  for (let i = 0; i < borderLoad.records.length; i++) {
    const record = borderLoad.records[i]!;
    const geometry = toLayerGeometry(record.geometry, `borders[${String(i)}](${record.countryKey})`);
    if (!geometry.ok) return geometry;
    borderFeatures.push({ id: record.countryKey, geometry: geometry.geometry });
  }

  const layers: [LayerSpec, LayerSpec] = [
    {
      id: PROVINCE_LAYER_ID,
      kind: "province-fill",
      features: provinceFeatures,
      zIndex: zMin,
      visible: true,
    },
    {
      id: COUNTRY_BORDER_LAYER_ID,
      kind: "country-border",
      features: borderFeatures,
      zIndex: zMin + 1,
      visible: true,
    },
  ];
  return {
    ok: true,
    layers,
    counts: { provinces: provinceFeatures.length, countries: borderFeatures.length },
  };
}
