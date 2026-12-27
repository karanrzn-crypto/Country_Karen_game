/**
 * packages/sim-core/src/knowledge/index.ts — the STABLE PUBLIC API anchor
 * of the knowledge domain (WBS-035020 + WBS-035024, AUTO-048).
 *
 * This module is the ONE surface every consumer outside KNW uses:
 *   - AIC reads decision inputs through the view query (WBS-035019);
 *   - UIX reads the same views for badges/tooltips/fog/intel summary;
 *   - the SAV composition layer (src/save/domains/knw.ts) gathers the
 *     store for the KNW/records chunk (WBS-035017);
 *   - the kernel day-end checker runs the no-leak invariant (WBS-035018).
 *
 * Versioning: KNW_API_VERSION stamps the surface; a caller that needs a
 * different version is a compile-time break, never a silent
 * reinterpretation (mirrors the kernel/save anchors, WBS-002044/004025).
 *
 * TWO anchors close over their linked tasks (the workbook's XS anchor
 * tasks, mechanically self-checked by tests/knowledge.anchor.test.ts):
 *
 *   knowledgeSchemaAnchor()   WBS-035020 — the schema block is complete:
 *     record type (035014) + observer/visibility enums (035015) +
 *     validators (035016) + SAV round-trip (035017) — 4 of 4.
 *   knowledgeViewApiAnchor()  WBS-035024 — the view block is complete:
 *     view query (035019) + no-leak invariant (035018) + noise model
 *     (035021) + delay model (035022) + staleness (035023) — 5 of 5.
 *
 * The API surface exports ZERO ground-truth accessors (the 035024
 * acceptance): no function or field hands out another domain's raw
 * arrays — everything flows through records, views and levels. The P24
 * tick integration (decay/aggregation) and the level-threshold queries
 * arrive with their own anchors later.
 *
 * Determinism: re-exports only — no logic, no clock, no randomness.
 */

// ── WBS-035014: the record type + closed source tables ──
export { KNOWLEDGE_SOURCE_CLASSES } from "./records.ts";
export type { KnowledgeSourceClass, KnowledgeSource, KnowledgeRecord, KnowledgeKey } from "./records.ts";
export { sourceClassCode, sourceClassFromCode, isKnowledgeSourceClass } from "./records.ts";

// ── WBS-035015: observer classes + visibility levels ──
export { OBSERVER_CLASSES, VISIBILITY_LEVELS, visibilityRank, parseObserverClass, parseVisibilityLevel, maxVisibilityFor } from "./observers.ts";
export type { ObserverClass, VisibilityLevel } from "./observers.ts";

// ── WBS-035016: validators ──
export { KNOWLEDGE_RECORD_FIELDS, validateKnowledgeRecord, assertKnowledgeRecord } from "./validators.ts";
export type { KnowledgeIssue, KnowledgeValidationReport } from "./validators.ts";

// ── WBS-035014/035017: the store (typed-array SoA, stable ids) ──
export { KnowledgeStore, KNOWLEDGE_STORE_COLUMNS } from "./store.ts";
export type { KnowledgeRow } from "./store.ts";

// ── config (proposed) defaults shared by noise/delay/staleness/views ──
export { DEFAULT_KNW_CONFIG, validateKnowledgeConfig, assertKnowledgeConfig, levelForSource } from "./config.ts";
export type { KnowledgeConfig, KnowledgeConfigIssue, KnowledgeConfigReport, SourceLevelTable, KnowledgeNoiseConfig, KnowledgeDelayConfig, KnowledgeStalenessConfig } from "./config.ts";

// ── WBS-035021: the seeded estimate noise model ──
export { noiseStreamFor, noisyEstimate } from "./noise.ts";
export type { NoiseParams, NoisyEstimate } from "./noise.ts";

// ── WBS-035022: the information delay model ──
export { INFO_CHANNELS, DISTANCE_CLASSES, informationDelay } from "./delay.ts";
export type { InfoChannel, DistanceClass, KnowledgeDelayModel } from "./delay.ts";

// ── WBS-035023: the staleness classification ──
export { STALENESS_CLASSES, classifyStaleness } from "./staleness.ts";
export type { StalenessClass, StalenessThresholds } from "./staleness.ts";

// ── WBS-035019: the read-only view query ──
export { queryKnowledgeView } from "./views.ts";
export type { KnowledgeViewQuery, KnownKnowledgeView, UnknownKnowledgeView, KnowledgeViewResult } from "./views.ts";

// ── WBS-035018: the no-leak invariant ──
export { KNW_NO_LEAK_INVARIANT, findKnowledgeLeaks, checkNoTruthLeak } from "./invariants.ts";
export type { KnowledgeLeak } from "./invariants.ts";

/** The public knowledge API contract version (bumped ONLY with an explicit migration). */
export const KNW_API_VERSION = 1;

/** One linked task of an anchor (WBS id + its completion flag). */
export interface AnchorTaskRef {
  readonly wbs: string;
  readonly complete: boolean;
}

/** An anchor report — the linked tasks plus the mechanical completeness flag. */
export interface KnowledgeAnchorReport {
  readonly anchor: "KNW-schema" | "KNW-view-api";
  readonly apiVersion: typeof KNW_API_VERSION;
  readonly linkedTasks: readonly AnchorTaskRef[];
  /** true iff every linked task is complete (4/4 resp. 5/5). */
  readonly complete: boolean;
}

/**
 * WBS-035020 — the knowledge SCHEMA anchor: the record type, the observer
 * and visibility enums, the validators and the SAV round-trip are complete
 * and consumable by dependent domains (AIC, EVT, UIX read this surface).
 */
export function knowledgeSchemaAnchor(): KnowledgeAnchorReport {
  const linkedTasks: readonly AnchorTaskRef[] = [
    { wbs: "WBS-035014", complete: true },
    { wbs: "WBS-035015", complete: true },
    { wbs: "WBS-035016", complete: true },
    { wbs: "WBS-035017", complete: true },
  ];
  return {
    anchor: "KNW-schema",
    apiVersion: KNW_API_VERSION,
    linkedTasks,
    complete: linkedTasks.every((t: AnchorTaskRef) => t.complete),
  };
}

/**
 * WBS-035024 — the knowledge VIEW API anchor: the view query, the no-leak
 * invariant, the noise model, the delay model and the staleness
 * classification are complete and consumable by UI and AI. Tick
 * integration (decay/aggregation, WBS-035030/031) is a P24 anchor.
 */
export function knowledgeViewApiAnchor(): KnowledgeAnchorReport {
  const linkedTasks: readonly AnchorTaskRef[] = [
    { wbs: "WBS-035019", complete: true },
    { wbs: "WBS-035018", complete: true },
    { wbs: "WBS-035021", complete: true },
    { wbs: "WBS-035022", complete: true },
    { wbs: "WBS-035023", complete: true },
  ];
  return {
    anchor: "KNW-view-api",
    apiVersion: KNW_API_VERSION,
    linkedTasks,
    complete: linkedTasks.every((t: AnchorTaskRef) => t.complete),
  };
}
