/**
 * packages/sim-core/src/events/schema/event.ts — the event record TYPE and
 * its validators (WBS-036019, EVT#event-record, AUTO-041).
 *
 * A world event is ONE frozen record — the 17-ROW field table of the EVT
 * spec (Data/Event record — RV-8, frozen 2026-12-25, which postdates and
 * governs the workbook wording; the same honest-conflict pattern as the
 * KNW confidence note): row 17 is the chainId+chainDepth pair, so the
 * physical field count is 18. The record carries the ordinal, the day,
 * the closed category/severity/scope/duration/actors/confidence
 * families, the causal references, the domain-owned payload, the
 * lifecycle and sensitivity flags and the chain bookkeeping. EVT NEVER
 * copies or rewrites the sender's payload — the payload field is opaque
 * here and owned by the emitting domain (ASM-EVT-01: EVT writes no
 * domain state, it records and queries).
 *
 * THREE validator families, every rejection a NAMED issue (never a bare
 * string, E-FAULT hygiene), never a partial accept:
 *   1. the EXACT frozen shape — unknown fields reject, missing fields
 *      reject (the shape is frozen, exactly like the KNW record);
 *   2. the closed tables — category (exactly 5), scope level (exactly 4),
 *      lifecycle state (exactly 5), sensitive flag (exactly 3);
 *   3. the range rules — severity is a u8 in 1..5 (the project-wide
 *      ordinal scale: 1 minor, 2 local, 3 national, 4 critical,
 *      5 catastrophic — proposed), confidence is a finite float64 in
 *      [0, 1], day/duration/actors/ids/payloadVersion keep their column
 *      ranges honest (a wider value would silently truncate in storage),
 *      chainDepth is 0..maxChainDepth (8, proposed OQ-EVT-01).
 *
 * The anti-scripting rule 1 (EVT spec, Event ontology): a record with
 * ZERO causeRefs is rejected — every event must point at the state field
 * and/or the prior event record that backs it ("0 transitions without a
 * backing state field"; the chain-support property run is WBS-036051).
 *
 * The canonical serialiser (stable field order, u64 ordinals as decimal
 * strings) is the recorded serializer contract of the schema anchor
 * (WBS-036024); the PHYSICAL SAV chunk (chunk 35) reuses this order and
 * is owned by SAV (WBS-036058 is the P25 round-trip gate).
 *
 * Determinism: pure functions — no clock, no randomness, no unordered
 * container iteration.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";

/** The closed category table — EXACTLY 5 values (EVT spec, Event ontology). */
export const EVENT_CATEGORIES = [
  "state-change",
  "scheduled",
  "random",
  "conditional",
  "emergent",
] as const;

export type EventCategory = (typeof EVENT_CATEGORIES)[number];

const CATEGORY_SET: ReadonlySet<string> = new Set<string>(EVENT_CATEGORIES);

/** The closed scope-level table — EXACTLY 4 values (EVT spec, field 6). */
export const EVENT_SCOPE_LEVELS = ["province", "country", "region", "global"] as const;

export type EventScopeLevel = (typeof EVENT_SCOPE_LEVELS)[number];

const SCOPE_LEVEL_SET: ReadonlySet<string> = new Set<string>(EVENT_SCOPE_LEVELS);

/** The closed lifecycle table — EXACTLY 5 values (EVT spec, Lifecycle). */
export const EVENT_LIFECYCLE_STATES = [
  "created",
  "active",
  "resolving",
  "closed",
  "archived",
] as const;

export type EventLifecycleState = (typeof EVENT_LIFECYCLE_STATES)[number];

const LIFECYCLE_SET: ReadonlySet<string> = new Set<string>(EVENT_LIFECYCLE_STATES);

/** The closed sensitivity table — EXACTLY 3 values (EVT spec, Sensitive hook). */
export const SENSITIVE_FLAG_STATES = ["allowed", "gated", "blocked"] as const;

export type SensitiveFlagState = (typeof SENSITIVE_FLAG_STATES)[number];

const SENSITIVE_SET: ReadonlySet<string> = new Set<string>(SENSITIVE_FLAG_STATES);

/**
 * The chain-depth ceiling of an emergent chain (EVT spec, Propagation
 * limits — the value is (proposed), owned by BAL/data per OQ-EVT-01; the
 * validator enforces the recorded proposal, deeper chains close with the
 * chainTruncated flag in the P25 engine).
 */
export const MAX_CHAIN_DEPTH = 8;

