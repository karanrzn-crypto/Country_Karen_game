/**
 * packages/sim-core/src/ai/schema/invariants.ts — the schema-level
 * invariant checks for goals, commitments and references (WBS-034034,
 * AIC#State; the acceptance: 3 checkers, each detecting 100% of seeded
 * corruption fixtures, 0 false positives on valid states).
 *
 * THE DIVISION OF LABOUR (the schema-block rule): the write path (the
 * typed facades) validates ONE record's shape and its LOCAL references;
 * THESE checkers own everything that spans records or tables — which is
 * exactly the corruption a buggy future writer (P24 systems) could
 * produce, because no single facade can see it:
 *
 *   1. checkReferenceIntegrity — every cross-table reference resolves
 *      AND is semantically sound: an actor's active goal exists, belongs
 *      to that actor and is still open; an actor has at most ONE open
 *      goal; every goal/plan/trace/pressure-source row points at a live
 *      actor; every plan points at a live goal; every goal's plan set is
 *      well-formed (2-4 slots, exactly one fallback, one active plan
 *      under an open goal, no open plans under a closed goal); memory
 *      counterparties resolve to live countries.
 *
 *   2. checkCommitmentPairs — the actor↔commitment reference pairs the
 *      host supplies (DIP owns the commitment truth; AIC keeps
 *      references) are duplicate-free and resolve. TWO entries of the
 *      same commitment on one actor CONTRADICT each other at the schema
 *      level. The SEMANTIC contradiction classes (a defensive pact vs a
 *      non-aggression with the aggressor, joint sanctions vs a supply
 *      treaty, …) belong to DIP's commitment-conflict checker
 *      (WBS-034063, P24) and are EXCLUDED here.
 *
 *   3. checkMemoryLedgerIntegrity — the ledger's structural rules over
 *      pure data: entry ids are unique (globally and per pair), no
 *      self-pairs, the per-pair cap (64) holds, and the record ranges
 *      (severity/relevance ∈ [0,1], days not in the future) survive —
 *      the pure core also runs over restored/tampered images where no
 *      facade ever validated a row.
 *
 * Simulation-wide conservation checks belong to KRN (the ledger/
 * conservation machinery) and are EXCLUDED (task DESC).
 *
 * Determinism: every walk is over ascending stable ids (the tables'
 * liveIds contract); no clocks, no randomness, no Map/Set iteration.
 */

import { GOAL_STATUSES, validatePlanSet } from "./goal.ts";
import type { GoalStatus } from "./goal.ts";
import type { MemoryEntryRecord } from "./memory.ts";
import { MEMORY_CAP_PER_PAIR } from "./memory.ts";

/** The six AI tables (structural — serialize.ts's AiState satisfies it). */
export interface AicStateTables {
  readonly actors: {
    liveActorIds(): Uint32Array;
    actorAt(id: number): import("./actor.ts").ActorRecord | undefined;
    has(id: number): boolean;
  };
  readonly goals: {
    liveGoalIds(): Uint32Array;
    goalAt(id: number): import("./goal.ts").GoalRecord | undefined;
    goalIdsOfActor(actorId: number): readonly number[];
    has(id: number): boolean;
  };
  readonly plans: {
    livePlanIds(): Uint32Array;
    planAt(id: number): import("./goal.ts").PlanRecord | undefined;
    planIdsOfGoal(goalId: number): readonly number[];
  };
  readonly memory: {
    liveEntryIds(): Uint32Array;
    entryAt(id: number): MemoryEntryRecord | undefined;
    entryIdsOfPair(actorId: number, counterpartyRef: number): readonly number[];
  };
  readonly traces: {
    liveDecisionIds(): Uint32Array;
    traceAt(id: number): import("./trace.ts").DecisionTraceRecord | undefined;
  };
  readonly pressureSources: {
    liveSourceIds(): Uint32Array;
    sourceAt(id: number): import("./actor.ts").PressureSourceRecord | undefined;
  };
}

