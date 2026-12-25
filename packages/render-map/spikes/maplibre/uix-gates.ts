/**
 * packages/render-map/spikes/maplibre/uix-gates.ts — DRIVER for the two
 * remaining P02 UIX render-gate spikes:
 *
 *   WBS-038031 "Spike MapLibre rendering gate for 4000 polygons and 2000
 *               dynamic symbols" -> artifacts/bench.json
 *   WBS-038032 "Spike recolouring 4500 provinces within 16 ms"
 *               -> artifacts/recolour.json (p95 over 100 runs + histogram)
 *
 * Usage:
 *   node packages/render-map/spikes/maplibre/uix-gates.ts [--quick]
 *
 * Both artifacts follow the PRF 5-field report schema (benchmarkId, seed,
 * environment, runStatistics, verdict) with the raw page result under
 * `page`. Verdict thresholds are the acceptance-criteria numbers; the
 * environment field carries the real SwiftShader driver string and the
 * pre-reference sandbox label — per PRF#gates the FINAL gate verdicts for
 * these two tasks require the target-class (Iris Xe) run:
 *   npm install && npm run gates:all     (repo root, on the reference laptop)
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
const SCENARIO_ID = "UIX-MAPLIBRE-GATES-v1 (maplibre-gl; WBS-038031: 4000 polygons/8-32 verts + 2000 symbols per-frame, 3x60s; WBS-038032: 4500-province recolour x100 + histogram)";

interface PageResult {
  engine: string; engineVersion: string;
  protocol038031: Record<string, unknown>;
  protocol038032: Record<string, unknown>;
  determinism: { polygonCount: number; symbolCount: number; symbolChecksum100: number; countryCount4000: number; countryCountFull: number };
  fpsRuns: number[]; setDataMs: number[]; swapToFullWorldMs: number | null;
  recolourBatch: number[]; recolourApplied: number[];
  recolourHistogram: { binMs: number; bins: { fromMs: number; toMs: number; count: number }[] };
  recolourFrameIsolation: { idleFrameMs: number; recolourFrameMs: number[]; median: number };
}

async function main(): Promise<void> {
  const { port, stop } = await startServer();
  const { hex } = seedFor(SCENARIO_ID);
  const browser = await launchBrowser();
  const handle = await openPage(browser, port,
    `/packages/render-map/spikes/maplibre/uix-gates.html?seed=${hex}&quick=${QUICK ? 1 : 0}`);

  let raw: unknown = null;
  let pageError: unknown = null;
  let env: Awaited<ReturnType<typeof browserEnvironment>> | null = null;
  try {
    raw = await waitForResult(handle, QUICK ? 300_000 : 2_400_000);
    env = await browserEnvironment("UIX-MAPLIBRE-GATES-v1/maplibre", handle.page);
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
  const outDir = join(HERE, "artifacts");
  mkdirSync(outDir, { recursive: true });

  // ============================================ WBS-038031 -> bench.json
  const fpsMedian = median(r.fpsRuns);
  const verdict031: Record<string, VerdictRow> = {};
  verdict031["determinism-check"] = {
    result: (r.determinism.polygonCount === 4000 && r.determinism.symbolCount === 2000 && r.determinism.symbolChecksum100 > 0 && r.determinism.countryCount4000 > 0) ? "pass" : "fail",
    measured: r.determinism.polygonCount, threshold: 4000, unit: "polygons (symbols 2000, checksum stable, countries >0)",
    note: `symbols=${r.determinism.symbolCount}, checksum100=${r.determinism.symbolChecksum100}, countries(4000-subset)=${r.determinism.countryCount4000}`,
  };
  verdict031["gate-60fps-median-60s"] = {
    result: fpsMedian >= 60 ? "pass" : "fail",
    measured: Number(fpsMedian.toFixed(2)), threshold: 60,
    unit: "fps (median of 3 x 60 s runs; 4000 polygons + 2000 dynamic symbols updated every frame)",
    note: `per-run fps: ${r.fpsRuns.map((f) => f.toFixed(2)).join(", ")}; setData median ${fmt(median(r.setDataMs))} ms; PRE-REFERENCE run (SwiftShader) — final verdict per PRF#gates needs the target-class machine`,
  };

  const report031: Report = {
    benchmarkId: "UIX-MAPLIBRE-BENCH-v1",
    seed: { hex, scenarioId: SCENARIO_ID },
    environment: env!,
    runStatistics: {
      "world-fps-4000poly-2000symbols": summarize(r.fpsRuns, "fps", 1),
      "setdata-2000-symbols-ms": summarize(r.setDataMs, "ms", 1),
    },
    verdict: verdict031,
  };
  const benchPath = join(outDir, QUICK ? "bench.quick.json" : "bench.json");
  writeFileSync(benchPath, JSON.stringify({ ...report031, page: r }, null, 2) + "\n");

  // ============================================ WBS-038032 -> recolour.json
  const recP95 = p95(r.recolourBatch);
  const expectedRuns = QUICK ? 35 : 100;
  const verdict032: Record<string, VerdictRow> = {};
  verdict032["determinism-check"] = {
    result: (r.recolourBatch.length === expectedRuns && r.determinism.countryCountFull === 173) ? "pass" : "fail",
    measured: r.recolourBatch.length, threshold: expectedRuns, unit: "runs (4500 provinces, 173 countries)",
    note: `countryCountFull=${r.determinism.countryCountFull}`,
  };
  verdict032["gate-recolour-p95-100runs"] = {
    result: recP95 <= 16 ? "pass" : "fail",
    measured: Number(recP95.toFixed(2)), threshold: 16,
    unit: "ms (p95 over 100 update batches of 4500 setFeatureState calls; recolour path only)",
    note: `median=${fmt(median(r.recolourBatch))} ms, max=${fmt(Math.max(...r.recolourBatch))} ms; applied-until-render median=${fmt(median(r.recolourApplied))} ms (engineering info); frame isolation: recolour frame ${fmt(r.recolourFrameIsolation.median)} ms vs idle ${fmt(r.recolourFrameIsolation.idleFrameMs)} ms; histogram in page.recolourHistogram; PRE-REFERENCE run (SwiftShader) — final verdict per PRF#gates needs the target-class machine`,
  };

  const report032: Report = {
    benchmarkId: "UIX-MAPLIBRE-RECOLOUR-v1",
    seed: { hex, scenarioId: SCENARIO_ID },
    environment: env!,
    runStatistics: {
      "recolour-4500-batch-ms": summarize(r.recolourBatch, "ms", 1),
      "recolour-4500-applied-ms": summarize(r.recolourApplied, "ms", 1),
    },
    verdict: verdict032,
  };
  const recolourPath = join(outDir, QUICK ? "recolour.quick.json" : "recolour.json");
  writeFileSync(recolourPath, JSON.stringify({ ...report032, page: r }, null, 2) + "\n");

  console.log(`\n=== MapLibre UIX gates (WBS-038031/038032) ${QUICK ? "QUICK" : "FULL"} ===`);
  console.log(`engine        : ${r.engine}@${r.engineVersion}`);
  console.log(`038031 fps    : ${fmt(fpsMedian)} fps median (>=60) — ${verdict031["gate-60fps-median-60s"].result.toUpperCase()} [pre-reference]`);
  console.log(`038031 setData: median ${fmt(median(r.setDataMs))} ms / call (2000-feature GeoJSON)`);
  console.log(`swap to 4500  : ${r.swapToFullWorldMs == null ? "n/a" : fmt(r.swapToFullWorldMs) + " ms (setData->idle; disclosed, not gated)"}`);
  console.log(`038032 p95    : ${fmt(recP95)} ms batch (<=16) — ${verdict032["gate-recolour-p95-100runs"].result.toUpperCase()} [pre-reference]`);
  console.log(`038032 median : ${fmt(median(r.recolourBatch))} ms, max ${fmt(Math.max(...r.recolourBatch))} ms over ${r.recolourBatch.length} runs`);
  console.log(`artifacts     : ${benchPath}`);
  console.log(`               ${recolourPath}`);
  const failed = [...Object.values(verdict031), ...Object.values(verdict032)].some((v) => v.result === "fail");
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error("SPIKE_CRASHED:", e); process.exit(2); });
