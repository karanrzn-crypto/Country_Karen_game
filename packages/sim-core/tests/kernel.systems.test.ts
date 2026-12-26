/**
 * @tst-id TC-0039
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002031
 * @tst-wbs WBS-002031
 * @tst-owner KRN
 * @tst-status active
 *
 * System registration with read/write sets and the DAG (WBS-002031
 * acceptance):
 *  - cycle fixtures are rejected in 50 of 50 cases (E-REG-CYCLE, the
 *    ONLY cycle code; the registry stays unchanged after rejection);
 *  - the topological order is IDENTICAL across 200 random registration
 *    orders (stable tie-break by system name);
 *  - 0 systems are accepted with an undeclared access in 100 fixtures
 *    (E-REG-UNDECLARED — the single-writer ownership rule);
 *  - registration without readSet/writeSet is rejected; unknown keys are
 *    E-CORRUPT; a second writer on a store is rejected.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { SystemRegistry, SYSTEM_CADENCE_PERIOD_DAYS } from "../src/kernel/systems/registry.ts";
import type { SystemRegistration } from "../src/kernel/systems/registry.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";
import { CorruptInputError } from "../src/kernel/errors/taxonomy.ts";

/** Deterministic small PRNG for fixture generation (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rand: () => number): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

const OWNER_CODES = ["ECO", "MIL", "POP", "TEC"] as const;

function storeSchema(typeCode: string, owner: string, fieldNames: string[]): EntitySchema {
  return {
    typeCode,
    ownerSystem: owner,
    fields: fieldNames.map((name) => ({ name, kind: "float64" as const, unit: "ratio", nullable: false })),
    initialCapacity: 4,
  };
}

function catalogFor(storeCount: number): EntitySchema[] {
  const out: EntitySchema[] = [];
  for (let i = 0; i < storeCount; i++) {
    const owner = OWNER_CODES[i % OWNER_CODES.length] as string;
    if (owner === undefined) throw new Error("unreachable");
    out.push(storeSchema(`store${i}`, owner, ["alpha", "beta"]));
  }
  return out;
}

function registration(name: string, code: string, reads: string[], writes: string[]): SystemRegistration {
  return { name, systemCode: code as SystemRegistration["systemCode"], cadence: "daily", reads, writes };
}

/** The system that owns store i under catalogFor's owner rotation. */
function ownerCodeOfStore(i: number): string {
  return OWNER_CODES[i % OWNER_CODES.length] as string;
}

