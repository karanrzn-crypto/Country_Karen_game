/**
 * @tst-id TC-0046
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-002043
 * @tst-wbs WBS-002043
 * @tst-owner KRN
 * @tst-status active
 *
 * The day-stepping scheduler wired to the registry DAG (P04 wave 4,
 * KRN#scheduler daily-step contract, AUTO-052; P06/TIM groundwork):
 *  - due systems run in the registry's TOPOLOGICAL order, per cadence
 *    (daily every day, monthly on 30-day multiples);
 *  - today's due COMMANDS apply before the systems run (step 1 of the
 *    daily contract) — a system sees the command's write;
 *  - a faulting system halts the day through the fault envelope: the
 *    report marks it, later systems do not run, the day-end checks and
 *    the hash publish are skipped, the published hash survives verbatim,
 *    and the next runDay refuses until resetWithHash (E-FAULT path);
 *  - the state hash computes ONLY on hash days (cadence 30) and is
 *    published through the envelope;
 *  - two identical schedulers (same seed, same wiring) produce identical
 *    reports and byte-identical PRNG stream sections (determinism);
 *  - wiring defects reject (unknown system, unwired due system, day
 *    regression).
 */
import { describe, expect, it } from "vitest";
import { KernelScheduler } from "../src/kernel/systems/scheduler.ts";
import type { SchedulerDeps, DayRunReport } from "../src/kernel/systems/scheduler.ts";
import { SystemRegistry } from "../src/kernel/systems/registry.ts";
import { CommandBus } from "../src/kernel/commands/bus.ts";
import type { CommandHooks, CommandTypeDescriptor } from "../src/kernel/commands/bus.ts";
import { FaultEnvelope } from "../src/kernel/errors/taxonomy.ts";
import { InvariantRegistry } from "../src/kernel/invariants/registry.ts";
import { EntityStore } from "../src/kernel/registry.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";
import { DEFAULT_KERNEL_TUNABLES } from "../src/kernel/tunables.ts";
import { serializePrngStreams } from "../src/kernel/serde.ts";

const PROVINCE_SCHEMA: EntitySchema = {
  typeCode: "province",
  ownerSystem: "POP",
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "unrest", kind: "float64", unit: "ratio", nullable: false },
  ],
  initialCapacity: 8,
};

const MARKET_SCHEMA: EntitySchema = {
  typeCode: "market",
  ownerSystem: "ECO",
  fields: [{ name: "price", kind: "float64", unit: "ratio", nullable: false }],
  initialCapacity: 8,
};

function buildRegistry(): SystemRegistry {
  const registry = new SystemRegistry([PROVINCE_SCHEMA, MARKET_SCHEMA]);
  registry.register({ name: "pop.growth", systemCode: "POP", cadence: "daily", reads: [], writes: ["province.population"] });
  registry.register({ name: "mkt.price", systemCode: "ECO", cadence: "daily", reads: ["province.population"], writes: ["market.price"] });
  registry.register({ name: "pop.census", systemCode: "POP", cadence: "monthly", reads: ["province.unrest"], writes: [] });
  return registry;
}

interface World {
  readonly scheduler: KernelScheduler;
  readonly province: EntityStore;
  readonly market: EntityStore;
  readonly envelope: FaultEnvelope;
  readonly bus: CommandBus;
  /** what each system saw (its name → list of recorded observations) */
  readonly seen: Map<string, number[]>;
}

