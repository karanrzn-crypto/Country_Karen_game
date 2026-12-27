/**
 * packages/sim-core/src/ai/api/queries.ts — the AIC query API for
 * observer-visible decision state (WBS-034039, AIC#Outputs UIX row,
 * AIC#Explanation content, AUTO-040, AUTO-048).
 *
 * FOUR read-only query functions over the AI state tables — current
 * goal, goal history, last decision and top factors — feeding the
 * read-only UI views (the country decision panel and the goal/policy
 * history view, AIC#UI) and any observer-facing consumer. Panel
 * RENDERING is excluded (UIX property, per the task boundary).
 *
 * Observer filtering (the fairness half of this API): every query takes
 * the observer's country id. The owner (the actor's own countryRef)
 * additionally sees the actor's internal decision machinery through
 * queryCurrentGoal's `internals` block; a NON-OWNER observer NEVER
 * receives a hidden-intel field — the closed hidden table
 * AIC_HIDDEN_INTEL_FIELDS (raw personality weights, learning
 * accumulators, raw pressure channels, the review-scheduling counters)
 * is structurally absent from every non-owner result (the spec rule:
 * internal AI values get a natural-language rendering in explanations,
 * raw numbers only in the developer record — AIC#Explanation content
 * rule 3). Everything the queries DO return for any observer is
 * observer-visible by design: goal episodes (the announced/inferable
 * strategic direction — explanation factor 8), the 3-top-factor
 * explanation level with remainder and examined alternatives (the
 * player summary level of AIC#Explanation levels), and the pathology
 * flags (the AIC#UI read-only views row).
 *
 * Totality: a query for an unknown actor returns { status:
 * "unknown-actor" } and a decision query for an actor without traces
 * returns { status: "no-decision" } — never a throw, never invented
 * data (the L0-unknown discipline of the KNW views, AUTO-044).
 *
 * Determinism: pure functions of (state, actorId, observer) — episode
 * lists sort by (fromDay asc, goalId asc) so ties break by the smaller
 * id (AIC#Determinism rule 2); no clocks, no randomness, no
 * unordered-container iteration, zero writes to the tables.
 */

import type { AicStateTables } from "../schema/invariants.ts";
import type { ActorRecord } from "../schema/actor.ts";
import type { DecisionTraceRecord, TraceAlternative } from "../schema/trace.ts";

/**
 * The closed hidden-intel table — actor fields a NON-OWNER observer
 * never receives from any query (raw personality weights, learning
 * accumulators, raw pressure channels, review scheduling). The
 * non-owner sweep asserts structural absence of every name.
 */
export const AIC_HIDDEN_INTEL_FIELDS = [
  "personality",
  "learningAccumulator",
  "pressure",
  "cooldownUntilDay",
  "nextStrategicDay",
  "nextTacticalDay",
] as const;

/** The observer of a query — the country whose panel is reading. */
export interface AicQueryObserver {
  /** The observing country (stable u32 CTY id). */
  readonly observerCountryId: number;
}

/** One goal episode as any observer may see it (no hidden fields exist on episodes). */
export interface AicGoalEpisodeView {
  readonly goalId: number;
  /** The goal type (closed 12-entry table index). */
  readonly typeCode: number;
  /** The episode status (active/switched/completed/abandoned). */
  readonly statusCode: number;
  readonly fromDay: number;
  readonly toDay: number;
  readonly reasonCode: number;
}

/**
 * The owner-only internals block — the hidden-intel half of the actor
 * record, present on queryCurrentGoal results iff the observer IS the
 * actor's owning country.
 */
export interface AicActorInternalsView {
  /** The 7 personality dimensions, raw ∈ [0,1] (WBS-034028). */
  readonly personality: readonly number[];
  /** The 7 learning accumulators (finite; the clamp is on the dimension). */
  readonly learningAccumulator: readonly number[];
  /** The 4 raw pressure channels ∈ [0,1]. */
  readonly pressure: readonly [number, number, number, number];
  readonly cooldownUntilDay: number;
  readonly nextStrategicDay: number;
  readonly nextTacticalDay: number;
}

