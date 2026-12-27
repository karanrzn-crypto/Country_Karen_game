/**
 * @tst-id TC-0076
 * @tst-layer integration
 * @tst-class C-UNIT
 * @tst-evidence IT
 * @tst-requirement WBS-034032
 * @tst-wbs WBS-034032
 * @tst-owner AIC
 * @tst-status active
 *
 * The AI-state serialization hook through the save contract (WBS-034032
 * acceptance):
 *  - all 5 AI state families (actor incl. personality, goal incl. plan,
 *    memory, trace, pressure sources) encode and decode through REAL
 *    SAV chunks — six registrations on a real SaveRegistry, packed into
 *    a real container, read back, reconstructed IN PLACE;
 *  - the chunk contract fields hold (6 mandatory + the execution
 *    appendix: soaLayout, checksumScope, migrate, owner);
 *  - two saves of the same state are byte-identical files;
 *  - duplicate registration rejects (ERR_DUPLICATE_CHUNK_ID);
 *  - corrupted payloads reject at the boundary (wrong stamp, truncation,
 *    semantic corruption) — never a partial application;
 *  - decode of a 1000-actor fixture completes in under 500 ms (proposed,
 *    measured through the test-utils perf hooks — hook.loadTime).
 */
import { describe, expect, it } from "vitest";
import { createPerfHooks, createSeededPrng } from "@farmandeh/test-utils";
import { SaveRegistry } from "../../src/save/registry.ts";
import { packSaveContainer, readSaveContainer } from "../../src/save/container.ts";
import { saveRegistryResolver } from "../../src/save/index.ts";
import {
  AIC_GOALS_CHUNK_ID,
  AIC_PLANS_CHUNK_ID,
  AIC_MEMORY_CHUNK_ID,
  AIC_TRACES_CHUNK_ID,
  AIC_PRESSURE_SOURCES_CHUNK_ID,
  AIC_ACTORS_CHUNK_ID,
  registerAicChunks,
} from "../../src/save/domains/aic.ts";
import { AIC_STATE_SCHEMA_VERSION, AiState } from "../../src/ai/save/serialize.ts";
import type { AiState as AiStateType } from "../../src/ai/save/serialize.ts";
import { PRESSURE_CHANNELS } from "../../src/ai/schema/actor.ts";

const DAY = 900;

/** Build one seeded valid AI state with `actorCount` actors (the TC-0075 rule set). */
function buildState(seed: number, actorCount: number): AiStateType {
  const rng = createSeededPrng(seed);
  const state = new AiState({ initialCapacity: Math.max(8, actorCount) });
  const activeGoalOf: number[] = [];
  for (let i = 0; i < actorCount; i++) {
    const goalId = state.goals.addGoal(
      { actorId: i + 1, typeCode: rng.int(12), statusCode: 0, fromDay: DAY - 60, toDay: -1, reasonCode: 0, traceRef: 0 },
      DAY,
    );
    activeGoalOf.push(goalId);
    state.plans.addPlan({ goalId, statusCode: 0, isFallback: 0, expectedCost: 100 + rng.int(500), confidence: 0.4 + rng.next() * 0.5, rejectionReasonCode: 0 });
    state.plans.addPlan({ goalId, statusCode: 1, isFallback: 0, expectedCost: 200 + rng.int(500), confidence: 0.5 + rng.next() * 0.4, rejectionReasonCode: 0 });
    state.plans.addPlan({ goalId, statusCode: 0, isFallback: 1, expectedCost: 0.5, confidence: 0.99, rejectionReasonCode: 0 });
    if (rng.next() < 0.5) {
      state.memory.addEntry(
        {
          actorId: i + 1,
          counterpartyRef: 100 + rng.int(40),
          typeCode: rng.int(8),
          severity: rng.next(),
          strategicRelevance: rng.next(),
          day: rng.int(DAY + 1),
          eventId: rng.int(1000),
        },
        DAY,
      );
    }
  }
  const traceIds: number[] = [];
  for (let i = 0; i < actorCount; i++) {
    const c1 = 0.1 + rng.next() * 0.3;
    const c2 = c1 * 0.6;
    const c3 = c2 * 0.7;
    traceIds.push(
      state.traces.addTrace({
        actorId: i + 1,
        layerCode: rng.int(5),
        factors: [
          { key: rng.int(10), contribution: c1 },
          { key: rng.int(10), contribution: c2 },
          { key: rng.int(10), contribution: c3 },
        ],
        remainder: rng.next() * (1 - c1 - c2 - c3),
        alternatives: [
          { key: 1 + rng.int(5), rejected: true, reasonCode: 1 },
          { key: 1 + rng.int(5), rejected: false, reasonCode: 0 },
        ],
      }),
    );
    state.pressureSources.addSource(
      { actorId: i + 1, eventId: rng.int(1000), channelCode: rng.int(4), delta: rng.next(), day: rng.int(DAY + 1) },
      DAY,
    );
  }
  for (let i = 0; i < actorCount; i++) {
    const isPlayer = i === actorCount - 1;
    state.actors.addActor(
      {
        countryRef: 200 + i,
        controlCode: isPlayer ? 1 : 0,
        statusCode: 0,
        activeGoalId: isPlayer ? 0 : (activeGoalOf[i] as number),
        pressure: [rng.next(), rng.next(), rng.next(), rng.next()],
        cooldownUntilDay: rng.int(DAY + 1),
        nextStrategicDay: DAY + rng.int(90),
        nextTacticalDay: DAY + rng.int(30),
        pathologyFlags: rng.int(256),
        personality: Array.from({ length: 7 }, () => rng.next()) as [number, number, number, number, number, number, number],
        learningAccumulator: Array.from({ length: 7 }, () => (rng.next() - 0.5) * 2),
        lastTraceRef: isPlayer ? 0 : (traceIds[i] as number),
      },
      state.referenceContext,
    );
  }
  // the LAST actor's food pressure is deterministically positive so the
  // sign-bit corruption fixture below always has a magnitude to flip
  // (actor ids are 1-based: the last actor's id equals actorCount)
  state.actors.setPressure(actorCount, "food", 0.5);
  return state;
}

