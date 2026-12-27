/**
 * packages/sim-core/src/ai/schema/trace.ts — the decision trace record
 * schema for explanation records (WBS-034031, AIC#Explanation levels +
 * AIC#Plug-in contract; requirements P37.01/P37.11/P23.15, AUTO-042).
 *
 * A trace is the DEVELOPER/payer explanation record of ONE decision: the
 * decision id (the record's stable id — "0 traces without decision id"),
 * the layer that decided (the closed 5-layer table), EXACTLY 3 top
 * factors with their contributions plus the remainder factor (the
 * utility extraction's frozen output shape: sort the contributions
 * descending, take three, sum the rest — ties broken by the SMALLER
 * factor key), and 2 to 4 examined alternatives each carrying its
 * rejection marker + reason (the spec's "فهرست گزینه‌های بررسی‌شده (حداقل
 * ۲)" with the WBS cap of 4). The total factors carried on a record are
 * capped at 5 (3 top + remainder + … — the spec's FND#observability cap).
 *
 * The citable in-game FACTOR catalogue is the closed 10-entry table
 * (AIC#Explanation content): only observable factors — a trace field can
 * never cite hidden intel (the no-leak rule; the leak REVIEW is
 * WBS-034069, P24). Rendering, panel layout and the ≤2-sentence player
 * summaries are UIX's job and are EXCLUDED (task DESC: "Rendering is
 * excluded").
 *
 * Determinism: pure functions + the shared table engine — no clock, no
 * randomness.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { AiStableTable } from "./tables.ts";
import type { AiColumnDecl } from "./tables.ts";

/** The decision layers — the closed 5-entry table (AIC#Decision hierarchy). */
export const DECISION_LAYERS = [
  "strategic-goal",
  "national-policy",
  "medium-plan",
  "tactical",
  "reactive",
] as const;
export type DecisionLayer = (typeof DECISION_LAYERS)[number];

/** EXACTLY 3 top-factor slots per trace (the extraction's frozen shape). */
export const TRACE_FACTOR_SLOTS = 3;

/** The total factor cap of a record (3 top + remainder; FND#observability). */
export const TRACE_MAX_FACTORS = 5;

/** The examined-alternative bounds: at least 2 (AUTO-042), at most 4 (WBS). */
export const TRACE_ALTERNATIVE_MIN = 2;
export const TRACE_ALTERNATIVE_MAX = 4;

/**
 * The citable in-game factor catalogue — the CLOSED 10-entry table
 * (8 task-derived + 2 proposed). A trace factor key must index this
 * table; hidden-intel fields have no key here, which is the schema-level
 * half of the no-leak rule (the runtime leak review is WBS-034069).
 */
export const EXPLANATION_FACTORS = [
  "supply",
  "budget",
  "threat",
  "public-opinion",
  "treaty-obligation",
  "market-price",
  "resource-shortage",
  "strategic-goal",
  "memory-weight",
  "pressure-channel",
] as const;
export type ExplanationFactor = (typeof EXPLANATION_FACTORS)[number];

/**
 * The alternative rejection reasons: the planner's closed 5-entry set
 * (AIC#Goal planner) plus "lower-utility" — the alternative that simply
 * scored lower — plus none for the chosen option.
 */
export const TRACE_ALTERNATIVE_REASONS = [
  "none",
  "lower-utility",
  "cost-above-ceiling",
  "confidence-below-floor",
  "commitment-conflict",
  "gate-likely-blocked",
  "capacity-insufficient",
] as const;
export type TraceAlternativeReason = (typeof TRACE_ALTERNATIVE_REASONS)[number];

/** The float tolerance of the contribution-sum closure (relative, 1e-9). */
export const TRACE_SUM_TOLERANCE = 1e-9;

/** One top factor: the citable key + its contribution to the decision. */
export interface TraceFactor {
  /** The factor key (index into EXPLANATION_FACTORS; never negative). */
  readonly key: number;
  /** The contribution c_i = w_i·f_i/Σw ∈ [0, 1] (the extraction formula). */
  readonly contribution: number;
}

/** One examined alternative: its label key + rejection marker + reason. */
export interface TraceAlternative {
  /** The alternative's label key (domain plugin catalogues; 0 = unused slot). */
  readonly key: number;
  /** Was this alternative the one rejected (vs the chosen option)? */
  readonly rejected: boolean;
  /** The structured rejection reason (TRACE_ALTERNATIVE_REASONS index). */
  readonly reasonCode: number;
}

