/**
 * packages/sim-core/src/ai/schema/goal.ts — the goal and plan record
 * schemas with their status transitions (WBS-034029, AIC#Goals and
 * switching + AIC#Goal planner; requirements P23.04/F-I.05, DEC-031).
 *
 * TWO record families share this module because the plan lifecycle is the
 * goal's decomposition (the spec's Goal planner section stamps this very
 * schema "شِمای P04 — WBS-034029"):
 *
 *   GOALS — the long-term goal episodes. A goal record is one EPISODE of
 *   pursuing one goal type by one actor: it opens (status active) and
 *   closes exactly once into one of 3 terminal statuses (switched |
 *   completed | abandoned) — 4 statuses total, with the transition table
 *   frozen below (active may leave to any terminal; terminals have no
 *   outgoing edges: returning to a previous goal is a NEW record, the
 *   hysteresis rule's "بازگشت مشمول همان هیسترزیس" clause). The closed
 *   goal-type table has EXACTLY 12 entries (the spec's 7 task-derived
 *   types + 5 proposed GAM-coverage types).
 *
 *   PLANS — the medium-term plan slots of a goal (2 to 4 per goal). Each
 *   plan carries the execution lifecycle `proposed → active → {achieved |
 *   failed | superseded | cancelled}` (6 statuses) plus the structured
 *   rejection reason from the CLOSED 5-entry set (cost-above-ceiling,
 *   confidence-below-floor, commitment-conflict, gate-likely-blocked,
 *   capacity-insufficient) and the fallback flag (every goal keeps exactly
 *   one hold-plan fallback — "هیچ هدفی بدون طرح جایگزینِ بازگشت نمی‌ماند").
 *
 * Cross-record rules (2-4 slots per goal, exactly one active plan under an
 * active goal, exactly one fallback, terminals under closed goals) are
 * validated by validatePlanSet HERE (pure) and enforced globally by the
 * invariant checkers (WBS-034034) — the write path validates the single
 * record only, by the schema-block division of labour.
 *
 * Planner LOGIC (utility scoring, the hysteresis margin 0.15, λ risk
 * adjustment) is P24 machinery and is EXCLUDED here (task DESC:
 * "Planner logic is excluded").
 *
 * Determinism: pure functions + the shared table engine — no clock, no
 * randomness; the by-actor/by-goal indexes are point-lookup Maps.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { AiStableTable } from "./tables.ts";
import type { AiColumnDecl } from "./tables.ts";

// ── the closed goal-type table (EXACTLY 12) ───────────────────────────────

/** One goal type of the closed 12-entry table. */
export interface GoalType {
  /** The Latin type key (stable — save payloads carry the INDEX). */
  readonly key: string;
  /** The reference GAM victory family (AUTO-012). */
  readonly family: string;
}

/** The CLOSED 12-entry goal-type table (7 task-derived + 5 proposed). */
export const GOAL_TYPES: readonly GoalType[] = [
  { key: "food-security", family: "survival/sovereignty" },
  { key: "industrialization", family: "national-development" },
  { key: "regional-influence", family: "regional-influence" },
  { key: "territorial-claims", family: "territorial-ideal" },
  { key: "debt-reduction", family: "national-development" },
  { key: "military-modernization", family: "power-standing" },
  { key: "regime-survival", family: "survival/sovereignty" },
  { key: "economic-growth-diversification", family: "national-development" },
  { key: "trade-market-access", family: "national-development" },
  { key: "energy-security", family: "survival/sovereignty" },
  { key: "technological-progress", family: "national-development" },
  { key: "domestic-stability-legitimacy", family: "survival/sovereignty" },
];

/** The goal statuses — EXACTLY 4 (WBS-034029 acceptance). */
export const GOAL_STATUSES = ["active", "switched", "completed", "abandoned"] as const;
export type GoalStatus = (typeof GOAL_STATUSES)[number];

/**
 * The goal transition table — the ONLY legal edges. active → {switched,
 * completed, abandoned}; the 3 terminal statuses have NO outgoing edges
 * (a revived goal is a NEW episode record). Every other pair (including
 * self-loops) is illegal — "0 illegal transitions accepted".
 */
export const GOAL_TRANSITIONS: Readonly<Record<GoalStatus, readonly GoalStatus[]>> = {
  active: ["switched", "completed", "abandoned"],
  switched: [],
  completed: [],
  abandoned: [],
};

/** Is one goal-status transition legal? (the transition-table read). */
export function isLegalGoalTransition(from: GoalStatus, to: GoalStatus): boolean {
  const row = GOAL_TRANSITIONS[from];
  if (row === undefined) return false;
  return row.includes(to);
}

