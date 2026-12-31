#!/usr/bin/env node
/**
 * apps/desktop/scripts/base-map-session.mjs — the DRIVER of the base-map
 * scripted session (WBS-008058 acceptance evidence).
 *
 * What it drives: the session page (session.html + the esbuild bundle of
 * session-entry.ts — the REAL desktop-edge modules and the REAL MapLibre
 * map on the REAL committed datasets) through the acceptance script:
 *
 *   1. BOOT            — the page assembles the view (4,589 provinces +
 *                        252 border entities), issues the ONE batched
 *                        recolour and reads back EVERY feature state;
 *   2. POINTER PATH    — real Playwright mouse input on the canvas: drag
 *                        pans and wheel zooms, each verified against the
 *                        engine camera and the adapter's camera-changed;
 *   3. KEYBOARD PATH   — real Playwright keyboard input to the document:
 *                        arrow pans, + / - zoom steps, Home reset, each
 *                        verified the same way;
 *   4. SESSION LOOP    — the scripted 5-minute session (30 s in --quick):
 *                        a seeded mix of pointer ops, keyboard ops and
 *                        recolour batches (one every ~10 s with a 500-
 *                        province spot-check readback), with the page
 *                        collecting window errors and unhandled
 *                        rejections the whole time;
 *   5. VERDICT + ARTIFACT — the named checks (below) decide PASS/FAIL and
 *                        the 5-field report lands in
 *                        apps/desktop/artifacts/base-map-session.json.
 *
 * The named checks (the acceptance, one row each):
 *   render-4500-provinces   — the committed dataset rendered (4,589 ≥ the
 *                             acceptance's 4,500) with both layers ready;
 *   recolour-100-one-update — the full readback matched 100% of provinces
 *                             from ONE setLayerColors call;
 *   pan-zoom-pointer        — pointer drags and wheel zooms moved the
 *                             camera and settled through camera-changed;
 *   pan-zoom-keyboard       — keyboard pans/zooms/resets moved the camera
 *                             through setCamera and settled the same way;
 *   zero-unhandled-5min     — 0 window errors and 0 unhandled rejections
 *                             over the scripted session.
 *
 * Environment honesty (PRF#gates): this sandbox runs SwiftShader software
 * WebGL — an honest PRE-REFERENCE signal, exactly like the ADR-0007 spike
 * runs; the artifact's environment field records the real driver string.
 *
 * Usage: node apps/desktop/scripts/base-map-session.mjs [--quick]
 */
/* global window */
// The page.evaluate callbacks below are BROWSER-context code (they run
// inside the session page); the driver around them is Node. The eslint
// scope of this file is Node, so the one browser global the evaluate
// snippets reference is declared via the global comment above.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  startServer, launchBrowser, openPage, browserEnvironment, REPO_ROOT,
} from "../../../packages/tools/perf/browser-runner.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const QUICK = process.argv.includes("--quick");
const SESSION_MS = QUICK ? 30_000 : 300_000; // the acceptance's 5-minute session
const SCENARIO_ID =
  "GEO-BASEMAP-SESSION-v1 (4,589 committed provinces + 252 borders, real MapLibre GL JS 6.22.0 over SwiftShader, one 100%-recolour batch + pointer/keyboard camera paths + scripted session)";

// ---- seeded driver stream (xorshift32 — the same family the page uses) ----------------

const SEED_HEX = "0x9e3779b97f4a7c15"; // frozen scenario seed (splitmix64-style constant)
let rngState = Number(BigInt.asUintN(32, BigInt(SEED_HEX)));
function rand() {
  rngState ^= rngState << 13;
  rngState ^= rngState >>> 17;
  rngState ^= rngState << 5;
  rngState = rngState | 0;
  return (rngState >>> 0) / 2 ** 32;
}
const randInt = (n) => Math.floor(rand() * n);

// ---- helpers ---------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function snapshot(page) {
  return page.evaluate(() => window.__baseMapSession?.snapshot() ?? null);
}

async function camera(page) {
  return page.evaluate(() => window.__baseMapSession?.camera() ?? null);
}

