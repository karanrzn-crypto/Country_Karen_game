/**
 * @tst-id TC-0082
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034039
 * @tst-wbs WBS-034039
 * @tst-owner AIC
 * @tst-status active
 *
 * The AIC observer-visible query API (WBS-034039 acceptance):
 *  - exactly 4 query functions (current goal / goal history / last
 *    decision / top factors), all read-only and total (unknown actor ->
 *    { status: "unknown-actor" }, no trace -> { status: "no-decision" });
 *  - 0 queries return hidden-intel fields for a NON-OWNER observer in
 *    20 tests: for every query x 5 non-owner scenarios the result JSON
 *    contains NONE of the AIC_HIDDEN_INTEL_FIELDS keys and the owner
 *    marker visibility stays "public" with internals null;
 *  - the OWNER (the actor's own countryRef) receives the internals
 *    block (personality / learning / pressure / scheduling) and the
 *    identical public fields — owner vs public differ ONLY by internals;
 *  - the views match the tables: the active episode equals goalAt, the
 *    history sorts by (fromDay, goalId) with the smaller id winning a
 *    tie (AIC#Determinism rule 2), the decision/factors views equal the
 *    last trace's 3 factors + remainder + alternatives;
 *  - a goal-less actor reports goalEpisode null; a decision-less actor
 *    reports no-decision — never invented data.
 */
import { describe, expect, it } from "vitest";
import { AiState } from "../../src/ai/save/serialize.ts";
import {
  queryCurrentGoal,
  queryGoalHistory,
  queryLastDecision,
  queryTopFactors,
  AIC_HIDDEN_INTEL_FIELDS,
} from "../../src/ai/api/queries.ts";
import type { AicQueryResult } from "../../src/ai/api/queries.ts";

const DAY = 500;
const OWNER_COUNTRY = 7;
const FOREIGN_COUNTRY = 90;
const OWNER: { observerCountryId: number } = { observerCountryId: OWNER_COUNTRY };
const FOREIGN: { observerCountryId: number } = { observerCountryId: FOREIGN_COUNTRY };

/**
 * One fixed AI state (deterministic — no test randomness):
 *  - actor 1 (country 7): one active goal + a closed episode (history
 *    tie fixture: two episodes share fromDay), one decision trace;
 *  - actor 2 (country 8): goal-less, decision-less;
 *  - actor 3 (country 9): multiple episodes across days + trace.
 */
function buildState(): AiState {
  const state = new AiState({ initialCapacity: 8 });
  // actor 1: an old closed episode (abandoned), then the active one —
  // BOTH from day 440 (the fromDay tie: the smaller goal id sorts first)
  state.goals.addGoal(
    { actorId: 1, typeCode: 3, statusCode: 3, fromDay: 440, toDay: 460, reasonCode: 4, traceRef: 0 },
    DAY,
  );
  const active = state.goals.addGoal(
    { actorId: 1, typeCode: 5, statusCode: 0, fromDay: 440, toDay: -1, reasonCode: 0, traceRef: 0 },
    DAY,
  );
  const trace1 = state.traces.addTrace({
    actorId: 1,
    layerCode: 2,
    factors: [
      { key: 2, contribution: 0.5 },
      { key: 5, contribution: 0.3 },
      { key: 0, contribution: 0.1 },
    ],
    remainder: 0.1,
    alternatives: [
      { key: 1, rejected: true, reasonCode: 1 },
      { key: 3, rejected: false, reasonCode: 0 },
    ],
  });
  // actor 3: episodes across days (history ordering fixture)
  state.goals.addGoal(
    { actorId: 3, typeCode: 1, statusCode: 1, fromDay: 100, toDay: 200, reasonCode: 1, traceRef: 0 },
    DAY,
  );
  const active3 = state.goals.addGoal(
    { actorId: 3, typeCode: 2, statusCode: 0, fromDay: 300, toDay: -1, reasonCode: 0, traceRef: 0 },
    DAY,
  );
  const trace3 = state.traces.addTrace({
    actorId: 3,
    layerCode: 0,
    factors: [
      { key: 8, contribution: 0.4 },
      { key: 1, contribution: 0.25 },
      { key: 9, contribution: 0.05 },
    ],
    remainder: 0.3,
    alternatives: [
      { key: 2, rejected: true, reasonCode: 2 },
      { key: 4, rejected: true, reasonCode: 5 },
    ],
  });
  const base = {
    controlCode: 0,
    statusCode: 0,
    pressure: [0.25, 0.5, 0.75, 0.1] as [number, number, number, number],
    cooldownUntilDay: 470,
    nextStrategicDay: 590,
    nextTacticalDay: 530,
    pathologyFlags: 9,
    personality: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7] as [number, number, number, number, number, number, number],
    learningAccumulator: [0.01, -0.02, 0.03, -0.04, 0.05, -0.06, 0.07],
  };
  state.actors.addActor({ ...base, countryRef: OWNER_COUNTRY, activeGoalId: active, lastTraceRef: trace1 }, state.referenceContext);
  state.actors.addActor({ ...base, countryRef: 8, activeGoalId: 0, lastTraceRef: 0 }, state.referenceContext);
  state.actors.addActor({ ...base, countryRef: 9, activeGoalId: active3, lastTraceRef: trace3 }, state.referenceContext);
  return state;
}

