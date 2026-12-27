/**
 * packages/sim-core/src/ai/commands/submit.ts — AI command submission
 * through the ONE Command Bus (WBS-034038, AIC#Fairness shortcut 5,
 * AUTO-013, KRN#command-bus, DEC-012).
 *
 * "free command" is one of the six banned shortcuts: AI hooks submit
 * EXACTLY the command types the player submits, through the SAME
 * five-stage validation pipeline (schema → authority → preconditions →
 * institutional gate → capacity scaling), with no bypass path. This
 * module is the AI-side entry: it stamps issuerKind = "AI" (the one
 * field the hook cannot set) and delegates to bus.schedule() — the
 * scheduled path the player uses (the result record itself is produced
 * by applyDue on the scheduled day; only boundary rejections return
 * immediately).
 *
 * The draft shape is strict: the 8 mandatory envelope fields plus the
 * optional causeRef, and NO issuerKind — an attempt to forge
 * issuerKind ("player"/"script") rejects with AIC-SUBMIT-ISSUER-KIND
 * before the bus is ever touched. Every other malformed value (bad ids,
 * days, targets, payload shape, unregistered type, duplicate commandId,
 * full queue) is caught by the bus's own envelope validation and
 * pipeline — identically for AI and player issuers (the paired-fixture
 * test proves the identity on 30 fixture pairs).
 *
 * Command catalogue CONTENT is domain property and excluded here (the
 * bus registers types per domain, WBS-002022 boundary); there is no
 * AI-only command type concept anywhere in the registration API.
 *
 * Determinism: pure function of (bus, draft) — no clocks, no
 * randomness, no unordered-container iteration.
 */

import type { CommandBus, ScheduleOutcome } from "../../kernel/commands/bus.ts";
import type { CommandResult } from "../../kernel/commands/results.ts";

/** The issuer kind this module stamps on every envelope (KRN field 3). */
export const AI_ISSUER_KIND = "AI" as const;

/**
 * The AI command draft — the 9 issuer-settable fields of the 10-field
 * envelope. issuerKind is NOT part of the draft: it is stamped by
 * aiSubmitCommand and cannot be forged.
 */
export interface AiCommandDraft {
  /** Stable unique command id (safe integer > 0). */
  readonly commandId: number;
  /** Command type code from the registered domain catalogue. */
  readonly type: string;
  /** The issuing country/entity (stable entity id). */
  readonly issuerEntityId: number;
  /** Day of issue (simulation day). */
  readonly issuedDay: number;
  /** Day of scheduled application (>= issuedDay). */
  readonly scheduledDay: number;
  /** Application rank inside a day (order: day, priority, id). */
  readonly priority: number;
  /** Target entity ids. */
  readonly targets: readonly number[];
  /** Type-specific payload. */
  readonly payload: Readonly<Record<string, unknown>>;
  /** Causal link into the decision chain (DEC-006, AUTO-041); "" default. */
  readonly causeRef?: string;
}

/** The named rejection codes of the draft boundary (before the bus). */
export type AiSubmitRejectionCode =
  | "AIC-SUBMIT-NOT-OBJECT"
  | "AIC-SUBMIT-UNKNOWN-FIELD"
  | "AIC-SUBMIT-MISSING-FIELD"
  | "AIC-SUBMIT-ISSUER-KIND"
  | "AIC-SUBMIT-CAUSE-REF";

/** One draft-boundary rejection. */
export interface AiSubmitDraftRejection {
  readonly ok: false;
  readonly reason: "draft";
  readonly code: AiSubmitRejectionCode;
  readonly message: string;
}

/** A bus-boundary rejection (the envelope/pipeline refused the command). */
export interface AiSubmitBusRejection {
  readonly ok: false;
  readonly reason: "bus";
  /** The bus's own result record (exactly one per command). */
  readonly result: CommandResult;
}

/** The AI submission outcome: queued, draft-rejected or bus-rejected. */
export type AiSubmitOutcome =
  | { readonly ok: true }
  | AiSubmitDraftRejection
  | AiSubmitBusRejection;

