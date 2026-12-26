/**
 * packages/sim-core/src/kernel/errors/taxonomy.ts — the typed error
 * taxonomy and the fault envelope (WBS-002033, KRN#failure-modes error
 * array, AUTO-013, AUTO-056).
 *
 * EXACTLY 4 error classes, each with EXACTLY 1 handling path
 * (KRN error-and-handling matrix):
 *
 *   1 E-REJECT    command rejected in one of the 5 stages
 *                 → record the result with code/reason for the issuer;
 *                   the command is not applied (it had changed nothing)
 *   2 E-INVARIANT invariant-registry violation
 *                 → record the violation + halt/flag per severity; no
 *                   auto-repair (the invariants module owns the detail)
 *   3 E-CORRUPT   corrupt input at a boundary (save, scenario, packet,
 *                 descriptor, registration)
 *                 → full rejection at the validation boundary + checksum;
 *                   no partial application
 *   4 E-FAULT     unexpected exception inside a step
 *                 → fault envelope: cancel the current step — the working
 *                   buffer is discarded, the view is NOT published, the
 *                   previous day's state stays valid; a diagnostic save
 *                   is possible
 *
 * NO class allows state mutation after its error: the fault envelope's
 * runStep(work, commit) only ever calls commit() when work() returned
 * normally, so a failed step's partial writes never reach the published
 * state (double-buffering, AUTO-052; RISK-027/055).
 *
 * Plain exceptions thrown inside a step are wrapped as E-FAULT (an
 * unexpected exception IS an internal fault); the other three KernelError
 * subclasses propagate to their own single handling path — runStep never
 * commits for them either (fail-closed).
 *
 * User-facing text/localisation is out of scope (UIX).
 */

/** The four error classes — a closed table (KRN: exactly 4). */
export const ERROR_CLASSES = ["E-REJECT", "E-INVARIANT", "E-CORRUPT", "E-FAULT"] as const;
export type ErrorClass = (typeof ERROR_CLASSES)[number];

/**
 * The single handling path per class — a closed enum (KRN: exactly 1 path
 * per class; the mapping is frozen at module load below).
 */
export const HANDLING_PATHS = [
  "record-result",
  "record-violation",
  "reject-at-boundary",
  "fault-envelope",
] as const;
export type HandlingPath = (typeof HANDLING_PATHS)[number];

/** The frozen class → path table (exactly one path per class). */
export const ERROR_CLASS_HANDLING: Readonly<Record<ErrorClass, HandlingPath>> = {
  "E-REJECT": "record-result",
  "E-INVARIANT": "record-violation",
  "E-CORRUPT": "reject-at-boundary",
  "E-FAULT": "fault-envelope",
};

// Module-load freeze guards: the tables are closed, duplicate-free and
// exactly aligned (mirrors the REJECTION_CODES guard pattern).
if (new Set<string>(ERROR_CLASSES).size !== ERROR_CLASSES.length) {
  throw new Error("E-CORRUPT: duplicate class in the frozen ERROR_CLASSES table");
}
if (new Set<string>(HANDLING_PATHS).size !== HANDLING_PATHS.length) {
  throw new Error("E-CORRUPT: duplicate path in the frozen HANDLING_PATHS table");
}
for (const cls of ERROR_CLASSES) {
  const path = ERROR_CLASS_HANDLING[cls];
  if (path === undefined) {
    throw new Error(`E-CORRUPT: error class ${cls} has no handling path (exactly 1 required)`);
  }
}

/** The handling path of one error class (the single lookup point). */
export function handlingPathFor(errorClass: ErrorClass): HandlingPath {
  const path = ERROR_CLASS_HANDLING[errorClass];
  if (path === undefined) {
    throw new Error(`E-CORRUPT: unknown error class ${JSON.stringify(errorClass)} (closed table: ${ERROR_CLASSES.join(" | ")})`);
  }
  return path;
}

/**
 * Base class of every kernel error — a typed error object carrying its
 * class, its single handling path, a named detail code and a human-readable
 * detail string (NOT user-facing text — UIX localises).
 */
export abstract class KernelError extends Error {
  readonly errorClass: ErrorClass;
  readonly handlingPath: HandlingPath;
  /** Named detail code (e.g. "R-SCHEMA-TYPE", "E-REG-CYCLE", "E-ID-EXHAUSTED"). */
  readonly code: string;
  /** What went wrong (developer-facing; localisation is UIX's business). */
  readonly detail: string;
  /** Game day the error belongs to, when known (never a wall-clock stamp). */
  readonly day: number | undefined;

  protected constructor(errorClass: ErrorClass, code: string, detail: string, day?: number) {
    super(`${errorClass} ${code}: ${detail}`);
    this.name = new.target.name;
    this.errorClass = errorClass;
    this.handlingPath = handlingPathFor(errorClass);
    this.code = code;
    this.detail = detail;
    this.day = day;
  }
}

/** Class 1 — a command rejected in one of the five pipeline stages. */
export class CommandRejectionError extends KernelError {
  constructor(code: string, detail: string) {
    super("E-REJECT", code, detail);
  }
}

