/**
 * packages/sim-core/src/ai/schema/actor.ts — the AI actor record schema
 * with field validators (WBS-034027, AIC#Actor model; requirements
 * F-I.05/F-A.03, DEC-002, AUTO-042).
 *
 * One actor record per scenario country: the P04 PERSISTENT HALF of the
 * frozen 20-field actor model. Domain-owned and derived fields are
 * EXCLUDED from the record by the model's own ownership table:
 *   - difficultyCoefficients — BAL's read-only truth (ASM-022);
 *   - commitments[] — DIP's truth, AIC keeps references only (the
 *     commitment-pair checks take them as inputs, WBS-034034);
 *   - rngStreamId — KRN's PRNG stream state (the kernel serde owns the
 *     streams; AIC derives them per decision, WBS-034036);
 *   - staggerBucket — DERIVED (actorId mod 30) and never stored;
 *   - goalHistory[] and plans[] — their own tables (WBS-034029), this
 *     record holds only the active goal pointer.
 *
 * What IS here: identity (actorId, countryRef — the owner; a record
 * without a live owner country is rejected), the control mode (AI |
 * player | suspended — the player's country keeps NO active AI goal,
 * DEC-002), the personality vector (7 × [0,1], WBS-034028), the 4
 * causal pressure channels ([0,1] each), the cadence bookkeeping
 * (cooldown + the next strategic/tactical review days), the learning
 * accumulators (7 finite float64 — the clamp lives on the DIMENSION,
 * not the accumulator), the pathology flag bitmask (8 flags) and the
 * status lifecycle (active | suspended | archived).
 *
 * Reference validation (the dangling-goal acceptance) runs through the
 * caller-supplied resolver context: an activeGoalId that the goal table
 * does not know, or a lastTraceRef the trace table does not know,
 * rejects with a named code — the write path validates FIRST and a
 * rejected record changes nothing.
 *
 * Determinism: pure functions + the shared table engine — no clock, no
 * randomness.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { AiStableTable } from "./tables.ts";
import type { AiColumnDecl } from "./tables.ts";
import { PERSONALITY_DIMENSION_COUNT, PERSONALITY_COLUMNS, validatePersonalityVector } from "./personality.ts";
import type { PersonalityVector } from "./personality.ts";

/** The control modes — the closed 3-entry table (DEC-002). */
export const ACTOR_CONTROL_MODES = ["AI", "player", "suspended"] as const;
export type ActorControlMode = (typeof ACTOR_CONTROL_MODES)[number];

/** The actor statuses — the closed 3-entry table (derived from CTY). */
export const ACTOR_STATUSES = ["active", "suspended", "archived"] as const;
export type ActorStatus = (typeof ACTOR_STATUSES)[number];

/** The causal pressure channels — the closed 4-entry table (AIC#Causal pressure). */
export const PRESSURE_CHANNELS = ["economic", "political", "military", "food"] as const;
export type PressureChannel = (typeof PRESSURE_CHANNELS)[number];

/** The pathology flag count (the u8 bitmask's width — AIC#Pathology catalogue). */
export const PATHOLOGY_FLAG_COUNT = 8;

/** The stagger buckets (reactive-review spreading; bucket = actorId mod 30). */
export const STAGGER_BUCKETS = 30;

/** The reaction-evaluation threshold (proposed — AIC#Causal pressure). */
export const PRESSURE_REACTION_THRESHOLD = 0.45;

/** The immediate-reaction threshold (proposed — bypasses the bucket wait). */
export const PRESSURE_IMMEDIATE_THRESHOLD = 0.70;

/** The daily decay factor of the pressure channels (proposed, λ = 0.98). */
export const PRESSURE_DECAY_LAMBDA = 0.98;

const MAX_INT32 = 0x7fff_ffff;

