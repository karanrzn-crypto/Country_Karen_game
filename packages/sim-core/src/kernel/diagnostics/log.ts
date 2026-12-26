/**
 * packages/sim-core/src/kernel/diagnostics/log.ts — the structured
 * diagnostics log and the decision-explanation record (WBS-002032,
 * KRN#diagnostics, AUTO-042, AUTO-061, ASM-KRN-05/06, RISK-018/046).
 *
 * Log record — the frozen KRN schema (9 keys, NO wall-clock field; wall
 * time is appended OUTSIDE sim-core by the diagnostic bundle, AUTO-061):
 *
 *   day         game-day stamp (non-negative integer)
 *   seq         sequence number within the day (0, 1, 2, ... per domain)
 *   level       info | warn | error (exactly 3 levels)
 *   systemCode  one of the 40 system codes (SYSTEM_CODES)
 *   category    dot-separated category key, e.g. "invariant.violation"
 *   entityRef   optional entity reference string ("" when absent)
 *   code        named diagnostic code, e.g. "INV-S1-STOP"
 *   data        optional plain-string payload ("" when absent)
 *
 * Explanation record — the AUTO-042 decision explanation schema:
 *   decisionRef     reference to the decision/command this explains
 *   topFactors      1..5 factors, each { key, weight, value } (AT MOST 5)
 *   alternatives    0..32 reviewed alternatives, each
 *                   { label, score, rejectedBecause } (the AI producer
 *                   domain enforces its own "at least 2" rule — the
 *                   kernel schema is the transport shape)
 *   expectedOutcome the expected outcome text
 *   causeRef        causal link into the decision chain (DEC-006)
 *
 * Storage: one bounded ring buffer PER DOMAIN (lazy, keyed by systemCode),
 * capacity = tunables.diagnosticsBufferCap (ASM-KRN-06, default 20 000);
 * overflow drops the OLDEST record. A per-day per-category sampling cap
 * (tunables.diagnosticsDailySampleCap) keeps high-frequency categories
 * from flooding a day's buffer — first-N-kept, deterministic (no
 * randomness — AUTO-050); counters reset when the day advances, so the
 * counter table stays bounded over 100-year runs (ASM-KRN-18).
 *
 * Determinism: no clocks, no PRNG, no unordered-container iteration
 * (per-domain buffers and counters are point-lookup Maps, never walked;
 * records() returns the ring's array in insertion order).
 */

import { SYSTEM_CODES } from "../schema.ts";
import type { KernelTunables } from "../tunables.ts";
import { CorruptInputError } from "../errors/taxonomy.ts";

/** Log levels — exactly 3 (frozen table). */
export const LOG_LEVELS = ["info", "warn", "error"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** The frozen log-record key list (schema has 0 wall-clock fields). */
export const LOG_RECORD_KEYS = [
  "day",
  "seq",
  "level",
  "systemCode",
  "category",
  "entityRef",
  "code",
  "data",
] as const;

/** The frozen explanation-record key list. */
export const EXPLANATION_RECORD_KEYS = [
  "decisionRef",
  "topFactors",
  "alternatives",
  "expectedOutcome",
  "causeRef",
] as const;

/** Upper bounds of the explanation schema (AT MOST 5 factors, ASM-KRN-05). */
export const MAX_TOP_FACTORS = 5;
export const MAX_ALTERNATIVES = 32;

const CATEGORY_RE = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*){0,3}$/;
const CODE_RE = /^[A-Z][A-Z0-9-]{1,31}$/;

/** One structured log record (frozen at construction). */
export interface LogRecord {
  readonly day: number;
  readonly seq: number;
  readonly level: LogLevel;
  readonly systemCode: string;
  readonly category: string;
  readonly entityRef: string;
  readonly code: string;
  readonly data: string;
}

/** One factor of an explanation record (key + weight + value). */
export interface ExplanationFactor {
  readonly key: string;
  readonly weight: number;
  readonly value: number;
}

/** One reviewed alternative (label + score + rejection reason). */
export interface ExplanationAlternative {
  readonly label: string;
  readonly score: number;
  readonly rejectedBecause: string;
}

/** One decision-explanation record (frozen at construction). */
export interface ExplanationRecord {
  readonly decisionRef: string;
  readonly topFactors: readonly ExplanationFactor[];
  readonly alternatives: readonly ExplanationAlternative[];
  readonly expectedOutcome: string;
  readonly causeRef: string;
}

/**
 * Bounded ring buffer — capacity fixed at construction; push drops the
 * OLDEST record on overflow (100% of overflow cases, ASM-KRN-06).
 */
