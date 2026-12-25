/**
 * packages/render-map/spikes/maplibre/uix-gates.page.js — MapLibre GL JS
 * UIX render-gate spike, browser side. Dedicated harness for the two
 * remaining P02 tasks, run with the EXACT acceptance parameters:
 *
 *   WBS-038031 — "Spike MapLibre rendering gate for 4000 polygons and
 *                 2000 dynamic symbols": 4,000 province polygons + 2,000
 *                 dynamic symbols updated EVERY frame (worst case) + slow
 *                 pan; 3 x 60 s runs; median >= 60 FPS.
 *   WBS-038032 — "Spike recolouring 4500 provinces within 16 ms":
 *                 full 4,500-province world; 100 recolour batches
 *                 (4,500 setFeatureState calls each); p95 <= 16 ms;
 *                 timing histogram recorded.
 *
 * Phases (driver passes ?seed=0x..&quick=0|1):
 *   0. boot map with the 4,000-polygon subset + determinism check
 *   1. warm-up pan (5 s, symbols updating per frame; samples discarded)
 *   2. WBS-038031 — 3 x 60 s FPS runs (8-layer config, 2,000 symbols/frame)
 *   3. swap source to the full 4,500-province world (setData cost
 *      disclosed separately; not part of any gate timing)
 *   4. WBS-038032 — 100 recolour batches with per-run timings + histogram
 *      (recolour-batch = the setLayerColors call path, matching the
 *      world-gates gate-3 protocol; applied-until-render recorded as
 *      engineering info) + 10-run frame-isolation annex
 *
 * Geometry is the deterministic synthetic world of ../synthetic-world.js
 * (splitmix64 from the driver seed; no Math.random). The 4,000-polygon
 * subset is the first 4,000 provinces of the 4,500-province build —
 * disclosed here and in the artifact protocol (grid subset, ~153 of 173
 * countries present).
 *
 * Result is posted as window.__spikeResult (JSON) + __spikeDone = true.
 * On any phase error: window.__spikeError is set and the run is a crash
 * (driver records SPIKE_CRASHED — no partial verdicts).
 */
import { Rng, buildProvinces, buildSymbols, measureFps, sleep }
  from "../synthetic-world.js";

const qs = new URLSearchParams(location.search);
const SEED = BigInt(qs.get("seed") ?? "1");
const QUICK = qs.get("quick") === "1";
const T_RUN = QUICK ? 5000 : 60_000;      // per-run duration (60 s per WBS-038031)
const N_FPS_RUNS = QUICK ? 2 : 3;
const N_POLYGONS = 4000;                  // WBS-038031 exact parameter
const RECOLOUR_RUNS = QUICK ? 35 : 100;   // 100 runs per WBS-038032
const HIST_BIN_MS = 0.5;                  // histogram bin width (ms)

const log = (...a) => console.log("[spike]", ...a);
const post = (obj) => { window.__spikeResult = obj; window.__spikeDone = true; };
const fail = (phase, err) => {
  window.__spikeError = { phase, message: String(err?.stack ?? err) };
  window.__spikeDone = true;
};

function histogram(values, binMs) {
  const nBins = Math.max(1, Math.ceil(Math.max(...values) / binMs) + 1);
  const counts = new Array(nBins).fill(0);
  for (const v of values) counts[Math.min(nBins - 1, Math.floor(v / binMs))]++;
  return { binMs, bins: counts.map((c, i) => ({ fromMs: i * binMs, toMs: (i + 1) * binMs, count: c })) };
}
function median(v) { const s = [...v].sort((a, b) => a - b); return s[Math.floor(0.5 * (s.length - 1))]; }

