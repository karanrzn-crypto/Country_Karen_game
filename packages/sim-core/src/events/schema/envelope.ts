/**
 * packages/sim-core/src/events/schema/envelope.ts — the domain emission
 * envelope (WBS-036022, EVT#emitted-catalogue, DEC-031, AUTO-041).
 *
 * The envelope is THE delivery contract between an emitting domain and
 * EVT (the frozen EVT spec, Rules/Emitted catalogue): emitting LOGIC
 * stays with the owner domain; EVT owns the envelope and the intake.
 * EXACTLY 5 fields:
 *
 *   senderDomain  one of the closed catalogue below
 *   eventId       u32 — the event TYPE id of the catalogue row
 *   category      one of the exactly-5 record categories
 *   payloadRef    u32 — the reference to the payload in the SENDER'S OWN
 *                 store (payload content is domain-owned, never copied)
 *   emissionDay   the game day of the emission (>= 0)
 *
 * THE SENDER CATALOGUE — the domains with a SIGNED row in the frozen
 * Emitted-catalogue table: DIP, TER, POL, ELE, ORG, CTY, CLM, HHD, MKT
 * and AGR (10 domains). The WAR row stays UNSIGNED until the WAR spec
 * freezes (RV-8, freeze record clause 4) and is therefore NOT in the
 * closed table — a WAR envelope rejects with the named sender-domain
 * error, and adding WAR later is a data-catalogue change with a CHG
 * record, not a silent widening. Every catalogue domain is a member of
 * the kernel's 40-code system registry (asserted by the envelope suite;
 * the cross-check runs at module scope below).
 *
 * The envelope deliberately carries NO severity/scope/payload content:
 * those are record fields the sender owns; the intake (WBS-036026)
 * validates the envelope, allocates the ordinal and hands the pipeline
 * the normalised contract.
 *
 * Determinism: pure functions — no clock, no randomness.
 */

import { SYSTEM_CODES } from "../../kernel/schema.ts";
import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { isEventCategory, stringifyUnknown } from "./event.ts";
import type { EventCategory } from "./event.ts";

/**
 * The closed sender-domain catalogue — EXACTLY the 10 signed rows of the
 * frozen Emitted-catalogue table (WAR is pending its spec freeze).
 */
export const EMITTED_EVENT_DOMAINS = [
  "DIP",
  "TER",
  "POL",
  "ELE",
  "ORG",
  "CTY",
  "CLM",
  "HHD",
  "MKT",
  "AGR",
] as const;

export type EmittedEventDomain = (typeof EMITTED_EVENT_DOMAINS)[number];

// the catalogue cross-check: every sender domain is a registered system
// code (the 40-code registry of kernel/schema.ts) — an envelope sender
// can never name a system the kernel does not know.
const DOMAIN_SET: ReadonlySet<string> = new Set<string>(EMITTED_EVENT_DOMAINS);
for (const domain of EMITTED_EVENT_DOMAINS) {
  if (!(SYSTEM_CODES as readonly string[]).includes(domain)) {
    throw new Error(
      `EVT-ENVELOPE-CATALOGUE: the sender domain ${domain} is not a member of the kernel SYSTEM_CODES registry — the catalogue and the registry have drifted`,
    );
  }
}

const MAX_U32 = 0xffff_ffff;
const MAX_SAFE_INTEGER = 0x1f_ffff_ffff_ffff; // 2^53 - 1

/** The domain emission envelope — EXACTLY 5 fields (the frozen contract). */
export interface EventEnvelope {
  /** One of the exactly-10 signed catalogue domains. */
  readonly senderDomain: EmittedEventDomain;
  /** The event TYPE id (the catalogue row's id) — u32. */
  readonly eventId: number;
  /** One of the exactly-5 record categories. */
  readonly category: EventCategory;
  /** The payload reference in the sender's own store — u32. */
  readonly payloadRef: number;
  /** The game day of the emission (>= 0). */
  readonly emissionDay: number;
}

/** The EXACTLY-5 frozen field names of the envelope shape. */
export const EVENT_ENVELOPE_FIELDS = [
  "senderDomain",
  "eventId",
  "category",
  "payloadRef",
  "emissionDay",
] as const;

/** One named envelope validation problem (never a bare string). */
export interface EnvelopeIssue {
  readonly code:
    | "EVT-ENVELOPE-NOT-OBJECT"
    | "EVT-ENVELOPE-UNKNOWN-FIELD"
    | "EVT-ENVELOPE-MISSING-FIELD"
    | "EVT-ENVELOPE-SENDER-DOMAIN"
    | "EVT-ENVELOPE-EVENT-ID"
    | "EVT-ENVELOPE-CATEGORY"
    | "EVT-ENVELOPE-PAYLOAD-REF"
    | "EVT-ENVELOPE-EMISSION-DAY";
  readonly path: string;
  readonly message: string;
}