/** The six AIC chunk ids in registration (load) order = the pack order. */
const CHUNK_IDS = [
  AIC_GOALS_CHUNK_ID,
  AIC_PLANS_CHUNK_ID,
  AIC_MEMORY_CHUNK_ID,
  AIC_TRACES_CHUNK_ID,
  AIC_PRESSURE_SOURCES_CHUNK_ID,
  AIC_ACTORS_CHUNK_ID,
] as const;

function packState(_state: AiStateType, registry: SaveRegistry): Uint8Array {
  const chunks = CHUNK_IDS.map((chunkId) => {
    const registration = registry.get(chunkId)!;
    return {
      chunkId: registration.numericId,
      domainCode: "AIC" as const,
      schemaVersion: AIC_STATE_SCHEMA_VERSION,
      payload: registration.serialize(),
    };
  });
  return packSaveContainer(chunks, {
    buildId: "test-build",
    header: {
      scenarioId: 1,
      scenarioVersion: 1,
      seed: 0xa11c_2026n,
      saveDay: DAY,
      calendar: { year: 1405, month: 10, day: 8 },
      stateHash: 0x1234_5678_9abc_def0n,
      flags: 0,
    },
  });
}

/** Reconstruct a loaded file's chunks into a fresh live state (the real load path). */
function loadState(file: Uint8Array, sourceRegistry: SaveRegistry): AiStateType {
  const loaded = readSaveContainer(file, { resolveChunk: saveRegistryResolver(sourceRegistry) });
  const live = new AiState({ initialCapacity: 8 });
  const liveRegistry = new SaveRegistry();
  registerAicChunks(liveRegistry, { state: live, currentDay: () => DAY });
  // the file's chunk order is the pack order = CHUNK_IDS order
  for (let i = 0; i < CHUNK_IDS.length; i++) {
    const registration = liveRegistry.get(CHUNK_IDS[i] as string)!;
    const loadedChunk = loaded.chunks[i]!;
    expect(loadedChunk.domainCode).toBe("AIC");
    registration.reconstruct(loadedChunk.payload);
  }
  return live;
}