try {
  const maplibregl = await import("/node_modules/maplibre-gl/dist/maplibre-gl.mjs");
  const ENGINE_VERSION = maplibregl.version ?? "6.22.0 (package.json pinned)";

  // ---------------------------------------------------------- world build
  const rng = new Rng(SEED);
  const { provinces, countryOf } = buildProvinces(rng);
  const symbols = buildSymbols(new Rng(SEED + 1n));
  const symPos = new Float64Array(symbols.n * 2);

  const toFC = (n) => ({
    type: "FeatureCollection",
    features: Array.from({ length: n }, (_, id) => ({
      type: "Feature", id,
      properties: { country: countryOf[id], c: id % 16 },
      geometry: { type: "Polygon", coordinates: provinces[id] },
    })),
  });
  const provinceFC4000 = toFC(N_POLYGONS);           // WBS-038031 subset
  const provinceFC4500 = toFC(provinces.length);      // WBS-038032 full world
  const vertexTotal4000 = provinceFC4000.features
    .reduce((a, f) => a + f.geometry.coordinates.flat().length / 2, 0);

  const symbolFC = (frame) => {
    symbols.position(frame, symPos);
    return {
      type: "FeatureCollection",
      features: Array.from({ length: symbols.n }, (_, i) => ({
        type: "Feature", id: i,
        properties: { kind: i % 3 },
        geometry: { type: "Point", coordinates: [symPos[i * 2], symPos[i * 2 + 1]] },
      })),
    };
  };

  const COLOR_STOPS = [];
  for (let k = 0; k < 16; k++) COLOR_STOPS.push(k, `hsl(${(k * 23) % 360}, 55%, 52%)`);
  const FILL_COLOR = ["interpolate", ["linear"], ["coalesce", ["feature-state", "c"], 0], ...COLOR_STOPS];

  // same 8-layer configuration as the world-gates gate-1 protocol
  // (comparability disclosed in the artifact protocol)
  const BASE_LAYERS = [
    { id: "provinces-fill", type: "fill", source: "provinces", paint: { "fill-color": FILL_COLOR, "fill-opacity": 0.85 } },
    { id: "provinces-border", type: "line", source: "provinces", paint: { "line-color": "#28354d", "line-width": 0.35 } },
    { id: "country-border", type: "line", source: "provinces", paint: { "line-color": "#0e1524", "line-width": 1.4 }, filter: ["<=", ["id"], 4499] },
    { id: "selection", type: "fill", source: "provinces", paint: { "fill-color": "#ffd700", "fill-opacity": 0.5 }, filter: ["==", ["id"], 1234] },
    { id: "hover", type: "fill", source: "provinces", paint: { "fill-color": "#ffffff", "fill-opacity": 0.25 }, filter: ["==", ["id"], 2345] },
    { id: "units", type: "circle", source: "symbols", paint: { "circle-radius": 4, "circle-color": "#e5484d" }, filter: ["==", ["get", "kind"], 0] },
    { id: "fleets", type: "circle", source: "symbols", paint: { "circle-radius": 4.5, "circle-color": "#46a758" }, filter: ["==", ["get", "kind"], 1] },
    { id: "chokepoints", type: "circle", source: "symbols", paint: { "circle-radius": 5, "circle-color": "#f5a524" }, filter: ["==", ["get", "kind"], 2] },
  ];

  // ---------------------------------------------------------- map boot (4,000)
  const map = new maplibregl.Map({
    container: "map",
    style: {
      version: 8,
      sources: {
        provinces: { type: "geojson", data: provinceFC4000 },
        symbols: { type: "geojson", data: symbolFC(0) },
      },
      layers: BASE_LAYERS,
    },
    center: [5, 10], zoom: 1.15, antialias: false,
    attributionControl: false, fadeDuration: 0,
    maxZoom: 18, minZoom: 0.5,
  });
  await new Promise((res, rej) => { map.on("load", res); map.on("error", (e) => rej(new Error("map error: " + e?.error?.message))); });
  for (let id = 0; id < N_POLYGONS; id++) {
    map.setFeatureState({ source: "provinces", id }, { c: id % 16 });
  }
  await sleep(QUICK ? 500 : 1500);
  log("map loaded (4000 polygons)");

  const result = {
    engine: "maplibre-gl", engineVersion: maplibregl.version,
    protocol038031: {
      polygons: N_POLYGONS, dynamicSymbols: symbols.n,
      fpsRuns: N_FPS_RUNS, runSeconds: T_RUN / 1000,
      symbolUpdate: "every frame (worst case) + slow pan 0.9 deg/s",
      layers: BASE_LAYERS.length,
      geometryNote: "first 4000 provinces of the deterministic 4500-province synthetic world (grid subset; ~153 of 173 countries)",
      vertexTotal: vertexTotal4000,
    },
    protocol038032: {
      provinces: provinces.length, runs: RECOLOUR_RUNS,
      path: "batch of 4500 setFeatureState calls (setLayerColors call path)",
      histogramBinMs: HIST_BIN_MS,
    },
    determinism: {
      polygonCount: N_POLYGONS,
      symbolCount: symbols.n,
      symbolChecksum100: symbols.checksum(100),
      countryCount4000: new Set(Array.from(countryOf.slice(0, N_POLYGONS))).size,
      countryCountFull: new Set(countryOf).size,
    },
  };

  // ------------------------------------------- phase 1: warm-up (discarded)
  let setDataMs = [];
  const pushSymbols = (frame) => {
    const t0 = performance.now();
    (map.getSource("symbols")).setData(symbolFC(frame));
    setDataMs.push(performance.now() - t0);
  };
  await measureFps(QUICK ? 2000 : 5000, (f) => {
    pushSymbols(f);
    const drift = (f % 600) / 600;
    map.jumpTo({ center: [4 + drift * 1.8, 10] });
  });
  setDataMs = [];

  // ------------------------------- phase 2: WBS-038031 — 3 x 60 s FPS runs
  const fpsRuns = [];
  for (let r = 0; r < N_FPS_RUNS; r++) {
    const m = await measureFps(T_RUN, (f) => {
      pushSymbols(f);
      map.jumpTo({ center: [4 + ((f * 0.9) / 60 / 1.0) % 3, 10] });
    });
    fpsRuns.push(m.fps);
    log(`fps run ${r + 1}/${N_FPS_RUNS}: ${m.fps.toFixed(2)}`);
  }
  const setDataDuringRuns = [...setDataMs];

  // ------------------- phase 3: swap to the full 4,500-province world
  const tSwap0 = performance.now();
  (map.getSource("provinces")).setData(provinceFC4500);
  let swapMs = null;
  await new Promise((res) => map.once("idle", () => { swapMs = performance.now() - tSwap0; res(); }));
  for (let id = N_POLYGONS; id < provinces.length; id++) {
    map.setFeatureState({ source: "provinces", id }, { c: id % 16 });
  }
  await sleep(QUICK ? 300 : 1000);
  log(`source swapped to 4500 provinces (${swapMs.toFixed(1)} ms setData→idle)`);

  // ------------------- phase 4: WBS-038032 — 100 recolour batches + histogram
  const recolourBatch = [], recolourApplied = [];
  for (let i = 0; i < RECOLOUR_RUNS; i++) {
    const c = i % 16;
    await new Promise((res) => {
      requestAnimationFrame(() => {
        const t0 = performance.now();
        for (let id = 0; id < provinces.length; id++) {
          map.setFeatureState({ source: "provinces", id }, { c: (id + c) % 16 });
        }
        const tBatch = performance.now();
        map.once("render", () => {
          recolourBatch.push(tBatch - t0);
          recolourApplied.push(performance.now() - t0);
          res();
        });
      });
    });
  }
  log(`recolour batch median: ${median(recolourBatch).toFixed(2)} ms over ${RECOLOUR_RUNS} runs`);

  // frame-time delta of a recolour frame vs an idle frame (engineering annex)
  const idleGap = await new Promise((res) => { let last = null; const gaps = [];
    function s(now) { if (last != null) gaps.push(now - last); last = now; if (gaps.length < 30) requestAnimationFrame(s); else res(median(gaps)); }
    requestAnimationFrame(s); });
  const recolourFrameMs = [];
  for (let i = 0; i < 10; i++) {
    await new Promise((res) => {
      let tPrev = null;
      requestAnimationFrame(function before(now) {
        tPrev = now;
        const c = (i + 5) % 16;
        for (let id = 0; id < provinces.length; id++) {
          map.setFeatureState({ source: "provinces", id }, { c: (id + c) % 16 });
        }
        requestAnimationFrame(function after(now2) { recolourFrameMs.push(now2 - tPrev); res(); });
      });
    });
  }

  post({
    ...result,
    engineVersion: ENGINE_VERSION,
    fpsRuns, setDataMs: setDataDuringRuns,
    swapToFullWorldMs: swapMs,
    recolourBatch, recolourApplied,
    recolourHistogram: histogram(recolourBatch, HIST_BIN_MS),
    recolourFrameIsolation: { idleFrameMs: idleGap, recolourFrameMs, median: median(recolourFrameMs) },
  });
} catch (err) {
  fail("maplibre-uix-gates", err);
}
