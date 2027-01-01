/**
 * packages/ui/src/commands/client.ts — the Command Bus client on the UI
 * side (WBS-038046, UIX#Data-flow rule 2, AUTO-048/AUTO-046,
 * KRN#command-bus).
 *
 * THE RULE (the spec's own words): "the UI NEVER writes authoritative
 * state — the only path toward the core is the command packet"; the client
 * "validates only the MESSAGE SHAPE with the command type descriptor;
 * semantic validation (authority, preconditions, institutional gate,
 * capacity) is owned by KRN and the domains, and every command gets
 * EXACTLY ONE result record (executed/amended/delayed/rejected + code)".
 *
 * STRUCTURAL MIRROR, NEVER AN IMPORT (the WBS-038043 precedent): the
 * envelope below mirrors sim-core's CommandEnvelope field-for-field —
 * the 10 spec fields of the KRN#command-bus envelope table — and the
 * result mirrors CommandResult. The messages cross the Worker boundary
 * as structured clones; importing kernel types across that boundary is
 * forbidden (boundary matrix: ui -> sim-core does not exist). The mirror
 * is locked by the tests field-by-field.
 *
 * THE REGISTRY: every command TYPE the UI may submit needs a typed schema
 * (the acceptance's own line: "100% of registry command types have typed
 * schemas") — a target-count bound plus a CLOSED payload descriptor
 * (field name -> kind; unknown payload fields are refused). The command
 * CATALOG itself is owned by the domains (KRN#command-bus: "the specific
 * catalog of each domain's commands is outside that spec") — this client
 * takes the registry as injected data and validates its completeness at
 * construction.
 *
 * THE LIFECYCLE: submit(draft) validates the shape (the KRN stage-1
 * mirror: envelope fields + the type's own payload descriptor), assigns
 * the commandId (u64 unique ascending, owned HERE — the Worker echoes it
 * back), sends `{ kind: "command", command }` on the injected channel and
 * returns a promise for the ONE result. onResult(message) intakes a
 * result: malformed payloads are typed refusals, a result for an unknown
 * commandId is refused, and a SECOND result for the same commandId is
 * refused (exactly one result per command — the task's own line).
 *
 * FAILURE DISCIPLINE (CS-09): every rejection is a typed
 * CommandClientRefusal (UIX-CMD-*) and submission is ATOMIC — a refused
 * draft sends NOTHING on the channel (a malformed message is blocked
 * before the wire, which is what the 100-fuzz-case lock asserts) and
 * consumes no commandId.
 *
 * DETERMINISM: commandIds are a plain ascending counter; no clock, no
 * randomness; the sent envelope is deep-frozen (the payload object and
 * the targets array are frozen — the message is read-only from here on).
 */

/** The typed refusal (CS-09) — every rejection carries a stable code. */
export type CommandClientRefusalCode =
  | "UIX-CMD-REGISTRY" // a registry entry without a full typed schema
  | "UIX-CMD-TYPE" // the draft's command type is not in the registry
  | "UIX-CMD-FIELD" // an envelope field violates the 10-field packet shape
  | "UIX-CMD-PAYLOAD" // the payload violates the type's descriptor
  | "UIX-CMD-RESULT" // a malformed result message
  | "UIX-CMD-UNKNOWN-RESULT" // a result for a command this client never sent
  | "UIX-CMD-DOUBLE-RESULT"; // a second result for one command (forbidden)

export class CommandClientRefusal extends Error {
  readonly code: CommandClientRefusalCode;
  constructor(code: CommandClientRefusalCode, message: string) {
    super(message);
    this.name = "CommandClientRefusal";
    this.code = code;
  }
}

// -------------------------------------------------- the envelope mirror

/** The issuer kinds (KRN#command-bus envelope field 3). */
export const ISSUER_KINDS = ["player", "AI", "script"] as const;
export type IssuerKind = (typeof ISSUER_KINDS)[number];

/**
 * The 10-field command envelope — the structural mirror of the kernel's
 * packet (KRN#command-bus envelope table; field-for-field identical, no
 * kernel import). commandId is assigned by the client, not the caller.
 */