/** The actor record (one row of the AIC/actors table). */
export interface ActorRecord {
  /** The owning country reference (stable u32 CTY id; 0 = missing owner). */
  readonly countryRef: number;
  /** The control mode (ACTOR_CONTROL_MODES index). */
  readonly controlCode: number;
  /** The status (ACTOR_STATUSES index). */
  readonly statusCode: number;
  /** The active goal episode (u32 goal id; 0 = none chosen yet). */
  readonly activeGoalId: number;
  /** The 4 pressure channels, each ∈ [0, 1] (PRESSURE_CHANNELS order). */
  readonly pressure: readonly [number, number, number, number];
  /** The reactive-review cooldown end day (int32 game day). */
  readonly cooldownUntilDay: number;
  /** The next strategic review day (int32 — the quarterly pass). */
  readonly nextStrategicDay: number;
  /** The next tactical review day (int32 — the monthly pass). */
  readonly nextTacticalDay: number;
  /** The pathology flag bitmask (8 flags — bit i = flag i). */
  readonly pathologyFlags: number;
  /** The 7-dimension personality vector (WBS-034028). */
  readonly personality: PersonalityVector;
  /** The 7 learning accumulators (finite float64; the clamp is on the dimension). */
  readonly learningAccumulator: readonly number[];
  /** The last decision trace issued (u32 trace id; 0 = none). */
  readonly lastTraceRef: number;
}

/**
 * The declared column layout of the AIC/actors table (frozen order): 12
 * scalar fields + personality×7 + learning×7 + pressure×4 = 27 columns.
 * (personality0..6 and learning0..6 and pressure0..3 are generated from
 * the frozen tables, so the column count cannot drift from the spec.)
 */
export const ACTOR_TABLE_COLUMNS: readonly AiColumnDecl[] = [
  { name: "countryRef", kind: "uint32" },
  { name: "controlCode", kind: "uint8" },
  { name: "statusCode", kind: "uint8" },
  { name: "activeGoalId", kind: "uint32" },
  { name: "cooldownUntilDay", kind: "int32" },
  { name: "nextStrategicDay", kind: "int32" },
  { name: "nextTacticalDay", kind: "int32" },
  { name: "pathologyFlags", kind: "uint8" },
  { name: "lastTraceRef", kind: "uint32" },
  ...PERSONALITY_COLUMNS.map((c): AiColumnDecl => ({ name: c.name, kind: "float64" })),
  ...Array.from({ length: PERSONALITY_DIMENSION_COUNT }, (_v, i): AiColumnDecl => ({ name: `learning${String(i)}`, kind: "float64" })),
  ...Array.from({ length: PRESSURE_CHANNELS.length }, (_v, i): AiColumnDecl => ({ name: `pressure${String(i)}`, kind: "float64" })),
];

/** The reference resolvers the actor validation needs (the dangling-goal acceptance). */
export interface ActorReferenceContext {
  /** Does this goal id exist? (the goal table's has()). */
  readonly goalExists: (goalId: number) => boolean;
  /** Does this trace id exist? (the trace table's has()). */
  readonly traceExists: (traceId: number) => boolean;
}

/** One named actor-record validation problem. */
export interface ActorIssue {
  readonly code:
    | "AIC-ACTOR-NOT-OBJECT"
    | "AIC-ACTOR-UNKNOWN-FIELD"
    | "AIC-ACTOR-MISSING-FIELD"
    | "AIC-ACTOR-COUNTRY-REF"
    | "AIC-ACTOR-CONTROL"
    | "AIC-ACTOR-STATUS"
    | "AIC-ACTOR-GOAL-REF"
    | "AIC-ACTOR-GOAL-DANGLING"
    | "AIC-ACTOR-PLAYER-GOAL"
    | "AIC-ACTOR-PRESSURE"
    | "AIC-ACTOR-PRESSURE-RANGE"
    | "AIC-ACTOR-DAY"
    | "AIC-ACTOR-PATHOLOGY"
    | "AIC-ACTOR-PERSONALITY"
    | "AIC-ACTOR-LEARNING"
    | "AIC-ACTOR-LEARNING-NOT-FINITE"
    | "AIC-ACTOR-TRACE-REF"
    | "AIC-ACTOR-TRACE-DANGLING";
  readonly path: string;
  readonly message: string;
}

export interface ActorValidationReport {
  readonly valid: boolean;
  readonly issues: readonly ActorIssue[];
}

