/**
 * packages/render-map/spikes/city-zoom/city-gates.ts — DRIVER for the
 * city-zoom frame-rate spike (WBS-008046; ADR-0007 gate 5) on both
 * candidate engines.
 *
 * Usage: node packages/render-map/spikes/city-zoom/city-gates.ts [--quick]
 * Artifact: packages/render-map/spikes/city-zoom/artifacts/city-gates.json
 * Gate: median >= 30 FPS (AUTO-058 city target); median AND 5th percentile
 * reported with 0 blank fields per the task verification.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  startServer, launchBrowser, openPage, waitForResult, browserEnvironment,
  median, p5, fmt,
} from "../../../tools/perf/browser-runner.ts";
import { seedFor, summarize, type VerdictRow } from "../../../tools/perf/harness.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const QUICK = process.argv.includes("--quick");
const SCENARIO_ID = "MAP-CITY-GATES-v1 (5000 building polygons + 2000 symbols per-frame, full-district view, 3 x 60 s per engine)";

interface PageResult {
  protocol: { runs: number; runSeconds: number; buildings: number; symbols: number; zoom: number; spanDeg: number; symbolUpdate: string };
  determinism: { buildingCount: number; vertexTotal: number; symbolChecksum100: number };
  engines: { engine: string; version: string; fps: number[] }[];
}

async function main(): Promise<void> {
  const { port, stop } = await startServer();
  const { hex } = seedFor(SCENARIO_ID);
  const browser = await launchBrowser();
  const handle = await openPage(browser, port,
    `/packages/render-map/spikes/city-zoom/city-gates.html?seed=${hex}&quick=${QUICK ? 1 : 0}`);

  let raw: unknown = null;
  let env: Awaited<ReturnType<typeof browserEnvironment>> | null = null;
  let pageError: unknown = null;
  try {
    raw = await waitForResult(handle, QUICK ? 300_000 : 2_400_000);
    env = await browserEnvironment("MAP-CITY-GATES-v1", handle.page);
    pageError = await handle.page.evaluate(() => (window as any).__spikeError ?? null).catch(() => null);
  } finally {
    await browser.close();
    await stop();
  }
  if (pageError || !raw) { console.error("SPIKE_CRASHED:", pageError ?? "no result"); process.exit(2); }
  const r = raw as PageResult;

  const verdict: Record<string, VerdictRow> = {};
  verdict["determinism-check"] = {
    result: (r.determinism.buildingCount === 5000 && r.determinism.vertexTotal > 0 && r.determinism.symbolChecksum100 > 0) ? "pass" : "fail",
    measured: r.determinism.buildingCount, threshold: 5000, unit: "buildings/checksum stable",
  };
  const engineStats: Record<string, ReturnType<typeof summarize>> = {};
  for (const e of r.engines) {
    const med = median(e.fps), p5v = p5(e.fps);
    // gate 5: median decides; p5 recorded (0 blank fields)
    verdict[`gate5-city-fps-${e.engine}`] = {
      result: med >= 30 ? "pass" : "fail",
      measured: Number(med.toFixed(2)), threshold: 30, unit: "fps (median over 3 x 60 s city runs)",
      note: `p5=${fmt(p5v)} fps (recorded; median decides per ADR-0007 gate 5)`,
    };
    engineStats[`city-fps-${e.engine}`] = summarize(e.fps, "fps", 1);
  }

  const report = {
    benchmarkId: "MAP-CITY-GATES-v1",
    seed: { hex, scenarioId: SCENARIO_ID },
    environment: env!,
    runStatistics: engineStats,
    verdict,
  };
  const outDir = join(HERE, "artifacts");
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, QUICK ? "city-gates.quick.json" : "city-gates.json");
  writeFileSync(path, JSON.stringify({ ...report, page: r }, null, 2) + "\n");

  console.log(`\n=== City zoom gates (${QUICK ? "QUICK" : "FULL"}) ===`);
  console.log(`workload         : ${r.protocol.buildings} buildings + ${r.protocol.symbols} symbols, zoom ${r.protocol.zoom}`);
  for (const e of r.engines) {
    console.log(`${e.engine.padEnd(16)}: median ${fmt(median(e.fps))} fps, p5 ${fmt(p5(e.fps))} fps (>=30) — ${verdict[`gate5-city-fps-${e.engine}`].result.toUpperCase()}`);
  }
  console.log(`artifact          : ${path}`);
  process.exit(Object.values(verdict).some((v) => v.result === "fail") ? 1 : 0);
}

main().catch((e) => { console.error("SPIKE_CRASHED:", e); process.exit(2); });