/** The exact draft field set (frozen — issuerKind rejects, unknown too). */
const DRAFT_FIELDS = [
  "commandId", "type", "issuerEntityId", "issuedDay", "scheduledDay",
  "priority", "targets", "payload", "causeRef",
] as const;

const MANDATORY_DRAFT_FIELDS = DRAFT_FIELDS.filter((f) => f !== "causeRef");

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validate one AI command draft — the strict shape check. EXACT field
 * set (unknown fields reject; an explicit issuerKind field rejects with
 * the fairness code), 8 mandatory fields, causeRef optional but must be
 * a string when present. Value-level checks stay with the bus (the
 * paired-fixture identity depends on ONE validator, not two copies).
 * Discriminates on `ok` (the submission vocabulary).
 */
export function validateAiCommandDraft(draft: unknown):
  | { readonly ok: true; readonly draft: AiCommandDraft }
  | AiSubmitDraftRejection {
  if (!isPlainObject(draft)) {
    return { ok: false, reason: "draft", code: "AIC-SUBMIT-NOT-OBJECT", message: "AI command draft must be a plain object" };
  }
  for (const key of Object.keys(draft)) {
    if (key === "issuerKind") {
      return {
        ok: false,
        reason: "draft",
        code: "AIC-SUBMIT-ISSUER-KIND",
        message: `issuerKind cannot be set by an AI hook (found ${JSON.stringify(draft[key])}) — aiSubmitCommand stamps "AI" and the issuer kind is never forgeable (AIC#fairness shortcut 5)`,
      };
    }
    if (!(DRAFT_FIELDS as readonly string[]).includes(key)) {
      return {
        ok: false,
        reason: "draft",
        code: "AIC-SUBMIT-UNKNOWN-FIELD",
        message: `unknown AI command draft field "${key}" (the 9-field draft shape is frozen)`,
      };
    }
  }
  for (const key of MANDATORY_DRAFT_FIELDS) {
    if (draft[key] === undefined) {
      return { ok: false, reason: "draft", code: "AIC-SUBMIT-MISSING-FIELD", message: `missing mandatory AI command draft field "${key}"` };
    }
  }
  if (draft["causeRef"] !== undefined && typeof draft["causeRef"] !== "string") {
    return { ok: false, reason: "draft", code: "AIC-SUBMIT-CAUSE-REF", message: `causeRef must be a string, got ${JSON.stringify(draft["causeRef"])}` };
  }
  return {
    ok: true,
    draft: {
      commandId: draft["commandId"] as number,
      type: draft["type"] as string,
      issuerEntityId: draft["issuerEntityId"] as number,
      issuedDay: draft["issuedDay"] as number,
      scheduledDay: draft["scheduledDay"] as number,
      priority: draft["priority"] as number,
      targets: draft["targets"] as readonly number[],
      payload: draft["payload"] as Readonly<Record<string, unknown>>,
      ...(draft["causeRef"] === undefined ? {} : { causeRef: draft["causeRef"] as string }),
    },
  };
}

/**
 * Submit one AI command through the ONE Command Bus (WBS-034038).
 * Takes `unknown` like every boundary in the frame (the bus's schedule
 * is the precedent): hooks are foreign code, so the draft is strictly
 * shape-checked first. Stamps issuerKind = "AI" and delegates to the
 * bus's scheduled path — the identical five-stage pipeline the
 * player's commands run. Returns { ok: true } when queued (the single
 * result record comes from applyDue on the scheduled day) or the
 * boundary rejection otherwise.
 */
export function aiSubmitCommand(bus: CommandBus, draft: unknown): AiSubmitOutcome {
  const checked = validateAiCommandDraft(draft);
  if (!checked.ok) {
    return checked;
  }
  const d = checked.draft;
  const outcome: ScheduleOutcome = bus.schedule({
    commandId: d.commandId,
    type: d.type,
    issuerKind: AI_ISSUER_KIND,
    issuerEntityId: d.issuerEntityId,
    issuedDay: d.issuedDay,
    scheduledDay: d.scheduledDay,
    priority: d.priority,
    targets: d.targets,
    payload: d.payload,
    causeRef: d.causeRef ?? "",
  });
  if (outcome.ok) {
    return { ok: true };
  }
  return { ok: false, reason: "bus", result: outcome.result };
}
