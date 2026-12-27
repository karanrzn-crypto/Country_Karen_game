/**
 * packages/sim-core/src/ai/observe/adapter.ts — the ONE observation
 * adapter between AI hooks and the world (WBS-034037, AIC#Fairness
 * contract, AUTO-040, DEC-002).
 *
 * AI country modules NEVER touch world state directly: the fairness
 * contract allows exactly TWO read paths — own-country truth (the KRN
 * owner-truth views, class-1 observer) and external facts (the KNW
 * observer-centred view API, class-2 observer). This adapter is the
 * external-facts half: it exposes the KNW view query to AI hooks as a
 * single `view` method and REFUSES everything else:
 *
 *   - the request carries EXACTLY the 4 key fields (observerId,
 *     subjectId, topicCode, asOfDay) — a strict shape, so every
 *     forbidden-field request (a `truth` flag, a `raw` handle, a store
 *     escape hatch, …) rejects with a named code at the boundary;
 *   - the result carries ONLY the frozen 4-field view contract of KNW
 *     (estimate / uncertainty / ageDays / staleness) or the L0 unknown
 *     class { known: false } — never a ground-truth accessor, never a
 *     store row, never a write path (AUTO-040: an estimate is never
 *     consumed as reality);
 *   - the adapter object itself exposes ZERO world-state handles: its
 *     only method is `view` (the surface audit in the test walks own +
 *    prototype properties and asserts nothing but the method escapes).
 *
 * Information rules (visibility, noise, delay, staleness) are ALL
 * defined in KNW — this adapter adds none of its own; it is a shape
 * guard plus pure delegation to queryKnowledgeView (the KNW public API
 * anchor, WBS-035024). Read-only by construction.
 *
 * The OWN-country truth path (class 1) is NOT routed through here: it
 * stays on the kernel's owner-truth views the player's own-country
 * screen uses (AIC#Fairness path 1) and arrives with the P24 host
 * wiring — the adapter covers the external-facts path only.
 *
 * Determinism: pure function of (store, config, request) — no clocks,
 * no randomness, no unordered-container iteration, no allocation on the
 * store (the read-only sweep hashes the store image across queries).
 */

import { queryKnowledgeView } from "../../knowledge/index.ts";
import type {
  KnowledgeConfig,
  KnowledgeStore,
  KnowledgeViewResult,
} from "../../knowledge/index.ts";

/** The observation request — EXACTLY the 4 key fields of one view query. */
export interface AiObservationRequest {
  /** The observing country (stable u32 CTY id — the KNW observer). */
  readonly observerId: number;
  /** The observed subject (stable u32 id — country / army / market …). */
  readonly subjectId: number;
  /** The topic code (the KNW topic registry index). */
  readonly topicCode: number;
  /** The game day the view is read at. */
  readonly asOfDay: number;
}

/** The named rejection codes of the observation boundary. */
export type AiObserveRejectionCode =
  | "AIC-OBSERVE-NOT-OBJECT"
  | "AIC-OBSERVE-UNKNOWN-FIELD"
  | "AIC-OBSERVE-MISSING-FIELD"
  | "AIC-OBSERVE-OBSERVER-ID"
  | "AIC-OBSERVE-SUBJECT-ID"
  | "AIC-OBSERVE-TOPIC"
  | "AIC-OBSERVE-DAY";

/** One boundary rejection — total API, never a throw for a data condition. */
export interface AiObserveRejection {
  readonly ok: false;
  readonly code: AiObserveRejectionCode;
  readonly message: string;
}

/** The accepted observation — carries ONLY the KNW view result. */
export interface AiObservationOk {
  readonly ok: true;
  readonly view: KnowledgeViewResult;
}

/** The adapter result: accepted (view contract only) or boundary-rejected. */
export type AiObservationResult = AiObservationOk | AiObserveRejection;

/** The adapter surface handed to AI hooks — ONE method, no state handles. */
export interface AiObservationAdapter {
  /**
   * The observer's view of one (subject, topic) as of one day. Takes
   * `unknown` like every boundary in the frame (the bus's schedule is
   * the precedent): hooks are foreign code, so the request is strictly
   * shape-checked here and malformed input rejects with a named code.
   */
  view(request: unknown): AiObservationResult;
}

/** The exact request field set (frozen — unknown fields reject). */
const REQUEST_FIELDS = ["observerId", "subjectId", "topicCode", "asOfDay"] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function isDay(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0x7fff_ffff;
}

/**
 * Validate one observation request — the strict shape check every hook
 * request passes first. EXACT field set (unknown fields reject with the
 * field's name in the message), all 4 fields mandatory, ids u32, day a
 * non-negative int32. Discriminates on `ok` (the adapter vocabulary).
 */
export function validateObservationRequest(request: unknown):
  | { readonly ok: true; readonly request: AiObservationRequest }
  | AiObserveRejection {
  if (!isPlainObject(request)) {
    return { ok: false, code: "AIC-OBSERVE-NOT-OBJECT", message: "observation request must be a plain object" };
  }
  for (const key of Object.keys(request)) {
    if (!(REQUEST_FIELDS as readonly string[]).includes(key)) {
      return {
        ok: false,
        code: "AIC-OBSERVE-UNKNOWN-FIELD",
        message: `unknown observation request field "${key}" (the 4-field request shape is frozen, AIC#fairness — no truth/raw/store escape hatches)`,
      };
    }
  }
  for (const key of REQUEST_FIELDS) {
    if (request[key] === undefined) {
      return { ok: false, code: "AIC-OBSERVE-MISSING-FIELD", message: `missing mandatory observation request field "${key}"` };
    }
  }
  if (!isU32(request["observerId"])) {
    return { ok: false, code: "AIC-OBSERVE-OBSERVER-ID", message: `observerId must be a u32, got ${JSON.stringify(request["observerId"])}` };
  }
  if (!isU32(request["subjectId"])) {
    return { ok: false, code: "AIC-OBSERVE-SUBJECT-ID", message: `subjectId must be a u32, got ${JSON.stringify(request["subjectId"])}` };
  }
  if (!isU32(request["topicCode"])) {
    return { ok: false, code: "AIC-OBSERVE-TOPIC", message: `topicCode must be a u32, got ${JSON.stringify(request["topicCode"])}` };
  }
  if (!isDay(request["asOfDay"])) {
    return { ok: false, code: "AIC-OBSERVE-DAY", message: `asOfDay must be a non-negative int32 game day, got ${JSON.stringify(request["asOfDay"])}` };
  }
  return {
    ok: true,
    request: {
      observerId: request["observerId"],
      subjectId: request["subjectId"],
      topicCode: request["topicCode"],
      asOfDay: request["asOfDay"],
    },
  };
}

/**
 * Create the observation adapter of one simulation (WBS-034037). The
 * host builds the adapter once with the simulation's KNW store and
 * config and hands it to the AI hooks; the store and config references
 * NEVER escape (only `view` is exposed, and it returns view data only).
 */
export function createObservationAdapter(store: KnowledgeStore, config: KnowledgeConfig): AiObservationAdapter {
  return {
    view(request: unknown): AiObservationResult {
      const checked = validateObservationRequest(request);
      if (!checked.ok) {
        return checked;
      }
      // Pure delegation to the KNW view API — the adapter adds NO
      // information rules of its own (KNW owns visibility/staleness).
      return { ok: true, view: queryKnowledgeView(store, checked.request, config) };
    },
  };
}