/** The external resolvers + evaluation day the cross-table checks need. */
export interface AicInvariantContext {
  /** Does this country reference resolve? (CTY's stable ids; the actors' countryRefs + memory counterparties). */
  readonly countryExists: (countryRef: number) => boolean;
  /** Does this commitment id resolve? (DIP's truth — supplied by the host.) */
  readonly commitmentExists: (commitmentId: number) => boolean;
  /** The evaluation day (the no-plans grace window is measured against it). */
  readonly currentDay: number;
}

/**
 * The grace window in which an OPEN goal may legitimately carry no plans
 * yet: the forced regime-survival reflex activates a goal IMMEDIATELY
 * while the planner runs on the monthly cadence (at most 30 game days
 * between reviews — AIC edge case 10). A goal open longer than 30 days
 * without a plan set has been MISSED by a review — that is the violation.
 */
export const GOAL_PLAN_GRACE_DAYS = 30;

/** One named invariant violation (never a bare string). */
export interface AicInvariantViolation {
  readonly code: string;
  readonly subject: string;
  readonly message: string;
}

export interface AicInvariantReport {
  readonly valid: boolean;
  readonly violations: readonly AicInvariantViolation[];
}

// ── checker 1: cross-table reference integrity ────────────────────────────

/**
 * Walk every live row of every table (ascending ids) and check every
 * cross-table reference + the goal/plan set shapes. The walk collects
 * ALL violations (the full list is the evidence), never just the first.
 */
