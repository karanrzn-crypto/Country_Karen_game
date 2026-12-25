/**
 * packages/render-map/spikes/pixijs/world-gates.ts — DRIVER for the PixiJS
 * fallback renderer spike (WBS-008045 + WBS-038033).
 *
 * Usage:
 *   node packages/render-map/spikes/pixijs/world-gates.ts [--quick] [--no-soak]
 *
 * Artifacts:
 *   packages/render-map/spikes/pixijs/artifacts/world-gates.json       (this run)
 *   packages/render-map/spikes/pixijs/artifacts/comparison-maplibre-pixijs.json
 *     (the WBS-038033 comparison table in the same units — written only when
 *      the MapLibre artifact exists; both engines' numbers side by side)
 *
 * The two PixiJS gates per WBS-008045 (GEO.009 schema):
 *   - >= 60 FPS with 4000+ polygons and 2000 symbols
 *   - recolour of 4500 provinces <= 16 ms (median of 30; p95 of 100 recorded)
 */
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  startServer, launchBrowser, openPage, waitForResult, browserEnvironment,
  median, p95, fmt,
} from "../../../tools/perf/browser-runner.ts";
import { seedFor, summarize, type VerdictRow } from "../../../tools/perf/harness.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const QUICK = process.argv.includes("--quick");
const NO_SOAK = process.argv.includes("--no-soak");
const SCENARIO_ID = "MAP-WORLD-GATES-v1 (pixi.js fallback; 4500 provinces single vertex-coloured mesh, 2000 symbol sprites per-frame, recolour x100, 10-min soak)";

interface PageResult {
  engine: string; engineVersion: string;
  protocol: Record<string, unknown> & { triangles: number; worldScalePx: number; differencesVsMaplibre: string };
  determinism: { vertexTotal: number; triangleCount: number; symbolChecksum100: number; provinceCount: number; countryCount: number };
  fps: number[]; fpsStatic: number[]; symbolUpdateMs: number[]; recolourMs: number[];
  soak: { samples: { t: number; mb: number }[]; maxMB: number; growthRatio: number } | null;
}

