/**
 * packages/sim-core/src/kernel/commands/bus.ts — the ONE command bus:
 * envelope validation + the five-stage pipeline + the bounded scheduled
 * queue (WBS-002022, KRN#command-bus, AUTO-013, AUTO-042, DEC-012).
 *
 * Every state change that originates from player/AI/script will passes
 * through this bus — there is no bypass path for UI or AI (the runCommand /
 * applyDue entries below are the only ways in; issuers are distinguished by
 * the issuerKind field but run the IDENTICAL pipeline — KRN#AI rule 1).
 *
 * Envelope — the 10 spec fields (at least 8 mandatory; payload and causeRef
 * complete the packet, causeRef defaults to ""):
 *   commandId (u64-as-safe-int, unique, > 0), type (catalog code string),
 *   issuerKind (player | AI | script), issuerEntityId, issuedDay,
 *   scheduledDay (>= issuedDay), priority, targets[], payload, causeRef.
 *
 * Pipeline — EXACTLY 5 ordered stages, first failure stops the run
 * (KRN#command-bus validation pipeline; the stage hooks are domain content
 * supplied at type registration — domain command catalogs are out of scope
 * here, per WBS-002022):
 *   1 schema        envelope + payload + target-count validation (KRN)
 *   2 authority     issuer vs targets (hook; default pass)
 *   3 preconditions state preconditions (hook; default pass)
 *   4 institutional gate  approve / delay / amend / block WITH reason (hook)
 *   5 capacity scaling    effectiveness in [0,1] (hook; default 1)
 *
 * Scheduled queue: schedule() takes a structurally valid envelope into a
 * bounded queue (commandQueueCap from the kernel tunables — OQ-KRN-02);
 * a full queue rejects with R-QUEUE-FULL. applyDue(day) runs the pipeline
 * for every command whose scheduledDay === day, in the frozen order
 * (scheduledDay, priority, commandId) — AUTO-052 step 1. Delayed commands
 * come back with a new scheduledDay and re-enter the queue.
 *
 * Determinism: no clocks, no randomness, no unordered-container iteration
 * (the queue is kept sorted by the frozen triple; hook registration is a
 * point-lookup Map, never iterated).
 */

import type { KernelTunables } from "../tunables.ts";
import { queueFullResult, rejectedResult, delayedResult, executedResult, amendedResult } from "./results.ts";
import type { CommandResult, RejectionCode } from "./results.ts";

/** Issuer kinds (KRN#command-bus field 3). */
export const ISSUER_KINDS = ["player", "AI", "script"] as const;
export type IssuerKind = (typeof ISSUER_KINDS)[number];

/** The frozen five stage names, in order (KRN#command-bus pipeline table). */
export const PIPELINE_STAGES = [
  "schema",
  "authority",
  "preconditions",
  "institutional gate",
  "capacity scaling",
] as const;
export type PipelineStageName = (typeof PIPELINE_STAGES)[number];

/** Command envelope — the 10 spec fields (KRN#command-bus envelope table). */
export interface CommandEnvelope {
  /** Stable unique command id (u64 in spec; a JS safe integer > 0 here). */
  readonly commandId: number;
  /** Command type code from a registered domain catalog. */
  readonly type: string;
  readonly issuerKind: IssuerKind;
  /** The issuing country/entity (stable entity id). */
  readonly issuerEntityId: number;
  /** Day of issue (simulation day). */
  readonly issuedDay: number;
  /** Day of scheduled application (>= issuedDay). */
  readonly scheduledDay: number;
  /** Application rank inside a day (order: time, priority, id — AUTO-052). */
  readonly priority: number;
  /** Target entity ids (shape checked at stage 1, meaning at 2/3). */
  readonly targets: readonly number[];
  /** Type-specific payload (validated by the type's own validator). */
  readonly payload: Readonly<Record<string, unknown>>;
  /** Causal link to the decision chain (DEC-006, AUTO-041) — "" allowed. */
  readonly causeRef: string;
}

/** Result of a payload/targets validation (stage 1 domain part). */
export type ShapeCheck = { ok: true } | { ok: false; field: string; reason: string };

