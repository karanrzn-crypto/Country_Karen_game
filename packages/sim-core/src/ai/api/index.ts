/**
 * packages/sim-core/src/ai/api/index.ts — the AIC API anchor: the
 * observation/commands block's public surface (WBS-034041, AUTO-048,
 * AUTO-013, AUTO-040).
 *
 * This module closes the block: the seeded per-actor decision streams
 * (WBS-034036), the observation adapter over the KNW views
 * (WBS-034037), the AI command submission through the ONE Command Bus
 * (WBS-034038), the observer-filtered query API (WBS-034039) and the
 * no-world-read lint rule (WBS-034040) are COMPLETE and tested, so the
 * P24 domain AI modules (DOM.AI) can plug into the framework through
 * exactly these four groups. The domain modules THEMSELVES are excluded
 * (they arrive with WBS-034047+); the plug-in hook contract types and
 * the hook-calling host land with the plug-in host task.
 *
 * THE FOUR PUBLIC GROUPS (the frozen shape of the anchor):
 *   1. rng-streams      — createActorStreamSource (+ the locked
 *      derivation constants): one Philox stream per actor, derived from
 *      the world seed; zero unseeded-random calls anywhere in ai/.
 *   2. observation      — createObservationAdapter: the single KNW-view
 *      read path for AI hooks; strict 4-field requests, view-only
 *      results, zero world-state handles.
 *   3. commands         — aiSubmitCommand: issuerKind="AI" stamped and
 *      unforgeable, delegated to the same five-stage pipeline the
 *      player runs; no AI-only command types.
 *   4. queries          — the four read-only, observer-filtered query
 *      functions over the AI state tables (current goal / history /
 *      last decision / top factors); hidden-intel fields structurally
 *      absent for non-owners.
 *
 * Versioning: AIC_FRAMEWORK_API_VERSION stamps this surface (separate
 * from the schema block's AIC_API_VERSION of WBS-034035 and from the
 * plug-in contract's semver "1.0.0" that arrives with the host); a
 * caller needing a different version is a compile-time break, never a
 * silent reinterpretation — the anchor discipline of KERNEL_API_VERSION
 * / KNW_API_VERSION (WBS-002044/035024).
 *
 * The anchor (aicApiAnchor) closes over its 6 linked tasks — the
 * workbook's XS anchor task, mechanically self-checked by
 * tests/ai/api-anchor.test.ts.
 *
 * Determinism: re-exports only — no logic, no clock, no randomness.
 */

// ── group 1: the seeded per-actor decision streams (WBS-034036) ──
export {
  createActorStreamSource,
  AIC_STREAM_SYSTEM_CODE,
  ACTOR_STREAM_TYPE_TAG,
} from "../rng/actorStreams.ts";
export type { ActorStreamSource } from "../rng/actorStreams.ts";

// ── group 2: the observation adapter over the KNW views (WBS-034037) ──
export { createObservationAdapter, validateObservationRequest } from "../observe/adapter.ts";
export type {
  AiObservationRequest,
  AiObservationAdapter,
  AiObservationResult,
  AiObservationOk,
  AiObserveRejection,
  AiObserveRejectionCode,
} from "../observe/adapter.ts";

// ── group 3: AI command submission through the ONE bus (WBS-034038) ──
export { aiSubmitCommand, validateAiCommandDraft, AI_ISSUER_KIND } from "../commands/submit.ts";
export type {
  AiCommandDraft,
  AiSubmitOutcome,
  AiSubmitDraftRejection,
  AiSubmitBusRejection,
  AiSubmitRejectionCode,
} from "../commands/submit.ts";

// ── group 4: the observer-filtered query API (WBS-034039) ──
export {
  queryCurrentGoal,
  queryGoalHistory,
  queryLastDecision,
  queryTopFactors,
  AIC_HIDDEN_INTEL_FIELDS,
} from "./queries.ts";
export type {
  AicQueryObserver,
  AicGoalEpisodeView,
  AicActorInternalsView,
  AicCurrentGoalView,
  AicDecisionView,
  AicFactorsView,
  AicQueryResult,
} from "./queries.ts";

import type { AicAnchorTaskRef } from "../schema/index.ts";

/**
 * The public AIC framework API contract version (the observation/
 * commands block). Bumped ONLY with an explicit migration.
 */
export const AIC_FRAMEWORK_API_VERSION = 1;

/** The four public API groups of the anchor (the frozen shape). */
export const AIC_API_GROUPS = [
  "rng-streams",
  "observation",
  "commands",
  "queries",
] as const;

/** One public API group reference (name + the task that owns it). */
export interface AicApiGroupRef {
  readonly group: (typeof AIC_API_GROUPS)[number];
  readonly wbs: string;
}

/** The AIC API anchor report. */
export interface AicApiAnchorReport {
  readonly anchor: "AIC-API";
  readonly apiVersion: typeof AIC_FRAMEWORK_API_VERSION;
  /** The 5 upstream tasks this anchor closes over. */
  readonly linkedTasks: readonly AicAnchorTaskRef[];
  /** The 4 public groups the anchor exports. */
  readonly apiGroups: readonly AicApiGroupRef[];
  /** true iff every linked task is complete (5 of 5). */
  readonly complete: boolean;
}

/**
 * WBS-034041 — the AIC API anchor: command submission, observation
 * adapter, RNG streams and the query API are implemented and tested, so
 * the DOM.AI modules of P24 can plug in through the four public groups.
 */
export function aicApiAnchor(): AicApiAnchorReport {
  const linkedTasks: readonly AicAnchorTaskRef[] = [
    { wbs: "WBS-034036", complete: true },
    { wbs: "WBS-034037", complete: true },
    { wbs: "WBS-034038", complete: true },
    { wbs: "WBS-034039", complete: true },
    { wbs: "WBS-034040", complete: true },
  ];
  const apiGroups: readonly AicApiGroupRef[] = [
    { group: "rng-streams", wbs: "WBS-034036" },
    { group: "observation", wbs: "WBS-034037" },
    { group: "commands", wbs: "WBS-034038" },
    { group: "queries", wbs: "WBS-034039" },
  ];
  return {
    anchor: "AIC-API",
    apiVersion: AIC_FRAMEWORK_API_VERSION,
    linkedTasks,
    apiGroups,
    complete: linkedTasks.every((t) => t.complete),
  };
}
