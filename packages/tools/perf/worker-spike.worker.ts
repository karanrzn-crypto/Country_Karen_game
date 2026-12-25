/** worker for worker-spike.ts — runs OFF the main thread; owns the sim stub. */
import { parentPort } from "node:worker_threads";
import { serialize } from "node:v8";

// deterministic stub state: 200 countries (seeded; no Math.random)
const N_COUNTRIES = 200;
let day = 0;

interface CountryRow { id: number; gdp: number; stability: number; approval: number; budget: number; }

function seedCountries(): CountryRow[] {
  // xorshift-style deterministic fill (splitmix64 would also do; keep worker self-contained)
  let s = 0x1234_5678_9abc_def0n;
  const next = () => { s = (s ^ (s << 13n)) & 0xffff_ffff_ffff_ffffn; s = (s ^ (s >> 7n)) & 0xffff_ffff_ffff_ffffn; s = (s ^ (s << 17n)) & 0xffff_ffff_ffff_ffffn; return Number(s % 1000000n) / 1000; };
  const rows: CountryRow[] = [];
  for (let i = 0; i < N_COUNTRIES; i++) {
    rows.push({ id: i, gdp: 100 + next() * 1000, stability: next() * 100, approval: next() * 100, budget: next() * 500 - 250 });
  }
  return rows;
}

const countries = seedCountries();

function simulateDay(): { snapshot: CountryRow[]; deltaBytes: number } {
  day++;
  // advance the stub economy deterministically
  for (const c of countries) {
    c.gdp *= 1.00002;
    c.stability = Math.min(100, Math.max(0, c.stability + Math.sin(day * 0.01 + c.id) * 0.01));
    c.approval = Math.min(100, Math.max(0, c.approval + Math.cos(day * 0.005 + c.id) * 0.02));
    c.budget += Math.sin(day * 0.02 + c.id) * 0.5;
  }
  // daily view-model delta: every field of every country (worst-case snapshot delta)
  const deltaBytes = serialize(countries).length;
  return { snapshot: countries, deltaBytes };
}

parentPort?.on("message", (msg: { kind: string; payload?: unknown }) => {
  if (msg.kind === "command") {
    // echo-style command handling: no sim work, pure messaging overhead
    parentPort!.postMessage({ kind: "ack", id: msg.payload as number });
  } else if (msg.kind === "tick") {
    const { snapshot, deltaBytes } = simulateDay();
    parentPort!.postMessage({ kind: "delta", day, deltaBytes, snapshot });
  }
});
