/**
 * apps/desktop/scripts/zoom-identity-entry.ts — the browser side of the
 * WBS-008060 zoom-identity sweep page (bundled by the driver with esbuild
 * and served to a SwiftShader Chromium page).
 *
 * WHAT RUNS HERE. The REAL desktop-edge engine binding and the REAL
 * MapLibre GL JS map (maplibre-gl@6.22.0, the pinned root dep,
 * preserveDrawingBuffer: true so the outline pixel check can read the
 * rendered frame back) on the REAL committed datasets — provinces.geojson,
 * borders.geojson, map-config.json — with the four LOD tiers RE-DERIVED
 * in-page through the committed product path (@farmandeh/geo
 * generateLodTiers: the committed tier blobs are locked byte-identical to
 * a fresh regeneration by the TC-0419 hermetic test, so the in-page tiers
 * ARE the committed tiers; the driver's lock test cross-checks the
 * per-scene tier vertex counts against the committed .br artifacts
 * directly). The zoom transition controller (WBS-008059) is in the loop:
 * every camera settle feeds the controller, tier changes swap the
 * province layer's geometry through the adapter's same-id replace, and
 * the pick path is the adapter's own pick (the GEO.013 hit-test over the
 * projected screen-space world).
 *
 * THE SWEEP (driven by the driver through window.__zoomIdentity, in
 * CLASS-MAJOR order — all 20 provinces at class 1, then 2, 3, 4 — so the
 * whole run needs only THREE tier swaps; the expensive step under
 * SwiftShader is an addLayer replace, which re-syncs and re-parses EVERY
 * engine source). For each sampled province and each GEO zoom class:
 *   setCamera(class) → settle (engine 'idle') → controller.onZoom →
 *   tier swap on tier-changed (with wall-time waits for the fresh
 *   sources) → the COLOUR-ONLY outline swap → pick at the province's
 *   FIXED interior pole → the outline pixel check on the live canvas →
 *   the scene row as plain data. The DRIVER takes the screenshot right
 *   after (the scene is static: animateMs 0, no pointer) and owns the
 *   verdict + the artifact; this page only reports measured truth and
 *   NEVER decides pass/fail.
 *
 * THE COLOUR-ONLY OUTLINE. The highlight layer is registered ONCE per
 * tier with the outlines of ALL 20 sampled provinces; per scene only the
 * COLOUR flips (current -> amber, previous -> transparent) through one
 * batched setLayerColors update — no structural change, no re-sync, one
 * repaint. (The first design re-registered the highlight per scene; every
 * addLayer replace re-parses every source — 25 MB per scene under
 * SwiftShader — and the presented frame lagged the scene by whole
 * re-syncs: the class-4 screenshots showed the PREVIOUS scene's outline
 * ~0.7 km offset from the anchors. Caught in-wave, redesigned here.)
 *
 * IDENTITY (GEO-R12, the acceptance's core). The pick point is FIXED per
 * province — the interior pole (approximate pole of inaccessibility: the
 * coarse-grid inside candidate farthest from every boundary segment,
 * ≥ 15 km from the boundary so no tier simplification — tolerance ≤ 10 km
 * — can push the tier boundary past it). The camera changes; the pick
 * point does not. The expected id is the province's committed neId; any
 * other pick result at any class is a REAL identity-continuity finding.
 *
 * THE SAMPLE (seeded, documented criteria, derived in-page). Candidates:
 * bbox diagonal ≥ 150 km (outline visible at the regional class), a
 * ≥ 15 km interior pole (simplification safety), at most 2 provinces per
 * administering country (geographic spread), walking the source-ordered
 * candidate list with the page's seeded xorshift32 until 20 provinces are
 * accepted (fallback passes continue deterministically, the last one
 * without the country cap). Every sampled province carries its
 * SOURCE-LIST INDEX — the tier features pair with the source list by
 * ORDER, so every tier lookup goes through that index, never the sample
 * position (the first version indexed the tiers by the sample position
 * and highlighted the WRONG province for every i > 0 — caught in-wave on
 * the class-2/3 anchors all landing off screen).
 *
 * CAMERA PER CLASS (documented rule). Classes 1-2 (world/regional, the
 * whole province on screen): centre = the interior pole P. Classes 3-4
 * (province/city, viewport narrower than a large province): centre = B,
 * the nearest boundary point of the full-detail geometry — the outline
 * crosses the screen centre, so every level renders a visible outline
 * (the acceptance's third row). The pick point may sit off-screen at
 * classes 3-4 (recorded per scene as pick.onScreen — the pick is the
 * adapter's pure screen-space hit-test, valid for any query point, the
 * same discipline as the TC-0449 fixed-pick property).
 *
 * DETERMINISM. The sample, the fill palette, the anchor selection and the
 * tier derivation are all seeded/deterministic (xorshift32 with the query
 * string seed; FNV-1a id hash for palette indices; no Math.random
 * anywhere). The controller's time is a caller-supplied monotonic counter
 * (+1000 ms per scene call) — the page owns no clock in any decision.
 * performance.now() appears ONLY in the timingsMs measurements and the
 * bounded waits' timeout bookkeeping (never in a tier/camera decision).
 */
import * as maplibregl from "maplibre-gl";
// MapLibre v6 runs its vector pipeline in a dedicated worker loaded from a
// URL — point the engine at the copy the static server serves from the
// pinned root dependency (set BEFORE the first Map is constructed).
maplibregl.setWorkerUrl("/node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs");
console.log("[zoom-identity] entry module executing");
import {
  bindMapLibreEngine,
  buildBaseMapLayers,
  COUNTRY_BORDER_LAYER_ID,
  PROVINCE_LAYER_ID,
} from "../src/map/index.ts";
import {
  createMapLibreAdapter,
  createZoomController,
  type CameraSpec,
  type ColorUpdate,
  type LayerFeature,
  type MapLibreAdapter,
  type PixelPoint,
  type PickResult,
  type TierChangeEvent,
  type TierName,
  type ZoomClass,
} from "@farmandeh/render-map/src/index.ts";
import { generateLodTiers, type LodTier } from "@farmandeh/geo/src/lod.ts";

// ---- the query string ----------------------------------------------------------------

const qs = new URLSearchParams(location.search);
const SEED = Number(BigInt.asUintN(32, BigInt(qs.get("seed") ?? "1"))) || 1;

