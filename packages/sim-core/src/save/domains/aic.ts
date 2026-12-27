/**
 * packages/sim-core/src/save/domains/aic.ts — the SAV-side wiring of the
 * AI state's six save chunks (WBS-034032, SAV#registry execution
 * appendix, AUTO-056; owner SAV/architect + AIC/schema).
 *
 * The ai package imports ONLY from the kernel (the frozen P04 import
 * direction, AIC spec Dependencies) — so the chunk wiring lives HERE, in
 * the SAV composition layer, exactly like the KNW domain chunk
 * (save/domains/knw.ts, "the template for every later domain chunk").
 * The ai side of the same task is ai/save/serialize.ts (the encode/
 * decode core + the column layouts); this module adds the three SAV-only
 * pieces per table:
 *
 *   1. the u32 DOMAIN layout version prefix (AIC_STATE_SCHEMA_VERSION)
 *      before the generic SoA body — the domain migrates its layout
 *      independently of the SoA FORMAT version (the container's stamp
 *      check reads this prefix);
 *   2. the SoaColumnDecl mapping of the ai column declarations (the ai
 *      side keeps its own kind strings so it never imports save types);
 *   3. the registration on the SaveRegistry — all 6 mandatory fields +
 *      the execution appendix (serialize / reconstruct / soaLayout /
 *      checksumScope / migrate).
 *
 * The six chunks, registered in LOAD ORDER (goals and traces land before
 * actors so the actor rows' reference resolvers see the reconstructed
 * tables):
 *
 *   AIC/goals              (owner AIC/ai/schema/goal,    7 columns)
 *   AIC/plans              (owner AIC/ai/schema/goal,    6 columns)
 *   AIC/memory             (owner AIC/ai/schema/memory,  7 columns)
 *   AIC/traces             (owner AIC/ai/schema/trace,  21 columns)
 *   AIC/pressure-sources   (owner AIC/ai/schema/actor,   5 columns)
 *   AIC/actors             (owner AIC/ai/schema/actor,  27 columns)
 *
 * reconstruct is the two-phase sink contract (WBS-004025): phase 1
 * rebuilds a FRESH table from the payload — every row revalidated at the
 * save's day, ids preserved, any rejection leaves the live state
 * untouched; phase 2 (only after full verification) clears the live
 * table and replays the verified rows in place. Two saves of the same
 * state are byte-identical files (the gather order is the tables'
 * ascending id order — AUTO-050).
 *
 * Determinism: no clocks, no randomness; the reconstruct is a pure
 * replay of the verified payload.
 */

import { serializeSoaChunk, deserializeSoaChunk } from "../soa.ts";
import type { SoaColumnDecl } from "../soa.ts";
import type { SaveRegistry } from "../registry.ts";
import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import {
  AIC_STATE_SCHEMA_VERSION,
  rebuildGoalTable,
  rebuildPlanTable,
  rebuildMemoryLedger,
  rebuildTraceTable,
  rebuildPressureSourceTable,
  rebuildActorTable,
} from "../../ai/save/serialize.ts";
import type { AiState, AiTableImage } from "../../ai/save/serialize.ts";
import { GOAL_TABLE_COLUMNS, PLAN_TABLE_COLUMNS } from "../../ai/schema/goal.ts";
import { MEMORY_TABLE_COLUMNS } from "../../ai/schema/memory.ts";
import { TRACE_TABLE_COLUMNS } from "../../ai/schema/trace.ts";
import { ACTOR_TABLE_COLUMNS, PRESSURE_SOURCE_TABLE_COLUMNS } from "../../ai/schema/actor.ts";
import type { AiColumnKind } from "../../ai/schema/tables.ts";

/** The six chunk ids (the registry's unique keys, AIC's own namespace). */
export const AIC_GOALS_CHUNK_ID = "AIC/goals";
export const AIC_PLANS_CHUNK_ID = "AIC/plans";
export const AIC_MEMORY_CHUNK_ID = "AIC/memory";
export const AIC_TRACES_CHUNK_ID = "AIC/traces";
export const AIC_PRESSURE_SOURCES_CHUNK_ID = "AIC/pressure-sources";
export const AIC_ACTORS_CHUNK_ID = "AIC/actors";

/** Map the ai column declarations onto the save layer's SoaColumnDecl. */
function toSoaColumns(
  columns: readonly { readonly name: string; readonly kind: AiColumnKind }[],
): SoaColumnDecl[] {
  return columns.map((c) => ({ name: c.name, kind: c.kind as SoaColumnDecl["kind"] }));
}

const GOALS_COLUMNS = toSoaColumns(GOAL_TABLE_COLUMNS);
const PLANS_COLUMNS = toSoaColumns(PLAN_TABLE_COLUMNS);
const MEMORY_COLUMNS = toSoaColumns(MEMORY_TABLE_COLUMNS);
const TRACES_COLUMNS = toSoaColumns(TRACE_TABLE_COLUMNS);
const PRESSURE_SOURCE_COLUMNS = toSoaColumns(PRESSURE_SOURCE_TABLE_COLUMNS);
const ACTORS_COLUMNS = toSoaColumns(ACTOR_TABLE_COLUMNS);