/** The envelope validation report — every problem is reported. */
export interface EnvelopeValidationReport {
  readonly valid: boolean;
  readonly issues: readonly EnvelopeIssue[];
}

/** Is a value one of the exactly-10 signed sender domains? */
export function isEmittedEventDomain(value: unknown): value is EmittedEventDomain {
  return typeof value === "string" && DOMAIN_SET.has(value);
}

/**
 * Validate one unknown value as an EventEnvelope. The shape check is
 * EXACT (unknown fields reject, missing fields reject — an envelope with
 * a missing sender or day NEVER partially passes), the sender domain is
 * restricted to the closed catalogue (WAR included in the rejection
 * message until its spec freezes), the category to the exactly-5 table.
 */
export function validateEventEnvelope(envelope: unknown): EnvelopeValidationReport {
  const issues: EnvelopeIssue[] = [];
  if (typeof envelope !== "object" || envelope === null || Array.isArray(envelope)) {
    issues.push({
      code: "EVT-ENVELOPE-NOT-OBJECT",
      path: "envelope",
      message: `an envelope must be a plain object with exactly ${EVENT_ENVELOPE_FIELDS.length} fields, got ${typeof envelope}`,
    });
    return { valid: false, issues };
  }
  const record = envelope as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!EVENT_ENVELOPE_FIELDS.includes(key as (typeof EVENT_ENVELOPE_FIELDS)[number])) {
      issues.push({
        code: "EVT-ENVELOPE-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the envelope shape is frozen to exactly ${EVENT_ENVELOPE_FIELDS.join(", ")}`,
      });
    }
  }
  for (const field of EVENT_ENVELOPE_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "EVT-ENVELOPE-MISSING-FIELD",
        path: field,
        message: `mandatory envelope field "${field}" is missing (exactly ${EVENT_ENVELOPE_FIELDS.length} fields)`,
      });
    }
  }
  if (record.senderDomain !== undefined && !isEmittedEventDomain(record.senderDomain)) {
    issues.push({
      code: "EVT-ENVELOPE-SENDER-DOMAIN",
      path: "senderDomain",
      message: `unknown sender domain ${stringifyUnknown(record.senderDomain)} — the closed catalogue is exactly the 10 signed rows (${EMITTED_EVENT_DOMAINS.join(", ")}); WAR stays out until its spec freezes (RV-8 clause 4)`,
    });
  }
  if (
    record.eventId !== undefined &&
    (typeof record.eventId !== "number" || !Number.isInteger(record.eventId) || record.eventId < 0 || record.eventId > MAX_U32)
  ) {
    issues.push({
      code: "EVT-ENVELOPE-EVENT-ID",
      path: "eventId",
      message: `the event type id must be a u32, got ${String(record.eventId)}`,
    });
  }
  if (record.category !== undefined && !isEventCategory(record.category)) {
    issues.push({
      code: "EVT-ENVELOPE-CATEGORY",
      path: "category",
      message: `unknown category ${stringifyUnknown(record.category)} — the envelope carries one of the exactly-5 record categories`,
    });
  }
  if (
    record.payloadRef !== undefined &&
    (typeof record.payloadRef !== "number" || !Number.isInteger(record.payloadRef) || record.payloadRef < 0 || record.payloadRef > MAX_U32)
  ) {
    issues.push({
      code: "EVT-ENVELOPE-PAYLOAD-REF",
      path: "payloadRef",
      message: `the payload reference must be a u32 into the sender's own store, got ${String(record.payloadRef)}`,
    });
  }
  if (
    record.emissionDay !== undefined &&
    (typeof record.emissionDay !== "number" || !Number.isInteger(record.emissionDay) || record.emissionDay < 0 || record.emissionDay > MAX_SAFE_INTEGER)
  ) {
    issues.push({
      code: "EVT-ENVELOPE-EMISSION-DAY",
      path: "emissionDay",
      message: `the emission day must be an integer game day in [0, 2^53-1], got ${String(record.emissionDay)}`,
    });
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Assert one envelope — throws the FIRST named issue as a typed boundary
 * error (E-CORRUPT class); the intake maps the same codes onto its
 * rejection records (WBS-036026).
 */
export function assertEventEnvelope(envelope: EventEnvelope | unknown): EventEnvelope {
  const report = validateEventEnvelope(envelope);
  if (!report.valid) {
    const first = report.issues[0] as EnvelopeIssue;
    throw new CorruptInputError(
      first.code,
      `event envelope rejected (${first.code} at ${first.path}): ${first.message}${report.issues.length > 1 ? ` — plus ${report.issues.length - 1} more issue(s)` : ""}`,
    );
  }
  return envelope as EventEnvelope;
}
