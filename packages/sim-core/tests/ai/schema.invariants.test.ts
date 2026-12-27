/**
 * @tst-id TC-0075
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034034
 * @tst-wbs WBS-034034
 * @tst-owner AIC
 * @tst-status active
 *
 * The schema-level invariant checks (WBS-034034 acceptance):
 *  - 3 checkers: reference integrity (goals/plans/traces/sources/
 *    memory resolve and are semantically sound), commitment pairs
 *    (duplicates contradict, references resolve), ledger integrity
 *    (ids unique, caps hold, ranges survive);
 *  - each checker detects 100% of its seeded corruption fixtures (11/10/10 —
 *    seeded through the PUBLIC write paths' cross-table blind spots
 *    (each facade validates its own record only, so a buggy writer CAN
 *    produce exactly this corruption);
 *  - 0 false positives on 20 seeded valid states (all three checkers
 *    green on every one).
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng } from "@farmandeh/test-utils";
import { AiState } from "../../src/ai/save/serialize.ts";
import {
  checkReferenceIntegrity,
  checkCommitmentPairs,
  checkLedgerEntries,
  checkMemoryLedgerIntegrity,
  GOAL_PLAN_GRACE_DAYS,
} from "../../src/ai/schema/invariants.ts";
import type { CommitmentPair, LedgerEntryWithId, AicInvariantContext } from "../../src/ai/schema/invariants.ts";

const DAY = 900;

/** The country + commitment resolvers of one scenario. */
function contextFor(state: AiState, commitmentCount: number): AicInvariantContext {
  const countries = new Set<number>();
  const actorIds = Array.from(state.actors.liveActorIds());
  for (const actorId of actorIds) {
    const actor = state.actors.actorAt(actorId);
    if (actor !== undefined) countries.add(actor.countryRef);
  }
  // counterparties are other countries in the scenario
  for (let ref = 100; ref < 100 + 40; ref++) countries.add(ref);
  return {
    countryExists: (ref: number): boolean => countries.has(ref),
    commitmentExists: (id: number): boolean => id >= 1 && id <= commitmentCount,
    currentDay: DAY,
  };
}