export interface CommandDraft {
  /** Command type code (must be registered with a typed schema). */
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
  /** Target entity ids (shape checked here, meaning by KRN stages 2/3). */
  readonly targets: readonly number[];
  /** Type-specific payload (validated against the type's descriptor). */
  readonly payload: Readonly<Record<string, unknown>>;
  /** Causal link to the decision chain (DEC-006, AUTO-041) — "" allowed. */
  readonly causeRef?: string;
}

/** The frozen envelope the client sends (all 10 fields, commandId owned here). */
export interface CommandEnvelope {
  readonly commandId: number;
  readonly type: string;
  readonly issuerKind: IssuerKind;
  readonly issuerEntityId: number;
  readonly issuedDay: number;
  readonly scheduledDay: number;
  readonly priority: number;
  readonly targets: readonly number[];
  readonly payload: Readonly<Record<string, unknown>>;
  readonly causeRef: string;
}

// -------------------------------------------------- the result mirror

/** Result statuses (KRN#command-bus rule 1 — exactly one per command). */
export const COMMAND_STATUSES = ["executed", "amended", "delayed", "rejected"] as const;
export type CommandStatus = (typeof COMMAND_STATUSES)[number];

/** The one result record per command (the CommandResult mirror). */
export interface CommandResult {
  readonly commandId: number;
  readonly status: CommandStatus;
  /** The deciding stage (1..5; null for queue-level outcomes). */
  readonly stage: number | null;
  /** Outcome code (closed enum on the kernel side; passed through here). */
  readonly code: string | null;
  /** Capacity scaling factor in [0,1] (1 when stage 5 did not scale). */
  readonly effectiveness: number;
  /** Causal/explanation reference — "" when none. */
  readonly explanationRef: string;
  /** Event ids for accepted results (executed/amended) — empty otherwise. */
  readonly eventIds: readonly number[];
  /** The new scheduledDay of a delayed command (null otherwise). */
  readonly rescheduledDay: number | null;
}

// -------------------------------------------------- the typed schemas

/** One payload field's descriptor kind (the closed descriptor language). */
export type PayloadFieldKind =
  | "string" // a string (maxLength bound optional)
  | "integer" // an integer (min/max bounds optional)
  | "number" // a finite number (min/max bounds optional)
  | "boolean" // true or false
  | "entity-id" // a non-negative integer entity id
  | "string-array"; // an array of strings (maxItems bound optional)

/** One payload field's descriptor. */
export interface PayloadFieldDescriptor {
  readonly kind: PayloadFieldKind;
  /** Required fields must be present; optional fields may be undefined. */
  readonly required: boolean;
  readonly maxLength?: number;
  readonly min?: number;
  readonly max?: number;
  readonly maxItems?: number;
}

/** A command type's typed schema (the registry entry). */
export interface UiCommandTypeSchema {
  /** The command type code this schema registers. */
  readonly type: string;
  /** Target-count bounds for this command type (stage-1 shape). */
  readonly minTargets: number;
  readonly maxTargets: number;
  /** The CLOSED payload descriptor (unknown fields are refused). */
  readonly payload: Readonly<Record<string, PayloadFieldDescriptor>>;
}

/** The Worker message port (structural; postMessage only). */
export interface CommandChannel {
  postMessage(message: unknown): void;
}

/** The command message the client sends (frozen shape). */
export interface CommandMessage {
  readonly kind: "command";
  readonly command: CommandEnvelope;
}

// -------------------------------------------------- validation internals

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const TYPE_RE = /^[A-Za-z][A-Za-z0-9_.:/-]{0,63}$/;

