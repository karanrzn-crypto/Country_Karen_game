#!/usr/bin/env node
/**
 * scripts/perf-smoke.mjs — fixed small benchmark for the CI perf-smoke stage
 * (WBS-001049). Writes a JSON with exactly 4 timing fields and an environment
 * block; the workload is fully deterministic (no randomness beyond the seeded
 * splitmix64 stream — PRF#harness-spike seed rule).
 *
 *   timings:
 *     prng_1m_ms        — 1,000,000 splitmix64 draws from a fixed seed
 *     fnv1a64_8m_ms     — FNV-1a 64 over 8,000,000 bytes in 8-byte chunks
 *     clone_roundtrip_ms— 100 structuredClone round-trips of a fixed
 *                         200-country state object (~view-model delta shape)
 *     sort_aggregate_ms — sort 1,000,000 seeded floats + sum aggregate
 *
 * Modes:
 *   node scripts/perf-smoke.mjs [out.json]        run once, write artifact
 *   node scripts/perf-smoke.mjs --check a b c     assert the 3 given runs
 *                                                 vary < 15% (proposed) per
 *                                                 timing field (WBS-001049)
 * Exit 0 = ok; 1 = variance exceeded / missing fields; 2 = usage error.
 *
 * Estimator (benchmarkId PERF-SMOKE-v2): each timing field reports the MEDIAN
 * of 5 in-run samples after 1 warm-up pass. v1 took a single sample and the
 * short fnv1a64_8m field (~40 ms) proved fragile on shared CI runners: one
 * scheduler jitter spike moved the 3-run spread to 30.8% (all other fields
 * 1.5–4.2%). Workload sizes, field names and the 15% gate are UNCHANGED —
 * only the measurement robustness improved (classic median-of-N practice).
 */
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { cpus, totalmem } from "node:os";
import { execSync } from "node:child_process";
import { dirname } from "node:path";

const FIELDS = ["prng_1m_ms", "fnv1a64_8m_ms", "clone_roundtrip_ms", "sort_aggregate_ms"];
const VARIANCE_LIMIT = 0.15; // (proposed) WBS-001049 acceptance
const SAMPLES = 5;           // median-of-5 per field per run (v2 estimator)
const WARMUP = 1;

// ---- deterministic workloads ----------------------------------------------
const MASK64 = (1n << 64n) - 1n;
function splitmix64(state) {
  let z = (state + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}

function timeMs(fn) {
  const t0 = process.hrtime.bigint();
  fn();
  return Number(process.hrtime.bigint() - t0) / 1e6;
}

/** median-of-SAMPLES after WARMUP passes — robust to one-off scheduler jitter */
function timeMsMedian(fn) {
  for (let i = 0; i < WARMUP; i++) fn();
  const samples = [];
  for (let i = 0; i < SAMPLES; i++) samples.push(timeMs(fn));
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function buildTimings() {
  const prngOneMDrawsMs = timeMsMedian(() => {
    let s = 0x12345678n;
    for (let i = 0; i < 1_000_000; i++) s = splitmix64(s);
    if (s === 0n) throw new Error("impossible");
  });
  const bytes = new BigUint64Array(1_000_000); // 8,000,000 bytes
  for (let i = 0; i < bytes.length; i++) bytes[i] = BigInt(i) * 0x0101010101010101n;
  const fnvOneaSixtyFour8MBMs = timeMsMedian(() => {
    let h = 0xcbf29ce484222325n;
    for (let i = 0; i < bytes.length; i++) {
      h ^= bytes[i];
      h = (h * 0x100000001b3n) & MASK64;
    }
    if (h === 0n) throw new Error("impossible");
  });
  const state = { countries: [] };
  for (let c = 0; c < 200; c++) {
    state.countries.push({ id: c, gdp: c * 1.7, approval: (c % 100) / 100, stability: (c % 50) / 50, tags: [c % 7, c % 3] });
  }
  const cloneRoundtripMs = timeMsMedian(() => {
    for (let i = 0; i < 100; i++) {
      const copy = structuredClone(state);
      if (copy.countries.length !== 200) throw new Error("impossible");
    }
  });
  const floats = new Float64Array(1_000_000);
  let seed = 0xdeadbeefn;
  for (let i = 0; i < floats.length; i++) { seed = splitmix64(seed); floats[i] = Number(seed >> 11n) / Number(1n << 53n); }
  const sortAggregateMs = timeMsMedian(() => {
    const copy = Array.from(floats).sort((a, b) => a - b);
    let acc = 0;
    for (let i = 0; i < copy.length; i++) acc += copy[i];
    if (acc === 0) throw new Error("impossible");
  });
  return {
    prng_1m_ms: Number(prngOneMDrawsMs.toFixed(3)),
    fnv1a64_8m_ms: Number(fnvOneaSixtyFour8MBMs.toFixed(3)),
    clone_roundtrip_ms: Number(cloneRoundtripMs.toFixed(3)),
    sort_aggregate_ms: Number(sortAggregateMs.toFixed(3)),
  };
}

function environment() {
  let buildId = "unknown";
  try { buildId = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim(); } catch { /* keep unknown */ }
  return {
    hardwareClass: "github-actions runner (perf smoke; NOT the PRF#hardware reference class — budgets are judged there, this is drift/variance monitoring only)",
    platform: `${process.platform} ${process.arch}`,
    cpu: cpus()[0]?.model ?? "unknown",
    cores: cpus().length,
    totalMemGB: Math.round(totalmem() / 2 ** 30),
    nodeVersion: process.version,
    buildId,
    ranAt: new Date().toISOString(),
  };
}

// ---- modes -----------------------------------------------------------------
const args = process.argv.slice(2);
if (args[0] === "--check") {
  const files = args.slice(1);
  if (files.length !== 3) { console.error("usage: perf-smoke.mjs --check a.json b.json c.json"); process.exit(2); }
  const runs = files.map((f) => JSON.parse(readFileSync(f, "utf8")));
  let failed = 0;
  for (const f of FIELDS) {
    const vals = runs.map((r) => r.timings?.[f]).filter((v) => typeof v === "number");
    if (vals.length !== 3) { console.error(`FAIL ${f}: missing in some runs`); failed++; continue; }
    const min = Math.min(...vals), max = Math.max(...vals);
    const spread = (max - min) / Math.max(min, 1e-9);
    const ok = spread <= VARIANCE_LIMIT;
    if (!ok) failed++;
    console.log(`${ok ? "PASS" : "FAIL"} ${f}: min ${min.toFixed(2)} / max ${max.toFixed(2)} ms — spread ${(spread * 100).toFixed(1)}% (limit 15%)`);
  }
  process.exit(failed ? 1 : 0);
}

const out = args[0] ?? "tests/artifacts/perf-smoke.json";
const artifact = { benchmarkId: "PERF-SMOKE-v2", timings: buildTimings(), environment: environment() };
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(artifact, null, 2) + "\n");
console.log(`perf-smoke: wrote ${out}`);
for (const f of FIELDS) console.log(`  ${f}: ${artifact.timings[f]} ms`);
process.exit(0);
