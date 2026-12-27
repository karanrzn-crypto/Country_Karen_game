/**
 * packages/sim-core/src/events/schema/index.ts — the EVT SCHEMA anchor
 * (WBS-036024, AUTO-041).
 *
 * The ONE surface that stamps the event/link/archive/envelope/series
 * schemas READY: every upstream task of the schema block is closed and
 * consumable by the bus/intake/filter block (WBS-036025..036027) and by
 * the later SAV chunk integration (chunk 35, WBS-036058 — P25).
 *
 * THE SERIALIZER CONTRACT, recorded here (the anchor's own acceptance):
 * EVT_SCHEMA_SERIALIZER_VERSION = 1 — the canonical serialisation of the
 * record (and through it the archive image) is the frozen field order of
 * EVENT_RECORD_FIELDS with the u64 ordinals as decimal strings, locked
 * by serialiseEventRecord/deserialiseEventRecord and their round-trip
 * suite. The PHYSICAL SAV chunk reuses this order; a change to the order
 * or the encoding bumps the version through an explicit CHG record,
 * never silently (the same versioning discipline as KERNEL_SERDE_SCHEMA_
 * VERSION and the SAV container version).
 *
 * TWO anchors close over their linked tasks (the workbook's XS anchor
 * tasks, mechanically self-checked by tests/events/anchors.test.ts):
 *
 *   eventSchemaAnchor()  WBS-036024 — the schema block is complete:
 *     event record (036019) + causal links (036020) + archive (036021) +
 *     envelope (036022) + series (036023) + id allocation (036028) +
 *     the append-only property run (036029) — 7 of 7.
 *
 * Determinism: re-exports and one constant — no logic, no clock, no
 * randomness.
 */

// ── WBS-036019: the event record + validators + canonical serialiser ──
export {
  EVENT_CATEGORIES,
  EVENT_SCOPE_LEVELS,
  EVENT_LIFECYCLE_STATES,
  SENSITIVE_FLAG_STATES,
  MAX_CHAIN_DEPTH,
  EVENT_RECORD_FIELDS,
  EVENT_RECORD_SERIALISATION_ORDER,
  isEventCategory,
  isEventScopeLevel,
  isEventLifecycleState,
  isSensitiveFlagState,
  validateEventRecord,
  assertEventRecord,
  serialiseEventRecord,
  deserialiseEventRecord,
} from "./event.ts";
export type {
  EventCategory,
  EventScopeLevel,
  EventLifecycleState,
  SensitiveFlagState,
  EventCauseRef,
  EventScope,
  EventRecord,
  EventIssue,
  EventValidationReport,
} from "./event.ts";

// ── WBS-036020: the causal links + the acyclic index ──
export { EVENT_LINK_KINDS, isEventLinkKind, CausalLinkIndex } from "./link.ts";
export type { EventLinkKind, EventLink } from "./link.ts";

// ── WBS-036021: the append-only archive ──
export {
  ARCHIVE_SOURCE_TYPES,
  ARCHIVE_ENTRY_FIELDS,
  EventArchive,
} from "./archive.ts";
export type { ArchiveSourceType, ArchiveFilterKeys, ArchiveEntry } from "./archive.ts";

// ── WBS-036022: the domain emission envelope ──
export {
  EMITTED_EVENT_DOMAINS,
  EVENT_ENVELOPE_FIELDS,
  isEmittedEventDomain,
  validateEventEnvelope,
  assertEventEnvelope,
} from "./envelope.ts";
export type {
  EmittedEventDomain,
  EventEnvelope,
  EnvelopeIssue,
  EnvelopeValidationReport,
} from "./envelope.ts";

// ── WBS-036023: the multi-resolution series records ──
export {
  SERIES_RESOLUTIONS,
  SERIES_BUCKET_FIELDS,
  isSeriesResolution,
  validateSeriesBucket,
  assertSeriesBucket,
} from "./series.ts";
export type {
  SeriesResolution,
  SeriesBucket,
  SeriesIssue,
  SeriesValidationReport,
} from "./series.ts";

// ── WBS-036028: the deterministic ordinal allocator ──
export { createEventSeqAllocator, restoreEventSeqAllocator } from "../ids/alloc.ts";
export type { EventSeqAllocator, EventSeqAllocatorState } from "../ids/alloc.ts";

/**
 * The recorded serializer contract version of the EVT schema block: the
 * canonical record/archive serialisation (field order + u64-as-decimal
 * encoding) is frozen at 1. Bumped ONLY with an explicit CHG record and
 * a migration, never silently.
 */
export const EVT_SCHEMA_SERIALIZER_VERSION = 1;

/** One linked task of an anchor (WBS id + its completion flag). */
export interface EvtAnchorTaskRef {
  readonly wbs: string;
  readonly complete: boolean;
}

/** An EVT anchor report — the linked tasks plus the completeness flag. */
export interface EvtAnchorReport {
  readonly anchor: "EVT-schema";
  readonly serializerVersion: typeof EVT_SCHEMA_SERIALIZER_VERSION;
  readonly linkedTasks: readonly EvtAnchorTaskRef[];
  /** true iff every linked task is complete (7 of 7). */
  readonly complete: boolean;
}

/**
 * WBS-036024 — the EVT SCHEMA anchor: the event record, the causal
 * links, the append-only archive, the domain envelope and the series
 * records (plus the deterministic id allocation and the append-only
 * property run) are complete and consumable by the API block and the
 * SAV integration. The API contract anchor is a SEPARATE anchor
 * (WBS-036030, events/api/index.ts).
 */
export function eventSchemaAnchor(): EvtAnchorReport {
  const linkedTasks: readonly EvtAnchorTaskRef[] = [
    { wbs: "WBS-036019", complete: true },
    { wbs: "WBS-036020", complete: true },
    { wbs: "WBS-036021", complete: true },
    { wbs: "WBS-036022", complete: true },
    { wbs: "WBS-036023", complete: true },
    { wbs: "WBS-036028", complete: true },
    { wbs: "WBS-036029", complete: true },
  ];
  return {
    anchor: "EVT-schema",
    serializerVersion: EVT_SCHEMA_SERIALIZER_VERSION,
    linkedTasks,
    complete: linkedTasks.every((t: EvtAnchorTaskRef) => t.complete),
  };
}
