/**
 * packages/sim-core/src/kernel/commands/results.ts — command result record
 * and typed rejection reasons (WBS-002023, KRN#command-bus).
 *
 * Every command gets EXACTLY ONE result record (KRN#command-bus rule 1):
 *   status: executed | amended | delayed | rejected
 *   stage:  the deciding stage (1..5) — set for every rejected result;
 *           null only for queue-level rejects (R-QUEUE-FULL, stage "—")
 *   code:   a rejection code from the CLOSED enum below (null for a plain
 *           executed result; R-GATE-DELAYED/R-GATE-AMENDED mark the two
 *           non-rejection outcomes of the institutional gate)
 *   effectiveness: the capacity scaling factor in [0,1] (1 when unscaled)
 *   explanationRef: causal/explanation link (DEC-006, AUTO-041/AUTO-042)
 *   eventIds: event ids produced by an accepted (executed/amended) command
 *   rescheduledDay: the new scheduledDay of a delayed command
 *
 * The rejection code table is the FROZEN KRN#command-bus table — 14 unique
 * codes, 0 duplicates, checked at module load (fail fast on any accidental
 * edit). Localised message text is out of scope (UIX owns human strings).
 *
 * Serialisation is a fixed-key-order JSON encoding — byte-identical across
 * runs and machines for the same values (no key ever reorders, arrays keep
 * their order, numbers use JS's shortest round-trip formatting which is
 * IEEE-deterministic).
 */

/** The closed rejection-code table (KRN#command-bus — 14 codes, 0 duplicates). */
export const REJECTION_CODES = [
  // stage 1 — schema (KRN)
  "R-SCHEMA-TYPE",
  "R-SCHEMA-FIELD",
  "R-SCHEMA-TARGET",
  // stage 2 — authority (KRN + domains)
  "R-AUTH-ISSUER",
  "R-AUTH-SOVEREIGN",
  "R-AUTH-OWNER",
  // stage 3 — preconditions (owning domain)
  "R-PRE-STATE",
  "R-PRE-RESOURCE",
  "R-PRE-CONFLICT",
  // stage 4 — institutional gate (GOV/POL/ELE)
  "R-GATE-BLOCKED",
  "R-GATE-DELAYED",
  "R-GATE-AMENDED",
  // stage 5 — capacity scaling (POL/ECO)
  "R-CAP-ZERO",
  // queue level (no stage — OQ-KRN-02)
  "R-QUEUE-FULL",
] as const;

export type RejectionCode = (typeof REJECTION_CODES)[number];

// Module-load freeze guard: the code table is closed and duplicate-free.
if (new Set<string>(REJECTION_CODES).size !== REJECTION_CODES.length) {
  throw new Error("E-CORRUPT: duplicate code in the frozen REJECTION_CODES table (KRN#command-bus)");
}

/** The stage a code belongs to (1..5), or null for queue-level codes. */
export function stageOfRejection(code: RejectionCode): number | null {
  switch (code) {
    case "R-SCHEMA-TYPE":
    case "R-SCHEMA-FIELD":
    case "R-SCHEMA-TARGET":
      return 1;
    case "R-AUTH-ISSUER":
    case "R-AUTH-SOVEREIGN":
    case "R-AUTH-OWNER":
      return 2;
    case "R-PRE-STATE":
    case "R-PRE-RESOURCE":
    case "R-PRE-CONFLICT":
      return 3;
    case "R-GATE-BLOCKED":
    case "R-GATE-DELAYED":
    case "R-GATE-AMENDED":
      return 4;
    case "R-CAP-ZERO":
      return 5;
    case "R-QUEUE-FULL":
      return null;
  }
}

/** Result statuses (KRN#command-bus rule 1). */
export const COMMAND_STATUSES = ["executed", "amended", "delayed", "rejected"] as const;
export type CommandStatus = (typeof COMMAND_STATUSES)[number];

