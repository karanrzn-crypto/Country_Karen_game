/**
 * packages/sim-core/src/ai/save/serialize.ts — the AI-state serialization
 * surface through the save contract (WBS-034032, AIC#State + AIC
 * Dependencies; AUTO-049/050/056).
 *
 * WHAT THIS IS: the AI package's own encode/decode core — the AiState
 * aggregate (the six tables: actors, goals, plans, memory, traces,
 * pressure sources), the per-table column image (gather: ascending ids +
 * column-major values — the exact shape the SoA chunk body wants) and
 * the rebuild (a verified image replayed through insertRestored with
 * EVERY row revalidated at the save's day — a corrupted row rejects at
 * the boundary, never a partial application).
 *
 * WHAT THIS IS NOT: the byte framing. The frozen P04 import direction
 * (AIC Dependencies: "بستهٔ ai فقط از kernel و knowledge import می‌کند")
 * keeps the ai package off the save internals, so the SoA chunk framing
 * (the u32 version prefix + serializeSoaChunk) and the SaveRegistry
 * registration live in the SAV composition layer —
 * src/save/domains/aic.ts — exactly the KNW template (WBS-035017, "the
 * pattern for every later domain chunk"). The honest note on the WBS
 * file path (ai/save/serialize.ts): the module EXISTS at that path and
 * owns encode/decode; the registry wiring is the composition layer's
 * half of the same task.
 *
 * DECODE ORDER: goals, plans, memory, traces and pressure sources
 * rebuild BEFORE actors so the actor revalidation's reference resolvers
 * (goalExists/traceExists) read the already-rebuilt tables. RECORD-level
 * schemas revalidate on load; the CROSS-TABLE invariants (WBS-034034)
 * are the day-end checkers' job and are deliberately NOT re-run on load
 * — a host that saves mid-pass (a temporarily inconsistent state, e.g.
 * an actor whose goal pointer updates on the next tick) must still be
 * able to load its own save.
 *
 * Versioning: AIC_STATE_SCHEMA_VERSION stamps the payload layout of all
 * six chunks (the "serializer contract version recorded as 1" anchor of
 * WBS-034035); a caller that needs a different version is a load-time
 * break, never a silent reinterpretation.
 *
 * Determinism: the gather is a pure function of the state (ascending id
 * order — two saves of the same state are byte-identical, AUTO-050); no
 * clocks, no randomness.
 */

import {
  ActorTable,
  PressureSourceTable,
} from "../schema/actor.ts";
import type {
  ActorRecord,
  ActorReferenceContext,
  PressureSourceRecord,
} from "../schema/actor.ts";
import { GoalTable, PlanTable } from "../schema/goal.ts";
import type { GoalRecord, PlanRecord } from "../schema/goal.ts";
import { MemoryLedgerTable } from "../schema/memory.ts";
import type { MemoryEntryRecord } from "../schema/memory.ts";
import { TraceTable } from "../schema/trace.ts";
import type { DecisionTraceRecord, TraceAlternative } from "../schema/trace.ts";

/** The AI-state serializer contract version (the WBS-034035 anchor stamp). */
export const AIC_STATE_SCHEMA_VERSION = 1;

/** The per-table image: ascending ids + column-major values. */
export interface AiTableImage {
  /** Ascending stable ids (Uint32Array from gather(), number[] from the SoA parse). */
  readonly ids: Uint32Array | readonly number[];
  /** values[c][j] = column c's value of the j-th live row. */
  readonly values: readonly ArrayLike<number>[];
}

/** Pre-built tables for the aggregate's swap-in constructor (decode path). */
export interface AiStateTablesInput {
  readonly actors: ActorTable;
  readonly goals: GoalTable;
  readonly plans: PlanTable;
  readonly memory: MemoryLedgerTable;
  readonly traces: TraceTable;
  readonly pressureSources: PressureSourceTable;
}

/**
 * The AI state aggregate: the six tables plus the day the state is read
 * at. This is the P04 persistent AI state — everything else (difficulty
 * coefficients, commitments, PRNG streams, stagger buckets) is owned by
 * its own system and is EXCLUDED (see actor.ts's header).
 */
export class AiState implements AiStateTablesInput {
  readonly actors: ActorTable;
  readonly goals: GoalTable;
  readonly plans: PlanTable;
  readonly memory: MemoryLedgerTable;
  readonly traces: TraceTable;
  readonly pressureSources: PressureSourceTable;

  /** The actor-record validation context over THIS state's own tables. */
  readonly referenceContext: ActorReferenceContext;