const ACTOR_FIELDS = [
  "countryRef",
  "controlCode",
  "statusCode",
  "activeGoalId",
  "pressure",
  "cooldownUntilDay",
  "nextStrategicDay",
  "nextTacticalDay",
  "pathologyFlags",
  "personality",
  "learningAccumulator",
  "lastTraceRef",
] as const;
const ACTOR_FIELD_SET: ReadonlySet<string> = new Set<string>(ACTOR_FIELDS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function isI32Day(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_INT32;
}

/**
 * Validate one actor record: the shape is EXACT, the owner country
 * reference must be present (0 = missing owner — rejected), the control
 * mode and status index their closed tables, the player's country keeps
 * NO active AI goal (DEC-002), the active goal and last trace must
 * RESOLVE through the reference context (dangling references reject),
 * every pressure channel lies in [0, 1], the cadence days are int32 game
 * days, the pathology bitmask fits its 8 flags, and the personality
 * vector passes its own 7-dimension validation (WBS-034028).
 */
export function validateActorRecord(
  record: unknown,
  ctx: ActorReferenceContext,
): ActorValidationReport {
  const issues: ActorIssue[] = [];
  if (!isPlainObject(record)) {
    issues.push({
      code: "AIC-ACTOR-NOT-OBJECT",
      path: "record",
      message: `an actor record must be a plain object with exactly ${ACTOR_FIELDS.length} fields, got ${typeof record}`,
    });
    return { valid: false, issues };
  }
  for (const key of Object.keys(record)) {
    if (!ACTOR_FIELD_SET.has(key)) {
      issues.push({
        code: "AIC-ACTOR-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the actor record shape is frozen to exactly ${ACTOR_FIELDS.length} fields (the P04 persistent half of the 20-field model; domain-owned fields are excluded)`,
      });
    }
  }
  for (const field of ACTOR_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "AIC-ACTOR-MISSING-FIELD",
        path: field,
        message: `mandatory field "${field}" is missing`,
      });
    }
  }
  if (!isU32(record.countryRef) || record.countryRef === 0) {
    issues.push({
      code: "AIC-ACTOR-COUNTRY-REF",
      path: "countryRef",
      message: `the owner country reference must be a NON-ZERO u32 (0 = missing owner — every actor belongs to a live country), got ${String(record.countryRef)}`,
    });
  }
  const controlOk = typeof record.controlCode === "number" && Number.isInteger(record.controlCode) && record.controlCode >= 0 && record.controlCode < ACTOR_CONTROL_MODES.length;
  if (!controlOk) {
    issues.push({
      code: "AIC-ACTOR-CONTROL",
      path: "controlCode",
      message: `controlCode must index the closed ${ACTOR_CONTROL_MODES.length}-entry table (${ACTOR_CONTROL_MODES.join(", ")}), got ${String(record.controlCode)}`,
    });
  }
  if (typeof record.statusCode !== "number" || !Number.isInteger(record.statusCode) || record.statusCode < 0 || record.statusCode >= ACTOR_STATUSES.length) {
    issues.push({
      code: "AIC-ACTOR-STATUS",
      path: "statusCode",
      message: `statusCode must index the closed ${ACTOR_STATUSES.length}-entry table (${ACTOR_STATUSES.join(", ")}), got ${String(record.statusCode)}`,
    });
  }
  if (!isU32(record.activeGoalId)) {
    issues.push({
      code: "AIC-ACTOR-GOAL-REF",
      path: "activeGoalId",
      message: `the active goal pointer must be a u32 goal id (0 = none chosen yet), got ${String(record.activeGoalId)}`,
    });
  } else if (record.activeGoalId !== 0 && !ctx.goalExists(record.activeGoalId)) {
    issues.push({
      code: "AIC-ACTOR-GOAL-DANGLING",
      path: "activeGoalId",
      message: `the active goal ${record.activeGoalId} does not resolve in the goal table (a dangling goal id is corruption, not a default)`,
    });
  } else if (controlOk && record.activeGoalId !== 0 && ACTOR_CONTROL_MODES[record.controlCode as number] === "player") {
    issues.push({
      code: "AIC-ACTOR-PLAYER-GOAL",
      path: "activeGoalId",
      message: `the player's country keeps NO active AI goal (DEC-002: the player's actor is suspended), got goal ${String(record.activeGoalId)}`,
    });
  }
  const pressure = record.pressure;
  if (!Array.isArray(pressure) || pressure.length !== PRESSURE_CHANNELS.length) {
    issues.push({
      code: "AIC-ACTOR-PRESSURE",
      path: "pressure",
      message: `the causal pressure has EXACTLY ${PRESSURE_CHANNELS.length} channels (${PRESSURE_CHANNELS.join(", ")}), got ${Array.isArray(pressure) ? pressure.length : typeof pressure}`,
    });
  } else {
    for (let i = 0; i < pressure.length; i++) {
      const channel = pressure[i];
      if (typeof channel !== "number" || !Number.isFinite(channel) || channel < 0 || channel > 1) {
        issues.push({
          code: "AIC-ACTOR-PRESSURE-RANGE",
          path: `pressure[${i}]`,
          message: `the ${PRESSURE_CHANNELS[i] ?? "?"} pressure channel must lie in [0, 1], got ${String(channel)}`,
        });
      }
    }
  }
  for (const [path, value] of [
    ["cooldownUntilDay", record.cooldownUntilDay],
    ["nextStrategicDay", record.nextStrategicDay],
    ["nextTacticalDay", record.nextTacticalDay],
  ] as const) {
    if (!isI32Day(value)) {
      issues.push({
        code: "AIC-ACTOR-DAY",
        path,
        message: `${path} must be an int32 game day >= 0 (within the column ceiling ${MAX_INT32}), got ${String(value)}`,
      });
    }
  }
  if (typeof record.pathologyFlags !== "number" || !Number.isInteger(record.pathologyFlags) || record.pathologyFlags < 0 || record.pathologyFlags > (1 << PATHOLOGY_FLAG_COUNT) - 1) {
    issues.push({
      code: "AIC-ACTOR-PATHOLOGY",
      path: "pathologyFlags",
      message: `the pathology bitmask fits its ${PATHOLOGY_FLAG_COUNT} flags (0..${(1 << PATHOLOGY_FLAG_COUNT) - 1}), got ${String(record.pathologyFlags)}`,
    });
  }
  const personalityReport = validatePersonalityVector(record.personality);
  if (!personalityReport.valid) {
    for (const issue of personalityReport.issues) {
      issues.push({
        code: "AIC-ACTOR-PERSONALITY",
        path: `personality[${String(issue.index)}]`,
        message: `${issue.code}: ${issue.message}`,
      });
    }
  }
  const learning = record.learningAccumulator;
  if (!Array.isArray(learning) || learning.length !== PERSONALITY_DIMENSION_COUNT) {
    issues.push({
      code: "AIC-ACTOR-LEARNING",
      path: "learningAccumulator",
      message: `the learning accumulator has EXACTLY ${PERSONALITY_DIMENSION_COUNT} slots (one per personality dimension), got ${Array.isArray(learning) ? learning.length : typeof learning}`,
    });
  } else {
    for (let i = 0; i < learning.length; i++) {
      if (typeof learning[i] !== "number" || !Number.isFinite(learning[i])) {
        issues.push({
          code: "AIC-ACTOR-LEARNING-NOT-FINITE",
          path: `learningAccumulator[${i}]`,
          message: `the learning accumulator slot ${i} must be a finite float64 (the clamp lives on the DIMENSION, not the accumulator), got ${String(learning[i])}`,
        });
      }
    }
  }
  if (!isU32(record.lastTraceRef)) {
    issues.push({
      code: "AIC-ACTOR-TRACE-REF",
      path: "lastTraceRef",
      message: `the last-trace pointer must be a u32 trace id (0 = none), got ${String(record.lastTraceRef)}`,
    });
  } else if (record.lastTraceRef !== 0 && !ctx.traceExists(record.lastTraceRef)) {
    issues.push({
      code: "AIC-ACTOR-TRACE-DANGLING",
      path: "lastTraceRef",
      message: `the last decision trace ${record.lastTraceRef} does not resolve in the trace table (a dangling trace id is corruption)`,
    });
  }
  return { valid: issues.length === 0, issues };
}