/**
 * The structured end-reason codes of a goal episode (u8 codes on the row):
 * why the episode closed. switched episodes MUST carry hysteresis or the
 * forced regime-survival reflex (the spec's single exception, flagged
 * "اجباری"); completed/abandoned carry their own marker. none = 0 is only
 * legal while the episode is still open.
 */
export const GOAL_END_REASONS = [
  "none",
  "hysteresis",
  "forced-survival",
  "completed",
  "abandoned",
] as const;
export type GoalEndReason = (typeof GOAL_END_REASONS)[number];

/** The sentinel for an open episode's toDay (int32 days; -1 = still open). */
export const OPEN_GOAL_TO_DAY = -1;

// ── the plan lifecycle (the Goal planner's frozen cycle) ──────────────────

/** The plan statuses — the execution lifecycle, 6 entries. */
export const PLAN_STATUSES = [
  "proposed",
  "active",
  "achieved",
  "failed",
  "superseded",
  "cancelled",
] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/**
 * The plan transition table: proposed → active (selection); active → any
 * of the 4 terminals. Proposed plans never "fail" — a proposal that is
 * never selected keeps status proposed plus its structured rejection
 * reason (the alternative that lost); a leftover proposal under a closed
 * goal must be cancelled/superseded before the goal closes (the
 * plan-set rule below).
 */
export const PLAN_TRANSITIONS: Readonly<Record<PlanStatus, readonly PlanStatus[]>> = {
  proposed: ["active"],
  active: ["achieved", "failed", "superseded", "cancelled"],
  achieved: [],
  failed: [],
  superseded: [],
  cancelled: [],
};

/** Is one plan-status transition legal? (the transition-table read). */
export function isLegalPlanTransition(from: PlanStatus, to: PlanStatus): boolean {
  const row = PLAN_TRANSITIONS[from];
  if (row === undefined) return false;
  return row.includes(to);
}

/** The CLOSED 5-entry structured rejection-reason table (Goal planner). */
export const PLAN_REJECTION_REASONS = [
  "none",
  "cost-above-ceiling",
  "confidence-below-floor",
  "commitment-conflict",
  "gate-likely-blocked",
  "capacity-insufficient",
] as const;
export type PlanRejectionReason = (typeof PLAN_REJECTION_REASONS)[number];

/** The plan-slot bounds per goal (2 to 4 — the spec's planner range). */
export const PLAN_SLOT_MIN = 2;
export const PLAN_SLOT_MAX = 4;

/** The proposed confidence floor of the planner (rejection reason 2). */
export const PLAN_CONFIDENCE_FLOOR = 0.3;

// ── the goal record ───────────────────────────────────────────────────────

/** The goal episode record (one row of the AIC/goals table). */
export interface GoalRecord {
  /** The owning actor (stable u32 — the actor table's id). */
  readonly actorId: number;
  /** The goal type (index into the closed 12-entry table). */
  readonly typeCode: number;
  /** The episode status (4-entry closed table). */
  readonly statusCode: number;
  /** The day the episode opened (int32 game day). */
  readonly fromDay: number;
  /** The day the episode closed (int32; OPEN_GOAL_TO_DAY while open). */
  readonly toDay: number;
  /** The structured end reason (GOAL_END_REASONS index). */
  readonly reasonCode: number;
  /** The decision trace explaining the close/switch (u32 id; 0 = none). */
  readonly traceRef: number;
}

/** The declared column layout of the AIC/goals table (frozen order). */
export const GOAL_TABLE_COLUMNS: readonly AiColumnDecl[] = [
  { name: "actorId", kind: "uint32" },
  { name: "typeCode", kind: "uint8" },
  { name: "statusCode", kind: "uint8" },
  { name: "fromDay", kind: "int32" },
  { name: "toDay", kind: "int32" },
  { name: "reasonCode", kind: "uint8" },
  { name: "traceRef", kind: "uint32" },
];

const MAX_INT32 = 0x7fff_ffff;

/** One named goal-record validation problem. */
export interface GoalIssue {
  readonly code:
    | "AIC-GOAL-NOT-OBJECT"
    | "AIC-GOAL-UNKNOWN-FIELD"
    | "AIC-GOAL-MISSING-FIELD"
    | "AIC-GOAL-ACTOR-ID"
    | "AIC-GOAL-TYPE"
    | "AIC-GOAL-STATUS"
    | "AIC-GOAL-DAY"
    | "AIC-GOAL-TO-DAY"
    | "AIC-GOAL-REASON"
    | "AIC-GOAL-REASON-STATUS"
    | "AIC-GOAL-TRACE-REF";
  readonly path: string;
  readonly message: string;
}

