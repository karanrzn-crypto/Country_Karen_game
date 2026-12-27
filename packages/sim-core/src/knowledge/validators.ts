/**
 * packages/sim-core/src/knowledge/validators.ts — the knowledge record
 * validators (WBS-035016, KNW#validators; failure cases 1, 2 and 8).
 *
 * THREE validator families, every rejection a NAMED issue (never a bare
 * string, E-FAULT hygiene) and never a partial accept:
 *
 *   1. the confidence interval is VALID: a pair of finite float64 with
 *      low <= estimate <= high (an inverted or non-covering interval is
 *      rejected — KNW failure case 2);
 *   2. the delay is a non-negative int32 count of game days;
 *   3. the timestamp is an int32 game day NOT after the current game day
 *      (a future reference time is rejected — failure case 1).
 *
 * HONEST NOTE on the WBS-035016 wording ("confidence in 0 to 1"): the
 * frozen KNW spec (RV-3, 2026-12-25 — which postdates and governs the
 * workbook text, the same honest-conflict pattern as OQ-KNW-03) defines
 * confidence as the INTERVAL (low, high) in the quantity's own unit
 * ("زوج float64 (کف، سقف)؛ کف ≤ estimate ≤ سقف") and its own cross-reference
 * for this task is "CI وارونه/نامعتبر" (inverted/invalid CI). The spec's
 * scenario KNW.SC-01 locks the semantics: 120k personnel with CI
 * [90k, 160k] — bounds in the quantity unit, NOT 0..1. This module
 * therefore implements the interval-validity rule; the numeric (proposed)
 * calibration of interval WIDTHS stays with the config (OQ-KNW-04).
 *
 * Shape validation (EXACTLY the 5 frozen fields — WBS-035014) is also here
 * so every entry point (store inserts, save reconstruct, future feeds)
 * validates through ONE code path. Semantic checks on sources are out of
 * scope (WBS-035016 DESC); NaN/Inf in estimates is failure case 8.
 *
 * Determinism: pure functions — no clock, no randomness.
 */

import { CorruptInputError } from "../kernel/errors/taxonomy.ts";
import { isKnowledgeSourceClass } from "./records.ts";
import type { KnowledgeRecord } from "./records.ts";

/** One named validation problem (never a bare string). */
export interface KnowledgeIssue {
  readonly code:
    | "KNW-RECORD-NOT-OBJECT"
    | "KNW-RECORD-UNKNOWN-FIELD"
    | "KNW-RECORD-MISSING-FIELD"
    | "KNW-ESTIMATE-NOT-FINITE"
    | "KNW-CONFIDENCE-NOT-PAIR"
    | "KNW-CONFIDENCE-NOT-FINITE"
    | "KNW-CONFIDENCE-INVERTED"
    | "KNW-ESTIMATE-OUTSIDE-INTERVAL"
    | "KNW-TIMESTAMP-NOT-INTEGER"
    | "KNW-TIMESTAMP-NEGATIVE"
    | "KNW-TIMESTAMP-FUTURE"
    | "KNW-TIMESTAMP-RANGE"
    | "KNW-SOURCE-INVALID"
    | "KNW-DELAY-NOT-INTEGER"
    | "KNW-DELAY-NEGATIVE"
    | "KNW-DELAY-RANGE"
    | "KNW-DAY-INVALID";
  readonly path: string;
  readonly message: string;
}

/** The validation report — every problem is reported, not just the first. */
export interface KnowledgeValidationReport {
  readonly valid: boolean;
  readonly issues: readonly KnowledgeIssue[];
}

/** The EXACTLY-5 frozen field names of the record shape. */
export const KNOWLEDGE_RECORD_FIELDS = [
  "estimate",
  "confidence",
  "timestamp",
  "source",
  "delay",
] as const;

const FIELD_SET: ReadonlySet<string> = new Set<string>(KNOWLEDGE_RECORD_FIELDS);
const MAX_INT32 = 0x7fff_ffff;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Validate one unknown value as a KnowledgeRecord against the current game
 * day. The shape check is EXACT: unknown fields reject (the shape is
 * frozen), missing fields reject, and all three value families run even
 * when an earlier one failed (the full issue list is the evidence).
 */
