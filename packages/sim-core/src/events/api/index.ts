/**
 * packages/sim-core/src/events/api/index.ts — the STABLE PUBLIC API
 * anchor of the event engine (WBS-036030, AUTO-048).
 *
 * This module is the ONE surface every consumer outside EVT uses to
 * publish and read events:
 *   - emitting domains push envelopes through the intake (WBS-036026);
 *   - subscribers (the news/notification pipeline, the AIC reactive
 *     layer) route through the event bus (WBS-036025);
 *   - UIX and the AI read feeds through the observer filter (WBS-036027).
 *
 * Versioning: EVT_API_VERSION stamps the surface; a caller that needs a
 * different version is a compile-time break, never a silent
 * reinterpretation (mirrors the kernel/save/knowledge/AIC anchors).
 *
 * THE THREE PUBLIC GROUPS (the anchor's acceptance — exactly 3):
 *   1. INTAKE    the domain emission contract (envelope validation,
 *                ordinal allocation, the zero-silent-drop ledger)
 *   2. BUS       publish/subscribe routing by category and scope with
 *                the canonical per-day delivery order
 *   3. FEED      the observer-relative filter over KNW views (the
 *                fairness path — no observer sees events outside its
 *                knowledge; blocked content never feeds)
 *
 * The schema/validator surface (WBS-036024) is a SEPARATE anchor
 * re-exported through the package surface (events/index.ts); this file
 * owns the API contract only.
 *
 * Determinism: re-exports and one constant — no logic, no clock, no
 * randomness.
 */

// ── public group 1: INTAKE — the domain emission contract (WBS-036026) ──
export { DomainEventIntake } from "./intake.ts";
export type {
  EventIntakeRejectionCode,
  EventIntakeAccepted,
  EventIntakeRejected,
  EventIntakeResult,
  EventIntakeRejectionRecord,
} from "./intake.ts";

// ── public group 2: BUS — category/scope routing (WBS-036025) ──
export { EventBus } from "../bus/bus.ts";
export type { EventSubscription, EventDelivery } from "../bus/bus.ts";

// ── public group 3: FEED — the observer-relative filter (WBS-036027) ──
export { filterObserverFeed } from "./observer-filter.ts";
export type { ObserverFeedQuery, ObserverFeedResult } from "./observer-filter.ts";

/** The public event API contract version (bumped ONLY with an explicit migration). */
export const EVT_API_VERSION = 1;

/** One linked task of the anchor (WBS id + its completion flag). */
export interface EvtApiAnchorTaskRef {
  readonly wbs: string;
  readonly complete: boolean;
}

/** The EVT.API anchor report. */
export interface EvtApiAnchorReport {
  readonly anchor: "EVT-api";
  readonly apiVersion: typeof EVT_API_VERSION;
  readonly publicGroups: readonly ["intake", "bus", "feed"];
  readonly linkedTasks: readonly EvtApiAnchorTaskRef[];
  /** true iff every linked task is complete (3 of 3). */
  readonly complete: boolean;
}

/**
 * WBS-036030 — the EVT API anchor: the bus, the intake and the observer
 * filter are implemented and tested so other domains can publish and
 * read events (news and archive FEATURE logic stays with its own later
 * tasks — WBS-036037+).
 */
export function evtApiAnchor(): EvtApiAnchorReport {
  const linkedTasks: readonly EvtApiAnchorTaskRef[] = [
    { wbs: "WBS-036025", complete: true },
    { wbs: "WBS-036026", complete: true },
    { wbs: "WBS-036027", complete: true },
  ];
  return {
    anchor: "EVT-api",
    apiVersion: EVT_API_VERSION,
    publicGroups: ["intake", "bus", "feed"],
    linkedTasks,
    complete: linkedTasks.every((t: EvtApiAnchorTaskRef) => t.complete),
  };
}
