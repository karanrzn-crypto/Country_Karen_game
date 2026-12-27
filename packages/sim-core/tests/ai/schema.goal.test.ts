/**
 * @tst-id TC-0072
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034029
 * @tst-wbs WBS-034029
 * @tst-owner AIC
 * @tst-status active
 *
 * The goal and plan record schemas with status transitions (WBS-034029
 * acceptance):
 *  - 4 goal statuses with the frozen transition table; 0 illegal
 *    transitions accepted across 30 negative fixtures (all 13 illegal
 *    status pairs on the record path + on the table API + malformed
 *    reason/status alignments);
 *  - the closed 12-entry goal-type table;
 *  - the plan lifecycle (proposed → active → 4 terminals) with the
 *    closed 5-entry rejection-reason table — a reason only rides a
 *    never-selected plan, and the confidence-below-floor reason must
 *    match the facts;
 *  - 2-4 plan slots per goal enforced (validatePlanSet: exactly one
 *    fallback, exactly one active plan under an open goal, no open
 *    plans under a closed goal);
 *  - the goal/plan tables round-trip and restore under ORIGINAL ids.
 */
import { describe, expect, it } from "vitest";
import {
  GOAL_TYPES,
  GOAL_STATUSES,
  GOAL_TRANSITIONS,
  GOAL_END_REASONS,
  OPEN_GOAL_TO_DAY,
  PLAN_STATUSES,
  PLAN_REJECTION_REASONS,
  PLAN_SLOT_MIN,
  PLAN_SLOT_MAX,
  isLegalGoalTransition,
  isLegalPlanTransition,
  validateGoalRecord,
  validatePlanRecord,
  validatePlanSet,
  GoalTable,
  PlanTable,
} from "../../src/ai/schema/goal.ts";
import type { GoalRecord, GoalStatus, PlanRecord } from "../../src/ai/schema/goal.ts";

const DAY = 400;

function baseGoal(overrides: Partial<GoalRecord> = {}): GoalRecord {
  return {
    actorId: 3,
    typeCode: 0,
    statusCode: 0, // active
    fromDay: 10,
    toDay: OPEN_GOAL_TO_DAY,
    reasonCode: 0, // none
    traceRef: 0,
    ...overrides,
  };
}

function basePlan(overrides: Partial<PlanRecord> = {}): PlanRecord {
  return {
    goalId: 0,
    statusCode: 0, // proposed
    isFallback: 0,
    expectedCost: 100,
    confidence: 0.6,
    rejectionReasonCode: 0,
    ...overrides,
  };
}

