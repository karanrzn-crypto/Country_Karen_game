/**
 * packages/render-map/spikes/city-zoom/city-gates.page.js — city-zoom
 * frame-rate spike, browser side (WBS-008046; ADR-0007 gate 5).
 *
 * Workload: dense synthetic city — 5,000 building polygons + 2,000 dynamic
 * symbols — with the full city district on screen (zoom chosen so the whole
 * 0.02deg box spans the 1280 px viewport), symbols updated every frame,
 * slow camera pan. Runs BOTH candidate engines sequentially in isolated
 * phases: MapLibre first (removed cleanly), then the PixiJS mesh renderer.
 *
 * Protocol per engine: 3 x 60 s runs (quick: 2 x 5 s); median and 5th
 * percentile FPS reported; gate = median >= 30 FPS (AUTO-058 city target).
 */
import { Rng, CITY, buildCity, buildSymbols, measureFps, sleep }
  from "../synthetic-world.js";

const qs = new URLSearchParams(location.search);
const SEED = BigInt(qs.get("seed") ?? "1");
const QUICK = qs.get("quick") === "1";
const T_RUN = QUICK ? 5000 : 60_000;
const N_RUNS = QUICK ? 2 : 3;
const N_SYMBOLS = 2000;

const log = (...a) => console.log("[spike]", ...a);
const post = (obj) => { window.__spikeResult = obj; window.__spikeDone = true; };
const fail = (phase, err) => {
  window.__spikeError = { phase, message: String(err?.stack ?? err) };
  window.__spikeDone = true;
};

