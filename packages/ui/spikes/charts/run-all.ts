/**
 * packages/ui/spikes/charts/run-all.ts — DRIVER for the chart-library spikes
 * (WBS-038034 lightweight-charts + WBS-038035 uPlot).
 *
 * Usage: node packages/ui/spikes/charts/run-all.ts [--quick]
 * Artifacts (one per task, PRF 5-field report each):
 *   packages/ui/spikes/charts/artifacts/uplot-bench.json         (WBS-038035)
 *   packages/ui/spikes/charts/artifacts/lightweight-charts.json  (WBS-038034)
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  startServer, launchBrowser, openPage, waitForResult, browserEnvironment, fmt,
} from "../../../tools/perf/browser-runner.ts";
import { seedFor, type VerdictRow } from "../../../tools/perf/harness.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const QUICK = process.argv.includes("--quick");

interface Phases {
  uplot: {
    engine: string; version: string;
    protocol: { series: number; pointsPerSeries: number; hovers: number; size: string };
    renderMs: number; renderSettledMs: number; hoverP95: number;
    determinism: { seriesCount: number; pointCount: number };
    licence: string;
  };
  lightweightCharts: {
    engine: string; version: string;
    protocol: { markets: number; candlesPerMarket: number; series: string; viewSize: string };
    totalRenderMs: number; attributionVisible: number; attributionViews: number;
    determinism: { marketCount: number; candleCount: number };
    licence: string;
  };
}

async function main(): Promise<void> {
  const { port, stop } = await startServer();
  const browser = await launchBrowser();
  const handle = await openPage(browser, port,
    `/packages/ui/spikes/charts/charts-bench.html?seed=${seedFor("CHARTS-SPIKES-v1").hex}&quick=${QUICK ? 1 : 0}`);

  let raw: unknown = null;
  let env: Awaited<ReturnType<typeof browserEnvironment>> | null = null;
  let pageError: unknown = null;
  try {
    raw = await waitForResult(handle, 300_000);
    env = await browserEnvironment("CHARTS-SPIKES-v1", handle.page);
    pageError = await handle.page.evaluate(() => (window as any).__spikeError ?? null).catch(() => null);
  } finally {
    await browser.close();
    await stop();
  }
  if (pageError || !raw) { console.error("SPIKE_CRASHED:", pageError ?? "no result"); process.exit(2); }
  const phases = (raw as { phases: Phases }).phases;
  const outDir = join(HERE, "artifacts");
  mkdirSync(outDir, { recursive: true });

  let failures = 0;

  // ------------------------------------------------ uPlot artifact (038035)
  {
    const u = phases.uplot;
    const verdict: Record<string, VerdictRow> = {
      "determinism-check": {
        result: u.determinism.seriesCount === 200 && u.determinism.pointCount === 400_000 ? "pass" : "fail",
        measured: u.determinism.pointCount, threshold: 400_000, unit: "points (200 series x 2000)",
      },
      "render-200ms": {
        result: u.renderMs <= 200 ? "pass" : "fail",
        measured: Number(u.renderMs.toFixed(1)), threshold: 200, unit: "ms to render 200 series x 2000 points (proposed)",
      },
      "hover-p95-16ms": {
        result: u.hoverP95 <= 16 ? "pass" : "fail",
        measured: Number(u.hoverP95.toFixed(2)), threshold: 16, unit: "ms p95 over 200 hovers (proposed)",
      },
    };
    writeFileSync(join(outDir, QUICK ? "uplot-bench.quick.json" : "uplot-bench.json"), JSON.stringify({
      benchmarkId: "CHART-UPLOT-v1",
      seed: { hex: seedFor("CHART-UPLOT-v1 (200 series x 2000 points, 200 hovers)").hex, scenarioId: "CHART-UPLOT-v1 (200 series x 2000 points, 200 hovers)" },
      environment: env!,
      runStatistics: {
        "render-ms": { warmups: 1, runs: 1, unit: "ms", median: Number(u.renderMs.toFixed(1)), p95: Number(u.renderMs.toFixed(1)), min: Number(u.renderMs.toFixed(1)), max: Number(u.renderSettledMs.toFixed(1)) },
        "hover-ms-p95": { warmups: 0, runs: 200, unit: "ms", median: 0, p95: Number(u.hoverP95.toFixed(2)), min: 0, max: 0 },
      },
      verdict,
      page: u,
    }, null, 2) + "\n");
    console.log(`uPlot            : render ${fmt(u.renderMs)} ms (<=200) — ${verdict["render-200ms"].result}; hover p95 ${fmt(u.hoverP95)} ms (<=16) — ${verdict["hover-p95-16ms"].result}`);
    if (Object.values(verdict).some((v) => v.result === "fail")) failures++;
  }

  // --------------------------------- lightweight-charts artifact (038034)
  {
    const l = phases.lightweightCharts;
    const verdict: Record<string, VerdictRow> = {
      "determinism-check": {
        result: l.determinism.marketCount === 50 && l.determinism.candleCount === 52_000 ? "pass" : "fail",
        measured: l.determinism.candleCount, threshold: 52_000, unit: "candles (50 markets x 1040 weekly)",
      },
      "render-all-50-in-500ms": {
        result: l.totalRenderMs <= 500 ? "pass" : "fail",
        measured: Number(l.totalRenderMs.toFixed(1)), threshold: 500, unit: "ms total for 50 market chart views (proposed)",
      },
      "attribution-100-percent": {
        result: l.attributionVisible === l.attributionViews && l.attributionViews === 50 ? "pass" : "fail",
        measured: l.attributionVisible, threshold: 50, unit: "chart views with visible TradingView attribution (AUTO-055, RISK-053)",
      },
    };
    writeFileSync(join(outDir, QUICK ? "lightweight-charts.quick.json" : "lightweight-charts.json"), JSON.stringify({
      benchmarkId: "CHART-LWC-v1",
      seed: { hex: seedFor("CHART-LWC-v1 (50 markets x 1040 weekly OHLC+volume candles)").hex, scenarioId: "CHART-LWC-v1 (50 markets x 1040 weekly OHLC+volume candles)" },
      environment: env!,
      runStatistics: {
        "render-50-markets-ms": { warmups: 1, runs: 1, unit: "ms", median: Number(l.totalRenderMs.toFixed(1)), p95: Number(l.totalRenderMs.toFixed(1)), min: Number(l.totalRenderMs.toFixed(1)), max: Number(l.totalRenderMs.toFixed(1)) },
      },
      verdict,
      page: l,
    }, null, 2) + "\n");
    console.log(`lightweight-charts: 50 markets ${fmt(l.totalRenderMs)} ms (<=500) — ${verdict["render-all-50-in-500ms"].result}; attribution ${l.attributionVisible}/50 — ${verdict["attribution-100-percent"].result}`);
    if (Object.values(verdict).some((v) => v.result === "fail")) failures++;
  }

  console.log(`artifacts        : ${outDir}`);
  process.exit(failures > 0 ? 1 : 0);
}

main().catch((e) => { console.error("SPIKE_CRASHED:", e); process.exit(2); });
