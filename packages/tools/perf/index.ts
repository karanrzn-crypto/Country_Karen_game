/**
 * packages/tools/perf/index.ts — PUBLIC HARNESS API (WBS-005015) — stable entry points for all domains and P28.
 *
 * Three documented entry points (the only public surface; everything else in
 * this package is internal):
 *
 *   1. spikeCatalog(): SpikeInfo[]
 *        Machine-readable registry of the registered spike benchmarks with
 *        their linked budget ids (ADR-0012) — used by CI (P03) and reviewers
 *        to discover what can run.
 *
 *   2. harnessSelfTest(): Promise<SelfTestResult>
 *        Runs the harness determinism self-test (node harness.ts --self-test):
 *        10/10 runs must produce identical JSON except timing fields, with the
 *        5 required report fields and a stable checksum. Named failure codes:
 *        NONDETERMINISTIC_OUTPUT | NO_SEED.
 *
 *   3. runSpike(id): Promise<SpikeRunResult>
 *        Executes one registered spike benchmark end-to-end as a child process
 *        (fresh process = clean environment per PRF#hardware), reads back the
 *        written artifact JSON and verifies EVERY verdict row is "pass".
 *        Named failure codes: UNKNOWN_SPIKE | SPIKE_CRASHED | ARTIFACT_MISSING
 *        | VERDICT_FAIL.
 *
 * The two spike benchmarks currently driven through this API (used by):
 *   - PRF-TRACE-SPIKE  (trace-spike.ts)  — budgets: trace overhead ≤1.0µs/event
 *   - PRF-SAVE-SPIKE   (save-spike.ts)   — budgets: save ≤10s / load ≤15s / ≤250MB
 *
 * CI wiring (Vitest job + GitHub Actions) is P03 scope (WBS-003005);
 * `node ci-run.ts` is the CI-equivalent contract run: it must exit 0 with
 * 0 failures (self-test + both registered spikes) — same script CI will call.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));

// ------------------------------------------------------------ registry
export interface SpikeInfo {
  id: SpikeId;
  benchmarkId: string;
  script: string;
  artifact: string;
  budgets: string[];      // linked ADR-0012 budget ids
  scenario: string;
}
export type SpikeId = "trace-spike" | "save-spike";

export const SPIKE_REGISTRY: Record<SpikeId, SpikeInfo> = {
  "trace-spike": {
    id: "trace-spike",
    benchmarkId: "PRF-TRACE-SPIKE",
    script: "trace-spike.ts",
    artifact: "artifacts/trace-spike.json",
    budgets: ["ADR-0012 #9 (W-MSG family, engineering measure WBS-005013)"],
    scenario: "TRACE-SPIKE-v1 (10000 ticks, traced vs untraced)",
  },
  "save-spike": {
    id: "save-spike",
    benchmarkId: "PRF-SAVE-SPIKE",
    script: "save-spike.ts",
    artifact: "artifacts/save-spike.json",
    budgets: ["ADR-0012 #8 (SAVE-100Y / LOAD-100Y, ≤10s / ≤15s / ≤250MB)"],
    scenario: "SAVE-SPIKE-v1 (4500-province world, 3 runs, deflate-6)",
  },
};

// ------------------------------------------------------- entry point 1
export function spikeCatalog(): SpikeInfo[] {
  return Object.values(SPIKE_REGISTRY);
}

// ------------------------------------------------------- entry point 2
export interface SelfTestResult {
  ok: boolean;
  output: string;
  failureCode: "NONDETERMINISTIC_OUTPUT" | "NO_SEED" | null;
}

export async function harnessSelfTest(): Promise<SelfTestResult> {
  const r = spawnSync("node", [join(HERE, "harness.ts"), "--self-test"], {
    encoding: "utf8",
  });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  const ok = r.status === 0;
  const failureCode: SelfTestResult["failureCode"] = ok
    ? null
    : output.includes("NONDETERMINISTIC_OUTPUT") ? "NONDETERMINISTIC_OUTPUT"
    : output.includes("NO_SEED") ? "NO_SEED"
    : "NONDETERMINISTIC_OUTPUT"; // non-zero exit without a named code is still a self-test failure
  return { ok, output, failureCode };
}

// ------------------------------------------------------- entry point 3
export interface SpikeRunResult {
  id: SpikeId;
  ok: boolean;
  benchmarkId: string;
  failures: string[];   // verdict rows that are not "pass"
  failureCode: "UNKNOWN_SPIKE" | "SPIKE_CRASHED" | "ARTIFACT_MISSING" | "VERDICT_FAIL" | null;
  report: Record<string, unknown> | null;
  stdout: string;
}

export async function runSpike(id: SpikeId): Promise<SpikeRunResult> {
  const info = SPIKE_REGISTRY[id];
  if (!info) {
    return { id, ok: false, benchmarkId: "?", failures: ["unknown spike id"],
             failureCode: "UNKNOWN_SPIKE", report: null, stdout: "" };
  }
  const r = spawnSync("node", [join(HERE, info.script)], { encoding: "utf8" });
  const stdout = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim();
  const artifactPath = join(HERE, info.artifact);
  if (r.status !== 0) {
    return { id, ok: false, benchmarkId: info.benchmarkId, failures: [`process exit ${r.status}`],
             failureCode: "SPIKE_CRASHED", report: null, stdout };
  }
  if (!existsSync(artifactPath)) {
    return { id, ok: false, benchmarkId: info.benchmarkId, failures: [`artifact missing: ${info.artifact}`],
             failureCode: "ARTIFACT_MISSING", report: null, stdout };
  }
  const report = JSON.parse(readFileSync(artifactPath, "utf8")) as Record<string, unknown>;
  const verdict = (report.verdict ?? {}) as Record<string, { result?: string }>;
  const failures = Object.entries(verdict)
    .filter(([, v]) => v.result !== "pass")
    .map(([k, v]) => `${k}: ${v.result ?? "missing"}`);
  return {
    id, ok: failures.length === 0, benchmarkId: info.benchmarkId, failures,
    failureCode: failures.length ? "VERDICT_FAIL" : null,
    report, stdout,
  };
}
