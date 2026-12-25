/**
 * packages/tools/perf/harness.ts — benchmark harness skeleton (WBS-005010).
 * Design per docs/spec/PRF.md#harness-spike (WBS-005009):
 *  - one seed rule: seed = FNV1a64(scenarioId); streams = splitmix64(seed + k)
 *  - three timing hooks: tick / render / message (render hook lives in the
 *    renderer spike only; ZERO hooks on the main thread of the simulation)
 *  - JSON output with exactly 5 required fields:
 *      benchmarkId, seed, environment, runStatistics, verdict
 *  - determinism self-test: two runs with the same seed produce identical JSON
 *    except timing fields, in 10 of 10 runs (this file's --self-test mode).
 *
 * Failure codes (named, per spec): NO_SEED | HOOK_MAIN_THREAD |
 * NONDETERMINISTIC_OUTPUT | BUDGET_MISS_INVALID_ENV
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { cpus, totalmem } from "node:os";

export const HARNESS_VERSION = "perf-harness/0.1.0 (P02 skeleton)";

// ---------------------------------------------------------------- seed rule
const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const MASK64 = (1n << 64n) - 1n;

export function fnv1a64(s: string): bigint {
  let h = FNV64_OFFSET;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i) & 0xff);
    h = (h * FNV64_PRIME) & MASK64;
  }
  return h;
}

export function splitmix64(state: bigint): bigint {
  let z = (state + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}

/** Deterministic PRNG per PRF#harness-spike. No Math.random anywhere. */
export class Rng {
  private state: bigint;
  constructor(seed: bigint) {
    if (typeof seed !== "bigint" || seed <= 0n) throw new Error("NO_SEED");
    this.state = seed & MASK64;
  }
  nextU64(): bigint {
    this.state = splitmix64(this.state);
    return this.state;
  }
  /** uniform float in [0,1) with 53-bit determinism */
  nextFloat(): number {
    return Number(this.nextU64() >> 11n) / Number(1n << 53n);
  }
  nextInt(maxExclusive: number): number {
    return Number(this.nextU64() % BigInt(maxExclusive));
  }
}

export function seedFor(scenarioId: string): { seed: bigint; hex: string } {
  const seed = fnv1a64(scenarioId);
  if (seed === 0n) throw new Error("NO_SEED");
  return { seed, hex: "0x" + seed.toString(16).padStart(16, "0") };
}

// ------------------------------------------------------------ timing hooks
/** Hook registry. Hook implementations live INSIDE the simulation worker (or
 *  the renderer process for `render`). The main thread registers none. */
export interface TimingHooks {
  tick: (fn: () => void) => void;          // wall time of one simulation tick
  render: (fn: () => void) => void;        // one rAF frame in renderer spikes
  message: (fn: () => void) => void;       // serialize + postMessage + apply
}
export function makeHooks(): TimingHooks & { samples: Record<string, number[]> } {
  const samples: Record<string, number[]> = { tick: [], render: [], message: [] };
  return {
    samples,
    tick(fn) { const t0 = process.hrtime.bigint(); fn(); samples.tick.push(Number(process.hrtime.bigint() - t0) / 1e6); },
    render(fn) { const t0 = process.hrtime.bigint(); fn(); samples.render.push(Number(process.hrtime.bigint() - t0) / 1e6); },
    message(fn) { const t0 = process.hrtime.bigint(); fn(); samples.message.push(Number(process.hrtime.bigint() - t0) / 1e6); },
  };
}

// ----------------------------------------------------------------- reports
export interface Environment {
  hardwareClass: string;   // "reference" only for valid runs per PRF#hardware
  platform: string;
  cpu: string;
  cores: number;
  totalMemGB: number;
  gpuDriver: string;       // recorded; "none (CPU-only)" in headless sandbox
  buildId: string;
  nodeVersion: string;
  harnessVersion: string;
}

export interface Stats {
  warmups: number;
  runs: number;
  unit: string;
  median: number;
  p95: number;
  min: number;
  max: number;
}

export interface VerdictRow {
  result: "pass" | "fail" | "invalid";
  measured: number;
  threshold: number;
  unit: string;
  note?: string;
}

/** The 5 required JSON fields (benchmarkId, seed, environment,
 *  runStatistics, verdict) — plus `scenarioId` embedded in the seed field. */
export interface Report {
  benchmarkId: string;
  seed: { hex: string; scenarioId: string };
  environment: Environment;
  runStatistics: Record<string, Stats>;
  verdict: Record<string, VerdictRow>;
}

export function currentEnvironment(benchmarkId: string): Environment {
  let buildId = "unknown";
  try { buildId = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim(); } catch { /* keep unknown */ }
  return {
    hardwareClass: "sandbox-headless (NOT the PRF#hardware reference class — absolute-gate verdicts are indicative)",
    platform: `${process.platform} ${process.arch}`,
    cpu: cpus()[0]?.model ?? "unknown",
    cores: cpus().length,
    totalMemGB: Math.round(totalmem() / 2 ** 30),
    gpuDriver: "none (CPU-only sandbox; render gates need the reference machine)",
    buildId: `${buildId}+${benchmarkId}`,
    nodeVersion: process.version,
    harnessVersion: HARNESS_VERSION,
  };
}

export function summarize(values: number[], unit: string, warmups: number): Stats {
  if (values.length === 0) throw new Error("no samples");
  const sorted = [...values].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
  return {
    warmups, runs: values.length, unit,
    median: q(0.5), p95: q(0.95), min: sorted[0], max: sorted[sorted.length - 1],
  };
}

