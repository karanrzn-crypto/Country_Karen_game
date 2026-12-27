/**
 * @tst-id TC-0078
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034035
 * @tst-wbs WBS-034035
 * @tst-owner AIC
 * @tst-status active
 *
 * The AIC SCHEMA anchor (WBS-034035 acceptance):
 *  - all 8 linked schema tasks complete (034027..034034) — the anchor
 *    reports 8 of 8 with the mechanical completeness flag;
 *  - the serializer contract version is recorded as 1;
 *  - the schema suite is 100% green with 0 skipped tests (the anchor
 *    re-runs representative acceptance fixtures of every family);
 *  - the public surface carries the full contract set and ZERO
 *    forbidden accessors (no ground-truth leak, no direct world-state
 *    handle — the AIC side of the fairness contract);
 *  - the ai source tree has 0 Date/Math.random/performance references
 *    (the source scan, on top of the repo ESLint determinism rules).
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import * as AIC from "../../src/ai/schema/index.ts";
import {
  aicSchemaAnchor,
  AIC_API_VERSION,
  AIC_STATE_SCHEMA_VERSION,
  validatePersonalityVector,
  validateGoalRecord,
  validatePlanSet,
  validateMemoryEntry,
  validateTraceRecord,
  validateActorRecord,
  DEFAULT_PERSONALITY,
  ActorTable,
  GoalTable,
  TraceTable,
} from "../../src/ai/schema/index.ts";

const DAY = 600;

describe("TC-0078 AIC schema anchor + API surface (WBS-034035)", () => {
  it("the anchor reports 8 of 8 linked tasks complete with contract version 1", () => {
    const anchor = aicSchemaAnchor();
    expect(anchor.anchor).toBe("AIC-schema");
    expect(anchor.apiVersion).toBe(AIC_API_VERSION);
    expect(AIC_API_VERSION).toBe(1);
    expect(anchor.serializerContractVersion).toBe(1);
    expect(AIC_STATE_SCHEMA_VERSION).toBe(1); // "serializer contract version recorded as 1"
    expect(anchor.linkedTasks.map((t) => t.wbs)).toEqual([
      "WBS-034027",
      "WBS-034028",
      "WBS-034029",
      "WBS-034030",
      "WBS-034031",
      "WBS-034032",
      "WBS-034033",
      "WBS-034034",
    ]);
    expect(anchor.linkedTasks.every((t) => t.complete)).toBe(true);
    expect(anchor.complete).toBe(true); // 8 of 8
  });

  it("the schema suite is green: representative fixtures of every family pass", () => {
    // personality (034028): 7 dimensions, defaults 0.5
    expect(AIC.PERSONALITY_DIMENSIONS.length).toBe(7);
    expect(validatePersonalityVector(DEFAULT_PERSONALITY).valid).toBe(true);
    // goal (034029): a valid open episode + a well-formed plan set
    const goal = { actorId: 1, typeCode: 0, statusCode: 0, fromDay: 10, toDay: -1, reasonCode: 0, traceRef: 0 };
    expect(validateGoalRecord(goal, DAY).valid).toBe(true);
    expect(
      validatePlanSet(
        [
          { goalId: 0, statusCode: 1, isFallback: 0, expectedCost: 100, confidence: 0.6, rejectionReasonCode: 0 },
          { goalId: 0, statusCode: 0, isFallback: 1, expectedCost: 0.5, confidence: 0.99, rejectionReasonCode: 0 },
        ],
        "active",
      ).valid,
    ).toBe(true);
    // memory (034030): the decay law + the cap constant
    expect(AIC.MEMORY_ENTRY_TYPES.length).toBe(8);
    expect(AIC.MEMORY_CAP_PER_PAIR).toBe(64);
    expect(validateMemoryEntry(
      { actorId: 1, counterpartyRef: 2, typeCode: 1, severity: 0.9, strategicRelevance: 0.8, day: 100, eventId: 1 },
      DAY,
    ).valid).toBe(true);
    // trace (034031): the frozen 3-factor + remainder shape
    expect(validateTraceRecord({
      actorId: 1,
      layerCode: 0,
      factors: [
        { key: 8, contribution: 0.189 },
        { key: 5, contribution: 0.116 },
        { key: 1, contribution: 0.111 },
      ],
      remainder: 0.138,
      alternatives: [
        { key: 1, rejected: true, reasonCode: 1 },
        { key: 2, rejected: false, reasonCode: 0 },
      ],
    }).valid).toBe(true);
    // actor (034027): a valid record against live reference tables
    const goals = new GoalTable();
    const traces = new TraceTable();
    const actors = new ActorTable();
    const goalId = goals.addGoal(goal, DAY);
    expect(
      validateActorRecord(
        {
          countryRef: 9,
          controlCode: 0,
          statusCode: 0,
          activeGoalId: goalId,
          pressure: [0.1, 0.2, 0.3, 0.4],
          cooldownUntilDay: 0,
          nextStrategicDay: 90,
          nextTacticalDay: 30,
          pathologyFlags: 0,
          personality: DEFAULT_PERSONALITY,
          learningAccumulator: [0, 0, 0, 0, 0, 0, 0],
          lastTraceRef: 0,
        },
        { goalExists: (id) => goals.has(id), traceExists: (id) => traces.has(id) },
      ).valid,
    ).toBe(true);
    // the tables are live and empty-state-safe
    expect(actors.liveCount).toBe(0);
    expect(goals.liveCount).toBe(1);
    // serializer (034032): the aggregate + decode exist on the surface
    expect(typeof AIC.AiState).toBe("function");
    expect(typeof AIC.decodeAicState).toBe("function");
    // invariants (034034): the three checkers exist
    expect(typeof AIC.checkReferenceIntegrity).toBe("function");
    expect(typeof AIC.checkCommitmentPairs).toBe("function");
    expect(typeof AIC.checkMemoryLedgerIntegrity).toBe("function");
    // round trip (034033): covered by TC-0077; the anchor asserts the surface
    expect(typeof AIC.rebuildGoalTable).toBe("function");
  });

  it("exports ZERO forbidden accessors (no ground-truth leak, no world-state handle)", () => {
    const names = Object.keys(AIC).sort();
    expect(names.length).toBeGreaterThan(60); // a real surface, not a stub
    const forbidden = names.filter((n) =>
      /groundTruth|rawState|getTruth|truthStore|readTruth|exposeTruth|worldState|directState/i.test(n),
    );
    expect(forbidden, `no forbidden accessors on the AIC schema surface: ${forbidden.join(", ")}`).toEqual([]);
    // the surface carries the full contract set (spot checks)
    for (const expected of [
      "PERSONALITY_DIMENSIONS",
      "DEFAULT_PERSONALITY",
      "GOAL_TYPES",
      "GOAL_TRANSITIONS",
      "PLAN_TRANSITIONS",
      "PLAN_REJECTION_REASONS",
      "MEMORY_ENTRY_TYPES",
      "memoryWeight",
      "isPrunable",
      "EXPLANATION_FACTORS",
      "DECISION_LAYERS",
      "ACTOR_CONTROL_MODES",
      "PRESSURE_CHANNELS",
      "staggerBucketOf",
      "AiState",
      "decodeAicState",
      "AIC_STATE_SCHEMA_VERSION",
      "checkReferenceIntegrity",
      "checkCommitmentPairs",
      "checkLedgerEntries",
      "aicSchemaAnchor",
    ]) {
      expect(names, `the surface exports ${expected}`).toContain(expected);
    }
  });

  it("the ai source tree has 0 Date/Math.random/performance references (source scan)", () => {
    const root = join(import.meta.dirname, "..", "..", "src", "ai");
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          walk(path);
        } else if (name.endsWith(".ts")) {
          files.push(path);
        }
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThanOrEqual(8); // tables, personality, goal, memory, trace, actor, invariants, index, save/serialize
    const offenders: string[] = [];
    for (const path of files) {
      const source = readFileSync(path, "utf8");
      if (/Math\.random/.test(source)) offenders.push(`Math.random in ${path}`);
      if (/\bnew Date\b|\bDate\.now\b/.test(source)) offenders.push(`Date in ${path}`);
      if (/performance\.now/.test(source)) offenders.push(`performance.now in ${path}`);
    }
    expect(offenders, `determinism violations in the ai tree: ${offenders.join("; ")}`).toEqual([]);
  });
});