/** Full row-by-row equality of two states (all six tables + allocators). */
function statesEqual(a: AiStateType, b: AiStateType): boolean {
  const goalIdsA = Array.from(a.goals.liveGoalIds());
  const goalIdsB = Array.from(b.goals.liveGoalIds());
  if (goalIdsA.length !== goalIdsB.length || a.goals.nextGoalId !== b.goals.nextGoalId) return false;
  for (let i = 0; i < goalIdsA.length; i++) {
    if (goalIdsA[i] !== goalIdsB[i]) return false;
    if (JSON.stringify(a.goals.goalAt(goalIdsA[i] as number)) !== JSON.stringify(b.goals.goalAt(goalIdsB[i] as number))) return false;
  }
  const planIdsA = Array.from(a.plans.livePlanIds());
  const planIdsB = Array.from(b.plans.livePlanIds());
  if (planIdsA.length !== planIdsB.length || a.plans.nextPlanId !== b.plans.nextPlanId) return false;
  for (let i = 0; i < planIdsA.length; i++) {
    if (planIdsA[i] !== planIdsB[i]) return false;
    if (JSON.stringify(a.plans.planAt(planIdsA[i] as number)) !== JSON.stringify(b.plans.planAt(planIdsB[i] as number))) return false;
  }
  const entryIdsA = Array.from(a.memory.liveEntryIds());
  const entryIdsB = Array.from(b.memory.liveEntryIds());
  if (entryIdsA.length !== entryIdsB.length || a.memory.nextEntryId !== b.memory.nextEntryId) return false;
  for (let i = 0; i < entryIdsA.length; i++) {
    if (entryIdsA[i] !== entryIdsB[i]) return false;
    if (JSON.stringify(a.memory.entryAt(entryIdsA[i] as number)) !== JSON.stringify(b.memory.entryAt(entryIdsB[i] as number))) return false;
  }
  const traceIdsA = Array.from(a.traces.liveDecisionIds());
  const traceIdsB = Array.from(b.traces.liveDecisionIds());
  if (traceIdsA.length !== traceIdsB.length || a.traces.nextDecisionId !== b.traces.nextDecisionId) return false;
  for (let i = 0; i < traceIdsA.length; i++) {
    if (traceIdsA[i] !== traceIdsB[i]) return false;
    if (JSON.stringify(a.traces.traceAt(traceIdsA[i] as number)) !== JSON.stringify(b.traces.traceAt(traceIdsB[i] as number))) return false;
  }
  const sourceIdsA = Array.from(a.pressureSources.liveSourceIds());
  const sourceIdsB = Array.from(b.pressureSources.liveSourceIds());
  if (sourceIdsA.length !== sourceIdsB.length || a.pressureSources.nextSourceId !== b.pressureSources.nextSourceId) return false;
  for (let i = 0; i < sourceIdsA.length; i++) {
    if (sourceIdsA[i] !== sourceIdsB[i]) return false;
    if (JSON.stringify(a.pressureSources.sourceAt(sourceIdsA[i] as number)) !== JSON.stringify(b.pressureSources.sourceAt(sourceIdsB[i] as number))) return false;
  }
  const actorIdsA = Array.from(a.actors.liveActorIds());
  const actorIdsB = Array.from(b.actors.liveActorIds());
  if (actorIdsA.length !== actorIdsB.length || a.actors.nextActorId !== b.actors.nextActorId) return false;
  for (let i = 0; i < actorIdsA.length; i++) {
    if (actorIdsA[i] !== actorIdsB[i]) return false;
    if (JSON.stringify(a.actors.actorAt(actorIdsA[i] as number)) !== JSON.stringify(b.actors.actorAt(actorIdsB[i] as number))) return false;
  }
  return true;
}