/** Build one seeded VALID state (every cross-table rule holds). */
function buildValidState(seed: number): AiState {
  const rng = createSeededPrng(seed);
  const state = new AiState({ initialCapacity: 8 });
  const actorCount = 2 + rng.int(4); // 2..5 actors
  const countryBase = 100 + rng.int(50);
  // goals + plans FIRST (actors validate their goal pointer against them);
  // activeGoalOf[i] remembers actor i's OPEN episode id
  const activeGoalOf: number[] = [];
  for (let i = 0; i < actorCount; i++) {
    const willBePlayer = i === actorCount - 1; // the last actor is the player's
    if (willBePlayer) {
      // the player's actor is SUSPENDED (DEC-002): no AI goal, no plans
      activeGoalOf.push(0);
      continue;
    }
    const young = i % 3 === 0; // some actors sit in the reflex grace window
    const goalId = state.goals.addGoal(
      {
        actorId: i + 1, // actor ids are 1-based (0 is the null reference)
        typeCode: rng.int(12),
        statusCode: 0, // active
        fromDay: young ? DAY - 5 : DAY - 40 - rng.int(50), // young = inside the grace window
        toDay: -1,
        reasonCode: 0,
        traceRef: 0,
      },
      DAY,
    );
    activeGoalOf.push(goalId);
    if (!young) {
      // the plan set: exactly one active + one fallback (+ maybe a rejected alt)
      state.plans.addPlan({ goalId, statusCode: 0, isFallback: 0, expectedCost: 100 + rng.int(500), confidence: 0.4 + rng.next() * 0.5, rejectionReasonCode: 0 });
      state.plans.addPlan({ goalId, statusCode: 1, isFallback: 0, expectedCost: 200 + rng.int(500), confidence: 0.5 + rng.next() * 0.4, rejectionReasonCode: 0 });
      state.plans.addPlan({ goalId, statusCode: 0, isFallback: 1, expectedCost: 0.5, confidence: 0.99, rejectionReasonCode: 0 });
      if (rng.next() < 0.5) {
        state.plans.addPlan({ goalId, statusCode: 0, isFallback: 0, expectedCost: 999, confidence: 0.2, rejectionReasonCode: 2 });
      }
    }
    if (rng.next() < 0.4) {
      // a closed (switched) episode from this actor's history, all plans terminal
      const oldGoal = state.goals.addGoal(
        { actorId: i + 1, typeCode: rng.int(12), statusCode: 0, fromDay: 30, toDay: -1, reasonCode: 0, traceRef: 0 },
        DAY,
      );
      state.goals.applyGoalStatus(oldGoal, "switched", "hysteresis", 200, 0);
      state.plans.addPlan({ goalId: oldGoal, statusCode: 5, isFallback: 0, expectedCost: 50, confidence: 0.6, rejectionReasonCode: 0 });
      state.plans.addPlan({ goalId: oldGoal, statusCode: 3, isFallback: 1, expectedCost: 0.5, confidence: 0.99, rejectionReasonCode: 0 });
    }
  }
  // traces BEFORE actors (the actors' lastTraceRef resolves against them)
  const traceIds: number[] = [];
  for (let i = 0; i < actorCount; i++) {
    const c1 = 0.1 + rng.next() * 0.3;
    const c2 = c1 * (0.4 + rng.next() * 0.4);
    const c3 = c2 * (0.4 + rng.next() * 0.5);
    const traceId = state.traces.addTrace({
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
    });
    traceIds.push(traceId);
  }
  // memory + pressure sources
  for (let i = 0; i < 3 + rng.int(6); i++) {
    const actorIdx = rng.int(actorCount);
    state.memory.addEntry(
      {
        actorId: actorIdx + 1,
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
  for (let i = 0; i < rng.int(4); i++) {
    state.pressureSources.addSource(
      { actorId: rng.int(actorCount) + 1, eventId: rng.int(1000), channelCode: rng.int(4), delta: rng.next(), day: rng.int(DAY + 1) },
      DAY,
    );
  }
  // actors LAST (their goal/trace pointers resolve against the live tables)
  for (let i = 0; i < actorCount; i++) {
    const isPlayer = i === actorCount - 1;
    state.actors.addActor(
      {
        countryRef: countryBase + i,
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
  return state;
}

describe("TC-0075 schema-level invariant checks (WBS-034034)", () => {
  it("checker 1 detects 100% of its 11 seeded corruption fixtures (reference integrity)", () => {
    const cases: { name: string; corrupt: (state: AiState) => string }[] = [
      {
        name: "plan with a dangling goal id",
        corrupt: (state) => {
          state.plans.addPlan({ goalId: 424242, statusCode: 0, isFallback: 1, expectedCost: 1, confidence: 0.5, rejectionReasonCode: 0 });
          return "AIC-INV-PLAN-GOAL-DANGLING";
        },
      },
      {
        name: "memory entry by an unknown actor",
        corrupt: (state) => {
          state.memory.addEntry(
            { actorId: 999, counterpartyRef: 130, typeCode: 2, severity: 0.5, strategicRelevance: 0.5, day: 10, eventId: 1 },
            DAY,
          );
          return "AIC-INV-MEMORY-ACTOR-DANGLING";
        },
      },
      {
        name: "trace by an unknown actor",
        corrupt: (state) => {
          state.traces.addTrace({
            actorId: 999,
            layerCode: 0,
            factors: [
              { key: 1, contribution: 0.3 },
              { key: 2, contribution: 0.2 },
              { key: 3, contribution: 0.1 },
            ],
            remainder: 0.1,
            alternatives: [
              { key: 1, rejected: true, reasonCode: 1 },
              { key: 2, rejected: false, reasonCode: 0 },
            ],
          });
          return "AIC-INV-TRACE-ACTOR-DANGLING";
        },
      },
      {
        name: "pressure source on an unknown actor",
        corrupt: (state) => {
          state.pressureSources.addSource({ actorId: 999, eventId: 5, channelCode: 0, delta: 0.4, day: 10 }, DAY);
          return "AIC-INV-PRESSURE-SOURCE-ACTOR-DANGLING";
        },
      },
      {
        name: "goal owned by an unknown actor",
        corrupt: (state) => {
          state.goals.addGoal(
            { actorId: 999, typeCode: 1, statusCode: 0, fromDay: 10, toDay: -1, reasonCode: 0, traceRef: 0 },
            DAY,
          );
          return "AIC-INV-GOAL-ACTOR-DANGLING";
        },
      },
      {
        name: "two open goals on one actor",
        corrupt: (state) => {
          const actorIds = Array.from(state.actors.liveActorIds());
          const actorId = actorIds[0] as number;
          const existing = state.actors.actorAt(actorId)?.activeGoalId ?? 0;
          state.goals.addGoal(
            { actorId, typeCode: 2, statusCode: 0, fromDay: 20, toDay: -1, reasonCode: 0, traceRef: 0 },
            DAY,
          );
          void existing;
          return "AIC-INV-MULTI-ACTIVE-GOALS";
        },
      },
      {
        name: "orphan goal (open but not the actor's active goal)",
        corrupt: (state) => {
          const actorIds = Array.from(state.actors.liveActorIds());
          const actorId = actorIds[0] as number;
          state.goals.addGoal(
            { actorId, typeCode: 4, statusCode: 0, fromDay: 15, toDay: -1, reasonCode: 0, traceRef: 0 },
            DAY,
          );
          return "AIC-INV-ORPHAN-GOAL";
        },
      },
      {
        name: "actor points at a closed goal",
        corrupt: (state) => {
          const actorIds = Array.from(state.actors.liveActorIds());
          const actorId = actorIds[0] as number;
          const goalId = state.actors.actorAt(actorId)?.activeGoalId ?? 0;
          if (goalId === 0) return "AIC-INV-ACTOR-GOAL-NOT-ACTIVE";
          state.goals.applyGoalStatus(goalId, "switched", "hysteresis", DAY, 0); // close AFTER its opening day
          return "AIC-INV-ACTOR-GOAL-NOT-ACTIVE";
        },
      },
      {
        name: "plan-set size violation (5 slots on one goal)",
        corrupt: (state) => {
          const goalIds = Array.from(state.goals.liveGoalIds());
          const goalId = goalIds[0] as number;
          for (let i = 0; i < 5; i++) {
            state.plans.addPlan({ goalId, statusCode: 0, isFallback: i === 4 ? 1 : 0, expectedCost: 10, confidence: 0.5, rejectionReasonCode: 0 });
          }
          return "AIC-INV-PLAN-SET-SIZE";
        },
      },
      {
        name: "open plans under a closed goal",
        corrupt: (state) => {
          const goalId = state.goals.addGoal(
            { actorId: 0, typeCode: 5, statusCode: 0, fromDay: 10, toDay: -1, reasonCode: 0, traceRef: 0 },
            DAY,
          );
          state.plans.addPlan({ goalId, statusCode: 1, isFallback: 0, expectedCost: 10, confidence: 0.5, rejectionReasonCode: 0 });
          state.plans.addPlan({ goalId, statusCode: 0, isFallback: 1, expectedCost: 1, confidence: 0.9, rejectionReasonCode: 0 });
          state.goals.applyGoalStatus(goalId, "abandoned", "abandoned", 500, 0);
          return "AIC-INV-PLAN-SET-OPEN-UNDER-CLOSED-GOAL";
        },
      },
      {
        name: "an actor whose owner country does not resolve (the P04-RV-10 gap)",
        corrupt: () => "AIC-INV-ACTOR-COUNTRY-UNRESOLVED", // detected through a restricted context below
      },
    ];
    expect(cases.length).toBe(11);
    for (let i = 0; i < cases.length; i++) {
      const state = buildValidState(1000 + i);
      const ctx = contextFor(state, 20);
      // the baseline state is clean (guard against a broken fixture)
      expect(checkReferenceIntegrity(state, ctx).valid, `baseline ${i} must be clean`).toBe(true);
      if (cases[i]!.name.includes("owner country")) {
        // the corruption is the CONTEXT: one actor's country ref no longer
        // resolves (CTY dissolved it without archiving the actor)
        const actorIds = Array.from(state.actors.liveActorIds());
        const orphanRef = state.actors.actorAt(actorIds[0] as number)!.countryRef;
        const restricted = {
          ...ctx,
          countryExists: (ref: number): boolean => ref !== orphanRef,
        };
        const report = checkReferenceIntegrity(state, restricted);
        expect(report.valid, "the dangling owner-country reference was NOT detected").toBe(false);
        expect(report.violations.some((v) => v.code === "AIC-INV-ACTOR-COUNTRY-UNRESOLVED")).toBe(true);
        continue;
      }
      const expectedCode = cases[i]!.corrupt(state);
      const report = checkReferenceIntegrity(state, ctx);
      expect(report.valid, `corruption "${cases[i]!.name}" was NOT detected`).toBe(false);
      expect(
        report.violations.some((v) => v.code === expectedCode),
        `"${cases[i]!.name}" must surface ${expectedCode} (got: ${report.violations.map((v) => v.code).join(", ")})`,
      ).toBe(true);
    }
  });

  it("checker 2 detects 100% of its 10 seeded corruption fixtures (commitment pairs)", () => {
    const state = buildValidState(2000);
    const ctx = contextFor(state, 20);
    const actorIds = Array.from(state.actors.liveActorIds());
    const a0 = actorIds[0] as number;
    const a1 = actorIds[1] as number;
    const corruptions: readonly { name: string; pairs: readonly CommitmentPair[] }[] = [
      { name: "the same commitment twice on one actor", pairs: [{ actorId: a0, commitmentId: 5 }, { actorId: a0, commitmentId: 5 }] },
      { name: "the same commitment three times", pairs: [{ actorId: a0, commitmentId: 7 }, { actorId: a0, commitmentId: 7 }, { actorId: a0, commitmentId: 7 }] },
      { name: "a dangling commitment id", pairs: [{ actorId: a0, commitmentId: 999 }] },
      { name: "a dangling actor id", pairs: [{ actorId: 999, commitmentId: 1 }] },
      { name: "dangling mixed into valid rows", pairs: [{ actorId: a0, commitmentId: 1 }, { actorId: a1, commitmentId: 999 }, { actorId: a1, commitmentId: 2 }] },
      { name: "duplicate + dangling together", pairs: [{ actorId: a0, commitmentId: 3 }, { actorId: a0, commitmentId: 3 }, { actorId: a0, commitmentId: 888 }] },
      { name: "duplicates that are not adjacent", pairs: [{ actorId: a0, commitmentId: 4 }, { actorId: a1, commitmentId: 4 }, { actorId: a0, commitmentId: 4 }] },
      { name: "a negative commitment id", pairs: [{ actorId: a0, commitmentId: -1 }] },
      { name: "duplicates on two actors at once", pairs: [{ actorId: a0, commitmentId: 6 }, { actorId: a0, commitmentId: 6 }, { actorId: a1, commitmentId: 8 }, { actorId: a1, commitmentId: 8 }] },
      { name: "duplicates interleaved with valid pairs", pairs: [{ actorId: a0, commitmentId: 2 }, { actorId: a1, commitmentId: 3 }, { actorId: a0, commitmentId: 2 }, { actorId: a1, commitmentId: 9 }, { actorId: a0, commitmentId: 10 }] },
    ];
    expect(corruptions.length).toBe(10);
    for (const fixture of corruptions) {
      const report = checkCommitmentPairs(state, fixture.pairs, ctx);
      expect(report.valid, `commitment corruption "${fixture.name}" was NOT detected`).toBe(false);
    }
    // the same commitment on TWO DIFFERENT actors is legal (a bilateral treaty)
    const legal = checkCommitmentPairs(
      state,
      [{ actorId: a0, commitmentId: 12 }, { actorId: a1, commitmentId: 12 }, { actorId: a1, commitmentId: 13 }],
      ctx,
    );
    expect(legal.valid).toBe(true);
    // and an empty list is legal
    expect(checkCommitmentPairs(state, [], ctx).valid).toBe(true);
  });

  it("checker 3 detects 100% of its 10 seeded corruption fixtures (ledger integrity)", () => {
    const entry = (id: number, actorId: number, counterparty: number, severity: number, relevance: number, day: number): LedgerEntryWithId => ({
      id,
      entry: { actorId, counterpartyRef: counterparty, typeCode: 1, severity, strategicRelevance: relevance, day, eventId: 1 },
    });
    const manyOnOnePair = (count: number, startId: number): LedgerEntryWithId[] => {
      const out: LedgerEntryWithId[] = [];
      for (let i = 0; i < count; i++) {
        out.push(entry(startId + i, 1, 2, 0.5, 0.5, 100));
      }
      return out;
    };
    const corruptions: readonly { name: string; entries: readonly LedgerEntryWithId[] }[] = [
      { name: "a duplicate id across pairs", entries: [entry(5, 1, 2, 0.5, 0.5, 100), entry(5, 1, 3, 0.5, 0.5, 100)] },
      { name: "a duplicate id within one pair", entries: [entry(7, 1, 2, 0.4, 0.4, 100), entry(7, 1, 2, 0.6, 0.6, 110)] },
      { name: "the per-pair cap breached (65 entries)", entries: manyOnOnePair(65, 0) },
      { name: "a self-pair entry", entries: [entry(1, 4, 4, 0.5, 0.5, 100)] },
      { name: "severity above 1", entries: [entry(1, 1, 2, 1.5, 0.5, 100)] },
      { name: "relevance below 0", entries: [entry(1, 1, 2, 0.5, -0.5, 100)] },
      { name: "a future event day", entries: [entry(1, 1, 2, 0.5, 0.5, DAY + 1)] },
      { name: "a NaN severity", entries: [entry(1, 1, 2, Number.NaN, 0.5, 100)] },
      { name: "cap breach on a second pair plus a duplicate", entries: [...manyOnOnePair(65, 0), entry(0, 1, 3, 0.5, 0.5, 100)] },
      { name: "three duplicates mixed with a self-pair", entries: [entry(3, 1, 2, 0.5, 0.5, 100), entry(3, 1, 4, 0.5, 0.5, 100), entry(3, 1, 5, 0.5, 0.5, 100), entry(9, 6, 6, 0.5, 0.5, 100)] },
    ];
    expect(corruptions.length).toBe(10);
    for (const fixture of corruptions) {
      const report = checkLedgerEntries(fixture.entries, DAY);
      expect(report.valid, `ledger corruption "${fixture.name}" was NOT detected (issues: ${JSON.stringify(report.violations.map((v) => v.code))})`).toBe(false);
    }
    // a clean 64-entry pair at exactly the cap is legal
    expect(checkLedgerEntries(manyOnOnePair(64, 0), DAY).valid).toBe(true);
    // and the empty ledger is legal
    expect(checkLedgerEntries([], DAY).valid).toBe(true);
  });

  it("0 false positives: all three checkers green on 20 seeded valid states", () => {
    expect(GOAL_PLAN_GRACE_DAYS).toBe(30);
    for (let i = 0; i < 20; i++) {
      const state = buildValidState(3000 + i * 17);
      const ctx = contextFor(state, 20);
      const ref = checkReferenceIntegrity(state, ctx);
      expect(ref.valid, `valid state ${i} tripped the reference checker: ${JSON.stringify(ref.violations)}`).toBe(true);
      const ledger = checkMemoryLedgerIntegrity(state, DAY);
      expect(ledger.valid, `valid state ${i} tripped the ledger checker: ${JSON.stringify(ledger.violations)}`).toBe(true);
      const actorIds = Array.from(state.actors.liveActorIds());
      const commitments: CommitmentPair[] = [];
      for (const actorId of actorIds) {
        commitments.push({ actorId, commitmentId: 1 + (actorId % 20) });
      }
      const commitmentsOk = checkCommitmentPairs(state, commitments, ctx);
      expect(commitmentsOk.valid, `valid state ${i} tripped the commitment checker: ${JSON.stringify(commitmentsOk.violations)}`).toBe(true);
    }
  });
});