export function validateKnowledgeRecord(record: unknown, currentDay: number): KnowledgeValidationReport {
  const issues: KnowledgeIssue[] = [];
  if (!Number.isInteger(currentDay) || currentDay < 0 || currentDay > MAX_INT32) {
    issues.push({
      code: "KNW-DAY-INVALID",
      path: "currentDay",
      message: `the current game day must be an int32 >= 0, got ${String(currentDay)} (the record's timestamp is validated against it)`,
    });
  }
  if (!isPlainObject(record)) {
    issues.push({
      code: "KNW-RECORD-NOT-OBJECT",
      path: "record",
      message: `a knowledge record must be a plain object with exactly ${KNOWLEDGE_RECORD_FIELDS.length} fields, got ${typeof record}`,
    });
    return { valid: false, issues };
  }
  // exact shape: unknown fields reject, missing fields reject
  for (const key of Object.keys(record)) {
    if (!FIELD_SET.has(key)) {
      issues.push({
        code: "KNW-RECORD-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the record shape is frozen to exactly ${KNOWLEDGE_RECORD_FIELDS.length} fields (${KNOWLEDGE_RECORD_FIELDS.join(", ")})`,
      });
    }
  }
  for (const field of KNOWLEDGE_RECORD_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "KNW-RECORD-MISSING-FIELD",
        path: field,
        message: `mandatory field "${field}" is missing (exactly ${KNOWLEDGE_RECORD_FIELDS.length} fields — incomplete fixtures never partially pass)`,
      });
    }
  }
  // family 1: the confidence interval must be a valid covering pair
  let estimate: number | undefined;
  if (!isFiniteNumber(record.estimate)) {
    issues.push({
      code: "KNW-ESTIMATE-NOT-FINITE",
      path: "estimate",
      message: `the estimate must be a finite float64, got ${String(record.estimate)} (NaN/Inf is failure case 8)`,
    });
  } else {
    estimate = record.estimate;
  }
  const confidence = record.confidence;
  let low: number | undefined;
  let high: number | undefined;
  if (!Array.isArray(confidence) || confidence.length !== 2) {
    issues.push({
      code: "KNW-CONFIDENCE-NOT-PAIR",
      path: "confidence",
      message: `the confidence interval must be a pair [low, high] of float64, got ${JSON.stringify(confidence) ?? String(confidence)}`,
    });
  } else {
    const [cLow, cHigh] = confidence as [unknown, unknown];
    if (!isFiniteNumber(cLow) || !isFiniteNumber(cHigh)) {
      issues.push({
        code: "KNW-CONFIDENCE-NOT-FINITE",
        path: "confidence",
        message: `the confidence bounds must be finite float64, got [${String(cLow)}, ${String(cHigh)}]`,
      });
    } else {
      low = cLow;
      high = cHigh;
      if (low > high) {
        issues.push({
          code: "KNW-CONFIDENCE-INVERTED",
          path: "confidence",
          message: `the confidence interval is inverted: low ${low} > high ${high} (failure case 2)`,
        });
      }
      if (estimate !== undefined && !(low <= estimate && estimate <= high)) {
        issues.push({
          code: "KNW-ESTIMATE-OUTSIDE-INTERVAL",
          path: "confidence",
          message: `the estimate ${estimate} lies outside its confidence interval [${low}, ${high}] — every record carries a covering interval (WBS-035018's estimate-free-fact rule)`,
        });
      }
    }
  }
  // family 3: no future timestamps (and int32-column safety — a value
  // beyond the column width would SILENTLY TRUNCATE in the Int32Array,
  // which is corruption, not validation; P04-RV-9 defect 2, closed)
  const timestamp = record.timestamp;
  if (typeof timestamp !== "number" || !Number.isInteger(timestamp)) {
    issues.push({
      code: "KNW-TIMESTAMP-NOT-INTEGER",
      path: "timestamp",
      message: `the timestamp must be an int32 game day, got ${String(timestamp)}`,
    });
  } else if (timestamp < 0) {
    issues.push({
      code: "KNW-TIMESTAMP-NEGATIVE",
      path: "timestamp",
      message: `the timestamp must be >= 0, got ${String(timestamp)} (game days start at 0)`,
    });
  } else if (timestamp > MAX_INT32) {
    issues.push({
      code: "KNW-TIMESTAMP-RANGE",
      path: "timestamp",
      message: `the timestamp ${timestamp} exceeds the int32 column ceiling ${MAX_INT32} (a wider value would silently truncate in storage)`,
    });
  } else if (Number.isInteger(currentDay) && currentDay >= 0 && timestamp > currentDay) {
    issues.push({
      code: "KNW-TIMESTAMP-FUTURE",
      path: "timestamp",
      message: `the timestamp ${timestamp} is after the current game day ${currentDay} (failure case 1 — future reference times are rejected)`,
    });
  }
  // the source: closed class + u32 ref (semantic checks excluded — WBS-035016)
  const source = record.source;
  if (
    !isPlainObject(source) ||
    !isKnowledgeSourceClass(source.kind) ||
    typeof source.ref !== "number" ||
    !Number.isInteger(source.ref) ||
    source.ref < 0 ||
    source.ref > 0xffff_ffff
  ) {
    issues.push({
      code: "KNW-SOURCE-INVALID",
      path: "source",
      message: `the source must be { kind: one of the 6 closed classes, ref: u32 }, got ${JSON.stringify(source) ?? String(source)}`,
    });
  }
  // family 2: non-negative int32 delay in game days (the int32 ceiling
  // keeps the storage column honest — see the timestamp note above)
  const delay = record.delay;
  if (typeof delay !== "number" || !Number.isInteger(delay)) {
    issues.push({
      code: "KNW-DELAY-NOT-INTEGER",
      path: "delay",
      message: `the delay must be an int32 count of game days, got ${String(delay)}`,
    });
  } else if (delay < 0) {
    issues.push({
      code: "KNW-DELAY-NEGATIVE",
      path: "delay",
      message: `the delay must be >= 0 game days, got ${String(delay)} (failure case 2)`,
    });
  } else if (delay > MAX_INT32) {
    issues.push({
      code: "KNW-DELAY-RANGE",
      path: "delay",
      message: `the delay ${delay} exceeds the int32 column ceiling ${MAX_INT32} (a wider value would silently truncate in storage)`,
    });
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Assert one record (typed or unknown) — throws the FIRST named issue as a
 * typed boundary error (E-CORRUPT class) and never mutates anything before
 * validation completes (the store's insert path validates first, writes
 * second — no partial writes on rejection).
 */
export function assertKnowledgeRecord(record: KnowledgeRecord | unknown, currentDay: number): KnowledgeRecord {
  const report = validateKnowledgeRecord(record, currentDay);
  if (!report.valid) {
    const first = report.issues[0] as KnowledgeIssue;
    throw new CorruptInputError(
      first.code,
      `knowledge record rejected (${first.code} at ${first.path}): ${first.message}${report.issues.length > 1 ? ` — plus ${report.issues.length - 1} more issue(s)` : ""}`,
    );
  }
  return record as KnowledgeRecord;
}
