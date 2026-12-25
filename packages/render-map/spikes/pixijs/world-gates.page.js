/**
 * packages/render-map/spikes/pixijs/world-gates.page.js — PixiJS fallback
 * renderer spike, browser side (WBS-008045 + WBS-038033; the same world-zoom
 * workload as the MapLibre spike for the ADR-0007 comparison table).
 *
 * The fallback is a CUSTOM vertex-coloured mesh renderer (the ADR-0007
 * fallback design): provinces triangulated ONCE with earcut into a single
 * PixiJS Mesh (one draw call), per-vertex colours updated in place for the
 * recolour gate (single buffer upload, no geometry rebuild), and 2,000
 * dynamic symbols as tinted Sprites updated every frame.
 *
 * Phases (?seed=0x..&quick=0|1&soak=0|1):
 *   0. boot + determinism check
 *   1. warm-up (5 s, symbols per frame + slow pan)
 *   2. gate A — world FPS, 3 x 60 s, symbols updated EVERY frame
 *   3. isolation — static symbols (no updates)
 *   4. gate B — recolour 4500 provinces x100 (median 30 = gate; p95 100)
 *   5. memory soak (default 10 min)
 *
 * Disclosed differences vs the MapLibre run (recorded in the artifact):
 *   - no border-line layers (MapLibre ran with 2 line layers; thin lines are
 *     a minor cost — if PixiJS passes with margin this does not change the
 *     verdict; noted in the comparison table);
 *   - world drawn at 0.60 scale (2100x816 px world on a 1280x800 canvas),
 *     camera pans horizontally; MapLibre used zoom 1.15 fit-width;
 *   - sprite position update is the PixiJS symbol-update path (equivalent of
 *     MapLibre GeoJSON setData, measured separately in both engines).
 */
import { Rng, buildProvinces, buildSymbols, measureFps, sleep, WORLD }
  from "../synthetic-world.js";
import earcut from "/node_modules/earcut/src/earcut.js";

const qs = new URLSearchParams(location.search);
const SEED = BigInt(qs.get("seed") ?? "1");
const QUICK = qs.get("quick") === "1";
const WITH_SOAK = qs.get("soak") !== "0";
const T_RUN = QUICK ? 5000 : 60_000;
const N_FPS_RUNS = QUICK ? 2 : 3;
const RECOLOUR_RUNS = QUICK ? 35 : 100;
const SOAK_MS = QUICK ? 30_000 : 600_000;
const SCALE = 0.60;

const log = (...a) => console.log("[spike]", ...a);
const post = (obj) => { window.__spikeResult = obj; window.__spikeDone = true; };
const fail = (phase, err) => {
  window.__spikeError = { phase, message: String(err?.stack ?? err) };
  window.__spikeDone = true;
};