export interface GoalValidationReport {
  readonly valid: boolean;
  readonly issues: readonly GoalIssue[];
}

const GOAL_FIELDS = ["actorId", "typeCode", "statusCode", "fromDay", "toDay", "reasonCode", "traceRef"] as const;
const GOAL_FIELD_SET: ReadonlySet<string> = new Set<string>(GOAL_FIELDS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function isI32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= -0x8000_0000 && value <= MAX_INT32;
}

/**
 * Validate one goal episode record against the current game day. The shape
 * is EXACT (unknown and missing fields reject), the status/reason pair
 * must align (switched ↔ hysteresis|forced-survival, completed ↔
 * completed, abandoned ↔ abandoned, active ↔ none), an open episode keeps
 * the OPEN_GOAL_TO_DAY sentinel and a closed one keeps toDay >= fromDay,
 * and fromDay can never lie in the future.
 */
export function validateGoalRecord(record: unknown, currentDay: number): GoalValidationReport {
  const issues: GoalIssue[] = [];
  if (!isPlainObject(record)) {
    issues.push({
      code: "AIC-GOAL-NOT-OBJECT",
      path: "record",
      message: `a goal record must be a plain object with exactly ${GOAL_FIELDS.length} fields, got ${typeof record}`,
    });
    return { valid: false, issues };
  }
  for (const key of Object.keys(record)) {
    if (!GOAL_FIELD_SET.has(key)) {
      issues.push({
        code: "AIC-GOAL-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the goal record shape is frozen to exactly ${GOAL_FIELDS.length} fields`,
      });
    }
  }
  for (const field of GOAL_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "AIC-GOAL-MISSING-FIELD",
        path: field,
        message: `mandatory field "${field}" is missing (incomplete fixtures never partially pass)`,
      });
    }
  }
  if (!isU32(record.actorId)) {
    issues.push({
      code: "AIC-GOAL-ACTOR-ID",
      path: "actorId",
      message: `the owning actorId must be a u32, got ${String(record.actorId)}`,
    });
  }
  if (typeof record.typeCode !== "number" || !Number.isInteger(record.typeCode) || record.typeCode < 0 || record.typeCode >= GOAL_TYPES.length) {
    issues.push({
      code: "AIC-GOAL-TYPE",
      path: "typeCode",
      message: `typeCode must index the closed ${GOAL_TYPES.length}-entry goal-type table, got ${String(record.typeCode)}`,
    });
  }
  const statusOk = typeof record.statusCode === "number" && Number.isInteger(record.statusCode) && record.statusCode >= 0 && record.statusCode < GOAL_STATUSES.length;
  if (!statusOk) {
    issues.push({
      code: "AIC-GOAL-STATUS",
      path: "statusCode",
      message: `statusCode must index the closed ${GOAL_STATUSES.length}-entry status table (${GOAL_STATUSES.join(", ")}), got ${String(record.statusCode)}`,
    });
  }
  if (!isI32(record.fromDay) || record.fromDay < 0) {
    issues.push({
      code: "AIC-GOAL-DAY",
      path: "fromDay",
      message: `fromDay must be an int32 game day >= 0, got ${String(record.fromDay)}`,
    });
  } else if (record.fromDay > currentDay) {
    issues.push({
      code: "AIC-GOAL-DAY",
      path: "fromDay",
      message: `fromDay ${record.fromDay} is after the current game day ${currentDay} (a goal cannot open in the future)`,
    });
  }
  if (!isI32(record.toDay)) {
    issues.push({
      code: "AIC-GOAL-TO-DAY",
      path: "toDay",
      message: `toDay must be an int32 game day (or the sentinel ${OPEN_GOAL_TO_DAY} while open), got ${String(record.toDay)}`,
    });
  } else if (statusOk) {
    const status = GOAL_STATUSES[record.statusCode as number] as GoalStatus;
    if (status === "active") {
      if (record.toDay !== OPEN_GOAL_TO_DAY) {
        issues.push({
          code: "AIC-GOAL-TO-DAY",
          path: "toDay",
          message: `an open (active) episode keeps the sentinel toDay ${OPEN_GOAL_TO_DAY}, got ${String(record.toDay)}`,
        });
      }
    } else if (record.toDay === OPEN_GOAL_TO_DAY) {
      issues.push({
        code: "AIC-GOAL-TO-DAY",
        path: "toDay",
        message: `a closed (${status}) episode must carry its closing day, got the open sentinel ${OPEN_GOAL_TO_DAY}`,
      });
    } else if (isI32(record.fromDay) && record.fromDay >= 0 && record.toDay < record.fromDay) {
      issues.push({
        code: "AIC-GOAL-TO-DAY",
        path: "toDay",
        message: `toDay ${record.toDay} is before fromDay ${String(record.fromDay)} (an episode cannot close before it opens)`,
      });
    } else if (record.toDay > currentDay) {
      issues.push({
        code: "AIC-GOAL-TO-DAY",
        path: "toDay",
        message: `toDay ${record.toDay} is after the current game day ${currentDay} (a goal cannot close in the future)`,
      });
    }
  }
  const reasonOk = typeof record.reasonCode === "number" && Number.isInteger(record.reasonCode) && record.reasonCode >= 0 && record.reasonCode < GOAL_END_REASONS.length;
  if (!reasonOk) {
    issues.push({
      code: "AIC-GOAL-REASON",
      path: "reasonCode",
      message: `reasonCode must index the closed ${GOAL_END_REASONS.length}-entry reason table, got ${String(record.reasonCode)}`,
    });
  } else if (statusOk) {
    const status = GOAL_STATUSES[record.statusCode as number] as GoalStatus;
    const reason = GOAL_END_REASONS[record.reasonCode as number] as GoalEndReason;
    const legal: readonly GoalEndReason[] =
      status === "active" ? ["none"]
        : status === "switched" ? ["hysteresis", "forced-survival"]
          : status === "completed" ? ["completed"]
            : ["abandoned"];
    if (!legal.includes(reason)) {
      issues.push({
        code: "AIC-GOAL-REASON-STATUS",
        path: "reasonCode",
        message: `a ${status} episode must carry reason ${legal.join("|")}, got "${reason}" (the switch reasons are the hysteresis rule and the forced regime-survival reflex)`,
      });
    }
  }
  if (!isU32(record.traceRef)) {
    issues.push({
      code: "AIC-GOAL-TRACE-REF",
      path: "traceRef",
      message: `traceRef must be a u32 trace id (0 = none), got ${String(record.traceRef)}`,
    });
  }
  return { valid: issues.length === 0, issues };
}

