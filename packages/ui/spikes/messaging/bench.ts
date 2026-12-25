/**
 * packages/ui/spikes/messaging/bench.ts (WBS-038036).
 * Measures structured-clone cost of a 200-country snapshot and of a delta
 * changing 1% of records, sent 1000 times each (worker_threads postMessage,
 * same structured-clone semantics as the renderer Worker).
 * Budget: 8 ms per apply (proposed, UIX.029) — both p95 values recorded
 * against it. Simulation logic is not included. Environment: sandbox headless.
 */
import { Worker } from "node:worker_threads";
import { writeFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { cpus, totalmem } from "node:os";

const OUT_DIR = new URL(".", import.meta.url).pathname;
const N_COUNTRIES = 200;
const N_MESSAGES = 1000;

interface Row { id: number; name: string; gdp: number; pop: number; stability: number; approval: number; budget: number; inflation: number; }

function buildSnapshot(seedState: { s: bigint }): Row[] {
  // deterministic fill (xorshift64) — no Math.random
  const next = () => { seedState.s = (seedState.s ^ (seedState.s << 13n)) & 0xffffffffffffffffn; seedState.s = (seedState.s ^ (seedState.s >> 7n)) & 0xffffffffffffffffn; seedState.s = (seedState.s ^ (seedState.s << 17n)) & 0xffffffffffffffffn; return Number(seedState.s % 1_000_000n) / 1000; };
  const rows: Row[] = [];
  for (let i = 0; i < N_COUNTRIES; i++) {
    rows.push({ id: i, name: `C${i}`, gdp: next() * 5000, pop: next() * 100e6, stability: next() * 100, approval: next() * 100, budget: next() * 1e9, inflation: next() * 20 });
  }
  return rows;
}

function p95(v: number[]): number { const s = [...v].sort((a, b) => a - b); return s[Math.floor(0.95 * (s.length - 1))]; }
function median(v: number[]): number { const s = [...v].sort((a, b) => a - b); return s[Math.floor(0.5 * (s.length - 1))]; }

function main() {
  const seedState = { s: 0x243f6a8885a308d3n };
  const snapshot = buildSnapshot(seedState);
  // delta: 1% of 200 = 2 records changed per message
  const delta = snapshot.slice(0, Math.max(2, Math.floor(N_COUNTRIES * 0.01))).map((r) => ({ ...r, gdp: r.gdp * 1.01 }));

  const workerSrc = `
    const { parentPort } = require("node:worker_threads");
    parentPort.on("message", (m) => parentPort.postMessage({ kind: "ack", n: m.n, rows: m.rows.length }));
  `;
  const worker = new Worker(workerSrc, { eval: true });

  const snapTimes: number[] = [];
  const deltaTimes: number[] = [];

  function sendBatch(rows: Row[], out: number[]): Promise<void> {
    // serial round trips: per-message structured-clone cost (post i+1 after ack i),
    // matching the acceptance "sent 1000 times each ... p95 over 1000 messages"
    return new Promise((resolve) => {
      let done = 0;
      let t0 = 0;
      const onAck = () => {
        out.push(Number(process.hrtime.bigint() - BigInt(t0)) / 1e6);
        done++;
        if (done === N_MESSAGES) { worker.off("message", onAck); resolve(); return; }
        t0 = Number(process.hrtime.bigint());
        worker.postMessage({ n: done, rows });
      };
      worker.on("message", onAck);
      t0 = Number(process.hrtime.bigint());
      worker.postMessage({ n: 0, rows });
    });
  }

  (async () => {
    // warmup (discarded)
    await sendBatch(snapshot, []);
    await sendBatch(snapshot, snapTimes);
    await sendBatch(delta, deltaTimes);
    await worker.terminate();

    const budget = 8; // ms, proposed (UIX.029)
    const snapP95 = p95(snapTimes), deltaP95 = p95(deltaTimes);
    let buildId = "unknown";
    try { buildId = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim(); } catch { /* ok */ }
    const report = {
      benchmarkId: "UIX-MESSAGING-COST",
      seed: { hex: "0x0243f6a8885a308d3", scenarioId: "UIX-MESSAGING-v1" },
      environment: {
        hardwareClass: "sandbox-headless (NOT the PRF#hardware reference class)",
        platform: `${process.platform} ${process.arch}`, cpu: cpus()[0]?.model ?? "?", cores: cpus().length,
        totalMemGB: Math.round(totalmem() / 2 ** 30), gpuDriver: "none (CPU-only sandbox)",
        buildId, nodeVersion: process.version, harnessVersion: "ui-spike/0.1.0",
      },
      runStatistics: {
        snapshot200: { warmups: 1, runs: N_MESSAGES, unit: "ms", median: median(snapTimes), p95: snapP95, min: Math.min(...snapTimes), max: Math.max(...snapTimes) },
        delta1pct: { warmups: 1, runs: N_MESSAGES, unit: "ms", median: median(deltaTimes), p95: deltaP95, min: Math.min(...deltaTimes), max: Math.max(...deltaTimes) },
      },
      verdict: {
        "snapshot-p95<=8ms(proposed)": { result: snapP95 <= budget ? "pass" : "fail", measured: Math.round(snapP95 * 1000) / 1000, threshold: budget, unit: "ms", note: "batched post of 1000 messages; per-message p95" },
        "delta-p95<=8ms(proposed)": { result: deltaP95 <= budget ? "pass" : "fail", measured: Math.round(deltaP95 * 1000) / 1000, threshold: budget, unit: "ms" },
        "messages-counted": { result: snapTimes.length === N_MESSAGES && deltaTimes.length === N_MESSAGES ? "pass" : "fail", measured: snapTimes.length + deltaTimes.length, threshold: 2 * N_MESSAGES, unit: "messages" },
      },
    };
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(`${OUT_DIR}cost.json`, JSON.stringify(report, null, 2) + "\n");
    console.log(`snapshot(200): median=${median(snapTimes).toFixed(3)}ms p95=${snapP95.toFixed(3)}ms over ${N_MESSAGES}`);
    console.log(`delta(1%):     median=${median(deltaTimes).toFixed(3)}ms p95=${deltaP95.toFixed(3)}ms over ${N_MESSAGES}`);
    console.log(`budget 8ms (proposed): snapshot=${report.verdict["snapshot-p95<=8ms(proposed)"].result}, delta=${report.verdict["delta-p95<=8ms(proposed)"].result}`);
    console.log(`written: ${OUT_DIR}cost.json`);
  })();
}

main();
