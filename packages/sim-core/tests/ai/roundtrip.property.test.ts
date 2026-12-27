/**
 * @tst-id TC-0077
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence PT
 * @tst-requirement WBS-034033
 * @tst-wbs WBS-034033
 * @tst-owner AIC
 * @tst-status active
 *
 * Property test for the AI state round trip over random actor and ledger
 * states (WBS-034033 acceptance):
 *  - 1000 seeded random VALID states are generated (actors, goals, plans,
 *    memory ledgers, traces, pressure sources — every closed table and
 *    cross-table rule respected);
 *  - each state encodes through the REAL save pipeline (six SAV chunks +
 *    the container), reads back, reconstructs, and re-encodes: the two
 *    files are BYTE-EQUAL and the states are equal row-by-row — 1000 of
 *    1000;
 *  - the property seed is logged before the run (the seed reporter also
 *    stamps the file-level default);
 *  - one injected field drop (a value removed from a column) makes the
 *    decode FAIL — never a silent partial load.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng, logSeed } from "@farmandeh/test-utils";
import type { SeededReader } from "@farmandeh/test-utils";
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
import { AiState } from "../../src/ai/save/serialize.ts";
import type { AiState as AiStateType } from "../../src/ai/save/serialize.ts";

const DAY = 1200;
const PROPERTY_SEED = 20261228;

const CHUNK_IDS = [
  AIC_GOALS_CHUNK_ID,
  AIC_PLANS_CHUNK_ID,
  AIC_MEMORY_CHUNK_ID,
  AIC_TRACES_CHUNK_ID,
  AIC_PRESSURE_SOURCES_CHUNK_ID,
  AIC_ACTORS_CHUNK_ID,
] as const;

/** Generate ONE random valid state from a seeded reader. */
function generateState(rng: SeededReader): AiStateType {
  const state = new AiState({ initialCapacity: 4 });
  const actorCount = 2 + rng.int(3); // 2..4 actors
  const activeGoalOf: number[] = [];
  for (let i = 0; i < actorCount; i++) {
    // an open episode (young or old — young ones legitimately carry no plans)
    const young = rng.next() < 0.3;
    const goalId = state.goals.addGoal(
      {
        actorId: i + 1, // actor ids are 1-based (0 is the null reference)
        typeCode: rng.int(12),
        statusCode: 0,
        fromDay: young ? DAY - rng.int(20) : DAY - 40 - rng.int(200),
        toDay: -1,
        reasonCode: 0,
        traceRef: 0,
      },
      DAY,
    );
    activeGoalOf.push(goalId);
    if (!young) {
      const slots = 2 + rng.int(3); // 2..4 slots
      const activeAt = rng.int(slots);
      let fallbackAt = slots - 1;
      if (fallbackAt === activeAt) fallbackAt = 0; // exactly one fallback, never the active slot
      for (let s = 0; s < slots; s++) {
        const isActive = s === activeAt;
        const isFallback = s === fallbackAt;
        // the rejection reason must match the facts: confidence-below-floor
        // only rides a plan whose confidence IS below the floor
        const rejectedReason = !isActive && !isFallback && rng.next() < 0.5 ? 1 + rng.int(5) : 0;
        const confidence = isFallback ? 0.9 + rng.next() * 0.09
          : rejectedReason === 2 ? rng.next() * 0.29
            : rng.next();
        state.plans.addPlan({
          goalId,
          statusCode: isActive ? 1 : 0,
          isFallback: isFallback ? 1 : 0,
          expectedCost: isFallback ? rng.next() * 2 : 50 + rng.int(1000),
          confidence,
          rejectionReasonCode: rejectedReason,
        });
      }
    }
    // some actors also carry a closed episode in their history
    if (rng.next() < 0.4) {
      const oldGoal = state.goals.addGoal(
        { actorId: i + 1, typeCode: rng.int(12), statusCode: 0, fromDay: rng.int(100), toDay: -1, reasonCode: 0, traceRef: 0 },
        DAY,
      );
      const closeStatuses = ["switched", "completed", "abandoned"] as const;
      const closeStatus = closeStatuses[rng.int(3)] as "switched" | "completed" | "abandoned";
      const reason = closeStatus === "switched" ? (rng.next() < 0.5 ? "hysteresis" : "forced-survival")
        : closeStatus === "completed" ? "completed"
          : "abandoned";
      state.goals.applyGoalStatus(oldGoal, closeStatus, reason, 200 + rng.int(500), 0);
      // all plans under a closed goal are terminal
      state.plans.addPlan({ goalId: oldGoal, statusCode: 2 + rng.int(4), isFallback: 0, expectedCost: 10, confidence: 0.5, rejectionReasonCode: 0 });
      state.plans.addPlan({ goalId: oldGoal, statusCode: 5, isFallback: 1, expectedCost: 0.5, confidence: 0.9, rejectionReasonCode: 0 });
    }
  }
  // the memory ledger: random pairs, capped by the facade itself
  const memoryCount = rng.int(10);
  for (let m = 0; m < memoryCount; m++) {
    const actorIdx = rng.int(actorCount);
    let counterparty = 500 + rng.int(30);
    if (counterparty === 500 + actorIdx) counterparty += 100; // never a self-pair
    state.memory.addEntry(
      {
        actorId: actorIdx + 1,
        counterpartyRef: counterparty,
        typeCode: rng.int(8),
        severity: rng.next(),
        strategicRelevance: rng.next(),
        day: rng.int(DAY + 1),
        eventId: rng.int(5000),
      },
      DAY,
    );
  }
  // traces (before actors — the lastTraceRef resolves against them)
  const traceIds: number[] = [];
  const hasTrace: boolean[] = [];
  for (let i = 0; i < actorCount; i++) {
    if (rng.next() < 0.7) {
      // three contributions sorted DESCENDING (the frozen trace shape),
      // ties broken by the smaller key first
      const raw = [rng.next() * 0.3, rng.next() * 0.3, rng.next() * 0.3];
      raw.sort((x, y) => y - x);
      const factors = [
        { key: rng.int(10), contribution: raw[0] as number },
        { key: rng.int(10), contribution: raw[1] as number },
        { key: rng.int(10), contribution: raw[2] as number },
      ];
      if (factors[1]!.contribution === factors[2]!.contribution && factors[1]!.key > factors[2]!.key) {
        const swapped = factors[1]!;
        factors[1] = factors[2]!;
        factors[2] = swapped;
      }
      if (factors[0]!.contribution === factors[1]!.contribution && factors[0]!.key > factors[1]!.key) {
        const swapped = factors[0]!;
        factors[0] = factors[1]!;
        factors[1] = swapped;
      }
      const sum = factors[0]!.contribution + factors[1]!.contribution + factors[2]!.contribution;
      const alts = 2 + rng.int(3); // 2..4 alternatives
      const chosenAt = rng.int(alts);
      const alternatives = [];
      for (let s = 0; s < alts; s++) {
        const rejected = s !== chosenAt;
        alternatives.push({
          key: 1 + rng.int(50),
          rejected,
          reasonCode: rejected ? 1 + rng.int(6) : 0,
        });
      }
      traceIds.push(
        state.traces.addTrace({
          actorId: i + 1,
          layerCode: rng.int(5),
          factors: [factors[0]!, factors[1]!, factors[2]!] as [
            { key: number; contribution: number },
            { key: number; contribution: number },
            { key: number; contribution: number },
          ],
          remainder: rng.next() * Math.max(0, 1 - sum),
          alternatives,
        }),
      );
      hasTrace.push(true);
    } else {
      traceIds.push(0);
      hasTrace.push(false); // this actor issued no trace
    }
  }
  // pressure sources
  const sourceCount = rng.int(6);
  for (let s = 0; s < sourceCount; s++) {
    state.pressureSources.addSource(
      { actorId: rng.int(actorCount) + 1, eventId: rng.int(5000), channelCode: rng.int(4), delta: rng.next(), day: rng.int(DAY + 1) },
      DAY,
    );
  }
  // actors LAST (goal + trace pointers resolve against the live tables)
  for (let i = 0; i < actorCount; i++) {
    const isPlayer = i === actorCount - 1 && rng.next() < 0.5;
    state.actors.addActor(
      {
        countryRef: 500 + i,
        controlCode: isPlayer ? 1 : rng.next() < 0.1 ? 2 : 0,
        statusCode: rng.next() < 0.15 ? 1 : 0,
        activeGoalId: isPlayer ? 0 : (activeGoalOf[i] as number),
        pressure: [rng.next(), rng.next(), rng.next(), rng.next()],
        cooldownUntilDay: rng.int(DAY + 1),
        nextStrategicDay: DAY + rng.int(90),
        nextTacticalDay: DAY + rng.int(30),
        pathologyFlags: rng.int(256),
        personality: Array.from({ length: 7 }, () => rng.next()) as [number, number, number, number, number, number, number],
        learningAccumulator: Array.from({ length: 7 }, () => (rng.next() - 0.5) * 4),
        lastTraceRef: hasTrace[i] ? (traceIds[i] as number) : 0,
      },
      state.referenceContext,
    );
  }
  return state;
}