/** The decision trace record (one row of the AIC/traces table). */
export interface DecisionTraceRecord {
  /** The deciding actor (stable u32 — the actor table's id). */
  readonly actorId: number;
  /** The deciding layer (DECISION_LAYERS index). */
  readonly layerCode: number;
  /** EXACTLY 3 top factors, contributions in DESCENDING order. */
  readonly factors: readonly [TraceFactor, TraceFactor, TraceFactor];
  /** The remainder contribution (the sum of all non-top factors). */
  readonly remainder: number;
  /** 2 to 4 examined alternatives (unused fixed slots carry key 0). */
  readonly alternatives: readonly TraceAlternative[];
}

/**
 * The declared column layout of the AIC/traces table (frozen order): the
 * 3 factor slots (key + contribution each) and the 4 alternative slots
 * (key + rejected + reason each) are FIXED-WIDTH columns — an unused
 * alternative slot carries key 0, which the validator rejects as an
 * ACTIVE alternative but accepts as padding.
 */
export const TRACE_TABLE_COLUMNS: readonly AiColumnDecl[] = [
  { name: "actorId", kind: "uint32" },
  { name: "layerCode", kind: "uint8" },
  { name: "factor1Key", kind: "uint32" },
  { name: "factor1Contribution", kind: "float64" },
  { name: "factor2Key", kind: "uint32" },
  { name: "factor2Contribution", kind: "float64" },
  { name: "factor3Key", kind: "uint32" },
  { name: "factor3Contribution", kind: "float64" },
  { name: "remainder", kind: "float64" },
  { name: "alt1Key", kind: "uint32" },
  { name: "alt1Rejected", kind: "uint8" },
  { name: "alt1Reason", kind: "uint8" },
  { name: "alt2Key", kind: "uint32" },
  { name: "alt2Rejected", kind: "uint8" },
  { name: "alt2Reason", kind: "uint8" },
  { name: "alt3Key", kind: "uint32" },
  { name: "alt3Rejected", kind: "uint8" },
  { name: "alt3Reason", kind: "uint8" },
  { name: "alt4Key", kind: "uint32" },
  { name: "alt4Rejected", kind: "uint8" },
  { name: "alt4Reason", kind: "uint8" },
];

/** One named trace validation problem. */
export interface TraceIssue {
  readonly code:
    | "AIC-TRACE-NOT-OBJECT"
    | "AIC-TRACE-UNKNOWN-FIELD"
    | "AIC-TRACE-MISSING-FIELD"
    | "AIC-TRACE-ACTOR-ID"
    | "AIC-TRACE-LAYER"
    | "AIC-TRACE-FACTORS"
    | "AIC-TRACE-FACTOR-KEY"
    | "AIC-TRACE-FACTOR-CONTRIBUTION"
    | "AIC-TRACE-FACTOR-ORDER"
    | "AIC-TRACE-REMAINDER"
    | "AIC-TRACE-SUM"
    | "AIC-TRACE-ALTERNATIVES"
    | "AIC-TRACE-ALTERNATIVE-SLOT"
    | "AIC-TRACE-ALTERNATIVE-REASON";
  readonly path: string;
  readonly message: string;
}

export interface TraceValidationReport {
  readonly valid: boolean;
  readonly issues: readonly TraceIssue[];
}