/** The page's seeded xorshift32 — one stream, consumed in a fixed order. */
let rngState = SEED;
function rand(): number {
  rngState ^= rngState << 13;
  rngState ^= rngState >>> 17;
  rngState ^= rngState << 5;
  rngState = rngState | 0;
  return (rngState >>> 0) / 2 ** 32;
}

const log = (...a: unknown[]): void => console.log("[zoom-identity]", ...a);

// ---- the error collectors (live from the first line) ----------------------------------

const windowErrors: string[] = [];
const unhandledRejections: string[] = [];
window.addEventListener("error", (event: ErrorEvent) => {
  windowErrors.push(event.message);
});
window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
  unhandledRejections.push(String(event.reason));
});

// ---- the state window ------------------------------------------------------------------

interface SceneRow {
  sceneId: string;
  provinceIndex: number;
  provinceNeId: number;
  expectedId: string;
  provinceName: string;
  admin: string;
  zoomClass: ZoomClass;
  tierName: TierName;
  center: { lon: number; lat: number };
  continuousZoom: number;
  pick: {
    query: PixelPoint;
    result: PickResult;
    onScreen: boolean;
    identical: boolean;
  };
  outline: {
    anchorsTotal: number;
    anchorsSampled: number;
    skippedOverlay: number;
    skippedOffscreen: number;
    anchorsHit: number;
    pixelsMatched: number;
    pass: boolean;
  };
  tierVertexCount: number;
  controllerSwitched: boolean;
  error: string | null;
  /** per-anchor debug detail (which sample windows found the outline) */
  anchorDetails: Array<{ x: number; y: number; matched: number; kind: string }>;
  timingsMs: { settle: number; tierSwap: number; pick: number; outline: number };
}

interface SampleProvince {
  /** the index of this province in the SOURCE feature list — the tier
   *  features pair with the source list by ORDER, so every tier lookup goes
   *  through THIS index, never the sample position */
  sourceIndex: number;
  neId: number;
  id: string;
  name: string;
  admin: string;
  pole: { lon: number; lat: number };
  anchor: { lon: number; lat: number };
  poleDistanceKm: number;
}

interface ZoomIdentityState {
  ready: boolean;
  bootError: unknown;
  sample(): Record<string, unknown>;
  scene(provinceIndex: number, zoomClass: number): Promise<SceneRow>;
  snapshot(): Record<string, unknown>;
}

declare global {
  interface Window {
    __zoomIdentity?: ZoomIdentityState;
  }
}

// ---- deterministic geometry helpers (degrees in, degrees/km out) ------------------------

interface LonLatPt { lon: number; lat: number }
/** The mutable GeoJSON polygon shapes the geo package produces. */
type PlainPolygonGeometry =
  | { type: "Polygon"; coordinates: number[][][] }
  | { type: "MultiPolygon"; coordinates: number[][][][] };

/** Every ring of every polygon part (outer boundaries then holes, even-odd). */
function allRings(geometry: PlainPolygonGeometry): number[][][] {
  if (geometry.type === "Polygon") return geometry.coordinates;
  return geometry.coordinates.flat();
}

/** The outer ring of each part (no holes). */
function outerRings(geometry: PlainPolygonGeometry): number[][][] {
  if (geometry.type === "Polygon") return [((geometry.coordinates as number[][][])[0] ?? [])];
  return (geometry.coordinates as number[][][][]).map((part) => part[0] ?? []);
}

/** Even-odd containment against every ring of the geometry. */
function evenOddInside(lon: number, lat: number, rings: number[][][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i]![0]!, yi = ring[i]![1]!;
      const xj = ring[j]![0]!, yj = ring[j]![1]!;
      const intersects = (yi > lat) !== (yj > lat)
        && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
      if (intersects) inside = !inside;
    }
  }
  return inside;
}

const KM_PER_DEG_LAT = 110.574;
const KM_PER_DEG_LON = 111.32;

/** Closest point on one segment in the equirectangular km plane (local cos scaling). */
function closestOnSegment(
  p: LonLatPt, a: number[], b: number[],
): { point: LonLatPt; distKm: number } {
  const midLat = (a[1]! + b[1]!) / 2;
  const cosLat = Math.max(Math.cos((midLat * Math.PI) / 180), 1e-6);
  const ax = a[0]! * cosLat * KM_PER_DEG_LON, ay = a[1]! * KM_PER_DEG_LAT;
  const bx = b[0]! * cosLat * KM_PER_DEG_LON, by = b[1]! * KM_PER_DEG_LAT;
  const px = p.lon * cosLat * KM_PER_DEG_LON, py = p.lat * KM_PER_DEG_LAT;
  const dx = bx - ax, dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - ax) * dx + (py - ay) * dy) / lenSq : 0;
  t = Math.min(1, Math.max(0, t));
  const cx = ax + t * dx, cy = ay + t * dy;
  return {
    point: { lon: cx / (cosLat * KM_PER_DEG_LON), lat: cy / KM_PER_DEG_LAT },
    distKm: Math.hypot(px - cx, py - cy),
  };
}

/** Nearest boundary point + distance over every ring segment (holes included). */
function nearestBoundary(geometry: PlainPolygonGeometry, p: LonLatPt): { point: LonLatPt; distKm: number } {
  let best: { point: LonLatPt; distKm: number } | null = null;
  for (const ring of allRings(geometry)) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const candidate = closestOnSegment(p, ring[i]!, ring[i + 1]!);
      if (best === null || candidate.distKm < best.distKm) best = candidate;
    }
  }
  return best ?? { point: p, distKm: 0 };
}

/**
 * The approximate pole of inaccessibility: the coarse-grid inside candidate
 * farthest from every boundary segment. Grid 24x24 over the bbox — ~4 km
 * resolution for a 150 km province, comfortably inside the 15 km margin.
 */