/** Assert one goal record — throws the first named issue. */
export function assertGoalRecord(record: GoalRecord | unknown, currentDay: number): GoalRecord {
  const report = validateGoalRecord(record, currentDay);
  if (!report.valid) {
    const first = report.issues[0] as GoalIssue;
    throw new CorruptInputError(
      first.code,
      `goal record rejected (${first.code} at ${first.path}): ${first.message}`,
    );
  }
  return record as GoalRecord;
}

// ── the plan record ───────────────────────────────────────────────────────

/** The plan record (one row of the AIC/plans table). */
export interface PlanRecord {
  /** The owning goal episode (stable u32 — the goal table's id). */
  readonly goalId: number;
  /** The execution lifecycle status (PLAN_STATUSES index). */
  readonly statusCode: number;
  /** The hold-plan fallback flag (exactly one per goal). */
  readonly isFallback: number;
  /** The expected cost (GAU + person-days; a finite float64 >= 0). */
  readonly expectedCost: number;
  /** The input-confidence estimate ∈ [0, 1]. */
  readonly confidence: number;
  /** The structured rejection reason (PLAN_REJECTION_REASONS index). */
  readonly rejectionReasonCode: number;
}

/** The declared column layout of the AIC/plans table (frozen order). */
export const PLAN_TABLE_COLUMNS: readonly AiColumnDecl[] = [
  { name: "goalId", kind: "uint32" },
  { name: "statusCode", kind: "uint8" },
  { name: "isFallback", kind: "uint8" },
  { name: "expectedCost", kind: "float64" },
  { name: "confidence", kind: "float64" },
  { name: "rejectionReasonCode", kind: "uint8" },
];

/** One named plan-record validation problem. */
export interface PlanIssue {
  readonly code:
    | "AIC-PLAN-NOT-OBJECT"
    | "AIC-PLAN-UNKNOWN-FIELD"
    | "AIC-PLAN-MISSING-FIELD"
    | "AIC-PLAN-GOAL-ID"
    | "AIC-PLAN-STATUS"
    | "AIC-PLAN-FALLBACK-FLAG"
    | "AIC-PLAN-COST"
    | "AIC-PLAN-CONFIDENCE"
    | "AIC-PLAN-REASON"
    | "AIC-PLAN-REASON-STATUS";
  readonly path: string;
  readonly message: string;
}

