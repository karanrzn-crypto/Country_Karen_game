/**
 * packages/render-map/spikes/synthetic-world.js — deterministic synthetic
 * world for the P02 render-gate spikes (WBS-008009 / WBS-008045 / WBS-008046 /
 * WBS-005011). BROWSER-SIDE ESM module (plain JS, served by the spike static
 * server; no build step — throwaway spike code is discarded after the P02
 * decision record per WBS-038030 boundary note).
 *
 * Determinism (PRF#harness-spike seed rule): every value is derived from a
 * splitmix64 stream seeded by the driver with seedFor(scenarioId). No
 * Math.random anywhere. Two runs with the same seed produce identical
 * geometry and identical symbol trajectories.
 *
 * Workload assumptions (recorded in every artifact that uses this module):
 *  - WORLD: 4,500 provinces as a 90x50 grid over lng [-170,180] / lat
 *    [-58,78]; each province polygon has 8..32 vertices (triangular-ish
 *    distribution, mean ~20) — representative of admin-1 boundaries after
 *    world-zoom simplification (10-50 vertices typical). Coastal provinces
 *    are NOT more complex here; this is disclosed as a synthetic-geometry
 *    limitation, not hidden.
 *  - 173 countries: provinces grouped by consecutive id ranges (4,500/173 ~
 *    26 provinces per country; real distribution is long-tailed — disclosed).
 *  - SYMBOLS: 2,000 dynamic symbols (units/fleets/chokepoints), each moving
 *    on a deterministic closed loop; positions are a pure function of the
 *    frame index (interpolated per frame = worst-case update cadence).
 *  - CITY: 5,000 building polygons (4..6 vertices) inside a ~2.2km x 2.2km
 *    box at zoom 16 + up to 2,000 symbols (city gate uses 2,000).
 */

// ------------------------------------------------------------ splitmix64 rng
const MASK64 = (1n << 64n) - 1n;
function splitmix64(state) {
  let z = (state + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}
export class Rng {
  constructor(seed) {
    if (typeof seed !== "bigint" || seed <= 0n) throw new Error("NO_SEED");
    this.state = seed & MASK64;
  }
  nextU64() { this.state = splitmix64(this.state); return this.state; }
  nextFloat() { return Number(this.nextU64() >> 11n) / Number(1n << 53n); }
  nextInt(maxExclusive) { return Number(this.nextU64() % BigInt(maxExclusive)); }
  /** triangular-ish in [min,max]: sum of two uniforms (mean-centred) */
  nextTri(min, max) {
    const a = this.nextFloat(), b = this.nextFloat();
    return min + (a + b) * 0.5 * (max - min);
  }
}

// ------------------------------------------------------------ world geometry
export const WORLD = {
  cols: 90, rows: 50,            // 4,500 provinces
  lngMin: -170, lngMax: 180,
  latMin: -58, latMax: 78,
  nCountries: 173,
  nSymbols: 2000,
};

/** Build 4,500 province polygons + country assignment.
 *  Returns { provinces: Float64Array-flat coords per province array,
 *            countryOf: Int32Array, vertexCounts } */
export function buildProvinces(rng) {
  const { cols, rows, lngMin, lngMax, latMin, latMax } = WORLD;
  const dx = (lngMax - lngMin) / cols, dy = (latMax - latMin) / rows;
  const provinces = [];       // array of number[][] rings (single ring each)
  const countryOf = new Int32Array(cols * rows);
  const groups = splitCountries(rng, cols * rows, WORLD.nCountries);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const id = r * cols + c;
      const x0 = lngMin + c * dx, y0 = latMin + r * dy;
      const targetVerts = Math.max(8, Math.min(32, Math.round(rng.nextTri(8, 32))));
      const ring = makeJitteredRect(rng, x0, y0, dx, dy, targetVerts);
      provinces.push([ring]);
      countryOf[id] = groups[id];
    }
  }
  return { provinces, countryOf, vertexTotal: provinces.flat(2).length / 2 };
}

function makeJitteredRect(rng, x0, y0, dx, dy, nVerts) {
  // walk the rectangle perimeter, place nVerts points with jittered offsets
  const j = () => (rng.nextFloat() - 0.5) * 0.30;  // up to ±15% of cell per side
  const pts = [];
  const perSide = Math.max(2, Math.floor(nVerts / 4));
  const push = (x, y) => pts.push([x, y]);
  // bottom edge (left->right), right edge (bottom->top), top, left
  for (let i = 0; i < perSide; i++) push(x0 + (dx * i) / perSide + j() * dx, y0 + j() * dy);
  for (let i = 0; i < perSide; i++) push(x0 + dx + j() * dx, y0 + (dy * i) / perSide + j() * dy);
  for (let i = 0; i < perSide; i++) push(x0 + dx - (dx * i) / perSide + j() * dx, y0 + dy + j() * dy);
  for (let i = 0; i < perSide; i++) push(x0 + j() * dx, y0 + dy - (dy * i) / perSide + j() * dy);
  return pts;
}