const TRACE_FIELDS = ["actorId", "layerCode", "factors", "remainder", "alternatives"] as const;
const TRACE_FIELD_SET: ReadonlySet<string> = new Set<string>(TRACE_FIELDS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function inUnit(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/**
 * Validate one decision trace: EXACTLY 3 factor slots (each with a citable
 * key from the closed 10-entry catalogue and a contribution in [0, 1], in
 * DESCENDING contribution order — ties by the smaller key), a remainder in
 * [0, 1] whose sum with the three contributions stays <= 1 + 1e-9 (the
 * extraction identity Σc_i = U ∈ [0, 1]; the relative tolerance absorbs
 * the float64 rounding chain — the P04-RV-9 lesson), and 2 to 4
 * alternatives with key != 0, a rejection marker and a reason from the
 * closed 7-entry table (the chosen option keeps reason none).
 */
export function validateTraceRecord(record: unknown): TraceValidationReport {
  const issues: TraceIssue[] = [];
  if (!isPlainObject(record)) {
    issues.push({
      code: "AIC-TRACE-NOT-OBJECT",
      path: "record",
      message: `a decision trace must be a plain object with exactly ${TRACE_FIELDS.length} fields, got ${typeof record}`,
    });
    return { valid: false, issues };
  }
  for (const key of Object.keys(record)) {
    if (!TRACE_FIELD_SET.has(key)) {
      issues.push({
        code: "AIC-TRACE-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the trace shape is frozen to exactly ${TRACE_FIELDS.length} fields`,
      });
    }
  }
  for (const field of TRACE_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "AIC-TRACE-MISSING-FIELD",
        path: field,
        message: `mandatory field "${field}" is missing`,
      });
    }
  }
  if (!isU32(record.actorId)) {
    issues.push({
      code: "AIC-TRACE-ACTOR-ID",
      path: "actorId",
      message: `the deciding actorId must be a u32, got ${String(record.actorId)}`,
    });
  }
  if (
    typeof record.layerCode !== "number" || !Number.isInteger(record.layerCode) ||
    record.layerCode < 0 || record.layerCode >= DECISION_LAYERS.length
  ) {
    issues.push({
      code: "AIC-TRACE-LAYER",
      path: "layerCode",
      message: `layerCode must index the closed ${DECISION_LAYERS.length}-layer table (${DECISION_LAYERS.join(", ")}), got ${String(record.layerCode)}`,
    });
  }
  const factors = record.factors;
  if (!Array.isArray(factors) || factors.length !== TRACE_FACTOR_SLOTS) {
    issues.push({
      code: "AIC-TRACE-FACTORS",
      path: "factors",
      message: `a trace holds EXACTLY ${TRACE_FACTOR_SLOTS} top factors, got ${Array.isArray(factors) ? factors.length : typeof factors}`,
    });
  } else {
    let prevContribution = Number.POSITIVE_INFINITY;
    let prevKey = -1;
    let sum = 0;
    for (let i = 0; i < factors.length; i++) {
      const factor = factors[i];
      if (!isPlainObject(factor) || !isU32(factor.key)) {
        issues.push({
          code: "AIC-TRACE-FACTOR-KEY",
          path: `factors[${i}]`,
          message: `factor ${i}'s key must be a u32 index into the closed ${EXPLANATION_FACTORS.length}-entry citable catalogue, got ${String(factor?.["key"])}`,
        });
        continue;
      }
      if (factor.key >= EXPLANATION_FACTORS.length) {
        issues.push({
          code: "AIC-TRACE-FACTOR-KEY",
          path: `factors[${i}]`,
          message: `factor ${i}'s key ${factor.key} does not index the closed ${EXPLANATION_FACTORS.length}-entry citable catalogue (${EXPLANATION_FACTORS.join(", ")}) — hidden-intel fields have no key`,
        });
        continue;
      }
      if (!inUnit(factor.contribution)) {
        issues.push({
          code: "AIC-TRACE-FACTOR-CONTRIBUTION",
          path: `factors[${i}]`,
          message: `factor ${i}'s contribution must lie in [0, 1], got ${String(factor.contribution)}`,
        });
        continue;
      }
      sum += factor.contribution;
      if (factor.contribution > prevContribution + 0 || (factor.contribution === prevContribution && factor.key < prevKey)) {
        issues.push({
          code: "AIC-TRACE-FACTOR-ORDER",
          path: `factors[${i}]`,
          message: `the top factors are sorted DESCENDING by contribution (ties by the SMALLER key): factor ${i} (key ${factor.key}, ${factor.contribution}) violates the order after (key ${prevKey}, ${prevContribution})`,
        });
      }
      prevContribution = factor.contribution;
      prevKey = factor.key;
    }
    if (!inUnit(record.remainder)) {
      issues.push({
        code: "AIC-TRACE-REMAINDER",
        path: "remainder",
        message: `the remainder contribution must lie in [0, 1], got ${String(record.remainder)}`,
      });
    } else {
      const total = sum + record.remainder;
      if (total > 1 + TRACE_SUM_TOLERANCE) {
        issues.push({
          code: "AIC-TRACE-SUM",
          path: "remainder",
          message: `the 3 contributions + remainder must close at the decision's utility U ∈ [0, 1] (Σc_i = U), got ${total} (tolerance ${TRACE_SUM_TOLERANCE})`,
        });
      }
    }
  }
  const alternatives = record.alternatives;
  if (!Array.isArray(alternatives)) {
    issues.push({
      code: "AIC-TRACE-ALTERNATIVES",
      path: "alternatives",
      message: `the examined alternatives must be an array of ${TRACE_ALTERNATIVE_MIN} to ${TRACE_ALTERNATIVE_MAX} slots, got ${typeof alternatives}`,
    });
  } else {
    if (alternatives.length < TRACE_ALTERNATIVE_MIN || alternatives.length > TRACE_ALTERNATIVE_MAX) {
      issues.push({
        code: "AIC-TRACE-ALTERNATIVES",
        path: "alternatives",
        message: `a trace examines ${TRACE_ALTERNATIVE_MIN} to ${TRACE_ALTERNATIVE_MAX} alternatives (at least 2 — AUTO-042; at most 4 — the WBS cap), got ${alternatives.length}`,
      });
    }
    for (let i = 0; i < alternatives.length; i++) {
      const alt = alternatives[i];
      if (!isPlainObject(alt)) {
        issues.push({
          code: "AIC-TRACE-ALTERNATIVE-SLOT",
          path: `alternatives[${i}]`,
          message: `alternative ${i} must be a plain object { key, rejected, reasonCode }, got ${typeof alt}`,
        });
        continue;
      }
      if (!isU32(alt.key) || alt.key === 0) {
        issues.push({
          code: "AIC-TRACE-ALTERNATIVE-SLOT",
          path: `alternatives[${i}]`,
          message: `alternative ${i}'s key must be a NON-ZERO u32 label (0 is the unused-slot padding), got ${String(alt.key)}`,
        });
        continue;
      }
      if (alt.rejected !== 0 && alt.rejected !== 1 && alt.rejected !== true && alt.rejected !== false) {
        issues.push({
          code: "AIC-TRACE-ALTERNATIVE-SLOT",
          path: `alternatives[${i}]`,
          message: `alternative ${i}'s rejected marker must be boolean (or 0/1), got ${String(alt.rejected)}`,
        });
        continue;
      }
      if (
        typeof alt.reasonCode !== "number" || !Number.isInteger(alt.reasonCode) ||
        alt.reasonCode < 0 || alt.reasonCode >= TRACE_ALTERNATIVE_REASONS.length
      ) {
        issues.push({
          code: "AIC-TRACE-ALTERNATIVE-REASON",
          path: `alternatives[${i}]`,
          message: `alternative ${i}'s reasonCode must index the closed ${TRACE_ALTERNATIVE_REASONS.length}-entry reason table, got ${String(alt.reasonCode)}`,
        });
        continue;
      }
      const reason = TRACE_ALTERNATIVE_REASONS[alt.reasonCode as number] as TraceAlternativeReason;
      const isRejected = alt.rejected === true || alt.rejected === 1;
      if (isRejected && reason === "none") {
        issues.push({
          code: "AIC-TRACE-ALTERNATIVE-REASON",
          path: `alternatives[${i}]`,
          message: `a REJECTED alternative carries a structured reason — "none" is only for the chosen option`,
        });
      }
      if (!isRejected && reason !== "none") {
        issues.push({
          code: "AIC-TRACE-ALTERNATIVE-REASON",
          path: `alternatives[${i}]`,
          message: `the CHOSEN alternative keeps reason "none" — got "${reason}"`,
        });
      }
    }
  }
  return { valid: issues.length === 0, issues };
}

