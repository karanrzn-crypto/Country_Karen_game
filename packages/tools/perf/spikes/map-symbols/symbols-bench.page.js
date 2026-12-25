/**
 * packages/tools/perf/spikes/map-symbols/symbols-bench.page.js — world-zoom
 * dynamic-symbol stub spike, browser side (WBS-005011).
 *
 * Draws a STUB map (simple world-outline background — the real map engine is
 * GEO's and is NOT used here, per the task boundary) with 2,000 dynamic
 * symbols moving at world zoom, updated EVERY frame, and measures the frame
 * rate: 3 runs x 60 s; pass only if the median >= 60 FPS (AUTO-058) with
 * 2000 symbols live in 3 of 3 runs.
 *
 * Renderer: PixiJS sprites (the game's fallback render engine — a real WebGL
 * draw path, not a toy loop). The stub background is one textured quad +
 * graticule lines, explicitly NOT the province workload (that is MAP-W).
 */
import { Rng, WORLD, buildSymbols, measureFps, sleep } from "../../../../render-map/spikes/synthetic-world.js";

const qs = new URLSearchParams(location.search);
const SEED = BigInt(qs.get("seed") ?? "1");
const QUICK = qs.get("quick") === "1";
const T_RUN = QUICK ? 5000 : 60_000;
const N_RUNS = 3;

const log = (...a) => console.log("[spike]", ...a);
const post = (obj) => { window.__spikeResult = obj; window.__spikeDone = true; };
const fail = (phase, err) => {
  window.__spikeError = { phase, message: String(err?.stack ?? err) };
  window.__spikeDone = true;
};

try {
  const PIXI = await import("/node_modules/pixi.js/dist/pixi.min.mjs");
  const rng = new Rng(SEED);
  const symbols = buildSymbols(new Rng(SEED + 1n));
  const symPos = new Float64Array(symbols.n * 2);

  const app = new PIXI.Application();
  await app.init({ width: 1280, height: 800, antialias: false, background: "#0d1b2e", preference: "webgl" });
  document.body.appendChild(app.canvas);

  // stub map background: landmass blobs + graticule (NOT the province load)
  const PX_PER_DEG = 1280 / 350;
  const toPx = (lng, lat) => [((lng - WORLD.lngMin) * PX_PER_DEG), ((WORLD.latMax - lat) * PX_PER_DEG * (800 / 136) / PX_PER_DEG * PX_PER_DEG)];
  // simpler: vertical squash so the lat range fills 800px
  const Y_PER_DEG = 800 / 136;
  const toPx2 = (lng, lat) => [((lng - WORLD.lngMin) * PX_PER_DEG), ((WORLD.latMax - lat) * Y_PER_DEG)];
  const stub = new PIXI.Graphics();
  for (let i = 0; i < 60; i++) {
    const cx = rng.nextFloat() * 1280, cy = rng.nextFloat() * 800;
    const w = 30 + rng.nextFloat() * 120, h = 20 + rng.nextFloat() * 80;
    stub.rect(cx, cy, w, h).fill({ color: 0x1b3a5c, alpha: 0.9 });
  }
  for (let i = 0; i <= 12; i++) stub.moveTo((i * 1280) / 12, 0).lineTo((i * 1280) / 12, 800).stroke({ width: 1, color: 0x22344e });
  for (let i = 0; i <= 8; i++) stub.moveTo(0, (i * 800) / 8).lineTo(1280, (i * 800) / 8).stroke({ width: 1, color: 0x22344e });
  app.stage.addChild(stub);

  // 2000 dynamic symbols as tinted sprites
  const g = new PIXI.Graphics().circle(8, 8, 4.2).fill({ color: 0xffffff });
  const tex = app.renderer.generateTexture(g);
  const tints = [0xe5484d, 0x46a758, 0xf5a524];
  const sprites = [];
  for (let i = 0; i < symbols.n; i++) {
    const s = new PIXI.Sprite(tex); s.anchor.set(0.5); s.tint = tints[i % 3];
    app.stage.addChild(s); sprites.push(s);
  }
  const drawSymbols = (frame) => {
    symbols.position(frame, symPos);
    for (let i = 0; i < symbols.n; i++) {
      const [x, y] = toPx2(symPos[i * 2], symPos[i * 2 + 1]);
      sprites[i].position.set(x, y);
    }
  };
  drawSymbols(0);
  await measureFps(QUICK ? 2000 : 5000, (f) => drawSymbols(f));   // warm-up

  const runs = [];
  for (let r = 0; r < N_RUNS; r++) {
    let liveSymbols = 0;
    const m = await measureFps(T_RUN, (f) => {
      drawSymbols(f);
      liveSymbols = sprites.length;
    });
    runs.push({ fps: m.fps, symbolsLive: liveSymbols, frames: m.frames, ms: m.ms });
    log(`run${r + 1}: ${m.fps.toFixed(2)} fps (${liveSymbols} symbols)`);
  }

  post({
    engine: "pixi.js", engineVersion: PIXI.VERSION ?? "8.23.0",
    protocol: { runs: N_RUNS, runSeconds: T_RUN / 1000, symbols: symbols.n, update: "every frame (worst case)", stub: "60 landmass rects + graticule (NOT the province workload)" },
    determinism: { symbolChecksum100: symbols.checksum(100), symbolCount: symbols.n },
    runs,
  });
} catch (err) {
  fail("symbols-bench", err);
}
