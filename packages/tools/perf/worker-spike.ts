/**
 * packages/tools/perf/worker-spike.ts (WBS-005012).
 * Measures Worker message overhead for command and view-model delta traffic:
 *  - round-trip latency of 1000 command messages (median + p95)
 *  - bytes per tick (structured-clone wire size, via v8.serialize) over 365
 *    simulated days, plus total worker->main delta traffic in that year
 * Spike protocol limits (proposed, recorded here per the acceptance):
 *  - command round-trip p95 <= 1.0 ms (proposed)
 *  - daily view-model delta <= 256 KiB/day (proposed; feeds the 8 ms apply
 *    budget of UIX.029 which is measured separately in WBS-038036)
 * Environment: sandbox headless (see report.environment) — absolute numbers
 * are indicative; the gate decision for the reference class re-runs this file.
 */
import { Worker } from "node:worker_threads";
import { Rng, seedFor, summarize, buildReport, writeReport, type VerdictRow } from "./harness.ts";

const OUT = new URL("./artifacts/", import.meta.url).pathname;

function main() {
  const scenarioId = "WORKER-MESSAGING-v1";
  const { seed, hex } = seedFor(scenarioId);
  const rng = new Rng(seed);
  const worker = new Worker(new URL("./worker-spike.worker.ts", import.meta.url));

  const N_COMMANDS = 1000;
  const N_DAYS = 365;
  const roundTrips: number[] = [];
  let deltaBytesTotal = 0;
  const dayDeltas: number[] = [];

  worker.on("message", () => { /* handled in-band below */ });

  // The measurement itself must be async (message arrival is event-driven).
  void asyncPhase();

  async function asyncPhase() {
    // warmup: 50 commands discarded
    await sendCommands(50);
    roundTrips.length = 0;
    await sendCommands(N_COMMANDS);

    // -- phase 2: 365 simulated days of delta traffic -----------------------
    const dayBytes = await sendTicks(N_DAYS);
    deltaBytesTotal = dayBytes.reduce((a, b) => a + b, 0);
    dayDeltas.push(...dayBytes);

    await worker.terminate();

    // ---- report ----
    const rt = summarize(roundTrips, "ms", 50);
    const bytesPerDay = summarize(dayDeltas, "bytes/day", 0);
    const bytesPerDayKiB = { ...bytesPerDay, median: bytesPerDay.median / 1024, p95: bytesPerDay.p95 / 1024, min: bytesPerDay.min / 1024, max: bytesPerDay.max / 1024, unit: "KiB/day" };
    const verdict: Record<string, VerdictRow> = {
      "command-rt-p95<=1.0ms(proposed)": {
        result: rt.p95 <= 1.0 ? "pass" : "fail",
        measured: Math.round(rt.p95 * 1000) / 1000, threshold: 1.0, unit: "ms",
        note: "sandbox environment — see environment.hardwareClass",
      },
      "delta-size<=256KiB/day(proposed)": {
        result: bytesPerDayKiB.median <= 256 ? "pass" : "fail",
        measured: Math.round(bytesPerDayKiB.median * 10) / 10, threshold: 256, unit: "KiB/day",
      },
      "delta-bytes-counted-365d": {
        result: dayDeltas.length === 365 ? "pass" : "fail",
        measured: dayDeltas.length, threshold: 365, unit: "days",
      },
    };
    const report = buildReport("PRF-WORKER-SPIKE", scenarioId, {
      "commandRoundTrip": rt, "deltaSizePerDay": bytesPerDayKiB,
    }, verdict);
    report.seed.hex = hex;
    const path = writeReport(report, OUT, "worker-spike.json");
    console.log(`commands: median=${rt.median.toFixed(4)}ms p95=${rt.p95.toFixed(4)}ms over ${rt.runs} msgs`);
    console.log(`delta: median=${bytesPerDayKiB.median.toFixed(1)} KiB/day; year total=${(deltaBytesTotal / 1024).toFixed(0)} KiB over 365 days`);
    console.log(`verdict: ${Object.values(verdict).map(v => v.result).join("/")}`);
    console.log(`written: ${path}`);
  }

  function sendCommands(n: number): Promise<void> {
    // serial round trips: post message i+1 only after the ack of message i,
    // so the measured latency is per-message RTT (not queueing delay)
    return new Promise((resolve) => {
      let done = 0;
      let start = 0n;
      const onAck = (msg: { kind: string; id: number }) => {
        if (msg.kind !== "ack") return;
        roundTrips.push(Number(process.hrtime.bigint() - start) / 1e6);
        done++;
        if (done === n) { worker.off("message", onAck as never); resolve(); return; }
        start = process.hrtime.bigint();
        worker.postMessage({ kind: "command", payload: rng.nextInt(2 ** 31) });
      };
      worker.on("message", onAck as never);
      start = process.hrtime.bigint();
      worker.postMessage({ kind: "command", payload: rng.nextInt(2 ** 31) });
    });
  }

  function sendTicks(n: number): Promise<number[]> {
    return new Promise((resolve) => {
      const sizes: number[] = [];
      const onMsg = (msg: { kind: string; day: number; deltaBytes: number }) => {
        if (msg.kind !== "delta") return;
        sizes.push(msg.deltaBytes);
        if (sizes.length === n) { worker.off("message", onMsg as never); resolve(sizes); }
      };
      worker.on("message", onMsg as never);
      for (let d = 0; d < n; d++) worker.postMessage({ kind: "tick" });
    });
  }
}

main();
