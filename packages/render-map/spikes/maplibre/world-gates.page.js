/**
 * packages/render-map/spikes/maplibre/world-gates.page.js — MapLibre GL JS
 * world render-gate spike, browser side (WBS-008009; ADR-0007 gates 1-4;
 * recolour protocol of WBS-038032 measured in the same run).
 *
 * Phases (driver passes ?seed=0x..&quick=0|1&soak=0|1):
 *   0. boot + determinism check (vertexTotal + symbol checksum)
 *   1. warm-up pan (5 s, symbols updating per frame)
 *   2. gate 1 — world FPS, 8-layer config, 3 x 60 s runs, 2000 symbols
 *      updated EVERY frame (worst case) + slow pan; median of 3
 *   3. gate 2 — same protocol with the 24-layer configuration; FPS drop vs
 *      the 8-layer median must be <= 5% and FPS must stay >= 60
 *   4. engineering variant — symbols updated at 20 Hz (info only, no verdict)
 *   5. gate 3 / WBS-038032 — recolour 4500 provinces x100 iterations
 *      (median of first 30 = ADR gate 3; p95 of 100 = UIX.032)
 *   6. gate 4 — memory soak (default 10 min; quick=30 s): pan/zoom cycles +
 *      symbol updates + recolour every 10 s, heap sampled every 5 s
 *
 * Result is posted as window.__spikeResult (JSON) + __spikeDone = true.
 * On any phase error: window.__spikeError is set and the run is a crash
 * (driver records SPIKE_CRASHED — no partial verdicts).
 */
import { Rng, WORLD, buildProvinces, buildSymbols, measureFps, sleep }
  from "../synthetic-world.js";

const qs = new URLSearchParams(location.search);
const SEED = BigInt(qs.get("seed") ?? "1");
const QUICK = qs.get("quick") === "1";
const WITH_SOAK = qs.get("soak") !== "0";
const T_RUN = QUICK ? 5000 : 60_000;      // per-run duration
const N_FPS_RUNS = QUICK ? 2 : 3;
const RECOLOUR_RUNS = QUICK ? 35 : 100;
const SOAK_MS = QUICK ? 30_000 : 600_000; // ADR gate 4: 10 minutes

const log = (...a) => console.log("[spike]", ...a);
const post = (obj) => { window.__spikeResult = obj; window.__spikeDone = true; };
const fail = (phase, err) => {
  window.__spikeError = { phase, message: String(err?.stack ?? err) };
  window.__spikeDone = true;
};