const MAX_U16 = 0xffff;
const MAX_U32 = 0xffff_ffff;
/** The honest JS bound of the spec's i64 day column: beyond 2^53-1 an
 * integer literal is no longer exactly representable, which would be
 * silent corruption, not validation. */
const MAX_SAFE_INTEGER = 0x1f_ffff_ffff_ffff; // 2^53 - 1
const MAX_U64 = 0xffff_ffff_ffff_ffffn;

/** One causal reference: a prior event record (its seq) OR a state field. */
export type EventCauseRef =
  | { readonly kind: "event"; readonly seq: bigint }
  | { readonly kind: "state-field"; readonly field: string };

/** The event scope: one of the 4 levels + the involved entity ids. */
export interface EventScope {
  readonly level: EventScopeLevel;
  /** Stable u32 entity ids of the scope (may be EMPTY for global
   * zero-actor phenomena — EVT spec, edge case 8); no duplicates. */
  readonly entityIds: readonly number[];
}

/**
 * A world event record — the frozen 17-ROW field table of the EVT spec
 * (Data/Event record; row 17 is the chainId+chainDepth PAIR, so the
 * physical field count is 18). Field ownership: EVT owns
 * seq/category/lifecycle/chain bookkeeping and consequence refs; the
 * emitting domain owns severity/scope/duration/actors/confidence/cause
 * refs/payload.
 */
export interface EventRecord {
  /** Field 1: the event TYPE id from the (data-driven) catalogue — u32. */
  readonly eventId: number;
  /** Field 2: the unique monotonic u64 ordinal (WBS-036028 allocates). */
  readonly seq: bigint;
  /** Field 3: the game day of the record (i64 column, >= 0). */
  readonly day: number;
  /** Field 4: one of the exactly-5 categories. */
  readonly category: EventCategory;
  /** Field 5: u8 in 1..5 (5 = catastrophic). */
  readonly severity: number;
  /** Field 6: the scope level + entity ids. */
  readonly scope: EventScope;
  /** Field 7: u32 >= 0 days (0 = instantaneous). */
  readonly durationDays: number;
  /** Field 8: stable u32 actor ids (countries/organizations/movements). */
  readonly actors: readonly number[];
  /** Field 9: finite float64 in [0, 1] (1.0 for most state-change). */
  readonly confidence: number;
  /** Field 10: the causal references — AT LEAST ONE (anti-scripting rule 1). */
  readonly causeRefs: readonly EventCauseRef[];
  /** Field 11: seq refs of the registered consequences (filled after
   * registration; empty at intake is normal). */
  readonly consequenceRefs: readonly bigint[];
  /** Field 12: the state fields read at production time (may be empty for
   * pure event-chain consequences). */
  readonly stateSnapshotRefs: readonly string[];
  /** Field 13: the domain-owned typed payload — OPAQUE to EVT. */
  readonly payload: unknown;
  /** Field 14: the payload schema version — u16. */
  readonly payloadVersion: number;
  /** Field 15: one of the exactly-5 lifecycle states. */
  readonly lifecycleState: EventLifecycleState;
  /** Field 16: one of the exactly-3 sensitivity states. */
  readonly sensitiveFlag: SensitiveFlagState;
  /** Field 17a: the chain root's seq (u64 >= 1; a root carries its own). */
  readonly chainId: bigint;
  /** Field 17b: the depth in the chain — u8 0..MAX_CHAIN_DEPTH. */
  readonly chainDepth: number;
}

/** One named validation problem (never a bare string). */
export interface EventIssue {
  readonly code:
    | "EVT-RECORD-NOT-OBJECT"
    | "EVT-RECORD-UNKNOWN-FIELD"
    | "EVT-RECORD-MISSING-FIELD"
    | "EVT-EVENT-ID-RANGE"
    | "EVT-SEQ-RANGE"
    | "EVT-DAY-RANGE"
    | "EVT-CATEGORY-UNKNOWN"
    | "EVT-SEVERITY-RANGE"
    | "EVT-SCOPE-INVALID"
    | "EVT-DURATION-RANGE"
    | "EVT-ACTORS-INVALID"
    | "EVT-CONFIDENCE-RANGE"
    | "EVT-CAUSE-REFS-EMPTY"
    | "EVT-CAUSE-REF-INVALID"
    | "EVT-CONSEQUENCE-REF-INVALID"
    | "EVT-STATE-REF-INVALID"
    | "EVT-PAYLOAD-VERSION-RANGE"
    | "EVT-LIFECYCLE-UNKNOWN"
    | "EVT-SENSITIVE-UNKNOWN"
    | "EVT-CHAIN-ID-RANGE"
    | "EVT-CHAIN-DEPTH-RANGE";
  readonly path: string;
  readonly message: string;
}

