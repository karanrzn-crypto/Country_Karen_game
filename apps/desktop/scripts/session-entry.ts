/**
 * apps/desktop/scripts/session-entry.ts — the browser side of the base-map
 * scripted session (WBS-008058 acceptance evidence; bundled by the driver
 * with esbuild and served to a SwiftShader Chromium page).
 *
 * WHAT RUNS HERE. The REAL production modules of the desktop edge — the
 * engine binding, the base-map data pipeline, the view assembly and the
 * keyboard controller (apps/desktop/src/map/*) — plus the REAL MapLibre GL
 * JS map (maplibre-gl@6.22.0, the pinned engine) on the REAL committed
 * datasets (data/geo/provinces.geojson + borders.geojson + the
 * map-config.json tuning file). No fakes, no shims: this page is the
 * assembled base world map view itself.
 *
 * THE PAGE'S PART OF THE SCRIPTED SESSION. The page does everything that
 * needs the live objects: boot (map + layers + boot camera), the ONE
 * batched recolour of 100% of the 4,589 provinces with a full
 * getFeatureState readback, and a state window the DRIVER drives the rest
 * through — real pointer drags and wheel zooms (Playwright mouse on the
 * canvas) and real keyboard presses (Playwright keyboard to the
 * document), exactly the two input paths of the acceptance.
 *
 * STATE WINDOW (window.__baseMapSession). The driver polls:
 *   ready            — the boot finished (or bootError carries the typed refusal)
 *   snapshot()       — one plain-data dump: camera, event counters, the
 *                      collected window errors / unhandled rejections,
 *                      render-error codes, recolour statistics
 *   recolour(batch)  — issue the next ONE-batch scripted recolour
 *                      (a deterministic palette variant per batch; every
 *                      batch's issued colours are RECORDED so the readback
 *                      compares against what was actually sent, never a
 *                      re-derived guess) and return its stats with a
 *                      500-province seeded spot-check readback
 * The page NEVER decides pass/fail — the driver owns the verdict and the
 * artifact; the page only reports measured truth.
 *
 * DETERMINISM. The scripted colours and the spot-check indices come from
 * the page's seeded xorshift32 (the seed arrives in the query string —
 * one stream for the whole session, consumed in a fixed order). No clock
 * in any decision, no Math.random anywhere.
 */
import * as maplibregl from "maplibre-gl";
// MapLibre v6 runs its vector pipeline in a dedicated worker loaded from a
// URL — the esbuild bundle inlines the library but NOT the worker file, so
// point the engine at the copy the session server serves from the pinned
// root dependency (set BEFORE the first Map is constructed).
maplibregl.setWorkerUrl("/node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs");
console.log("[session] entry module executing");
import {
  bindMapLibreEngine,
  buildBaseMapLayers,
  createBaseMapView,
  createKeyboardCameraController,
  PROVINCE_LAYER_ID,
} from "../src/map/index.ts";
import type { ColorUpdate } from "@farmandeh/render-map/src/index.ts";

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

const log = (...a: unknown[]): void => console.log("[session]", ...a);

// ---- the error collectors (live from the first line) ----------------------------------

const windowErrors: string[] = [];
const unhandledRejections: string[] = [];
window.addEventListener("error", (event: ErrorEvent) => {
  windowErrors.push(event.message);
});
window.addEventListener("unhandledrejection", (event: PromiseRejectionEvent) => {
  unhandledRejections.push(String(event.reason));
});

// ---- the session state window ----------------------------------------------------------

interface ReadbackSample { checked: number; matched: number; mismatchedIds: string[] }

interface SessionState {
  ready: boolean;
  bootError: unknown;
  camera(): { lon: number; lat: number; continuousZoom: number; zoomClass: number };
  recolour(batch: number): Promise<{ batchMs: number; fullReadback: ReadbackSample | null; spotReadback: ReadbackSample }>;
  snapshot(): Record<string, unknown>;
}

declare global {
  interface Window {
    __baseMapSession?: SessionState;
  }
}

// ---- boot ------------------------------------------------------------------------------

interface ConfigParameter { value: number; unit: string }
interface CommittedConfig {
  zoom: { min: ConfigParameter; max: ConfigParameter; classBoundaries: { worldMaxExclusive: ConfigParameter; regionalMaxExclusive: ConfigParameter; provinceMaxExclusive: ConfigParameter } };
  picking: { dynamicSymbolPx: ConfigParameter; citySymbolPx: ConfigParameter };
  layerRegistry: { symbolSetLimit: ConfigParameter; zIndexMin: ConfigParameter; zIndexMax: ConfigParameter };
}