/** Class 2 — an invariant-registry violation (severity handling in invariants). */
export class InvariantViolationError extends KernelError {
  constructor(code: string, detail: string, day?: number) {
    super("E-INVARIANT", code, detail, day);
  }
}

/** Class 3 — corrupt input at a boundary (save, scenario, packet, descriptor, registration). */
export class CorruptInputError extends KernelError {
  constructor(code: string, detail: string) {
    super("E-CORRUPT", code, detail);
  }
}

/** Class 4 — an internal fault inside a step (unexpected exception). */
export class InternalFaultError extends KernelError {
  constructor(code: string, detail: string) {
    super("E-FAULT", code, detail);
  }
}

/** Outcome of one envelope-guarded step. */
export interface StepOutcome {
  /** true when work() finished and commit() ran (the step's writes applied). */
  readonly committed: boolean;
  /** The caught internal fault, or null when the step committed. */
  readonly fault: InternalFaultError | null;
}

/**
 * The fault envelope — the E-FAULT handling path (the only place a step is
 * allowed to fail without touching the published state). runStep(work,
 * commit) runs `work` against a working buffer; `commit` promotes the
 * working buffer to the published state and is called ONLY when work()
 * returned normally. An internal fault (InternalFaultError, or any
 * non-kernel exception wrapped as one) cancels the step: commit never
 * runs, the last published hash is preserved verbatim, and the envelope
 * halts — no further steps or publishes until an explicit reload via
 * resetWithHash().
 */
export class FaultEnvelope {
  private publishedHash: string;
  private halted = false;
  private faultCount = 0;
  private lastFaultRecord: InternalFaultError | null = null;

  constructor(initialHash: string) {
    if (typeof initialHash !== "string" || initialHash.length === 0) {
      throw new CorruptInputError("E-FAULT-ENVELOPE-INIT", `initial published hash must be a non-empty string, got ${JSON.stringify(initialHash)}`);
    }
    this.publishedHash = initialHash;
  }

  /** The last published state hash — unchanged by any failed step. */
  get lastPublishedHash(): string {
    return this.publishedHash;
  }

  /** true after an internal fault — no steps or publishes until reload. */
  get isHalted(): boolean {
    return this.halted;
  }

  /** Number of internal faults caught so far (diagnostic bundle input). */
  get faults(): number {
    return this.faultCount;
  }

  /** The most recent internal fault (or null). */
  get lastFault(): InternalFaultError | null {
    return this.lastFaultRecord;
  }

  /**
   * Publish a new state hash (call after a day's steps all committed and
   * the view was built). Refused while halted — after E-FAULT no state
   * mutation is allowed until reload (KRN failure-modes rule).
   */
  publish(hash: string): void {
    if (this.halted) {
      throw new InternalFaultError("E-FAULT-HALTED", "publish refused: the kernel is halted after an internal fault — reload the last save before publishing again");
    }
    if (typeof hash !== "string" || hash.length === 0) {
      throw new CorruptInputError("E-FAULT-PUBLISH-HASH", `published hash must be a non-empty string, got ${JSON.stringify(hash)}`);
    }
    this.publishedHash = hash;
  }

  /**
   * Run one step guarded by the envelope. `work` mutates only the working
   * buffer; `commit` promotes working → published. commit runs ONLY when
   * work returned normally:
   *   - InternalFaultError (or a plain exception, wrapped) → the step is
   *     cancelled, the envelope halts, the last published hash is
   *     untouched, and the fault is recorded;
   *   - the other KernelError classes have their own single handling path
   *     and propagate to their handler — still without commit (fail-closed:
   *     no state mutation after any error).
   */
  runStep(work: () => void, commit: () => void): StepOutcome {
    if (this.halted) {
      throw new InternalFaultError("E-FAULT-HALTED", "step refused: the kernel is halted after an internal fault — reload the last save (AUTO-056) or resetWithHash() after fixing the cause");
    }
    try {
      work();
    } catch (e) {
      if (e instanceof InternalFaultError) {
        this.halt(e);
        return { committed: false, fault: e };
      }
      if (e instanceof KernelError) {
        // E-REJECT / E-INVARIANT / E-CORRUPT own their paths — propagate,
        // but never commit (no partial application for any error class).
        throw e;
      }
      const wrapped = new InternalFaultError(
        "E-FAULT-UNEXPECTED",
        `unexpected exception inside a step (${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}) — the step is cancelled and the working buffer discarded`,
      );
      if (e instanceof Error) {
        wrapped.cause = e;
      }
      this.halt(wrapped);
      return { committed: false, fault: wrapped };
    }
    commit();
    return { committed: true, fault: null };
  }

  private halt(fault: InternalFaultError): void {
    this.halted = true;
    this.faultCount += 1;
    this.lastFaultRecord = fault;
  }

  /**
   * Reload hook (AUTO-056): clear the halt and resume from a known-good
   * published hash (the orchestrator loads the last atomic save first).
   */
  resetWithHash(hash: string): void {
    if (typeof hash !== "string" || hash.length === 0) {
      throw new CorruptInputError("E-FAULT-RESET-HASH", `reload hash must be a non-empty string, got ${JSON.stringify(hash)}`);
    }
    this.halted = false;
    this.publishedHash = hash;
  }
}