export class RingBuffer {
  private readonly items: LogRecord[] = [];
  private writePos = 0;
  private droppedCount = 0;

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new CorruptInputError("E-DIAG-RING-CAP", `ring buffer capacity must be a positive integer, got ${String(capacity)}`);
    }
  }

  /** Number of records currently held. */
  get size(): number {
    return this.items.length;
  }

  /** Records dropped by overflow since construction (diagnostic signal). */
  get dropped(): number {
    return this.droppedCount;
  }

  /** Append one record; when full, the OLDEST record is dropped. */
  push(record: LogRecord): void {
    if (this.items.length < this.capacity) {
      this.items.push(record);
      return;
    }
    // overwrite the oldest slot; writePos walks the ring 0..capacity-1
    this.items[this.writePos] = record;
    this.writePos = (this.writePos + 1) % this.capacity;
    this.droppedCount += 1;
  }

  /** Read-only view in chronological order (oldest first). */
  records(): readonly LogRecord[] {
    // dense phase: insertion order; ring phase: oldest slot onwards
    if (this.items.length < this.capacity) {
      return this.items.slice();
    }
    const out: LogRecord[] = [];
    for (let i = 0; i < this.items.length; i++) {
      out.push(this.items[(this.writePos + i) % this.capacity] as LogRecord);
    }
    return out;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateDay(day: unknown): number {
  if (typeof day !== "number" || !Number.isInteger(day) || day < 0) {
    throw new CorruptInputError("E-DIAG-DAY", `day must be a non-negative integer game-day stamp, got ${JSON.stringify(day)}`);
  }
  return day;
}

/**
 * The structured diagnostics log: one bounded ring buffer per domain
 * (systemCode), the per-day per-category sampling cap, and the
 * explanation-record factory with its at-most-5-factors rule.
 */
export class DiagnosticsLog {
  private readonly capacity: number;
  private readonly dailySampleCap: number;
  private readonly domains = new Map<string, RingBuffer>();
  private readonly seqState = new Map<string, number>();
  private readonly dayCounters = new Map<string, number>();
  private lastDay = -1;
  private sampledOut = 0;

  constructor(tunables: KernelTunables) {
    if (!isPlainObject(tunables) || typeof tunables.diagnosticsBufferCap !== "number" || typeof tunables.diagnosticsDailySampleCap !== "number") {
      throw new CorruptInputError("E-DIAG-TUNABLES", "DiagnosticsLog needs the kernel tunables (diagnosticsBufferCap, diagnosticsDailySampleCap)");
    }
    this.capacity = tunables.diagnosticsBufferCap;
    this.dailySampleCap = tunables.diagnosticsDailySampleCap;
    if (!Number.isInteger(this.capacity) || this.capacity < 1) {
      throw new CorruptInputError("E-DIAG-CAP", `diagnosticsBufferCap must be a positive integer, got ${String(this.capacity)}`);
    }
    if (!Number.isInteger(this.dailySampleCap) || this.dailySampleCap < 1) {
      throw new CorruptInputError("E-DIAG-SAMPLE-CAP", `diagnosticsDailySampleCap must be a positive integer, got ${String(this.dailySampleCap)}`);
    }
  }

  /** Per-domain ring capacity (the ASM-KRN-06 bound). */
  get bufferCapacity(): number {
    return this.capacity;
  }

  /** Records dropped by the per-day per-category sampling cap. */
  get samplingDropped(): number {
    return this.sampledOut;
  }

  /** Domain codes that have at least one record (ascending, read-only copy). */
  activeDomains(): readonly string[] {
    const out: string[] = [];
    // point-lookup over the closed SYSTEM_CODES table — never Map iteration
    for (let i = 0; i < SYSTEM_CODES.length; i++) {
      const code = SYSTEM_CODES[i] as string;
      if (this.domains.has(code)) out.push(code);
    }
    return out;
  }

  /**
   * Append one log record to its domain's ring buffer. `seq` is assigned
   * here (per day per domain, 0-based) — callers never supply it. The
   * per-day per-category sampling cap drops records of a category that
   * already produced `diagnosticsDailySampleCap` records that day
   * (first-N-kept, deterministic); a sampled-out push returns null and
   * consumes no seq. Returns the frozen stored record.
   */
  push(input: Omit<LogRecord, "seq">): LogRecord | null {
    if (!isPlainObject(input)) {
      throw new CorruptInputError("E-DIAG-RECORD", "log record must be a plain object");
    }
    const day = validateDay(input.day);
    const level = input.level;
    if (typeof level !== "string" || !(LOG_LEVELS as readonly string[]).includes(level)) {
      throw new CorruptInputError("E-DIAG-LEVEL", `level must be one of ${LOG_LEVELS.join(" | ")} (exactly 3 levels), got ${JSON.stringify(level)}`);
    }
    const systemCode = input.systemCode;
    if (typeof systemCode !== "string" || !(SYSTEM_CODES as readonly string[]).includes(systemCode)) {
      throw new CorruptInputError("E-DIAG-SYSTEM", `systemCode must be one of the 40 system codes, got ${JSON.stringify(systemCode)}`);
    }
    const category = input.category;
    if (typeof category !== "string" || !CATEGORY_RE.test(category)) {
      throw new CorruptInputError("E-DIAG-CATEGORY", `category must be a dot-separated key like "invariant.violation" (max 4 segments), got ${JSON.stringify(category)}`);
    }
    const code = input.code;
    if (typeof code !== "string" || !CODE_RE.test(code)) {
      throw new CorruptInputError("E-DIAG-CODE", `code must be an upper-case named code like "INV-S1-STOP" (2..32 chars, A-Z 0-9 -), got ${JSON.stringify(code)}`);
    }
    const entityRef = input.entityRef ?? "";
    if (typeof entityRef !== "string" || entityRef.length > 128) {
      throw new CorruptInputError("E-DIAG-ENTITY-REF", `entityRef must be a string (<= 128 chars), got ${JSON.stringify(entityRef)}`);
    }
    const data = input.data ?? "";
    if (typeof data !== "string" || data.length > 512) {
      throw new CorruptInputError("E-DIAG-DATA", `data must be a string (<= 512 chars), got ${JSON.stringify(data)}`);
    }
    // day advance: reset the per-day sampling counters AND the per-day seq
    // state (seq is a within-day counter — both tables stay bounded over
    // 100-year runs, RISK-018)
    if (day !== this.lastDay) {
      if (day < this.lastDay) {
        throw new CorruptInputError("E-DIAG-DAY-BACKWARD", `log records must not go backwards in time (last day ${this.lastDay}, got ${day})`);
      }
      this.dayCounters.clear();
      this.seqState.clear();
      this.lastDay = day;
    }
    // per-day per-category sampling cap (first-N-kept — deterministic)
    const seen = this.dayCounters.get(category) ?? 0;
    if (seen >= this.dailySampleCap) {
      this.sampledOut += 1;
      return null;
    }
    this.dayCounters.set(category, seen + 1);
    const seq = this.nextSeq(systemCode, day);
    const record: LogRecord = Object.freeze({ day, seq, level, systemCode, category, entityRef, code, data });
    let ring = this.domains.get(systemCode);
    if (ring === undefined) {
      ring = new RingBuffer(this.capacity);
      this.domains.set(systemCode, ring);
    }
    ring.push(record);
    return record;
  }

  private nextSeq(systemCode: string, day: number): number {
    const key = `${systemCode}:${day}`;
    const seq = this.seqState.get(key) ?? 0;
    this.seqState.set(key, seq + 1);
    return seq;
  }

  /** Chronological records of one domain (oldest first; empty when none). */
  records(systemCode: string): readonly LogRecord[] {
    const ring = this.domains.get(systemCode);
    return ring === undefined ? [] : ring.records();
  }

  /** Number of records held by one domain's ring buffer. */
  size(systemCode: string): number {
    const ring = this.domains.get(systemCode);
    return ring === undefined ? 0 : ring.size;
  }

  /** Records dropped by overflow in one domain's ring buffer. */
  dropped(systemCode: string): number {
    const ring = this.domains.get(systemCode);
    return ring === undefined ? 0 : ring.dropped;
  }

  /**
   * Build one decision-explanation record (AUTO-042). topFactors is
   * capped at EXACTLY 5 (more is a corrupt record — ASM-KRN-05); the
   * factors are frozen in the given order (the producer ranks them).
   */
  explanation(input: unknown): ExplanationRecord {
    if (!isPlainObject(input)) {
      throw new CorruptInputError("E-DIAG-EXPLAIN", "explanation record must be a plain object");
    }
    const known = new Set<string>(EXPLANATION_RECORD_KEYS);
    for (const key of Object.keys(input)) {
      if (!known.has(key)) {
        throw new CorruptInputError("E-DIAG-EXPLAIN-FIELD", `unknown explanation field "${key}" (the record shape is frozen: ${EXPLANATION_RECORD_KEYS.join(", ")})`);
      }
    }
    const decisionRef = input.decisionRef;
    if (typeof decisionRef !== "string" || decisionRef.length === 0 || decisionRef.length > 128) {
      throw new CorruptInputError("E-DIAG-EXPLAIN-REF", `decisionRef must be a non-empty string (<= 128 chars), got ${JSON.stringify(decisionRef)}`);
    }
    const rawFactors = input.topFactors;
    if (!Array.isArray(rawFactors) || rawFactors.length < 1 || rawFactors.length > MAX_TOP_FACTORS) {
      throw new CorruptInputError("E-DIAG-EXPLAIN-FACTORS", `topFactors must be an array of 1..${MAX_TOP_FACTORS} factors (at most ${MAX_TOP_FACTORS}, ASM-KRN-05), got ${Array.isArray(rawFactors) ? rawFactors.length : "not an array"}`);
    }
    const topFactors: ExplanationFactor[] = [];
    for (let i = 0; i < rawFactors.length; i++) {
      const f = rawFactors[i];
      if (!isPlainObject(f) || typeof f.key !== "string" || f.key.length === 0 || f.key.length > 64) {
        throw new CorruptInputError("E-DIAG-EXPLAIN-FACTOR-KEY", `topFactors[${i}].key must be a non-empty string (<= 64 chars)`);
      }
      if (typeof f.weight !== "number" || !Number.isFinite(f.weight) || f.weight < 0) {
        throw new CorruptInputError("E-DIAG-EXPLAIN-FACTOR-WEIGHT", `topFactors[${i}].weight must be a finite number >= 0, got ${String(f.weight)}`);
      }
      if (typeof f.value !== "number" || !Number.isFinite(f.value)) {
        throw new CorruptInputError("E-DIAG-EXPLAIN-FACTOR-VALUE", `topFactors[${i}].value must be a finite number, got ${String(f.value)}`);
      }
      topFactors.push(Object.freeze({ key: f.key, weight: f.weight, value: f.value }));
    }
    const rawAlts = input.alternatives ?? [];
    if (!Array.isArray(rawAlts) || rawAlts.length > MAX_ALTERNATIVES) {
      throw new CorruptInputError("E-DIAG-EXPLAIN-ALTS", `alternatives must be an array of at most ${MAX_ALTERNATIVES} entries, got ${Array.isArray(rawAlts) ? rawAlts.length : "not an array"}`);
    }
    const alternatives: ExplanationAlternative[] = [];
    for (let i = 0; i < rawAlts.length; i++) {
      const a = rawAlts[i];
      if (!isPlainObject(a) || typeof a.label !== "string" || a.label.length === 0 || a.label.length > 128) {
        throw new CorruptInputError("E-DIAG-EXPLAIN-ALT-LABEL", `alternatives[${i}].label must be a non-empty string (<= 128 chars)`);
      }
      if (typeof a.score !== "number" || !Number.isFinite(a.score)) {
        throw new CorruptInputError("E-DIAG-EXPLAIN-ALT-SCORE", `alternatives[${i}].score must be a finite number, got ${String(a.score)}`);
      }
      if (typeof a.rejectedBecause !== "string" || a.rejectedBecause.length === 0 || a.rejectedBecause.length > 256) {
        throw new CorruptInputError("E-DIAG-EXPLAIN-ALT-WHY", `alternatives[${i}].rejectedBecause must be a non-empty string (<= 256 chars)`);
      }
      alternatives.push(Object.freeze({ label: a.label, score: a.score, rejectedBecause: a.rejectedBecause }));
    }
    const expectedOutcome = input.expectedOutcome;
    if (typeof expectedOutcome !== "string" || expectedOutcome.length === 0 || expectedOutcome.length > 512) {
      throw new CorruptInputError("E-DIAG-EXPLAIN-OUTCOME", `expectedOutcome must be a non-empty string (<= 512 chars), got ${JSON.stringify(expectedOutcome)}`);
    }
    const causeRef = input.causeRef;
    if (typeof causeRef !== "string" || causeRef.length > 128) {
      throw new CorruptInputError("E-DIAG-EXPLAIN-CAUSE", `causeRef must be a string (<= 128 chars), got ${JSON.stringify(causeRef)}`);
    }
    return Object.freeze({
      decisionRef,
      topFactors: Object.freeze(topFactors),
      alternatives: Object.freeze(alternatives),
      expectedOutcome,
      causeRef,
    });
  }
}

/**
 * Fixed-key-order JSON encoding of a log record — byte-identical across
 * runs and machines (same convention as command results; keys never
 * reorder, arrays keep their order).
 */
export function serialiseLogRecord(record: LogRecord): string {
  const parts: string[] = [];
  for (let i = 0; i < LOG_RECORD_KEYS.length; i++) {
    const key = LOG_RECORD_KEYS[i] as string;
    const value = (record as unknown as Record<string, unknown>)[key];
    parts.push(`"${key}":${JSON.stringify(value)}`);
  }
  return `{${parts.join(",")}}`;
}