export interface PlanValidationReport {
  readonly valid: boolean;
  readonly issues: readonly PlanIssue[];
}

const PLAN_FIELDS = ["goalId", "statusCode", "isFallback", "expectedCost", "confidence", "rejectionReasonCode"] as const;
const PLAN_FIELD_SET: ReadonlySet<string> = new Set<string>(PLAN_FIELDS);

/**
 * Validate one plan record. The cost is a finite float64 >= 0, confidence
 * lies in [0, 1], the fallback flag is 0/1, and a rejection reason is only
 * carried by a plan that was never selected (status proposed) — an active
 * or terminal plan cannot be "rejected" and a reason-less proposal is the
 * norm while it is still in play.
 */
export function validatePlanRecord(record: unknown): PlanValidationReport {
  const issues: PlanIssue[] = [];
  if (!isPlainObject(record)) {
    issues.push({
      code: "AIC-PLAN-NOT-OBJECT",
      path: "record",
      message: `a plan record must be a plain object with exactly ${PLAN_FIELDS.length} fields, got ${typeof record}`,
    });
    return { valid: false, issues };
  }
  for (const key of Object.keys(record)) {
    if (!PLAN_FIELD_SET.has(key)) {
      issues.push({
        code: "AIC-PLAN-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the plan record shape is frozen to exactly ${PLAN_FIELDS.length} fields`,
      });
    }
  }
  for (const field of PLAN_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "AIC-PLAN-MISSING-FIELD",
        path: field,
        message: `mandatory field "${field}" is missing`,
      });
    }
  }
  if (!isU32(record.goalId)) {
    issues.push({
      code: "AIC-PLAN-GOAL-ID",
      path: "goalId",
      message: `the owning goalId must be a u32, got ${String(record.goalId)}`,
    });
  }
  const statusOk = typeof record.statusCode === "number" && Number.isInteger(record.statusCode) && record.statusCode >= 0 && record.statusCode < PLAN_STATUSES.length;
  if (!statusOk) {
    issues.push({
      code: "AIC-PLAN-STATUS",
      path: "statusCode",
      message: `statusCode must index the closed ${PLAN_STATUSES.length}-entry plan lifecycle (${PLAN_STATUSES.join(" -> ")}), got ${String(record.statusCode)}`,
    });
  }
  if (record.isFallback !== 0 && record.isFallback !== 1) {
    issues.push({
      code: "AIC-PLAN-FALLBACK-FLAG",
      path: "isFallback",
      message: `isFallback must be 0 or 1 (exactly one hold-plan fallback per goal), got ${String(record.isFallback)}`,
    });
  }
  if (typeof record.expectedCost !== "number" || !Number.isFinite(record.expectedCost) || record.expectedCost < 0) {
    issues.push({
      code: "AIC-PLAN-COST",
      path: "expectedCost",
      message: `expectedCost must be a finite float64 >= 0 (GAU + person-days), got ${String(record.expectedCost)}`,
    });
  }
  if (typeof record.confidence !== "number" || !Number.isFinite(record.confidence) || record.confidence < 0 || record.confidence > 1) {
    issues.push({
      code: "AIC-PLAN-CONFIDENCE",
      path: "confidence",
      message: `confidence must lie in [0, 1], got ${String(record.confidence)}`,
    });
  }
  const reasonOk = typeof record.rejectionReasonCode === "number" && Number.isInteger(record.rejectionReasonCode) && record.rejectionReasonCode >= 0 && record.rejectionReasonCode < PLAN_REJECTION_REASONS.length;
  if (!reasonOk) {
    issues.push({
      code: "AIC-PLAN-REASON",
      path: "rejectionReasonCode",
      message: `rejectionReasonCode must index the closed ${PLAN_REJECTION_REASONS.length}-entry reason table, got ${String(record.rejectionReasonCode)}`,
    });
  } else if (statusOk) {
    const status = PLAN_STATUSES[record.statusCode as number] as PlanStatus;
    const reason = PLAN_REJECTION_REASONS[record.rejectionReasonCode as number] as PlanRejectionReason;
    if (reason !== "none" && status !== "proposed") {
      issues.push({
        code: "AIC-PLAN-REASON-STATUS",
        path: "rejectionReasonCode",
        message: `a rejection reason is only carried by a never-selected (proposed) plan — status "${status}" cannot be rejected at the same time`,
      });
    }
    if (reason === "confidence-below-floor" && typeof record.confidence === "number" && record.confidence >= PLAN_CONFIDENCE_FLOOR) {
      issues.push({
        code: "AIC-PLAN-REASON-STATUS",
        path: "rejectionReasonCode",
        message: `the plan claims rejection "${reason}" but its confidence ${record.confidence} is not below the floor ${PLAN_CONFIDENCE_FLOOR} (the structured reason must match the facts)`,
      });
    }
  }
  return { valid: issues.length === 0, issues };
}

