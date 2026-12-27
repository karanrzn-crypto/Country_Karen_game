/**
 * packages/sim-core/src/events/api/intake.ts — the domain event intake
 * with envelope validation (WBS-036026, EVT#inputs, DEC-031, AUTO-041).
 *
 * THE ONE door emitted events come through: a domain hands in an
 * envelope, the intake validates it against the frozen 5-field contract
 * (WBS-036022 — sender domain restricted to the signed catalogue,
 * category restricted to the exactly-5 table), allocates the record's
 * ordinal from the run's deterministic allocator (WBS-036028) and hands
 * the normalised envelope + the ordinal back to the pipeline. The
 * record's own fields (severity, scope, payload, ...) stay with the
 * emitting domain's emission step — the P25 tick integration wires the
 * record building and the archive append; this module owns the CONTRACT
 * boundary, exactly per the task boundary ("emitting logic stays in the
 * sending domain").
 *
 * ZERO SILENT DROPS, by construction: intake() is a TOTAL function over
 * unknown input — every call returns either an acceptance (with the
 * allocated ordinal and the normalised envelope) or a rejection with a
 * NAMED reason code, and every rejection is RECORDED in the intake's
 * append-only rejection ledger (the EVT spec's failure case 1 — the
 * report lives with the diagnostics evidence; the host mirrors the
 * ledger into the KRN diagnostics log when it wires the pipeline).
 * accepted + rejected always equals the number of calls — the suite
 * asserts the identity.
 *
 * Unknown categories reject with EVT-INTAKE-CATEGORY (the acceptance's
 * "rejects unknown categories" — an envelope naming a category outside
 * the exactly-5 table never becomes an event).
 *
 * Determinism: pure functions over the allocator — no clock, no
 * randomness, no unordered container iteration.
 */

import { validateEventEnvelope } from "../schema/envelope.ts";
import type { EventEnvelope } from "../schema/envelope.ts";
import { EMITTED_EVENT_DOMAINS } from "../schema/envelope.ts";
import type { EventSeqAllocator } from "../ids/alloc.ts";

/** The named rejection codes of the intake boundary. */
export type EventIntakeRejectionCode =
  | "EVT-INTAKE-NOT-OBJECT"
  | "EVT-INTAKE-UNKNOWN-FIELD"
  | "EVT-INTAKE-MISSING-FIELD"
  | "EVT-INTAKE-SENDER-DOMAIN"
  | "EVT-INTAKE-CATEGORY"
  | "EVT-INTAKE-EVENT-ID"
  | "EVT-INTAKE-PAYLOAD-REF"
  | "EVT-INTAKE-EMISSION-DAY"
  | "EVT-INTAKE-ALLOCATOR";

/** The acceptance: the allocated ordinal + the normalised envelope. */
export interface EventIntakeAccepted {
  readonly accepted: true;
  /** The record ordinal allocated for this emission (deterministic). */
  readonly seq: bigint;
  /** The validated 5-field envelope (frozen shape, normalised types). */
  readonly envelope: EventEnvelope;
}

/** The rejection: a named reason code + the human-readable evidence. */
export interface EventIntakeRejected {
  readonly accepted: false;
  readonly code: EventIntakeRejectionCode;
  readonly message: string;
}

export type EventIntakeResult = EventIntakeAccepted | EventIntakeRejected;

/** One recorded rejection — the append-only ledger entry. */
export interface EventIntakeRejectionRecord {
  /** The rejection code (the ledger's classification key). */
  readonly code: EventIntakeRejectionCode;
  /** The evidence message. */
  readonly message: string;
  /** The sender domain when the envelope carried a readable one
   * (best-effort extraction — never throws on garbage input). */
  readonly senderDomain: string | undefined;
  /** The envelope's event type id when readable. */
  readonly eventId: number | undefined;
}

