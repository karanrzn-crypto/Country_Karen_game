/**
 * packages/sim-core/src/ai/schema/index.ts — the AIC SCHEMA anchor and
 * the schema-block public surface (WBS-034035, AUTO-048).
 *
 * This module closes the AI schema block: the actor, personality, goal,
 * plan, memory and trace schemas with their validators, the shared
 * stable-id table engine, the schema-level invariant checkers and the
 * serializer contract (encode/decode through the SAV composition layer,
 * save/domains/aic.ts) are COMPLETE and consumable by the dependent
 * tasks (the observation/commands block WBS-034036..034042 and the P24
 * domain AI modules read this surface).
 *
 * The anchor (aicSchemaAnchor) closes over its 8 linked tasks — the
 * workbook's XS anchor task, mechanically self-checked by
 * tests/ai/schema.anchor.test.ts:
 *
 *   WBS-034027  actor record schema + validators
 *   WBS-034028  personality vector schema (7 dimensions)
 *   WBS-034029  goal + plan record schemas with status transitions
 *   WBS-034030  memory ledger schema with decay parameters
 *   WBS-034031  decision trace record schema
 *   WBS-034032  serialization hook through the save contract
 *   WBS-034033  property test for AI state round trip (1000 states)
 *   WBS-034034  schema-level invariant checks
 *
 * The serializer contract version is recorded as 1
 * (AIC_STATE_SCHEMA_VERSION, re-exported from ai/save/serialize.ts).
 * The API contract anchor (commands/observation/queries) is the SEPARATE
 * AIC.API anchor of WBS-034041 and is NOT part of this surface.
 *
 * Determinism: re-exports only — no logic, no clock, no randomness.
 */

// ── WBS-034028: the personality vector (7 dimensions) ──
export {
  PERSONALITY_DIMENSIONS,
  PERSONALITY_DIMENSION_COUNT,
  DEFAULT_PERSONALITY,
  PERSONALITY_COLUMNS,
  validatePersonalityVector,
  assertPersonalityVector,
} from "./personality.ts";
export type {
  PersonalityDimension,
  PersonalityVector,
  PersonalityIssue,
  PersonalityValidationReport,
} from "./personality.ts";

// ── WBS-034029: the goal + plan schemas with status transitions ──
export {
  GOAL_TYPES,
  GOAL_STATUSES,
  GOAL_TRANSITIONS,
  GOAL_END_REASONS,
  OPEN_GOAL_TO_DAY,
  PLAN_STATUSES,
  PLAN_TRANSITIONS,
  PLAN_REJECTION_REASONS,
  PLAN_SLOT_MIN,
  PLAN_SLOT_MAX,
  PLAN_CONFIDENCE_FLOOR,
  validateGoalRecord,
  assertGoalRecord,
  isLegalGoalTransition,
  validatePlanRecord,
  assertPlanRecord,
  isLegalPlanTransition,
  validatePlanSet,
  GOAL_TABLE_COLUMNS,
  PLAN_TABLE_COLUMNS,
  GoalTable,
  PlanTable,
} from "./goal.ts";
export type {
  GoalType,
  GoalStatus,
  GoalEndReason,
  PlanStatus,
  PlanRejectionReason,
  GoalRecord,
  PlanRecord,
  GoalIssue,
  GoalValidationReport,
  PlanIssue,
  PlanValidationReport,
  PlanSetIssue,
  PlanSetValidationReport,
} from "./goal.ts";

// ── WBS-034030: the memory ledger with decay parameters ──
export {
  MEMORY_ENTRY_TYPES,
  MEMORY_CAP_PER_PAIR,
  MEMORY_PRUNE_HALF_LIVES,
  MEMORY_PRUNE_FACTOR,
  validateMemoryEntry,
  assertMemoryEntry,
  memoryWeight,
  isPrunable,
  MEMORY_TABLE_COLUMNS,
  MemoryLedgerTable,
} from "./memory.ts";
export type {
  MemoryEntryType,
  MemoryEntryRecord,
  MemoryIssue,
  MemoryValidationReport,
} from "./memory.ts";

// ── WBS-034031: the decision trace schema ──
export {
  DECISION_LAYERS,
  TRACE_FACTOR_SLOTS,
  TRACE_MAX_FACTORS,
  TRACE_ALTERNATIVE_MIN,
  TRACE_ALTERNATIVE_MAX,
  EXPLANATION_FACTORS,
  TRACE_ALTERNATIVE_REASONS,
  TRACE_SUM_TOLERANCE,
  validateTraceRecord,
  assertTraceRecord,
  TRACE_TABLE_COLUMNS,
  TraceTable,
} from "./trace.ts";
export type {
  DecisionLayer,
  ExplanationFactor,
  TraceFactor,
  TraceAlternative,
  TraceAlternativeReason,
  DecisionTraceRecord,
  TraceIssue,
  TraceValidationReport,
} from "./trace.ts";