/** Exactly one result record per command (WBS-002023). */
export interface CommandResult {
  /** The command envelope's stable id (link back to the command). */
  readonly commandId: number;
  readonly status: CommandStatus;
  /**
   * The deciding stage (1..5). ALWAYS set on rejected results (failing
   * stage index — WBS-002023); null only for R-QUEUE-FULL (queue level).
   */
  readonly stage: number | null;
  /** Rejection/outcome code (closed enum); null for a plain executed result. */
  readonly code: RejectionCode | null;
  /** Capacity scaling factor in [0,1] (1 when stage 5 did not scale). */
  readonly effectiveness: number;
  /** Causal/explanation reference (DEC-006, AUTO-041) — "" when none. */
  readonly explanationRef: string;
  /** Event ids for accepted results (executed/amended) — empty otherwise. */
  readonly eventIds: readonly number[];
  /** The new scheduledDay of a delayed command (null otherwise). */
  readonly rescheduledDay: number | null;
}

function normaliseEffectiveness(effectiveness: number): number {
  if (typeof effectiveness !== "number" || !Number.isFinite(effectiveness) || effectiveness < 0 || effectiveness > 1) {
    throw new Error(`E-FAULT: command effectiveness must be a finite number in [0,1], got ${String(effectiveness)} (KRN#command-bus stage 5)`);
  }
  return effectiveness;
}

/** Plain execution: stage 5 passed, effectiveness applied, events emitted. */
export function executedResult(
  commandId: number,
  effectiveness: number,
  explanationRef: string,
  eventIds: readonly number[],
): CommandResult {
  return {
    commandId,
    status: "executed",
    stage: 5,
    code: null,
    effectiveness: normaliseEffectiveness(effectiveness),
    explanationRef,
    eventIds: [...eventIds],
    rescheduledDay: null,
  };
}

/** Institutional amendment: the amended version was applied (KRN rule 3). */
export function amendedResult(
  commandId: number,
  effectiveness: number,
  explanationRef: string,
  eventIds: readonly number[],
): CommandResult {
  return {
    commandId,
    status: "amended",
    stage: 4,
    code: "R-GATE-AMENDED",
    effectiveness: normaliseEffectiveness(effectiveness),
    explanationRef,
    eventIds: [...eventIds],
    rescheduledDay: null,
  };
}

/** Institutional delay: rescheduled to a new day (not a rejection). */
export function delayedResult(commandId: number, newDay: number, explanationRef: string): CommandResult {
  if (!Number.isInteger(newDay) || newDay < 0) {
    throw new Error(`E-FAULT: delayed command needs an integer new scheduledDay, got ${String(newDay)}`);
  }
  return {
    commandId,
    status: "delayed",
    stage: 4,
    code: "R-GATE-DELAYED",
    effectiveness: 1,
    explanationRef,
    eventIds: [],
    rescheduledDay: newDay,
  };
}

/** Rejection at a pipeline stage (1..5) — always carries the stage index. */
export function rejectedResult(
  commandId: number,
  stage: number,
  code: RejectionCode,
  explanationRef: string,
): CommandResult {
  if (!Number.isInteger(stage) || stage < 1 || stage > 5) {
    throw new Error(`E-FAULT: rejected command stage must be 1..5, got ${String(stage)}`);
  }
  const expected = stageOfRejection(code);
  if (expected !== null && expected !== stage) {
    throw new Error(`E-FAULT: rejection code ${code} belongs to stage ${String(expected)}, not ${String(stage)} (KRN#command-bus table)`);
  }
  return {
    commandId,
    status: "rejected",
    stage,
    code,
    effectiveness: 0,
    explanationRef,
    eventIds: [],
    rescheduledDay: null,
  };
}

/** Queue-level rejection (bounded scheduled queue full — OQ-KRN-02). */
export function queueFullResult(commandId: number, explanationRef: string): CommandResult {
  return {
    commandId,
    status: "rejected",
    stage: null,
    code: "R-QUEUE-FULL",
    effectiveness: 0,
    explanationRef,
    eventIds: [],
    rescheduledDay: null,
  };
}