/**
 * A command type registration — the domain catalog entry (mechanism here,
 * content in each domain's own spec, per WBS-002022 boundary).
 */
export interface CommandTypeDescriptor {
  /** The command type code this descriptor registers (must match `type`). */
  readonly type: string;
  /** Target-count bounds for this command type (stage 1). */
  readonly minTargets: number;
  readonly maxTargets: number;
  /** Payload shape validation (stage 1, domain-owned). */
  readonly validatePayload: (payload: Readonly<Record<string, unknown>>) => ShapeCheck;
}

/** Outcome a stage hook may return (the four gate moves + scale, KRN table). */
export type StageOutcome =
  | { readonly kind: "pass" }
  | { readonly kind: "reject"; readonly code: RejectionCode; readonly explanationRef: string }
  | { readonly kind: "delay"; readonly newDay: number; readonly explanationRef: string }
  | { readonly kind: "amend"; readonly payload: Record<string, unknown>; readonly explanationRef: string }
  | { readonly kind: "scale"; readonly effectiveness: number; readonly explanationRef: string };

/**
 * Boundary outcome of schedule(): ok means QUEUED (the single result comes
 * later from applyDue); !ok carries the one boundary rejection result.
 */
export type ScheduleOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly result: CommandResult };

/** Domain hooks for one command type (all optional; defaults are pass/1). */
export interface CommandHooks {
  /** Stage 2 — authority (sovereignty / ownership / role). */
  readonly authority?: (env: CommandEnvelope) => StageOutcome;
  /** Stage 3 — preconditions (live entities, resources, conflicts). */
  readonly preconditions?: (env: CommandEnvelope) => StageOutcome;
  /** Stage 4 — institutional gate (approve/delay/amend/block with reason). */
  readonly gate?: (env: CommandEnvelope) => StageOutcome;
  /** Stage 5 — capacity scaling (effectiveness in [0,1]). */
  readonly capacity?: (env: CommandEnvelope) => StageOutcome;
  /** Apply the (possibly amended) command; returns emitted event ids. */
  readonly apply?: (env: CommandEnvelope, effectiveness: number) => readonly number[];
}

export interface StageTraceEntry {
  readonly stage: number;
  readonly outcome: "pass" | "reject" | "delay" | "amend" | "scale";
}

const TYPE_RE = /^[A-Za-z][A-Za-z0-9_.:-]{0,63}$/;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Structural envelope validation (the KRN half of stage 1 — run before any
 * domain hook so a malformed packet never reaches domain code; this is the
 * E-CORRUPT boundary check for packets).
 */