/** Assert one trace — throws the first named issue. */
export function assertTraceRecord(record: DecisionTraceRecord | unknown): DecisionTraceRecord {
  const report = validateTraceRecord(record);
  if (!report.valid) {
    const first = report.issues[0] as TraceIssue;
    throw new CorruptInputError(
      first.code,
      `decision trace rejected (${first.code} at ${first.path}): ${first.message}`,
    );
  }
  return record as DecisionTraceRecord;
}

/** The trace table (append-only explanation archive; stable u32 decision ids). */
export class TraceTable {
  private readonly table: AiStableTable;
  /** actorId -> decision ids, ascending (point lookups only — never iteration). */
  private readonly byActor = new Map<number, number[]>();

  constructor(initialCapacity = 128) {
    this.table = new AiStableTable("AIC/traces", TRACE_TABLE_COLUMNS, initialCapacity);
  }

  get liveCount(): number {
    return this.table.liveCount;
  }

  get nextDecisionId(): number {
    return this.table.nextId;
  }

  liveDecisionIds(): Uint32Array {
    return this.table.liveIds();
  }

  has(decisionId: number): boolean {
    return this.table.has(decisionId);
  }

  /** Validate + append one trace; returns the decision id (never 0). */
  addTrace(record: DecisionTraceRecord): number {
    assertTraceRecord(record);
    const padded = padAlternatives(record.alternatives);
    const id = this.table.add([
      record.actorId,
      record.layerCode,
      record.factors[0]!.key,
      record.factors[0]!.contribution,
      record.factors[1]!.key,
      record.factors[1]!.contribution,
      record.factors[2]!.key,
      record.factors[2]!.contribution,
      record.remainder,
      padded[0]!.key,
      padded[0]!.rejected ? 1 : 0,
      padded[0]!.reasonCode,
      padded[1]!.key,
      padded[1]!.rejected ? 1 : 0,
      padded[1]!.reasonCode,
      padded[2]!.key,
      padded[2]!.rejected ? 1 : 0,
      padded[2]!.reasonCode,
      padded[3]!.key,
      padded[3]!.rejected ? 1 : 0,
      padded[3]!.reasonCode,
    ]);
    this.indexAdd(record.actorId, id);
    return id;
  }

