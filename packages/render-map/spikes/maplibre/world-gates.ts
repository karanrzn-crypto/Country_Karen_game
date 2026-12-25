/**
 * packages/render-map/spikes/maplibre/world-gates.ts — DRIVER for the
 * MapLibre GL JS world render-gate spike (WBS-008009; ADR-0007 gates 1-4;
 * recolour protocol of WBS-038032 measured in the same run; 24-layer
 * configuration of gate 2 covers the layer-count criterion).
 *
 * Usage:
 *   node packages/render-map/spikes/maplibre/world-gates.ts [--quick] [--no-soak]
 *
 * Artifact: packages/render-map/spikes/maplibre/artifacts/world-gates.json
 * (PRF 5-field report; environment carries the real SwiftShader driver string
 * and the pre-reference sandbox label — final ADR-0007 verdicts need the
 * target-class run per PRF#gates.)
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  startServer, launchBrowser, openPage, waitForResult, browserEnvironment,
  median, p95, fmt,
} from "../../../tools/perf/browser-runner.ts";
import { seedFor, summarize, type Report, type VerdictRow } from "../../../tools/perf/harness.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const QUICK = process.argv.includes("--quick");
const NO_SOAK = process.argv.includes("--no-soak");
const SCENARIO_ID = "MAP-WORLD-GATES-v1 (maplibre-gl; 4500 provinces/8-32 verts, 2000 symbols per-frame, 8vs24 layers, recolour x100, 10-min soak)";

interface PageResult {
  engine: string; engineVersion: string;
  protocol: Record<string, unknown>;
  determinism: { vertexTotal: number; symbolChecksum100: number; provinceCount: number; countryCount: number };
  fps8: number[]; fpsStatic: number[]; fps24: number[]; fps20: number | null;
  setDataMs: number[]; setDataMs24: number[];
  recolourBatch: number[]; recolourApplied: number[];
  recolourFrameIsolation: { idleFrameMs: number; recolourFrameMs: number[]; median: number };
  soak: { samples: { t: number; mb: number }[]; maxMB: number; firstFifthAvgMB: number; lastFifthAvgMB: number; growthRatio: number } | null;
}

async function main(): Promise<void> {
  const { port, stop } = await startServer();
  const { hex } = seedFor(SCENARIO_ID);
  const browser = await launchBrowser();
  const handle = await openPage(browser, port,
    `/packages/render-map/spikes/maplibre/world-gates.html?seed=${hex}&quick=${QUICK ? 1 : 0}&soak=${NO_SOAK ? 0 : 1}`);

  let raw: unknown = null;
  let pageError: unknown = null;
  let env: Awaited<ReturnType<typeof browserEnvironment>> | null = null;
  try {
    raw = await waitForResult(handle, QUICK ? 300_000 : 2_400_000);
    // capture env while the browser is still alive (reads a live WebGL context)
    env = await browserEnvironment("MAP-WORLD-GATES-v1/maplibre", handle.page);
    pageError = await handle.page.evaluate(() => (window as any).__spikeError ?? null).catch(() => null);
  } finally {
    const spikeErrorsFinally = [...handle.errors];
    await browser.close();
    await stop();
    if (pageError == null && spikeErrorsFinally.length) pageError = spikeErrorsFinally.slice(0, 3);
  }

  if (pageError || !raw) {
    console.error("SPIKE_CRASHED:", pageError ?? "no result");
    process.exit(2);
  }
  const r = raw as PageResult;

  // ---- verdicts (per ADR-0007 gate criteria; thresholds are the proposed gates)
  const verdict: Record<string, VerdictRow> = {};
  const median8 = median(r.fps8), median24 = median(r.fps24), medianStatic = r.fpsStatic.length ? median(r.fpsStatic) : null;
  const dropPct = (1 - median24 / median8) * 100;
  // ADR gate 3 measures the RenderMap.setLayerColors call path (= the batch of
  // 4500 setFeatureState calls); the paint itself is gate 1's domain. Applied
  // and frame-isolation numbers are recorded as engineering info.
  const recBatchMedian30 = median(r.recolourBatch.slice(0, 30));
  const recBatchP95_100 = p95(r.recolourBatch);

  verdict["determinism-check"] = {
    result: (r.determinism.provinceCount === 4500 && r.determinism.countryCount === 173 && r.determinism.vertexTotal > 0 && r.determinism.symbolChecksum100 > 0) ? "pass" : "fail",
    measured: r.determinism.vertexTotal, threshold: 4500, unit: "provinces/checksum stable",
  };
  verdict["gate1-world-fps-8layer"] = { result: median8 >= 60 ? "pass" : "fail", measured: Number(median8.toFixed(2)), threshold: 60, unit: "fps (median of 3 x 60 s, 2000 symbols/frame)" };
  verdict["gate2-layer-count-24layer"] = {
    result: (dropPct <= 5 && median24 >= 60) ? "pass" : "fail",
    measured: Number(dropPct.toFixed(2)), threshold: 5, unit: "% FPS drop 8->24 layers (median must also stay >= 60)",
    note: `median24=${fmt(median24)} fps`,
  };
  verdict["gate3-recolour-median30"] = { result: recBatchMedian30 <= 16 ? "pass" : "fail", measured: Number(recBatchMedian30.toFixed(2)), threshold: 16, unit: "ms (median of 30 setLayerColors batches = 4500 setFeatureState calls; paint cost is gate 1)", note: `applied-median30=${fmt(median(r.recolourApplied.slice(0, 30)))} ms; recolourFrame=${fmt(r.recolourFrameIsolation.median)} ms vs idle ${fmt(r.recolourFrameIsolation.idleFrameMs)} ms` };
  verdict["uix-038032-recolour-p95-100"] = { result: recBatchP95_100 <= 16 ? "pass" : "fail", measured: Number(recBatchP95_100.toFixed(2)), threshold: 16, unit: "ms (p95 over 100 update batches, recolour path only)" };
  if (r.soak) {
    const noLeak = r.soak.growthRatio <= 1.10;
    const withinBudget = r.soak.maxMB <= 512;
    verdict["gate4-memory-10min"] = {
      result: withinBudget && noLeak ? "pass" : "fail",
      measured: Number(r.soak.maxMB.toFixed(1)), threshold: 512, unit: "MB max JS heap over 10-min interaction",
      note: `growthRatio=${r.soak.growthRatio.toFixed(3)} (<=1.10 required); performance.memory is Chromium-only, JS heap not RSS`,
    };
  }

  const stats: Record<string, ReturnType<typeof summarize>> = {
    "world-fps-8layers": summarize(r.fps8, "fps", 1),
    "world-fps-static-symbols": r.fpsStatic.length ? summarize(r.fpsStatic, "fps", 0) : { warmups: 0, runs: 0, unit: "fps", median: 0, p95: 0, min: 0, max: 0 },
    "world-fps-24layers": summarize(r.fps24, "fps", 0),
    "setdata-2000-symbols-ms": summarize(r.setDataMs, "ms", 1),
    "recolour-batch-ms": summarize(r.recolourBatch, "ms", 1),
    "recolour-applied-ms": summarize(r.recolourApplied, "ms", 1),
  };
  if (r.fps20 != null) stats["world-fps-symbols-20hz"] = summarize([r.fps20], "fps", 0);
  if (r.soak) stats["soak-heap-mb"] = summarize(r.soak.samples.map((s) => s.mb), "MB", 0);

  const report = {
    benchmarkId: "MAP-WORLD-GATES-v1/maplibre",
    seed: { hex, scenarioId: SCENARIO_ID },
    environment: env!,
    runStatistics: stats,
    verdict,
  };

  const outDir = join(HERE, "artifacts");
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, QUICK ? "world-gates.quick.json" : "world-gates.json");
  writeFileSync(path, JSON.stringify({ ...report, page: r }, null, 2) + "\n");

  console.log(`\n=== MapLibre world gates (${QUICK ? "QUICK" : "FULL"}) ===`);
  console.log(`engine            : ${r.engine}@${r.engineVersion}`);
  console.log(`gate1  world fps  : ${fmt(median8)} fps (>=60) — ${verdict["gate1-world-fps-8layer"].result.toUpperCase()}`);
  if (medianStatic != null) console.log(`info   static syms : ${fmt(medianStatic)} fps (isolation: no symbol updates)`);
  console.log(`info   setData    : median ${fmt(median(r.setDataMs))} ms / call (2000-feature GeoJSON, worker re-index)`);
  console.log(`gate2  24 layers  : ${fmt(dropPct)}% drop, median24 ${fmt(median24)} fps — ${verdict["gate2-layer-count-24layer"].result.toUpperCase()}`);
  console.log(`gate3  recolour30 : ${fmt(recBatchMedian30)} ms batch (<=16) — ${verdict["gate3-recolour-median30"].result.toUpperCase()}`);
  console.log(`uix32  recolour95 : ${fmt(recBatchP95_100)} ms batch p95 (<=16) — ${verdict["uix-038032-recolour-p95-100"].result.toUpperCase()}`);
  if (r.soak) console.log(`gate4  memory     : max ${fmt(r.soak.maxMB)} MB, growth ${r.soak.growthRatio.toFixed(2)}x — ${verdict["gate4-memory-10min"].result.toUpperCase()}`);
  if (r.fps20 != null) console.log(`info   20Hz syms  : ${fmt(r.fps20)} fps`);
  console.log(`artifact          : ${path}`);
  process.exit(Object.values(verdict).some((v) => v.result === "fail") ? 1 : 0);
}

main().catch((e) => { console.error("SPIKE_CRASHED:", e); process.exit(2); });
