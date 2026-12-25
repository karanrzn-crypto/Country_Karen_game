/**
 * packages/ui/spikes/shell/shell-spike.ts — DRIVER for the React + Zustand
 * shell spike with real Worker messaging (WBS-038030).
 *
 * Usage: node packages/ui/spikes/shell/shell-spike.ts [--quick]
 *
 * The renderer runs in headless Chromium — the SAME Chromium engine as the
 * Electron renderer (V8 + Blink); the Electron shell itself is out of scope
 * for this measurement and is P03 work. Substitution recorded in the
 * artifact environment note (honest disclosure, not a hidden assumption).
 *
 * Artifact: packages/ui/spikes/shell/artifacts/shell-spike.json
 * Gates: delta-of-200-records apply <= 8 ms median over 1000 updates
 * (proposed); 0 renderer errors over the 10-minute soak.
 */
import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  startServer, launchBrowser, openPage, waitForResult, browserEnvironment,
  median, p95, fmt,
} from "../../../tools/perf/browser-runner.ts";
import { seedFor, summarize, type VerdictRow } from "../../../tools/perf/harness.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const QUICK = process.argv.includes("--quick");
const SCENARIO_ID = "UIX-SHELL-SPIKE-v1 (React 19 + Zustand 5, 200-country snapshot/delta via real Worker, 1000 lock-step deltas, 10-min soak)";

interface PageResult {
  engine: string;
  protocol: Record<string, unknown>;
  determinism: { rowCount: number; firstRowCells: number; deltaCount: number; snapshotCount: number };
  firstSnapshotMs: number;
  applyMs: number[];
  soak: { samples: { t: number; mb: number }[]; maxMB: number | null; errors: string[]; errorCount: number };
}

async function main(): Promise<void> {
  // 1. bundle the page with esbuild (React 19 has no UMD build)
  const outBundle = join(HERE, "dist", "shell-bundle.js");
  const candidates = [
    "/home/z/my-project/game/node_modules/.bin/esbuild",   // sandbox location
    join(HERE, "..", "..", "..", "node_modules", ".bin", "esbuild"),
  ];
  const esbuildBin = candidates.find((p) => existsSync(p)) ?? "esbuild";
  execSync(
    `${esbuildBin} ${JSON.stringify(join(HERE, "shell-spike.page.tsx"))} ` +
    `--bundle --format=iife --jsx=automatic --minify ` +
    `--outfile=${JSON.stringify(outBundle)}`,
    { stdio: "pipe" },
  );

  // 2. run in headless Chromium
  const { port, stop } = await startServer();
  const { hex } = seedFor(SCENARIO_ID);
  const browser = await launchBrowser();
  const handle = await openPage(browser, port,
    `/packages/ui/spikes/shell/shell-spike.html?seed=${hex}&quick=${QUICK ? 1 : 0}`);

  let raw: unknown = null;
  let env: Awaited<ReturnType<typeof browserEnvironment>> | null = null;
  let pageError: unknown = null;
  try {
    raw = await waitForResult(handle, QUICK ? 300_000 : 2_400_000);
    env = await browserEnvironment("UIX-SHELL-SPIKE-v1", handle.page);
    pageError = await handle.page.evaluate(() => (window as any).__spikeError ?? null).catch(() => null);
  } finally {
    await browser.close();
    await stop();
  }
  if (pageError || !raw) { console.error("SPIKE_CRASHED:", pageError ?? "no result"); process.exit(2); }
  const r = raw as PageResult;

  const med = median(r.applyMs);
  const p95v = p95(r.applyMs);

  const verdict: Record<string, VerdictRow> = {
    "determinism-check": {
      result: (r.determinism.rowCount === 200 && r.determinism.firstRowCells === 8 && r.determinism.deltaCount >= 1000) ? "pass" : "fail",
      measured: r.determinism.rowCount, threshold: 200, unit: "table rows / 8 columns / deltas received",
    },
    "delta-apply-8ms-median-1000": {
      result: med <= 8 ? "pass" : "fail",
      measured: Number(med.toFixed(2)), threshold: 8,
      unit: "ms median apply+commit of a 200-record delta over 1000 lock-step updates (proposed)",
      note: `p95=${fmt(p95v)} ms; first snapshot apply ${fmt(r.firstSnapshotMs)} ms`,
    },
    "zero-renderer-errors-10min": {
      result: r.soak.errorCount === 0 ? "pass" : "fail",
      measured: r.soak.errorCount, threshold: 0,
      unit: "renderer errors (window error / unhandled rejection / console.error) during the soak",
      note: r.soak.errors.slice(0, 5).join(" | "),
    },
  };

  const stats: Record<string, ReturnType<typeof summarize>> = {
    "delta-apply-ms": summarize(r.applyMs, "ms", 0),
  };
  if (r.soak.samples.length) {
    stats["soak-heap-mb"] = summarize(r.soak.samples.map((s) => s.mb), "MB", 0);
  }

  const report = {
    benchmarkId: "UIX-SHELL-SPIKE-v1",
    seed: { hex, scenarioId: SCENARIO_ID },
    environment: {
      ...env!,
      platform: `${env!.platform} — headless Chromium (same engine as the Electron renderer; Electron shell integration is P03 scope, substitution disclosed)`,
    },
    runStatistics: stats,
    verdict,
  };
  const outDir = join(HERE, "artifacts");
  mkdirSync(outDir, { recursive: true });
  const path = join(outDir, QUICK ? "shell-spike.quick.json" : "shell-spike.json");
  writeFileSync(path, JSON.stringify({ ...report, page: r }, null, 2) + "\n");

  console.log(`\n=== UIX shell spike (WBS-038030, ${QUICK ? "QUICK" : "FULL"}) ===`);
  console.log(`engine        : ${r.engine}`);
  console.log(`delta apply   : median ${fmt(med)} ms (<=8, 1000 updates) — ${verdict["delta-apply-8ms-median-1000"].result.toUpperCase()}`);
  console.log(`first snapshot: ${fmt(r.firstSnapshotMs)} ms (200 records)`);
  console.log(`soak          : ${r.soak.errorCount} renderer errors, heap max ${r.soak.maxMB != null ? fmt(r.soak.maxMB) : "n/a"} MB — ${verdict["zero-renderer-errors-10min"].result.toUpperCase()}`);
  console.log(`artifact      : ${path}`);
  process.exit(Object.values(verdict).some((v) => v.result === "fail") ? 1 : 0);
}

main().catch((e) => { console.error("SPIKE_CRASHED:", e); process.exit(2); });
