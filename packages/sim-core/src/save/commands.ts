/**
 * packages/sim-core/src/save/commands.ts — the save/load/validate command
 * handlers with validated payloads (WBS-004023, AUTO-048, RISK-011).
 *
 * The UI never touches the save service directly: it submits one of the
 * three SAV command types through the kernel CommandBus and receives ONLY
 * status view models (AUTO-048). Every payload is validated at stage 1
 * (schema) so an unvalidated load payload can never reach — let alone
 * overwrite — live authoritative state (the WBS-004023 risk note).
 *
 * The three command types (frozen catalog codes):
 *   SAV.save      pack the current state image and atomically write slot N
 *   SAV.load      verify slot N fully (stage 3), then atomically swap the
 *                 verified image into the live state (stage 5 apply)
 *   SAV.validate  verify slot N fully and record a status — no state change
 *
 * Payload contract (frozen, exactly one field):
 *   { slot: string }  — 1..64 chars, /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
 *   The pattern forbids path separators, leading dots/dashes, spaces and
 *   control characters, so a slot name can never escape the save directory
 *   (path traversal is a schema rejection, not an IO accident).
 *
 * Failure semantics (the typed-error contract):
 *   - malformed payload        → stage-1 rejection, code R-SCHEMA-FIELD
 *                                (E-REJECT path: record the result, apply
 *                                nothing)
 *   - missing/corrupt slot file
 *     (load, validate)         → stage-3 rejection, code R-PRE-STATE
 *                                (the file is a precondition of the
 *                                command; the live state is untouched)
 *   - I/O fault while writing  → propagates (E-FAULT path: the fault
 *                                envelope discards the step; the atomic
 *                                writer guarantees the previous file on
 *                                disk survived)
 *
 * Status view model — exactly one SaveCommandStatus per ACCEPTED command,
 * recorded at apply time and read back by commandId (point lookup, never
 * iterated — LINT-DET-ORDER).
 */
import type { CommandBus, CommandHooks, CommandTypeDescriptor, ShapeCheck, StageOutcome } from "../kernel/commands/bus.ts";
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";

/** The three SAV command type codes (frozen catalog). */
export const SAVE_COMMAND_TYPES = ["SAV.save", "SAV.load", "SAV.validate"] as const;
export type SaveCommandType = (typeof SAVE_COMMAND_TYPES)[number];

/** Module-load freeze guard: the catalog is closed and duplicate-free. */
if (new Set<string>(SAVE_COMMAND_TYPES).size !== SAVE_COMMAND_TYPES.length) {
  throw new Error("E-CORRUPT: duplicate code in the frozen SAVE_COMMAND_TYPES table");
}

/** The frozen slot-name pattern (see the payload contract above). */
export const SAVE_SLOT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** The exact payload field set of all three commands. */
const PAYLOAD_FIELDS = ["slot"];

/**
 * Stage-1 payload validation, shared by all three command types. The bus
 * has already checked the payload is a plain object; here the shape is
 * validated field by field with a named field + reason for the rejection.
 */
export function validateSaveSlotPayload(payload: Readonly<Record<string, unknown>>): ShapeCheck {
  for (const key of Object.keys(payload)) {
    if (!(PAYLOAD_FIELDS as readonly string[]).includes(key)) {
      return { ok: false, field: key, reason: `unknown payload field "${key}" (the SAV payload is exactly { slot }, frozen)` };
    }
  }
  const slot = (payload as Record<string, unknown>)["slot"];
  if (slot === undefined) {
    return { ok: false, field: "slot", reason: "missing mandatory payload field \"slot\"" };
  }
  if (typeof slot !== "string") {
    return { ok: false, field: "slot", reason: `slot must be a string, got ${typeof slot}` };
  }
  if (slot.length < 1 || slot.length > 64) {
    return { ok: false, field: "slot", reason: `slot length must be 1..64, got ${slot.length}` };
  }
  if (!SAVE_SLOT_PATTERN.test(slot)) {
    return { ok: false, field: "slot", reason: "slot must match /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/ (no separators, no leading dot/dash, no spaces or control characters)" };
  }
  return { ok: true };
}

/** The outcome tag of a status view model. */
export type SaveOutcome = "saved" | "loaded" | "validated";

/**
 * The status view model the UI receives for an ACCEPTED save command
 * (AUTO-048 — status only, never live state).
 */