/** The validation report — every problem is reported, not just the first. */
export interface EventValidationReport {
  readonly valid: boolean;
  readonly issues: readonly EventIssue[];
}

/** The frozen 18 field names of the record shape (the spec's 17-row table; row 17 is the chain pair). */
export const EVENT_RECORD_FIELDS = [
  "eventId",
  "seq",
  "day",
  "category",
  "severity",
  "scope",
  "durationDays",
  "actors",
  "confidence",
  "causeRefs",
  "consequenceRefs",
  "stateSnapshotRefs",
  "payload",
  "payloadVersion",
  "lifecycleState",
  "sensitiveFlag",
  "chainId",
  "chainDepth",
] as const;

/** The frozen SERIALISATION field order (the recorded serializer contract). */
export const EVENT_RECORD_SERIALISATION_ORDER: readonly string[] = EVENT_RECORD_FIELDS;

const FIELD_SET: ReadonlySet<string> = new Set<string>(EVENT_RECORD_FIELDS);

/**
 * JSON-stringify an unknown value for an error message WITHOUT throwing:
 * u64 bigint cells (and any nested bigint) serialise as decimal strings,
 * circular/unserialisable values fall back to String(v) — an error
 * MESSAGE must never itself crash (E-FAULT hygiene).
 */
export function stringifyUnknown(value: unknown): string {
  try {
    return (
      JSON.stringify(value, (_key: string, cell: unknown) =>
        typeof cell === "bigint" ? cell.toString() : cell,
      ) ?? String(value)
    );
  } catch {
    return String(value);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_U32;
}

function isU64(value: unknown): value is bigint {
  return typeof value === "bigint" && value >= 1n && value <= MAX_U64;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 128;
}

/** Is a value one of the exactly-5 categories? (boundary helper) */
export function isEventCategory(value: unknown): value is EventCategory {
  return typeof value === "string" && CATEGORY_SET.has(value);
}

/** Is a value one of the exactly-4 scope levels? (boundary helper) */
export function isEventScopeLevel(value: unknown): value is EventScopeLevel {
  return typeof value === "string" && SCOPE_LEVEL_SET.has(value);
}

/** Is a value one of the exactly-5 lifecycle states? (boundary helper) */
export function isEventLifecycleState(value: unknown): value is EventLifecycleState {
  return typeof value === "string" && LIFECYCLE_SET.has(value);
}

/** Is a value one of the exactly-3 sensitivity states? (boundary helper) */
export function isSensitiveFlagState(value: unknown): value is SensitiveFlagState {
  return typeof value === "string" && SENSITIVE_SET.has(value);
}

function validateIdList(
  value: unknown,
  path: string,
  issues: EventIssue[],
): void {
  if (!Array.isArray(value)) {
    issues.push({
      code: "EVT-ACTORS-INVALID",
      path,
      message: `${path} must be an array of unique stable u32 ids, got ${typeof value}`,
    });
    return;
  }
  const seen = new Set<number>();
  for (const id of value) {
    if (!isU32(id)) {
      issues.push({
        code: "EVT-ACTORS-INVALID",
        path,
        message: `every id in ${path} must be a stable u32, got ${String(id)}`,
      });
      return;
    }
    if (seen.has(id)) {
      issues.push({
        code: "EVT-ACTORS-INVALID",
        path,
        message: `duplicate id ${String(id)} in ${path} — an id list is a set of entities, a repeat is malformed`,
      });
      return;
    }
    seen.add(id);
  }
}

/**
 * Validate one unknown value as an EventRecord. The shape check is EXACT
 * (unknown fields reject, missing fields reject) and every value family
 * runs even when an earlier one failed — the full issue list is the
 * evidence, exactly like the KNW validators.
 */
export function validateEventRecord(record: unknown): EventValidationReport {
  const issues: EventIssue[] = [];
  if (!isPlainObject(record)) {
    issues.push({
      code: "EVT-RECORD-NOT-OBJECT",
      path: "record",
      message: `an event record must be a plain object with exactly ${EVENT_RECORD_FIELDS.length} fields, got ${typeof record}`,
    });
    return { valid: false, issues };
  }
  // exact shape: unknown fields reject, missing fields reject
  for (const key of Object.keys(record)) {
    if (!FIELD_SET.has(key)) {
      issues.push({
        code: "EVT-RECORD-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the record shape is frozen to exactly ${EVENT_RECORD_FIELDS.length} fields (${EVENT_RECORD_FIELDS.join(", ")})`,
      });
    }
  }
  for (const field of EVENT_RECORD_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "EVT-RECORD-MISSING-FIELD",
        path: field,
        message: `mandatory field "${field}" is missing (exactly ${EVENT_RECORD_FIELDS.length} fields — incomplete fixtures never partially pass)`,
      });
    }
  }
  // field 1: u32 event type id (catalogue binding is the data catalogue's
  // job — P25; here the column range must stay honest)
  if (!isU32(record.eventId)) {
    issues.push({
      code: "EVT-EVENT-ID-RANGE",
      path: "eventId",
      message: `the event type id must be a u32, got ${String(record.eventId)}`,
    });
  }
  // field 2: u64 ordinal >= 1 (0 is reserved as the "no reference" value)
  if (!isU64(record.seq)) {
    issues.push({
      code: "EVT-SEQ-RANGE",
      path: "seq",
      message: `the record ordinal must be a u64 bigint >= 1, got ${String(record.seq)}`,
    });
  }
  // field 3: game day
  if (
    typeof record.day !== "number" ||
    !Number.isInteger(record.day) ||
    record.day < 0 ||
    record.day > MAX_SAFE_INTEGER
  ) {
    issues.push({
      code: "EVT-DAY-RANGE",
      path: "day",
      message: `the game day must be an integer in [0, 2^53-1], got ${String(record.day)}`,
    });
  }
  // field 4: the closed 5-value category table
  if (!isEventCategory(record.category)) {
    issues.push({
      code: "EVT-CATEGORY-UNKNOWN",
      path: "category",
      message: `unknown category ${stringifyUnknown(record.category)} (closed table of exactly ${EVENT_CATEGORIES.length}: ${EVENT_CATEGORIES.join(", ")})`,
    });
  }
  // field 5: severity u8 1..5
  if (
    typeof record.severity !== "number" ||
    !Number.isInteger(record.severity) ||
    record.severity < 1 ||
    record.severity > 5
  ) {
    issues.push({
      code: "EVT-SEVERITY-RANGE",
      path: "severity",
      message: `the severity must be a u8 in 1..5, got ${String(record.severity)} (the project-wide ordinal scale: 1 minor, 2 local, 3 national, 4 critical, 5 catastrophic)`,
    });
  }
  // field 6: the scope
  const scope = record.scope;
  if (!isPlainObject(scope)) {
    issues.push({
      code: "EVT-SCOPE-INVALID",
      path: "scope",
      message: `the scope must be { level, entityIds }, got ${typeof scope}`,
    });
  } else {
    if (!isEventScopeLevel(scope.level)) {
      issues.push({
        code: "EVT-SCOPE-INVALID",
        path: "scope.level",
        message: `unknown scope level ${stringifyUnknown(scope.level)} (closed table of exactly ${EVENT_SCOPE_LEVELS.length}: ${EVENT_SCOPE_LEVELS.join(", ")})`,
      });
    }
    const scopeKeys = Object.keys(scope);
    if (scopeKeys.length !== 2 || scopeKeys[0] !== "level" || scopeKeys[1] !== "entityIds") {
      issues.push({
        code: "EVT-SCOPE-INVALID",
        path: "scope",
        message: `the scope must have exactly the 2 fields level and entityIds, got [${scopeKeys.join(", ")}]`,
      });
    }
    if (scope.entityIds !== undefined) {
      validateIdList(scope.entityIds, "scope.entityIds", issues);
    }
  }
  // field 7: duration u32 >= 0
  if (
    typeof record.durationDays !== "number" ||
    !Number.isInteger(record.durationDays) ||
    record.durationDays < 0 ||
    record.durationDays > MAX_U32
  ) {
    issues.push({
      code: "EVT-DURATION-RANGE",
      path: "durationDays",
      message: `the duration must be a u32 count of days (0 = instantaneous), got ${String(record.durationDays)}`,
    });
  }
  // field 8: the actor id list
  if (record.actors !== undefined) {
    validateIdList(record.actors, "actors", issues);
  }
  // field 9: confidence in [0, 1]
  if (!isFiniteNumber(record.confidence) || record.confidence < 0 || record.confidence > 1) {
    issues.push({
      code: "EVT-CONFIDENCE-RANGE",
      path: "confidence",
      message: `the confidence must be a finite float64 in [0, 1], got ${String(record.confidence)}`,
    });
  }
  // field 10: the causal references — anti-scripting rule 1
  const causeRefs = record.causeRefs;
  if (!Array.isArray(causeRefs) || causeRefs.length === 0) {
    issues.push({
      code: "EVT-CAUSE-REFS-EMPTY",
      path: "causeRefs",
      message: `every event carries AT LEAST ONE causal reference (anti-scripting rule 1 — an event without state/event backing is scripted history and is rejected at intake)`,
    });
  } else {
    for (const ref of causeRefs) {
      if (
        !isPlainObject(ref) ||
        (ref.kind !== "event" && ref.kind !== "state-field") ||
        Object.keys(ref).length !== 2 ||
        (ref.kind === "event" && !isU64(ref.seq)) ||
        (ref.kind === "state-field" && !isNonEmptyString(ref.field))
      ) {
        issues.push({
          code: "EVT-CAUSE-REF-INVALID",
          path: "causeRefs",
          message: `a causal reference is { kind: "event", seq: u64 >= 1 } or { kind: "state-field", field: non-empty string }, got ${stringifyUnknown(ref)}`,
        });
        break;
      }
    }
  }
  // field 11: consequence seq refs (filled after registration)
  const consequenceRefs = record.consequenceRefs;
  if (!Array.isArray(consequenceRefs)) {
    issues.push({
      code: "EVT-CONSEQUENCE-REF-INVALID",
      path: "consequenceRefs",
      message: `consequenceRefs must be an array of u64 seq bigints (empty at intake is normal), got ${typeof consequenceRefs}`,
    });
  } else {
    for (const ref of consequenceRefs) {
      if (!isU64(ref)) {
        issues.push({
          code: "EVT-CONSEQUENCE-REF-INVALID",
          path: "consequenceRefs",
          message: `every consequence reference must be a u64 bigint >= 1, got ${String(ref)}`,
        });
        break;
      }
    }
  }
  // field 12: the read state-field references
  const stateSnapshotRefs = record.stateSnapshotRefs;
  if (!Array.isArray(stateSnapshotRefs)) {
    issues.push({
      code: "EVT-STATE-REF-INVALID",
      path: "stateSnapshotRefs",
      message: `stateSnapshotRefs must be an array of state-field path strings, got ${typeof stateSnapshotRefs}`,
    });
  } else {
    for (const ref of stateSnapshotRefs) {
      if (!isNonEmptyString(ref)) {
        issues.push({
          code: "EVT-STATE-REF-INVALID",
          path: "stateSnapshotRefs",
          message: `every state reference must be a non-empty string path (<= 128 chars), got ${stringifyUnknown(ref)}`,
        });
        break;
      }
    }
  }
  // field 13: the payload — opaque, but the field must BE there (undefined
  // is caught by the missing-field sweep; null means "no payload content")
  // field 14: u16 payload version
  if (
    typeof record.payloadVersion !== "number" ||
    !Number.isInteger(record.payloadVersion) ||
    record.payloadVersion < 0 ||
    record.payloadVersion > MAX_U16
  ) {
    issues.push({
      code: "EVT-PAYLOAD-VERSION-RANGE",
      path: "payloadVersion",
      message: `the payload version must be a u16, got ${String(record.payloadVersion)}`,
    });
  }
  // field 15: the closed 5-value lifecycle table
  if (!isEventLifecycleState(record.lifecycleState)) {
    issues.push({
      code: "EVT-LIFECYCLE-UNKNOWN",
      path: "lifecycleState",
      message: `unknown lifecycle state ${stringifyUnknown(record.lifecycleState)} (closed table of exactly ${EVENT_LIFECYCLE_STATES.length}: ${EVENT_LIFECYCLE_STATES.join(", ")})`,
    });
  }
  // field 16: the closed 3-value sensitivity table
  if (!isSensitiveFlagState(record.sensitiveFlag)) {
    issues.push({
      code: "EVT-SENSITIVE-UNKNOWN",
      path: "sensitiveFlag",
      message: `unknown sensitivity state ${stringifyUnknown(record.sensitiveFlag)} (closed table of exactly ${SENSITIVE_FLAG_STATES.length}: ${SENSITIVE_FLAG_STATES.join(", ")})`,
    });
  }
  // field 17a: the chain root's seq
  if (!isU64(record.chainId)) {
    issues.push({
      code: "EVT-CHAIN-ID-RANGE",
      path: "chainId",
      message: `the chain id must be the u64 seq of the chain root (a root carries its own seq), got ${String(record.chainId)}`,
    });
  }
  // field 17b: the chain depth
  if (
    typeof record.chainDepth !== "number" ||
    !Number.isInteger(record.chainDepth) ||
    record.chainDepth < 0 ||
    record.chainDepth > MAX_CHAIN_DEPTH
  ) {
    issues.push({
      code: "EVT-CHAIN-DEPTH-RANGE",
      path: "chainDepth",
      message: `the chain depth must be a u8 in 0..${MAX_CHAIN_DEPTH} (the emergent-chain ceiling, proposed OQ-EVT-01), got ${String(record.chainDepth)}`,
    });
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Assert one record (typed or unknown) — throws the FIRST named issue as
 * a typed boundary error (E-CORRUPT class); no partial accepts anywhere
 * (the archive and the bus validate first and write second).
 */
export function assertEventRecord(record: EventRecord | unknown): EventRecord {
  const report = validateEventRecord(record);
  if (!report.valid) {
    const first = report.issues[0] as EventIssue;
    throw new CorruptInputError(
      first.code,
      `event record rejected (${first.code} at ${first.path}): ${first.message}${report.issues.length > 1 ? ` — plus ${report.issues.length - 1} more issue(s)` : ""}`,
    );
  }
  return record as EventRecord;
}

/**
 * The CANONICAL serialisation of one record (the recorded serializer
 * contract of the schema anchor, WBS-036024): the frozen field order, the
 * u64 ordinals as decimal strings, the payload as-is (the payload is
 * JSON-owned by the sender — the envelope's payloadRef points into the
 * sender's own store for anything richer).
 */
export function serialiseEventRecord(record: EventRecord): string {
  return JSON.stringify([
    record.eventId,
    record.seq.toString(),
    record.day,
    record.category,
    record.severity,
    { level: record.scope.level, entityIds: [...record.scope.entityIds] },
    record.durationDays,
    [...record.actors],
    record.confidence,
    record.causeRefs.map((ref) =>
      ref.kind === "event" ? { kind: ref.kind, seq: ref.seq.toString() } : { kind: ref.kind, field: ref.field },
    ),
    record.consequenceRefs.map((ref) => ref.toString()),
    [...record.stateSnapshotRefs],
    record.payload === undefined ? null : record.payload,
    record.payloadVersion,
    record.lifecycleState,
    record.sensitiveFlag,
    record.chainId.toString(),
    record.chainDepth,
  ]);
}

/**
 * Parse the canonical serialisation back into a record and validate it —
 * the inverse of serialiseEventRecord (an exact round-trip on every
 * JSON-safe payload; the validator re-runs so a tampered image never
 * re-enters the world silently).
 */
export function deserialiseEventRecord(image: string): EventRecord {
  const raw: unknown = JSON.parse(image);
  if (!Array.isArray(raw) || raw.length !== EVENT_RECORD_FIELDS.length) {
    throw new CorruptInputError(
      "EVT-RECORD-IMAGE",
      `the canonical record image must be an array of exactly ${EVENT_RECORD_FIELDS.length} cells, got ${typeof raw}`,
    );
  }
  const cells = raw as unknown[];
  const scope = cells[5] as { level: unknown; entityIds: unknown };
  const record: EventRecord = {
    eventId: cells[0] as number,
    seq: BigInt(cells[1] as string),
    day: cells[2] as number,
    category: cells[3] as EventCategory,
    severity: cells[4] as number,
    scope: { level: scope.level as EventScopeLevel, entityIds: scope.entityIds as readonly number[] },
    durationDays: cells[6] as number,
    actors: cells[7] as readonly number[],
    confidence: cells[8] as number,
    causeRefs: (cells[9] as { kind: string; seq?: string; field?: string }[]).map((ref) =>
      ref.kind === "event"
        ? { kind: "event", seq: BigInt(ref.seq ?? "0") }
        : { kind: "state-field", field: ref.field ?? "" },
    ),
    consequenceRefs: (cells[10] as string[]).map((ref) => BigInt(ref)),
    stateSnapshotRefs: cells[11] as string[],
    payload: cells[12],
    payloadVersion: cells[13] as number,
    lifecycleState: cells[14] as EventLifecycleState,
    sensitiveFlag: cells[15] as SensitiveFlagState,
    chainId: BigInt(cells[16] as string),
    chainDepth: cells[17] as number,
  };
  return assertEventRecord(record);
}