/** Assert a non-owner result carries NONE of the hidden-intel keys. */
function assertNoHiddenKeys(result: unknown, label: string): void {
  const json = JSON.stringify(result);
  for (const field of AIC_HIDDEN_INTEL_FIELDS) {
    expect(json.includes(`"${field}"`), `${label} must not expose "${field}"`).toBe(false);
  }
}

describe("TC-0082 AIC query API (WBS-034039)", () => {
  it("exposes exactly 4 query functions", () => {
    for (const fn of [queryCurrentGoal, queryGoalHistory, queryLastDecision, queryTopFactors]) {
      expect(typeof fn).toBe("function");
    }
    expect(AIC_HIDDEN_INTEL_FIELDS).toHaveLength(6);
  });

  it("returns ZERO hidden-intel fields for a non-owner observer in 20 tests", () => {
    const state = buildState();
    const results: Array<[string, unknown]> = [
      ["current-goal: full data", queryCurrentGoal(state, 1, FOREIGN)],
      ["current-goal: goal-less actor", queryCurrentGoal(state, 2, FOREIGN)],
      ["current-goal: decision-less actor", queryCurrentGoal(state, 3, FOREIGN)],
      ["current-goal: unknown actor", queryCurrentGoal(state, 77, FOREIGN)],
      ["current-goal: zero observer id", queryCurrentGoal(state, 1, { observerCountryId: 0 })],
      ["goal-history: full data", queryGoalHistory(state, 1, FOREIGN)],
      ["goal-history: empty actor", queryGoalHistory(state, 2, FOREIGN)],
      ["goal-history: multi-episode", queryGoalHistory(state, 3, FOREIGN)],
      ["goal-history: unknown actor", queryGoalHistory(state, 77, FOREIGN)],
      ["goal-history: zero observer id", queryGoalHistory(state, 1, { observerCountryId: 0 })],
      ["last-decision: full data", queryLastDecision(state, 1, FOREIGN)],
      ["last-decision: decision-less actor", queryLastDecision(state, 2, FOREIGN)],
      ["last-decision: second actor", queryLastDecision(state, 3, FOREIGN)],
      ["last-decision: unknown actor", queryLastDecision(state, 77, FOREIGN)],
      ["last-decision: zero observer id", queryLastDecision(state, 1, { observerCountryId: 0 })],
      ["top-factors: full data", queryTopFactors(state, 1, FOREIGN)],
      ["top-factors: decision-less actor", queryTopFactors(state, 2, FOREIGN)],
      ["top-factors: second actor", queryTopFactors(state, 3, FOREIGN)],
      ["top-factors: unknown actor", queryTopFactors(state, 77, FOREIGN)],
      ["top-factors: zero observer id", queryTopFactors(state, 1, { observerCountryId: 0 })],
    ];
    expect(results).toHaveLength(20);
    for (const [label, result] of results) {
      assertNoHiddenKeys(result, label);
    }
    // and the current-goal public result is explicitly marked public with null internals
    const goal: AicQueryResult<never> = queryCurrentGoal(state, 1, FOREIGN) as AicQueryResult<never>;
    expect(goal.status).toBe("ok");
    const view = (goal as { status: "ok"; view: { visibility: string; internals: unknown } }).view;
    expect(view.visibility).toBe("public");
    expect(view.internals).toBeNull();
  });

  it("gives the OWNER the internals block and the identical public fields", () => {
    const state = buildState();
    const ownerResult = queryCurrentGoal(state, 1, OWNER);
    const publicResult = queryCurrentGoal(state, 1, FOREIGN);
    expect(ownerResult.status).toBe("ok");
    expect(publicResult.status).toBe("ok");
    if (ownerResult.status === "ok" && publicResult.status === "ok") {
      expect(ownerResult.view.visibility).toBe("owner");
      expect(ownerResult.view.internals).toEqual({
        personality: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7],
        learningAccumulator: [0.01, -0.02, 0.03, -0.04, 0.05, -0.06, 0.07],
        pressure: [0.25, 0.5, 0.75, 0.1],
        cooldownUntilDay: 470,
        nextStrategicDay: 590,
        nextTacticalDay: 530,
      });
      // the owner copy carries the same public payload (goal, flags, ids);
      // only `internals` and the `visibility` marker differ, by design
      const strip = (view: object): Record<string, unknown> =>
        Object.fromEntries(Object.entries(view).filter(([k]) => k !== "internals" && k !== "visibility"));
      expect(strip(ownerResult.view)).toEqual(strip(publicResult.view));
    }
    // a foreign observer of ANOTHER foreign actor still gets nothing hidden
    assertNoHiddenKeys(queryCurrentGoal(state, 3, { observerCountryId: 8 }), "actor3 via country 8");
  });

  it("matches the tables: the active episode equals goalAt of activeGoalId", () => {
    const state = buildState();
    const result = queryCurrentGoal(state, 1, FOREIGN);
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      const record = state.actors.actorAt(1);
      expect(record).toBeDefined();
      if (record !== undefined) {
        expect(result.view.activeGoalId).toBe(record.activeGoalId);
        const goal = state.goals.goalAt(record.activeGoalId);
        expect(goal).toBeDefined();
        if (goal !== undefined) {
          expect(result.view.goalEpisode).toEqual({
            goalId: record.activeGoalId,
            typeCode: goal.typeCode,
            statusCode: goal.statusCode,
            fromDay: goal.fromDay,
            toDay: goal.toDay,
            reasonCode: goal.reasonCode,
          });
        }
      }
      expect(result.view.countryRef).toBe(OWNER_COUNTRY);
      expect(result.view.pathologyFlags).toBe(9);
    }
    // the goal-less actor: null episode, zero activeGoalId — not invented data
    const goalless = queryCurrentGoal(state, 2, OWNER);
    expect(goalless.status).toBe("ok");
    if (goalless.status === "ok") {
      expect(goalless.view.goalEpisode).toBeNull();
      expect(goalless.view.activeGoalId).toBe(0);
    }
  });

  it("sorts the goal history by (fromDay, goalId): the smaller id wins the tie", () => {
    const state = buildState();
    const history = queryGoalHistory(state, 1, FOREIGN);
    expect(history.status).toBe("ok");
    if (history.status === "ok") {
      expect(history.view).toHaveLength(2);
      const ids = history.view.map((e) => e.goalId);
      // both episodes opened on day 440 — the closed one got the smaller id
      const firstId = ids[0];
      const secondId = ids[1];
      expect(firstId).toBeDefined();
      expect(secondId).toBeDefined();
      if (firstId !== undefined && secondId !== undefined) {
        expect(firstId).toBeLessThan(secondId);
      }
      expect(history.view[0]?.fromDay).toBe(440);
      expect(history.view[1]?.fromDay).toBe(440);
    }
    // actor 3: chronological order across days (100 then 300)
    const h3 = queryGoalHistory(state, 3, FOREIGN);
    expect(h3.status).toBe("ok");
    if (h3.status === "ok") {
      expect(h3.view.map((e) => e.fromDay)).toEqual([100, 300]);
    }
    // the empty actor gets an empty history, not an error
    const empty = queryGoalHistory(state, 2, FOREIGN);
    expect(empty).toEqual({ status: "ok", view: [] });
  });

  it("returns the last decision's explanation level: 3 factors + remainder + alternatives", () => {
    const state = buildState();
    const decision = queryLastDecision(state, 1, FOREIGN);
    expect(decision.status).toBe("ok");
    if (decision.status === "ok") {
      const record = state.actors.actorAt(1);
      expect(record).toBeDefined();
      if (record !== undefined) expect(decision.view.decisionId).toBe(record.lastTraceRef);
      expect(decision.view.layerCode).toBe(2);
      expect(decision.view.factors).toEqual([
        { key: 2, contribution: 0.5 },
        { key: 5, contribution: 0.3 },
        { key: 0, contribution: 0.1 },
      ]);
      expect(decision.view.remainder).toBe(0.1);
      expect(decision.view.alternatives).toEqual([
        { key: 1, rejected: true, reasonCode: 1 },
        { key: 3, rejected: false, reasonCode: 0 },
      ]);
    }
    const factors = queryTopFactors(state, 1, FOREIGN);
    expect(factors.status).toBe("ok");
    if (factors.status === "ok") {
      expect(factors.view.factors).toHaveLength(3);
      expect(factors.view.remainder).toBe(0.1);
      expect(factors.view.decisionId).toBe(decision.status === "ok" ? decision.view.decisionId : 0);
    }
    // the decision-less actor: the total no-decision status, never a throw
    expect(queryLastDecision(state, 2, FOREIGN)).toEqual({ status: "no-decision" });
    expect(queryTopFactors(state, 2, FOREIGN)).toEqual({ status: "no-decision" });
  });

  it("answers unknown actors and malformed ids with the total unknown-actor status", () => {
    const state = buildState();
    for (const bad of [77, 0, -1, 2.5, Number.NaN, 0x1_0000_0000]) {
      expect(queryCurrentGoal(state, bad, FOREIGN)).toEqual({ status: "unknown-actor" });
      expect(queryGoalHistory(state, bad, FOREIGN)).toEqual({ status: "unknown-actor" });
      expect(queryLastDecision(state, bad, FOREIGN)).toEqual({ status: "unknown-actor" });
      expect(queryTopFactors(state, bad, FOREIGN)).toEqual({ status: "unknown-actor" });
    }
  });
});