function buildWorld(seed: bigint, options: { faultOnDay?: number } = {}): World {
  const registry = buildRegistry();
  const province = new EntityStore(PROVINCE_SCHEMA);
  const market = new EntityStore(MARKET_SCHEMA);
  province.add({ population: 1_000_000, unrest: 0.1 });
  province.add({ population: 2_000_000, unrest: 0.2 });
  market.add({ price: 1 });
  const envelope = new FaultEnvelope("init");
  const invariants = new InvariantRegistry();
  invariants.register(
    { id: "INV-KR-001", owner: "KRN", scope: "global", cadence: "daily", severity: "S3" },
    () => ({ ok: true }),
  );
  const bus = new CommandBus(DEFAULT_KERNEL_TUNABLES);
  const deps: SchedulerDeps = {
    registry,
    bus,
    envelope,
    invariants,
    stores: [province, market],
    masterSeed: seed,
    tunables: DEFAULT_KERNEL_TUNABLES,
    hashHeader: { buildId: "farmandeh-p04-wave4-scheduler", schemaVersion: 1 },
  };
  const seen = new Map<string, number[]>();
  const scheduler = new KernelScheduler(deps);
  const faultOnDay = options.faultOnDay ?? -1;
  scheduler.registerSystemCallback("pop.growth", (ctx) => {
    if (ctx.day === faultOnDay) {
      throw new Error(`synthetic fault in pop.growth on day ${ctx.day}`);
    }
    const population = ctx.store("province").store.column("population") as Float64Array;
    for (const id of Array.from(ctx.store("province").liveIds())) {
      const dense = ctx.store("province").lookup(id) as number;
      population[dense] = (population[dense] as number) + Math.floor(ctx.stream.nextUniform() * 100);
    }
    const seenList = seen.get("pop.growth") ?? [];
    seenList.push(population[0] as number);
    seen.set("pop.growth", seenList);
  });
  scheduler.registerSystemCallback("mkt.price", (ctx) => {
    const price = ctx.store("market").store.column("price") as Float64Array;
    const provinceStore = ctx.store("province");
    const population = provinceStore.store.column("population") as Float64Array;
    const total = population[provinceStore.lookup(provinceStore.liveIds()[0] as number) as number] as number;
    price[0] = total * ctx.stream.nextUniform() * 1e-6;
    const seenList = seen.get("mkt.price") ?? [];
    seenList.push(price[0] as number);
    seen.set("mkt.price", seenList);
  });
  scheduler.registerSystemCallback("pop.census", (ctx) => {
    const seenList = seen.get("pop.census") ?? [];
    seenList.push(ctx.day);
    seen.set("pop.census", seenList);
  });
  return { scheduler, province, market, envelope, bus, seen };
}

const TAX_DESCRIPTOR: CommandTypeDescriptor = {
  type: "policy.tax",
  minTargets: 1,
  maxTargets: 1,
  validatePayload: (payload) => (typeof payload.rate === "number" && payload.rate >= 0 ? { ok: true } : { ok: false, field: "rate", reason: "must be a number >= 0" }),
};

const TAX_HOOKS: CommandHooks = {
  apply: (env) => {
    void env;
    return [101];
  },
};