try {
  const rng = new Rng(SEED);
  const city = buildCity(rng);
  // zoom so the whole city box spans the 1280px viewport
  const ZOOM = Math.log2((1280 * 360) / (city.spanDeg * 512));
  const symbols = buildSymbols(new Rng(SEED + 1n), N_SYMBOLS,
    city.lng0, city.lng0 + city.spanDeg, city.lat0, city.lat0 + city.spanDeg);
  const symPos = new Float64Array(symbols.n * 2);
  log(`city: ${city.buildings.length} buildings, ${symbols.n} symbols, zoom ${ZOOM.toFixed(2)}`);

  const result = {
    protocol: {
      runs: N_RUNS, runSeconds: T_RUN / 1000,
      buildings: city.buildings.length, symbols: symbols.n,
      zoom: Number(ZOOM.toFixed(2)), spanDeg: city.spanDeg,
      symbolUpdate: "every frame (worst case) + slow pan",
    },
    determinism: {
      buildingCount: city.buildings.length,
      vertexTotal: city.buildings.reduce((a, b) => a + b.length, 0),
      symbolChecksum100: symbols.checksum(100),
    },
  };

  const cityFC = {
    type: "FeatureCollection",
    features: city.buildings.map((ring, i) => ({
      type: "Feature", id: i, properties: { c: i % 16 },
      geometry: { type: "Polygon", coordinates: [ring] },
    })),
  };
  const symbolFC = (frame) => {
    symbols.position(frame, symPos);
    return {
      type: "FeatureCollection",
      features: Array.from({ length: symbols.n }, (_, i) => ({
        type: "Feature", id: i, properties: { kind: i % 3 },
        geometry: { type: "Point", coordinates: [symPos[i * 2], symPos[i * 2 + 1]] },
      })),
    };
  };

  // ================================================== engine 1: MapLibre
  const maplibreFps = [];
  let maplibreVersion = null;
  {
    const maplibregl = await import("/node_modules/maplibre-gl/dist/maplibre-gl.mjs");
    maplibreVersion = maplibregl.version ?? "6.22.0 (package.json pinned)";
    const div = document.createElement("div");
    div.id = "map"; div.style.cssText = "width:1280px;height:800px";
    document.body.appendChild(div);
    const COLOR_STOPS = [];
    for (let k = 0; k < 16; k++) COLOR_STOPS.push(k, `hsl(${(k * 23 + 40) % 360}, 30%, 62%)`);
    const map = new maplibregl.Map({
      container: "map",
      style: {
        version: 8,
        sources: {
          buildings: { type: "geojson", data: cityFC },
          symbols: { type: "geojson", data: symbolFC(0) },
        },
        layers: [
          { id: "b-fill", type: "fill", source: "buildings", paint: { "fill-color": ["interpolate", ["linear"], ["get", "c"], ...COLOR_STOPS], "fill-opacity": 0.9 } },
          { id: "b-line", type: "line", source: "buildings", paint: { "line-color": "#1c2733", "line-width": 0.6 } },
          { id: "s0", type: "circle", source: "symbols", paint: { "circle-radius": 4, "circle-color": "#e5484d" }, filter: ["==", ["get", "kind"], 0] },
          { id: "s1", type: "circle", source: "symbols", paint: { "circle-radius": 4.5, "circle-color": "#46a758" }, filter: ["==", ["get", "kind"], 1] },
          { id: "s2", type: "circle", source: "symbols", paint: { "circle-radius": 5, "circle-color": "#f5a524" }, filter: ["==", ["get", "kind"], 2] },
        ],
      },
      center: [CITY.centerLng, CITY.centerLat], zoom: ZOOM,
      attributionControl: false, fadeDuration: 0, maxZoom: 19,
    });
    await new Promise((res, rej) => { map.on("load", res); map.on("error", (e) => rej(new Error("map error: " + e?.error?.message))); });
    await sleep(QUICK ? 500 : 1500);
    for (let r = 0; r < N_RUNS; r++) {
      const m = await measureFps(T_RUN, (f) => {
        (map.getSource("symbols")).setData(symbolFC(f));
        const dx = (f * 0.00002) % 0.001;
        map.jumpTo({ center: [CITY.centerLng - 0.0005 + dx, CITY.centerLat] });
      });
      maplibreFps.push(m.fps);
    }
    map.remove();
    div.remove();
  }
  log(`maplibre city fps: ${maplibreFps.map((f) => f.toFixed(1)).join(", ")}`);

  // ================================================== engine 2: PixiJS
  const pixiFps = [];
  let pixiVersion = null;
  {
    const PIXI = await import("/node_modules/pixi.js/dist/pixi.min.mjs");
    pixiVersion = PIXI.VERSION ?? "8.23.0";
    const app = new PIXI.Application();
    await app.init({ width: 1280, height: 800, antialias: false, background: "#0a1120", preference: "webgl" });
    document.body.appendChild(app.canvas);
    // city box -> full viewport
    const S = 1280 / city.spanDeg;
    const toPx = (lng, lat) => [((lng - city.lng0) * S), ((city.lat0 + city.spanDeg - lat) * S)];
    const earcut = (await import("/node_modules/earcut/src/earcut.js")).default;
    const pos = [], idx = [], col = [];
    const PALETTE = [];
    for (let k = 0; k < 16; k++) PALETTE.push(hsl(((k * 23 + 40) % 360) / 360, 0.30, 0.62));
    for (let b = 0; b < city.buildings.length; b++) {
      const ring = city.buildings[b];
      const flat = [];
      for (const [lng, lat] of ring) { const [x, y] = toPx(lng, lat); flat.push(x, y); }
      const tri = earcut(flat);
      const start = pos.length / 2;
      for (const v of ring) { const [x, y] = toPx(v[0], v[1]); pos.push(x, y); }
      for (const t of tri) idx.push(start + t);
      const c = PALETTE[b % 16];
      for (let v = 0; v < ring.length; v++) col.push(c[0], c[1], c[2]);
    }
    const geometry = new PIXI.MeshGeometry({ positions: new Float32Array(pos), uvs: new Float32Array(pos.length), indices: new Uint32Array(idx) });
    geometry.attributes.aColor = new PIXI.Buffer(new Float32Array(col));
    const shader = PIXI.Shader.from({
      gl: {
        vertex: `in vec2 aPosition; in vec3 aColor; uniform mat3 translationMatrix; uniform mat3 projectionMatrix; out vec3 vColor;
                 void main(void){ vColor=aColor; gl_Position=vec4((projectionMatrix*translationMatrix*vec3(aPosition,1.0)).xy,0.0,1.0); }`,
        fragment: `in vec3 vColor; out vec4 finalColor; void main(void){ finalColor=vec4(vColor,0.92); }`,
      },
    });
    app.stage.addChild(new PIXI.Mesh({ geometry, shader }));
    const g = new PIXI.Graphics().circle(8, 8, 4.4).fill({ color: 0xffffff });
    const tex = app.renderer.generateTexture(g);
    const tints = [0xe5484d, 0x46a758, 0xf5a524];
    const sprites = [];
    for (let i = 0; i < symbols.n; i++) {
      const s = new PIXI.Sprite(tex); s.anchor.set(0.5); s.tint = tints[i % 3];
      app.stage.addChild(s); sprites.push(s);
    }
    const world = app.stage;
    for (let r = 0; r < N_RUNS; r++) {
      const m = await measureFps(T_RUN, (f) => {
        symbols.position(f, symPos);
        for (let i = 0; i < symbols.n; i++) {
          const [x, y] = toPx(symPos[i * 2], symPos[i * 2 + 1]);
          sprites[i].position.set(x, y);
        }
        world.x = -((f * 0.4) % 60);
      });
      pixiFps.push(m.fps);
    }
    await app.destroy(true, { children: true });
  }
  log(`pixi city fps: ${pixiFps.map((f) => f.toFixed(1)).join(", ")}`);

  post({ ...result, engines: [
    { engine: "maplibre-gl", version: maplibreVersion, fps: maplibreFps },
    { engine: "pixi.js", version: pixiVersion, fps: pixiFps },
  ] });
} catch (err) {
  fail("city-gates", err);
}

function hsl(h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12; const a = s * Math.min(l, 1 - l); return l - a * Math.max(-1, Math.min(Math.min(k - 3, 9 - k), 1)); };
  return [f(0), f(8), f(4)];
}