function validateRegistryEntry(entry: UiCommandTypeSchema): void {
  if (!isPlainObject(entry)) {
    throw new CommandClientRefusal("UIX-CMD-REGISTRY", "a registry entry must be a plain object");
  }
  if (typeof entry.type !== "string" || !TYPE_RE.test(entry.type)) {
    throw new CommandClientRefusal(
      "UIX-CMD-REGISTRY",
      `registry entry type must match ${TYPE_RE.toString()}, got ${JSON.stringify(entry.type)}`,
    );
  }
  if (
    typeof entry.minTargets !== "number" ||
    typeof entry.maxTargets !== "number" ||
    !Number.isInteger(entry.minTargets) ||
    !Number.isInteger(entry.maxTargets) ||
    entry.minTargets < 0 ||
    entry.maxTargets < entry.minTargets
  ) {
    throw new CommandClientRefusal(
      "UIX-CMD-REGISTRY",
      `registry entry "${entry.type}" needs integer target bounds with 0 <= min <= max`,
    );
  }
  if (!isPlainObject(entry.payload)) {
    throw new CommandClientRefusal(
      "UIX-CMD-REGISTRY",
      `registry entry "${entry.type}" needs a payload descriptor object (100% of registry command types have typed schemas)`,
    );
  }
  for (const [field, descriptor] of Object.entries(entry.payload)) {
    if (!isPlainObject(descriptor)) {
      throw new CommandClientRefusal(
        "UIX-CMD-REGISTRY",
        `registry entry "${entry.type}" field "${field}" needs a descriptor object`,
      );
    }
    const kind = descriptor["kind"];
    const kinds: readonly string[] = ["string", "integer", "number", "boolean", "entity-id", "string-array"];
    if (typeof kind !== "string" || !kinds.includes(kind)) {
      throw new CommandClientRefusal(
        "UIX-CMD-REGISTRY",
        `registry entry "${entry.type}" field "${field}" has an unknown descriptor kind ${JSON.stringify(kind)}`,
      );
    }
    if (typeof descriptor["required"] !== "boolean") {
      throw new CommandClientRefusal(
        "UIX-CMD-REGISTRY",
        `registry entry "${entry.type}" field "${field}" needs a boolean required flag`,
      );
    }
  }
}

function checkPayload(
  type: string,
  schema: UiCommandTypeSchema,
  payload: unknown,
): asserts payload is Record<string, unknown> {
  if (!isPlainObject(payload)) {
    throw new CommandClientRefusal("UIX-CMD-PAYLOAD", `payload of "${type}" must be a plain object`);
  }
  for (const key of Object.keys(payload)) {
    if (!(key in schema.payload)) {
      throw new CommandClientRefusal(
        "UIX-CMD-PAYLOAD",
        `payload of "${type}" has an unknown field "${key}" (the descriptor is closed)`,
      );
    }
  }
  for (const [field, descriptor] of Object.entries(schema.payload)) {
    const value = payload[field];
    if (value === undefined) {
      if (descriptor.required) {
        throw new CommandClientRefusal(
          "UIX-CMD-PAYLOAD",
          `payload of "${type}" is missing the required field "${field}"`,
        );
      }
      continue;
    }
    switch (descriptor.kind) {
      case "string": {
        if (typeof value !== "string") {
          throw badKind(type, field, "a string");
        }
        if (descriptor.maxLength !== undefined && value.length > descriptor.maxLength) {
          throw new CommandClientRefusal(
            "UIX-CMD-PAYLOAD",
            `payload of "${type}" field "${field}" exceeds maxLength ${descriptor.maxLength}`,
          );
        }
        break;
      }
      case "integer":
      case "entity-id": {
        if (typeof value !== "number" || !Number.isInteger(value)) {
          throw badKind(type, field, "an integer");
        }
        if (descriptor.kind === "entity-id" && value < 0) {
          throw badKind(type, field, "a non-negative entity id");
        }
        if (descriptor.min !== undefined && value < descriptor.min) {
          throw new CommandClientRefusal(
            "UIX-CMD-PAYLOAD",
            `payload of "${type}" field "${field}" is below min ${descriptor.min}`,
          );
        }
        if (descriptor.max !== undefined && value > descriptor.max) {
          throw new CommandClientRefusal(
            "UIX-CMD-PAYLOAD",
            `payload of "${type}" field "${field}" is above max ${descriptor.max}`,
          );
        }
        break;
      }
      case "number": {
        if (typeof value !== "number" || !Number.isFinite(value)) {
          throw badKind(type, field, "a finite number");
        }
        if (descriptor.min !== undefined && value < descriptor.min) {
          throw new CommandClientRefusal(
            "UIX-CMD-PAYLOAD",
            `payload of "${type}" field "${field}" is below min ${descriptor.min}`,
          );
        }
        if (descriptor.max !== undefined && value > descriptor.max) {
          throw new CommandClientRefusal(
            "UIX-CMD-PAYLOAD",
            `payload of "${type}" field "${field}" is above max ${descriptor.max}`,
          );
        }
        break;
      }
      case "boolean": {
        if (typeof value !== "boolean") {
          throw badKind(type, field, "a boolean");
        }
        break;
      }
      case "string-array": {
        if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
          throw badKind(type, field, "an array of strings");
        }
        if (descriptor.maxItems !== undefined && value.length > descriptor.maxItems) {
          throw new CommandClientRefusal(
            "UIX-CMD-PAYLOAD",
            `payload of "${type}" field "${field}" exceeds maxItems ${descriptor.maxItems}`,
          );
        }
        break;
      }
    }
  }
}