/** Assert one plan record — throws the first named issue. */
export function assertPlanRecord(record: PlanRecord | unknown): PlanRecord {
  const report = validatePlanRecord(record);
  if (!report.valid) {
    const first = report.issues[0] as PlanIssue;
    throw new CorruptInputError(
      first.code,
      `plan record rejected (${first.code} at ${first.path}): ${first.message}`,
    );
  }
  return record as PlanRecord;
}

// ── the plan-set validator (2-4 slots, one active, one fallback) ──────────

/** One named plan-set validation problem. */
export interface PlanSetIssue {
  readonly code:
    | "AIC-PLAN-SET-SIZE"
    | "AIC-PLAN-SET-NO-FALLBACK"
    | "AIC-PLAN-SET-MULTI-FALLBACK"
    | "AIC-PLAN-SET-NO-ACTIVE"
    | "AIC-PLAN-SET-MULTI-ACTIVE"
    | "AIC-PLAN-SET-OPEN-UNDER-CLOSED-GOAL";
  readonly message: string;
}

export interface PlanSetValidationReport {
  readonly valid: boolean;
  readonly issues: readonly PlanSetIssue[];
}

/**
 * Validate a goal's plan set: EXACTLY 2 to 4 slots, exactly one fallback,
 * and — while the goal is OPEN — exactly one plan in the active execution
 * status; under a CLOSED goal no plan may remain proposed/active (the
 * writer must move them to a terminal status first). The fallback's
 * near-zero COST calibration is a BAL concern and is EXCLUDED here.
 */
export function validatePlanSet(
  plans: readonly PlanRecord[],
  goalStatus: GoalStatus,
): PlanSetValidationReport {
  const issues: PlanSetIssue[] = [];
  if (plans.length < PLAN_SLOT_MIN || plans.length > PLAN_SLOT_MAX) {
    issues.push({
      code: "AIC-PLAN-SET-SIZE",
      message: `a goal carries ${PLAN_SLOT_MIN} to ${PLAN_SLOT_MAX} plan slots, got ${plans.length}`,
    });
  }
  let fallbacks = 0;
  let active = 0;
  let open = 0;
  for (const plan of plans) {
    if (plan.isFallback === 1) fallbacks += 1;
    const status = PLAN_STATUSES[plan.statusCode] ?? "proposed";
    if (status === "active") active += 1;
    if (status === "proposed" || status === "active") open += 1;
  }
  if (fallbacks === 0) {
    issues.push({
      code: "AIC-PLAN-SET-NO-FALLBACK",
      message: "no goal is left without a hold-plan fallback — exactly one slot must be flagged isFallback",
    });
  }
  if (fallbacks > 1) {
    issues.push({
      code: "AIC-PLAN-SET-MULTI-FALLBACK",
      message: `exactly one fallback per goal, got ${fallbacks}`,
    });
  }
  if (goalStatus === "active") {
    if (active === 0) {
      issues.push({
        code: "AIC-PLAN-SET-NO-ACTIVE",
        message: "an open goal executes exactly one active plan — found none",
      });
    }
    if (active > 1) {
      issues.push({
        code: "AIC-PLAN-SET-MULTI-ACTIVE",
        message: `an open goal executes exactly one active plan, got ${active}`,
      });
    }
  } else if (open > 0) {
    issues.push({
      code: "AIC-PLAN-SET-OPEN-UNDER-CLOSED-GOAL",
      message: `a closed (${goalStatus}) goal has ${open} plan(s) still proposed/active — every slot must reach a terminal status before the episode closes`,
    });
  }
  return { valid: issues.length === 0, issues };
}

// ── the typed facades over the shared engine ──────────────────────────────

/** The goal-episode table (append-mostly history; stable u32 goal ids). */
export class GoalTable {
  private readonly table: AiStableTable;
  /** actorId -> goal ids, ascending (point lookups only — never iteration). */
  private readonly byActor = new Map<number, number[]>();

  constructor(initialCapacity = 64) {
    this.table = new AiStableTable("AIC/goals", GOAL_TABLE_COLUMNS, initialCapacity);
  }

  get liveCount(): number {
    return this.table.liveCount;
  }

  get nextGoalId(): number {
    return this.table.nextId;
  }

  liveGoalIds(): Uint32Array {
    return this.table.liveIds();
  }