/** Wait until the adapter's camera-changed counter grows past the baseline. */
async function waitCameraChange(page, baseline, timeoutMs = 8_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const snap = await snapshot(page);
    if (snap && snap.counters.cameraChanged > baseline) return true;
    await sleep(120);
  }
  return false;
}

/** A real pointer drag on the map canvas (down, moves, up). */
async function pointerDrag(page, dx, dy) {
  const cx = 640, cy = 400;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(cx + Math.round((dx * i) / steps), cy + Math.round((dy * i) / steps));
    await sleep(16);
  }
  await page.mouse.up();
  await sleep(250); // let the settle land
}

/** A real wheel zoom on the map canvas. */
async function wheelZoom(page, clicks) {
  const cx = 640, cy = 400;
  for (let i = 0; i < Math.abs(clicks); i++) {
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, clicks > 0 ? -120 : 120);
    await sleep(90);
  }
  await sleep(350); // wheel settles with a debounce
}

// ---- the session ------------------------------------------------------------------------

async function main() {
  // 0. bundle the REAL modules for the page (esbuild, the pinned root dep).
  //    NOTE: this esbuild build parses --outfile/--outdir ONLY in the
  //    equals form (see `esbuild --help`) — the separated two-argument
  //    form is rejected as an invalid build flag.
  const bundle = join(HERE, "session-bundle.mjs");
  execFileSync(join(REPO_ROOT, "node_modules", ".bin", "esbuild"), [
    join(HERE, "session-entry.ts"),
    "--bundle", "--format=esm", "--platform=browser",
    `--outfile=${bundle}`,
    "--log-level=error",
  ], { cwd: REPO_ROOT, stdio: "inherit", maxBuffer: 16 * 1024 * 1024 });

  const { port, stop } = await startServer();
  const browser = await launchBrowser();
  const handle = await openPage(browser, port, `/apps/desktop/scripts/session.html?seed=${SEED_HEX}&quick=${QUICK ? 1 : 0}`);
  const { page } = handle;

  const checks = [];
  const check = (name, pass, measured, note) => {
    checks.push({ name, result: pass ? "pass" : "fail", measured, note: note ?? "" });
    console.log(`  ${pass ? "PASS" : "FAIL"}  ${name} (${String(measured)}) ${note ?? ""}`);
    return pass;
  };

  try {
    // 1. BOOT — the page assembles the real view and issues the acceptance recolour
    console.log("[session] boot: assembling the base map view (4,589 provinces, real MapLibre over SwiftShader)…");
    let bootSnap = null;
    const bootDeadline = Date.now() + 90_000;
    while (Date.now() < bootDeadline) {
      const ready = await page.evaluate(() => window.__baseMapSession !== undefined);
      if (ready) {
        bootSnap = await snapshot(page);
        break;
      }
      await sleep(250);
    }
    if (bootSnap === null) throw new Error(`boot timeout — the page never exposed the session state; collected page errors: ${handle.errors.slice(0, 8).join(" | ") || "none"}`);
    const bootError = await page.evaluate(() => window.__baseMapSession?.bootError ?? null);
    if (bootError !== null && bootError !== undefined) {
      throw new Error(`boot refused: ${JSON.stringify(bootError)}`);
    }
    const boot = bootSnap.boot;
    console.log(`[session] boot ok — maplibre ${String(boot.maplibreVersion)}, ${String(boot.provinces)} provinces, ${String(boot.countries)} countries`);
    const layerIds = (boot.layerReadyEvents ?? []).join(",");
    check("render-provinces-4500", boot.provinces >= 4500, boot.provinces,
      `committed provinces rendered (>= 4500); layers ready: ${layerIds}`);

    const full = bootSnap.recolour.fullReadback;
    check("recolour-100-one-update",
      full !== null && full.checked === boot.provinces && full.matched === boot.provinces,
      full ? `${String(full.matched)}/${String(full.checked)}` : "none",
      `first batch ${String(Math.round(bootSnap.recolour.firstBatchMs))}ms, one setLayerColors update, getFeatureState readback`);

    // 2. POINTER PATH — real drags and wheel zooms
    console.log("[session] pointer path: real drags + wheel zooms…");
    const beforePointer = await camera(page);
    let pointerBaseline = (await snapshot(page)).counters.cameraChanged;
    await pointerDrag(page, 120, 40);
    await pointerDrag(page, -80, -30);
    await wheelZoom(page, 2);
    const pointerSettled = await waitCameraChange(page, pointerBaseline);
    const afterPointer = await camera(page);
    const moved =
      afterPointer !== null && beforePointer !== null
      && (Math.abs(afterPointer.lon - beforePointer.lon) > 1e-6
        || Math.abs(afterPointer.lat - beforePointer.lat) > 1e-6
        || Math.abs(afterPointer.continuousZoom - beforePointer.continuousZoom) > 1e-3);
    check("pan-zoom-pointer", moved && pointerSettled,
      `${(afterPointer.lon - beforePointer.lon).toFixed(3)}deg/${(afterPointer.continuousZoom - beforePointer.continuousZoom).toFixed(2)}zoom`,
      "2 drags + 2 wheel clicks, camera moved and settled through camera-changed");

    // 3. KEYBOARD PATH — real key presses to the document. Home first: the
    //    pointer path may have left the camera at any class, and the zoom
    //    keys issue no move at a domain edge — resetting to the boot camera
    //    makes the five measured presses deterministic (pan, pan, +, -, Home)
    console.log("[session] keyboard path: arrow pans, zoom steps, Home reset…");
    let keyBaseline = (await snapshot(page)).counters.cameraChanged;
    await page.keyboard.press("Home");
    await sleep(400);
    await page.keyboard.press("ArrowRight");
    await sleep(320);
    await page.keyboard.press("ArrowDown");
    await sleep(320);
    await page.keyboard.press("+");
    await sleep(320);
    await page.keyboard.press("-");
    await sleep(320);
    await page.keyboard.press("Home");
    await sleep(500);
    const keysSettled = await waitCameraChange(page, keyBaseline, 6_000);
    const keysSnapshot = await snapshot(page);
    const keysMoved = keysSnapshot.counters.keyboardMoves >= 6;
    check("pan-zoom-keyboard", keysMoved && keysSettled,
      `${String(keysSnapshot.counters.keyboardMoves)} moves`,
      "6 presses (Home reset, 2 pan, +, -, Home) through setCamera — deterministic from the boot camera; settled through camera-changed");

    // 4. THE SCRIPTED SESSION — the seeded mixed loop
    console.log(`[session] scripted session: ${String(SESSION_MS / 1000)}s of mixed pointer/keyboard/recolour ops…`);
    const sessionStart = Date.now();
    let ops = 0, batch = 1;
    let lastRecolourAt = 0;
    const nextRecolourGap = () => 8_000 + randInt(4_000);
    let nextRecolourDue = nextRecolourGap();
    while (Date.now() - sessionStart < SESSION_MS) {
      const op = randInt(10);
      if (op < 4) {
        await pointerDrag(page, randInt(200) - 100, randInt(120) - 60);
      } else if (op < 6) {
        await wheelZoom(page, 1 + randInt(2));
      } else if (op < 9) {
        const key = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "-", "Home"][randInt(7)];
        await page.keyboard.press(key);
        await sleep(180);
      }
      if (Date.now() - sessionStart - lastRecolourAt > nextRecolourDue) {
        lastRecolourAt = Date.now() - sessionStart;
        nextRecolourDue = nextRecolourGap();
        const result = await page.evaluate((b) => window.__baseMapSession?.recolour(b), batch);
        batch += 1;
        if (result && result.spotReadback.matched !== result.spotReadback.checked) {
          console.log(`  spot-readback mismatch on batch ${String(batch - 1)}: ${JSON.stringify(result.spotReadback.mismatchedIds)}`);
        }
      }
      ops += 1;
      await sleep(200 + randInt(400));
    }
    const sessionDurationMs = Date.now() - sessionStart;

    // 5. THE VERDICT — zero unhandled exceptions over the whole scripted session
    const finalSnap = await snapshot(page);
    const windowErrors = finalSnap.exceptions.windowErrors;
    const unhandled = finalSnap.exceptions.unhandledRejections;
    const renderErrors = finalSnap.renderErrors;
    check("zero-unhandled-5min", windowErrors.length === 0 && unhandled.length === 0,
      `${String(windowErrors.length)} errors / ${String(unhandled.length)} rejections`,
      `over ${String(Math.round(sessionDurationMs / 1000))}s (${String(ops)} ops, ${String(batch)} recolour batches)`);

    // spot-check honesty across ALL batches (including the loop's)
    const spot = finalSnap.recolour.spotChecks;
    const spotPass = spot.checked === spot.matched;
    checks.push({
      name: "recolour-spot-readbacks",
      result: spotPass ? "pass" : "fail",
      measured: `${String(spot.matched)}/${String(spot.checked)}`,
      note: "seeded 500-province spot checks across every scripted batch",
    });
    console.log(`  ${spotPass ? "PASS" : "FAIL"}  recolour-spot-readbacks (${String(spot.matched)}/${String(spot.checked)})`);

    // ---- the artifact (the 5 required fields) --------------------------------------
    const environment = await browserEnvironment("GEO-BASEMAP-SESSION-v1", page);
    const overallPass = checks.every((c) => c.result === "pass");
    const artifact = {
      benchmarkId: "GEO-BASEMAP-SESSION-v1",
      seed: { hex: SEED_HEX, scenarioId: SCENARIO_ID },
      environment,
      runStatistics: {
        boot: {
          maplibreVersion: boot.maplibreVersion,
          provinces: boot.provinces,
          countries: boot.countries,
          engineErrors: boot.engineErrors,
          layerReadyEvents: boot.layerReadyEvents,
        },
        recolour: {
          batches: finalSnap.recolour.batches,
          provincesPerBatch: boot.provinces,
          firstBatchMs: finalSnap.recolour.firstBatchMs,
          maxBatchMs: finalSnap.recolour.maxBatchMs,
          lastBatchMs: finalSnap.recolour.lastBatchMs,
          fullReadback: finalSnap.recolour.fullReadback,
          spotChecks: finalSnap.recolour.spotChecks,
        },
        pointerPath: {
          verified: checks.find((c) => c.name === "pan-zoom-pointer")?.result === "pass",
          cameraDelta: `${(afterPointer.lon - beforePointer.lon).toFixed(4)}deg lon, ${(afterPointer.continuousZoom - beforePointer.continuousZoom).toFixed(3)} zoom`,
        },
        keyboardPath: {
          verified: checks.find((c) => c.name === "pan-zoom-keyboard")?.result === "pass",
          keyboardMoves: keysSnapshot.counters.keyboardMoves,
        },
        sessionLoop: {
          durationMs: sessionDurationMs,
          ops,
          recolourBatches: batch,
          cameraChangedEvents: finalSnap.counters.cameraChanged,
          pickHoverEvents: finalSnap.counters.pickHover,
          provinceHoveredEvents: finalSnap.counters.provinceHovered,
          renderErrors,
        },
        exceptions: { windowErrors, unhandledRejections: unhandled },
        pageConsoleErrors: handle.errors,
      },
      verdict: {
        overall: overallPass ? "PASS" : "FAIL",
        checks: checks.map(({ name, result, measured, note }) => ({ name, result, measured: String(measured), note })),
      },
    };

    const artifactDir = join(REPO_ROOT, "apps", "desktop", "artifacts");
    mkdirSync(artifactDir, { recursive: true });
    const artifactPath = join(artifactDir, "base-map-session.json");
    writeFileSync(artifactPath, JSON.stringify(artifact, null, 2) + "\n");
    console.log(`[session] artifact: ${artifactPath}`);
    console.log(`[session] VERDICT: ${overallPass ? "PASS" : "FAIL"}`);
    if (renderErrors.length > 0) {
      console.log(`[session] note: ${String(renderErrors.length)} render-error events recorded (typed channel, telemetry)`);
    }
    process.exitCode = overallPass ? 0 : 1;
  } finally {
    await browser.close();
    await stop();
  }
}

main().catch((err) => {
  console.error(`[session] driver failed: ${err instanceof Error ? err.stack : String(err)}`);
  process.exit(2);
});