export function checkReferenceIntegrity(
  state: AicStateTables,
  ctx: AicInvariantContext,
): AicInvariantReport {
  const violations: AicInvariantViolation[] = [];
  const push = (code: string, subject: string, message: string): void => {
    violations.push({ code, subject, message });
  };

  // actors: the active-goal and last-trace pointers must resolve AND be
  // owned by this actor; the player keeps no goal (DEC-002); the owner
  // COUNTRY reference resolves through the context (CTY's stable ids)
  const actorIds = state.actors.liveActorIds();
  for (let i = 0; i < actorIds.length; i++) {
    const actorId = actorIds[i] as number;
    const actor = state.actors.actorAt(actorId);
    if (actor === undefined) continue; // the id walk and the read cannot disagree; defensive skip
    if (!ctx.countryExists(actor.countryRef)) {
      push(
        "AIC-INV-ACTOR-COUNTRY-UNRESOLVED",
        `actor ${String(actorId)}`,
        `the owner country reference ${String(actor.countryRef)} does not resolve as a live country (a dissolved country's actor must be archived by the CTY lifecycle, never dangle)`,
      );
    }
    if (actor.activeGoalId !== 0) {
      const goal = state.goals.goalAt(actor.activeGoalId);
      if (goal === undefined) {
        push(
          "AIC-INV-ACTOR-GOAL-DANGLING",
          `actor ${String(actorId)}`,
          `the active goal ${String(actor.activeGoalId)} does not resolve in the goal table`,
        );
      } else if (goal.actorId !== actorId) {
        push(
          "AIC-INV-ACTOR-GOAL-FOREIGN",
          `actor ${String(actorId)}`,
          `the active goal ${String(actor.activeGoalId)} belongs to actor ${String(goal.actorId)} — an actor can only pursue its own goal`,
        );
      } else if (GOAL_STATUSES[goal.statusCode] !== "active") {
        push(
          "AIC-INV-ACTOR-GOAL-NOT-ACTIVE",
          `actor ${String(actorId)}`,
          `the pointed goal ${String(actor.activeGoalId)} is not open (${String(GOAL_STATUSES[goal.statusCode])}) — the active pointer must name an open episode`,
        );
      }
    }
    if (actor.lastTraceRef !== 0) {
      const trace = state.traces.traceAt(actor.lastTraceRef);
      if (trace === undefined) {
        push(
          "AIC-INV-ACTOR-TRACE-DANGLING",
          `actor ${String(actorId)}`,
          `the last decision trace ${String(actor.lastTraceRef)} does not resolve in the trace table`,
        );
      } else if (trace.actorId !== actorId) {
        push(
          "AIC-INV-ACTOR-TRACE-FOREIGN",
          `actor ${String(actorId)}`,
          `the last decision trace ${String(actor.lastTraceRef)} was issued by actor ${String(trace.actorId)}`,
        );
      }
    }
  }

  // goals: the owner resolves; one OPEN episode per actor (bidirectional)
  const goalIds = state.goals.liveGoalIds();
  const openGoalOwners = new Map<number, number>();
  for (let i = 0; i < goalIds.length; i++) {
    const goalId = goalIds[i] as number;
    const goal = state.goals.goalAt(goalId);
    if (goal === undefined) continue;
    if (!state.actors.has(goal.actorId)) {
      push(
        "AIC-INV-GOAL-ACTOR-DANGLING",
        `goal ${String(goalId)}`,
        `the owning actor ${String(goal.actorId)} does not resolve in the actor table`,
      );
    }
    if (GOAL_STATUSES[goal.statusCode] === "active") {
      const previous = openGoalOwners.get(goal.actorId);
      if (previous !== undefined) {
        push(
          "AIC-INV-MULTI-ACTIVE-GOALS",
          `actor ${String(goal.actorId)}`,
          `two open goal episodes (${String(previous)} and ${String(goalId)}) — an actor pursues at most one goal at a time`,
        );
      } else {
        openGoalOwners.set(goal.actorId, goalId);
      }
      const actor = state.actors.actorAt(goal.actorId);
      if (actor !== undefined && actor.activeGoalId !== goalId) {
        push(
          "AIC-INV-ORPHAN-GOAL",
          `goal ${String(goalId)}`,
          `the episode is open but its actor's active pointer names ${String(actor.activeGoalId)} — an open goal must be the actor's active goal`,
        );
      }
    }
  }

  // plans: the owning goal resolves; the per-goal set is well-formed
  const planIds = state.plans.livePlanIds();
  const plansOfGoal = new Map<number, import("./goal.ts").PlanRecord[]>();
  for (let i = 0; i < planIds.length; i++) {
    const planId = planIds[i] as number;
    const plan = state.plans.planAt(planId);
    if (plan === undefined) continue;
    if (!state.goals.has(plan.goalId)) {
      push(
        "AIC-INV-PLAN-GOAL-DANGLING",
        `plan ${String(planId)}`,
        `the owning goal ${String(plan.goalId)} does not resolve in the goal table`,
      );
      continue;
    }
    const list = plansOfGoal.get(plan.goalId);
    if (list === undefined) {
      plansOfGoal.set(plan.goalId, [plan]);
    } else {
      list.push(plan);
    }
  }
  // per-goal set shape (walk the goals ascending — the map is keyed by the
  // walked ids, never iterated)
  for (let i = 0; i < goalIds.length; i++) {
    const goalId = goalIds[i] as number;
    const goal = state.goals.goalAt(goalId);
    if (goal === undefined) continue;
    const plans = plansOfGoal.get(goalId) ?? [];
    const goalStatus = GOAL_STATUSES[goal.statusCode] as GoalStatus;
    if (goalStatus === "active" && plans.length === 0) {
      const age = ctx.currentDay - goal.fromDay;
      if (age > GOAL_PLAN_GRACE_DAYS) {
        push(
          "AIC-INV-GOAL-NO-PLANS",
          `goal ${String(goalId)}`,
          `an open goal older than ${String(GOAL_PLAN_GRACE_DAYS)} days carries no plan set — the monthly review (at most 30 game days apart) has missed it`,
        );
      }
      continue;
    }
    if (plans.length === 0) continue; // a closed episode may have no surviving slots
    const setReport = validatePlanSet(plans, goalStatus);
    for (const issue of setReport.issues) {
      push(`AIC-INV-${issue.code.replace(/^AIC-/, "")}`, `goal ${String(goalId)}`, issue.message);
    }
  }

  // memory: the rememberer resolves; the counterparty resolves as a country
  const entryIds = state.memory.liveEntryIds();
  for (let i = 0; i < entryIds.length; i++) {
    const entryId = entryIds[i] as number;
    const entry = state.memory.entryAt(entryId);
    if (entry === undefined) continue;
    if (!state.actors.has(entry.actorId)) {
      push(
        "AIC-INV-MEMORY-ACTOR-DANGLING",
        `memory entry ${String(entryId)}`,
        `the remembering actor ${String(entry.actorId)} does not resolve in the actor table`,
      );
    }
    if (!ctx.countryExists(entry.counterpartyRef)) {
      push(
        "AIC-INV-MEMORY-COUNTERPARTY-UNRESOLVED",
        `memory entry ${String(entryId)}`,
        `the remembered counterparty ${String(entry.counterpartyRef)} does not resolve as a live country`,
      );
    }
  }

  // traces: the deciding actor resolves
  const traceIds = state.traces.liveDecisionIds();
  for (let i = 0; i < traceIds.length; i++) {
    const traceId = traceIds[i] as number;
    const trace = state.traces.traceAt(traceId);
    if (trace === undefined) continue;
    if (!state.actors.has(trace.actorId)) {
      push(
        "AIC-INV-TRACE-ACTOR-DANGLING",
        `trace ${String(traceId)}`,
        `the deciding actor ${String(trace.actorId)} does not resolve in the actor table`,
      );
    }
  }

  // pressure sources: the pressured actor resolves
  const sourceIds = state.pressureSources.liveSourceIds();
  for (let i = 0; i < sourceIds.length; i++) {
    const sourceId = sourceIds[i] as number;
    const source = state.pressureSources.sourceAt(sourceId);
    if (source === undefined) continue;
    if (!state.actors.has(source.actorId)) {
      push(
        "AIC-INV-PRESSURE-SOURCE-ACTOR-DANGLING",
        `pressure source ${String(sourceId)}`,
        `the pressured actor ${String(source.actorId)} does not resolve in the actor table`,
      );
    }
  }

  return { valid: violations.length === 0, violations };
}