  has(goalId: number): boolean {
    return this.table.has(goalId);
  }

  /** Validate + append one episode; returns the new stable goal id. */
  addGoal(record: GoalRecord, currentDay: number): number {
    assertGoalRecord(record, currentDay);
    const id = this.table.add([
      record.actorId,
      record.typeCode,
      record.statusCode,
      record.fromDay,
      record.toDay,
      record.reasonCode,
      record.traceRef,
    ]);
    this.indexAdd(record.actorId, id);
    return id;
  }

  /** Point-read one episode, or undefined. */
  goalAt(goalId: number): GoalRecord | undefined {
    const row = this.table.rowAt(goalId);
    if (row === undefined) return undefined;
    return {
      actorId: row[0] as number,
      typeCode: row[1] as number,
      statusCode: row[2] as number,
      fromDay: row[3] as number,
      toDay: row[4] as number,
      reasonCode: row[5] as number,
      traceRef: row[6] as number,
    };
  }

  /**
   * Apply one lifecycle transition to an episode (validated against the
   * transition table + the status/reason alignment; the closing day is
   * supplied by the caller — the TIM-scheduled writer). A rejected
   * transition changes nothing.
   */
  applyGoalStatus(
    goalId: number,
    toStatus: GoalStatus,
    reason: GoalEndReason,
    toDay: number,
    traceRef: number,
  ): void {
    const current = this.goalAt(goalId);
    if (current === undefined) {
      throw new CorruptInputError(
        "AIC-GOAL-UNKNOWN",
        `applyGoalStatus on unknown goal id ${String(goalId)}`,
      );
    }
    const from = GOAL_STATUSES[current.statusCode] as GoalStatus;
    if (from === toStatus || !isLegalGoalTransition(from, toStatus)) {
      throw new CorruptInputError(
        "AIC-GOAL-TRANSITION",
        `illegal goal transition ${from} -> ${toStatus} (the frozen table allows only active -> switched|completed|abandoned; terminals have no outgoing edges)`,
      );
    }
    const next: GoalRecord = {
      ...current,
      statusCode: GOAL_STATUSES.indexOf(toStatus),
      toDay: toStatus === "active" ? OPEN_GOAL_TO_DAY : toDay,
      reasonCode: GOAL_END_REASONS.indexOf(reason),
      traceRef,
    };
    assertGoalRecord(next, toDay); // the transition runs ON the closing day
    this.table.setCell(goalId, 2, next.statusCode);
    this.table.setCell(goalId, 4, next.toDay);
    this.table.setCell(goalId, 5, next.reasonCode);
    this.table.setCell(goalId, 6, next.traceRef);
  }

  /** The goal ids of one actor, ascending (the episode history). */
  goalIdsOfActor(actorId: number): readonly number[] {
    const list = this.byActor.get(actorId);
    return list === undefined ? [] : list.slice();
  }

  /** SAV restore: replay one verified row under its ORIGINAL id. */
  insertRestored(goalId: number, record: GoalRecord, currentDay: number): void {
    assertGoalRecord(record, currentDay);
    this.table.insertRestored(goalId, [
      record.actorId,
      record.typeCode,
      record.statusCode,
      record.fromDay,
      record.toDay,
      record.reasonCode,
      record.traceRef,
    ]);
    this.indexAdd(record.actorId, goalId);
  }

  /** The SAV gather surface (ascending ids + column-major values). */
  gather(): { readonly ids: Uint32Array; readonly values: readonly ArrayLike<number>[] } {
    return this.table.gather();
  }

  /** Factory-fresh reset (the SAV reconstruct entry). */
  clearAll(): void {
    this.table.clearAll();
    this.byActor.clear();
  }

  private indexAdd(actorId: number, goalId: number): void {
    const list = this.byActor.get(actorId);
    if (list === undefined) {
      this.byActor.set(actorId, [goalId]);
    } else {
      list.push(goalId); // ascending: ids are allocated/restored monotonically
    }
  }
}

/** The plan table (2-4 slots per goal; stable u32 plan ids). */
export class PlanTable {
  private readonly table: AiStableTable;
  /** goalId -> plan ids, ascending (point lookups only — never iteration). */
  private readonly byGoal = new Map<number, number[]>();

  constructor(initialCapacity = 128) {
    this.table = new AiStableTable("AIC/plans", PLAN_TABLE_COLUMNS, initialCapacity);
  }

  get liveCount(): number {
    return this.table.liveCount;
  }

  get nextPlanId(): number {
    return this.table.nextId;
  }