/** Assert one actor record — throws the first named issue. */
export function assertActorRecord(record: ActorRecord | unknown, ctx: ActorReferenceContext): ActorRecord {
  const report = validateActorRecord(record, ctx);
  if (!report.valid) {
    const first = report.issues[0] as ActorIssue;
    throw new CorruptInputError(
      first.code,
      `actor record rejected (${first.code} at ${first.path}): ${first.message}`,
    );
  }
  return record as ActorRecord;
}

/** The derived stagger bucket of an actor (never stored — computed). */
export function staggerBucketOf(actorId: number): number {
  return actorId % STAGGER_BUCKETS;
}

/** The actor table (one row per scenario country; stable u32 actor ids). */
export class ActorTable {
  private readonly table: AiStableTable;

  constructor(initialCapacity = 64) {
    this.table = new AiStableTable("AIC/actors", ACTOR_TABLE_COLUMNS, initialCapacity);
  }

  get liveCount(): number {
    return this.table.liveCount;
  }

  get nextActorId(): number {
    return this.table.nextId;
  }

  liveActorIds(): Uint32Array {
    return this.table.liveIds();
  }

  has(actorId: number): boolean {
    return this.table.has(actorId);
  }

  /** Validate + append one actor; returns the new stable actor id. */
  addActor(record: ActorRecord, ctx: ActorReferenceContext): number {
    assertActorRecord(record, ctx);
    return this.table.add(actorRow(record));
  }