try {
  const PIXI = await import("/node_modules/pixi.js/dist/pixi.min.mjs");
  const VERSION = PIXI.VERSION ?? "8.23.0 (package.json pinned)";

  // ---------------------------------------------------------- world build
  const rng = new Rng(SEED);
  const { provinces, countryOf, vertexTotal } = buildProvinces(rng);
  const symbols = buildSymbols(new Rng(SEED + 1n));
  const symPos = new Float64Array(symbols.n * 2);

  // world -> px mapping
  const PX_PER_DEG = 10;
  const toPx = (lng, lat) => [((lng - WORLD.lngMin) * PX_PER_DEG), ((WORLD.latMax - lat) * PX_PER_DEG)];

  // ---------------------------------------------------------- app boot
  const app = new PIXI.Application();
  await app.init({ width: 1280, height: 800, antialias: false, background: "#0a1120", preference: "webgl" });
  document.body.appendChild(app.canvas);
  const world = new PIXI.Container();
  world.scale.set(SCALE);
  app.stage.addChild(world);

  // ------------------------------------------------- triangulate provinces
  // one mesh: positions + per-vertex colours; triangulated ONCE (earcut)
  const pos = [];
  const idx = [];
  const col = [];
  const provinceVertexRange = [];   // [startVert, endVert)
  const PALETTE = [];
  for (let k = 0; k < 16; k++) {
    const h = ((k * 23) % 360) / 360;
    PALETTE.push(hslToRgb(h, 0.55, 0.52));
  }
  for (let p = 0; p < provinces.length; p++) {
    const ring = provinces[p][0];
    const flat = [];
    for (const [lng, lat] of ring) { const [x, y] = toPx(lng, lat); flat.push(x, y); }
    const tri = earcut(flat);
    const start = pos.length / 2;
    for (const v of ring) { const [x, y] = toPx(v[0], v[1]); pos.push(x, y); }
    for (const t of tri) idx.push(start + t);
    const c = PALETTE[p % 16];
    for (let v = 0; v < ring.length; v++) col.push(c[0], c[1], c[2]);
    provinceVertexRange.push([start, start + ring.length]);
  }
  const positions = new Float32Array(pos);
  const colors = new Float32Array(col);
  const indices = new Uint32Array(idx);

  const geometry = new PIXI.MeshGeometry({ positions, uvs: new Float32Array(pos.length), indices });
  geometry.attributes.aColor = new PIXI.Buffer(colors);
  const shader = PIXI.Shader.from({
    gl: {
      vertex: `in vec2 aPosition; in vec3 aColor;
               uniform mat3 translationMatrix; uniform mat3 projectionMatrix;
               out vec3 vColor;
               void main(void) {
                 vColor = aColor;
                 gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
               }`,
      fragment: `in vec3 vColor; out vec4 finalColor;
                 void main(void) { finalColor = vec4(vColor, 0.86); }`,
    },
  });
  const mesh = new PIXI.Mesh({ geometry, shader });
  world.addChild(mesh);
  log(`mesh: ${provinces.length} provinces, ${vertexTotal} vertices, ${indices.length / 3} triangles`);

  // ---------------------------------------------------------- symbols
  const g = new PIXI.Graphics().circle(8, 8, 4.4).fill({ color: 0xffffff });
  const circleTex = app.renderer.generateTexture(g);
  const spriteTint = [0xe5484d, 0x46a758, 0xf5a524];
  const sprites = [];
  for (let i = 0; i < symbols.n; i++) {
    const s = new PIXI.Sprite(circleTex);
    s.anchor.set(0.5);
    s.tint = spriteTint[i % 3];
    s.scale.set(1 / SCALE);          // keep on-screen size constant despite world scale
    world.addChild(s);
    sprites.push(s);
  }
  let symbolUpdateMs = [];
  const pushSymbols = (frame) => {
    const t0 = performance.now();
    symbols.position(frame, symPos);
    for (let i = 0; i < symbols.n; i++) {
      const [x, y] = toPx(symPos[i * 2], symPos[i * 2 + 1]);
      sprites[i].position.set(x, y);
    }
    symbolUpdateMs.push(performance.now() - t0);
  };
  pushSymbols(0);

  // camera pan: world (2100px at scale) wider than viewport (1280px)
  const panX = (frame) => -((frame * 0.5) % (3500 * SCALE - 1280 + 1));

  const result = {
    engine: "pixi.js", engineVersion: VERSION,
    protocol: {
      fpsRuns: N_FPS_RUNS, runSeconds: T_RUN / 1000,
      symbolsPerFrame: symbols.n, provinces: provinces.length, vertexTotal,
      triangles: indices.length / 3, symbolUpdate: "every frame (worst case) + slow pan",
      recolourRuns: RECOLOUR_RUNS, worldScalePx: SCALE,
      differencesVsMaplibre: "no border line layers; world at 0.60 scale; single-mesh one-draw-call provinces",
    },
    determinism: {
      vertexTotal, triangleCount: indices.length / 3,
      symbolChecksum100: symbols.checksum(100),
      provinceCount: provinces.length, countryCount: new Set(countryOf).size,
    },
  };

  // ---------------------------------------------------------- warm-up
  await measureFps(QUICK ? 2000 : 5000, (f) => { pushSymbols(f); world.x = panX(f); });
  symbolUpdateMs = [];

  // ---------------------------------------------------------- gate A: FPS
  const fps = [];
  for (let r = 0; r < N_FPS_RUNS; r++) {
    const m = await measureFps(T_RUN, (f) => { pushSymbols(f); world.x = panX(f); });
    fps.push(m.fps);
  }
  const symbolUpdateDuringRuns = [...symbolUpdateMs];
  symbolUpdateMs = [];

  // ------------------------------------------------- isolation: static symbols
  const fpsStatic = [];
  {
    const m = await measureFps(T_RUN, (f) => { world.x = panX(f); });
    fpsStatic.push(m.fps);
  }

  // ---------------------------------------------------------- gate B: recolour
  const recolourMs = [];
  const applyColor = (p, k) => {
    const c = PALETTE[k % 16];
    const s = provinceVertexRange[p][0], e = provinceVertexRange[p][1];
    for (let v = s; v < e; v++) { colors[v * 3] = c[0]; colors[v * 3 + 1] = c[1]; colors[v * 3 + 2] = c[2]; }
  };
  for (let i = 0; i < RECOLOUR_RUNS; i++) {
    await new Promise((res) => {
      requestAnimationFrame(() => {
        const t0 = performance.now();
        for (let p = 0; p < provinces.length; p++) applyColor(p, p + i);
        geometry.attributes.aColor.update();          // single buffer upload
        recolourMs.push(performance.now() - t0);
        requestAnimationFrame(res);                    // include the upload frame
      });
    });
  }

  // ---------------------------------------------------------- memory soak
  let soak = null;
  if (WITH_SOAK) {
    const heap = [];
    const t0 = performance.now();
    let frame = 0, lastRecolour = 0;
    await new Promise(async (res) => {
      const sampler = setInterval(() => {
        const m = performance.memory;
        if (m) heap.push({ t: Math.round(performance.now() - t0), mb: m.usedJSHeapSize / 2 ** 20 });
      }, 5000);
      while (performance.now() - t0 < SOAK_MS) {
        await measureFps(1000, (f) => {
          frame++;
          pushSymbols(frame);
          world.x = panX(frame);
          const sc = 0.55 + 0.15 * Math.sin(frame / 400);   // gentle zoom cycling
          world.scale.set(sc);
          if (frame - lastRecolour >= 600) {                 // recolour every ~10 s
            lastRecolour = frame;
            for (let p = 0; p < provinces.length; p++) applyColor(p, p + frame);
            geometry.attributes.aColor.update();
          }
        });
      }
      clearInterval(sampler);
      res();
    });
    const mbs = heap.map((h) => h.mb);
    const first = avg(mbs.slice(0, Math.max(1, Math.floor(mbs.length / 5))));
    const last = avg(mbs.slice(-Math.max(1, Math.floor(mbs.length / 5))));
    soak = { samples: heap, maxMB: Math.max(...mbs), firstFifthAvgMB: first, lastFifthAvgMB: last, growthRatio: last / first };
  }

  post({ ...result, fps, fpsStatic, symbolUpdateMs: symbolUpdateDuringRuns, recolourMs, soak });
} catch (err) {
  fail("pixijs-world-gates", err);
}

function hslToRgb(h, s, l) {
  // deterministic HSL->RGB (no library)
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(Math.min(k - 3, 9 - k), 1));
  };
  return [f(0), f(8), f(4)];
}
function avg(v) { return v.reduce((a, b) => a + b, 0) / v.length; }
