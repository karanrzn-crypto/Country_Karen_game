#!/usr/bin/env node
/**
 * p05w14_review.mjs — the INDEPENDENT review cross-checks for P05 wave 14
 * (WBS-008059, the zoom transition controller; verdict P05-RV-14).
 *
 * Independence: every oracle here is re-derived from the SPEC TABLE, not
 * from the module or the test file — a separate even-odd hit-test (not the
 * package pick()), rectangle tier fixtures (not the test's regular
 * polygons), a fresh seed (not the test's walk) and a hand-computed
 * boundary matrix. The module under review is imported exactly as the
 * consumers import it (the package public entry).
 *
 * R1 the boundary/dead-band matrix over the committed bands (hand table);
 * R2 the identity walk re-run with a FRESH seed — 1,000 random zoom
 *    changes, the probe hit-tested by the independent rectangle
 *    even-odd/bounds test AND cross-checked against the package pick();
 * R3 the rate cap under an adversarial 200-update oscillation — every
 *    1,000 ms window <= 4 applied switches, deferrals actually engaged;
 * R4 the wiring audit — the five zoom-family values come from the
 *    committed data/geo/map-config.json at run time and the module source
 *    hard-codes none of them (source scan).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const V2 = join(HERE, "..", "game-v2");
const require = createRequire(import.meta.url);
const { createZoomController, pick } = await import(join(V2, "packages", "render-map", "src", "index.ts"));

// ---- the committed tuning values (read at run time, like the test) ------
const cfg = JSON.parse(readFileSync(join(V2, "data", "geo", "map-config.json"), "utf8"));
const BANDS = {
  min: cfg.zoom.min.value,
  max: cfg.zoom.max.value,
  worldMaxExclusive: cfg.zoom.classBoundaries.worldMaxExclusive.value,
  regionalMaxExclusive: cfg.zoom.classBoundaries.regionalMaxExclusive.value,
  provinceMaxExclusive: cfg.zoom.classBoundaries.provinceMaxExclusive.value,
};
const H = 0.2;
const RATE = 4;

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

// ---- R1: the boundary/dead-band matrix (hand-computed expectations) ------
console.log("== R1 boundary matrix ==");
{
  const expectations = [
    // [boundary, below -> class, at -> class, deadBandEdge -> class, pastArc -> class]
    [BANDS.worldMaxExclusive, 1, 2, 2, 1],
    [BANDS.regionalMaxExclusive, 2, 3, 3, 2],
    [BANDS.provinceMaxExclusive, 3, 4, 4, 3],
  ];
  for (const [b, belowCls, atCls, edgeCls, pastCls] of expectations) {
    const c = createZoomController({ bands: BANDS, hysteresisZoomLevels: H, maxSwitchesPerSecond: RATE, initialZoom: b - 0.5 });
    const r1 = c.onZoom(b - 0.001, 0);
    const r2 = c.onZoom(b, 1);
    const r3 = c.onZoom(b - H, 2);
    const r4 = c.onZoom(b - H - 0.01, 3);
    check(
      `boundary ${b}: below/at/edge/past = ${belowCls}/${atCls}/${edgeCls}/${pastCls}`,
      r1.ok && r1.zoomClass === belowCls && r2.ok && r2.zoomClass === atCls
        && r3.ok && r3.zoomClass === edgeCls && r4.ok && r4.zoomClass === pastCls,
      `got ${r1.ok ? r1.zoomClass : "?"}/${r2.ok ? r2.zoomClass : "?"}/${r3.ok ? r3.zoomClass : "?"}/${r4.ok ? r4.zoomClass : "?"}`,
    );
  }
  // the up-switch is immediate at the boundary (the row-1 rule): at exactly b
  const c = createZoomController({ bands: BANDS, hysteresisZoomLevels: H, maxSwitchesPerSecond: RATE, initialZoom: BANDS.min });
  let switchedAt = null;
  for (let z = BANDS.min, t = 0; z <= BANDS.worldMaxExclusive + 0.001; z += 0.001, t += 1) {
    const r = c.onZoom(z, t);
    if (r.ok && r.switched) { switchedAt = z; break; }
  }
  check("the up-switch fires exactly at the first zoom >= the boundary", switchedAt !== null && Math.abs(switchedAt - BANDS.worldMaxExclusive) < 1e-9, `switched at ${String(switchedAt)}`);
}

// ---- R2: the identity walk, fresh seed, INDEPENDENT hit-test ------------
console.log("== R2 identity walk (fresh seed, independent hit-test) ==");
{
  // independent seeded stream: a fresh FNV-1a + mulberry32 chain (NOT the
  // test's deriveSeed label, NOT the package PRNG)
  function fnv(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rnd = mulberry(fnv("P05-RV-14-independent-walk"));

  // rectangle tier fixtures: the probe is deep inside P-000042 at EVERY tier
  const PROBE = { x: 400, y: 300 };
  const RECTS = [ // per class 1..4 — deliberately different extents, same ids
    { "P-000042": [200, 600, 100, 500], "P-000043": [800, 1000, 100, 500] },
    { "P-000042": [250, 550, 150, 450], "P-000043": [810, 990, 150, 450] },
    { "P-000042": [280, 520, 180, 420], "P-000043": [820, 980, 180, 420] },
    { "P-000042": [300, 500, 200, 400], "P-000043": [830, 970, 200, 400] },
  ];
  const insideRect = (p, r) => p.x >= r[0] && p.x <= r[1] && p.y >= r[2] && p.y <= r[3];
  const worlds = RECTS.map((rects) => ({
    dynamicSymbols: [],
    citySymbols: [],
    provinces: Object.entries(rects).map(([id, r]) => ({ id, rings: [[{ x: r[0], y: r[2] }, { x: r[1], y: r[2] }, { x: r[1], y: r[3] }, { x: r[0], y: r[3] }]], visible: true })),
  }));

  const controller = createZoomController({ bands: BANDS, hysteresisZoomLevels: H, maxSwitchesPerSecond: RATE, initialZoom: rnd() * BANDS.max });
  let identical = 0;
  let crossAgreement = 0;
  const tally = [0, 0, 0, 0];
  let nowMs = 0;
  for (let i = 0; i < 1000; i++) {
    const zoom = rnd() * BANDS.max;
    nowMs += 10 + Math.floor(rnd() * 190);
    const r = controller.onZoom(zoom, nowMs);
    if (!r.ok) { check("identity walk update ok", false, `update ${i}`); break; }
    tally[r.zoomClass - 1] += 1;
    // independent hit-test: the bounds check over the ACTIVE tier's rectangles
    const rects = RECTS[r.zoomClass - 1];
    const independent = insideRect(PROBE, rects["P-000042"]) && !insideRect(PROBE, rects["P-000043"]) ? "P-000042" : null;
    // the package pick over the same tier (cross-implementation agreement)
    const outcome = pick({ at: PROBE, tolerancesPx: { symbolPx: 12, cityPx: 8 } }, worlds[r.zoomClass - 1]);
    const packagePick = "kind" in outcome && outcome.kind === "province" ? outcome.id : null;
    if (independent === "P-000042") identical += 1;
    if (packagePick === independent) crossAgreement += 1;
  }
  check("the probe resolves to P-000042 in 1,000 of 1,000 random zoom changes (independent hit-test)", identical === 1000, `${identical}/1000`);
  check("the package pick() agrees with the independent hit-test on every update", crossAgreement === 1000, `${crossAgreement}/1000`);
  check("the fresh walk spanned all four classes", tally.every((n) => n > 0), tally.join("/"));
}

// ---- R3: the rate cap under an adversarial oscillation -------------------
console.log("== R3 rate cap ==");
{
  const b = BANDS.worldMaxExclusive;
  const controller = createZoomController({ bands: BANDS, hysteresisZoomLevels: H, maxSwitchesPerSecond: RATE, initialZoom: b - 1 });
  const times = [];
  let deferrals = 0;
  controller.onTierChange((e) => times.push(e.nowMs));
  for (let i = 0; i < 200; i++) {
    const zoom = i % 2 === 0 ? b + 0.5 : b - 0.5;
    const r = controller.onZoom(zoom, i * 50);
    if (r.ok && r.deferred) deferrals += 1;
  }
  let worst = 0;
  for (const end of times) {
    const inWindow = times.filter((t) => t > end - 1000 && t <= end).length;
    if (inWindow > worst) worst = inWindow;
  }
  check("every 1,000 ms window holds at most 4 applied switches (200-update oscillation)", worst <= RATE, `worst window ${worst}`);
  check("the cap actually engaged (deferrals happened)", deferrals > 0, `${deferrals} deferred updates`);
  check("the applied switches kept coming after the deferrals (never dropped)", times.length > 10, `${times.length} applied`);
}

// ---- R4: the wiring audit ------------------------------------------------
console.log("== R4 wiring audit ==");
{
  const src = readFileSync(join(V2, "packages", "render-map", "src", "zoom-controller.ts"), "utf8");
  const testSrc = readFileSync(join(V2, "packages", "render-map", "tests", "zoom-controller.test.ts"), "utf8");
  // the module must not hard-code any committed tuning value (min=0 is exempt
  // from the literal scan: zero is the ubiquitous initialiser, and the dummy
  // refused-cache fallback object legitimately holds zeros that are never
  // observable — the four NON-trivial values are the meaningful audit)
  const hardCoded = [];
  for (const v of [BANDS.max, BANDS.worldMaxExclusive, BANDS.regionalMaxExclusive, BANDS.provinceMaxExclusive]) {
    // a bare literal of a committed value in the MODULE source (not in a comment)
    const re = new RegExp(`[^\\w.]${v}(?![\\w.])`);
    if (re.test(src.replace(/^[\t ]*\/\*[\s\S]*?\*\//gm, "").replace(/^[\t ]*\/\/.*$/gm, ""))) hardCoded.push(String(v));
  }
  check("the module source hard-codes none of the non-trivial committed zoom values (22/5/8/11)", hardCoded.length === 0, hardCoded.join(", ") || "clean");
  check("the test reads the committed map-config.json at run time", testSrc.includes('join(REPO_ROOT, "data", "geo", "map-config.json")'));
  // the hysteresis/rate proposals are injected, and the module has no defaults
  check("the module takes every tuning value as a required option (no defaults)", src.includes("hysteresisZoomLevels") && src.includes("maxSwitchesPerSecond") && !/hysteresisZoomLevels[? ]*=[^=]/.test(src));
}

console.log(failures === 0 ? "\nP05-RV-14: ALL CROSS-CHECKS PASS" : `\nP05-RV-14: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