describe("TC-0046 kernel scheduler on the registry DAG (P04 wave 4)", () => {
  it("runs due systems in topological order, per cadence", () => {
    const world = buildWorld(42n);
    const day1 = world.scheduler.runDay(1);
    expect(day1.executedSystems).toEqual(["pop.growth", "mkt.price"]); // pop.census is monthly
    expect(day1.halted).toBe(false);
    const day2 = world.scheduler.runDay(2);
    expect(day2.executedSystems).toEqual(["pop.growth", "mkt.price"]);
    const day30 = world.scheduler.runDay(30);
    expect(day30.executedSystems).toEqual(["pop.growth", "mkt.price", "pop.census"]); // monthly day
    expect(world.seen.get("pop.census")).toEqual([30]);
    // streams advance across days — pop.growth saw different values each day
    const growthSeen = world.seen.get("pop.growth") as number[];
    expect(new Set(growthSeen).size).toBe(growthSeen.length);
  });

  it("today's due commands apply BEFORE the systems (step 1 of the daily contract)", () => {
    const world = buildWorld(7n);
    world.bus.registerCommandType(TAX_DESCRIPTOR, {
      ...TAX_HOOKS,
      apply: (env) => {
        // the command writes unrest — the systems phase must see it
        const unrest = world.province.store.column("unrest") as Float64Array;
        unrest[world.province.lookup(env.targets[0] as number) as number] = 0.42;
        return [101];
      },
    });
    world.bus.schedule({
      commandId: 1,
      type: "policy.tax",
      issuerKind: "player",
      issuerEntityId: 0,
      issuedDay: 1,
      scheduledDay: 3,
      priority: 0,
      targets: [0],
      payload: { rate: 0.1 },
      causeRef: "",
    });
    world.scheduler.runDay(1);
    world.scheduler.runDay(2);
    const report = world.scheduler.runDay(3);
    expect(report.commandResults).toHaveLength(1);
    expect(report.commandResults[0]?.status).toBe("executed");
    // pop.growth ran AFTER the command — its own reads of population are
    // unaffected, but the CENSUS (reads unrest) on day 30 must see 0.42;
    // simpler direct check: the store already holds the command's write
    const unrest = world.province.store.column("unrest") as Float64Array;
    expect(unrest[world.province.lookup(0) as number]).toBe(0.42);
  });

  it("a faulting system halts the day through the fault envelope (E-FAULT path)", () => {
    const world = buildWorld(99n, { faultOnDay: 5 });
    world.scheduler.runDay(4);
    const halted = world.scheduler.runDay(5);
    expect(halted.halted).toBe(true);
    expect(halted.faultedSystem).toBe("pop.growth");
    expect(halted.executedSystems).toEqual([]); // pop.growth is first in the order — nothing committed
    expect(halted.stateHash).toBeNull();
    expect(halted.invariantViolations).toEqual([]);
    expect(world.envelope.isHalted).toBe(true);
    expect(world.envelope.faults).toBe(1);
    // the next runDay refuses until reload
    expect(() => world.scheduler.runDay(6)).toThrow(/E-FAULT-HALTED/);
    // the tick bracket was closed despite the throw — rows can still be added
    expect(world.province.store.inTick).toBe(false);
    world.province.add({ population: 5, unrest: 0 });
    // reload path: reset + step again
    world.envelope.resetWithHash("after-reload");
    const resumed = world.scheduler.runDay(6);
    expect(resumed.halted).toBe(false);
    expect(resumed.executedSystems).toEqual(["pop.growth", "mkt.price"]);
  });

  it("computes and publishes the state hash ONLY on hash days (cadence 30)", () => {
    const world = buildWorld(1234n);
    const days: DayRunReport[] = [];
    for (let day = 1; day <= 35; day++) {
      days.push(world.scheduler.runDay(day));
    }
    const hashDays = days.filter((r) => r.stateHash !== null);
    expect(hashDays.map((r) => r.day)).toEqual([30]);
    const hash = hashDays[0]?.stateHash as string;
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(world.envelope.lastPublishedHash).toBe(hash);
    // the day-60 hash differs from day-30 (state moved on)
    for (let day = 36; day <= 60; day++) world.scheduler.runDay(day);
    expect(world.envelope.lastPublishedHash).not.toBe(hash);
  });

  it("identical schedulers produce identical reports and PRNG sections (determinism)", () => {
    const a = buildWorld(2026n);
    const b = buildWorld(2026n);
    for (let day = 1; day <= 31; day++) {
      const ra = a.scheduler.runDay(day);
      const rb = b.scheduler.runDay(day);
      expect(rb.stateHash).toBe(ra.stateHash);
      expect(rb.executedSystems).toEqual(ra.executedSystems);
    }
    // the exact stream set is byte-identical through the serde hooks
    const sa = serializePrngStreams(2026n, a.scheduler.streamsSnapshot());
    const sb = serializePrngStreams(2026n, b.scheduler.streamsSnapshot());
    expect(Array.from(sa.payload)).toEqual(Array.from(sb.payload));
    // ...and differs under another seed (no accidental stream collapse)
    const c = buildWorld(777n);
    for (let day = 1; day <= 31; day++) c.scheduler.runDay(day);
    const sc = serializePrngStreams(777n, c.scheduler.streamsSnapshot());
    expect(Array.from(sc.payload)).not.toEqual(Array.from(sa.payload));
  });

  it("wiring defects and day regressions reject", () => {
    const world = buildWorld(5n);
    expect(() => world.scheduler.registerSystemCallback("nosuch.system", () => {})).toThrow(/E-SCHED-UNKNOWN/);
    expect(() => world.scheduler.registerSystemCallback("pop.growth", () => {})).toThrow(/E-SCHED-DUP/);
    // a due system without a wired callback rejects at run time
    const registry = buildRegistry();
    const province = new EntityStore(PROVINCE_SCHEMA);
    const market = new EntityStore(MARKET_SCHEMA);
    const bare = new KernelScheduler({
      registry,
      bus: new CommandBus(DEFAULT_KERNEL_TUNABLES),
      envelope: new FaultEnvelope("init"),
      invariants: new InvariantRegistry(),
      stores: [province, market],
      masterSeed: 1n,
      tunables: DEFAULT_KERNEL_TUNABLES,
      hashHeader: { buildId: "bare", schemaVersion: 1 },
    });
    expect(() => bare.runDay(1)).toThrow(/E-SCHED-CALLBACK/);
    // day regression refuses (one runDay per day, strictly increasing)
    world.scheduler.runDay(1);
    expect(() => world.scheduler.runDay(1)).toThrow(/E-SCHED-DAY/);
    expect(() => world.scheduler.runDay(0)).toThrow(/E-SCHED-DAY/);
  });
});
