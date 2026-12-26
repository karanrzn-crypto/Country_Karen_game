/**
 * packages/sim-core/src/kernel/invariants/registry.ts — the invariant
 * registry and the day-end checker hook (WBS-002028, KRN#invariants,
 * AUTO-052 step 4, RISK-019).
 *
 * An invariant record has EXACTLY 5 mandatory fields (frozen shape):
 *   id        unique invariant id, e.g. "INV-POP-001" (string)
 *   owner     the owning system code (SYSTEM_CODES — 40 systems)
 *   scope     check scope: global | family:<x> | asset:<x> | entity:<id>
 *   cadence   daily | weekly | monthly | quarterly | annual (EXACTLY 5
 *             values — the AUTO-051 rank set)
 *   severity  S1 (critical) | S2 (major) | S3 (minor) — EXACTLY 3 levels
 *
 * Day-end checker (AUTO-052 step 4: after the effect queue, before views):
 * the checks whose cadence is due run in the frozen order — cadence from
 * fine to coarse (daily → weekly → monthly → quarterly → annual), then
 * ascending id — and every failure emits one violation record
 * { invariantId, severity, day, scope, snapshot } into diagnostics.
 *
 * Severity reactions (KRN#invariants table — the ONLY reactions, wired
 * here as the checker's contract):
 *   S1  record + HALT the step in every build (E-FAULT-class throw)
 *   S2  record + halt in debug builds, continue with the flag in release
 *       (the checker's haltOnS2 option — the build config decides)
 *   S3  record only
 * AUTOMATIC REPAIR IS FORBIDDEN in 100% of the paths (S1, S2, S3): the
 * checker never writes authoritative state; recovery is a save reload
 * after the fault is fixed (SAV) — silent repair hides errors from the
 * player and from tests (RISK-019).
 *
 * Due dates: day D is due for cadence P iff D >= 1 and D % P === 0, with
 * the periods daily=1, weekly=7, monthly=30, quarterly=90, annual=365
 * (simulation-day approximations; TIM owns the real calendar later).
 *
 * Determinism: checks are kept sorted by (cadence rank, id) at
 * registration (binary-search insert); the day-end walk is that order —
 * no unordered-container iteration, no clocks, no randomness.
 */

import { SYSTEM_CODES } from "../schema.ts";

/** The frozen cadence set — EXACTLY 5 values, fine → coarse order. */
export const INVARIANT_CADENCES = ["daily", "weekly", "monthly", "quarterly", "annual"] as const;
export type InvariantCadence = (typeof INVARIANT_CADENCES)[number];

/** Cadence period in simulation days (due iff day >= 1 && day % period === 0). */
export const CADENCE_PERIOD_DAYS: Readonly<Record<InvariantCadence, number>> = {
  daily: 1,
  weekly: 7,
  monthly: 30,
  quarterly: 90,
  annual: 365,
};

/** The frozen severity set — EXACTLY 3 levels. */
export const INVARIANT_SEVERITIES = ["S1", "S2", "S3"] as const;
export type InvariantSeverity = (typeof INVARIANT_SEVERITIES)[number];

/** The invariant record — EXACTLY 5 mandatory fields (frozen shape). */
export interface InvariantRecord {
  readonly id: string;
  readonly owner: string;
  readonly scope: string;
  readonly cadence: InvariantCadence;
  readonly severity: InvariantSeverity;
}

/** One check result: ok, or a violation with the display snapshot. */
export type InvariantCheckResult = { ok: true } | { ok: false; readonly snapshot: readonly number[] };

/** The check function — receives the day; reads the world READ-ONLY. */
export type InvariantCheckFn = (day: number) => InvariantCheckResult;

/** One emitted violation record (into diagnostics — the S1/S2/S3 evidence). */
export interface ViolationRecord {
  readonly invariantId: string;
  readonly severity: InvariantSeverity;
  readonly day: number;
  readonly scope: string;
  /** The state snapshot at the violation (display values, عکس‌الوضع). */
  readonly snapshot: readonly number[];
}

/** Day-end checker options (the build config decides the S2 path). */
export interface DayEndOptions {
  /** Halt on S2 violations too (debug builds); default false (release). */
  readonly haltOnS2?: boolean;
}

const ID_RE = /^INV-[A-Z]{2,4}-[0-9]{3,}$/;
const SCOPE_RE = /^(global|family:[a-z]+|asset:[A-Za-z0-9_.:-]+|entity:[0-9]+)$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Sort rank of a cadence (0=daily … 4=annual — the frozen fine→coarse order). */
function cadenceRank(cadence: InvariantCadence): number {
  return INVARIANT_CADENCES.indexOf(cadence);
}

/**
 * The invariant registry. Registration validates the frozen 5-field shape;
 * the day-end checker runs due checks in (cadence rank, id) order and
 * applies the severity reactions. The checker itself never writes
 * authoritative state (its only writes are its own violation list).
 */
export class InvariantRegistry {
  /** Checks sorted by (cadence rank, id) — the day-end execution order. */
  private cadences: InvariantCadence[] = [];
  private records: InvariantRecord[] = [];
  private checks: InvariantCheckFn[] = [];
  private readonly knownIds = new Set<string>();
  /** Violations of the last runDayEnd call (diagnostics view). */
  private lastViolations: ViolationRecord[] = [];

  /** Number of registered invariants. */
  get count(): number {
    return this.records.length;
  }

  /** Registered records in execution order (observation only). */
  registered(): readonly InvariantRecord[] {
    return this.records;
  }

  /** Violations recorded by the most recent day-end run. */
  violations(): readonly ViolationRecord[] {
    return this.lastViolations;
  }

