/**
 * packages/sim-core/src/knowledge/views.ts — the read-only knowledge view
 * query (WBS-035019, KNW#outputs, AUTO-040/042/048).
 *
 * THE view contract for both consumers (AIC's decision inputs and UIX's
 * badges/tooltips/fog): what ONE observer knows about ONE subject on ONE
 * topic, as of one game day. The known result carries EXACTLY 4 fields —
 *
 *   estimate    the record's estimate centre
 *   uncertainty the record's confidence interval [low, high]
 *   ageDays     today - timestamp (the record's age in game days)
 *   staleness   the derived freshness class (WBS-035023)
 *
 * — and NOTHING else: no ground-truth accessor, no raw store columns, no
 * write path (the golden rule: an estimate is never displayed or consumed
 * as reality — AUTO-040). A query for an unknown subject/topic returns
 * the EMPTY result { known: false } — the L0 "unknown" class — never a
 * raw error (failure case 9); the UI renders "نامعلوم", not zero.
 *
 * Read-only by construction: the query touches only point lookups and
 * allocates nothing on the store (the acceptance sweep hashes the full
 * store image across 1000 queries and asserts zero writes).
 *
 * Writes, command handling and the P24 level-threshold queries are out of
 * scope here (the player has ZERO commands into KNW — a read-only
 * consumer).
 *
 * Determinism: pure function of (store, key, day, config) — no clock, no
 * randomness, no unordered-container iteration.
 */

import type { KnowledgeStore } from "./store.ts";
import type { KnowledgeConfig } from "./config.ts";
import { classifyStaleness } from "./staleness.ts";
import type { StalenessClass } from "./staleness.ts";

/** The query parameters — one observer/subject/topic triple at one day. */
export interface KnowledgeViewQuery {
  readonly observerId: number;
  readonly subjectId: number;
  readonly topicCode: number;
  readonly asOfDay: number;
}

/** The KNOWN view result — EXACTLY 4 fields (the frozen view contract). */
export interface KnownKnowledgeView {
  readonly known: true;
  /** Field 1: the estimate's centre (the topic quantity's unit). */
  readonly estimate: number;
  /** Field 2: the confidence interval [low, high] around the estimate. */
  readonly uncertainty: readonly [number, number];
  /** Field 3: the record's age in game days (today - timestamp). */
  readonly ageDays: number;
  /** Field 4: the derived freshness class (WBS-035023). */
  readonly staleness: StalenessClass;
}

/** The UNKNOWN view result — the L0 "unknown" class, never a raw error. */
export interface UnknownKnowledgeView {
  readonly known: false;
}

/** The view result: known (4 fields) or L0-unknown (empty). */
export type KnowledgeViewResult = KnownKnowledgeView | UnknownKnowledgeView;

/**
 * Query the knowledge view of one (observer, subject, topic) as of one
 * game day. Read-only; total (unknown keys return { known: false }, not
 * an error); deterministic (the freshest record wins — max timestamp,
 * ties by higher id, exactly the store's latestFor rule).
 */
export function queryKnowledgeView(
  store: KnowledgeStore,
  query: KnowledgeViewQuery,
  config: KnowledgeConfig,
): KnowledgeViewResult {
  const id = store.latestFor(query.observerId, query.subjectId, query.topicCode, query.asOfDay);
  if (id === undefined) {
    return { known: false }; // L0 — unknown, never an error, never zero
  }
  const row = store.rowAt(id);
  if (row === undefined) {
    // latestFor returned a live id; a missing row here is a store bug, not
    // a data condition — fail loud, never silently downgrade to "unknown"
    throw new Error(
      `knowledge view inconsistency: record ${id} is the latest of (${query.observerId}, ${query.subjectId}, ${query.topicCode}) but has no row`,
    );
  }
  const ageDays = query.asOfDay - row.record.timestamp;
  // the validators guarantee timestamp <= asOfDay at insert time; a
  // negative age here means the query day moved backwards — a contract
  // breach, classified by the staleness module's typed rejection
  const staleness = classifyStaleness(ageDays, config.staleness);
  return {
    known: true,
    estimate: row.record.estimate,
    uncertainty: [row.record.confidence[0], row.record.confidence[1]] as const,
    ageDays,
    staleness,
  };
}
