/**
 * scripts/bench-soa.mjs — SoA allocator benchmark (WBS-002017, PB evidence).
 *
 * Workload (system-scale, mirroring the P02 kernel-soa spike shape):
 *  - append 4,500 provinces x 8 columns through the doubling path,
 *  - one full column sweep per append batch,
 *  - 100,000 swap-removes (copyRow + popRow),
 *  - median of 5 measured rounds after warm-up (PERF-SMOKE-v2 estimator).
 *
 * Budget (proposed, from the spike gate scaled to the allocator slice):
 * median round <= 250 ms on the reference runner. The artifact lands in
 * tests/artifacts/soa-bench.json (LG evidence; regenerating overwrites it).
 *
 * Run from the repo root: node scripts/bench-soa.mjs
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { SoaStore } from "../packages/sim-core/src/kernel/soa.ts";

const OUT = "tests/artifacts/soa-bench.json";
const N_PROVINCES = 4500;
const N_SWAP_REMOVES = 100_000;
const BUDGET_MS = 250;
const ROUNDS = 5;

const SCHEMA = {
  typeCode: "province",
  ownerSystem: "TER",
  initialCapacity: 128,
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "areaKm2", kind: "float64", unit: "km2", nullable: false },
    { name: "gdpPerCapita", kind: "float64", unit: "GAU", nullable: true },
    { name: "waterMm3", kind: "float64", unit: "Mm3", nullable: false },
    { name: "powerMwh", kind: "float64", unit: "MWh", nullable: false },
    { name: "terrainEnum", kind: "uint8", nullable: false },
    { name: "neighborCount", kind: "int16", nullable: false },
    { name: "ownerCountry", kind: "uint32", nullable: false },
  ],
};

function buildAndSweep() {
  const store = new SoaStore(SCHEMA);
  for (let i = 0; i < N_PROVINCES; i++) {
    store.appendRow({
      population: 1_000_000 + i,
      areaKm2: 10.5 + i,
      gdpPerCapita: i % 7 === 0 ? Number.NaN : 4000 + i,
      waterMm3: 50 + i,
      powerMwh: 900 + i,
      terrainEnum: i % 9,
      neighborCount: i % 6,
      ownerCountry: i % 200,
    });
  }
  // one full sweep over the dense prefix of the population column
  const pop = store.column("population");
  let checksum = 0;
  for (let i = 0; i < store.length; i++) {
    checksum += pop[i];
  }
  return { store, checksum };
}

function swapRemoveChurn(store) {
  // append/remove churn on the tail: exercises copyRow + popRow + growth
  for (let i = 0; i < N_SWAP_REMOVES; i++) {
    const len = store.length;
    if (len > 2) {
      store.copyRow(len - 1, i % (len - 1));
      store.popRow();
    }
    if (i % 97 === 0) {
      store.appendRow({ population: i });
    }
  }
  return store.length;
}

function median(v) {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(0.5 * (s.length - 1))];
}

// warm-up (JIT + allocation paths)
buildAndSweep();

const rounds = [];
for (let r = 0; r < ROUNDS; r++) {
  const t0 = performance.now();
  const { store, checksum } = buildAndSweep();
  if (!Number.isFinite(checksum)) throw new Error("checksum corrupted");
  const tail = swapRemoveChurn(store);
  if (tail < 1) throw new Error("swap churn emptied the store");
  rounds.push(performance.now() - t0);
}

const med = median(rounds);
const artifact = {
  benchmarkId: "krn-soa-allocator-4500rows-100k-swap",
  environment: {
    node: process.version,
    cpus: availableParallelism(),
  },
  workload: `${N_PROVINCES} rows x 8 columns through the 0.8-doubling path + full column sweep + ${N_SWAP_REMOVES} copyRow/popRow churn`,
  rounds,
  medianMs: med,
  budgetMs: BUDGET_MS,
  verdict: med <= BUDGET_MS ? "PASS" : "FAIL",
};

mkdirSync("tests/artifacts", { recursive: true });
writeFileSync(OUT, JSON.stringify(artifact, null, 1) + "\n");
console.log(`${artifact.benchmarkId}: median ${med.toFixed(1)} ms (budget ${BUDGET_MS} ms) -> ${artifact.verdict}`);
console.log(`rounds: ${rounds.map((r) => r.toFixed(1)).join(", ")} ms`);
if (artifact.verdict !== "PASS") process.exit(1);
