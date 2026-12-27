/**
 * @tst-id TC-0071
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034027
 * @tst-wbs WBS-034027
 * @tst-owner AIC
 * @tst-status active
 *
 * The AI actor record schema with field validators (WBS-034027
 * acceptance):
 *  - the validator REJECTS 100% of 40 malformed fixtures (out-of-range
 *    values, dangling goal ids, a missing owner country, a player with
 *    an active AI goal, bad enum codes, non-finite accumulators, a
 *    dangling trace reference, …);
 *  - it ACCEPTS all 20 valid fixtures (boundary personalities, all
 *    control modes, no-goal actors, full pressure ranges);
 *  - no field lacks a validator (every one of the 12 record fields has
 *    at least one dedicated rejection fixture here);
 *  - the table round-trips rows (addActor/actorAt), restores under
 *    ORIGINAL ids, and the point-updates revalidate.
 */
import { describe, expect, it } from "vitest";
import {
  validateActorRecord,
  assertActorRecord,
  ActorTable,
  staggerBucketOf,
  STAGGER_BUCKETS,
  ACTOR_TABLE_COLUMNS,
  PRESSURE_CHANNELS,
} from "../../src/ai/schema/actor.ts";
import type { ActorRecord, ActorReferenceContext } from "../../src/ai/schema/actor.ts";
import { GoalTable } from "../../src/ai/schema/goal.ts";
import { TraceTable } from "../../src/ai/schema/trace.ts";
import { DEFAULT_PERSONALITY } from "../../src/ai/schema/personality.ts";

const DAY = 500;

/** The reference context over one real goal + trace table. */
function makeContext(goals: GoalTable, traces: TraceTable): ActorReferenceContext {
  return {
    goalExists: (goalId: number): boolean => goals.has(goalId),
    traceExists: (traceId: number): boolean => traces.has(traceId),
  };
}

/** A baseline valid actor (mutated per fixture). */
function baseActor(overrides: Partial<ActorRecord> = {}): ActorRecord {
  return {
    countryRef: 7,
    controlCode: 0, // AI
    statusCode: 0, // active
    activeGoalId: 0,
    pressure: [0.25, 0.5, 0.75, 0.1],
    cooldownUntilDay: 10,
    nextStrategicDay: 90,
    nextTacticalDay: 30,
    pathologyFlags: 0,
    personality: [...DEFAULT_PERSONALITY],
    learningAccumulator: [0, 0, 0, 0, 0, 0, 0],
    lastTraceRef: 0,
    ...overrides,
  };
}