  /** Point-read one actor, or undefined. */
  actorAt(actorId: number): ActorRecord | undefined {
    const row = this.table.rowAt(actorId);
    if (row === undefined) return undefined;
    return {
      countryRef: row[0] as number,
      controlCode: row[1] as number,
      statusCode: row[2] as number,
      activeGoalId: row[3] as number,
      cooldownUntilDay: row[4] as number,
      nextStrategicDay: row[5] as number,
      nextTacticalDay: row[6] as number,
      pathologyFlags: row[7] as number,
      lastTraceRef: row[8] as number,
      personality: [
        row[9] as number, row[10] as number, row[11] as number, row[12] as number,
        row[13] as number, row[14] as number, row[15] as number,
      ],
      learningAccumulator: [
        row[16] as number, row[17] as number, row[18] as number, row[19] as number,
        row[20] as number, row[21] as number, row[22] as number,
      ],
      pressure: [row[23] as number, row[24] as number, row[25] as number, row[26] as number],
    };
  }

  /**
   * Point-update one pressure channel (validated: [0, 1]). The daily
   * decay dynamics (P ← clamp01(P × λ + Δ)) are P24 tick machinery; the
   * schema only owns the value's range.
   */
  setPressure(actorId: number, channel: PressureChannel, value: number): void {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
      throw new CorruptInputError(
        "AIC-ACTOR-PRESSURE-RANGE",
        `the ${channel} pressure channel must lie in [0, 1], got ${String(value)}`,
      );
    }
    this.table.setCell(actorId, 23 + PRESSURE_CHANNELS.indexOf(channel), value);
  }

  /** Point-update the active goal pointer (revalidated: must resolve; the player keeps none). */
  setActiveGoal(actorId: number, goalId: number, ctx: ActorReferenceContext): void {
    const current = this.actorAt(actorId);
    if (current === undefined) {
      throw new CorruptInputError("AIC-ACTOR-UNKNOWN", `setActiveGoal on unknown actor ${String(actorId)}`);
    }
    if (!isU32(goalId)) {
      throw new CorruptInputError(
        "AIC-ACTOR-GOAL-REF",
        `the active goal pointer must be a u32 goal id (0 = none), got ${String(goalId)}`,
      );
    }
    if (goalId !== 0 && !ctx.goalExists(goalId)) {
      throw new CorruptInputError(
        "AIC-ACTOR-GOAL-DANGLING",
        `the active goal ${goalId} does not resolve in the goal table`,
      );
    }
    if (goalId !== 0 && ACTOR_CONTROL_MODES[current.controlCode] === "player") {
      throw new CorruptInputError(
        "AIC-ACTOR-PLAYER-GOAL",
        "the player's country keeps NO active AI goal (DEC-002)",
      );
    }
    this.table.setCell(actorId, 3, goalId);
  }

  /** Point-update the control mode (validated against the closed table). */
  setControlMode(actorId: number, mode: ActorControlMode): void {
    const code = ACTOR_CONTROL_MODES.indexOf(mode);
    if (code < 0) {
      throw new CorruptInputError(
        "AIC-ACTOR-CONTROL",
        `unknown control mode ${String(mode)} (closed table: ${ACTOR_CONTROL_MODES.join(", ")})`,
      );
    }
    this.table.setCell(actorId, 1, code);
  }

  /** Point-update the status (validated against the closed table). */
  setStatus(actorId: number, status: ActorStatus): void {
    const code = ACTOR_STATUSES.indexOf(status);
    if (code < 0) {
      throw new CorruptInputError(
        "AIC-ACTOR-STATUS",
        `unknown actor status ${String(status)} (closed table: ${ACTOR_STATUSES.join(", ")})`,
      );
    }
    this.table.setCell(actorId, 2, code);
  }

  /** Point-update the cooldown end day. */
  setCooldownUntilDay(actorId: number, day: number): void {
    if (!isI32Day(day)) {
      throw new CorruptInputError(
        "AIC-ACTOR-DAY",
        `cooldownUntilDay must be an int32 game day >= 0, got ${String(day)}`,
      );
    }
    this.table.setCell(actorId, 4, day);
  }

  /** Point-update the next strategic/tactical review days (TIM-aligned). */
  setNextReviewDays(actorId: number, strategic: number, tactical: number): void {
    if (!isI32Day(strategic) || !isI32Day(tactical)) {
      throw new CorruptInputError(
        "AIC-ACTOR-DAY",
        `the next review days must be int32 game days >= 0, got (${String(strategic)}, ${String(tactical)})`,
      );
    }
    this.table.setCell(actorId, 5, strategic);
    this.table.setCell(actorId, 6, tactical);
  }

  /** Point-update the last-trace pointer (must resolve; 0 = none). */
  setLastTrace(actorId: number, traceId: number, ctx: ActorReferenceContext): void {
    if (!isU32(traceId)) {
      throw new CorruptInputError(
        "AIC-ACTOR-TRACE-REF",
        `the last-trace pointer must be a u32 trace id (0 = none), got ${String(traceId)}`,
      );
    }
    if (traceId !== 0 && !ctx.traceExists(traceId)) {
      throw new CorruptInputError(
        "AIC-ACTOR-TRACE-DANGLING",
        `the decision trace ${traceId} does not resolve in the trace table`,
      );
    }
    this.table.setCell(actorId, 8, traceId);
  }

  /** Point-update the pathology flag bitmask (8 flags). */
  setPathologyFlags(actorId: number, flags: number): void {
    if (typeof flags !== "number" || !Number.isInteger(flags) || flags < 0 || flags > (1 << PATHOLOGY_FLAG_COUNT) - 1) {
      throw new CorruptInputError(
        "AIC-ACTOR-PATHOLOGY",
        `the pathology bitmask fits its ${PATHOLOGY_FLAG_COUNT} flags, got ${String(flags)}`,
      );
    }
    this.table.setCell(actorId, 7, flags);
  }

  /** SAV restore: replay one verified row under its ORIGINAL id. */
  insertRestored(actorId: number, record: ActorRecord, ctx: ActorReferenceContext): void {
    assertActorRecord(record, ctx);
    this.table.insertRestored(actorId, actorRow(record));
  }

  /** The SAV gather surface (ascending ids + column-major values). */
  gather(): { readonly ids: Uint32Array; readonly values: readonly ArrayLike<number>[] } {
    return this.table.gather();
  }

  /** Factory-fresh reset (the SAV reconstruct entry). */
  clearAll(): void {
    this.table.clearAll();
  }
}