/** Maps a schema issue code onto the intake's rejection code (1:1). */
function rejectionCodeOf(issueCode: string): EventIntakeRejectionCode {
  switch (issueCode) {
    case "EVT-ENVELOPE-NOT-OBJECT":
      return "EVT-INTAKE-NOT-OBJECT";
    case "EVT-ENVELOPE-UNKNOWN-FIELD":
      return "EVT-INTAKE-UNKNOWN-FIELD";
    case "EVT-ENVELOPE-MISSING-FIELD":
      return "EVT-INTAKE-MISSING-FIELD";
    case "EVT-ENVELOPE-SENDER-DOMAIN":
      return "EVT-INTAKE-SENDER-DOMAIN";
    case "EVT-ENVELOPE-CATEGORY":
      return "EVT-INTAKE-CATEGORY";
    case "EVT-ENVELOPE-EVENT-ID":
      return "EVT-INTAKE-EVENT-ID";
    case "EVT-ENVELOPE-PAYLOAD-REF":
      return "EVT-INTAKE-PAYLOAD-REF";
    case "EVT-ENVELOPE-EMISSION-DAY":
      return "EVT-INTAKE-EMISSION-DAY";
    default:
      return "EVT-INTAKE-NOT-OBJECT";
  }
}

/** Best-effort summary of a rejected envelope (never throws). */
function summarise(envelope: unknown): Pick<EventIntakeRejectionRecord, "senderDomain" | "eventId"> {
  if (typeof envelope !== "object" || envelope === null || Array.isArray(envelope)) {
    return { senderDomain: undefined, eventId: undefined };
  }
  const record = envelope as Record<string, unknown>;
  const senderDomain =
    typeof record.senderDomain === "string" && (EMITTED_EVENT_DOMAINS as readonly string[]).includes(record.senderDomain)
      ? record.senderDomain
      : typeof record.senderDomain === "string"
        ? record.senderDomain
        : undefined;
  const eventId = typeof record.eventId === "number" && Number.isInteger(record.eventId) ? record.eventId : undefined;
  return { senderDomain, eventId };
}

/**
 * The domain event intake of one run — holds the run's ordinal allocator
 * and the append-only rejection ledger. One instance per simulation;
 * deterministic given the allocator and the intake sequence.
 */
export class DomainEventIntake {
  private readonly allocator: EventSeqAllocator;
  private readonly rejections: EventIntakeRejectionRecord[] = [];
  private acceptedCount = 0;

  constructor(allocator: EventSeqAllocator) {
    this.allocator = allocator;
  }

  /** Ordinals handed to accepted envelopes so far. */
  get accepted(): number {
    return this.acceptedCount;
  }

  /** Rejections recorded so far (0 silent drops — every one is here). */
  get rejected(): number {
    return this.rejections.length;
  }

  /** The append-only rejection ledger, oldest first (READ-ONLY). */
  rejectionLog(): readonly EventIntakeRejectionRecord[] {
    return this.rejections;
  }

  /**
   * Intake ONE envelope. Total over unknown input: either the accepted
   * result (ordinal + normalised envelope) or a named, recorded
   * rejection — nothing is dropped silently and nothing throws for a
   * data problem (an allocator contract breach — impossible for a u64
   * counter in practice — maps onto EVT-INTAKE-ALLOCATOR).
   */
  intake(envelope: unknown): EventIntakeResult {
    const report = validateEventEnvelope(envelope);
    if (!report.valid) {
      const first = report.issues[0] as { code: string; message: string };
      const code = rejectionCodeOf(first.code);
      const summary = summarise(envelope);
      this.rejections.push(Object.freeze({ code, message: first.message, ...summary }));
      return { accepted: false, code, message: first.message };
    }
    const typed = envelope as EventEnvelope;
    let seq: bigint;
    try {
      seq = this.allocator.allocate();
    } catch (error) {
      const message = `the ordinal allocator refused the emission: ${error instanceof Error ? error.message : String(error)}`;
      this.rejections.push(Object.freeze({ code: "EVT-INTAKE-ALLOCATOR", message, senderDomain: typed.senderDomain, eventId: typed.eventId }));
      return { accepted: false, code: "EVT-INTAKE-ALLOCATOR", message };
    }
    this.acceptedCount += 1;
    return {
      accepted: true,
      seq,
      envelope: Object.freeze({
        senderDomain: typed.senderDomain,
        eventId: typed.eventId,
        category: typed.category,
        payloadRef: typed.payloadRef,
        emissionDay: typed.emissionDay,
      }),
    };
  }
}