describe("TC-0072 goal + plan schemas with status transitions (WBS-034029)", () => {
  it("has the closed tables: 12 goal types, 4 goal statuses, 5 rejection reasons", () => {
    expect(GOAL_TYPES.length).toBe(12);
    expect(GOAL_TYPES.map((t) => t.key)).toEqual([
      "food-security",
      "industrialization",
      "regional-influence",
      "territorial-claims",
      "debt-reduction",
      "military-modernization",
      "regime-survival",
      "economic-growth-diversification",
      "trade-market-access",
      "energy-security",
      "technological-progress",
      "domestic-stability-legitimacy",
    ]);
    expect(GOAL_STATUSES).toEqual(["active", "switched", "completed", "abandoned"]);
    expect(PLAN_STATUSES).toEqual(["proposed", "active", "achieved", "failed", "superseded", "cancelled"]);
    expect(PLAN_REJECTION_REASONS).toEqual([
      "none",
      "cost-above-ceiling",
      "confidence-below-floor",
      "commitment-conflict",
      "gate-likely-blocked",
      "capacity-insufficient",
    ]);
    expect(GOAL_END_REASONS).toEqual(["none", "hysteresis", "forced-survival", "completed", "abandoned"]);
  });

  it("the goal transition table allows exactly active → switched|completed|abandoned", () => {
    expect(GOAL_TRANSITIONS.active).toEqual(["switched", "completed", "abandoned"]);
    expect(GOAL_TRANSITIONS.switched).toEqual([]);
    expect(GOAL_TRANSITIONS.completed).toEqual([]);
    expect(GOAL_TRANSITIONS.abandoned).toEqual([]);
    let legal = 0;
    for (const from of GOAL_STATUSES) {
      for (const to of GOAL_STATUSES) {
        if (isLegalGoalTransition(from, to)) legal += 1;
      }
    }
    expect(legal).toBe(3); // exactly 3 legal edges — everything else is illegal
  });

  it("rejects all 30 illegal-transition fixtures (0 illegal transitions accepted)", () => {
    const illegalPairs: [GoalStatus, GoalStatus][] = [];
    for (const from of GOAL_STATUSES) {
      for (const to of GOAL_STATUSES) {
        if (isLegalGoalTransition(from, to)) continue; // self-loops ARE illegal transitions
        illegalPairs.push([from, to]);
      }
    }
    expect(illegalPairs.length).toBe(13); // 16 pairs - 3 legal = 13 (incl. 4 self-loops)
    let rejected = 0;
    // 13 via the table API (a closed episode cannot move again)
    const goals = new GoalTable();
    const reasonFor: Record<GoalStatus, number> = {
      active: 0,
      switched: GOAL_END_REASONS.indexOf("hysteresis"),
      completed: GOAL_END_REASONS.indexOf("completed"),
      abandoned: GOAL_END_REASONS.indexOf("abandoned"),
    };
    for (const [from, to] of illegalPairs) {
      const closed = from !== "active";
      const id = goals.addGoal(
        baseGoal({
          statusCode: GOAL_STATUSES.indexOf(from),
          toDay: closed ? 40 : OPEN_GOAL_TO_DAY,
          reasonCode: reasonFor[from],
        }),
        DAY,
      );
      if (!closed) {
        // an active episode first closes legally, then the terminal must not move
        goals.applyGoalStatus(id, to === "switched" ? "completed" : "switched", "hysteresis", 50, 0);
      }
      expect(() => goals.applyGoalStatus(id, to, "hysteresis", 60, 0)).toThrowError(/AIC-GOAL-TRANSITION/);
      rejected += 1;
    }
    // the remaining 17: status/reason misalignment + shape violations on records
    const misaligned: unknown[] = [
      baseGoal({ statusCode: 1, toDay: 40, reasonCode: 0 }), // switched without a reason
      baseGoal({ statusCode: 1, toDay: 40, reasonCode: 3 }), // switched with reason "completed"
      baseGoal({ statusCode: 2, toDay: 40, reasonCode: 1 }), // completed with reason "hysteresis"
      baseGoal({ statusCode: 3, toDay: 40, reasonCode: 2 }), // abandoned with reason "forced-survival"
      baseGoal({ statusCode: 0, reasonCode: 1 }), // active with a close reason
      baseGoal({ statusCode: 0, toDay: 40 }), // active with a closing day
      baseGoal({ statusCode: 1, toDay: OPEN_GOAL_TO_DAY, reasonCode: 1 }), // closed with the open sentinel
      baseGoal({ statusCode: 1, toDay: 5, reasonCode: 1 }), // closes before it opens (fromDay 10)
      baseGoal({ statusCode: 1, toDay: DAY + 5, reasonCode: 1 }), // closes in the future
      baseGoal({ fromDay: DAY + 1 }), // opens in the future
      baseGoal({ typeCode: 12 }), // type out of the closed 12-entry table
      baseGoal({ typeCode: -1 }),
      baseGoal({ statusCode: 4 }), // status out of the 4-entry table
      baseGoal({ reasonCode: 5 }), // reason out of the 5-entry table
      baseGoal({ actorId: -1 }), // owner not a u32
      baseGoal({ traceRef: 0.5 }), // trace ref not a u32
      { ...baseGoal(), fromDay: undefined }, // missing field
    ];
    for (const record of misaligned) {
      const report = validateGoalRecord(record, DAY);
      expect(report.valid, `a misaligned goal fixture was ACCEPTED: ${JSON.stringify(record)}`).toBe(false);
      rejected += 1;
    }
    expect(rejected).toBe(30); // 13 + 17 negative fixtures, all rejected — 100%
  });

  it("applies the legal transitions with the aligned reasons (hysteresis + forced reflex)", () => {
    const goals = new GoalTable();
    const id = goals.addGoal(baseGoal(), DAY);
    goals.applyGoalStatus(id, "switched", "hysteresis", 200, 0);
    let row = goals.goalAt(id);
    expect(row?.statusCode).toBe(GOAL_STATUSES.indexOf("switched"));
    expect(row?.toDay).toBe(200);
    expect(row?.reasonCode).toBe(GOAL_END_REASONS.indexOf("hysteresis"));
    // a fresh episode for the forced regime-survival reflex (the single exception)
    const id2 = goals.addGoal(baseGoal({ typeCode: 6, fromDay: 200 }), DAY);
    goals.applyGoalStatus(id2, "switched", "forced-survival", 260, 0);
    row = goals.goalAt(id2);
    expect(row?.reasonCode).toBe(GOAL_END_REASONS.indexOf("forced-survival"));
    // completed + abandoned close their episodes too
    const id3 = goals.addGoal(baseGoal({ fromDay: 260 }), DAY);
    goals.applyGoalStatus(id3, "completed", "completed", 300, 0);
    expect(goals.goalAt(id3)?.reasonCode).toBe(GOAL_END_REASONS.indexOf("completed"));
    const id4 = goals.addGoal(baseGoal({ fromDay: 300 }), DAY);
    goals.applyGoalStatus(id4, "abandoned", "abandoned", 350, 0);
    expect(goals.goalAt(id4)?.statusCode).toBe(GOAL_STATUSES.indexOf("abandoned"));
    expect(goals.goalIdsOfActor(3)).toEqual([id, id2, id3, id4]);
  });

  it("plan lifecycle: proposed → active → terminals; a reason only rides a proposal", () => {
    let legal = 0;
    for (const from of PLAN_STATUSES) {
      for (const to of PLAN_STATUSES) {
        if (isLegalPlanTransition(from, to)) legal += 1;
      }
    }
    expect(legal).toBe(5); // proposed→active + active→4 terminals
    const plans = new PlanTable();
    const id = plans.addPlan(basePlan());
    plans.applyPlanStatus(id, "active");
    expect(plans.planAt(id)?.statusCode).toBe(PLAN_STATUSES.indexOf("active"));
    // a selected plan dropped its rejection reason (if it ever had one)
    for (const terminal of ["achieved", "failed", "superseded", "cancelled"] as const) {
      const pid = plans.addPlan(basePlan({ goalId: 9 }));
      plans.applyPlanStatus(pid, "active");
      plans.applyPlanStatus(pid, terminal);
      expect(plans.planAt(pid)?.statusCode).toBe(PLAN_STATUSES.indexOf(terminal));
    }
    // illegal moves reject: terminal → anything, proposed → terminal, self-loops
    plans.applyPlanStatus(id, "achieved"); // the legal close first
    expect(() => plans.applyPlanStatus(id, "active")).toThrowError(/AIC-PLAN-TRANSITION/); // a terminal has no outgoing edge
    const prop = plans.addPlan(basePlan({ goalId: 10 }));
    expect(() => plans.applyPlanStatus(prop, "achieved")).toThrowError(/AIC-PLAN-TRANSITION/); // proposed → terminal
    expect(() => plans.applyPlanStatus(prop, "proposed")).toThrowError(/AIC-PLAN-TRANSITION/); // self-loop
    // the rejection reason lands on a proposal only
    plans.rejectPlan(prop, "cost-above-ceiling");
    expect(plans.planAt(prop)?.rejectionReasonCode).toBe(1);
    expect(() => plans.rejectPlan(id, "cost-above-ceiling")).toThrowError(/AIC-PLAN-REJECT-STATUS/); // active plan
    // the reason must match the facts: confidence-below-floor with confidence above the floor rejects
    const confident = plans.addPlan(basePlan({ goalId: 11, confidence: 0.9 }));
    expect(validatePlanRecord(basePlan({ confidence: 0.9, rejectionReasonCode: 2 })).valid).toBe(false);
    expect(() => plans.rejectPlan(confident, "confidence-below-floor")).toThrowError(/AIC-PLAN-REASON-STATUS/);
    // and the honest rejection passes: confidence below the floor + the matching reason
    expect(validatePlanRecord(basePlan({ confidence: 0.2, rejectionReasonCode: 2 })).valid).toBe(true);
  });

  it("enforces 2-4 plan slots per goal with exactly one fallback and one active", () => {
    expect(PLAN_SLOT_MIN).toBe(2);
    expect(PLAN_SLOT_MAX).toBe(4);
    const active = basePlan({ statusCode: 1, isFallback: 0 }); // active, cost-bearing
    const fallback = basePlan({ isFallback: 1, expectedCost: 0.5, confidence: 0.99 }); // the hold plan
    const rejectedAlt = basePlan({ rejectionReasonCode: 1 }); // never selected
    // 2 slots: valid
    expect(validatePlanSet([active, fallback], "active").valid).toBe(true);
    // 3 and 4 slots: valid
    expect(validatePlanSet([active, fallback, rejectedAlt], "active").valid).toBe(true);
    expect(validatePlanSet([active, fallback, rejectedAlt, basePlan({ confidence: 0.4 })], "active").valid).toBe(true);
    // 1 slot and 5 slots: SIZE violations
    expect(validatePlanSet([active], "active").issues.some((i) => i.code === "AIC-PLAN-SET-SIZE")).toBe(true);
    expect(
      validatePlanSet([active, fallback, rejectedAlt, basePlan(), basePlan({ confidence: 0.7 })], "active").issues.some(
        (i) => i.code === "AIC-PLAN-SET-SIZE",
      ),
    ).toBe(true);
    // no fallback / two fallbacks
    expect(validatePlanSet([active, rejectedAlt], "active").issues.some((i) => i.code === "AIC-PLAN-SET-NO-FALLBACK")).toBe(true);
    expect(
      validatePlanSet([active, fallback, basePlan({ isFallback: 1 })], "active").issues.some((i) => i.code === "AIC-PLAN-SET-MULTI-FALLBACK"),
    ).toBe(true);
    // no active plan under an open goal / two active plans
    expect(validatePlanSet([basePlan(), fallback], "active").issues.some((i) => i.code === "AIC-PLAN-SET-NO-ACTIVE")).toBe(true);
    expect(
      validatePlanSet([active, fallback, basePlan({ statusCode: 1 })], "active").issues.some((i) => i.code === "AIC-PLAN-SET-MULTI-ACTIVE"),
    ).toBe(true);
    // open plans under a closed goal
    expect(
      validatePlanSet([active, fallback], "completed").issues.some((i) => i.code === "AIC-PLAN-SET-OPEN-UNDER-CLOSED-GOAL"),
    ).toBe(true);
    // a fully terminal set under a closed goal is valid
    const achieved = basePlan({ statusCode: 2 });
    const cancelled = basePlan({ isFallback: 1, statusCode: 5 });
    expect(validatePlanSet([achieved, cancelled], "completed").valid).toBe(true);
  });

  it("round-trips rows and restores under ORIGINAL ids (goal + plan tables)", () => {
    const goals = new GoalTable(4);
    const plans = new PlanTable(4);
    const g0 = goals.addGoal(baseGoal(), DAY);
    const g1 = goals.addGoal(baseGoal({ actorId: 4, typeCode: 6 }), DAY);
    expect(g0).toBe(1); // ids start at 1 — 0 is the reserved null reference
    expect(g1).toBe(2);
    expect(goals.goalAt(g1)?.typeCode).toBe(6);
    const p0 = plans.addPlan(basePlan({ goalId: g0, statusCode: 1 }));
    expect(plans.planIdsOfGoal(g0)).toEqual([p0]);
    // restore under original ids, ascending; ids never reused
    const restored = new GoalTable(4);
    restored.insertRestored(70, baseGoal({ actorId: 9 }), DAY);
    expect(restored.nextGoalId).toBe(71);
    expect(() => restored.insertRestored(70, baseGoal({ actorId: 9 }), DAY)).toThrowError(/AIC-RESTORE-ORDER/);
    const restoredPlans = new PlanTable(4);
    restoredPlans.insertRestored(5, basePlan({ goalId: 70 }));
    expect(restoredPlans.nextPlanId).toBe(6);
    expect(restoredPlans.planIdsOfGoal(70)).toEqual([5]);
  });
});