/** Frame one table image into a chunk payload: version prefix + SoA body. */
function frameChunkPayload(image: AiTableImage, columns: SoaColumnDecl[]): Uint8Array {
  const body = serializeSoaChunk({ columns, ids: image.ids, values: image.values });
  const payload = new Uint8Array(4 + body.length);
  new DataView(payload.buffer, payload.byteOffset, payload.byteLength).setUint32(
    0,
    AIC_STATE_SCHEMA_VERSION,
    true,
  );
  payload.set(body, 4);
  return payload;
}

/** Strip + check the version prefix, then parse the SoA body against the DECLARED layout. */
function unframeChunkPayload(
  payload: Uint8Array,
  columns: SoaColumnDecl[],
  chunkId: string,
): AiTableImage {
  if (payload.length < 4) {
    throw new CorruptInputError(
      "ERR_TRUNCATED",
      `${chunkId} payload ends inside its version stamp`,
    );
  }
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const stamp = view.getUint32(0, true);
  if (stamp !== AIC_STATE_SCHEMA_VERSION) {
    throw new CorruptInputError(
      "ERR_CHUNK_STAMP",
      `${chunkId} payload stamps schemaVersion ${stamp} but this build reads version ${AIC_STATE_SCHEMA_VERSION} — migrate first (SAV owns the chain)`,
    );
  }
  return deserializeSoaChunk(payload.subarray(4), { columns });
}

/** The v1 identity-migrator refusal (the chain runner owns future steps). */
function noMigrator(chunkId: string): (data: Uint8Array, fromVersion: number) => Uint8Array {
  return (_data: Uint8Array, fromVersion: number): Uint8Array => {
    throw new CorruptInputError(
      "ERR_SAVE_TOO_OLD",
      `no ${chunkId} migrator is registered for version ${fromVersion} (v1 is the first layout)`,
    );
  };
}

/** The wiring the AIC chunk registration needs. */
export interface AicChunkWiring {
  /** The live AI state (serialize reads it; reconstruct swaps its tables in place). */
  readonly state: AiState;
  /** The current game day (the reconstruct revalidation basis). */
  readonly currentDay: () => number;
}

/**
 * Register all six AIC chunks on a save registry — one call, six
 * registrations in the load order (goals, plans, memory, traces,
 * pressure sources, actors). Returns the registry-allocated numeric ids.
 */
