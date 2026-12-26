/**
 * packages/sim-core/src/kernel/tunables.ts — kernel tunables loader
 * (WBS-002035, KRN#inputs, ASM-KRN-01/02/06).
 *
 * The tunables file is one of the two exogenous data inputs of the kernel
 * (KRN#inputs: master seed + tunables config). It carries the numeric knobs
 * that are POLICY, not code: conservation tolerances, state-hash cadence and
 * the diagnostics buffer caps. Values are consumed from `data/kernel/
 * tunables.json` at boot; this module owns the frozen shape, the default
 * values and the validator. Nothing in the kernel may hard-code a tolerance
 * that lives here (WBS-002026: the conservation tolerance is read ONLY from
 * the kernel tunables).
 *
 * Frozen shape — EXACTLY 6 keys, each a plain entry `{ value, unit }`
 * (value: finite number, unit: the canonical unit string of that key):
 *
 *   conservationRelTol       1e-9   ratio    ledger relative tolerance (KRN#ledger)
 *   conservationAbsFloor     1e-12  ratio    ledger absolute floor (WBS-002026)
 *   stateHashCadenceDays     30     day      hash every N days (ASM-KRN-01)
 *   diagnosticsBufferCap     20000  record   ring-buffer cap (ASM-KRN-06)
 *   diagnosticsDailySampleCap 2000  record   per-day per-category sampling cap
 *   commandQueueCap          10000  command  bounded scheduled queue (OQ-KRN-02)
 *
 * Determinism: pure data + validation — no clock, no randomness, no
 * unordered-container iteration (keys are checked against the frozen table).
 */

/** The frozen tunables key table (exactly 6 keys — part of the frozen shape). */
export const KERNEL_TUNABLE_KEYS = [
  "conservationRelTol",
  "conservationAbsFloor",
  "stateHashCadenceDays",
  "diagnosticsBufferCap",
  "diagnosticsDailySampleCap",
  "commandQueueCap",
] as const;

export type KernelTunableKey = (typeof KERNEL_TUNABLE_KEYS)[number];

/** Per-key validation spec (unit + integer flag + open range bounds). */
export interface TunableSpec {
  /** Canonical unit string of the key (part of the frozen shape). */
  readonly unit: string;
  /** true = value must be an integer. */
  readonly integer: boolean;
  /** Exclusive lower bound (defaults to no bound). */
  readonly minExclusive?: number;
  /** Exclusive upper bound (defaults to no bound). */
  readonly maxExclusive?: number;
}

/** The per-key spec table — exactly one entry per KERNEL_TUNABLE_KEYS key. */
export const TUNABLE_SPECS: Readonly<Record<KernelTunableKey, TunableSpec>> = {
  conservationRelTol: { unit: "ratio", integer: false, minExclusive: 0, maxExclusive: 1 },
  conservationAbsFloor: { unit: "ratio", integer: false, minExclusive: 0, maxExclusive: 1 },
  stateHashCadenceDays: { unit: "day", integer: true, minExclusive: 0 },
  diagnosticsBufferCap: { unit: "record", integer: true, minExclusive: 0 },
  diagnosticsDailySampleCap: { unit: "record", integer: true, minExclusive: 0 },
  commandQueueCap: { unit: "command", integer: true, minExclusive: 0 },
};

/** Validated tunables — plain numeric fields, one per key (frozen order). */
export interface KernelTunables {
  readonly conservationRelTol: number;
  readonly conservationAbsFloor: number;
  readonly stateHashCadenceDays: number;
  readonly diagnosticsBufferCap: number;
  readonly diagnosticsDailySampleCap: number;
  readonly commandQueueCap: number;
}

/**
 * Default values (KRN#ledger 1e-9 relative / 1e-12 absolute, ASM-KRN-01
 * 30-day hash cadence, ASM-KRN-06 20 000-record ring buffer, OQ-KRN-02
 * bounded command queue). `data/kernel/tunables.json` mirrors this object;
 * the JSON file is the runtime source of truth, this default is the
 * library-level fallback and the shape anchor for tests.
 */
export const DEFAULT_KERNEL_TUNABLES: KernelTunables = {
  conservationRelTol: 1e-9,
  conservationAbsFloor: 1e-12,
  stateHashCadenceDays: 30,
  diagnosticsBufferCap: 20000,
  diagnosticsDailySampleCap: 2000,
  commandQueueCap: 10000,
};

/** One named validation problem — never a bare string (E-FAULT hygiene). */
export interface TunableIssue {
  readonly code:
    | "TUN-NOT-OBJECT"
    | "TUN-UNKNOWN-KEY"
    | "TUN-MISSING-KEY"
    | "TUN-ENTRY-NOT-OBJECT"
    | "TUN-ENTRY-UNKNOWN-FIELD"
    | "TUN-VALUE-NOT-NUMBER"
    | "TUN-VALUE-NOT-FINITE"
    | "TUN-VALUE-NOT-INTEGER"
    | "TUN-VALUE-OUT-OF-RANGE"
    | "TUN-UNIT-NOT-STRING"
    | "TUN-UNIT-MISMATCH";
  readonly path: string;
  readonly message: string;
}