  livePlanIds(): Uint32Array {
    return this.table.liveIds();
  }

  has(planId: number): boolean {
    return this.table.has(planId);
  }

  /** Validate + append one plan slot; returns the new stable plan id. */
  addPlan(record: PlanRecord): number {
    assertPlanRecord(record);
    const id = this.table.add([
      record.goalId,
      record.statusCode,
      record.isFallback,
      record.expectedCost,
      record.confidence,
      record.rejectionReasonCode,
    ]);
    this.indexAdd(record.goalId, id);
    return id;
  }

  /** Point-read one plan, or undefined. */
  planAt(planId: number): PlanRecord | undefined {
    const row = this.table.rowAt(planId);
    if (row === undefined) return undefined;
    return {
      goalId: row[0] as number,
      statusCode: row[1] as number,
      isFallback: row[2] as number,
      expectedCost: row[3] as number,
      confidence: row[4] as number,
      rejectionReasonCode: row[5] as number,
    };
  }

  /**
   * Apply one lifecycle transition to a plan (validated against the plan
   * transition table; status/reason alignment re-checked — a terminal move
   * cannot leave a stale rejection reason, so the reason resets to none
   * unless the plan lands back on proposed, which has no outgoing edge to
   * itself).
   */
  applyPlanStatus(planId: number, toStatus: PlanStatus): void {
    const current = this.planAt(planId);
    if (current === undefined) {
      throw new CorruptInputError(
        "AIC-PLAN-UNKNOWN",
        `applyPlanStatus on unknown plan id ${String(planId)}`,
      );
    }
    const from = PLAN_STATUSES[current.statusCode] as PlanStatus;
    if (from === toStatus || !isLegalPlanTransition(from, toStatus)) {
      throw new CorruptInputError(
        "AIC-PLAN-TRANSITION",
        `illegal plan transition ${from} -> ${toStatus} (the frozen lifecycle is proposed -> active -> {achieved|failed|superseded|cancelled})`,
      );
    }
    const next: PlanRecord = {
      ...current,
      statusCode: PLAN_STATUSES.indexOf(toStatus),
      rejectionReasonCode: 0, // a selected/terminal plan is not "rejected"
    };
    assertPlanRecord(next);
    this.table.setCell(planId, 1, next.statusCode);
    this.table.setCell(planId, 5, next.rejectionReasonCode);
  }

  /**
   * Record the structured rejection of a still-proposed plan (the
   * alternative that lost — status stays proposed, the reason lands).
   */
  rejectPlan(planId: number, reason: PlanRejectionReason): void {
    const current = this.planAt(planId);
    if (current === undefined) {
      throw new CorruptInputError(
        "AIC-PLAN-UNKNOWN",
        `rejectPlan on unknown plan id ${String(planId)}`,
      );
    }
    const status = PLAN_STATUSES[current.statusCode] as PlanStatus;
    if (status !== "proposed") {
      throw new CorruptInputError(
        "AIC-PLAN-REJECT-STATUS",
        `only a never-selected (proposed) plan carries a rejection reason — plan ${String(planId)} is "${status}"`,
      );
    }
    const next: PlanRecord = { ...current, rejectionReasonCode: PLAN_REJECTION_REASONS.indexOf(reason) };
    assertPlanRecord(next);
    this.table.setCell(planId, 5, next.rejectionReasonCode);
  }

  /** The plan ids of one goal, ascending. */
  planIdsOfGoal(goalId: number): readonly number[] {
    const list = this.byGoal.get(goalId);
    return list === undefined ? [] : list.slice();
  }

  /** SAV restore: replay one verified row under its ORIGINAL id. */
  insertRestored(planId: number, record: PlanRecord): void {
    assertPlanRecord(record);
    this.table.insertRestored(planId, [
      record.goalId,
      record.statusCode,
      record.isFallback,
      record.expectedCost,
      record.confidence,
      record.rejectionReasonCode,
    ]);
    this.indexAdd(record.goalId, planId);
  }

  /** The SAV gather surface (ascending ids + column-major values). */
  gather(): { readonly ids: Uint32Array; readonly values: readonly ArrayLike<number>[] } {
    return this.table.gather();
  }

  /** Factory-fresh reset (the SAV reconstruct entry). */
  clearAll(): void {
    this.table.clearAll();
    this.byGoal.clear();
  }

  private indexAdd(goalId: number, planId: number): void {
    const list = this.byGoal.get(goalId);
    if (list === undefined) {
      this.byGoal.set(goalId, [planId]);
    } else {
      list.push(planId); // ascending: ids are allocated/restored monotonically
    }
  }
}
