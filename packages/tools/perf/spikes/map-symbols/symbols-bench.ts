/**
 * packages/tools/perf/spikes/map-symbols/symbols-bench.ts — DRIVER for the
 * world-zoom dynamic-symbol stub spike (WBS-005011).
 *
 * Usage: node packages/tools/perf/spikes/map-symbols/symbols-bench.ts [--quick]
 * Artifact: packages/tools/perf/spikes/map-symbols/artifacts/symbols-bench.json
 * Gate: median FPS over 3 runs of 60 s >= 60 (AUTO-058), with 2000 symbols
 * live in 3 of 3 runs.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  startServer, launchBrowser, openPage, waitForResult, browserEnvironment, median, fmt,
} from "../../browser-runner.ts";
import { seedFor, summarize, type VerdictRow } from "../../harness.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const QUICK = process.argv.includes("--quick");
const SCENARIO_ID = "MAP-SYMBOLS-STUB-v1 (2000 dynamic symbols on a stub world map, per-frame updates, 3 x 60 s)";

interface PageResult {
  engine: string; engineVersion: string;
  protocol: Record<string, unknown>;
  determinism: { symbolChecksum100: number; symbolCount: number };
  runs: { fps: number; symbolsLive: number; frames: number; ms: number }[];
}

async function main(): Promise<void> {
  const { port, stop } = await startServer();
  const { hex } = seedFor(SCENARIO_ID);
  const browser = await launchBrowser();
  const handle = await openPage(browser, port,
    `/packages/tools/perf/spikes/map-symbols/symbols-bench.html?seed=${hex}&quick=${QUICK ? 1 : 0}`);

  let raw: unknown = null;
  let env: Awaited<ReturnType<typeof browserEnvironment>> | null = null;
  let pageError: unknown = null;
  try {
    raw = await waitForResult(handle, QUICK ? 300_000 : 2_400_000);
    env = await browserEnvironment("MAP-SYMBOLS-STUB-v1", handle.page);
    pageError = await handle.page.evaluate(() => (window as any).__spikeError ?? null).catch(() => null);
  } finally {
    await browser.close();
    await stop();
  }
  if (pageError || !raw) { console.error("SPIKE_CRASHED:", pageError ?? "no result"); process.exit(2); }
  const r = raw as PageResult;

  const medianFps = median(r.runs.map((x) => x.fps));
  const allRunsHave2000 = r.runs.every((x) => x.symbolsLive === 2000);

  const verdict: Record<string, VerdictRow> = {
    "determinism-check": {
      result: r.determinism.symbolCount === 2000 && r.determinism.symbolChecksum100 > 0 ? "pass" : "fail",
      measured: r.determinism.symbolCount, threshold: 2000, unit: "symbols/checksum stable",
    },
    "world-zoom-60fps": {
      result: medianFps >= 60 && allRunsHave2000 ? "pass" : "fail",
      measured: Number(medianFps.toFixed(2)), threshold: 60,
      unit: "fps (median of 3 x 60 s runs; requires 2000 symbols live in 3/3 runs)",
      note: `symbols live in ${r.runs.filter((x) => x.symbolsLive === 2000).length}/3 runs`,
    },
  };

  const report = {
    benchmarkId: "MAP-SYMBOLS-STUB-v1",
    seed: { hex, scenarioId: SCENARIO_ID },
    environment: env!,
    runStatistics: { "world-zoom-fps": summarize(r.runs.map((x) => x.fps), "fps", 1) },
    verdict,
  };
  const outDir = join(HERE, "artifacts");
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, QUICK ? "symbols-bench.quick.json" : "symbols-bench.json");
  writeFileSync(path, JSON.stringify({ ...report, page: r }, null, 2) + "\n");

  console.log(`\n=== Map symbols stub (WBS-005011, ${QUICK ? "QUICK" : "FULL"}) ===`);
  console.log(`engine   : ${r.engine}@${r.engineVersion}`);
  for (const x of r.runs) console.log(`run      : ${fmt(x.fps)} fps (${x.symbolsLive} symbols, ${x.frames} frames)`);
  console.log(`median   : ${fmt(medianFps)} fps (>=60, 2000 symbols in 3/3) — ${verdict["world-zoom-60fps"].result.toUpperCase()}`);
  console.log(`artifact : ${path}`);
  process.exit(Object.values(verdict).some((v) => v.result === "fail") ? 1 : 0);
}

main().catch((e) => { console.error("SPIKE_CRASHED:", e); process.exit(2); });