export function registerAicChunks(
  registry: SaveRegistry,
  wiring: AicChunkWiring,
): {
  readonly goalsChunkId: number;
  readonly plansChunkId: number;
  readonly memoryChunkId: number;
  readonly tracesChunkId: number;
  readonly pressureSourcesChunkId: number;
  readonly actorsChunkId: number;
} {
  const day = wiring.currentDay;
  const state = wiring.state;

  const goals = registry.register({
    domainCode: "AIC",
    chunkId: AIC_GOALS_CHUNK_ID,
    schemaVersion: AIC_STATE_SCHEMA_VERSION,
    owner: "AIC/ai/schema/goal",
    migrate: noMigrator(AIC_GOALS_CHUNK_ID),
    checksumScope: "uncompressed-payload",
    serialize: () => frameChunkPayload(state.goals.gather(), GOALS_COLUMNS),
    reconstruct: (payload: Uint8Array): void => {
      const image = unframeChunkPayload(payload, GOALS_COLUMNS, AIC_GOALS_CHUNK_ID);
      const rebuilt = rebuildGoalTable(image, day()); // phase 1: full validation
      state.goals.clearAll(); // phase 2: swap (only after verification)
      const ids = rebuilt.liveGoalIds();
      for (let i = 0; i < ids.length; i++) {
        const row = rebuilt.goalAt(ids[i] as number);
        if (row === undefined) continue;
        state.goals.insertRestored(ids[i] as number, row, day());
      }
    },
    soaLayout: GOALS_COLUMNS,
  });

  const plans = registry.register({
    domainCode: "AIC",
    chunkId: AIC_PLANS_CHUNK_ID,
    schemaVersion: AIC_STATE_SCHEMA_VERSION,
    owner: "AIC/ai/schema/goal",
    migrate: noMigrator(AIC_PLANS_CHUNK_ID),
    checksumScope: "uncompressed-payload",
    serialize: () => frameChunkPayload(state.plans.gather(), PLANS_COLUMNS),
    reconstruct: (payload: Uint8Array): void => {
      const image = unframeChunkPayload(payload, PLANS_COLUMNS, AIC_PLANS_CHUNK_ID);
      const rebuilt = rebuildPlanTable(image);
      state.plans.clearAll();
      const ids = rebuilt.livePlanIds();
      for (let i = 0; i < ids.length; i++) {
        const row = rebuilt.planAt(ids[i] as number);
        if (row === undefined) continue;
        state.plans.insertRestored(ids[i] as number, row);
      }
    },
    soaLayout: PLANS_COLUMNS,
  });

  const memory = registry.register({
    domainCode: "AIC",
    chunkId: AIC_MEMORY_CHUNK_ID,
    schemaVersion: AIC_STATE_SCHEMA_VERSION,
    owner: "AIC/ai/schema/memory",
    migrate: noMigrator(AIC_MEMORY_CHUNK_ID),
    checksumScope: "uncompressed-payload",
    serialize: () => frameChunkPayload(state.memory.gather(), MEMORY_COLUMNS),
    reconstruct: (payload: Uint8Array): void => {
      const image = unframeChunkPayload(payload, MEMORY_COLUMNS, AIC_MEMORY_CHUNK_ID);
      const rebuilt = rebuildMemoryLedger(image, day());
      state.memory.clearAll();
      const ids = rebuilt.liveEntryIds();
      for (let i = 0; i < ids.length; i++) {
        const row = rebuilt.entryAt(ids[i] as number);
        if (row === undefined) continue;
        state.memory.insertRestored(ids[i] as number, row, day());
      }
    },
    soaLayout: MEMORY_COLUMNS,
  });

  const traces = registry.register({
    domainCode: "AIC",
    chunkId: AIC_TRACES_CHUNK_ID,
    schemaVersion: AIC_STATE_SCHEMA_VERSION,
    owner: "AIC/ai/schema/trace",
    migrate: noMigrator(AIC_TRACES_CHUNK_ID),
    checksumScope: "uncompressed-payload",
    serialize: () => frameChunkPayload(state.traces.gather(), TRACES_COLUMNS),
    reconstruct: (payload: Uint8Array): void => {
      const image = unframeChunkPayload(payload, TRACES_COLUMNS, AIC_TRACES_CHUNK_ID);
      const rebuilt = rebuildTraceTable(image);
      state.traces.clearAll();
      const ids = rebuilt.liveDecisionIds();
      for (let i = 0; i < ids.length; i++) {
        const row = rebuilt.traceAt(ids[i] as number);
        if (row === undefined) continue;
        state.traces.insertRestored(ids[i] as number, row);
      }
    },
    soaLayout: TRACES_COLUMNS,
  });

  const pressureSources = registry.register({
    domainCode: "AIC",
    chunkId: AIC_PRESSURE_SOURCES_CHUNK_ID,
    schemaVersion: AIC_STATE_SCHEMA_VERSION,
    owner: "AIC/ai/schema/actor",
    migrate: noMigrator(AIC_PRESSURE_SOURCES_CHUNK_ID),
    checksumScope: "uncompressed-payload",
    serialize: () => frameChunkPayload(state.pressureSources.gather(), PRESSURE_SOURCE_COLUMNS),
    reconstruct: (payload: Uint8Array): void => {
      const image = unframeChunkPayload(payload, PRESSURE_SOURCE_COLUMNS, AIC_PRESSURE_SOURCES_CHUNK_ID);
      const rebuilt = rebuildPressureSourceTable(image, day());
      state.pressureSources.clearAll();
      const ids = rebuilt.liveSourceIds();
      for (let i = 0; i < ids.length; i++) {
        const row = rebuilt.sourceAt(ids[i] as number);
        if (row === undefined) continue;
        state.pressureSources.insertRestored(ids[i] as number, row, day());
      }
    },
    soaLayout: PRESSURE_SOURCE_COLUMNS,
  });

  const actors = registry.register({
    domainCode: "AIC",
    chunkId: AIC_ACTORS_CHUNK_ID,
    schemaVersion: AIC_STATE_SCHEMA_VERSION,
    owner: "AIC/ai/schema/actor",
    migrate: noMigrator(AIC_ACTORS_CHUNK_ID),
    checksumScope: "uncompressed-payload",
    serialize: () => frameChunkPayload(state.actors.gather(), ACTORS_COLUMNS),
    reconstruct: (payload: Uint8Array): void => {
      const image = unframeChunkPayload(payload, ACTORS_COLUMNS, AIC_ACTORS_CHUNK_ID);
      // the actor rows' reference resolvers read the LIVE goal/trace
      // tables — the load order lands goals and traces before actors
      const liveContext = {
        goalExists: (goalId: number): boolean => state.goals.has(goalId),
        traceExists: (traceId: number): boolean => state.traces.has(traceId),
      };
      const rebuilt = rebuildActorTable(image, liveContext); // phase 1
      state.actors.clearAll(); // phase 2
      const ids = rebuilt.liveActorIds();
      for (let i = 0; i < ids.length; i++) {
        const row = rebuilt.actorAt(ids[i] as number);
        if (row === undefined) continue;
        state.actors.insertRestored(ids[i] as number, row, liveContext);
      }
    },
    soaLayout: ACTORS_COLUMNS,
  });

  return {
    goalsChunkId: goals.numericId,
    plansChunkId: plans.numericId,
    memoryChunkId: memory.numericId,
    tracesChunkId: traces.numericId,
    pressureSourcesChunkId: pressureSources.numericId,
    actorsChunkId: actors.numericId,
  };
}