/** The 27-column row encoding of an actor record (the frozen column order). */
function actorRow(record: ActorRecord): readonly number[] {
  return [
    record.countryRef,
    record.controlCode,
    record.statusCode,
    record.activeGoalId,
    record.cooldownUntilDay,
    record.nextStrategicDay,
    record.nextTacticalDay,
    record.pathologyFlags,
    record.lastTraceRef,
    record.personality[0] ?? 0,
    record.personality[1] ?? 0,
    record.personality[2] ?? 0,
    record.personality[3] ?? 0,
    record.personality[4] ?? 0,
    record.personality[5] ?? 0,
    record.personality[6] ?? 0,
    record.learningAccumulator[0] ?? 0,
    record.learningAccumulator[1] ?? 0,
    record.learningAccumulator[2] ?? 0,
    record.learningAccumulator[3] ?? 0,
    record.learningAccumulator[4] ?? 0,
    record.learningAccumulator[5] ?? 0,
    record.learningAccumulator[6] ?? 0,
    record.pressure[0] ?? 0,
    record.pressure[1] ?? 0,
    record.pressure[2] ?? 0,
    record.pressure[3] ?? 0,
  ];
}

// ── the pressure-source trail (actor model field 12) ─────────────────────

/**
 * One causal-pressure source record (one row of the AIC/pressure-sources
 * table): the event that fed one channel of one actor — DEC-031's causal
 * bridge. The event ONTOLOGY is EVT's truth (AUTO-041); this record
 * carries only the routing {actor, event, channel, delta, day}. The Δ
 * severity lies in [0, 1] (proposed — the event class calibrates it in
 * EVT/P24); the daily decay dynamics are P24 tick machinery and are
 * EXCLUDED here.
 */