/** The current-goal view (queryCurrentGoal result payload). */
export interface AicCurrentGoalView {
  readonly actorId: number;
  /** The owning country (stable CTY id) — whose decision state this is. */
  readonly countryRef: number;
  /** The control mode (player/AI) — public knowledge. */
  readonly controlCode: number;
  /** The actor status (active/…) — public knowledge. */
  readonly actorStatusCode: number;
  /** The active goal episode id (0 = none chosen yet). */
  readonly activeGoalId: number;
  /** The active episode, or null while the actor has no active goal. */
  readonly goalEpisode: AicGoalEpisodeView | null;
  /** The pathology flag bitmask — a read-only UI view (AIC#UI). */
  readonly pathologyFlags: number;
  /** Whether this result is the owner view or the public view. */
  readonly visibility: "owner" | "public";
  /** Owner-only internals — null for a non-owner observer, always. */
  readonly internals: AicActorInternalsView | null;
}

/** The last-decision view (queryLastDecision result payload). */
export interface AicDecisionView {
  readonly actorId: number;
  /** The trace id (the developer-record link, AUTO-057). */
  readonly decisionId: number;
  /** The deciding layer (closed DECISION_LAYERS index). */
  readonly layerCode: number;
  /** EXACTLY 3 top factors, contributions descending (the player summary level). */
  readonly factors: readonly { readonly key: number; readonly contribution: number }[];
  /** The remainder contribution (all non-top factors). */
  readonly remainder: number;
  /** 2..4 examined alternatives (the "options reviewed" of the summary level). */
  readonly alternatives: readonly TraceAlternative[];
}

/** The top-factors view (queryTopFactors result payload). */
export interface AicFactorsView {
  readonly actorId: number;
  readonly decisionId: number;
  readonly factors: readonly { readonly key: number; readonly contribution: number }[];
  readonly remainder: number;
}

/** The result statuses: ok, unknown actor, or (decision queries) no trace yet. */
export type AicQueryResult<T> =
  | { readonly status: "ok"; readonly view: T }
  | { readonly status: "unknown-actor" }
  | { readonly status: "no-decision" };

// ── helpers ───────────────────────────────────────────────────────────────

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

/** Resolve the actor record or the total unknown-actor status. */
function actorOrUnknown(
  state: AicStateTables,
  actorId: number,
): { kind: "ok"; record: ActorRecord } | { kind: "unknown" } {
  if (!isU32(actorId)) return { kind: "unknown" };
  const record = state.actors.actorAt(actorId);
  if (record === undefined) return { kind: "unknown" };
  return { kind: "ok", record };
}

/** Is this observer the actor's owning country? */
function isOwner(countryRef: number, observer: AicQueryObserver): boolean {
  return isU32(observer.observerCountryId) && observer.observerCountryId === countryRef;
}

/** Read one episode as a view (fails loud on a dangling pointer — an invariant breach, not a data condition). */
function episodeView(state: AicStateTables, goalId: number, actorId: number): AicGoalEpisodeView {
  const record = state.goals.goalAt(goalId);
  if (record === undefined) {
    throw new Error(
      `AIC query inconsistency: goal ${goalId} is actor ${actorId}'s active goal but has no row (WBS-034034 reference integrity)`,
    );
  }
  return {
    goalId,
    typeCode: record.typeCode,
    statusCode: record.statusCode,
    fromDay: record.fromDay,
    toDay: record.toDay,
    reasonCode: record.reasonCode,
  };
}

// ── the four query functions ──────────────────────────────────────────────

/**
 * Query an actor's CURRENT goal + strategic status (WBS-034039). The
 * owner additionally receives the internals block; a non-owner never
 * does (AIC_HIDDEN_INTEL_FIELDS stay structurally absent).
 */
export function queryCurrentGoal(
  state: AicStateTables,
  actorId: number,
  observer: AicQueryObserver,
): AicQueryResult<AicCurrentGoalView> {
  const actor = actorOrUnknown(state, actorId);
  if (actor.kind === "unknown") return { status: "unknown-actor" };
  const record = actor.record;
  const owner = isOwner(record.countryRef, observer);
  const goalEpisode =
    record.activeGoalId === 0 ? null : episodeView(state, record.activeGoalId, actorId);
  return {
    status: "ok",
    view: {
      actorId,
      countryRef: record.countryRef,
      controlCode: record.controlCode,
      actorStatusCode: record.statusCode,
      activeGoalId: record.activeGoalId,
      goalEpisode,
      pathologyFlags: record.pathologyFlags,
      visibility: owner ? "owner" : "public",
      internals: owner
        ? {
            personality: [...record.personality],
            learningAccumulator: [...record.learningAccumulator],
            pressure: [record.pressure[0], record.pressure[1], record.pressure[2], record.pressure[3]],
            cooldownUntilDay: record.cooldownUntilDay,
            nextStrategicDay: record.nextStrategicDay,
            nextTacticalDay: record.nextTacticalDay,
          }
        : null,
    },
  };
}