// ── checker 2: commitment reference pairs ─────────────────────────────────

/** One actor↔commitment reference pair (the host supplies DIP's list). */
export interface CommitmentPair {
  readonly actorId: number;
  readonly commitmentId: number;
}

/**
 * Check the commitment reference pairs: every pair's actor resolves,
 * every commitment resolves, and no (actor, commitment) pair appears
 * twice — two entries of the same commitment on one actor contradict
 * each other at the schema level. The semantic contradiction classes
 * are DIP's commitment-conflict checker (WBS-034063) and are EXCLUDED.
 */
export function checkCommitmentPairs(
  state: AicStateTables,
  commitments: readonly CommitmentPair[],
  ctx: AicInvariantContext,
): AicInvariantReport {
  const violations: AicInvariantViolation[] = [];
  const seen = new Set<string>();
  for (const pair of commitments) {
    const key = `${String(pair.actorId)}:${String(pair.commitmentId)}`;
    if (seen.has(key)) {
      violations.push({
        code: "AIC-INV-COMMITMENT-DUPLICATE",
        subject: `actor ${String(pair.actorId)}`,
        message: `the commitment ${String(pair.commitmentId)} is referenced twice by this actor — the pair contradicts itself (duplicates are corruption, the semantic conflict classes belong to DIP's checker)`,
      });
      continue;
    }
    seen.add(key);
    if (!state.actors.has(pair.actorId)) {
      violations.push({
        code: "AIC-INV-COMMITMENT-ACTOR-DANGLING",
        subject: `commitment ${String(pair.commitmentId)}`,
        message: `the committed actor ${String(pair.actorId)} does not resolve in the actor table`,
      });
    }
    if (!ctx.commitmentExists(pair.commitmentId)) {
      violations.push({
        code: "AIC-INV-COMMITMENT-DANGLING",
        subject: `actor ${String(pair.actorId)}`,
        message: `the commitment ${String(pair.commitmentId)} does not resolve in DIP's commitment registry (AIC keeps references only)`,
      });
    }
  }
  return { valid: violations.length === 0, violations };
}