function badKind(type: string, field: string, expected: string): CommandClientRefusal {
  return new CommandClientRefusal(
    "UIX-CMD-PAYLOAD",
    `payload of "${type}" field "${field}" must be ${expected}`,
  );
}

function checkEnvelopeFields(draft: CommandDraft): void {
  if (typeof draft.issuerKind !== "string" || !(ISSUER_KINDS as readonly string[]).includes(draft.issuerKind)) {
    throw new CommandClientRefusal(
      "UIX-CMD-FIELD",
      `issuerKind must be one of ${ISSUER_KINDS.join(" | ")}, got ${JSON.stringify(draft.issuerKind)}`,
    );
  }
  if (
    typeof draft.issuerEntityId !== "number" ||
    !Number.isInteger(draft.issuerEntityId) ||
    draft.issuerEntityId < 0
  ) {
    throw new CommandClientRefusal(
      "UIX-CMD-FIELD",
      `issuerEntityId must be a non-negative integer, got ${JSON.stringify(draft.issuerEntityId)}`,
    );
  }
  if (typeof draft.issuedDay !== "number" || !Number.isInteger(draft.issuedDay) || draft.issuedDay < 0) {
    throw new CommandClientRefusal(
      "UIX-CMD-FIELD",
      `issuedDay must be a non-negative integer, got ${JSON.stringify(draft.issuedDay)}`,
    );
  }
  if (
    typeof draft.scheduledDay !== "number" ||
    !Number.isInteger(draft.scheduledDay) ||
    draft.scheduledDay < 0
  ) {
    throw new CommandClientRefusal(
      "UIX-CMD-FIELD",
      `scheduledDay must be a non-negative integer, got ${JSON.stringify(draft.scheduledDay)}`,
    );
  }
  if (draft.scheduledDay < draft.issuedDay) {
    throw new CommandClientRefusal(
      "UIX-CMD-FIELD",
      `scheduledDay (${String(draft.scheduledDay)}) cannot precede issuedDay (${String(draft.issuedDay)})`,
    );
  }
  if (typeof draft.priority !== "number" || !Number.isInteger(draft.priority)) {
    throw new CommandClientRefusal(
      "UIX-CMD-FIELD",
      `priority must be an integer, got ${JSON.stringify(draft.priority)}`,
    );
  }
  if (
    !Array.isArray(draft.targets) ||
    draft.targets.some((t) => typeof t !== "number" || !Number.isInteger(t) || t < 0)
  ) {
    throw new CommandClientRefusal("UIX-CMD-FIELD", "targets must be an array of non-negative integer entity ids");
  }
  const causeRef = draft.causeRef ?? "";
  if (typeof causeRef !== "string") {
    throw new CommandClientRefusal("UIX-CMD-FIELD", `causeRef must be a string, got ${JSON.stringify(draft.causeRef)}`);
  }
}

// -------------------------------------------------- result intake