export interface PressureSourceRecord {
  /** The pressured actor (stable u32 — the actor table's id). */
  readonly actorId: number;
  /** The producing event (u32 EVT id; 0 = none — EVT lands in P04 late). */
  readonly eventId: number;
  /** The fed channel (PRESSURE_CHANNELS index). */
  readonly channelCode: number;
  /** The event's pressure delta ∈ [0, 1]. */
  readonly delta: number;
  /** The game day the event hit (int32; never in the future). */
  readonly day: number;
}

/** The declared column layout of the AIC/pressure-sources table (frozen order). */
export const PRESSURE_SOURCE_TABLE_COLUMNS: readonly AiColumnDecl[] = [
  { name: "actorId", kind: "uint32" },
  { name: "eventId", kind: "uint32" },
  { name: "channelCode", kind: "uint8" },
  { name: "delta", kind: "float64" },
  { name: "day", kind: "int32" },
];

/** One named pressure-source validation problem. */
export interface PressureSourceIssue {
  readonly code:
    | "AIC-PRESSURE-SOURCE-NOT-OBJECT"
    | "AIC-PRESSURE-SOURCE-UNKNOWN-FIELD"
    | "AIC-PRESSURE-SOURCE-MISSING-FIELD"
    | "AIC-PRESSURE-SOURCE-ACTOR-ID"
    | "AIC-PRESSURE-SOURCE-EVENT-ID"
    | "AIC-PRESSURE-SOURCE-CHANNEL"
    | "AIC-PRESSURE-SOURCE-DELTA"
    | "AIC-PRESSURE-SOURCE-DAY";
  readonly path: string;
  readonly message: string;
}

export interface PressureSourceValidationReport {
  readonly valid: boolean;
  readonly issues: readonly PressureSourceIssue[];
}

const PRESSURE_SOURCE_FIELDS = ["actorId", "eventId", "channelCode", "delta", "day"] as const;
const PRESSURE_SOURCE_FIELD_SET: ReadonlySet<string> = new Set<string>(PRESSURE_SOURCE_FIELDS);

/** Validate one pressure-source record against the current game day. */
export function validatePressureSourceRecord(
  record: unknown,
  currentDay: number,
): PressureSourceValidationReport {
  const issues: PressureSourceIssue[] = [];
  if (!isPlainObject(record)) {
    issues.push({
      code: "AIC-PRESSURE-SOURCE-NOT-OBJECT",
      path: "record",
      message: `a pressure source must be a plain object with exactly ${PRESSURE_SOURCE_FIELDS.length} fields, got ${typeof record}`,
    });
    return { valid: false, issues };
  }
  for (const key of Object.keys(record)) {
    if (!PRESSURE_SOURCE_FIELD_SET.has(key)) {
      issues.push({
        code: "AIC-PRESSURE-SOURCE-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the pressure-source shape is frozen to exactly ${PRESSURE_SOURCE_FIELDS.length} fields`,
      });
    }
  }
  for (const field of PRESSURE_SOURCE_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "AIC-PRESSURE-SOURCE-MISSING-FIELD",
        path: field,
        message: `mandatory field "${field}" is missing`,
      });
    }
  }
  if (!isU32(record.actorId)) {
    issues.push({
      code: "AIC-PRESSURE-SOURCE-ACTOR-ID",
      path: "actorId",
      message: `the pressured actorId must be a u32, got ${String(record.actorId)}`,
    });
  }
  if (!isU32(record.eventId)) {
    issues.push({
      code: "AIC-PRESSURE-SOURCE-EVENT-ID",
      path: "eventId",
      message: `the producing eventId must be a u32 (0 = none), got ${String(record.eventId)}`,
    });
  }
  if (typeof record.channelCode !== "number" || !Number.isInteger(record.channelCode) || record.channelCode < 0 || record.channelCode >= PRESSURE_CHANNELS.length) {
    issues.push({
      code: "AIC-PRESSURE-SOURCE-CHANNEL",
      path: "channelCode",
      message: `channelCode must index the closed ${PRESSURE_CHANNELS.length}-channel table (${PRESSURE_CHANNELS.join(", ")}), got ${String(record.channelCode)}`,
    });
  }
  if (typeof record.delta !== "number" || !Number.isFinite(record.delta) || record.delta < 0 || record.delta > 1) {
    issues.push({
      code: "AIC-PRESSURE-SOURCE-DELTA",
      path: "delta",
      message: `the pressure delta must lie in [0, 1], got ${String(record.delta)}`,
    });
  }
  if (typeof record.day !== "number" || !Number.isInteger(record.day) || record.day < 0) {
    issues.push({
      code: "AIC-PRESSURE-SOURCE-DAY",
      path: "day",
      message: `the hit day must be an int32 game day >= 0, got ${String(record.day)}`,
    });
  } else if (record.day > MAX_INT32) {
    issues.push({
      code: "AIC-PRESSURE-SOURCE-DAY",
      path: "day",
      message: `the hit day ${record.day} exceeds the int32 column ceiling ${MAX_INT32}`,
    });
  } else if (record.day > currentDay) {
    issues.push({
      code: "AIC-PRESSURE-SOURCE-DAY",
      path: "day",
      message: `the hit day ${record.day} is after the current game day ${currentDay} (pressure never records the future)`,
    });
  }
  return { valid: issues.length === 0, issues };
}