describe("TC-0039 system registry + DAG (WBS-002031)", () => {
  it("registers systems, exposes cadence/reads/writes and builds the DAG order", () => {
    const catalog = [
      storeSchema("province", "POP", ["population", "unrest"]),
      storeSchema("market", "ECO", ["price", "supply"]),
    ];
    const registry = new SystemRegistry(catalog);
    registry.register(registration("pop.growth", "POP", [], ["province.population"]));
    registry.register(registration("eco.tax", "ECO", ["province.population"], ["market.price"]));
    registry.register(registration("eco.supply", "ECO", [], ["market.supply"])); // same store, different field
    // eco.tax reads province.population (writer pop.growth) → edge pop.growth → eco.tax
    expect(registry.topologicalOrder()).toEqual(["eco.supply", "pop.growth", "eco.tax"]);
    expect(registry.cadenceOf("pop.growth")).toBe("daily");
    expect(registry.readsOf("eco.tax")).toEqual(["province.population"]);
    expect(registry.writesOf("eco.tax")).toEqual(["market.price"]);
    expect(registry.systemCount).toBe(3);
    expect(registry.has("pop.growth")).toBe(true);
    const report = registry.bootReport();
    expect(report.systemCount).toBe(3);
    expect(report.edgeCount).toBe(1); // pop.growth → eco.tax
    expect(report.topologicalOrder).toEqual(registry.topologicalOrder());
  });

  it("registration WITHOUT readSet/writeSet is rejected; unknown store/field keys are E-CORRUPT", () => {
    const registry = new SystemRegistry(catalogFor(3));
    expect(() => registry.register(registration("empty.system", "ECO", [], []))).toThrow(/E-REG-EMPTY/);
    expect(() => registry.register(registration("bad.store", "ECO", ["nosuch.alpha"], []))).toThrow(/E-REG-KEY/);
    expect(() => registry.register(registration("bad.field", "ECO", [], ["store0.nosuch"]))).toThrow(/E-REG-KEY/);
    expect(() => registry.register({ ...registration("bad.code", "ECO", [], []), systemCode: "XXX" })).toThrow(/E-REG-CODE/);
    expect(() => registry.register({ ...registration("bad.cadence", "ECO", [], []), cadence: "hourly" as never })).toThrow(/E-REG-CADENCE/);
    // a duplicate name is rejected (names are unique — the dup check
    // fires before the access-set rules)
    registry.register(registration("unique.valid", "ECO", [], ["store0.alpha"]));
    expect(() => registry.register(registration("unique.valid", "ECO", [], ["store0.beta"]))).toThrow(/E-REG-DUP/);
    // a second writer of the SAME FIELD is rejected (single-writer rule);
    // a second writer of a DIFFERENT field of the same store is legal
    registry.register(registration("first.writer", "ECO", [], ["store0.beta"]));
    expect(() => registry.register(registration("second.writer", "ECO", [], ["store0.beta"]))).toThrow(/E-REG-WRITER/);
    expect(registry.systemCount).toBe(2); // unique.valid (store0.alpha) + first.writer (store0.beta)
    // rejected registrations leave the registry unchanged — every throwing
    // register() call above added nothing (the 2 accepted ones are all)
    expect(registry.systemCount).toBe(2);
  });

  it("PT: cycle fixtures rejected in 50 of 50 cases (E-REG-CYCLE — the ONLY cycle code)", async () => {
    const property = await runProperty(
      "system-registry-cycle-rejection-50",
      fc.record({
        chainLength: fc.integer({ min: 2, max: 10 }),
        seed: fc.integer({ min: 1, max: 1_000_000 }),
      }),
      ({ chainLength, seed }) => {
        const rand = mulberry32(seed);
        // chain: sys_i writes store_i and reads store_{i+1 mod N} —
        // registering sys_0..sys_{N-2} first is acyclic; sys_{N-1} closes
        // the loop (its write is read by sys_0, its read is written by sys_{N-2})
        const n = chainLength;
        const catalog = catalogFor(n);
        const systems: SystemRegistration[] = [];
        for (let i = 0; i < n; i++) {
          const reads = [`store${(i + 1) % n}.alpha`];
          const writes = [`store${i}.alpha`];
          systems.push(registration(`sys${i}.node`, ownerCodeOfStore(i), reads, writes));
        }
        const registry = new SystemRegistry(catalog);
        const prefix = shuffle(systems.slice(0, n - 1), rand);
        for (const def of prefix) {
          registry.register(def); // all acyclic — must never throw
        }
        const closer = systems[n - 1] as SystemRegistration;
        let rejected = false;
        let code = "";
        try {
          registry.register(closer);
        } catch (e) {
          rejected = true;
          code = e instanceof CorruptInputError ? e.code : "";
        }
        if (!rejected) return false;
        if (code !== "E-REG-CYCLE") return false;
        // the registry is unchanged by the rejection
        if (registry.systemCount !== n - 1) return false;
        if (registry.has("sys0.node") === false) return false;
        return true;
      },
      { cases: 50, seed: 20260331 },
    );
    expect(property.passed).toBe(true);
  });

  it("PT: topological order IDENTICAL across 200 random registration orders", async () => {
    const property = await runProperty(
      "system-registry-topo-order-stability-200",
      fc.record({
        systemCount: fc.integer({ min: 4, max: 14 }),
        edgeSeed: fc.integer({ min: 1, max: 1_000_000 }),
        orderSeed: fc.integer({ min: 1, max: 1_000_000 }),
      }),
      ({ systemCount, edgeSeed, orderSeed }) => {
        const rand = mulberry32(edgeSeed);
        // store i is owned by sys_i; forward-only read edges (i reads
        // store j only when j > i) keep the declared set acyclic
        const systems: SystemRegistration[] = [];
        for (let i = 0; i < systemCount; i++) {
          const reads: string[] = [];
          for (let j = i + 1; j < systemCount; j++) {
            if (rand() < 0.35) {
              reads.push(`store${j}.alpha`);
            }
          }
          // every system writes a distinct slice of its own store
          systems.push(registration(`sys${String(i).padStart(2, "0")}.unit`, ownerCodeOfStore(i), reads, [`store${i}.alpha`]));
        }
        const reference = new SystemRegistry(catalogFor(systemCount));
        for (const def of systems) {
          reference.register(def);
        }
        const referenceOrder = reference.topologicalOrder();
        // the SAME declared set, registered in a shuffled order
        const shuffled = new SystemRegistry(catalogFor(systemCount));
        for (const def of shuffle(systems, mulberry32(orderSeed))) {
          shuffled.register(def);
        }
        return JSON.stringify(shuffled.topologicalOrder()) === JSON.stringify(referenceOrder);
      },
      { cases: 200, seed: 20260332 },
    );
    expect(property.passed).toBe(true);
  });

  it("PT: 0 systems accepted with an undeclared access in 100 fixtures (E-REG-UNDECLARED)", async () => {
    const property = await runProperty(
      "system-registry-undeclared-access-100",
      fc.record({
        storeCount: fc.integer({ min: 3, max: 12 }),
        writeStoreIdx: fc.integer({ min: 0, max: 11 }),
        seed: fc.integer({ min: 1, max: 1_000_000 }),
      }),
      ({ storeCount, writeStoreIdx, seed }) => {
        const rand = mulberry32(seed);
        const target = writeStoreIdx % storeCount;
        const catalog = catalogFor(storeCount);
        // the candidate writes a store owned by a DIFFERENT code (an
        // access outside the declared ownership — the single-writer rule)
        const owner = ownerCodeOfStore(target);
        const ownerIdx = OWNER_CODES.indexOf(owner as (typeof OWNER_CODES)[number]);
        const intruder = OWNER_CODES[(ownerIdx + 1 + Math.floor(rand() * 3)) % 4] as string;
        if (intruder === owner) return false; // generator bug — fail loudly
        const registry = new SystemRegistry(catalog);
        const candidate = registration(`intruder${target}.rogue`, intruder, [`store${target}.alpha`], [`store${target}.beta`]);
        let rejected = false;
        let code = "";
        try {
          registry.register(candidate);
        } catch (e) {
          rejected = true;
          code = e instanceof CorruptInputError ? e.code : "";
        }
        return rejected && code === "E-REG-UNDECLARED" && registry.systemCount === 0;
      },
      { cases: 100, seed: 20260333 },
    );
    expect(property.passed).toBe(true);
  });

  it("systemsDueOn: cadence assignment fires in topological order on cadence days", () => {
    const catalog = [
      storeSchema("province", "POP", ["population"]),
      storeSchema("market", "ECO", ["price", "supply"]),
    ];
    const registry = new SystemRegistry(catalog);
    registry.register({ ...registration("pop.daily", "POP", [], ["province.population"]), cadence: "daily" });
    registry.register({ ...registration("eco.weekly", "ECO", ["province.population"], ["market.price"]), cadence: "weekly" });
    registry.register({ ...registration("eco.monthly", "ECO", ["market.price"], ["market.supply"]), cadence: "monthly" });
    expect(SYSTEM_CADENCE_PERIOD_DAYS).toEqual({ daily: 1, weekly: 7, monthly: 30, quarterly: 90, annual: 365 });
    // day 30: daily + monthly fire (weekly fires on multiples of 7)
    expect(registry.systemsDueOn(30)).toEqual(["pop.daily", "eco.monthly"]);
    // day 7: daily + weekly
    expect(registry.systemsDueOn(7)).toEqual(["pop.daily", "eco.weekly"]);
    // day 1: daily only
    expect(registry.systemsDueOn(1)).toEqual(["pop.daily"]);
    // day 0: nothing is due (the world has not started)
    expect(registry.systemsDueOn(0)).toEqual([]);
  });
});