function packFullState(state: AiStateType): { file: Uint8Array; registry: SaveRegistry } {
  const registry = new SaveRegistry();
  registerAicChunks(registry, { state, currentDay: () => DAY });
  const chunks = CHUNK_IDS.map((chunkId) => {
    const registration = registry.get(chunkId)!;
    return {
      chunkId: registration.numericId,
      domainCode: "AIC" as const,
      schemaVersion: 1,
      payload: registration.serialize(),
    };
  });
  const file = packSaveContainer(chunks, {
    buildId: "property-build",
    header: {
      scenarioId: 1,
      scenarioVersion: 1,
      seed: 0x2026_1228n,
      saveDay: DAY,
      calendar: { year: 1405, month: 10, day: 8 },
      stateHash: 0x0fed_cba9_8765_4321n,
      flags: 0,
    },
  });
  return { file, registry };
}

function loadFullState(file: Uint8Array, sourceRegistry: SaveRegistry): AiStateType {
  const loaded = readSaveContainer(file, { resolveChunk: saveRegistryResolver(sourceRegistry) });
  const live = new AiState({ initialCapacity: 4 });
  const liveRegistry = new SaveRegistry();
  registerAicChunks(liveRegistry, { state: live, currentDay: () => DAY });
  for (let i = 0; i < CHUNK_IDS.length; i++) {
    liveRegistry.get(CHUNK_IDS[i] as string)!.reconstruct(loaded.chunks[i]!.payload);
  }
  return live;
}

