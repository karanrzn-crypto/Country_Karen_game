/**
 * packages/sim-core/src/kernel/systems/scheduler.ts — the day-stepping
 * scheduler wired to the system-registry DAG (P04 wave 4, KRN#scheduler
 * "execution contract of the daily step" — mechanism KRN, clock TIM,
 * AUTO-052; groundwork for P06/TIM).
 *
 * The daily step, in the frozen order (KRN#registration daily-step table):
 *   1. apply today's due commands through the ONE command bus — order
 *      (scheduledDay, priority, commandId), the bus's own frozen triple;
 *      commands run OUTSIDE the store tick bracket (their apply hooks may
 *      append rows; growth is only refused INSIDE a tick);
 *   2. run every system due on the day, in the registry's topological
 *      order (writer → reader edges, stable name tie-break — the order is
 *      a pure function of the declared set). The whole systems phase is
 *      one SoA tick bracket: beginTick() before the first system, endTick()
 *      after the last — store growth mid-phase throws E-SOA-TICK-GROW;
 *   3. day-end invariant checks (their own frozen (cadence rank, id) order
 *      inside the invariant registry);
 *   4. on a hash day (stateHashCadenceDays) compute the state hash over
 *      the store register — the caller's declared register order — and
 *      publish it through the fault envelope.
 *
 * Fault isolation (E-FAULT, the fault envelope): every system callback
 * runs inside runStep(work, commit) — commit (the "system completed"
 * bookkeeping) only runs when the callback returned normally. A fault
 * cancels the step, the envelope HALTS, no further system runs, the
 * day-end checks and the hash publish are skipped, and the last published
 * hash is preserved verbatim. Recovery is the reload path (resetWithHash
 * after loading the last save) — until the double-buffered store layer
 * lands (AUTO-052 full form), the in-memory day is simply incomplete and
 * the authoritative answer is "reload the last save", exactly the E-FAULT
 * handling path of the error taxonomy.
 *
 * Per-system PRNG: each system draws from its OWN persistent level-1
 * stream (createSystemStream(masterSeed, systemCode)) — created lazily on
 * first run, point-lookup afterwards, never re-derived mid-campaign. The
 * exact stream set is serialisable through the kernel serde hooks
 * (krn/prng/streams) so a save carries the streams mid-block.
 *
 * Determinism: no clocks, no randomness, no unordered-container iteration
 * (the callback and stream tables are point-lookup Maps; every ordered
 * walk comes from registry arrays).
 */

import { CommandBus } from "../commands/bus.ts";
import type { CommandResult } from "../commands/results.ts";
import { FaultEnvelope, CorruptInputError, InternalFaultError } from "../errors/taxonomy.ts";
import { isHashDay, computeStateHash } from "../hash/stateHash.ts";
import { InvariantRegistry } from "../invariants/registry.ts";
import type { ViolationRecord } from "../invariants/registry.ts";
import { EntityStore } from "../registry.ts";
import { createSystemStream, PhiloxStream } from "../streams.ts";
import type { KernelTunables } from "../tunables.ts";
import { SystemRegistry } from "./registry.ts";
import type { SystemCadence } from "./registry.ts";
import type { PrngStreamEntry } from "../serde.ts";

/** Read-only context one system callback receives on its due day. */
export interface SchedulerSystemContext {
  /** The simulation day being stepped (>= 1 for system runs). */
  readonly day: number;
  /** The registered name of the running system. */
  readonly systemName: string;
  /** The cadence the system was registered with. */
  readonly cadence: SystemCadence;
  /** The system's PERSISTENT level-1 PRNG stream (never re-derived). */
  readonly stream: PhiloxStream;
  /** Point lookup of one store from the register by typeCode. */
  readonly store: (typeCode: string) => EntityStore;
}

/** A system callback: pure-in-shape work against the context (no clocks). */
export type SystemCallback = (ctx: SchedulerSystemContext) => void;