function checkResultShape(message: unknown): CommandResult {
  if (!isPlainObject(message)) {
    throw new CommandClientRefusal("UIX-CMD-RESULT", "a result message must be a plain object");
  }
  const commandId = message["commandId"];
  if (typeof commandId !== "number" || !Number.isInteger(commandId) || commandId < 1) {
    throw new CommandClientRefusal("UIX-CMD-RESULT", `result.commandId must be a positive integer, got ${JSON.stringify(commandId)}`);
  }
  const status = message["status"];
  if (typeof status !== "string" || !(COMMAND_STATUSES as readonly string[]).includes(status)) {
    throw new CommandClientRefusal(
      "UIX-CMD-RESULT",
      `result.status must be one of ${COMMAND_STATUSES.join(" | ")}, got ${JSON.stringify(status)}`,
    );
  }
  const stage = message["stage"];
  if (stage !== null && (typeof stage !== "number" || !Number.isInteger(stage) || stage < 1 || stage > 5)) {
    throw new CommandClientRefusal("UIX-CMD-RESULT", `result.stage must be an integer 1..5 or null, got ${JSON.stringify(stage)}`);
  }
  if (status === "rejected" && stage === null) {
    throw new CommandClientRefusal(
      "UIX-CMD-RESULT",
      "a rejected result always carries its failing stage (null is queue-level only — WBS-002023)",
    );
  }
  const code = message["code"] ?? null;
  if (code !== null && typeof code !== "string") {
    throw new CommandClientRefusal("UIX-CMD-RESULT", `result.code must be a string or null, got ${JSON.stringify(code)}`);
  }
  const effectiveness = message["effectiveness"];
  if (
    typeof effectiveness !== "number" ||
    !Number.isFinite(effectiveness) ||
    effectiveness < 0 ||
    effectiveness > 1
  ) {
    throw new CommandClientRefusal(
      "UIX-CMD-RESULT",
      `result.effectiveness must be a finite number in [0,1], got ${JSON.stringify(effectiveness)}`,
    );
  }
  const explanationRef = message["explanationRef"] ?? "";
  if (typeof explanationRef !== "string") {
    throw new CommandClientRefusal(
      "UIX-CMD-RESULT",
      `result.explanationRef must be a string, got ${JSON.stringify(message["explanationRef"])}`,
    );
  }
  const eventIds = message["eventIds"] ?? [];
  if (!Array.isArray(eventIds) || eventIds.some((id) => typeof id !== "number" || !Number.isInteger(id) || id < 1)) {
    throw new CommandClientRefusal("UIX-CMD-RESULT", "result.eventIds must be an array of positive integers");
  }
  const rescheduledDay = message["rescheduledDay"] ?? null;
  if (
    rescheduledDay !== null &&
    (typeof rescheduledDay !== "number" || !Number.isInteger(rescheduledDay) || rescheduledDay < 0)
  ) {
    throw new CommandClientRefusal(
      "UIX-CMD-RESULT",
      `result.rescheduledDay must be a non-negative integer or null, got ${JSON.stringify(rescheduledDay)}`,
    );
  }
  if (status === "delayed" && rescheduledDay === null) {
    throw new CommandClientRefusal("UIX-CMD-RESULT", "a delayed result always carries rescheduledDay");
  }
  return Object.freeze({
    commandId,
    status: status as CommandStatus,
    stage: stage as number | null,
    code: code as string | null,
    effectiveness,
    explanationRef,
    eventIds: Object.freeze([...eventIds]) as readonly number[],
    rescheduledDay: rescheduledDay as number | null,
  });
}

// -------------------------------------------------- the client

/** The client handle. */
export interface CommandBusClient {
  /**
   * Submit a command draft. Validates the shape (envelope + the type's
   * descriptor), assigns the commandId, sends the frozen envelope and
   * returns the promise of the ONE result. A refused draft sends nothing
   * and consumes no commandId.
   */
  submit(draft: CommandDraft): Promise<CommandResult>;
  /** Intake a result message from the Worker (exactly one per command). */
  onResult(message: unknown): CommandResult;
  /** Diagnostics: how many commands this client has sent. */
  readonly sentCount: number;
}