// ── WBS-034027: the actor record schema + the pressure-source trail ──
export {
  ACTOR_CONTROL_MODES,
  ACTOR_STATUSES,
  PRESSURE_CHANNELS,
  PATHOLOGY_FLAG_COUNT,
  STAGGER_BUCKETS,
  PRESSURE_REACTION_THRESHOLD,
  PRESSURE_IMMEDIATE_THRESHOLD,
  PRESSURE_DECAY_LAMBDA,
  validateActorRecord,
  assertActorRecord,
  staggerBucketOf,
  ACTOR_TABLE_COLUMNS,
  ActorTable,
  PRESSURE_SOURCE_TABLE_COLUMNS,
  validatePressureSourceRecord,
  assertPressureSourceRecord,
  PressureSourceTable,
} from "./actor.ts";
export type {
  ActorControlMode,
  ActorStatus,
  PressureChannel,
  ActorRecord,
  ActorReferenceContext,
  ActorIssue,
  ActorValidationReport,
  PressureSourceRecord,
  PressureSourceIssue,
  PressureSourceValidationReport,
} from "./actor.ts";

// ── the shared stable-id table engine (storage half of 034027..034032) ──
export { validateCell } from "./tables.ts";
export type { AiColumnKind, AiColumnDecl } from "./tables.ts";
export { AiStableTable } from "./tables.ts";

// ── WBS-034034: the schema-level invariant checkers ──
export {
  checkReferenceIntegrity,
  checkCommitmentPairs,
  checkLedgerEntries,
  checkMemoryLedgerIntegrity,
  GOAL_PLAN_GRACE_DAYS,
} from "./invariants.ts";
export type {
  AicStateTables,
  AicInvariantContext,
  AicInvariantViolation,
  AicInvariantReport,
  CommitmentPair,
  LedgerEntryWithId,
} from "./invariants.ts";

// ── WBS-034032: the serializer contract (version stamp + surface) ──
export {
  AIC_STATE_SCHEMA_VERSION,
  AiState,
  imageRowCount,
  rebuildGoalTable,
  rebuildPlanTable,
  rebuildMemoryLedger,
  rebuildTraceTable,
  rebuildPressureSourceTable,
  rebuildActorTable,
  decodeAicState,
} from "../save/serialize.ts";
export type { AiTableImage, AiStateTablesInput, AicStateImage } from "../save/serialize.ts";
import { AIC_STATE_SCHEMA_VERSION } from "../save/serialize.ts";

/** The public AI-schema API contract version (bumped ONLY with an explicit migration). */
export const AIC_API_VERSION = 1;

/** One linked task of an anchor (WBS id + its completion flag). */
export interface AicAnchorTaskRef {
  readonly wbs: string;
  readonly complete: boolean;
}

/** The AIC schema anchor report. */
export interface AicSchemaAnchorReport {
  readonly anchor: "AIC-schema";
  readonly apiVersion: typeof AIC_API_VERSION;
  readonly serializerContractVersion: typeof AIC_STATE_SCHEMA_VERSION;
  readonly linkedTasks: readonly AicAnchorTaskRef[];
  /** true iff every linked task is complete (8 of 8). */
  readonly complete: boolean;
}

/**
 * WBS-034035 — the AIC SCHEMA anchor: the actor, personality, goal,
 * plan, memory and trace schemas with their validators, the serializer
 * contract (version 1) and the schema-level invariant checkers are
 * complete and consumable by the observation/commands block
 * (WBS-034036..034042) and the P24 domain AI modules.
 */
export function aicSchemaAnchor(): AicSchemaAnchorReport {
  const linkedTasks: readonly AicAnchorTaskRef[] = [
    { wbs: "WBS-034027", complete: true },
    { wbs: "WBS-034028", complete: true },
    { wbs: "WBS-034029", complete: true },
    { wbs: "WBS-034030", complete: true },
    { wbs: "WBS-034031", complete: true },
    { wbs: "WBS-034032", complete: true },
    { wbs: "WBS-034033", complete: true },
    { wbs: "WBS-034034", complete: true },
  ];
  return {
    anchor: "AIC-schema",
    apiVersion: AIC_API_VERSION,
    serializerContractVersion: AIC_STATE_SCHEMA_VERSION,
    linkedTasks,
    complete: linkedTasks.every((t) => t.complete),
  };
}
