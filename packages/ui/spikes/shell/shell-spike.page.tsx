/**
 * packages/ui/spikes/shell/shell-spike.page.tsx — React + Zustand shell spike
 * with real Worker messaging (WBS-038030). Bundled by esbuild (React 19 has
 * no UMD build) into dist/shell-bundle.js by the driver.
 *
 * Protocol (per task verification):
 *   1. stub Worker (blob, same-thread structured-clone semantics as the
 *      production renderer Worker) posts a 200-country snapshot;
 *   2. 1,000 lock-step delta messages, each covering all 200 country records
 *      (deterministic seeded changes); the main thread applies each delta to
 *      a Zustand store with a synchronous React commit (flushSync) and
 *      measures apply time — budget: median <= 8 ms (proposed);
 *   3. soak run (default 10 min): deltas at ~10 Hz + a full snapshot every
 *      30 s; renderer errors are collected (window error / unhandled
 *      rejection / console.error) — budget: 0 errors.
 *
 * Not the production shell: throwaway spike code, discarded after the P02
 * decision record (per the task boundary).
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { create } from "zustand";

// ------------------------------------------------------------- seed rule
const MASK64 = (1n << 64n) - 1n;
function splitmix64(s: bigint): bigint {
  let z = (s + 0x9e3779b97f4a7c15n) & MASK64;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
  return (z ^ (z >> 31n)) & MASK64;
}
class Rng {
  private state: bigint;
  constructor(seed: bigint) { this.state = seed & MASK64; }
  nextFloat(): number { this.state = splitmix64(this.state); return Number(this.state >> 11n) / Number(1n << 53n); }
}

// ------------------------------------------------------------ store (Zustand)
interface CountryRow {
  id: number; name: string; gdp: number; pop: number; stability: number;
  approval: number; budget: number; inflation: number;
}
interface ShellState {
  rows: CountryRow[];
  version: number;
  setSnapshot: (rows: CountryRow[]) => void;
  applyDelta: (rows: CountryRow[]) => void;
}
const useShell = create<ShellState>((set) => ({
  rows: [],
  version: 0,
  setSnapshot: (rows) => set({ rows, version: 1 }),
  applyDelta: (rows) => set((s) => ({ rows, version: s.version + 1 })),
}));

// ------------------------------------------------------------ stub worker
// plain-JS blob worker: owns the 200-country state, posts snapshot + deltas.
const WORKER_SRC = `
const N = 200;
const MASK64 = (1n << 64n) - 1n;
function splitmix64(s) { let z = (s + 0x9e3779b97f4a7c15n) & MASK64; z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64; z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64; return (z ^ (z >> 31n)) & MASK64; }
let state = 0n;
function next() { state = splitmix64(state); return Number(state >> 11n) / Number(1n << 53n); }
let rows = [];
function seedRows() {
  rows = [];
  for (let i = 0; i < N; i++) rows.push({ id: i, name: "C" + i, gdp: 50 + next() * 5000, pop: next() * 100e6, stability: next() * 100, approval: next() * 100, budget: next() * 1e9, inflation: next() * 20 });
}
seedRows();
function step() {
  for (let i = 0; i < N; i++) {
    const r = rows[i];
    r.gdp += (next() - 0.5) * 10;
    r.pop += (next() - 0.5) * 1e4;
    r.stability = Math.max(0, Math.min(100, r.stability + (next() - 0.5) * 2));
    r.approval = Math.max(0, Math.min(100, r.approval + (next() - 0.5) * 2));
    r.budget += (next() - 0.5) * 1e7;
    r.inflation = Math.max(0, r.inflation + (next() - 0.5) * 0.3);
  }
}
let timer = null;
parentPort: {
  onmessage = (ev) => {
    const m = ev.data;
    if (m.kind === "init") { state = BigInt(m.seed); seedRows(); postMessage({ kind: "snapshot", rows }); }
    else if (m.kind === "delta") { step(); postMessage({ kind: "delta", rows }); }
    else if (m.kind === "snapshot") { postMessage({ kind: "snapshot", rows }); }
    else if (m.kind === "soak-start") {
      timer = setInterval(() => { step(); postMessage({ kind: "delta", rows }); }, 100);
    }
    else if (m.kind === "soak-stop") { clearInterval(timer); timer = null; }
  };
}
`;

// ------------------------------------------------------------ react table
function StateTable({ rows }: { rows: CountryRow[] }) {
  return (
    <table>
      <thead>
        <tr><th>id</th><th>name</th><th>GDP</th><th>pop</th><th>stab</th><th>appr</th><th>budget</th><th>infl</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <td>{r.id}</td><td>{r.name}</td><td>{r.gdp.toFixed(1)}</td><td>{Math.round(r.pop)}</td>
            <td>{r.stability.toFixed(1)}</td><td>{r.approval.toFixed(1)}</td><td>{Math.round(r.budget)}</td><td>{r.inflation.toFixed(2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Shell() {
  const rows = useShell((s) => s.rows);
  const version = useShell((s) => s.version);
  return (
    <div>
      <div id="status">version {version}, rows {rows.length}</div>
      <StateTable rows={rows} />
    </div>
  );
}

// ------------------------------------------------------------ protocol
const qs = new URLSearchParams(location.search);
const SEED = BigInt(qs.get("seed") ?? "1");
const QUICK = qs.get("quick") === "1";
const N_DELTAS = 1000;
const SOAK_MS = QUICK ? 30_000 : 600_000;

async function main() {
  const errors: string[] = [];
  window.addEventListener("error", (e) => errors.push(`error: ${e.message}`));
  window.addEventListener("unhandledrejection", (e) => errors.push(`rejection: ${String(e.reason)}`));
  const origErr = console.error.bind(console);
  console.error = (...a: unknown[]) => { errors.push(`console.error: ${a.map(String).join(" ")}`); origErr(...a); };

  const root = createRoot(document.getElementById("root")!);
  root.render(<Shell />);

  const blob = new Blob([WORKER_SRC], { type: "text/javascript" });
  const worker = new Worker(URL.createObjectURL(blob), { type: "classic" });

  const rng = new Rng(SEED + 99n);
  const applyMs: number[] = [];
  let soakHeap: { t: number; mb: number }[] = [];
  let snapshotCount = 0, deltaCount = 0;

  await new Promise<void>((resolveInit) => {
    worker.onmessage = (ev: MessageEvent) => {
      const m = ev.data as { kind: string; rows: CountryRow[] };
      if (m.kind === "snapshot" && snapshotCount === 0) {
        snapshotCount++;
        const t0 = performance.now();
        flushSync(() => { useShell.getState().setSnapshot(m.rows); });
        (window as any).__firstSnapshotMs = performance.now() - t0;
        resolveInit();
      }
    };
    worker.postMessage({ kind: "init", seed: SEED.toString() });
  });

  // ---- phase 2: 1,000 lock-step deltas (apply cost, flushSync commit included)
  await new Promise<void>((resolveDeltas) => {
    let received = 0;
    worker.onmessage = (ev: MessageEvent) => {
      const m = ev.data as { kind: string; rows: CountryRow[] };
      if (m.kind === "delta") {
        const t0 = performance.now();
        flushSync(() => { useShell.getState().applyDelta(m.rows); });
        applyMs.push(performance.now() - t0);
        received++; deltaCount++;
        if (received >= N_DELTAS) { resolveDeltas(); }
        else worker.postMessage({ kind: "delta" });   // lock-step: next delta
      }
    };
    worker.postMessage({ kind: "delta" });
  });

  // ---- phase 3: soak (default 10 min, deltas ~10 Hz + snapshot every 30 s)
  await new Promise<void>((resolveSoak) => {
    worker.onmessage = (ev: MessageEvent) => {
      const m = ev.data as { kind: string; rows: CountryRow[] };
      if (m.kind === "delta") { deltaCount++; useShell.getState().applyDelta(m.rows); }
      else if (m.kind === "snapshot") { snapshotCount++; useShell.getState().setSnapshot(m.rows); }
    };
    worker.postMessage({ kind: "soak-start" });
    const sampler = setInterval(() => {
      const mem = (performance as any).memory;
      if (mem) soakHeap.push({ t: Math.round(performance.now()), mb: mem.usedJSHeapSize / 2 ** 20 });
    }, 5000);
    const snapTimer = setInterval(() => worker.postMessage({ kind: "snapshot" }), 30_000);
    setTimeout(() => {
      clearInterval(sampler); clearInterval(snapTimer);
      worker.postMessage({ kind: "soak-stop" });
      resolveSoak();
    }, SOAK_MS);
  });

  worker.terminate();
  // verification row content check: the table must show 200 rows with numbers
  const rowCount = document.querySelectorAll("tbody tr").length;
  const firstRowCells = document.querySelectorAll("tbody tr:first-child td").length;

  (window as any).__spikeResult = {
    engine: `react@${(React as any).version ?? "19.2.9"} + zustand@5.1.0 (esbuild bundle)`,
    protocol: {
      deltas: N_DELTAS, deltaShape: "200 records/message, lock-step ack",
      soakSeconds: SOAK_MS / 1000, soakRate: "~10 Hz + snapshot every 30 s",
      commit: "flushSync (synchronous React commit inside the measured window)",
    },
    determinism: { rowCount, firstRowCells, deltaCount, snapshotCount },
    firstSnapshotMs: (window as any).__firstSnapshotMs,
    applyMs,
    soak: {
      samples: soakHeap,
      maxMB: soakHeap.length ? Math.max(...soakHeap.map((h) => h.mb)) : null,
      errors,
      errorCount: errors.length,
    },
  };
  (window as any).__spikeDone = true;
}

main().catch((err) => {
  (window as any).__spikeError = { phase: "shell-spike", message: String((err as Error)?.stack ?? err) };
  (window as any).__spikeDone = true;
});