/**
 * Create the Command Bus client. The registry must give EVERY command
 * type a full typed schema (the acceptance's own line) — otherwise the
 * construction refuses with UIX-CMD-REGISTRY and returns no client.
 */
export function createCommandBusClient(
  registry: readonly UiCommandTypeSchema[],
  channel: CommandChannel,
): CommandBusClient {
  if (!Array.isArray(registry)) {
    throw new CommandClientRefusal("UIX-CMD-REGISTRY", "the registry must be an array of typed schemas");
  }
  if (typeof channel !== "object" || channel === null || typeof channel.postMessage !== "function") {
    throw new CommandClientRefusal("UIX-CMD-REGISTRY", "the command client needs a channel with postMessage(message)");
  }
  const byType = new Map<string, UiCommandTypeSchema>();
  for (const entry of registry) {
    validateRegistryEntry(entry);
    if (byType.has(entry.type)) {
      throw new CommandClientRefusal("UIX-CMD-REGISTRY", `duplicate registry entry for type "${entry.type}"`);
    }
    byType.set(entry.type, entry);
  }
  const schemaCount = byType.size;

  let nextCommandId = 1;
  let sentCount = 0;
  const pending = new Map<number, (result: CommandResult) => void>();
  const settled = new Set<number>();

  return {
    get sentCount() {
      return sentCount;
    },

    submit(draft: CommandDraft): Promise<CommandResult> {
      if (!isPlainObject(draft)) {
        throw new CommandClientRefusal("UIX-CMD-FIELD", "a command draft must be a plain object");
      }
      if (typeof draft.type !== "string" || !TYPE_RE.test(draft.type)) {
        throw new CommandClientRefusal(
          "UIX-CMD-TYPE",
          `command type must match ${TYPE_RE.toString()}, got ${JSON.stringify(draft.type)}`,
        );
      }
      const schema = byType.get(draft.type);
      if (schema === undefined) {
        throw new CommandClientRefusal(
          "UIX-CMD-TYPE",
          `command type "${draft.type}" is not in the registry (${schemaCount} typed schemas registered)`,
        );
      }
      checkEnvelopeFields(draft);
      checkPayload(draft.type, schema, draft.payload);
      if (draft.targets.length < schema.minTargets || draft.targets.length > schema.maxTargets) {
        throw new CommandClientRefusal(
          "UIX-CMD-FIELD",
          `"${draft.type}" takes ${schema.minTargets}..${schema.maxTargets} targets, got ${draft.targets.length}`,
        );
      }

      const commandId = nextCommandId;
      nextCommandId += 1;
      const envelope: CommandEnvelope = Object.freeze({
        commandId,
        type: draft.type,
        issuerKind: draft.issuerKind,
        issuerEntityId: draft.issuerEntityId,
        issuedDay: draft.issuedDay,
        scheduledDay: draft.scheduledDay,
        priority: draft.priority,
        targets: Object.freeze([...draft.targets]),
        payload: Object.freeze({ ...draft.payload }),
        causeRef: draft.causeRef ?? "",
      });
      const message: CommandMessage = Object.freeze({ kind: "command", command: envelope });
      channel.postMessage(message);
      sentCount += 1;

      return new Promise<CommandResult>((resolve) => {
        pending.set(commandId, resolve);
      });
    },

    onResult(message: unknown): CommandResult {
      const result = checkResultShape(message);
      const resolver = pending.get(result.commandId);
      if (resolver === undefined) {
        if (settled.has(result.commandId)) {
          throw new CommandClientRefusal(
            "UIX-CMD-DOUBLE-RESULT",
            `command ${String(result.commandId)} already received its one result (exactly one per command)`,
          );
        }
        throw new CommandClientRefusal(
          "UIX-CMD-UNKNOWN-RESULT",
          `result for command ${String(result.commandId)} — this client never sent it`,
        );
      }
      pending.delete(result.commandId);
      settled.add(result.commandId);
      resolver(result);
      return result;
    },
  };
}
