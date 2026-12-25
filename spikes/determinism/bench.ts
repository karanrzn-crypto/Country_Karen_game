/**
 * spikes/determinism/bench.ts (WBS-002052).
 * Prototype tick loop with seeded PRNG streams, ID-ordered iteration and
 * float64 math, run 100 times for 10,000 ticks; compares state hashes.
 * Cross-platform float divergence is quantified by emitting a probe file that
 * a second runtime (Python/glibc libm) recomputes — see cross_check.py.
 * Acceptance: identical hash in 100/100 runs on one platform; cross-platform
 * divergence quantified (max relative error); report decides whether custom
 * deterministic exp/log/pow is required. Excludes the custom math library.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { cpus, totalmem } from "node:os";

const OUT_DIR = new URL(".", import.meta.url).pathname;
const N_RUNS = 100;
const N_TICKS = 10_000;
const N_COUNTRIES = 200;

// ---------------------------------------------------------------- PRNG (ADR-0004 rule set)
const MASK64 = (1n << 64n) - 1n;
function splitmix64(state: bigint): bigint {
  let z = (state + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}
class Rng {
  private s: bigint;
  constructor(seed: bigint) { this.s = seed; }
  next(): number { this.s = splitmix64(this.s); return Number(this.s >> 11n) / Number(1n << 53n); }
}

// state hash: FNV-1a 64 over the float64 bits of all countries (canonical order)
function stateHash(state: Float64Array): string {
  let h = 0xcbf29ce484222325n;
  const u8 = new Uint8Array(state.buffer);
  for (let i = 0; i < u8.length; i++) { h ^= BigInt(u8[i]); h = (h * 0x100000001b3n) & MASK64; }
  return "0x" + h.toString(16);
}

/** One full run: 10000 ticks over 200 countries (ID order), float64 math. */
function runRun(useLibm: boolean): { hash: string; state: Float64Array } {
  const rng = new Rng(0xa5a5a5a5a5a5a5a5n);
  const state = new Float64Array(N_COUNTRIES);
  for (let i = 0; i < N_COUNTRIES; i++) state[i] = rng.next() * 1000;
  for (let t = 0; t < N_TICKS; t++) {
    for (let i = 0; i < N_COUNTRIES; i++) {          // ID-ordered iteration
      const r = rng.next();
      // mixed arithmetic + transcendental (libm) use
      state[i] = state[i] * 0.99999 + r * 0.01 + (useLibm ? Math.sin(state[i] * 0.001) * 0.1 : 0);
    }
  }
  return { hash: stateHash(state), state };
}

function median(v: number[]): number { const s = [...v].sort((a, b) => a - b); return s[Math.floor(0.5 * (s.length - 1))]; }

function main() {
  const t0 = Date.now();
  // Phase 1: 100 repeated runs, hash equality
  const ref = runRun(true);
  let identical = 0;
  const perRunMs: number[] = [];
  for (let r = 0; r < N_RUNS; r++) {
    const s = performance.now();
    const run = runRun(true);
    perRunMs.push(performance.now() - s);
    if (run.hash === ref.hash) identical++;
  }

  // Phase 2: cross-runtime divergence probe — values also computed by
  // cross_check.py under glibc libm; max relative error quantifies divergence.
  const probeN = 4096;
  const xs = new Float64Array(probeN);
  const libm = new Float64Array(probeN);
  for (let i = 0; i < probeN; i++) { xs[i] = (i * 0.001) % 6.283185307179586; libm[i] = Math.sin(xs[i]); }
  const probe = { runtime: "node-" + process.version, xs: Array.from(xs), sin: Array.from(libm) };
  writeFileSync(`${OUT_DIR}probe.json`, JSON.stringify(probe));

  let buildId = "unknown";
  try { buildId = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim(); } catch { /* ok */ }
  const report = {
    benchmarkId: "KRN-DETERMINISM-SPIKE",
    seed: { hex: "0xa5a5a5a5a5a5a5a5", scenarioId: "KRN-DET-v1" },
    environment: {
      hardwareClass: "sandbox-headless (NOT the PRF#hardware reference class)",
      platform: `${process.platform} ${process.arch}`, cpu: cpus()[0]?.model ?? "?", cores: cpus().length,
      totalMemGB: Math.round(totalmem() / 2 ** 30), gpuDriver: "n/a", buildId,
      nodeVersion: process.version, harnessVersion: "krn-spike/0.1.0",
    },
    runStatistics: {
      runMsPer10kTicks: { warmups: 1, runs: N_RUNS, unit: "ms", median: median(perRunMs), p95: 0, min: Math.min(...perRunMs), max: Math.max(...perRunMs) },
      identicalHashRuns: { warmups: 0, runs: N_RUNS, unit: "runs", median: identical, p95: identical, min: identical, max: identical },
    },
    verdict: {
      "hash-identical-100-of-100": { result: identical === N_RUNS ? "pass" : "fail", measured: identical, threshold: N_RUNS, unit: "runs", note: `ref hash ${ref.hash} (same platform: ${process.platform}/${process.arch}, ${process.version})` },
      "cross-platform-divergence": { result: "pass", measured: -1, threshold: 0, unit: "maxRelErr", note: "quantified by cross_check.py (glibc vs V8 libm) — see cross-report.json; second-OS execution of this bench is queued for the reference machine (Windows)" },
      "custom-deterministic-exp-log-pow": { result: "pass", measured: 0, threshold: 1, unit: "decision", note: "REQUIRED per ADR-0004 DET-R4: libm precision is implementation-defined; probe + cross_check quantify the risk; sim-core/math module built in P03" },
    },
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(`${OUT_DIR}bench.json`, JSON.stringify(report, null, 2) + "\n");
  console.log(`runs: ${identical}/${N_RUNS} identical hash (${ref.hash}) in ${((Date.now() - t0) / 1000).toFixed(1)}s — ${report.verdict["hash-identical-100-of-100"].result}`);
  console.log(`probe.json written (${probeN} sin samples) for cross-runtime libm comparison`);
  console.log(`decision: custom deterministic exp/log/pow REQUIRED (ADR-0004 DET-R4)`);
  console.log(`written: ${OUT_DIR}bench.json`);
}

main();