  /** Point-read one trace, or undefined. */
  traceAt(decisionId: number): DecisionTraceRecord | undefined {
    const row = this.table.rowAt(decisionId);
    if (row === undefined) return undefined;
    const alternatives: TraceAlternative[] = [];
    for (let s = 0; s < 4; s++) {
      const base = 9 + s * 3;
      const key = row[base] as number;
      if (key === 0) continue; // unused padding slot
      alternatives.push({
        key,
        rejected: (row[base + 1] as number) === 1,
        reasonCode: row[base + 2] as number,
      });
    }
    return {
      actorId: row[0] as number,
      layerCode: row[1] as number,
      factors: [
        { key: row[2] as number, contribution: row[3] as number },
        { key: row[4] as number, contribution: row[5] as number },
        { key: row[6] as number, contribution: row[7] as number },
      ],
      remainder: row[8] as number,
      alternatives,
    };
  }

  /** The decision ids of one actor, ascending. */
  decisionIdsOfActor(actorId: number): readonly number[] {
    const list = this.byActor.get(actorId);
    return list === undefined ? [] : list.slice();
  }

  /** SAV restore: replay one verified trace under its ORIGINAL id. */
  insertRestored(decisionId: number, record: DecisionTraceRecord): void {
    assertTraceRecord(record);
    const padded = padAlternatives(record.alternatives);
    this.table.insertRestored(decisionId, [
      record.actorId,
      record.layerCode,
      record.factors[0]!.key,
      record.factors[0]!.contribution,
      record.factors[1]!.key,
      record.factors[1]!.contribution,
      record.factors[2]!.key,
      record.factors[2]!.contribution,
      record.remainder,
      padded[0]!.key,
      padded[0]!.rejected ? 1 : 0,
      padded[0]!.reasonCode,
      padded[1]!.key,
      padded[1]!.rejected ? 1 : 0,
      padded[1]!.reasonCode,
      padded[2]!.key,
      padded[2]!.rejected ? 1 : 0,
      padded[2]!.reasonCode,
      padded[3]!.key,
      padded[3]!.rejected ? 1 : 0,
      padded[3]!.reasonCode,
    ]);
    this.indexAdd(record.actorId, decisionId);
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

  private indexAdd(actorId: number, decisionId: number): void {
    const list = this.byActor.get(actorId);
    if (list === undefined) {
      this.byActor.set(actorId, [decisionId]);
    } else {
      list.push(decisionId); // ascending: ids are allocated monotonically
    }
  }
}

/** Pad the alternative list to exactly 4 fixed slots (key 0 = unused). */
function padAlternatives(alternatives: readonly TraceAlternative[]): readonly TraceAlternative[] {
  const padded: TraceAlternative[] = alternatives.map((a) => ({
    key: a.key,
    // Boolean() normalises the lenient 0/1 forms the unknown-input
    // validator accepts onto the frozen boolean form
    rejected: Boolean(a.rejected),
    reasonCode: a.reasonCode,
  }));
  while (padded.length < TRACE_ALTERNATIVE_MAX) {
    padded.push({ key: 0, rejected: false, reasonCode: 0 });
  }
  return padded;
}