  constructor(options: {
    /** Fresh-allocation size hint (ignored when tables is supplied). */
    readonly initialCapacity?: number;
    /** Pre-built tables (the decode path swaps a complete set in). */
    readonly tables?: AiStateTablesInput;
  } = {}) {
    if (options.tables !== undefined) {
      this.actors = options.tables.actors;
      this.goals = options.tables.goals;
      this.plans = options.tables.plans;
      this.memory = options.tables.memory;
      this.traces = options.tables.traces;
      this.pressureSources = options.tables.pressureSources;
    } else {
      const capacity = options.initialCapacity ?? 64;
      this.actors = new ActorTable(capacity);
      this.goals = new GoalTable(capacity);
      this.plans = new PlanTable(capacity * 2);
      this.memory = new MemoryLedgerTable(capacity * 4);
      this.traces = new TraceTable(capacity * 2);
      this.pressureSources = new PressureSourceTable(capacity * 2);
    }
    // the resolvers read the CURRENT table fields at call time, so the
    // decode path's swapped-in tables serve them too
    this.referenceContext = {
      goalExists: (goalId: number): boolean => this.goals.has(goalId),
      traceExists: (traceId: number): boolean => this.traces.has(traceId),
    };
  }

  /**
   * Gather the full state image (each table in ascending id order). The
   * image is a pure function of the state — two gathers of the same
   * state are identical.
   */
  encode(): {
    readonly goals: AiTableImage;
    readonly plans: AiTableImage;
    readonly memory: AiTableImage;
    readonly traces: AiTableImage;
    readonly pressureSources: AiTableImage;
    readonly actors: AiTableImage;
  } {
    return {
      goals: this.goals.gather(),
      plans: this.plans.gather(),
      memory: this.memory.gather(),
      traces: this.traces.gather(),
      pressureSources: this.pressureSources.gather(),
      actors: this.actors.gather(),
    };
  }

  /** Factory-fresh reset of every table (the reconstruct entry's first half). */
  clearAll(): void {
    this.goals.clearAll();
    this.plans.clearAll();
    this.memory.clearAll();
    this.traces.clearAll();
    this.pressureSources.clearAll();
    this.actors.clearAll();
  }
}

/** The full AI-state image (one image per table, dependency-ordered rebuild). */
export type AicStateImage = ReturnType<AiState["encode"]>;

/** Read one image value (column c, row j) as a number. */
function at(image: AiTableImage, c: number, j: number): number {
  return (image.values[c] as ArrayLike<number>)[j] as number;
}

/** The number of rows an image declares (its id count). */
export function imageRowCount(image: AiTableImage): number {
  return image.ids.length;
}

/** Rebuild ONE goals table from a verified image: every row revalidates
 * at the save's day under its ORIGINAL id (ascending order). Returns a
 * FRESH table — the host swaps it in.
 */
export function rebuildGoalTable(image: AiTableImage, asOfDay: number): GoalTable {
  const table = new GoalTable(Math.max(8, image.ids.length));
  for (let j = 0; j < image.ids.length; j++) {
    const record: GoalRecord = {
      actorId: at(image, 0, j),
      typeCode: at(image, 1, j),
      statusCode: at(image, 2, j),
      fromDay: at(image, 3, j),
      toDay: at(image, 4, j),
      reasonCode: at(image, 5, j),
      traceRef: at(image, 6, j),
    };
    table.insertRestored(image.ids[j] as number, record, asOfDay);
  }
  return table;
}

/** Rebuild ONE plans table from a verified image (revalidated per row). */
export function rebuildPlanTable(image: AiTableImage): PlanTable {
  const table = new PlanTable(Math.max(8, image.ids.length));
  for (let j = 0; j < image.ids.length; j++) {
    const record: PlanRecord = {
      goalId: at(image, 0, j),
      statusCode: at(image, 1, j),
      isFallback: at(image, 2, j),
      expectedCost: at(image, 3, j),
      confidence: at(image, 4, j),
      rejectionReasonCode: at(image, 5, j),
    };
    table.insertRestored(image.ids[j] as number, record);
  }
  return table;
}

/** Rebuild ONE memory ledger from a verified image (revalidated per row). */
export function rebuildMemoryLedger(image: AiTableImage, asOfDay: number): MemoryLedgerTable {
  const table = new MemoryLedgerTable(Math.max(8, image.ids.length));
  for (let j = 0; j < image.ids.length; j++) {
    const record: MemoryEntryRecord = {
      actorId: at(image, 0, j),
      counterpartyRef: at(image, 1, j),
      typeCode: at(image, 2, j),
      severity: at(image, 3, j),
      strategicRelevance: at(image, 4, j),
      day: at(image, 5, j),
      eventId: at(image, 6, j),
    };
    table.insertRestored(image.ids[j] as number, record, asOfDay);
  }
  return table;
}