/** Assert one pressure-source record — throws the first named issue. */
export function assertPressureSourceRecord(
  record: PressureSourceRecord | unknown,
  currentDay: number,
): PressureSourceRecord {
  const report = validatePressureSourceRecord(record, currentDay);
  if (!report.valid) {
    const first = report.issues[0] as PressureSourceIssue;
    throw new CorruptInputError(
      first.code,
      `pressure source rejected (${first.code} at ${first.path}): ${first.message}`,
    );
  }
  return record as PressureSourceRecord;
}

/** The pressure-source trail table (append-only; stable u32 source ids). */
export class PressureSourceTable {
  private readonly table: AiStableTable;
  /** actorId -> source ids, ascending (point lookups only — never iteration). */
  private readonly byActor = new Map<number, number[]>();

  constructor(initialCapacity = 128) {
    this.table = new AiStableTable("AIC/pressure-sources", PRESSURE_SOURCE_TABLE_COLUMNS, initialCapacity);
  }

  get liveCount(): number {
    return this.table.liveCount;
  }

  get nextSourceId(): number {
    return this.table.nextId;
  }

  liveSourceIds(): Uint32Array {
    return this.table.liveIds();
  }

  /** Validate + append one source record; returns the new stable id. */
  addSource(record: PressureSourceRecord, currentDay: number): number {
    assertPressureSourceRecord(record, currentDay);
    const id = this.table.add([
      record.actorId,
      record.eventId,
      record.channelCode,
      record.delta,
      record.day,
    ]);
    const list = this.byActor.get(record.actorId);
    if (list === undefined) {
      this.byActor.set(record.actorId, [id]);
    } else {
      list.push(id); // ascending: ids are allocated monotonically
    }
    return id;
  }

  /** Point-read one source record, or undefined. */
  sourceAt(sourceId: number): PressureSourceRecord | undefined {
    const row = this.table.rowAt(sourceId);
    if (row === undefined) return undefined;
    return {
      actorId: row[0] as number,
      eventId: row[1] as number,
      channelCode: row[2] as number,
      delta: row[3] as number,
      day: row[4] as number,
    };
  }

  /** The source ids of one actor, ascending. */
  sourceIdsOfActor(actorId: number): readonly number[] {
    const list = this.byActor.get(actorId);
    return list === undefined ? [] : list.slice();
  }

  /** SAV restore: replay one verified row under its ORIGINAL id. */
  insertRestored(sourceId: number, record: PressureSourceRecord, currentDay: number): void {
    assertPressureSourceRecord(record, currentDay);
    this.table.insertRestored(sourceId, [
      record.actorId,
      record.eventId,
      record.channelCode,
      record.delta,
      record.day,
    ]);
    const list = this.byActor.get(record.actorId);
    if (list === undefined) {
      this.byActor.set(record.actorId, [sourceId]);
    } else {
      list.push(sourceId); // ascending: restore replays in ascending id order
    }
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
}