  /**
   * Register one invariant (EXACTLY 5 fields; unknown fields reject).
   * Duplicate ids reject; owner must be a registered system code; the
   * cadence and severity must come from the frozen sets.
   */
  register(record: unknown, check: InvariantCheckFn): InvariantRecord {
    if (!isPlainObject(record)) {
      throw new Error("E-CORRUPT: invariant record must be a plain object with exactly 5 fields");
    }
    const known = ["id", "owner", "scope", "cadence", "severity"];
    for (const key of Object.keys(record)) {
      if (!known.includes(key)) {
        throw new Error(`E-CORRUPT: unknown invariant field "${key}" (the record shape is exactly 5 fields: id, owner, scope, cadence, severity)`);
      }
    }
    for (const key of known) {
      if (record[key] === undefined) {
        throw new Error(`E-CORRUPT: missing invariant field "${key}" (the record shape is exactly 5 fields)`);
      }
    }
    const id = record.id;
    if (typeof id !== "string" || !ID_RE.test(id)) {
      throw new Error(`E-CORRUPT: invariant id must match ${ID_RE.toString()} (e.g. "INV-POP-001"), got ${JSON.stringify(id)}`);
    }
    if (this.knownIds.has(id)) {
      throw new Error(`E-CORRUPT: invariant "${id}" is already registered (ids are unique)`);
    }
    const owner = record.owner;
    if (typeof owner !== "string" || !(SYSTEM_CODES as readonly string[]).includes(owner)) {
      throw new Error(`E-CORRUPT: invariant owner must be one of the 40 system codes, got ${JSON.stringify(owner)}`);
    }
    const scope = record.scope;
    if (typeof scope !== "string" || !SCOPE_RE.test(scope)) {
      throw new Error(`E-CORRUPT: invariant scope must match ${SCOPE_RE.toString()}, got ${JSON.stringify(scope)}`);
    }
    const cadence = record.cadence;
    if (typeof cadence !== "string" || !(INVARIANT_CADENCES as readonly string[]).includes(cadence)) {
      throw new Error(`E-CORRUPT: invariant cadence must be one of ${INVARIANT_CADENCES.join(" | ")} (exactly 5 values), got ${JSON.stringify(cadence)}`);
    }
    const cadenceTyped: InvariantCadence = cadence as InvariantCadence;
    const severity = record.severity;
    if (typeof severity !== "string" || !(INVARIANT_SEVERITIES as readonly string[]).includes(severity)) {
      throw new Error(`E-CORRUPT: invariant severity must be one of ${INVARIANT_SEVERITIES.join(" | ")} (exactly 3 levels), got ${JSON.stringify(severity)}`);
    }
    const severityTyped: InvariantSeverity = severity as InvariantSeverity;
    if (typeof check !== "function") {
      throw new Error(`E-CORRUPT: invariant "${id}" needs a check function`);
    }
    const frozen: InvariantRecord = { id, owner, scope, cadence: cadenceTyped, severity: severityTyped };
    // sorted insert by (cadence rank, id) — the frozen execution order
    let lo = 0;
    let hi = this.records.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const midRecord = this.records[mid] as InvariantRecord;
      const order = cadenceRank(midRecord.cadence) - cadenceRank(cadenceTyped) || (midRecord.id < id ? -1 : midRecord.id > id ? 1 : 0);
      if (order < 0) lo = mid + 1;
      else hi = mid;
    }
    this.cadences.splice(lo, 0, cadenceTyped);
    this.records.splice(lo, 0, frozen);
    this.checks.splice(lo, 0, check);
    this.knownIds.add(id);
    return frozen;
  }

  /** Whether a cadence is due on `day` (day >= 1 and day % period === 0). */
  isDue(cadence: InvariantCadence, day: number): boolean {
    if (!Number.isInteger(day) || day < 0) {
      throw new Error(`E-FAULT: isDue needs a non-negative integer day, got ${String(day)}`);
    }
    if (day < 1) return false;
    return day % (CADENCE_PERIOD_DAYS[cadence] as number) === 0;
  }

  /**
   * Run the due day-end checks in the frozen order — (cadence fine→coarse,
   * then ascending id). Records one violation record per failing check;
   * S1 halts the step (throws E-INVARIANT after recording); S2 halts only
   * when haltOnS2 is set (debug builds). The checker NEVER writes
   * authoritative state and NEVER repairs (100% of paths).
   */
  runDayEnd(day: number, options: DayEndOptions = {}): readonly ViolationRecord[] {
    if (!Number.isInteger(day) || day < 0) {
      throw new Error(`E-FAULT: runDayEnd needs a non-negative integer day, got ${String(day)}`);
    }
    const violations: ViolationRecord[] = [];
    this.lastViolations = violations;
    for (let i = 0; i < this.records.length; i++) {
      const record = this.records[i] as InvariantRecord;
      if (!this.isDue(record.cadence, day)) continue;
      const check = this.checks[i] as InvariantCheckFn;
      const result = check(day);
      if (!result.ok) {
        violations.push({
          invariantId: record.id,
          severity: record.severity,
          day,
          scope: record.scope,
          snapshot: [...result.snapshot],
        });
        if (record.severity === "S1") {
          // record + halt in EVERY build (E-FAULT class) — after recording,
          // so the violation is on the record before the step dies
          throw new Error(`E-INVARIANT: ${record.id} (${record.scope}) violated on day ${day} — step halted, no repair performed (KRN#invariants S1)`);
        }
        if (record.severity === "S2" && options.haltOnS2 === true) {
          throw new Error(`E-INVARIANT: ${record.id} (${record.scope}) violated on day ${day} — step halted (debug build, haltOnS2), no repair performed (KRN#invariants S2)`);
        }
        // S3 (and S2 in release) — recorded only, execution continues
      }
    }
    return violations;
  }
}