/**
 * Query an actor's goal-episode HISTORY (WBS-034039) — the goal/policy
 * history view of AIC#UI. Episodes sort by (fromDay asc, goalId asc):
 * ties break by the smaller id (AIC#Determinism rule 2). Episode
 * records carry no hidden-intel fields, so the view is the same for
 * every observer.
 */
export function queryGoalHistory(
  state: AicStateTables,
  actorId: number,
  _observer: AicQueryObserver,
): AicQueryResult<readonly AicGoalEpisodeView[]> {
  // `_observer` keeps the four query signatures uniform; episode records
  // carry no hidden-intel fields, so the history view is observer-constant.
  const actor = actorOrUnknown(state, actorId);
  if (actor.kind === "unknown") return { status: "unknown-actor" };
  const ids = state.goals.goalIdsOfActor(actorId);
  const episodes: AicGoalEpisodeView[] = [];
  for (const goalId of ids) {
    const record = state.goals.goalAt(goalId);
    if (record === undefined) {
      throw new Error(
        `AIC query inconsistency: goal ${goalId} of actor ${actorId} is listed but has no row (WBS-034034 reference integrity)`,
      );
    }
    episodes.push({
      goalId,
      typeCode: record.typeCode,
      statusCode: record.statusCode,
      fromDay: record.fromDay,
      toDay: record.toDay,
      reasonCode: record.reasonCode,
    });
  }
  episodes.sort((a, b) => (a.fromDay !== b.fromDay ? a.fromDay - b.fromDay : a.goalId - b.goalId));
  return { status: "ok", view: episodes };
}

/** Resolve the actor's last decision trace, or the total no-decision status. */
function lastDecisionOf(
  state: AicStateTables,
  actorId: number,
): { kind: "ok"; decisionId: number; record: DecisionTraceRecord } | { kind: "unknown-actor" } | { kind: "no-decision" } {
  const actor = actorOrUnknown(state, actorId);
  if (actor.kind === "unknown") return { kind: "unknown-actor" };
  if (actor.record.lastTraceRef === 0) return { kind: "no-decision" };
  const record = state.traces.traceAt(actor.record.lastTraceRef);
  if (record === undefined) {
    throw new Error(
      `AIC query inconsistency: trace ${actor.record.lastTraceRef} is actor ${actorId}'s last decision but has no row (WBS-034034 reference integrity)`,
    );
  }
  return { kind: "ok", decisionId: actor.record.lastTraceRef, record };
}

/**
 * Query an actor's LAST decision trace (WBS-034039) — the player-summary
 * explanation level: deciding layer, the 3 top factors with
 * contributions, the remainder and the examined alternatives. All
 * explanation factors are observer-visible by construction
 * (AIC#Explanation content), so the view is the same for every
 * observer.
 */
export function queryLastDecision(
  state: AicStateTables,
  actorId: number,
  _observer: AicQueryObserver,
): AicQueryResult<AicDecisionView> {
  // `_observer` keeps the four query signatures uniform; every explanation
  // factor is observer-visible by construction, so the view is constant.
  const last = lastDecisionOf(state, actorId);
  if (last.kind === "unknown-actor") return { status: "unknown-actor" };
  if (last.kind === "no-decision") return { status: "no-decision" };
  return {
    status: "ok",
    view: {
      actorId,
      decisionId: last.decisionId,
      layerCode: last.record.layerCode,
      factors: last.record.factors.map((f) => ({ key: f.key, contribution: f.contribution })),
      remainder: last.record.remainder,
      alternatives: last.record.alternatives.map((a) => ({ key: a.key, rejected: a.rejected, reasonCode: a.reasonCode })),
    },
  };
}

/**
 * Query the TOP FACTORS of an actor's last decision (WBS-034039) — the
 * 3 citable factors + the remainder, the compact form the decision
 * panel leads with (AIC#Explanation levels row 1).
 */
export function queryTopFactors(
  state: AicStateTables,
  actorId: number,
  _observer: AicQueryObserver,
): AicQueryResult<AicFactorsView> {
  // `_observer` — uniform signature; the factors view is observer-constant.
  const last = lastDecisionOf(state, actorId);
  if (last.kind === "unknown-actor") return { status: "unknown-actor" };
  if (last.kind === "no-decision") return { status: "no-decision" };
  return {
    status: "ok",
    view: {
      actorId,
      decisionId: last.decisionId,
      factors: last.record.factors.map((f) => ({ key: f.key, contribution: f.contribution })),
      remainder: last.record.remainder,
    },
  };
}