export function validateEnvelope(env: unknown): { valid: true; envelope: CommandEnvelope } | { valid: false; code: RejectionCode; explanationRef: string } {
  if (!isPlainObject(env)) {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: "envelope must be a plain object" };
  }
  const known = new Set(["commandId", "type", "issuerKind", "issuerEntityId", "issuedDay", "scheduledDay", "priority", "targets", "payload", "causeRef"]);
  for (const key of Object.keys(env)) {
    if (!known.has(key)) {
      return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `unknown envelope field "${key}" (the 10-field packet is frozen, KRN#command-bus)` };
    }
  }
  for (const key of ["commandId", "type", "issuerKind", "issuerEntityId", "issuedDay", "scheduledDay", "priority", "targets", "payload"]) {
    if (env[key] === undefined) {
      return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `missing mandatory envelope field "${key}" (at least 8 of 10 fields are mandatory)` };
    }
  }
  const commandId = env.commandId;
  if (typeof commandId !== "number" || !Number.isInteger(commandId) || commandId < 1 || commandId > MAX_SAFE) {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `commandId must be a safe integer >= 1, got ${JSON.stringify(commandId)}` };
  }
  const type = env.type;
  if (typeof type !== "string" || !TYPE_RE.test(type)) {
    return { valid: false, code: "R-SCHEMA-TYPE", explanationRef: `command type must match ${TYPE_RE.toString()}, got ${JSON.stringify(type)}` };
  }
  const issuerKind = env.issuerKind;
  if (typeof issuerKind !== "string" || !(ISSUER_KINDS as readonly string[]).includes(issuerKind)) {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `issuerKind must be one of ${ISSUER_KINDS.join(" | ")}, got ${JSON.stringify(issuerKind)}` };
  }
  const issuerKindTyped: IssuerKind = issuerKind as IssuerKind;
  const issuerEntityId = env.issuerEntityId;
  if (typeof issuerEntityId !== "number" || !Number.isInteger(issuerEntityId) || issuerEntityId < 0) {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `issuerEntityId must be a non-negative integer, got ${JSON.stringify(issuerEntityId)}` };
  }
  const issuedDay = env.issuedDay;
  if (typeof issuedDay !== "number" || !Number.isInteger(issuedDay) || issuedDay < 0) {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `issuedDay must be a non-negative integer, got ${JSON.stringify(issuedDay)}` };
  }
  const scheduledDay = env.scheduledDay;
  if (typeof scheduledDay !== "number" || !Number.isInteger(scheduledDay) || scheduledDay < 0) {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `scheduledDay must be a non-negative integer, got ${JSON.stringify(scheduledDay)}` };
  }
  if (scheduledDay < issuedDay) {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `scheduledDay (${scheduledDay}) cannot precede issuedDay (${issuedDay})` };
  }
  const priority = env.priority;
  if (typeof priority !== "number" || !Number.isInteger(priority)) {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `priority must be an integer, got ${JSON.stringify(priority)}` };
  }
  const targets = env.targets;
  if (!Array.isArray(targets) || targets.some((t) => typeof t !== "number" || !Number.isInteger(t) || t < 0)) {
    return { valid: false, code: "R-SCHEMA-TARGET", explanationRef: "targets must be an array of non-negative integer entity ids" };
  }
  const payload = env.payload;
  if (!isPlainObject(payload)) {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: "payload must be a plain object (type-specific structure is validated by the command type)" };
  }
  const causeRef = env.causeRef ?? "";
  if (typeof causeRef !== "string") {
    return { valid: false, code: "R-SCHEMA-FIELD", explanationRef: `causeRef must be a string, got ${JSON.stringify(env.causeRef)}` };
  }
  return {
    valid: true,
    envelope: {
      commandId,
      type,
      issuerKind: issuerKindTyped,
      issuerEntityId,
      issuedDay,
      scheduledDay,
      priority,
      targets: [...targets],
      payload,
      causeRef,
    },
  };
}

/** Sort key of a queued command — the frozen (day, priority, id) triple. */
function before(a: CommandEnvelope, b: CommandEnvelope): boolean {
  if (a.scheduledDay !== b.scheduledDay) return a.scheduledDay < b.scheduledDay;
  if (a.priority !== b.priority) return a.priority < b.priority;
  return a.commandId < b.commandId;
}

/**
 * The command bus. One instance owns the scheduled queue and the command
 * type registry for its simulation; every issuer (player, AI, script) goes
 * through the same five stages — no privileged path exists.
 */
export class CommandBus {
  private readonly tunables: KernelTunables;
  /** Point-lookup registry of command types (never iterated — deterministic). */
  private readonly types = new Map<string, { descriptor: CommandTypeDescriptor; hooks: CommandHooks }>();
  /** The bounded scheduled queue, kept sorted by (day, priority, commandId). */
  private queue: CommandEnvelope[] = [];
  private readonly seenCommandIds = new Set<number>();

  constructor(tunables: KernelTunables) {
    this.tunables = tunables;
  }