function splitCountries(rng, nProvinces, nCountries) {
  // deterministic unequal split: weight_i = 0.5 + rng, normalised
  const w = [];
  for (let i = 0; i < nCountries; i++) w.push(0.5 + rng.nextFloat());
  const sum = w.reduce((a, b) => a + b, 0);
  const bounds = [0];
  let acc = 0;
  for (let i = 0; i < nCountries - 1; i++) { acc += nProvinces * (w[i] / sum); bounds.push(Math.round(acc)); }
  bounds.push(nProvinces);
  const countryOf = new Int32Array(nProvinces);
  for (let k = 0; k < nCountries; k++) {
    for (let p = bounds[k]; p < bounds[k + 1]; p++) countryOf[p] = k;
  }
  return countryOf;
}

// ------------------------------------------------------------ dynamic symbols
/** 2,000 symbols; position(frame) is a pure deterministic function. */
export function buildSymbols(rng, n = WORLD.nSymbols, lngMin = WORLD.lngMin, lngMax = WORLD.lngMax, latMin = WORLD.latMin, latMax = WORLD.latMax) {
  const base = new Float64Array(n * 2);
  const phase = new Float64Array(n * 2);
  const amp = new Float64Array(n * 2);
  const freq = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    base[i * 2] = lngMin + rng.nextFloat() * (lngMax - lngMin);
    base[i * 2 + 1] = latMin + rng.nextFloat() * (latMax - latMin);
    phase[i * 2] = rng.nextFloat() * Math.PI * 2;
    phase[i * 2 + 1] = rng.nextFloat() * Math.PI * 2;
    amp[i * 2] = 0.4 + rng.nextFloat() * 1.2;        // degrees
    amp[i * 2 + 1] = 0.25 + rng.nextFloat() * 0.8;
    freq[i * 2] = 0.004 + rng.nextFloat() * 0.010;   // rad per frame
    freq[i * 2 + 1] = 0.003 + rng.nextFloat() * 0.008;
  }
  return {
    n,
    /** deterministic closed-loop trajectory; frame = rAF frame index */
    position(frame, out) {
      for (let i = 0; i < n; i++) {
        const t = frame;
        out[i * 2] = base[i * 2] + amp[i * 2] * Math.sin(freq[i * 2] * t + phase[i * 2]);
        out[i * 2 + 1] = base[i * 2 + 1] + amp[i * 2 + 1] * Math.cos(freq[i * 2 + 1] * t + phase[i * 2 + 1]);
      }
      return out;
    },
    checksum(frame) {
      const out = new Float64Array(n * 2);
      this.position(frame, out);
      let acc = 0;
      for (let i = 0; i < out.length; i++) acc = (acc + Math.round(out[i] * 1e6)) % 2147483647;
      return acc;
    },
  };
}

// ------------------------------------------------------------ city geometry
export const CITY = {
  /** ~2.2km x 2.2km box near (51.410, 35.700) */
  centerLng: 51.410, centerLat: 35.700, spanDeg: 0.020,
  nBuildings: 5000, zoom: 16,
};

export function buildCity(rng) {
  const { centerLng, centerLat, spanDeg, nBuildings } = CITY;
  const lng0 = centerLng - spanDeg / 2, lat0 = centerLat - spanDeg / 2;
  const buildings = [];       // number[][] rings (4..6 verts)
  for (let i = 0; i < nBuildings; i++) {
    const w = 0.00012 + rng.nextFloat() * 0.00058;   // ~13..78 m
    const h = 0.00012 + rng.nextFloat() * 0.00058;
    const x = lng0 + rng.nextFloat() * (spanDeg - w);
    const y = lat0 + rng.nextFloat() * (spanDeg - h);
    const extra = rng.nextInt(3);                    // 0..2 extra verts
    const ring = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    for (let k = 0; k < extra; k++) ring.splice(1 + rng.nextInt(ring.length - 1), 0, [x + rng.nextFloat() * w, y + rng.nextFloat() * h]);
    buildings.push(ring);
  }
  return { buildings, lng0, lat0, spanDeg };
}

// ------------------------------------------------------------ shared fps meter
/** Count rAF frames over a wall-clock duration while `onFrame(frameIdx)`
 *  runs every frame (the workload). Returns fps + frame-time stats. */
export function measureFps(durationMs, onFrame) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let frames = 0, last = t0;
    const gaps = [];
    let done = false;
    function step(now) {
      if (done) return;
      onFrame(frames);
      frames++;
      gaps.push(now - last);
      last = now;
      if (now - t0 >= durationMs) {
        done = true;
        const fps = frames / ((now - t0) / 1000);
        gaps.sort((a, b) => a - b);
        resolve({
          fps,
          frames,
          ms: now - t0,
          frameMsMedian: gaps[Math.floor(0.5 * (gaps.length - 1))],
          frameMsP5: gaps[Math.floor(0.95 * (gaps.length - 1))], // slowest 5% boundary
        });
        return;
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