/** Full row-by-row equality (the same six-table walk as TC-0076, compact). */
function statesEqual(a: AiStateType, b: AiStateType): boolean {
  // [table key, point-read method, live-ids method] per family
  const pairs: [string, string, string][] = [
    ["goals", "goalAt", "liveGoalIds"],
    ["plans", "planAt", "livePlanIds"],
    ["memory", "entryAt", "liveEntryIds"],
    ["traces", "traceAt", "liveDecisionIds"],
    ["pressureSources", "sourceAt", "liveSourceIds"],
    ["actors", "actorAt", "liveActorIds"],
  ];
  for (const [tableKey, readKey, idsKey] of pairs) {
    const tableA = (a as unknown as Record<string, Record<string, (...args: never[]) => unknown>>)[tableKey]!;
    const tableB = (b as unknown as Record<string, Record<string, (...args: never[]) => unknown>>)[tableKey]!;
    const readA = (tableA[readKey] as (id: number) => unknown).bind(tableA);
    const readB = (tableB[readKey] as (id: number) => unknown).bind(tableB);
    const idsOfA = (tableA[idsKey] as () => Uint32Array).bind(tableA);
    const idsOfB = (tableB[idsKey] as () => Uint32Array).bind(tableB);
    const idsA = Array.from(idsOfA());
    const idsB = Array.from(idsOfB());
    if (idsA.length !== idsB.length) return false;
    for (let i = 0; i < idsA.length; i++) {
      if (idsA[i] !== idsB[i]) return false;
      if (JSON.stringify(readA(idsA[i] as number)) !== JSON.stringify(readB(idsB[i] as number))) return false;
    }
  }
  return true;
}

describe("TC-0077 AI state round-trip property (WBS-034033)", () => {
  it("round-trips 1000 of 1000 seeded random states byte-equal (seed logged)", () => {
    logSeed("TC-0077 ai-state round-trip property", PROPERTY_SEED);
    console.log(`[TC-0077] property seed: ${PROPERTY_SEED}`);
    let equalStates = 0;
    let byteEqual = 0;
    for (let i = 0; i < 1000; i++) {
      const rng = createSeededPrng(PROPERTY_SEED + i);
      const state = generateState(rng);
      const first = packFullState(state);
      const live = loadFullState(first.file, first.registry);
      if (!statesEqual(state, live)) {
        throw new Error(`state ${i} did not survive the round trip row-by-row`);
      }
      equalStates += 1;
      const second = packFullState(live);
      if (Buffer.compare(Buffer.from(first.file), Buffer.from(second.file)) !== 0) {
        throw new Error(`state ${i} re-encoded to a DIFFERENT byte sequence`);
      }
      byteEqual += 1;
    }
    expect(equalStates).toBe(1000);
    expect(byteEqual).toBe(1000); // 1000 of 1000 — byte-equal
  });

  it("one injected field drop makes the decode FAIL (never a silent partial load)", () => {
    const rng = createSeededPrng(PROPERTY_SEED + 9999);
    const state = generateState(rng);
    const { file, registry } = packFullState(state);
    const loaded = readSaveContainer(file, { resolveChunk: saveRegistryResolver(registry) });
    // drop ONE value (a float64's worth) from the plans payload — the last
    // chunk family in the file order is actors; plans are chunk index 1
    const plansPayload = loaded.chunks[1]!.payload;
    const dropped = plansPayload.slice(0, plansPayload.length - 8);
    const live = new AiState();
    const liveRegistry = new SaveRegistry();
    registerAicChunks(liveRegistry, { state: live, currentDay: () => DAY });
    expect(() => liveRegistry.get(AIC_PLANS_CHUNK_ID)!.reconstruct(dropped)).toThrowError(/ERR_/);
    expect(live.plans.liveCount).toBe(0); // nothing partially applied
    // the same drop on every chunk family rejects (0 silent loads)
    for (let c = 0; c < CHUNK_IDS.length; c++) {
      const payload = loaded.chunks[c]!.payload;
      const cut = payload.slice(0, Math.max(0, payload.length - 8));
      expect(() => liveRegistry.get(CHUNK_IDS[c] as string)!.reconstruct(cut)).toThrowError();
    }
    expect(live.actors.liveCount).toBe(0);
    expect(live.goals.liveCount).toBe(0);
    expect(live.plans.liveCount).toBe(0);
    expect(live.memory.liveCount).toBe(0);
    expect(live.traces.liveCount).toBe(0);
    expect(live.pressureSources.liveCount).toBe(0);
  });
});