export interface SaveCommandStatus {
  /** The command type that produced this status. */
  readonly command: SaveCommandType;
  /** The accepted command's id (links back to its result record). */
  readonly commandId: number;
  /** The slot name the command addressed. */
  readonly slot: string;
  readonly outcome: SaveOutcome;
  /** Bytes on disk after the operation (save) / verified (load, validate). */
  readonly byteLength: number;
  /** Verified chunk count of the container. */
  readonly chunkCount: number;
  /** The container's format version. */
  readonly formatVersion: number;
  /**
   * When a migration chain ran on load, the FILE's older version
   * (null when the file was already at the supported version).
   */
  readonly migratedFrom: number | null;
}

/**
 * A fully verified slot image — produced by verifySlot (stage 3) and
 * consumed either by applyVerifiedImage (load) or straight into the
 * status record (validate). The metadata is computed once at verification
 * so the status can never disagree with what was actually checked.
 */
export interface VerifiedSlot {
  /** The verified file's byte length. */
  readonly byteLength: number;
  /** Verified chunk count of the container. */
  readonly chunkCount: number;
  /** The container's format version. */
  readonly formatVersion: number;
  /** The FILE's version when a migration chain ran (null when equal). */
  readonly migratedFrom: number | null;
  /** The verified, decompressed chunk image (opaque to this module). */
  readonly image: unknown;
}

/**
 * The host-supplied save service the three commands drive.
 */
export interface SaveCommandService {
  /**
   * Verify the slot file END TO END (header, table, every chunk, migration
   * gate) and return the verified image for the apply stage. Throws
   * CorruptInputError when the file is missing or damaged — the command
   * layer turns that into the stage-3 R-PRE-STATE rejection, so the UI
   * always receives a typed result and the live state is never touched.
   */
  verifySlot(slot: string): VerifiedSlot;
  /**
   * Pack the current state image and atomically write the slot file.
   * An I/O fault propagates (E-FAULT — the atomic writer has already
   * protected the previous file on disk).
   */
  saveSlot(slot: string): { readonly byteLength: number; readonly chunkCount: number; readonly formatVersion: number };
  /**
   * Consume a verified image: atomically swap it into the live state.
   * Runs ONLY after verifySlot succeeded for the same command, inside
   * the same pipeline run — the sink never sees a partially verified
   * image (the WBS-004023 risk note, closed).
   */
  applyVerifiedImage(slot: string, verified: VerifiedSlot): void;
}

/** Point-lookup status store of accepted save commands (never iterated). */
export interface SaveCommandStatuses {
  /** The status of one accepted command (undefined when rejected/unknown). */
  statusOf(commandId: number): SaveCommandStatus | undefined;
  /** The most recently recorded status (undefined before the first accept). */
  lastStatus(): SaveCommandStatus | undefined;
}

/** What registerSaveCommands returns (the wiring handle). */
export interface SaveCommandRegistration {
  readonly types: readonly SaveCommandType[];
  readonly statuses: SaveCommandStatuses;
}

/**
 * Register the three SAV command types on a kernel CommandBus. Duplicate
 * registration (the same type twice on one bus) rejects at the bus level
 * (E-CORRUPT — catalog codes are unique).
 *
 * Pipeline wiring per type:
 *   SAV.save      apply = service.saveSlot → "saved" status
 *   SAV.load      stage 3 = verifySlot (reject R-PRE-STATE on a missing or
 *                 corrupt file), apply = applyVerifiedImage → "loaded"
 *   SAV.validate  stage 3 = verifySlot, apply = record only → "validated"
 */
