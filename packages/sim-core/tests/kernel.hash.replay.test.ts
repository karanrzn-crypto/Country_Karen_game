/**
 * @tst-id TC-0041
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002039
 * @tst-wbs WBS-002039
 * @tst-owner KRN
 * @tst-status active
 *
 * Golden replay equality across 200 seeded runs (WBS-002039 acceptance):
 *  - 200 of 200 seeded runs (365 days each) match the STORED hash file at
 *    12 checkpoints per run (every 30 days — the stateHashCadenceDays
 *    default, ASM-KRN-01);
 *  - a single-field mutation changes the hash in 20 of 20 cases;
 *  - the replay harness drives the REAL kernel mechanisms (Philox
 *    streams, ledger transfers, modifier aggregation, the SoA store) —
 *    the golden file is the cross-version replay anchor (any intended
 *    behavioural change regenerates it, any unintended one fails here).
 *
 * Golden file: tests/fixtures/hash-replay.golden.json
 * Regenerate (ONLY for intended, reviewed behaviour changes):
 *   FARMANDEH_GOLDEN_UPDATE=1 pnpm exec vitest run --config \
 *     packages/test-utils/vitest.config.ts packages/sim-core/tests/kernel.hash.replay.test.ts
 * Cross-platform comparison is out of scope (WBS-002039 boundary).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { computeStateHash } from "../src/kernel/hash/stateHash.ts";
import { EntityStore } from "../src/kernel/registry.ts";
import { createSystemStream } from "../src/kernel/streams.ts";
import { AccountStore } from "../src/kernel/ledger/accounts.ts";
import { LedgerJournal, transfer } from "../src/kernel/ledger/transfer.ts";
import { ModifierRegistry } from "../src/kernel/modifiers/aggregate.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";

const RUNS = 200;
const DAYS_PER_RUN = 365;
const CADENCE_DAYS = 30;
const CHECKPOINTS = Math.floor(DAYS_PER_RUN / CADENCE_DAYS); // 12
const BUILD_ID = "farmandeh-p04-wave3-hash-replay";
const SCHEMA_VERSION = 1;
const PROVINCES = 16;

const PROVINCE_SCHEMA: EntitySchema = {
  typeCode: "province",
  ownerSystem: "POP",
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "unrest", kind: "float64", unit: "ratio", nullable: false },
  ],
  initialCapacity: PROVINCES,
};

interface ReplayWorld {
  readonly provinceStore: EntityStore;
  readonly accounts: AccountStore;
  readonly journal: LedgerJournal;
  readonly modifiers: ModifierRegistry;
  readonly stream: ReturnType<typeof createSystemStream>["stream"];
  readonly accountIds: number[];
  readonly provinceIds: number[];
}

function buildWorld(seed: number): ReplayWorld {
  const systemStream = createSystemStream(BigInt(seed), "ECO");
  const stream = systemStream.stream;
  const provinceStore = new EntityStore(PROVINCE_SCHEMA);
  const population = provinceStore.store.column("population") as Float64Array;
  const unrest = provinceStore.store.column("unrest") as Float64Array;
  const provinceIds: number[] = [];
  for (let i = 0; i < PROVINCES; i++) {
    // per-entity stream — level-2 derivation (KRN#PRNG)
    const entity = systemStream.entityStream("province", i);
    const id = provinceStore.add({});
    const dense = provinceStore.lookup(id) as number;
    population[dense] = 500_000 + Math.floor(entity.nextUniform() * 900_000);
    unrest[dense] = entity.nextUniform() * 0.2;
    provinceIds.push(id);
  }
  // money accounts: one boundary treasury + one account per province
  const accounts = new AccountStore();
  const accountIds: number[] = [accounts.createAccount("money", 0, "GAU", { boundary: true })];
  for (let i = 0; i < PROVINCES; i++) {
    accountIds.push(accounts.createAccount("money", i + 1, "GAU"));
  }
  const modifiers = new ModifierRegistry();
  modifiers.registerCap("ECO.province.tax", 0, 500);
  return { provinceStore, accounts, journal: new LedgerJournal(), modifiers, stream, accountIds, provinceIds };
}

function advanceDay(world: ReplayWorld, day: number): void {
  world.journal.beginDay(day);
  // 1 — sweep expired modifiers at the START of the day (ascending id)
  world.modifiers.removeExpired(day);
  // 2 — every 7 days: add a tax modifier with a 30-day expiry
  if (day % 7 === 0) {
    const provinceIdx = Math.floor(world.stream.nextUniform() * PROVINCES) % PROVINCES;
    world.modifiers.add({
      targetKey: "ECO.province.tax",
      addend: Math.floor(world.stream.nextUniform() * 40),
      multiplier: 1 + world.stream.nextUniform() * 0.1,
      capKey: "ECO.province.tax",
      provenance: { sourceSystem: "ECO", sourceEntityId: provinceIdx, causeRef: `day:${day}` },
      expiryDay: day + 30,
      consumerKind: "technology",
    });
  }
  // 3 — daily: two deterministic transfers (treasury → province) that
  //     feed back into the hashed store (population follows the flow)
  for (let t = 0; t < 2; t++) {
    const provinceIdx = Math.floor(world.stream.nextUniform() * PROVINCES) % PROVINCES;
    const amount = 100 + world.stream.nextUniform() * 900;
    const outcome = transfer(
      world.accounts,
      world.journal,
      "money",
      world.accountIds[0] as number,
      world.accountIds[provinceIdx + 1] as number,
      amount,
      `replay:${day}:${t}`,
    );
    if (outcome.ok) {
      const dense = world.provinceStore.lookup(world.provinceIds[provinceIdx] as number) as number;
      const population = world.provinceStore.store.column("population") as Float64Array;
      population[dense] = (population[dense] as number) + amount / 1000;
    }
  }
  // 4 — unrest follows the aggregated tax modifier (canonical order sum)
  const breakdown = world.modifiers.aggregate("ECO.province.tax", 0, day);
  const unrest = world.provinceStore.store.column("unrest") as Float64Array;
  const ids = world.provinceStore.liveIds();
  for (let i = 0; i < ids.length; i++) {
    const dense = world.provinceStore.lookup(ids[i] as number) as number;
    unrest[dense] = Math.min(0.999, (unrest[dense] as number) * 0.99 + breakdown.total / 100_000);
  }
}

function stateHashAt(world: ReplayWorld, seed: number, day: number): string {
  return computeStateHash([world.provinceStore], { buildId: BUILD_ID, schemaVersion: SCHEMA_VERSION, seed, day });
}

function runReplay(seed: number, days: number): string[] {
  const world = buildWorld(seed);
  const hashes: string[] = [];
  for (let day = 1; day <= days; day++) {
    advanceDay(world, day);
    if (day % CADENCE_DAYS === 0) {
      hashes.push(stateHashAt(world, seed, day));
    }
  }
  return hashes;
}

const GOLDEN_PATH = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "hash-replay.golden.json");

interface GoldenFile {
  readonly version: number;
  readonly buildId: string;
  readonly runs: number;
  readonly daysPerRun: number;
  readonly cadenceDays: number;
  readonly hashes: Readonly<Record<string, readonly string[]>>;
}

describe("TC-0041 hash replay goldens (WBS-002039)", () => {
  it("200 of 200 seeded runs match the stored golden hashes at 12 checkpoints each", () => {
    const update = process.env.FARMANDEH_GOLDEN_UPDATE === "1";
    let golden: GoldenFile | null = null;
    if (!update) {
      if (!existsSync(GOLDEN_PATH)) {
        throw new Error(`golden file missing (${GOLDEN_PATH}) — regenerate with FARMANDEH_GOLDEN_UPDATE=1 (see the file header)`);
      }
      golden = JSON.parse(readFileSync(GOLDEN_PATH, "utf8")) as GoldenFile;
      expect(golden.buildId).toBe(BUILD_ID);
      expect(golden.runs).toBe(RUNS);
      expect(golden.daysPerRun).toBe(DAYS_PER_RUN);
      expect(golden.cadenceDays).toBe(CADENCE_DAYS);
    }
    let mismatches = 0;
    const fresh: Record<string, string[]> = {};
    for (let seed = 1; seed <= RUNS; seed++) {
      const hashes = runReplay(seed, DAYS_PER_RUN);
      expect(hashes.length).toBe(CHECKPOINTS);
      fresh[String(seed)] = hashes;
      if (!update) {
        const stored = (golden as GoldenFile).hashes[String(seed)];
        if (stored === undefined || stored.length !== CHECKPOINTS) {
          mismatches += 1;
          continue;
        }
        for (let c = 0; c < CHECKPOINTS; c++) {
          if ((stored[c] as string) !== (hashes[c] as string)) {
            mismatches += 1;
            break;
          }
        }
      }
    }
    if (update) {
      const file: GoldenFile = {
        version: 1,
        buildId: BUILD_ID,
        runs: RUNS,
        daysPerRun: DAYS_PER_RUN,
        cadenceDays: CADENCE_DAYS,
        hashes: fresh,
      };
      writeFileSync(GOLDEN_PATH, `${JSON.stringify(file, null, 2)}\n`);
      console.log(`[golden] rewrote ${GOLDEN_PATH} (${RUNS} runs x ${CHECKPOINTS} checkpoints)`);
      return;
    }
    expect(mismatches).toBe(0);
  });

  it("a single-field mutation changes the hash in 20 of 20 cases", () => {
    const seed = 1;
    const world = buildWorld(seed);
    for (let day = 1; day <= 90; day++) {
      advanceDay(world, day);
    }
    const baseline = stateHashAt(world, seed, 90);
    const seen = new Set<string>([baseline]);
    const population = world.provinceStore.store.column("population") as Float64Array;
    const unrest = world.provinceStore.store.column("unrest") as Float64Array;
    let changed = 0;
    for (let mutation = 0; mutation < 20; mutation++) {
      const dense = mutation % PROVINCES;
      if (mutation < PROVINCES) {
        population[dense] = (population[dense] as number) + 1 + mutation / 16;
      } else {
        unrest[dense] = (unrest[dense] as number) + 0.001 + mutation / 10_000;
      }
      const mutated = stateHashAt(world, seed, 90);
      if (mutated !== baseline && !seen.has(mutated)) {
        changed += 1;
      }
      seen.add(mutated);
    }
    expect(changed).toBe(20);
  });

  it("the golden cadence produces 12 checkpoints over 365 days (ASM-KRN-01)", () => {
    // 30, 60, ..., 360 — the state hash fires on every cadence multiple
    const hashDays: number[] = [];
    for (let day = 1; day <= DAYS_PER_RUN; day++) {
      if (day % CADENCE_DAYS === 0) hashDays.push(day);
    }
    expect(hashDays.length).toBe(12);
    expect(hashDays[0]).toBe(30);
    expect(hashDays[11]).toBe(360);
  });
});
