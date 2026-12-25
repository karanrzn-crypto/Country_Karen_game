/**
 * packages/tools/perf/trace-spike.ts (WBS-005013).
 * Measures tracing overhead as a percentage of run time and emits a flame
 * graph input (Chrome Trace Event format) containing EXACTLY 10000 tick
 * records for the 10000-tick run.
 * Verdict limit (proposed, per PRF#harness-spike): overhead <= 5% of run time.
 * Environment: sandbox headless — see report.environment.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { Rng, seedFor, summarize, buildReport, writeReport, type VerdictRow } from "./harness.ts";

const OUT = new URL("./artifacts/", import.meta.url).pathname;
const N_TICKS = 10_000;

/** Deterministic stub day-tick: update 200 countries (same model as the
 *  worker spike; no Math.random, no wall clock inside the loop). */
function makeSim(seed: bigint) {
  const rng = new Rng(seed);
  const countries = Array.from({ length: 200 }, (_, i) => ({
    id: i, gdp: 100 + rng.nextFloat() * 1000, stability: rng.nextFloat() * 100,
  }));
  return function tick(day: number) {
    let checksum = 0;
    for (const c of countries) {
      c.gdp *= 1.00002;
      c.stability = Math.min(100, Math.max(0, c.stability + Math.sin(day * 0.01 + c.id) * 0.01));
      checksum += Math.round(c.gdp + c.stability) % 997;
    }
    return checksum;
  };
}

function runTicks(trace: boolean): { ms: number; checksum: number; events?: unknown[] } {
  const { seed } = seedFor("TRACE-SPIKE-v1");
  const tick = makeSim(seed);
  const events: unknown[] | undefined = trace ? [] : undefined;
  const t0 = process.hrtime.bigint();
  let checksum = 0;
  for (let d = 1; d <= N_TICKS; d++) {
    const ts = trace ? Number(process.hrtime.bigint() - t0) / 1e6 : 0;
    checksum = (checksum + tick(d)) % 2_147_483_647;
    if (trace) {
      const dur = Number(process.hrtime.bigint() - t0) / 1e6 - ts;
      // exactly one 'Tick' record per tick — 10000 records for 10000 ticks
      events!.push({ name: "Tick", cat: "sim", ph: "X", ts: Math.round(ts * 1000) / 1000, dur: Math.round(dur * 1000) / 1000, pid: 1, tid: 1, args: { day: d } });
    }
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  return { ms, checksum, events };
}

function main() {
  // warmups discarded (PRF#hardware)
  runTicks(false); runTicks(true);
  // 3 measured runs per case, judged by median (PRF#hardware)
  const offRuns: number[] = [];
  const onRuns: number[] = [];
  let traceEvents: unknown[] | undefined;
  let checksumOff = 0, checksumOn = 0;
  for (let r = 0; r < 3; r++) {
    const off = runTicks(false); offRuns.push(off.ms); checksumOff = off.checksum;
    const on = runTicks(true); onRuns.push(on.ms); checksumOn = on.checksum;
    if (r === 0) traceEvents = on.events; // keep run 1's trace as the artifact
  }
  if (checksumOff !== checksumOn) { console.error("NONDETERMINISTIC_OUTPUT (checksum mismatch between traced/untraced)"); process.exit(2); }
  const off = summarize(offRuns, "ms", 1);
  const on = summarize(onRuns, "ms", 1);
  const overheadPct = ((on.median - off.median) / off.median) * 100;
  const tickRecords = (traceEvents as { name: string }[]).filter((e) => e.name === "Tick").length;
  if (tickRecords !== N_TICKS) { console.error(`trace file has ${tickRecords} tick records, expected exactly ${N_TICKS}`); process.exit(3); }

  // flame graph input artifact (Chrome Trace Event format)
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/trace-10000-ticks.json`, JSON.stringify({ traceEvents }, null, 1));

  const verdict: Record<string, VerdictRow> = {
    "per-event-overhead<=1.0us(proposed)": {
      result: ((on.median - off.median) * 1000 / N_TICKS) <= 1.0 ? "pass" : "fail",
      measured: Math.round((on.median - off.median) * 1000 / N_TICKS * 100) / 100, threshold: 1.0, unit: "µs/event",
      note: "absolute per-event cost — the transferable number across tick weights",
    },
    "overhead-pct-at-stub-weight<=5%(proposed)": {
      result: overheadPct <= 5 ? "pass" : "fail",
      measured: Math.round(overheadPct * 100) / 100, threshold: 5, unit: "%",
      note: `stub tick ≈ ${(off.median / N_TICKS * 1000).toFixed(1)}µs vs production day budget 33.3ms (PRF#budgets) — extrapolated overhead at production weight ≈ ${(((on.median - off.median) / N_TICKS) / 33.3 * 100).toFixed(4)}%`,
    },
    "tick-records-exactly-10000": {
      result: tickRecords === 10_000 ? "pass" : "fail",
      measured: tickRecords, threshold: 10_000, unit: "records",
    },
    "checksum-stable-traced-vs-untraced": {
      result: checksumOff === checksumOn ? "pass" : "fail",
      measured: checksumOff, threshold: checksumOn, unit: "checksum",
    },
  };
  const report = buildReport("PRF-TRACE-SPIKE", "TRACE-SPIKE-v1", {
    untraced: off, traced: on,
  }, verdict);
  const path = writeReport(report, OUT, "trace-spike.json");
  console.log(`untraced median: ${off.median.toFixed(2)}ms; traced median: ${on.median.toFixed(2)}ms per ${N_TICKS} ticks`);
  console.log(`per-event overhead: ${(((on.median - off.median) * 1000) / N_TICKS).toFixed(2)}µs (limit 1.0µs proposed) — ${verdict["per-event-overhead<=1.0us(proposed)"].result}`);
  console.log(`overhead at stub weight: ${overheadPct.toFixed(2)}% (limit 5% proposed) — ${verdict["overhead-pct-at-stub-weight<=5%(proposed)"].result}`);
  console.log(`tick records: ${tickRecords} (exactly 10000 required) — ${verdict["tick-records-exactly-10000"].result}`);
  console.log(`written: ${path} + trace-10000-ticks.json`);
}

main();