/** Rebuild ONE trace table from a verified image (revalidated per row). */
export function rebuildTraceTable(image: AiTableImage): TraceTable {
  const table = new TraceTable(Math.max(8, image.ids.length));
  for (let j = 0; j < image.ids.length; j++) {
    const alternatives: TraceAlternative[] = [];
    for (let s = 0; s < 4; s++) {
      const base = 9 + s * 3;
      const key = at(image, base, j);
      if (key === 0) continue; // unused fixed slot (padding)
      alternatives.push({
        key,
        rejected: at(image, base + 1, j) === 1,
        reasonCode: at(image, base + 2, j),
      });
    }
    const record: DecisionTraceRecord = {
      actorId: at(image, 0, j),
      layerCode: at(image, 1, j),
      factors: [
        { key: at(image, 2, j), contribution: at(image, 3, j) },
        { key: at(image, 4, j), contribution: at(image, 5, j) },
        { key: at(image, 6, j), contribution: at(image, 7, j) },
      ],
      remainder: at(image, 8, j),
      alternatives,
    };
    table.insertRestored(image.ids[j] as number, record);
  }
  return table;
}

/** Rebuild ONE pressure-source table from a verified image (revalidated per row). */
export function rebuildPressureSourceTable(image: AiTableImage, asOfDay: number): PressureSourceTable {
  const table = new PressureSourceTable(Math.max(8, image.ids.length));
  for (let j = 0; j < image.ids.length; j++) {
    const record: PressureSourceRecord = {
      actorId: at(image, 0, j),
      eventId: at(image, 1, j),
      channelCode: at(image, 2, j),
      delta: at(image, 3, j),
      day: at(image, 4, j),
    };
    table.insertRestored(image.ids[j] as number, record, asOfDay);
  }
  return table;
}

/**
 * Rebuild ONE actors table from a verified image — the caller supplies
 * the reference resolvers, so the SAV wiring can validate against the
 * LIVE (already-reconstructed) goal and trace tables (the chunks load
 * in registration order: goals and traces land before actors).
 */
export function rebuildActorTable(image: AiTableImage, ctx: ActorReferenceContext): ActorTable {
  const table = new ActorTable(Math.max(8, image.ids.length));
  for (let j = 0; j < image.ids.length; j++) {
    const record: ActorRecord = {
      countryRef: at(image, 0, j),
      controlCode: at(image, 1, j),
      statusCode: at(image, 2, j),
      activeGoalId: at(image, 3, j),
      cooldownUntilDay: at(image, 4, j),
      nextStrategicDay: at(image, 5, j),
      nextTacticalDay: at(image, 6, j),
      pathologyFlags: at(image, 7, j),
      lastTraceRef: at(image, 8, j),
      personality: [
        at(image, 9, j), at(image, 10, j), at(image, 11, j),
        at(image, 12, j), at(image, 13, j), at(image, 14, j),
        at(image, 15, j),
      ],
      learningAccumulator: [
        at(image, 16, j), at(image, 17, j), at(image, 18, j),
        at(image, 19, j), at(image, 20, j), at(image, 21, j),
        at(image, 22, j),
      ],
      pressure: [
        at(image, 23, j), at(image, 24, j),
        at(image, 25, j), at(image, 26, j),
      ],
    };
    table.insertRestored(image.ids[j] as number, record, ctx);
  }
  return table;
}

/**
 * Rebuild the FULL AI state from a verified image in dependency order
 * (goals, plans, memory, traces, pressure sources, then actors — the
 * actors' reference resolvers read the already-rebuilt goal and trace
 * tables). Every row revalidates at the save's day; any rejection is a
 * typed boundary error and NOTHING is partially applied (the aggregate
 * is assembled from complete tables only — the caller never sees a
 * half-decoded AiState).
 */
export function decodeAicState(image: AicStateImage, asOfDay: number): AiState {
  const goals = rebuildGoalTable(image.goals, asOfDay);
  const plans = rebuildPlanTable(image.plans);
  const memory = rebuildMemoryLedger(image.memory, asOfDay);
  const traces = rebuildTraceTable(image.traces);
  const pressureSources = rebuildPressureSourceTable(image.pressureSources, asOfDay);
  // the actors' reference resolvers read the ALREADY-REBUILT tables
  // (dependency order: goals and traces land before actors)
  const rebuildContext: ActorReferenceContext = {
    goalExists: (goalId: number): boolean => goals.has(goalId),
    traceExists: (traceId: number): boolean => traces.has(traceId),
  };
  const actors = rebuildActorTable(image.actors, rebuildContext);
  return new AiState({ tables: { actors, goals, plans, memory, traces, pressureSources } });
}
