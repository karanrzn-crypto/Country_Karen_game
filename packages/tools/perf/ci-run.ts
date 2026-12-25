/**
 * packages/tools/perf/ci-run.ts — CI-equivalent contract run (WBS-005015).
 *
 * Runs the three public API entry points in order and asserts 0 failures:
 *   1. spikeCatalog()      — registry is non-empty and well-formed
 *   2. harnessSelfTest()   — determinism self-test must pass
 *   3. runSpike(id)        — every registered spike must pass every verdict
 *
 * Exit code 0 = green. CI (P03, WBS-003005) calls exactly this script;
 * until then this is the honest CI-equivalent run recorded as evidence.
 */
import { spikeCatalog, harnessSelfTest, runSpike } from "./index.ts";

let failures = 0;

// ---- entry point 1: catalog -------------------------------------------------
const catalog = spikeCatalog();
const catalogOk = catalog.length >= 2 && catalog.every((s) => s.benchmarkId && s.script && s.artifact);
console.log(`[1/3] spikeCatalog(): ${catalog.length} spikes registered — ${catalogOk ? "OK" : "MALFORMED"}`);
if (!catalogOk) failures++;

// ---- entry point 2: harness self-test --------------------------------------
const self = await harnessSelfTest();
console.log(`[2/3] harnessSelfTest(): ${self.ok ? "PASS" : `FAIL (${self.failureCode})`}`);
if (self.output) console.log(`      ${self.output.split("\n").pop()}`);
if (!self.ok) failures++;

// ---- entry point 3: run every registered spike ------------------------------
let i = 0;
for (const info of catalog) {
  i++;
  const run = await runSpike(info.id);
  const head = run.stdout.split("\n").filter((l) => l.trim()).slice(-2);
  console.log(`[3/3.${i}] runSpike(${info.id}): ${run.ok ? "PASS" : `FAIL (${run.failureCode})`}`);
  for (const line of head) console.log(`      ${line}`);
  for (const f of run.failures) { console.log(`      verdict fail: ${f}`); failures++; }
}

console.log("─".repeat(60));
if (failures === 0) {
  console.log(`CI-RUN GREEN: ${catalog.length} spikes + self-test — 0 failures`);
  process.exit(0);
} else {
  console.error(`CI-RUN RED: ${failures} failure(s)`);
  process.exit(1);
}