// ── checker 3: memory ledger integrity (pure core + state wrapper) ────────

/** One ledger entry with its stable id (the pure checker's input). */
export interface LedgerEntryWithId {
  readonly id: number;
  readonly entry: MemoryEntryRecord;
}

/**
 * The PURE core of the ledger integrity check — it also runs over data
 * no facade ever validated (restored/tampered images): ids are unique
 * globally AND per pair, no self-pairs, the per-pair cap holds, the
 * severity/relevance ranges survive, and no entry day lies in the
 * future. The pair keys are collected in the walked (ascending-id)
 * order — the cap check per pair is a point-lookup count, never a Map
 * walk.
 */
export function checkLedgerEntries(
  entries: readonly LedgerEntryWithId[],
  currentDay: number,
): AicInvariantReport {
  const violations: AicInvariantViolation[] = [];
  const globalIds = new Set<number>();
  const pairCounts = new Map<string, number>();
  for (const item of entries) {
    const { id, entry } = item;
    if (globalIds.has(id)) {
      violations.push({
        code: "AIC-INV-LEDGER-ID-DUPLICATE",
        subject: `memory entry ${String(id)}`,
        message: "the ledger entry id appears twice — ledger ids are unique (stable ids are never reused)",
      });
    } else {
      globalIds.add(id);
    }
    if (entry.actorId === entry.counterpartyRef) {
      violations.push({
        code: "AIC-INV-LEDGER-SELF-PAIR",
        subject: `memory entry ${String(id)}`,
        message: `actor ${String(entry.actorId)} keeps a memory entry about itself — the ledger is per pair of DISTINCT countries`,
      });
    }
    const pairKey = `${String(entry.actorId)}:${String(entry.counterpartyRef)}`;
    const count = (pairCounts.get(pairKey) ?? 0) + 1;
    pairCounts.set(pairKey, count);
    if (count > MEMORY_CAP_PER_PAIR) {
      violations.push({
        code: "AIC-INV-LEDGER-CAP",
        subject: `pair ${pairKey}`,
        message: `the pair holds ${String(count)} entries — the per-pair cap is ${String(MEMORY_CAP_PER_PAIR)} (the lowest-weight entry must be evicted on overflow)`,
      });
    }
    if (!(typeof entry.severity === "number" && Number.isFinite(entry.severity) && entry.severity >= 0 && entry.severity <= 1)) {
      violations.push({
        code: "AIC-INV-LEDGER-SEVERITY",
        subject: `memory entry ${String(id)}`,
        message: `the severity must lie in [0, 1], got ${String(entry.severity)}`,
      });
    }
    if (!(typeof entry.strategicRelevance === "number" && Number.isFinite(entry.strategicRelevance) && entry.strategicRelevance >= 0 && entry.strategicRelevance <= 1)) {
      violations.push({
        code: "AIC-INV-LEDGER-RELEVANCE",
        subject: `memory entry ${String(id)}`,
        message: `the strategic relevance must lie in [0, 1], got ${String(entry.strategicRelevance)}`,
      });
    }
    if (entry.day > currentDay) {
      violations.push({
        code: "AIC-INV-LEDGER-FUTURE-DAY",
        subject: `memory entry ${String(id)}`,
        message: `the event day ${String(entry.day)} is after the current game day ${String(currentDay)} — memory never records the future`,
      });
    }
  }
  return { valid: violations.length === 0, violations };
}

/**
 * The state-level wrapper: gather the live ledger (ascending ids) and
 * run the pure core over it.
 */
export function checkMemoryLedgerIntegrity(
  state: AicStateTables,
  currentDay: number,
): AicInvariantReport {
  const ids = state.memory.liveEntryIds();
  const entries: LedgerEntryWithId[] = [];
  for (let i = 0; i < ids.length; i++) {
    const entry = state.memory.entryAt(ids[i] as number);
    if (entry === undefined) continue;
    entries.push({ id: ids[i] as number, entry });
  }
  return checkLedgerEntries(entries, currentDay);
}