  /** Register one command type (idempotent overwrite is an error). */
  registerCommandType(descriptor: CommandTypeDescriptor, hooks: CommandHooks = {}): void {
    if (typeof descriptor.type !== "string" || !TYPE_RE.test(descriptor.type)) {
      throw new Error(`E-CORRUPT: command type code must match ${TYPE_RE.toString()}, got ${JSON.stringify(descriptor.type)}`);
    }
    if (!Number.isInteger(descriptor.minTargets) || descriptor.minTargets < 0) {
      throw new Error(`E-CORRUPT: minTargets must be a non-negative integer for type "${descriptor.type}"`);
    }
    if (!Number.isInteger(descriptor.maxTargets) || descriptor.maxTargets < descriptor.minTargets) {
      throw new Error(`E-CORRUPT: maxTargets must be an integer >= minTargets for type "${descriptor.type}"`);
    }
    if (typeof descriptor.validatePayload !== "function") {
      throw new Error(`E-CORRUPT: type "${descriptor.type}" must provide a validatePayload function`);
    }
    if (this.types.has(descriptor.type)) {
      throw new Error(`E-CORRUPT: command type "${descriptor.type}" is already registered (catalog codes are unique)`);
    }
    this.types.set(descriptor.type, { descriptor, hooks });
  }

  /** Queue occupancy (observation only). */
  get queueLength(): number {
    return this.queue.length;
  }

  /** Whether a command id was already scheduled (uniqueness is enforced). */
  hasSeen(commandId: number): boolean {
    return this.seenCommandIds.has(commandId);
  }