describe("TC-0076 AI state through the SAV contract (WBS-034032)", () => {
  it("registers all six chunks with the full contract fields", () => {
    const state = buildState(11, 4);
    const registry = new SaveRegistry();
    const ids = registerAicChunks(registry, { state, currentDay: () => DAY });
    const expectedLayouts: readonly [string, number, string][] = [
      [AIC_GOALS_CHUNK_ID, 7, "AIC/ai/schema/goal"],
      [AIC_PLANS_CHUNK_ID, 6, "AIC/ai/schema/goal"],
      [AIC_MEMORY_CHUNK_ID, 7, "AIC/ai/schema/memory"],
      [AIC_TRACES_CHUNK_ID, 21, "AIC/ai/schema/trace"],
      [AIC_PRESSURE_SOURCES_CHUNK_ID, 5, "AIC/ai/schema/actor"],
      [AIC_ACTORS_CHUNK_ID, 27, "AIC/ai/schema/actor"],
    ];
    for (const [chunkId, columnCount, owner] of expectedLayouts) {
      const chunk = registry.get(chunkId)!;
      expect(chunk.domainCode).toBe("AIC");
      expect(chunk.owner).toBe(owner);
      expect(chunk.schemaVersion).toBe(AIC_STATE_SCHEMA_VERSION);
      expect(AIC_STATE_SCHEMA_VERSION).toBe(1); // the serializer contract version is recorded as 1
      expect(chunk.checksumScope).toBe("uncompressed-payload");
      expect(chunk.soaLayout!.length).toBe(columnCount);
      expect(typeof chunk.migrate).toBe("function");
      expect(typeof chunk.serialize).toBe("function");
      expect(typeof chunk.reconstruct).toBe("function");
    }
    expect(ids.goalsChunkId).toBe(1);
    expect(ids.actorsChunkId).toBe(6);
    // duplicate registration rejects (fail-fast, even from the same domain)
    expect(() => registerAicChunks(registry, { state, currentDay: () => DAY })).toThrowError(/ERR_DUPLICATE_CHUNK_ID/);
  });

  it("round-trips ALL 5 state families through the real container, reconstructing IN PLACE", () => {
    const state = buildState(2026, 6);
    expect(state.actors.liveCount).toBe(6);
    const registry = new SaveRegistry();
    registerAicChunks(registry, { state, currentDay: () => DAY });
    const file = packState(state, registry);
    const live = loadState(file, registry);
    expect(statesEqual(state, live), "the reconstructed live state equals the original row-by-row").toBe(true);
    // the per-family spot checks: every field survived (0 dropped fields)
    const actorIds = Array.from(state.actors.liveActorIds());
    for (const actorId of actorIds) {
      const a = state.actors.actorAt(actorId)!;
      const b = live.actors.actorAt(actorId)!;
      expect(b.countryRef).toBe(a.countryRef);
      expect(b.personality[6]).toBe(a.personality[6]); // the 7th personality dimension
      expect(b.learningAccumulator[3]).toBe(a.learningAccumulator[3]);
      expect(b.pressure.join(",")).toBe(a.pressure.join(","));
      expect(b.activeGoalId).toBe(a.activeGoalId);
      expect(b.pathologyFlags).toBe(a.pathologyFlags);
    }
    const goalIds = Array.from(state.goals.liveGoalIds());
    for (const goalId of goalIds) {
      expect(live.goals.goalAt(goalId)?.typeCode).toBe(state.goals.goalAt(goalId)?.typeCode);
      expect(live.goals.goalAt(goalId)?.fromDay).toBe(state.goals.goalAt(goalId)?.fromDay);
    }
    // the memory ledger's pair index survived (cap + per-pair lookups)
    const entryIds = Array.from(state.memory.liveEntryIds());
    for (const entryId of entryIds) {
      const entry = state.memory.entryAt(entryId)!;
      expect(live.memory.pairSize(entry.actorId, entry.counterpartyRef)).toBe(
        state.memory.pairSize(entry.actorId, entry.counterpartyRef),
      );
    }
    // the traces' factor triple + alternatives survived
    const traceIds = Array.from(state.traces.liveDecisionIds());
    for (const traceId of traceIds) {
      expect(live.traces.traceAt(traceId)?.factors[2]?.contribution).toBe(state.traces.traceAt(traceId)?.factors[2]?.contribution);
      expect(live.traces.traceAt(traceId)?.alternatives.length).toBe(state.traces.traceAt(traceId)?.alternatives.length);
    }
    // the pressure sources' channel routing survived
    const sourceIds = Array.from(state.pressureSources.liveSourceIds());
    for (const sourceId of sourceIds) {
      expect(live.pressureSources.sourceAt(sourceId)?.channelCode).toBe(state.pressureSources.sourceAt(sourceId)?.channelCode);
    }
  });

  it("two saves of the same state are byte-identical files", () => {
    const state = buildState(424242, 5);
    const registry = new SaveRegistry();
    registerAicChunks(registry, { state, currentDay: () => DAY });
    const file1 = packState(state, registry);
    const file2 = packState(state, registry);
    expect(file1.length).toBe(file2.length);
    expect(Buffer.compare(Buffer.from(file1), Buffer.from(file2))).toBe(0);
  });

  it("rejects corrupted payloads at the boundary (stamp, truncation, semantic — no partial application)", () => {
    const state = buildState(777, 4);
    const registry = new SaveRegistry();
    registerAicChunks(registry, { state, currentDay: () => DAY });
    const actorsPayload = registry.get(AIC_ACTORS_CHUNK_ID)!.serialize();
    const goalsPayload = registry.get(AIC_GOALS_CHUNK_ID)!.serialize();
    const tracesPayload = registry.get(AIC_TRACES_CHUNK_ID)!.serialize();
    const live = new AiState();
    const liveRegistry = new SaveRegistry();
    registerAicChunks(liveRegistry, { state: live, currentDay: () => DAY });
    // wrong domain version stamp
    const badStamp = actorsPayload.slice();
    new DataView(badStamp.buffer, badStamp.byteOffset, badStamp.byteLength).setUint32(0, 99, true);
    expect(() => liveRegistry.get(AIC_ACTORS_CHUNK_ID)!.reconstruct(badStamp)).toThrowError(/ERR_CHUNK_STAMP/);
    expect(live.actors.liveCount).toBe(0); // nothing was applied
    // truncated payload (one injected field drop: a full float64 value removed)
    const dropped = actorsPayload.slice(0, actorsPayload.length - 8);
    expect(() => liveRegistry.get(AIC_ACTORS_CHUNK_ID)!.reconstruct(dropped)).toThrowError(/ERR_/);
    expect(live.actors.liveCount).toBe(0);
    // the goals payload suffers the same surgery
    const goalsDropped = goalsPayload.slice(0, goalsPayload.length - 5);
    expect(() => liveRegistry.get(AIC_GOALS_CHUNK_ID)!.reconstruct(goalsDropped)).toThrowError(/ERR_/);
    expect(live.goals.liveCount).toBe(0);
    // semantic corruption: the actors payload's LAST bytes are the food
    // pressure (float64) of the LAST row — a sign-bit flip makes the channel
    // negative, which the reconstruct-time revalidation must reject. The
    // goals chunk is reconstructed FIRST so the actor rows' goal references
    // resolve (the load order lands goals before actors).
    liveRegistry.get(AIC_GOALS_CHUNK_ID)!.reconstruct(goalsPayload);
    expect(live.goals.liveCount).toBe(state.goals.liveCount);
    liveRegistry.get(AIC_TRACES_CHUNK_ID)!.reconstruct(tracesPayload);
    expect(live.traces.liveCount).toBe(state.traces.liveCount);
    const flipped = actorsPayload.slice();
    flipped[flipped.length - 1] = (flipped[flipped.length - 1] as number) | 0x80;
    expect(() => liveRegistry.get(AIC_ACTORS_CHUNK_ID)!.reconstruct(flipped)).toThrowError(/AIC-ACTOR-PRESSURE-RANGE/);
    expect(live.actors.liveCount).toBe(0); // nothing was applied
    // the UNTOUCHED actors payload reconstructs cleanly (food = channel 4)
    liveRegistry.get(AIC_ACTORS_CHUNK_ID)!.reconstruct(actorsPayload);
    expect(live.actors.liveCount).toBe(state.actors.liveCount);
    const lastActor = state.actors.liveActorIds()[state.actors.liveCount - 1] as number;
    expect(live.actors.actorAt(lastActor)?.pressure[PRESSURE_CHANNELS.indexOf("food")]).toBe(0.5);
  });

  it("decodes a 1000-actor fixture in under 500 ms (proposed budget, hook.loadTime)", () => {
    const state = buildState(999, 1000);
    expect(state.actors.liveCount).toBe(1000);
    expect(state.goals.liveCount).toBe(1000);
    expect(state.plans.liveCount).toBe(3000); // 3 slots per goal
    expect(state.traces.liveCount).toBe(1000);
    const registry = new SaveRegistry();
    registerAicChunks(registry, { state, currentDay: () => DAY });
    const file = packState(state, registry);
    const loaded = readSaveContainer(file, { resolveChunk: saveRegistryResolver(registry) });
    const live = new AiState({ initialCapacity: 1024 });
    const liveRegistry = new SaveRegistry();
    registerAicChunks(liveRegistry, { state: live, currentDay: () => DAY });
    const hooks = createPerfHooks();
    const decodeAll = hooks.wrap("hook.loadTime", (): number => {
      for (let i = 0; i < CHUNK_IDS.length; i++) {
        const registration = liveRegistry.get(CHUNK_IDS[i] as string)!;
        registration.reconstruct(loaded.chunks[i]!.payload);
      }
      return live.actors.liveCount;
    });
    const actorCount = decodeAll();
    const sample = hooks.samples()[0]!;
    console.log(`[TC-0076] 1000-actor decode: ${sample.measuredMs.toFixed(1)} ms (budget 500 ms)`);
    expect(actorCount).toBe(1000);
    expect(sample.measuredMs).toBeLessThan(500);
    expect(statesEqual(state, live)).toBe(true);
  });

  it("round-trips an EMPTY state (the fresh-campaign edge) and keeps id continuity", () => {
    const empty = new AiState();
    const registry = new SaveRegistry();
    registerAicChunks(registry, { state: empty, currentDay: () => DAY });
    const file = packState(empty, registry);
    const live = loadState(file, registry);
    expect(live.actors.liveCount).toBe(0);
    expect(live.goals.liveCount).toBe(0);
    // ids continue from 0 after the empty round-trip
    const goalId = live.goals.addGoal(
      { actorId: 0, typeCode: 1, statusCode: 0, fromDay: 0, toDay: -1, reasonCode: 0, traceRef: 0 },
      DAY,
    );
    expect(goalId).toBe(1); // ids start at 1 — 0 is the reserved null reference
    expect(live.goals.nextGoalId).toBe(2);
  });
});