/** One day's execution report (the diagnostics-log input of the step). */
export interface DayRunReport {
  readonly day: number;
  /** One result per due command (applyDue order — the frozen triple). */
  readonly commandResults: readonly CommandResult[];
  /** Systems whose step COMMITTED, in execution (topological) order. */
  readonly executedSystems: readonly string[];
  /** True when a system faulted and the envelope halted. */
  readonly halted: boolean;
  /** The system that faulted (null when the day completed). */
  readonly faultedSystem: string | null;
  /** Day-end invariant violations (empty when halted before day-end). */
  readonly invariantViolations: readonly ViolationRecord[];
  /** The state hash computed on a hash day (null otherwise and when halted). */
  readonly stateHash: string | null;
}

/** Constructor dependencies — every collaborator is injected (no service locator). */
export interface SchedulerDeps {
  readonly registry: SystemRegistry;
  readonly bus: CommandBus;
  readonly envelope: FaultEnvelope;
  readonly invariants: InvariantRegistry;
  /** The store register — the caller keeps this order STABLE (hash input order). */
  readonly stores: readonly EntityStore[];
  /** The campaign master seed (PRNG derivation + hash header). */
  readonly masterSeed: bigint;
  readonly tunables: KernelTunables;
  /** Hash header fields owned by the orchestrator (buildId + schemaVersion). */
  readonly hashHeader: { readonly buildId: string; readonly schemaVersion: number };
}

export interface RunDayOptions {
  /** Halt on S2 invariant violations too (debug builds); default false. */
  readonly haltOnS2?: boolean;
}

/**
 * The day-stepping scheduler. One instance owns the per-system stream
 * table and the monotonic day cursor for its simulation; runDay() is the
 * ONLY entry (one call per simulation day, strictly increasing).
 */
export class KernelScheduler {
  private readonly deps: SchedulerDeps;
  /** Point-lookup callback table (name → work). Never iterated. */
  private readonly callbacks = new Map<string, SystemCallback>();
  /** Point-lookup persistent stream table (name → stream). Never iterated. */
  private readonly streams = new Map<string, PhiloxStream>();
  private lastDay = -1;

  constructor(deps: SchedulerDeps) {
    this.deps = deps;
  }

  /** Wire the callback of a REGISTERED system (an unknown name rejects). */
  registerSystemCallback(name: string, callback: SystemCallback): void {
    if (!this.deps.registry.has(name)) {
      throw new CorruptInputError("E-SCHED-UNKNOWN", `cannot wire callback for "${name}" — no such system in the registry (register the system first)`);
    }
    if (this.callbacks.has(name)) {
      throw new CorruptInputError("E-SCHED-DUP", `callback for system "${name}" is already wired`);
    }
    if (typeof callback !== "function") {
      throw new CorruptInputError("E-SCHED-CALLBACK", `callback for "${name}" must be a function, got ${typeof callback}`);
    }
    this.callbacks.set(name, callback);
  }

  /** The persistent level-1 stream of a registered system (created lazily). */
  streamOf(name: string): PhiloxStream {
    const existing = this.streams.get(name);
    if (existing !== undefined) return existing;
    if (!this.deps.registry.has(name)) {
      throw new CorruptInputError("E-SCHED-UNKNOWN", `no system named ${JSON.stringify(name)} is registered`);
    }
    // the systemCode is the level-1 stream key (KRN#PRNG) — cadenceOf/lookup
    // validate the name; the code is read back through the registry's own
    // registration packet
    const code = systemCodeOf(this.deps.registry, name);
    const stream = createSystemStream(this.deps.masterSeed, code).stream;
    this.streams.set(name, stream);
    return stream;
  }

  /**
   * The live stream set in the registry's topological order — the exact
   * input of the krn/prng/streams serde section (save path).
   */
  streamsSnapshot(): PrngStreamEntry[] {
    const out: PrngStreamEntry[] = [];
    const order = this.deps.registry.topologicalOrder();
    for (let i = 0; i < order.length; i++) {
      const name = order[i] as string;
      const stream = this.streams.get(name);
      if (stream !== undefined) {
        out.push({ systemCode: systemCodeOf(this.deps.registry, name), state: stream.getState() });
      }
    }
    return out;
  }

  /** The last day run (−1 before the first runDay). */
  get lastRunDay(): number {
    return this.lastDay;
  }