  /**
   * Take a structurally valid envelope into the bounded scheduled queue.
   * Malformed packets reject at the boundary (E-CORRUPT class); a full
   * queue rejects with R-QUEUE-FULL (OQ-KRN-02). Duplicate command ids are
   * rejected with R-SCHEMA-FIELD (the id links results to commands, so it
   * must stay unique). A QUEUED command gets NO result here — its single
   * result record is produced by applyDue() on the scheduled day
   * (KRN rule 1: exactly one result per command); only boundary
   * rejections produce their (one) result immediately.
   */
  schedule(env: unknown): ScheduleOutcome {
    const checked = validateEnvelope(env);
    if (!checked.valid) {
      return { ok: false, result: rejectedResult(0, 1, checked.code, checked.explanationRef) };
    }
    const envelope = checked.envelope;
    if (this.seenCommandIds.has(envelope.commandId)) {
      return {
        ok: false,
        result: rejectedResult(envelope.commandId, 1, "R-SCHEMA-FIELD", `commandId ${envelope.commandId} was already scheduled (command ids are unique)`),
      };
    }
    if (this.queue.length >= this.tunables.commandQueueCap) {
      return {
        ok: false,
        result: queueFullResult(envelope.commandId, `scheduled queue is full (${this.tunables.commandQueueCap} commands — OQ-KRN-02)`),
      };
    }
    this.seenCommandIds.add(envelope.commandId);
    // sorted insert by the frozen (day, priority, id) triple — binary search
    let lo = 0;
    let hi = this.queue.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (before(this.queue[mid] as CommandEnvelope, envelope)) lo = mid + 1;
      else hi = mid;
    }
    this.queue.splice(lo, 0, envelope);
    return { ok: true };
  }

  /**
   * Run the five-stage pipeline for every command scheduled for `day`, in
   * the frozen order (day, priority, commandId). Returns exactly one result
   * per due command. Delayed commands re-enter the queue at their new day.
   */
  applyDue(day: number): CommandResult[] {
    if (!Number.isInteger(day) || day < 0) {
      throw new Error(`E-FAULT: applyDue needs a non-negative integer day, got ${String(day)}`);
    }
    const results: CommandResult[] = [];
    // the queue is sorted; due commands are a prefix (day equality)
    while (this.queue.length > 0 && (this.queue[0] as CommandEnvelope).scheduledDay === day) {
      const env = this.queue.shift() as CommandEnvelope;
      results.push(this.runPipeline(env));
    }
    return results;
  }

  /**
   * Immediate (unscheduled) pipeline run — same five stages, same single
   * result. Used by script commands and tests; the scheduled path above is
   * the player/AI path. Malformed packets reject at the boundary.
   */
  runCommand(env: unknown): CommandResult {
    const checked = validateEnvelope(env);
    if (!checked.valid) {
      return rejectedResult(0, 1, checked.code, checked.explanationRef);
    }
    return this.runPipeline(checked.envelope);
  }

  /** The five-stage pipeline — exactly 5 stages in fixed order, first failure stops. */
  private runPipeline(env: CommandEnvelope): CommandResult {
    const entry = this.types.get(env.type);

    // stage 1 — schema (KRN): type known, payload valid, target count in range
    if (entry === undefined) {
      return rejectedResult(env.commandId, 1, "R-SCHEMA-TYPE", `command type "${env.type}" is not registered in the catalog`);
    }
    const payloadCheck = entry.descriptor.validatePayload(env.payload);
    if (!payloadCheck.ok) {
      return rejectedResult(env.commandId, 1, "R-SCHEMA-FIELD", `payload field "${payloadCheck.field}" invalid: ${payloadCheck.reason}`);
    }
    const d = entry.descriptor;
    if (env.targets.length < d.minTargets || env.targets.length > d.maxTargets) {
      return rejectedResult(env.commandId, 1, "R-SCHEMA-TARGET", `command type "${env.type}" takes ${d.minTargets}..${d.maxTargets} targets, got ${env.targets.length}`);
    }

    // stage 2 — authority (hook; default pass)
    const authority = entry.hooks.authority?.(env) ?? ({ kind: "pass" } as StageOutcome);
    if (authority.kind === "reject") {
      return rejectedResult(env.commandId, 2, authority.code, authority.explanationRef);
    }

    // stage 3 — preconditions (hook; default pass)
    const pre = entry.hooks.preconditions?.(env) ?? ({ kind: "pass" } as StageOutcome);
    if (pre.kind === "reject") {
      return rejectedResult(env.commandId, 3, pre.code, pre.explanationRef);
    }

    // stage 4 — institutional gate (approve / delay / amend / block)
    let effective = env;
    const gate = entry.hooks.gate?.(env) ?? ({ kind: "pass" } as StageOutcome);
    if (gate.kind === "reject") {
      return rejectedResult(env.commandId, 4, gate.code, gate.explanationRef);
    }
    if (gate.kind === "delay") {
      if (!Number.isInteger(gate.newDay) || gate.newDay <= env.scheduledDay) {
        throw new Error(`E-FAULT: gate delay must reschedule to a later integer day (> ${env.scheduledDay}), got ${String(gate.newDay)}`);
      }
      const rescheduled: CommandEnvelope = { ...env, scheduledDay: gate.newDay };
      // re-enter the queue at the new day (deterministic sorted insert)
      let lo = 0;
      let hi = this.queue.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (before(this.queue[mid] as CommandEnvelope, rescheduled)) lo = mid + 1;
        else hi = mid;
      }
      this.queue.splice(lo, 0, rescheduled);
      return delayedResult(env.commandId, gate.newDay, gate.explanationRef);
    }
    if (gate.kind === "amend") {
      effective = { ...env, payload: gate.payload };
    }

    // stage 5 — capacity scaling (effectiveness in [0,1]; 0 => no effect)
    const cap = entry.hooks.capacity?.(effective) ?? ({ kind: "scale", effectiveness: 1, explanationRef: "" } as StageOutcome);
    if (cap.kind === "reject") {
      return rejectedResult(env.commandId, 5, cap.code, cap.explanationRef);
    }
    if (cap.kind !== "scale") {
      throw new Error(`E-FAULT: capacity hook must return a scale outcome, got "${cap.kind}" (stage 5 contract)`);
    }
    const effectiveness = cap.effectiveness;
    if (typeof effectiveness !== "number" || !Number.isFinite(effectiveness) || effectiveness < 0 || effectiveness > 1) {
      throw new Error(`E-FAULT: capacity effectiveness must be a finite number in [0,1], got ${String(effectiveness)}`);
    }
    if (effectiveness === 0) {
      return rejectedResult(env.commandId, 5, "R-CAP-ZERO", cap.explanationRef || "capacity scaling produced zero effectiveness — the command has no effect");
    }

    // apply (domain hook) and build the single accepted result
    const eventIds = entry.hooks.apply?.(effective, effectiveness) ?? [];
    return gate.kind === "amend"
      ? amendedResult(env.commandId, effectiveness, gate.explanationRef, eventIds)
      : executedResult(env.commandId, effectiveness, cap.explanationRef, eventIds);
  }
}