async function main(): Promise<void> {
  const { port, stop } = await startServer();
  const { hex } = seedFor(SCENARIO_ID);
  const browser = await launchBrowser();
  const handle = await openPage(browser, port,
    `/packages/render-map/spikes/pixijs/world-gates.html?seed=${hex}&quick=${QUICK ? 1 : 0}&soak=${NO_SOAK ? 0 : 1}`);

  let raw: unknown = null;
  let env: Awaited<ReturnType<typeof browserEnvironment>> | null = null;
  let pageError: unknown = null;
  try {
    raw = await waitForResult(handle, QUICK ? 300_000 : 2_400_000);
    env = await browserEnvironment("MAP-WORLD-GATES-v1/pixi", handle.page);
    pageError = await handle.page.evaluate(() => (window as any).__spikeError ?? null).catch(() => null);
  } finally {
    await browser.close();
    await stop();
  }
  if (pageError || !raw) { console.error("SPIKE_CRASHED:", pageError ?? "no result"); process.exit(2); }
  const r = raw as PageResult;

  const medianFps = median(r.fps);
  const recMedian30 = median(r.recolourMs.slice(0, 30));
  const recP95_100 = p95(r.recolourMs);

  const verdict: Record<string, VerdictRow> = {};
  verdict["determinism-check"] = {
    result: (r.determinism.provinceCount === 4500 && r.determinism.countryCount === 173 && r.determinism.triangleCount > 0 && r.determinism.symbolChecksum100 > 0) ? "pass" : "fail",
    measured: r.determinism.vertexTotal, threshold: 4500, unit: "provinces/checksum stable",
  };
  verdict["gateA-world-fps"] = { result: medianFps >= 60 ? "pass" : "fail", measured: Number(medianFps.toFixed(2)), threshold: 60, unit: "fps (median of 3 x 60 s, 2000 symbol sprites/frame)" };
  verdict["gateB-recolour-median30"] = { result: recMedian30 <= 16 ? "pass" : "fail", measured: Number(recMedian30.toFixed(2)), threshold: 16, unit: "ms (median of 30 recolours = full vertex-colour rewrite + single buffer upload)" };
  verdict["uix-recolour-p95-100"] = { result: recP95_100 <= 16 ? "pass" : "fail", measured: Number(recP95_100.toFixed(2)), threshold: 16, unit: "ms (p95 over 100 recolours)" };
  if (r.soak) {
    verdict["memory-10min"] = {
      result: (r.soak.maxMB <= 512 && r.soak.growthRatio <= 1.10) ? "pass" : "fail",
      measured: Number(r.soak.maxMB.toFixed(1)), threshold: 512, unit: "MB max JS heap over 10-min interaction",
      note: `growthRatio=${r.soak.growthRatio.toFixed(3)}`,
    };
  }

  const stats: Record<string, ReturnType<typeof summarize>> = {
    "world-fps": summarize(r.fps, "fps", 1),
    "world-fps-static-symbols": summarize(r.fpsStatic, "fps", 0),
    "symbol-update-2000-ms": summarize(r.symbolUpdateMs, "ms", 1),
    "recolour-ms": summarize(r.recolourMs, "ms", 1),
  };
  if (r.soak) stats["soak-heap-mb"] = summarize(r.soak.samples.map((s) => s.mb), "MB", 0);

  const report = {
    benchmarkId: "MAP-WORLD-GATES-v1/pixi",
    seed: { hex, scenarioId: SCENARIO_ID },
    environment: env!,
    runStatistics: stats,
    verdict,
  };
  const outDir = join(HERE, "artifacts");
  mkdirSync(outDir, { recursive: true });
  const artifactPath = join(outDir, QUICK ? "world-gates.quick.json" : "world-gates.json");
  writeFileSync(artifactPath, JSON.stringify({ ...report, page: r }, null, 2) + "\n");

  // ------------------------------------------ WBS-038033 comparison table
  const maplibreArtifact = join(HERE, "..", "maplibre", "artifacts", QUICK ? "world-gates.quick.json" : "world-gates.json");
  let comparison = null;
  if (existsSync(maplibreArtifact)) {
    const ml = JSON.parse(readFileSync(maplibreArtifact, "utf8"));
    comparison = {
      benchmarkId: "MAP-WORLD-GATES-v1/comparison (WBS-038033)",
      note: "same synthetic world (same seed stream), same units; sandbox SwiftShader software renderer — pre-reference early evaluation, final ADR-0007 verdicts need the target-class run (PRF#gates)",
      workloadDifferences: r.protocol.differencesVsMaplibre,
      table: [
        { metric: "world FPS (median, 2000 symbols/frame)", maplibre: ml.runStatistics["world-fps-8layers"]?.median ?? null, unit: "fps", pixijs: medianFps, gate: ">= 60" },
        { metric: "recolour 4500 provinces (median of 30)", maplibre: ml.runStatistics["recolour-batch-ms"]?.median ?? null, unit: "ms", pixijs: recMedian30, gate: "<= 16" },
        { metric: "symbol update 2000/frame (median)", maplibre: ml.runStatistics["setdata-2000-symbols-ms"]?.median ?? null, unit: "ms", pixijs: median(r.symbolUpdateMs), gate: "frame budget share" },
        { metric: "memory max (10-min soak, MB)", maplibre: ml.runStatistics["soak-heap-mb"]?.max ?? null, unit: "MB", pixijs: r.soak?.maxMB ?? null, gate: "<= 512" },
      ],
      environment: report.environment,
    };
    writeFileSync(join(outDir, QUICK ? "comparison-maplibre-pixijs.quick.json" : "comparison-maplibre-pixijs.json"), JSON.stringify(comparison, null, 2) + "\n");
  }

  console.log(`\n=== PixiJS world gates (${QUICK ? "QUICK" : "FULL"}) ===`);
  console.log(`engine            : ${r.engine}@${r.engineVersion}`);
  console.log(`gateA  world fps  : ${fmt(medianFps)} fps (>=60) — ${verdict["gateA-world-fps"].result.toUpperCase()}`);
  console.log(`info   static syms: ${fmt(median(r.fpsStatic))} fps; symbol update ${fmt(median(r.symbolUpdateMs))} ms/frame`);
  console.log(`gateB  recolour30 : ${fmt(recMedian30)} ms (<=16) — ${verdict["gateB-recolour-median30"].result.toUpperCase()}`);
  console.log(`info   recolour95 : ${fmt(recP95_100)} ms p95`);
  if (r.soak) console.log(`memory           : max ${fmt(r.soak.maxMB)} MB, growth ${r.soak.growthRatio.toFixed(2)}x — ${verdict["memory-10min"].result.toUpperCase()}`);
  if (comparison) console.log(`comparison       : written (maplibre vs pixijs, same units)`);
  console.log(`artifact          : ${artifactPath}`);
  process.exit(Object.values(verdict).some((v) => v.result === "fail") ? 1 : 0);
}

main().catch((e) => { console.error("SPIKE_CRASHED:", e); process.exit(2); });