describe("TC-0071 actor record schema + validators (WBS-034027)", () => {
  const goals = new GoalTable();
  const traces = new TraceTable();
  const ctx = makeContext(goals, traces);
  // two live goals (ids 0 and 1) and one live trace (id 0) for reference fixtures
  goals.addGoal(
    { actorId: 0, typeCode: 0, statusCode: 0, fromDay: 10, toDay: -1, reasonCode: 0, traceRef: 0 },
    DAY,
  );
  goals.addGoal(
    { actorId: 0, typeCode: 3, statusCode: 0, fromDay: 20, toDay: -1, reasonCode: 0, traceRef: 0 },
    DAY,
  );
  traces.addTrace({
    actorId: 0,
    layerCode: 0,
    factors: [
      { key: 0, contribution: 0.5 },
      { key: 1, contribution: 0.3 },
      { key: 2, contribution: 0.1 },
    ],
    remainder: 0.1,
    alternatives: [
      { key: 1, rejected: true, reasonCode: 1 },
      { key: 2, rejected: false, reasonCode: 0 },
    ],
  });

  it("accepts all 20 valid fixtures (boundaries included, 0 false rejections)", () => {
    const valid: ActorRecord[] = [
      baseActor(), // baseline AI actor
      baseActor({ controlCode: 1, activeGoalId: 0 }), // player — no AI goal (DEC-002)
      baseActor({ controlCode: 2 }), // suspended
      baseActor({ statusCode: 1 }), // suspended status
      baseActor({ statusCode: 2 }), // archived status
      baseActor({ personality: [0, 0, 0, 0, 0, 0, 0] }), // all-min personality (edge case 11)
      baseActor({ personality: [1, 1, 1, 1, 1, 1, 1] }), // all-max personality
      baseActor({ pressure: [0, 0, 0, 0] }), // zero pressure
      baseActor({ pressure: [1, 1, 1, 1] }), // saturated pressure
      baseActor({ pathologyFlags: 0b1010_1010 }), // 4 pathology flags set
      baseActor({ pathologyFlags: 255 }), // all 8 flags
      baseActor({ activeGoalId: 0 }), // no goal chosen yet
      baseActor({ learningAccumulator: [-1.5, 2.5, 0, 0.25, 10, -10, 1e6] }), // accumulators are unclamped finite
      baseActor({ cooldownUntilDay: 0, nextStrategicDay: 0, nextTacticalDay: 0 }), // day 0 everywhere
      baseActor({ countryRef: 1 }), // smallest legal owner ref
      baseActor({ countryRef: 0xffff_ffff }), // largest legal owner ref
      baseActor({ activeGoalId: 0, lastTraceRef: 0 }),
      baseActor({ controlCode: 0, statusCode: 2 }), // AI actor, archived (dissolution edge case 2)
      baseActor({ pressure: [0.45, 0.70, 0.13, 0.99] }), // reaction + immediate thresholds
      baseActor({ personality: [0.5, 0.25, 0.75, 0.1, 0.9, 0.33, 0.67] }),
    ];
    expect(valid.length).toBe(20);
    for (const record of valid) {
      const report = validateActorRecord(record, ctx);
      expect(report.valid, `unexpected rejection: ${JSON.stringify(report.issues)}`).toBe(true);
      expect(() => assertActorRecord(record, ctx)).not.toThrow();
    }
  });

  it("rejects 100% of the 40 malformed fixtures (every field has a rejection)", () => {
    const malformed: unknown[] = [
      // missing owner country (countryRef 0 / missing) — 2
      baseActor({ countryRef: 0 }),
      { ...baseActor(), countryRef: undefined },
      // countryRef out of u32 / non-integer — 2
      baseActor({ countryRef: -1 }),
      baseActor({ countryRef: 1.5 }),
      // controlCode out of table — 2
      baseActor({ controlCode: 3 }),
      baseActor({ controlCode: -1 }),
      // statusCode out of table — 2
      baseActor({ statusCode: 3 }),
      baseActor({ statusCode: 99 }),
      // activeGoalId dangling (resolves nowhere) — 2
      baseActor({ activeGoalId: 424242 }),
      baseActor({ activeGoalId: 12345 }),
      // player with an active AI goal (DEC-002) — the goal RESOLVES, so the
      // player-rule itself fires — 2
      baseActor({ controlCode: 1, activeGoalId: 1 }),
      baseActor({ controlCode: 1, activeGoalId: 999999 }),
      // pressure: wrong width + out of range + non-finite — 5
      baseActor({ pressure: [0.5, 0.5, 0.5] as never }),
      baseActor({ pressure: [0.5, 0.5, 0.5, 0.5, 0.5] as never }),
      baseActor({ pressure: [0.5, -0.01, 0.5, 0.5] }),
      baseActor({ pressure: [0.5, 1.01, 0.5, 0.5] }),
      baseActor({ pressure: [Number.NaN, 0.5, 0.5, 0.5] }),
      // cadence days: negative / fractional / above int32 ceiling — 4
      baseActor({ cooldownUntilDay: -1 }),
      baseActor({ nextStrategicDay: 0.5 }),
      baseActor({ nextTacticalDay: 0x8000_0000 }),
      baseActor({ cooldownUntilDay: Number.NaN }),
      // pathology bitmask beyond 8 flags — 2
      baseActor({ pathologyFlags: 256 }),
      baseActor({ pathologyFlags: -1 }),
      // personality: wrong width + out of range — 3
      baseActor({ personality: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] as never }),
      baseActor({ personality: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.5] }),
      baseActor({ personality: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5] }),
      // learning accumulator: wrong width + non-finite — 3
      baseActor({ learningAccumulator: [0, 0, 0, 0, 0, 0] as never }),
      baseActor({ learningAccumulator: [0, 0, 0, 0, 0, 0, Number.NaN] }),
      baseActor({ learningAccumulator: [0, 0, 0, 0, 0, 0, Number.POSITIVE_INFINITY] }),
      // lastTraceRef dangling + non-u32 — 3
      baseActor({ lastTraceRef: 777777 }),
      baseActor({ lastTraceRef: -2 }),
      baseActor({ lastTraceRef: 0.5 }),
      // shape: unknown field + missing field + not an object — 3
      { ...baseActor(), extraField: 1 },
      { ...baseActor(), pressure: undefined },
      "not-an-object",
      // non-finite pressure channel — 1
      baseActor({ pressure: [0.5, 0.5, Number.POSITIVE_INFINITY, 0.5] }),
      // goal ref non-u32 (fractional / negative) — 2
      baseActor({ activeGoalId: 0.5 }),
      baseActor({ activeGoalId: -1 }),
      // fractional enum code — 1
      baseActor({ controlCode: 0.5 }),
      // personality not an array — 1
      baseActor({ personality: "balanced" as never }),
    ];
    expect(malformed.length).toBe(40);
    for (const record of malformed) {
      const report = validateActorRecord(record, ctx);
      expect(report.valid, `a malformed fixture was ACCEPTED: ${JSON.stringify(record)}`).toBe(false);
      expect(report.issues.length).toBeGreaterThan(0);
      expect(report.issues[0]?.code).toMatch(/^AIC-ACTOR-/);
    }
  });

  it("resolves a live goal and a live trace (the reference context works)", () => {
    // goal ids 1, 2 and trace id 1 exist in the fixtures above (0 = none, never an id)
    expect(ctx.goalExists(0)).toBe(false); // 0 is the reserved null reference
    expect(ctx.goalExists(1)).toBe(true);
    expect(ctx.goalExists(2)).toBe(true);
    expect(ctx.goalExists(3)).toBe(false);
    expect(ctx.traceExists(0)).toBe(false);
    expect(ctx.traceExists(1)).toBe(true);
    expect(ctx.traceExists(2)).toBe(false);
    const withRefs = baseActor({ activeGoalId: 2, lastTraceRef: 1 });
    expect(validateActorRecord(withRefs, ctx).valid).toBe(true);
    expect(validateActorRecord(baseActor({ activeGoalId: 3 }), ctx).valid).toBe(false);
    expect(validateActorRecord(baseActor({ lastTraceRef: 2 }), ctx).valid).toBe(false);
  });

  it("round-trips rows through the table and restores under ORIGINAL ids", () => {
    const table = new ActorTable(4);
    const localGoals = new GoalTable();
    const localTraces = new TraceTable();
    const localCtx = makeContext(localGoals, localTraces);
    const id0 = table.addActor(baseActor({ countryRef: 11 }), localCtx);
    const id1 = table.addActor(baseActor({ countryRef: 12, controlCode: 1 }), localCtx);
    expect(id0).toBe(1); // ids start at 1 — 0 is the reserved null reference
    expect(id1).toBe(2);
    expect(table.liveCount).toBe(2);
    expect(table.actorAt(id0)?.countryRef).toBe(11);
    expect(table.actorAt(id1)?.controlCode).toBe(1);
    expect(table.actorAt(999)).toBeUndefined();
    // restore under original ids, ascending, allocator advanced
    const restored = new ActorTable(4);
    restored.insertRestored(50, baseActor({ countryRef: 13 }), localCtx);
    expect(restored.nextActorId).toBe(51);
    expect(() => restored.insertRestored(49, baseActor({ countryRef: 14 }), localCtx)).toThrowError(/AIC-RESTORE-ORDER/);
    expect(() => restored.insertRestored(10, baseActor({ countryRef: 15 }), localCtx)).toThrowError(/AIC-RESTORE-ORDER/);
  });

  it("revalidates the point-updates (pressure range, goal resolution, enums)", () => {
    const table = new ActorTable(4);
    const localGoals = new GoalTable();
    const localTraces = new TraceTable();
    const localCtx = makeContext(localGoals, localTraces);
    const actorId = table.addActor(baseActor(), localCtx);
    table.setPressure(actorId, "economic", 0.9);
    expect(table.actorAt(actorId)?.pressure[0]).toBe(0.9);
    expect(() => table.setPressure(actorId, "economic", 1.5)).toThrowError(/AIC-ACTOR-PRESSURE-RANGE/);
    expect(() => table.setPressure(actorId, "military", -0.1)).toThrowError(/AIC-ACTOR-PRESSURE-RANGE/);
    // the goal pointer must resolve — a dangling pointer rejects
    expect(() => table.setActiveGoal(actorId, 424242, localCtx)).toThrowError(/AIC-ACTOR-GOAL-DANGLING/);
    const goalId = localGoals.addGoal(
      { actorId, typeCode: 3, statusCode: 0, fromDay: 5, toDay: -1, reasonCode: 0, traceRef: 0 },
      DAY,
    );
    table.setActiveGoal(actorId, goalId, localCtx);
    expect(table.actorAt(actorId)?.activeGoalId).toBe(goalId);
    // a player actor never gets a goal
    table.setControlMode(actorId, "player");
    expect(() => table.setActiveGoal(actorId, goalId, localCtx)).toThrowError(/AIC-ACTOR-PLAYER-GOAL/);
    // enum setters reject unknown members
    expect(() => table.setControlMode(actorId, "cheat" as never)).toThrowError(/AIC-ACTOR-CONTROL/);
    expect(() => table.setStatus(actorId, "sleeping" as never)).toThrowError(/AIC-ACTOR-STATUS/);
    // day + flag setters enforce their ranges
    expect(() => table.setCooldownUntilDay(actorId, -5)).toThrowError(/AIC-ACTOR-DAY/);
    expect(() => table.setPathologyFlags(actorId, 512)).toThrowError(/AIC-ACTOR-PATHOLOGY/);
    table.setNextReviewDays(actorId, 120, 60);
    expect(table.actorAt(actorId)?.nextStrategicDay).toBe(120);
    expect(() => table.setLastTrace(actorId, 31337, localCtx)).toThrowError(/AIC-ACTOR-TRACE-DANGLING/);
  });

  it("derives the stagger bucket (actorId mod 30) and never stores it", () => {
    expect(STAGGER_BUCKETS).toBe(30);
    expect(staggerBucketOf(0)).toBe(0);
    expect(staggerBucketOf(29)).toBe(29);
    expect(staggerBucketOf(30)).toBe(0);
    expect(staggerBucketOf(74)).toBe(14);
    // the 27-column layout has no staggerBucket column
    expect(ACTOR_TABLE_COLUMNS.length).toBe(27);
    expect(ACTOR_TABLE_COLUMNS.some((c) => c.name.includes("stagger"))).toBe(false);
    expect(ACTOR_TABLE_COLUMNS.some((c) => c.name.includes("bucket"))).toBe(false);
    // the pressure channels are the frozen 4
    expect(PRESSURE_CHANNELS).toEqual(["economic", "political", "military", "food"]);
  });
});