try {
  const maplibregl = await import("/node_modules/maplibre-gl/dist/maplibre-gl.mjs");
  const ENGINE_VERSION = maplibregl.version ?? "6.22.0 (package.json pinned)";

  // ---------------------------------------------------------- world build
  const rng = new Rng(SEED);
  const { provinces, countryOf, vertexTotal } = buildProvinces(rng);
  const symbols = buildSymbols(new Rng(SEED + 1n));
  const symPos = new Float64Array(symbols.n * 2);

  const provinceFC = {
    type: "FeatureCollection",
    features: provinces.map((rings, id) => ({
      type: "Feature", id,
      properties: { country: countryOf[id], c: id % 16 },
      geometry: { type: "Polygon", coordinates: rings },
    })),
  };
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
  // small auxiliary sources for the 24-layer configuration
  const rngAux = new Rng(SEED + 2n);
  const cities = { type: "FeatureCollection", features: Array.from({ length: 300 }, (_, i) => ({
    type: "Feature", id: i, properties: { capital: i < 40 ? 1 : 0 },
    geometry: { type: "Point", coordinates: [WORLD.lngMin + rngAux.nextFloat() * 350, WORLD.latMin + rngAux.nextFloat() * 136] },
  })) };
  const routes = { type: "FeatureCollection", features: Array.from({ length: 150 }, (_, i) => ({
    type: "Feature", id: i, properties: {},
    geometry: { type: "LineString", coordinates: [
      [WORLD.lngMin + rngAux.nextFloat() * 350, WORLD.latMin + rngAux.nextFloat() * 136],
      [WORLD.lngMin + rngAux.nextFloat() * 350, WORLD.latMin + rngAux.nextFloat() * 136],
    ] },
  })) };
  const grat = { type: "FeatureCollection", features: Array.from({ length: 24 }, (_, i) => ({
    type: "Feature", id: i, properties: {},
    geometry: { type: "LineString", coordinates: [[-180 + i * 15, -60], [-180 + i * 15, 80]] },
  })) };

  const COLOR_STOPS = [];
  for (let k = 0; k < 16; k++) COLOR_STOPS.push(k, `hsl(${(k * 23) % 360}, 55%, 52%)`);
  const FILL_COLOR = ["interpolate", ["linear"], ["coalesce", ["feature-state", "c"], 0], ...COLOR_STOPS];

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
  const EXTRA_LAYERS = [
    { id: "tint", type: "fill", source: "provinces", paint: { "fill-color": "#3b82f6", "fill-opacity": 0.06 } },
    { id: "occupation", type: "fill", source: "provinces", paint: { "fill-color": "#7f1d1d", "fill-opacity": 0.35 }, filter: [">=", ["id"], 4000] },
    { id: "climate", type: "fill", source: "provinces", paint: { "fill-color": "#22d3ee", "fill-opacity": 0.08 }, filter: ["<=", ["id"], 1500] },
    { id: "terrain", type: "fill", source: "provinces", paint: { "fill-color": "#a16207", "fill-opacity": 0.07 }, filter: ["<=", ["id"], 2500] },
    { id: "goals", type: "fill", source: "provinces", paint: { "fill-color": "#ffd700", "fill-opacity": 0.12 }, filter: [">=", ["id"], 100] },
    { id: "fog", type: "fill", source: "provinces", paint: { "fill-color": "#0b1220", "fill-opacity": 0.10 }, filter: [">=", ["id"], 2000] },
    { id: "region-border", type: "line", source: "provinces", paint: { "line-color": "#64748b", "line-width": 0.8, "line-dasharray": [4, 3] }, filter: ["<=", ["id"], 3000] },
    { id: "cities", type: "circle", source: "cities", paint: { "circle-radius": 2.5, "circle-color": "#e2e8f0" } },
    { id: "cities-halo", type: "circle", source: "cities", paint: { "circle-radius": 6, "circle-color": "#94a3b8", "circle-opacity": 0.25 } },
    { id: "capitals", type: "circle", source: "cities", paint: { "circle-radius": 4, "circle-color": "#ffd700" }, filter: ["==", ["get", "capital"], 1] },
    { id: "trade-routes", type: "line", source: "routes", paint: { "line-color": "#f59e0b", "line-width": 0.7, "line-opacity": 0.5 } },
    { id: "supply", type: "line", source: "routes", paint: { "line-color": "#38bdf8", "line-width": 1.1, "line-opacity": 0.4 }, filter: [">=", ["id"], 75] },
    { id: "graticule", type: "line", source: "grat", paint: { "line-color": "#1e293b", "line-width": 0.4 } },
    { id: "units-halo", type: "circle", source: "symbols", paint: { "circle-radius": 7, "circle-color": "#e5484d", "circle-opacity": 0.2 }, filter: ["==", ["get", "kind"], 0] },
    { id: "fleets-halo", type: "circle", source: "symbols", paint: { "circle-radius": 8, "circle-color": "#46a758", "circle-opacity": 0.2 }, filter: ["==", ["get", "kind"], 1] },
    { id: "trails", type: "line", source: "routes", paint: { "line-color": "#64748b", "line-width": 0.5, "line-opacity": 0.3 }, filter: ["<=", ["id"], 40] },
  ];

  // ---------------------------------------------------------- map boot
  const map = new maplibregl.Map({
    container: "map",
    style: {
      version: 8,
      sources: {
        provinces: { type: "geojson", data: provinceFC },
        symbols: { type: "geojson", data: symbolFC(0) },
        cities: { type: "geojson", data: cities },
        routes: { type: "geojson", data: routes },
        grat: { type: "geojson", data: grat },
      },
      layers: BASE_LAYERS,
    },
    center: [5, 10], zoom: 1.15, antialias: false,
    attributionControl: false, fadeDuration: 0,
    maxZoom: 18, minZoom: 0.5,
  });
  await new Promise((res, rej) => { map.on("load", res); map.on("error", (e) => rej(new Error("map error: " + e?.error?.message))); });
  // initialise feature-state for all provinces once (avoids the null-state
  // style warning spam that would otherwise pollute every frame)
  for (let id = 0; id < provinces.length; id++) {
    map.setFeatureState({ source: "provinces", id }, { c: id % 16 });
  }
  await sleep(QUICK ? 500 : 1500);
  log("map loaded");

  const result = {
    engine: "maplibre-gl", engineVersion: maplibregl.version,
    protocol: {
      fpsRuns: N_FPS_RUNS, runSeconds: T_RUN / 1000,
      symbolsPerFrame: symbols.n, provinces: provinces.length, vertexTotal,
      symbolUpdate: "every frame (worst case) + slow pan 0.9 deg/s",
      layers8: BASE_LAYERS.length, layers24: BASE_LAYERS.length + EXTRA_LAYERS.length,
      recolourRuns: RECOLOUR_RUNS,
    },
    determinism: {
      vertexTotal,
      symbolChecksum100: symbols.checksum(100),
      provinceCount: provinces.length,
      countryCount: new Set(countryOf).size,
    },
  };

  // ---------------------------------------------------------- phase 1: warm-up
  let setDataMs = [];   // per-call wall time of symbol source setData (worst-case path)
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
  setDataMs = [];   // discard warm-up samples

  // ------------------------------------------------- phase 2: gate 1 (8 layers)
  const fps8 = [];
  for (let r = 0; r < N_FPS_RUNS; r++) {
    const m = await measureFps(T_RUN, (f) => {
      pushSymbols(f);
      map.jumpTo({ center: [4 + ((f * 0.9) / 60 / 1.0) % 3, 10] });
    });
    fps8.push(m.fps);
  }
  const setDataDuringRuns = [...setDataMs];

  // ---------------------------------- phase 2b: isolation — static symbols
  // (no symbol updates: isolates polygon rendering cost from setData cost)
  const fpsStatic = [];
  for (let r = 0; r < (QUICK ? 1 : N_FPS_RUNS); r++) {
    const m = await measureFps(T_RUN, (f) => {
      map.jumpTo({ center: [4 + ((f * 0.9) / 60 / 1.0) % 3, 10] });
    });
    fpsStatic.push(m.fps);
  }

  // ------------------------------------------------- phase 3: gate 2 (24 layers)
  for (const l of EXTRA_LAYERS) map.addLayer(l);
  await sleep(QUICK ? 500 : 1500);
  const fps24 = [];
  setDataMs = [];
  for (let r = 0; r < N_FPS_RUNS; r++) {
    const m = await measureFps(T_RUN, (f) => {
      pushSymbols(f);
      map.jumpTo({ center: [4 + ((f * 0.9) / 60 / 1.0) % 3, 10] });
    });
    fps24.push(m.fps);
  }
  const setData24 = [...setDataMs];
  for (const l of EXTRA_LAYERS) { if (map.getLayer(l.id)) map.removeLayer(l.id); }

  // ------------------------------------- phase 4: engineering 20 Hz variant
  let fps20 = null;
  if (!QUICK) {
    let lastUpdate = -1;
    const m = await measureFps(T_RUN, (f) => {
      if (f - lastUpdate >= 3) { pushSymbols(f); lastUpdate = f; }
      map.jumpTo({ center: [4 + ((f * 0.9) / 60) % 3, 10] });
    });
    fps20 = m.fps;
  }

  // ------------------------------------- phase 5: gate 3 recolour (x100)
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
  log(`recolour batch median: ${median(recolourBatch).toFixed(2)} ms`);

  // ------------------------------------- phase 5b: recolour frame isolation
  // frame-time delta of a recolour frame vs an idle frame (engineering info)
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

  // ------------------------------------- phase 6: gate 4 memory soak
  let soak = null;
  if (WITH_SOAK) {
    const heap = [];
    const t0 = performance.now();
    let frame = 0, lastRecolour = 0;
    await new Promise(async (res) => {
      const sampler = setInterval(() => {
        // @ts-ignore chromium-only API, disclosed in artifact
        const m = performance.memory;
        if (m) heap.push({ t: Math.round(performance.now() - t0), mb: m.usedJSHeapSize / 2 ** 20 });
      }, 5000);
      const zoomCycle = [3, 5, 2, 4, 1.5, 6, 2.5, 3.5];
      const drive = async () => {
        while (performance.now() - t0 < SOAK_MS) {
          const m = await measureFps(1000, (f) => {
            frame++;
            (map.getSource("symbols")).setData(symbolFC(frame));
            const z = zoomCycle[Math.floor(frame / 240) % zoomCycle.length];
            map.jumpTo({ center: [4 + ((frame * 0.9) / 60) % 3, 10], zoom: z });
            if (frame - lastRecolour >= 600) {       // recolour every ~10 s
              lastRecolour = frame;
              for (let id = 0; id < provinces.length; id++) {
                map.setFeatureState({ source: "provinces", id }, { c: (id + frame) % 16 });
              }
            }
          });
          if (performance.now() - t0 >= SOAK_MS) break;
        }
        clearInterval(sampler);
        res();
      };
      drive();
    });
    const mbs = heap.map((h) => h.mb);
    const first = avg(mbs.slice(0, Math.max(1, Math.floor(mbs.length / 5))));
    const last = avg(mbs.slice(-Math.max(1, Math.floor(mbs.length / 5))));
    soak = { samples: heap, maxMB: Math.max(...mbs), firstFifthAvgMB: first, lastFifthAvgMB: last, growthRatio: last / first };
  }

  post({ ...result, engine: "maplibre-gl", engineVersion: ENGINE_VERSION, fps8, fpsStatic, fps24, fps20,
         setDataMs: setDataDuringRuns, setDataMs24: setData24, recolourBatch, recolourApplied,
         recolourFrameIsolation: { idleFrameMs: idleGap, recolourFrameMs, median: median(recolourFrameMs) },
         soak });
} catch (err) {
  fail("maplibre-world-gates", err);
}

function median(v) { const s = [...v].sort((a, b) => a - b); return s[Math.floor(0.5 * (s.length - 1))]; }
function avg(v) { return v.reduce((a, b) => a + b, 0) / v.length; }