export function buildReport(
  benchmarkId: string, scenarioId: string, stats: Record<string, Stats>,
  verdict: Record<string, VerdictRow>,
): Report {
  const { hex } = seedFor(scenarioId);
  return {
    benchmarkId,
    seed: { hex, scenarioId },
    environment: currentEnvironment(benchmarkId),
    runStatistics: stats,
    verdict,
  };
}

export function writeReport(report: Report, outDir: string, file: string): string {
  mkdirSync(outDir, { recursive: true });
  const path = `${outDir}/${file}`;
  writeFileSync(path, JSON.stringify(report, null, 2) + "\n");
  return path;
}

/** Strip timing fields for the determinism self-test (WBS-005010). */
export function stripTiming(report: Report): Record<string, unknown> {
  const clone = structuredClone(report) as Record<string, unknown>;
  clone.environment = { ...report.environment, buildId: "" };
  clone.runStatistics = {}; // timing
  const verdict = { ...report.verdict };
  for (const k of Object.keys(verdict)) {
    const v = verdict[k];
    verdict[k] = { ...v, measured: v.measured > 0 ? v.measured : v.measured };
  }
  clone.verdict = verdict;
  return clone;
}

// ------------------------------------------------------------ benchmark API
export interface BenchmarkConfig {
  benchmarkId: string;
  scenarioId: string;
  warmups: number;
  runs: number;
  /** Deterministic (non-timing) check executed every run; its verdict values
   *  must be identical across runs for the self-test to pass. */
  deterministicCheck: (rng: Rng) => { name: string; value: number; expected: number; unit: string };
  measure: (rng: Rng, run: number) => Record<string, number[]>;
  gates: Array<{ name: string; stat: keyof Stats; metric: string; threshold: number; unit: string; higherIsBetter: boolean }>;
}

export async function runBenchmark(cfg: BenchmarkConfig, outDir: string, file: string): Promise<Report> {
  const { seed } = seedFor(cfg.scenarioId);
  const all: Record<string, number[]> = {};
  const detVerdicts: Record<string, VerdictRow> = {};
  for (let r = 0; r < cfg.warmups + cfg.runs; r++) {
    const rng = new Rng(seed + BigInt(r)); // per-run stream, still seed-derived
    const check = cfg.deterministicCheck(new Rng(seed)); // same every run
    const ok = check.value === check.expected;
    detVerdicts[check.name] = { result: ok ? "pass" : "fail", measured: check.value, threshold: check.expected, unit: check.unit };
    if (r >= cfg.warmups) {
      const samples = cfg.measure(rng, r);
      for (const [k, v] of Object.entries(samples)) {
        (all[k] ??= []).push(...v);
      }
    }
  }
  const stats: Record<string, Stats> = {};
  for (const [k, v] of Object.entries(all)) stats[k] = summarize(v, "ms", cfg.warmups);
  const verdict: Record<string, VerdictRow> = { ...detVerdicts };
  for (const g of cfg.gates) {
    const st = stats[g.metric];
    if (!st) { verdict[g.name] = { result: "invalid", measured: -1, threshold: g.threshold, unit: g.unit, note: "metric missing" }; continue; }
    const measured = st[g.stat];
    const pass = g.higherIsBetter ? measured >= g.threshold : measured <= g.threshold;
    verdict[g.name] = {
      result: pass ? "pass" : "fail",
      measured: Math.round(measured * 1000) / 1000,
      threshold: g.threshold, unit: g.unit,
      note: "sandbox environment — see environment.hardwareClass",
    };
  }
  const report = buildReport(cfg.benchmarkId, cfg.scenarioId, stats, verdict);
  writeReport(report, outDir, file);
  return report;
}

// ------------------------------------------------------------- self-test CLI
async function selfTest(): Promise<number> {
  const scenarioId = "SELFTEST-determinism-v1";
  const { seed } = seedFor(scenarioId);
  // first pass fixes the expected checksum
  let expect = -1;
  const signatures: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rng = new Rng(seed);
    let acc = 0;
    for (let k = 0; k < 10_000; k++) acc = (acc + rng.nextInt(1_000_003)) % 2_147_483_647;
    if (i === 0) expect = acc;
    const report = buildReport(
      `SELFTEST-run`, scenarioId,
      { dummy: { warmups: 1, runs: 1, unit: "ms", median: i, p95: i, min: i, max: i } },
      { checksum: { result: acc === expect ? "pass" : "fail", measured: acc, threshold: expect, unit: "count" } },
    );
    signatures.push(JSON.stringify(stripTiming(report)));
  }
  const identical = signatures.every((s) => s === signatures[0]);
  const fiveFields = ["benchmarkId", "seed", "environment", "runStatistics", "verdict"];
  const report0 = JSON.parse(signatures[0]);
  const hasFields = fiveFields.every((f) => f in report0);
  const checksumOk = report0.verdict.checksum.result === "pass";
  if (!identical || !checksumOk) { console.error("NONDETERMINISTIC_OUTPUT"); return 2; }
  if (!hasFields) { console.error("NO_SEED"); return 3; }
  console.log(`SELFTEST OK: 10/10 identical JSON (except timing fields); 5 required fields present; checksum=${report0.verdict.checksum.measured}`);
  return 0;
}

if (process.argv[1] && process.argv[1].endsWith("harness.ts")) {
  const mode = process.argv[2] ?? "--self-test";
  if (mode === "--self-test") process.exit(await selfTest());
  console.error("usage: node harness.ts --self-test");
  process.exit(1);
}