const PALETTE = ["#1b4332", "#2d6a4f", "#40916c", "#52796f", "#76c893", "#95d5b2"] as const;
const SPOT_CHECKS = 500;

async function nextFrame(): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

async function boot(): Promise<void> {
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
  });
  // subscribe the style-load promise IMMEDIATELY — the trivial background
  // style loads in milliseconds, long before the dataset fetches below
  // finish, and 'load' fires exactly once
  const mapLoaded = new Promise<void>((resolve) => {
    map.on("load", () => resolve());
  });
  map.on("error", (event: { error?: unknown }) => {
    console.error(`[session] boot map error: ${String((event as { error?: { message?: unknown } }).error?.message ?? event.error)}`);
  });

  const engineErrors: string[] = [];
  const layerReadyEvents: string[] = [];
  const renderErrors: Array<{ code: string; recoverable: boolean }> = [];
  const counters = { cameraChanged: 0, pickHover: 0, provinceHovered: 0 };

  const [configDoc, provincesDoc, bordersDoc] = await Promise.all([
    fetch("/data/geo/map-config.json").then((r) => r.json()) as Promise<CommittedConfig>,
    fetch("/data/geo/provinces.geojson").then((r) => r.json()),
    fetch("/data/geo/borders.geojson").then((r) => r.json()),
  ]);
  console.log("[session] datasets fetched");

  // wait for the style to be live before assembling (sources ride the style)
  await mapLoaded;
  console.log("[session] map style loaded");

  // the REAL production modules, in assembly order
  const engine = bindMapLibreEngine(map);
  engine.onEngineError((e) => engineErrors.push(e.message));
  const built = buildBaseMapLayers({
    provincesFeatureCollection: provincesDoc,
    bordersFeatureCollection: bordersDoc,
    zBand: { min: configDoc.layerRegistry.zIndexMin.value, max: configDoc.layerRegistry.zIndexMax.value },
  });
  if (!built.ok) {
    failBoot(built.error);
    return;
  }
  console.log(`[session] layers built — ${String(built.counts.provinces)} provinces / ${String(built.counts.countries)} countries`);
  const view = await createBaseMapView({
    engine,
    config: {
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
    },
    layers: built.layers,
    initialCamera: { center: { lon: 0, lat: 0 }, zoom: 1, animateMs: 0 },
  });
  if (!view.ok) {
    failBoot(view.error);
    return;
  }
  // the narrowed view — the closures below capture THIS, not the union
  const mapView = view;

  mapView.map.on("layer-ready", (e) => {
    if (e.type === "layer-ready") layerReadyEvents.push(e.layerId);
  });
  mapView.map.on("camera-changed", (e) => {
    if (e.type === "camera-changed") counters.cameraChanged += 1;
  });
  mapView.map.on("pick-hover", (e) => {
    if (e.type === "pick-hover") counters.pickHover += 1;
  });
  mapView.map.mapEvents.on("province-hovered", (e) => {
    if (e.type === "province-hovered") counters.provinceHovered += 1;
  });
  mapView.map.on("render-error", (e) => {
    if (e.type === "render-error") renderErrors.push({ code: e.code, recoverable: e.recoverable });
  });

  // the keyboard path — the document target, edge-owned interaction parameters
  const keyboard = createKeyboardCameraController({
    map: mapView.map,
    target: document,
    panDegByClass: { c1: 60, c2: 20, c3: 6, c4: 2 },
    animateMs: 120,
    initialCamera: { center: { lon: 0, lat: 0 }, zoom: 1 },
  });

  const provinceIds = built.layers[0]!.features.map((f) => f.id);
  const issuedBatches: Array<Map<string, string>> = [];

  /**
   * Issue ONE scripted recolour batch: a deterministic palette variant per
   * batch, every issued colour RECORDED, then read back from the engine's
   * own per-feature state store. Batch 0 reads back EVERY province (the
   * acceptance's 100%); later batches spot-check 500 seeded provinces.
   */
  async function recolour(batch: number): Promise<{ batchMs: number; fullReadback: ReadbackSample | null; spotReadback: ReadbackSample }> {
    const issued = new Map<string, string>();
    const updates: ColorUpdate[] = [];
    for (const id of provinceIds) {
      const color = PALETTE[(Math.floor(rand() * PALETTE.length) + batch) % PALETTE.length]!;
      issued.set(id, color);
      updates.push({ layerId: PROVINCE_LAYER_ID, featureId: id, color });
    }
    const t0 = performance.now();
    mapView.map.setLayerColors(updates); // the ONE scripted update — 100% of provinces
    const batchMs = performance.now() - t0;
    issuedBatches[batch] = issued;
    await nextFrame();

    const readback = (ids: readonly string[]): ReadbackSample => {
      let matched = 0;
      const mismatchedIds: string[] = [];
      for (const id of ids) {
        const state = map.getFeatureState({ source: PROVINCE_LAYER_ID, id });
        if (state && state.color === issued.get(id)) matched += 1;
        else mismatchedIds.push(id);
      }
      return { checked: ids.length, matched, mismatchedIds: mismatchedIds.slice(0, 10) };
    };

    const fullReadback = batch === 0 ? readback(provinceIds) : null;
    // seeded spot indices into this batch's issued map
    const spotIds: string[] = [];
    for (let i = 0; i < Math.min(SPOT_CHECKS, provinceIds.length); i++) {
      spotIds.push(provinceIds[Math.floor(rand() * provinceIds.length)]!);
    }
    return { batchMs, fullReadback, spotReadback: readback(spotIds) };
  }

  // ---- the state window the driver drives ------------------------------------------
  const recolourLog: Array<{ batchMs: number; fullReadback: ReadbackSample | null; spotReadback: ReadbackSample }> = [];
  const bootSnapshot = {
    maplibreVersion: maplibregl.getVersion(),
    provinces: provinceIds.length,
    countries: built.counts.countries,
    bootCameraClass: mapView.camera().zoomClass,
    layerReadyEvents,
    engineErrors,
  };

  window.__baseMapSession = {
    ready: true,
    bootError: null,
    camera(): { lon: number; lat: number; continuousZoom: number; zoomClass: number } {
      const center = map.getCenter();
      return { lon: center.lng, lat: center.lat, continuousZoom: map.getZoom(), zoomClass: mapView.camera().zoomClass };
    },
    async recolour(batch: number) {
      const result = await recolour(batch);
      recolourLog.push(result);
      return result;
    },
    snapshot(): Record<string, unknown> {
      return {
        boot: bootSnapshot,
        camera: window.__baseMapSession?.camera(),
        counters: { ...counters, keyboardMoves: keyboard.movesIssued() },
        renderErrors: [...renderErrors],
        recolour: {
          batches: recolourLog.length,
          firstBatchMs: recolourLog[0]?.batchMs ?? 0,
          maxBatchMs: recolourLog.reduce((m, r) => Math.max(m, r.batchMs), 0),
          lastBatchMs: recolourLog.length > 0 ? recolourLog[recolourLog.length - 1]!.batchMs : 0,
          fullReadback: recolourLog[0]?.fullReadback ?? null,
          spotChecks: {
            checked: recolourLog.reduce((s, r) => s + r.spotReadback.checked, 0),
            matched: recolourLog.reduce((s, r) => s + r.spotReadback.matched, 0),
          },
        },
        exceptions: { windowErrors: [...windowErrors], unhandledRejections: [...unhandledRejections] },
      };
    },
  };

  // batch 0 rides the boot: the acceptance recolour with its full readback
  const first = await recolour(0);
  recolourLog.push(first);
  log(
    `boot ok — ${String(provinceIds.length)} provinces, ${String(built.counts.countries)} countries, ` +
    `recolour batch0 ${String(Math.round(first.batchMs))}ms, ` +
    `readback ${String(first.fullReadback?.matched)}/${String(first.fullReadback?.checked)}`,
  );
}

function failBoot(error: unknown): void {
  window.__baseMapSession = {
    ready: false,
    bootError: error,
    camera: () => ({ lon: 0, lat: 0, continuousZoom: 0, zoomClass: 0 }),
    recolour: () => Promise.resolve({ batchMs: 0, fullReadback: null, spotReadback: { checked: 0, matched: 0, mismatchedIds: [] } }),
    snapshot: () => ({ boot: null, exceptions: { windowErrors: [...windowErrors], unhandledRejections: [...unhandledRejections] } }),
  };
}

boot().catch((err: unknown) => {
  failBoot(err instanceof Error ? { message: err.message } : { message: String(err) });
});