/**
 * Fixed-key-order JSON serialisation — byte-identical across runs for the
 * same values (key order is the literal below and never changes; this is
 * the persistence/telemetry encoding, not a human message).
 */
export function serialiseCommandResult(result: CommandResult): string {
  return JSON.stringify({
    commandId: result.commandId,
    status: result.status,
    stage: result.stage,
    code: result.code,
    effectiveness: result.effectiveness,
    explanationRef: result.explanationRef,
    eventIds: result.eventIds,
    rescheduledDay: result.rescheduledDay,
  });
}

/** Parse a serialised result back (round-trip; unknown shapes throw). */
export function parseCommandResult(text: string): CommandResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new Error(`E-CORRUPT: command result is not valid JSON (${String(err)})`, { cause: err });
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error("E-CORRUPT: command result must be a JSON object");
  }
  const obj = raw as Record<string, unknown>;
  const keys = ["commandId", "status", "stage", "code", "effectiveness", "explanationRef", "eventIds", "rescheduledDay"];
  for (const key of Object.keys(obj)) {
    if (!keys.includes(key)) {
      throw new Error(`E-CORRUPT: unknown command result field "${key}"`);
    }
  }
  for (const key of keys) {
    if (!(key in obj)) {
      throw new Error(`E-CORRUPT: missing command result field "${key}"`);
    }
  }
  if (typeof obj.commandId !== "number" || !Number.isInteger(obj.commandId) || obj.commandId < 0) {
    // 0 is the boundary-rejection sentinel: a malformed packet's id is
    // unknown, so the bus stamps 0 (validateEnvelope rejects before the
    // envelope's id is trusted) — the serialised form must round-trip
    throw new Error("E-CORRUPT: commandId must be a non-negative integer (0 = boundary rejection of a malformed packet)");
  }
  if (!(COMMAND_STATUSES as readonly string[]).includes(obj.status as string)) {
    throw new Error(`E-CORRUPT: unknown command status ${JSON.stringify(obj.status)}`);
  }
  if (obj.stage !== null && (typeof obj.stage !== "number" || !Number.isInteger(obj.stage) || obj.stage < 1 || obj.stage > 5)) {
    throw new Error("E-CORRUPT: stage must be null or an integer 1..5");
  }
  if (obj.code !== null && !(REJECTION_CODES as readonly string[]).includes(obj.code as string)) {
    throw new Error(`E-CORRUPT: unknown rejection code ${JSON.stringify(obj.code)}`);
  }
  if (typeof obj.effectiveness !== "number" || !Number.isFinite(obj.effectiveness) || obj.effectiveness < 0 || obj.effectiveness > 1) {
    throw new Error("E-CORRUPT: effectiveness must be a finite number in [0,1]");
  }
  if (typeof obj.explanationRef !== "string") {
    throw new Error("E-CORRUPT: explanationRef must be a string");
  }
  if (!Array.isArray(obj.eventIds) || obj.eventIds.some((id) => typeof id !== "number" || !Number.isInteger(id) || id < 0)) {
    throw new Error("E-CORRUPT: eventIds must be an array of non-negative integers");
  }
  if (obj.rescheduledDay !== null && (typeof obj.rescheduledDay !== "number" || !Number.isInteger(obj.rescheduledDay) || obj.rescheduledDay < 0)) {
    throw new Error("E-CORRUPT: rescheduledDay must be null or a non-negative integer");
  }
  return {
    commandId: obj.commandId,
    status: obj.status as CommandStatus,
    stage: obj.stage as number | null,
    code: obj.code as RejectionCode | null,
    effectiveness: obj.effectiveness,
    explanationRef: obj.explanationRef,
    eventIds: obj.eventIds as number[],
    rescheduledDay: obj.rescheduledDay as number | null,
  };
}