export interface TunablesValidationReport {
  readonly valid: boolean;
  readonly issues: readonly TunableIssue[];
}

const KNOWN_ENTRY_KEYS = new Set(["value", "unit"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate a PARSED tunables payload (the kernel never touches node:fs —
 * the caller loads data/kernel/tunables.json and hands the parsed value
 * here; sim-core stays runtime-agnostic per the wave-1 boundary decision).
 * Pure: every named issue is reported, no exceptions for invalid input.
 */
export function validateKernelTunables(input: unknown): TunablesValidationReport {
  const issues: TunableIssue[] = [];

  if (!isPlainObject(input)) {
    return { valid: false, issues: [{ code: "TUN-NOT-OBJECT", path: "", message: "tunables must be a plain object keyed by the 6 frozen keys" }] };
  }

  const knownKeys = new Set<string>(KERNEL_TUNABLE_KEYS);
  for (const key of Object.keys(input)) {
    if (!knownKeys.has(key)) {
      issues.push({ code: "TUN-UNKNOWN-KEY", path: key, message: `unknown tunables key "${key}" (the shape is frozen: exactly ${KERNEL_TUNABLE_KEYS.join(", ")})` });
    }
  }

  for (const key of KERNEL_TUNABLE_KEYS) {
    const spec = TUNABLE_SPECS[key];
    const entry = input[key];
    if (entry === undefined) {
      issues.push({ code: "TUN-MISSING-KEY", path: key, message: `missing tunables key "${key}"` });
      continue;
    }
    if (!isPlainObject(entry)) {
      issues.push({ code: "TUN-ENTRY-NOT-OBJECT", path: key, message: `entry "${key}" must be a plain object { value, unit }` });
      continue;
    }
    for (const sub of Object.keys(entry)) {
      if (!KNOWN_ENTRY_KEYS.has(sub)) {
        issues.push({ code: "TUN-ENTRY-UNKNOWN-FIELD", path: `${key}.${sub}`, message: `unknown entry field "${sub}" on "${key}" (only value and unit are allowed)` });
      }
    }

    const value = entry.value;
    if (typeof value !== "number") {
      issues.push({ code: "TUN-VALUE-NOT-NUMBER", path: `${key}.value`, message: `value of "${key}" must be a number, got ${JSON.stringify(value) ?? "undefined"}` });
    } else if (!Number.isFinite(value)) {
      issues.push({ code: "TUN-VALUE-NOT-FINITE", path: `${key}.value`, message: `value of "${key}" must be finite, got ${String(value)}` });
    } else if (spec.integer && !Number.isInteger(value)) {
      issues.push({ code: "TUN-VALUE-NOT-INTEGER", path: `${key}.value`, message: `value of "${key}" must be an integer (${spec.unit} quantities are countable), got ${String(value)}` });
    } else if (
      (spec.minExclusive !== undefined && value <= spec.minExclusive) ||
      (spec.maxExclusive !== undefined && value >= spec.maxExclusive)
    ) {
      const lower = spec.minExclusive !== undefined ? `> ${spec.minExclusive}` : "";
      const upper = spec.maxExclusive !== undefined ? `< ${spec.maxExclusive}` : "";
      issues.push({ code: "TUN-VALUE-OUT-OF-RANGE", path: `${key}.value`, message: `value of "${key}" must be ${[lower, upper].filter(Boolean).join(" and ")}, got ${String(value)}` });
    }

    const unit = entry.unit;
    if (typeof unit !== "string") {
      issues.push({ code: "TUN-UNIT-NOT-STRING", path: `${key}.unit`, message: `unit of "${key}" must be a string, got ${JSON.stringify(unit) ?? "undefined"}` });
    } else if (unit !== spec.unit) {
      issues.push({ code: "TUN-UNIT-MISMATCH", path: `${key}.unit`, message: `unit of "${key}" must be "${spec.unit}" (frozen shape), got "${unit}"` });
    }
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Assert-and-throw convenience for the boot path: converts a failed report
 * into one Error carrying every issue code (deterministic order: issues are
 * emitted in frozen-key order, so the message is stable).
 */
export function assertKernelTunables(input: unknown): KernelTunables {
  const report = validateKernelTunables(input);
  if (!report.valid) {
    const lines = report.issues.map((issue) => `${issue.code} at ${issue.path || "<root>"}: ${issue.message}`);
    throw new Error(`invalid kernel tunables (${report.issues.length} issue(s)):\n- ${lines.join("\n- ")}`);
  }
  const obj = input as Record<KernelTunableKey, { value: number }>;
  return {
    conservationRelTol: obj.conservationRelTol.value,
    conservationAbsFloor: obj.conservationAbsFloor.value,
    stateHashCadenceDays: obj.stateHashCadenceDays.value,
    diagnosticsBufferCap: obj.diagnosticsBufferCap.value,
    diagnosticsDailySampleCap: obj.diagnosticsDailySampleCap.value,
    commandQueueCap: obj.commandQueueCap.value,
  };
}