  /**
   * Step one simulation day. Days are strictly increasing (one runDay per
   * day; the journal's day cursor and the hash cadence both rely on it).
   */
  runDay(day: number, options: RunDayOptions = {}): DayRunReport {
    if (!Number.isInteger(day) || day < 0) {
      throw new InternalFaultError("E-SCHED-DAY", `runDay needs a non-negative integer day, got ${String(day)}`);
    }
    if (day <= this.lastDay) {
      throw new InternalFaultError("E-SCHED-DAY", `days must strictly increase (got ${day} after ${this.lastDay}) — one runDay per simulation day`);
    }
    if (this.deps.envelope.isHalted) {
      throw new InternalFaultError("E-FAULT-HALTED", "runDay refused: the kernel is halted after an internal fault — reload the last save (resetWithHash) before stepping again");
    }
    this.lastDay = day;

    // 1 — today's due commands (outside the tick bracket; apply hooks may grow stores)
    const commandResults = this.deps.bus.applyDue(day);

    // 2 — due systems in topological order, inside ONE tick bracket
    const due = this.deps.registry.systemsDueOn(day);
    const executed: string[] = [];
    let halted = false;
    let faultedSystem: string | null = null;
    for (let i = 0; i < this.deps.stores.length; i++) {
      (this.deps.stores[i] as EntityStore).beginTick();
    }
    try {
      for (let i = 0; i < due.length; i++) {
        const name = due[i] as string;
        const callback = this.callbacks.get(name);
        if (callback === undefined) {
          throw new CorruptInputError("E-SCHED-CALLBACK", `system "${name}" is due on day ${day} but has no wired callback (registration/wiring defect)`);
        }
        const ctx: SchedulerSystemContext = {
          day,
          systemName: name,
          cadence: this.deps.registry.cadenceOf(name),
          stream: this.streamOf(name),
          store: (typeCode: string): EntityStore => storeByTypeCode(this.deps.stores, typeCode),
        };
        const outcome = this.deps.envelope.runStep(
          () => callback(ctx),
          () => {
            executed.push(name); // committed work only (the fault envelope contract)
          },
        );
        if (!outcome.committed) {
          halted = true;
          faultedSystem = name;
          break; // no further systems, no day-end, no publish (E-FAULT path)
        }
      }
    } finally {
      for (let i = 0; i < this.deps.stores.length; i++) {
        (this.deps.stores[i] as EntityStore).endTick();
      }
    }

    if (halted) {
      return { day, commandResults, executedSystems: executed, halted: true, faultedSystem, invariantViolations: [], stateHash: null };
    }

    // 3 — day-end invariant checks (their own frozen order inside the registry)
    const invariantViolations = [...this.deps.invariants.runDayEnd(day, { haltOnS2: options.haltOnS2 === true })];

    // 4 — hash day: compute over the register (caller's stable order) and publish
    let stateHash: string | null = null;
    if (isHashDay(day, this.deps.tunables)) {
      stateHash = computeStateHash(this.deps.stores, {
        buildId: this.deps.hashHeader.buildId,
        schemaVersion: this.deps.hashHeader.schemaVersion,
        seed: Number(this.deps.masterSeed & 0xffff_ffffn), // low u32 — the header's seed field (proposed, locked by tests)
        day,
      });
      this.deps.envelope.publish(stateHash);
    }

    return { day, commandResults, executedSystems: executed, halted: false, faultedSystem: null, invariantViolations, stateHash };
  }
}

/** The registration packet's systemCode of a registered system name. */
function systemCodeOf(registry: SystemRegistry, name: string): string {
  return registry.systemCodeOf(name);
}

/** Point lookup of a store by typeCode (linear scan over the register array). */
function storeByTypeCode(stores: readonly EntityStore[], typeCode: string): EntityStore {
  for (let i = 0; i < stores.length; i++) {
    const store = stores[i] as EntityStore;
    if (store.store.typeCode === typeCode) return store;
  }
  throw new CorruptInputError("E-SCHED-STORE", `no store "${typeCode}" in the register (stores: ${stores.map((s) => s.store.typeCode).join(", ")})`);
}
