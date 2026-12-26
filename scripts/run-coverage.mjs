#!/usr/bin/env node
/**
 * scripts/run-coverage.mjs — coverage stage runner (WBS-006031).
 *
 * Runs the fast suites with coverage enabled (v8 provider, json-summary +
 * text reporters), then applies the per-package thresholds from
 * build/ci/coverage.config.json via scripts/coverage-gate.mjs:
 *   - line and branch percentage per package is ALWAYS reported;
 *   - a threshold breach fails the stage;
 *   - the injected-gate proof (a low-coverage sample fails 1 of 1) lives
 *     in scripts/unit-coverage-gate.mjs — this runner only wires the real
 *     run to the proven gate.
 * Writes the run record to tests/artifacts/coverage-run.json (LG).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyCoverageThresholds, formatCoverageReport } from "./coverage-gate.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CONFIG_PATH = join(ROOT, "build/ci/coverage.config.json");
const VITEST_CONFIG = "packages/test-utils/vitest.config.ts";

function fail(message) {
  console.error(`coverage: ${message}`);
  process.exit(2);
}

if (!existsSync(CONFIG_PATH)) fail(`missing coverage config: ${CONFIG_PATH}`);
const config = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
const summaryFile = join(ROOT, config.summaryFile ?? "coverage/coverage-summary.json");

// ---- run the suites with coverage enabled ---------------------------------
// FARMANDEH_COVERAGE marks the run for tests that must not measure timing
// under instrumentation (the perf-hook microbenchmark skips itself — PB
// evidence belongs to the uninstrumented fast stage, WBS-006030).
const run = spawnSync(
  "./node_modules/.bin/vitest",
  ["run", "--config", VITEST_CONFIG, "--coverage.enabled"],
  {
    cwd: ROOT,
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, FARMANDEH_COVERAGE: "1" },
  },
);
const testExit = run.status ?? 2;
if (testExit !== 0) {
  console.error(`coverage: the test run itself failed (exit ${testExit}) — coverage of a red run is not evidence`);
  process.exit(testExit === -1 ? 2 : testExit);
}

// ---- read the json-summary and apply the gate ------------------------------
if (!existsSync(summaryFile)) fail(`coverage summary not found: ${summaryFile} (did the coverage provider run?)`);
const summary = JSON.parse(readFileSync(summaryFile, "utf8"));
const gate = applyCoverageThresholds(summary, config, ROOT);
const report = formatCoverageReport(gate);
console.log(report);

// ---- run record (LG artifact) ----------------------------------------------
const artifactDir = join(ROOT, "tests/artifacts");
mkdirSync(artifactDir, { recursive: true });
writeFileSync(
  join(artifactDir, "coverage-run.json"),
  JSON.stringify(
    {
      stage: "coverage",
      config: CONFIG_PATH.replace(`${ROOT}/`, ""),
      summaryFile: config.summaryFile,
      verdict: gate.ok ? "PASS" : "FAIL",
      rows: gate.rows,
    },
    null,
    2,
  ) + "\n",
);

process.exit(gate.ok ? 0 : 1);