export function registerSaveCommands(bus: CommandBus, service: SaveCommandService): SaveCommandRegistration {
  const byCommandId = new Map<number, SaveCommandStatus>();
  let last: SaveCommandStatus | undefined;
  /** Verified slots between stage 3 and stage 5, keyed by command id. */
  const verified = new Map<number, VerifiedSlot>();

  const descriptor = (type: SaveCommandType): CommandTypeDescriptor => ({
    type,
    minTargets: 0,
    maxTargets: 0,
    validatePayload: validateSaveSlotPayload,
  });

  const record = (status: SaveCommandStatus): void => {
    // frozen like every view model the kernel publishes (WBS-002031 rule:
    // consumers read status, they never mutate it)
    const frozen: SaveCommandStatus = Object.freeze({ ...status });
    byCommandId.set(frozen.commandId, frozen);
    last = frozen;
  };

  /** Stage-3 verify hook (load + validate share it): full file check. */
  const verifyHook = (type: SaveCommandType) => (env: { readonly commandId: number; readonly payload: Readonly<Record<string, unknown>> }): StageOutcome => {
    const slot = env.payload["slot"] as string;
    try {
      verified.set(env.commandId, service.verifySlot(slot));
      return { kind: "pass" };
    } catch (error) {
      // ONLY the E-CORRUPT boundary class becomes a typed rejection; any
      // other error is an E-FAULT (internal bug) and MUST propagate — a
      // raw TypeError never masquerades as "the file is bad"
      // (P04-RV-8: the original catch-all downgraded real faults)
      if (!(error instanceof CorruptInputError)) {
        throw error;
      }
      return {
        kind: "reject",
        code: "R-PRE-STATE",
        explanationRef: `SAV ${type === "SAV.load" ? "load" : "validate"} refused for slot "${slot}": ${error.message}`,
      };
    }
  };

  /** Apply hook factory: save packs+writes; load/validate consume the cache. */
  const applyHook = (type: SaveCommandType) => (env: { readonly commandId: number; readonly payload: Readonly<Record<string, unknown>> }): readonly number[] => {
    const slot = env.payload["slot"] as string;
    if (type === "SAV.save") {
      // save verifies nothing — its apply is the pack+atomic-write itself;
      // an I/O fault propagates (E-FAULT, previous file already protected)
      const { byteLength, chunkCount, formatVersion } = service.saveSlot(slot);
      record({ command: type, commandId: env.commandId, slot, outcome: "saved", byteLength, chunkCount, formatVersion, migratedFrom: null });
      return [];
    }
    const checked = verified.get(env.commandId);
    if (checked === undefined) {
      // unreachable: stage 3 passed for THIS command id in THIS run
      throw new Error(`E-FAULT: SAV apply reached without a verified image for command ${env.commandId}`);
    }
    verified.delete(env.commandId);
    if (type === "SAV.load") {
      service.applyVerifiedImage(slot, checked);
      record({
        command: type,
        commandId: env.commandId,
        slot,
        outcome: "loaded",
        byteLength: checked.byteLength,
        chunkCount: checked.chunkCount,
        formatVersion: checked.formatVersion,
        migratedFrom: checked.migratedFrom,
      });
      return [];
    }
    record({
      command: type,
      commandId: env.commandId,
      slot,
      outcome: "validated",
      byteLength: checked.byteLength,
      chunkCount: checked.chunkCount,
      formatVersion: checked.formatVersion,
      migratedFrom: checked.migratedFrom,
    });
    return [];
  };

  const hooksFor = (type: SaveCommandType): CommandHooks => {
    if (type === "SAV.save") {
      return { apply: applyHook(type) };
    }
    return { preconditions: verifyHook(type), apply: applyHook(type) };
  };

  for (const type of SAVE_COMMAND_TYPES) {
    bus.registerCommandType(descriptor(type), hooksFor(type));
  }

  return {
    types: [...SAVE_COMMAND_TYPES],
    statuses: {
      statusOf: (commandId) => byCommandId.get(commandId),
      lastStatus: () => last,
    },
  };
}

/**
 * Build one SAV command envelope for the bus (the UI-side helper — a
 * convenience constructor, NOT a trusted path: the envelope still goes
 * through the bus's own stage-1 validation).
 */
export function saveCommandEnvelope(
  type: SaveCommandType,
  commandId: number,
  slot: string,
  issuedDay: number,
): {
  commandId: number;
  type: SaveCommandType;
  issuerKind: "player";
  issuerEntityId: number;
  issuedDay: number;
  scheduledDay: number;
  priority: number;
  targets: readonly number[];
  payload: Record<string, unknown>;
  causeRef: string;
} {
  if (typeof slot !== "string") {
    throw new Error(`E-CORRUPT: slot must be a string, got ${typeof slot}`);
  }
  return {
    commandId,
    type,
    issuerKind: "player",
    issuerEntityId: 0,
    issuedDay,
    scheduledDay: issuedDay,
    priority: 0,
    targets: [],
    payload: { slot },
    causeRef: "",
  };
}