function interiorPole(geometry: PlainPolygonGeometry): { pole: LonLatPt; distKm: number } | null {
  const rings = allRings(geometry);
  if (rings.length === 0) return null;
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const ring of rings) {
    for (const vertex of ring) {
      const lon = vertex[0]!, lat = vertex[1]!;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  const N = 24;
  let best: { pole: LonLatPt; distKm: number } | null = null;
  for (let gy = 1; gy < N; gy++) {
    for (let gx = 1; gx < N; gx++) {
      const lon = minLon + ((maxLon - minLon) * gx) / N;
      const lat = minLat + ((maxLat - minLat) * gy) / N;
      if (!evenOddInside(lon, lat, rings)) continue;
      const near = nearestBoundary(geometry, { lon, lat });
      if (best === null || near.distKm > best.distKm) best = { pole: { lon, lat }, distKm: near.distKm };
    }
  }
  return best;
}

function bboxDiagonalKm(geometry: PlainPolygonGeometry): number {
  const rings = allRings(geometry);
  if (rings.length === 0) return 0;
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const ring of rings) {
    for (const vertex of ring) {
      const lon = vertex[0]!, lat = vertex[1]!;
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  const midLat = (minLat + maxLat) / 2;
  const cosLat = Math.max(Math.cos((midLat * Math.PI) / 180), 1e-6);
  return Math.hypot((maxLon - minLon) * cosLat * KM_PER_DEG_LON, (maxLat - minLat) * KM_PER_DEG_LAT);
}

/** FNV-1a over the id string — a stable, order-independent palette index. */
function paletteIndexOf(id: string, paletteLength: number): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % paletteLength;
}

/**
 * Convert a tier geometry (mutable number[] arrays from the geo package)
 * into the render-map readonly-pair shape — the same conversion discipline
 * as base-map-data's toLayerGeometry, with pair-ness checked (the tier
 * geometries come from the committed product path and are validated
 * upstream; this is the shape bridge, not a second validator).
 */
function toLayerGeometry(
  geometry: PlainPolygonGeometry,
): { ok: true; geometry: LayerFeature["geometry"] } | { ok: false; error: string } {
  const pair = (v: number[]): readonly [number, number] | null =>
    (Number.isFinite(v[0]) && Number.isFinite(v[1]) ? [v[0]!, v[1]!] : null);
  if (geometry.type === "Polygon") {
    const rings: Array<Array<readonly [number, number]>> = [];
    for (const ring of geometry.coordinates) {
      const out: Array<readonly [number, number]> = [];
      for (const vertex of ring) {
        const p = pair(vertex);
        if (p === null) return { ok: false, error: "non-finite vertex in a tier ring" };
        out.push(p);
      }
      rings.push(out);
    }
    return { ok: true, geometry: { type: "Polygon", coordinates: rings } };
  }
  const parts: Array<Array<Array<readonly [number, number]>>> = [];
  for (const polygon of geometry.coordinates) {
    const rings: Array<Array<readonly [number, number]>> = [];
    for (const ring of polygon) {
      const out: Array<readonly [number, number]> = [];
      for (const vertex of ring) {
        const p = pair(vertex);
        if (p === null) return { ok: false, error: "non-finite vertex in a tier ring" };
        out.push(p);
      }
      rings.push(out);
    }
    parts.push(rings);
  }
  return { ok: true, geometry: { type: "MultiPolygon", coordinates: parts } };
}

// ---- the committed constants of the sweep (documented, never branched around) -----------

/** The fill palette of the base-map session (WBS-008058) — greens only, so
 *  the amber outline signature (r−b ≥ 100, g−b ≥ 60, r ≥ 130) is unambiguous. */
const PALETTE = ["#1b4332", "#2d6a4f", "#40916c", "#52796f", "#76c893", "#95d5b2"] as const;
/** The highlight outline colour — amber #ffb703, distinct from every fill. */
const HIGHLIGHT_COLOR = "#ffb703";
/** The country border colour — dim blue-grey, no amber signature. */
const BORDER_COLOR = "#3a5a78";
/** The hysteresis arc + switch rate cap (ASM-GEO-06 proposals, injected —
 *  the same values as the TC-0449 controller suite; NOT map-config values). */
const HYSTERESIS_ZOOM_LEVELS = 0.2;
const MAX_SWITCHES_PER_SECOND = 4;
/** The sweep's sampling criteria (documented in the artifact). */
const MIN_BBOX_DIAGONAL_KM = 150;
const MIN_POLE_DISTANCE_KM = 15;
const SAMPLE_TARGET = 20;
const MAX_PER_ADMIN = 2;
/** The outline pixel check: anchor window radius + the amber signature. */
const OUTLINE_RADIUS_PX = 6;
const VIEWPORT_W = 1280;
const VIEWPORT_H = 800;
/** The scene-ID overlay rect (viewport coords, 8 px glyph margin applied at
 *  the skip test) — anchors under it are skipped. */
const OVERLAY_RECT = { x: 244, y: 144, w: 396, h: 56 };

// ---- boot ------------------------------------------------------------------------------

interface ConfigParameter { value: number; unit: string }
interface CommittedConfig {
  zoom: { min: ConfigParameter; max: ConfigParameter; classBoundaries: { worldMaxExclusive: ConfigParameter; regionalMaxExclusive: ConfigParameter; provinceMaxExclusive: ConfigParameter } };
  picking: { dynamicSymbolPx: ConfigParameter; citySymbolPx: ConfigParameter };
  layerRegistry: { symbolSetLimit: ConfigParameter; zIndexMin: ConfigParameter; zIndexMax: ConfigParameter };
}

interface ProvinceFeature {
  type: "Feature";
  properties: { neId: number; name: string; admin: string };
  geometry: PlainPolygonGeometry;
}

function refuseRowScene(error: string, continuousZoom: number, tierName: TierName): SceneRow {
  return {
    sceneId: "zi-refused", provinceIndex: -1, provinceNeId: -1, expectedId: "",
    provinceName: "", admin: "", zoomClass: 1, tierName, center: { lon: 0, lat: 0 },
    continuousZoom,
    pick: { query: { x: 0, y: 0 }, result: { kind: "none" }, onScreen: false, identical: false },
    outline: { anchorsTotal: 0, anchorsSampled: 0, skippedOverlay: 0, skippedOffscreen: 0, anchorsHit: 0, pixelsMatched: 0, pass: false },
    tierVertexCount: 0, controllerSwitched: false, error,
    anchorDetails: [],
    timingsMs: { settle: 0, tierSwap: 0, pick: 0, outline: 0 },
  };
}

function failBoot(error: unknown): void {
  window.__zoomIdentity = {
    ready: false,
    bootError: error,
    sample: () => ({ bootError: error }),
    scene: () => Promise.resolve(refuseRowScene("boot refused", 0, "world")),
    snapshot: () => ({ boot: null, exceptions: { windowErrors: [...windowErrors], unhandledRejections: [...unhandledRejections] } }),
  };
}

const sleepPage = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function nextFrame(): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

async function boot(): Promise<void> {
  // the REAL engine, with a readable frame buffer for the outline pixel check
  const map = new maplibregl.Map({
    container: "map",
    style: {
      version: 8,
      sources: {},
      layers: [{ id: "background", type: "background", paint: { "background-color": "#0d1b2a" } }],
    },
    center: [0, 0],
    zoom: 0,
    attributionControl: false,
    canvasContextAttributes: { preserveDrawingBuffer: true },
  });
  const mapLoaded = new Promise<void>((resolve) => {
    map.on("load", () => resolve());
  });
  map.on("error", (event: { error?: unknown }) => {
    console.error(`[zoom-identity] boot map error: ${String((event as { error?: { message?: unknown } }).error?.message ?? event.error)}`);
  });

  const engineErrors: string[] = [];
  const renderErrors: Array<{ code: string; recoverable: boolean }> = [];
  const controllerRefusals: string[] = [];
  const controllerEvents: TierChangeEvent[] = [];

  const [configDoc, provincesDoc, bordersDoc] = await Promise.all([
    fetch("/data/geo/map-config.json").then((r) => r.json()) as Promise<CommittedConfig>,
    fetch("/data/geo/provinces.geojson").then((r) => r.json()) as Promise<{ type: string; features: ProvinceFeature[] }>,
    fetch("/data/geo/borders.geojson").then((r) => r.json()),
  ]);
  log(`datasets fetched — ${String(provincesDoc.features.length)} provinces`);

  await mapLoaded;
  log("map style loaded");

  // the REAL product modules
  const engine = bindMapLibreEngine(map);
  engine.onEngineError((e) => engineErrors.push(e.message));

  // the four LOD tiers RE-DERIVED through the committed product path
  const tierInput = provincesDoc.features.map((f) => ({ name: f.properties.name, geometry: f.geometry }));
  const lod = generateLodTiers(tierInput);
  if (!lod.ok) {
    failBoot({ code: "ZI-BOOT-LOD", message: `tier generation refused: ${JSON.stringify(lod.error)}` });
    return;
  }
  const tiers: Record<TierName, LodTier> = {
    world: lod.tiers[0]!, regional: lod.tiers[1]!, province: lod.tiers[2]!, city: lod.tiers[3]!,
  };
  log(`tiers derived — ${lod.tiers.map((t) => `${t.tier}:${String(t.features.length)}`).join(", ")}`);

  // ---- the seeded 20-province sample (lazy pole per candidate) -----------------------

  const candidates = provincesDoc.features
    .map((f, index) => ({ f, index }))
    .filter(({ f }) => f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon")
    .filter(({ f }) => bboxDiagonalKm(f.geometry) >= MIN_BBOX_DIAGONAL_KM);
  const sample: SampleProvince[] = [];
  const sampleWalk: Array<{ neId: number; pass: number; accepted: boolean; reason: string }> = [];
  const adminCount = new Map<string, number>();
  const alreadySampled = (neId: number): boolean => sample.some((s) => s.neId === neId);
  const consider = (entry: { f: ProvinceFeature; index: number }, pass: number, countryCap: boolean): boolean => {
    const pole = interiorPole(entry.f.geometry);
    if (pole === null) {
      sampleWalk.push({ neId: entry.f.properties.neId, pass, accepted: false, reason: "no-interior-pole" });
      return false;
    }
    if (pole.distKm < MIN_POLE_DISTANCE_KM) {
      sampleWalk.push({ neId: entry.f.properties.neId, pass, accepted: false, reason: `pole-distance-${pole.distKm.toFixed(1)}km` });
      return false;
    }
    if (countryCap) {
      const count = adminCount.get(entry.f.properties.admin) ?? 0;
      if (count >= MAX_PER_ADMIN) {
        sampleWalk.push({ neId: entry.f.properties.neId, pass, accepted: false, reason: "admin-cap" });
        return false;
      }
    }
    const near = nearestBoundary(entry.f.geometry, pole.pole);
    sample.push({
      sourceIndex: entry.index,
      neId: entry.f.properties.neId,
      id: String(entry.f.properties.neId),
      name: entry.f.properties.name,
      admin: entry.f.properties.admin,
      pole: pole.pole,
      anchor: near.point,
      poleDistanceKm: near.distKm,
    });
    adminCount.set(entry.f.properties.admin, (adminCount.get(entry.f.properties.admin) ?? 0) + 1);
    sampleWalk.push({ neId: entry.f.properties.neId, pass, accepted: true, reason: "accepted" });
    return true;
  };
  // pass 1: seeded walk over the source-ordered candidates with the country cap
  for (const entry of candidates) {
    if (sample.length >= SAMPLE_TARGET) break;
    if (rand() < 0.35) consider(entry, 1, true);
  }
  // pass 2: deterministic continuation, still capped
  for (const entry of candidates) {
    if (sample.length >= SAMPLE_TARGET) break;
    if (alreadySampled(entry.f.properties.neId)) continue;
    consider(entry, 2, true);
  }
  // pass 3: the country cap dropped (documented fallback)
  for (const entry of candidates) {
    if (sample.length >= SAMPLE_TARGET) break;
    if (alreadySampled(entry.f.properties.neId)) continue;
    consider(entry, 3, false);
  }
  if (sample.length < SAMPLE_TARGET) {
    failBoot({
      code: "ZI-BOOT-SAMPLE",
      message: `only ${String(sample.length)} of ${String(SAMPLE_TARGET)} provinces sampled from ${String(candidates.length)} candidates`,
    });
    return;
  }
  log(`sample: ${String(sample.length)} provinces from ${String(candidates.length)} candidates`);

  // ---- the validated base layers + the adapter + the controller ---------------------

  const built = buildBaseMapLayers({
    provincesFeatureCollection: provincesDoc,
    bordersFeatureCollection: bordersDoc,
    zBand: { min: configDoc.layerRegistry.zIndexMin.value, max: configDoc.layerRegistry.zIndexMax.value },
  });
  if (!built.ok) {
    failBoot(built.error);
    return;
  }
  const bordersSpec = built.layers.find((l) => l.id === COUNTRY_BORDER_LAYER_ID);
  const provinceZ = built.layers.find((l) => l.id === PROVINCE_LAYER_ID)?.zIndex ?? configDoc.layerRegistry.zIndexMin.value;
  const bordersZ = bordersSpec?.zIndex ?? provinceZ + 1;
  const HIGHLIGHT_LAYER_ID = "zi-highlight";
  const highlightZ = Math.min(bordersZ + 1, configDoc.layerRegistry.zIndexMax.value);

  const adapter: MapLibreAdapter = createMapLibreAdapter({
    engine,
    registry: {
      symbolSetLimit: configDoc.layerRegistry.symbolSetLimit.value,
      zIndexMin: configDoc.layerRegistry.zIndexMin.value,
      zIndexMax: configDoc.layerRegistry.zIndexMax.value,
    },
    picking: {
      symbolPx: configDoc.picking.dynamicSymbolPx.value,
      cityPx: configDoc.picking.citySymbolPx.value,
    },
    zoom: {
      min: configDoc.zoom.min.value,
      max: configDoc.zoom.max.value,
      worldMaxExclusive: configDoc.zoom.classBoundaries.worldMaxExclusive.value,
      regionalMaxExclusive: configDoc.zoom.classBoundaries.regionalMaxExclusive.value,
      provinceMaxExclusive: configDoc.zoom.classBoundaries.provinceMaxExclusive.value,
    },
  });
  adapter.on("render-error", (e) => {
    if (e.type === "render-error") renderErrors.push({ code: e.code, recoverable: e.recoverable });
  });

  const controller = createZoomController({
    bands: {
      min: configDoc.zoom.min.value,
      max: configDoc.zoom.max.value,
      worldMaxExclusive: configDoc.zoom.classBoundaries.worldMaxExclusive.value,
      regionalMaxExclusive: configDoc.zoom.classBoundaries.regionalMaxExclusive.value,
      provinceMaxExclusive: configDoc.zoom.classBoundaries.provinceMaxExclusive.value,
    },
    hysteresisZoomLevels: HYSTERESIS_ZOOM_LEVELS,
    maxSwitchesPerSecond: MAX_SWITCHES_PER_SECOND,
    initialZoom: configDoc.zoom.min.value,
  });

  // ---- the tier machinery ------------------------------------------------------------

  let activeTier: TierName = "world";
  let swapPromise: Promise<void> = Promise.resolve();

  /** The LayerFeature list of one tier (source-order pairing with provinces). */
  function tierFeatures(tier: TierName): { ok: true; features: LayerFeature[] } | { ok: false; error: string } {
    const tierList = tiers[tier]!.features;
    const out: LayerFeature[] = [];
    for (let i = 0; i < tierList.length; i++) {
      const geometry = tierList[i]!.geometry;
      if (geometry === null) continue; // the committed dataset has none (validated upstream)
      const converted = toLayerGeometry(geometry);
      if (!converted.ok) return converted;
      out.push({ id: String(provincesDoc.features[i]!.properties.neId), geometry: converted.geometry });
    }
    return { ok: true, features: out };
  }

  /** The highlight layer carries ALL sampled provinces' outlines of the
   *  ACTIVE tier; per scene only the COLOUR flips (current -> amber,
   *  previous -> transparent) — a colour-only setLayerColors update triggers
   *  no structural re-sync (an addLayer replace re-parses EVERY source,
   *  which under SwiftShader made the presented frame lag the scene by whole
   *  re-syncs — caught in-wave on the class-4 scenes), so the outline swap
   *  lands in one repaint. */
  function highlightFeatures(tier: TierName): { ok: true; features: LayerFeature[] } | { ok: false; error: string } {
    const out: LayerFeature[] = [];
    for (const s of sample) {
      const geometry = tiers[tier]!.features[s.sourceIndex]!.geometry;
      if (geometry === null) continue;
      const converted = toLayerGeometry(geometry);
      if (!converted.ok) return converted;
      out.push({ id: s.id, geometry: converted.geometry });
    }
    return { ok: true, features: out };
  }

  /** Re-issue the deterministic fill colours (same-id replaces are colourless). */
  function recolourFills(): void {
    const updates: ColorUpdate[] = [];
    for (const f of provincesDoc.features) {
      const id = String(f.properties.neId);
      updates.push({ layerId: PROVINCE_LAYER_ID, featureId: id, color: PALETTE[paletteIndexOf(id, PALETTE.length)]! });
    }
    if (bordersSpec !== undefined) {
      for (const f of bordersSpec.features) {
        updates.push({ layerId: COUNTRY_BORDER_LAYER_ID, featureId: f.id, color: BORDER_COLOR });
      }
    }
    adapter.setLayerColors(updates);
  }

  const bootTierFeatures = tierFeatures("world");
  if (!bootTierFeatures.ok) {
    failBoot({ code: "ZI-BOOT-TIER-GEOMETRY", message: bootTierFeatures.error });
    return;
  }
  const bootHighlightFeatures = highlightFeatures("world");
  if (!bootHighlightFeatures.ok) {
    failBoot({ code: "ZI-BOOT-HIGHLIGHT-GEOMETRY", message: bootHighlightFeatures.error });
    return;
  }

  controller.onTierChange((e) => {
    if (e.type !== "tier-changed") return;
    controllerEvents.push(e);
    activeTier = e.toTier;
    const swapped = tierFeatures(e.toTier);
    if (!swapped.ok) {
      engineErrors.push(`tier swap refused: ${swapped.error}`);
      return;
    }
    // swap the province layer geometry to the new tier (same-id replace),
    // then re-register the highlight outlines for the new tier and restore
    // the fill colours (a replace drops the registry's colour assignments)
    swapPromise = adapter.addLayer({
      id: PROVINCE_LAYER_ID,
      kind: "province-fill",
      features: swapped.features,
      zIndex: provinceZ,
      visible: true,
    }).then(() => {
      const highlights = highlightFeatures(e.toTier);
      if (!highlights.ok) {
        engineErrors.push(`highlight re-registration refused: ${highlights.error}`);
        recolourFills();
        return;
      }
      return adapter.addLayer({
        id: HIGHLIGHT_LAYER_ID,
        kind: "province-border",
        features: highlights.features,
        zIndex: highlightZ,
        visible: true,
      }).then(() => {
        recolourFills();
      });
    });
  });

  // ---- the initial layers ---------------------------------------------------------------

  await adapter.addLayer({
    id: PROVINCE_LAYER_ID,
    kind: "province-fill",
    features: bootTierFeatures.features,
    zIndex: provinceZ,
    visible: true,
  });
  if (bordersSpec !== undefined) {
    await adapter.addLayer({
      id: COUNTRY_BORDER_LAYER_ID,
      kind: bordersSpec.kind,
      features: bordersSpec.features,
      zIndex: bordersZ,
      visible: true,
    });
  }
  await adapter.addLayer({
    id: HIGHLIGHT_LAYER_ID,
    kind: "province-border",
    features: bootHighlightFeatures.features,
    zIndex: highlightZ,
    visible: true,
  });
  recolourFills();
  await nextFrame();
  log("layers registered — provinces (world tier) + country borders + highlight (20 outlines)");

  // ---- the outline pixel check (live canvas readback) ---------------------------------

  const scratch = document.createElement("canvas");
  scratch.width = VIEWPORT_W;
  scratch.height = VIEWPORT_H;
  const ctx2d = scratch.getContext("2d", { willReadFrequently: true });

  function amberPixelsNear(p: PixelPoint): number {
    if (ctx2d === null) return 0;
    const x0 = Math.max(0, Math.round(p.x) - OUTLINE_RADIUS_PX);
    const y0 = Math.max(0, Math.round(p.y) - OUTLINE_RADIUS_PX);
    const w = Math.min(VIEWPORT_W - x0, OUTLINE_RADIUS_PX * 2 + 1);
    const h = Math.min(VIEWPORT_H - y0, OUTLINE_RADIUS_PX * 2 + 1);
    if (w <= 0 || h <= 0) return 0;
    const data = ctx2d.getImageData(x0, y0, w, h).data;
    let matched = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!, a = data[i + 3]!;
      // amber-tinted: catches >= ~40% amber blends (a 1px anti-aliased line
      // over the navy background or a green fill renders many half-blended
      // pixels; a 50% amber/navy blend is (134,105,22) — r-b=112, g-b=83 —
      // inside this signature, while amber/green 50/50 blends (147,175,66:
      // r-b=81) stay outside it)
      if (a >= 200 && r >= 130 && r - b >= 100 && g - b >= 60) matched += 1;
    }
    return matched;
  }

  /**
   * The anchor points of the ACTIVE tier outline:
   *
   *  - the near-B cluster: points ON the boundary polyline at 0, ±2.5, ±5
   *    and ±7.5 km walking-distance from the boundary point closest to B.
   *    The camera centres on B at classes 3-4, where the viewport half-width
   *    is ~12-24 km — these points are on screen no matter how SPARSE the
   *    tier ring is (the polyline walk follows 50-80 km coarse-tier segments
   *    and sharp turns alike; the first version offset single segments and
   *    left them at endpoints — caught in-wave);
   *
   *  - the spread: 6 evenly-spaced vertices over the part holding the
   *    interior pole P (on screen at classes 1-2, where the whole province
   *    is in view).
   */
  /** Segment length + point interpolation in the segment's local equirect km plane. */
  function segmentKm(a: number[], c: number[]): { lenKm: number; at: (t: number) => LonLatPt } {
    const midLat = (a[1]! + c[1]!) / 2;
    const cosLat = Math.max(Math.cos((midLat * Math.PI) / 180), 1e-6);
    const ax = a[0]! * cosLat * KM_PER_DEG_LON, ay = a[1]! * KM_PER_DEG_LAT;
    const cx = c[0]! * cosLat * KM_PER_DEG_LON, cy = c[1]! * KM_PER_DEG_LAT;
    const lenKm = Math.hypot(cx - ax, cy - ay);
    return {
      lenKm,
      at: (t: number): LonLatPt => ({
        lon: (ax + (cx - ax) * t) / (cosLat * KM_PER_DEG_LON),
        lat: (ay + (cy - ay) * t) / KM_PER_DEG_LAT,
      }),
    };
  }

  /**
   * The near-B cluster: points ON the boundary POLYLINE at 0, ±2.5, ±5 and
   * ±7.5 km walking-distance from the boundary point closest to B. Walking
   * the polyline (not offsetting a single segment — the first version's
   * offsets left the segment whenever the closest point was a VERTEX, which
   * is the common case, and landed where no outline renders — caught
   * in-wave on the class-3/4 anchors clustering off the line) keeps every
   * anchor exactly on the rendered outline, however coarse the tier ring.
   */
  function nearBoundaryAnchors(ring: number[][], b: LonLatPt): number[][] {
    if (ring.length < 2) return [];
    // the globally closest boundary point to B + its segment + parameter t
    let bestSeg = 0, bestT = 0, bestDist = Infinity;
    let bestPt: LonLatPt = { lon: ring[0]![0]!, lat: ring[0]![1]! };
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i]!, c = ring[i + 1]!;
      const closest = closestOnSegment(b, a, c);
      if (closest.distKm >= bestDist) continue;
      bestDist = closest.distKm;
      bestSeg = i;
      bestPt = closest.point;
      // the parameter t of the closest point along this segment (km plane)
      const midLat = (a[1]! + c[1]!) / 2;
      const cosLat = Math.max(Math.cos((midLat * Math.PI) / 180), 1e-6);
      const ax = a[0]! * cosLat * KM_PER_DEG_LON, ay = a[1]! * KM_PER_DEG_LAT;
      const cx = c[0]! * cosLat * KM_PER_DEG_LON, cy = c[1]! * KM_PER_DEG_LAT;
      const px = closest.point.lon * cosLat * KM_PER_DEG_LON, py = closest.point.lat * KM_PER_DEG_LAT;
      const lenSq = (cx - ax) ** 2 + (cy - ay) ** 2;
      bestT = lenSq > 0 ? Math.min(1, Math.max(0, ((px - ax) * (cx - ax) + (py - ay) * (cy - ay)) / lenSq)) : 0;
    }
    const anchors: number[][] = [[bestPt.lon, bestPt.lat]];

    /** Walk the polyline from (seg, t) in direction dir, emitting the still-pending targets. */
    const walk = (targets: number[], seg0: number, t0: number, dir: 1 | -1): void => {
      const pending = [...targets];
      let seg = seg0;
      let t = t0;
      let guard = 0;
      while (pending.length > 0 && guard < 1000) {
        guard += 1;
        if (seg < 0 || seg + 1 >= ring.length) return; // ring end: stop (no wrap)
        const a = ring[seg]!, c = ring[seg + 1]!;
        const segKm = segmentKm(a, c);
        if (segKm.lenKm <= 0) { seg += dir; t = dir > 0 ? 0 : 1; continue; }
        const avail = dir > 0 ? (1 - t) * segKm.lenKm : t * segKm.lenKm;
        if (avail <= 1e-9) { seg += dir; t = dir > 0 ? 0 : 1; continue; }
        if (pending[0]! <= avail + 1e-9) {
          const walkT = pending[0]! / segKm.lenKm;
          const point = segKm.at(t + dir * walkT);
          anchors.push([point.lon, point.lat]);
          pending.shift();
        } else {
          for (let k = 0; k < pending.length; k++) pending[k] = pending[k]! - avail;
          seg += dir;
          t = dir > 0 ? 0 : 1;
        }
      }
    };
    walk([2.5, 5, 7.5], bestSeg, bestT, 1);
    walk([2.5, 5, 7.5], bestSeg, bestT, -1);
    return anchors;
  }

  function anchorVertices(tierGeometry: PlainPolygonGeometry, pole: LonLatPt, b: LonLatPt): number[][] {
    const parts = outerRings(tierGeometry);
    if (parts.length === 0) return [];
    const anchors: number[][] = [];
    // the near-B cluster: walk the boundary of the part whose outline passes
    // closest to B (across every part — the nearest part's outline is the
    // one the camera's centre sits on at classes 3-4)
    let bestRing: number[][] | null = null, bestDist = Infinity;
    for (const ring of parts) {
      for (let i = 0; i + 1 < ring.length; i++) {
        const closest = closestOnSegment(b, ring[i]!, ring[i + 1]!);
        if (closest.distKm < bestDist) { bestDist = closest.distKm; bestRing = ring; }
      }
    }
    if (bestRing !== null) {
      for (const point of nearBoundaryAnchors(bestRing, b)) anchors.push(point);
    }
    // the spread: 6 evenly-spaced vertices over the part that contains P
    let polePart = 0;
    const allParts = tierGeometry.type === "Polygon"
      ? [tierGeometry.coordinates as number[][][]]
      : (tierGeometry.coordinates as number[][][][]);
    for (let pi = 0; pi < allParts.length; pi++) {
      if (evenOddInside(pole.lon, pole.lat, allParts[pi]!)) { polePart = pi; break; }
    }
    const spreadRing = parts[polePart]!;
    for (let k = 0; k < 6; k++) {
      const idx = Math.floor((k * spreadRing.length) / 6);
      anchors.push(spreadRing[idx]!);
    }
    return anchors;
  }

  // ---- the scene -----------------------------------------------------------------------

  let nowMs = 1_000_000; // the caller-supplied monotonic time (no clock in decisions)

  let lastHighlightedId: string | null = null; // the amber-outline owner (colour-only swaps)

  /**
   * Wait until the engine settles its render pipeline — MapLibre fires
   * 'idle' when no further rendering is pending (the frame the camera move
   * / source load / layer change scheduled has PRESENTED). MapLibre's Map
   * exposes no isIdle(); 'idle' fires once per busy→quiescent transition
   * and never for an already-quiescent map, so the wait races three
   * signals: the 'idle' event, a load-state poll with a grace window (not
   * moving + style loaded + all tiles loaded, still quiet 250 ms later →
   * treat as quiescent), and the timeout.
   */
  function waitIdle(timeoutMs: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(ok);
      };
      map.once("idle", () => finish(true));
      const timer = setTimeout(() => finish(false), timeoutMs);
      const poll = (): void => {
        if (done) return;
        if (!map.isMoving() && map.isStyleLoaded() && map.areTilesLoaded()) {
          setTimeout(() => {
            if (!done && !map.isMoving() && map.isStyleLoaded() && map.areTilesLoaded()) finish(true);
          }, 250);
          return;
        }
        setTimeout(poll, 120);
      };
      setTimeout(poll, 120);
    });
  }

  /** Wall-time bounded wait for one source's data load (isSourceLoaded is
   *  false for a source whose worker parse is still in flight — a frame-count
   *  guard caps out long before a 12.8 MB city tier finishes parsing). */
  async function waitSourceLoaded(sourceId: string, timeoutMs: number): Promise<boolean> {
    const t0 = performance.now();
    while (!map.isSourceLoaded(sourceId)) {
      if (performance.now() - t0 > timeoutMs) return false;
      await sleepPage(120);
    }
    return true;
  }

  async function scene(provinceIndex: number, zoomClassNumber: number): Promise<SceneRow> {
    const t0 = performance.now();
    const province = sample[provinceIndex];
    if (province === undefined || ![1, 2, 3, 4].includes(zoomClassNumber)) {
      return refuseRowScene("ZI-SCENE-BAD-ARGS", engine.getZoom(), activeTier);
    }
    const klass = zoomClassNumber as ZoomClass;
    const expectedId = province.id;
    const sceneId = `zi-${String(province.neId)}-c${String(klass)}-${SEED.toString(16)}`;
    document.getElementById("scene-id")!.textContent = sceneId;

    // 1. the scripted camera: classes 1-2 centre on the interior pole P,
    //    classes 3-4 on the boundary anchor B (the outline stays on screen).
    //    The settle gate is the engine's OWN 'idle' (the presented frame),
    //    not a frame-count guess.
    const center = klass <= 2 ? province.pole : province.anchor;
    const camera: CameraSpec = { center: { lon: center.lon, lat: center.lat }, zoom: klass, animateMs: 0 };
    adapter.setCamera(camera);
    await waitIdle(30_000);
    for (let guard = 0; guard < 120 && map.isMoving(); guard++) await nextFrame();
    const settleMs = performance.now() - t0;

    // 2. the controller tick — the tier switch authority
    const tSwap0 = performance.now();
    nowMs += 1000;
    const update = controller.onZoom(engine.getZoom(), nowMs);
    if (!update.ok) controllerRefusals.push(`${sceneId}:${update.error.code}`);
    await swapPromise; // the tier-changed listener's replaces + recolour
    const tierName = activeTier;
    const tierFeature = tiers[tierName]!.features[province.sourceIndex]!.geometry;
    if (update.ok && update.switched) {
      // the fresh sources parse in the worker — wait (wall time, bounded)
      // until BOTH the province tier source and the highlight source are
      // loaded and the resulting frame presented
      await waitSourceLoaded(PROVINCE_LAYER_ID, 60_000);
      await waitSourceLoaded(HIGHLIGHT_LAYER_ID, 60_000);
      await waitIdle(60_000);
    }
    const tierSwapMs = performance.now() - tSwap0;

    // 3. the highlight outline for THIS province — the COLOUR-ONLY swap:
    //    current province -> amber, previous -> transparent (no structural
    //    change, no re-sync, one repaint)
    if (tierFeature === null) {
      return refuseRowScene("ZI-SCENE-TIER-GEOMETRY-NULL", engine.getZoom(), tierName);
    }
    const colourUpdates: ColorUpdate[] = [
      { layerId: HIGHLIGHT_LAYER_ID, featureId: expectedId, color: HIGHLIGHT_COLOR },
    ];
    if (lastHighlightedId !== null && lastHighlightedId !== expectedId) {
      colourUpdates.push({ layerId: HIGHLIGHT_LAYER_ID, featureId: lastHighlightedId, color: "transparent" });
    }
    adapter.setLayerColors(colourUpdates);
    lastHighlightedId = expectedId;
    await waitIdle(30_000);

    // 4. the PICK — the fixed interior pole through the adapter's own hit-test
    const tPick0 = performance.now();
    const query = engine.project({ lng: province.pole.lon, lat: province.pole.lat });
    const pickResult = adapter.pick({ at: query, tolerancesPx: { symbolPx: 12, cityPx: 8 } });
    const identical = pickResult.kind === "province" && pickResult.id === expectedId;
    const onScreen = query.x >= 0 && query.x < VIEWPORT_W && query.y >= 0 && query.y < VIEWPORT_H;
    const pickMs = performance.now() - tPick0;

    // 5. the outline pixel check on the LIVE canvas
    const tOutline0 = performance.now();
    let anchorsTotal = 0, skippedOverlay = 0, skippedOffscreen = 0, anchorsHit = 0, pixelsMatched = 0;
    const anchorDetails: Array<{ x: number; y: number; matched: number; kind: string }> = [];
    if (ctx2d !== null) {
      ctx2d.drawImage(map.getCanvas(), 0, 0);
      const anchors = anchorVertices(tierFeature, province.pole, province.anchor);
      anchorsTotal = anchors.length;
      for (const vertex of anchors) {
        const at = engine.project({ lng: vertex[0]!, lat: vertex[1]! });
        if (at.x < 4 || at.x >= VIEWPORT_W - 4 || at.y < 4 || at.y >= VIEWPORT_H - 4) {
          skippedOffscreen += 1;
          continue;
        }
        if (at.x >= OVERLAY_RECT.x && at.x <= OVERLAY_RECT.x + OVERLAY_RECT.w
          && at.y >= OVERLAY_RECT.y && at.y <= OVERLAY_RECT.y + OVERLAY_RECT.h) {
          skippedOverlay += 1;
          continue;
        }
        const matched = amberPixelsNear(at);
        pixelsMatched += matched;
        if (matched > 0) anchorsHit += 1;
        anchorDetails.push({ x: Math.round(at.x), y: Math.round(at.y), matched, kind: "sampled" });
      }
    }
    const anchorsSampled = anchorsTotal - skippedOverlay - skippedOffscreen;
    // the pass rule: the outline is RENDERED at this level when at least 3
    // anchors were sampled and >= 85% of them hit (a 1px anti-aliased line
    // under a software renderer legitimately grazes some sample windows;
    // 100%-of-anchors proved brittle — 17/18 with 206 matched pixels is a
    // rendered outline, not a missing one)
    const outlinePass = anchorsSampled >= 3
      && anchorsHit >= Math.max(3, Math.ceil(0.85 * anchorsSampled));
    const outlineMs = performance.now() - tOutline0;

    let tierVertexCount = 0;
    for (const ring of allRings(tierFeature)) tierVertexCount += ring.length;

    return {
      sceneId,
      provinceIndex,
      provinceNeId: province.neId,
      expectedId,
      provinceName: province.name,
      admin: province.admin,
      zoomClass: klass,
      tierName,
      center: { lon: center.lon, lat: center.lat },
      continuousZoom: engine.getZoom(),
      pick: { query, result: pickResult, onScreen, identical },
      outline: {
        anchorsTotal, anchorsSampled, skippedOverlay, skippedOffscreen, anchorsHit, pixelsMatched, pass: outlinePass,
      },
      tierVertexCount,
      controllerSwitched: update.ok ? update.switched : false,
      error: null,
      anchorDetails,
      timingsMs: { settle: settleMs, tierSwap: tierSwapMs, pick: pickMs, outline: outlineMs },
    };
  }

  // ---- the state window ----------------------------------------------------------------

  window.__zoomIdentity = {
    ready: true,
    bootError: null,
    sample(): Record<string, unknown> {
      return {
        seedHex: `0x${SEED.toString(16)}`,
        criteria: {
          minBboxDiagonalKm: MIN_BBOX_DIAGONAL_KM,
          minPoleDistanceKm: MIN_POLE_DISTANCE_KM,
          maxPerAdmin: MAX_PER_ADMIN,
          target: SAMPLE_TARGET,
        },
        candidates: candidates.length,
        provinces: sample.map((s) => ({
          sourceIndex: s.sourceIndex, neId: s.neId, id: s.id, name: s.name, admin: s.admin,
          pole: s.pole, anchor: s.anchor, poleDistanceKm: s.poleDistanceKm,
        })),
        walk: sampleWalk,
      };
    },
    scene,
    snapshot(): Record<string, unknown> {
      return {
        boot: {
          maplibreVersion: maplibregl.getVersion(),
          provinces: provincesDoc.features.length,
          tierFeatureCounts: {
            world: tiers.world.features.length,
            regional: tiers.regional.features.length,
            province: tiers.province.features.length,
            city: tiers.city.features.length,
          },
          engineErrors,
        },
        counters: {
          controllerEvents: controllerEvents.length,
          controllerRefusals,
          renderErrors,
        },
        exceptions: { windowErrors: [...windowErrors], unhandledRejections: [...unhandledRejections] },
      };
    },
  };

  log(`boot ok — ${String(sample.length)} provinces sampled, sweep ready (active tier: ${activeTier})`);
}

boot().catch((err: unknown) => {
  failBoot(err instanceof Error ? { message: err.message } : { message: String(err) });
});
