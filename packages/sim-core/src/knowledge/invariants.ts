/**
 * packages/sim-core/src/knowledge/invariants.ts — the no-truth-leak
 * invariant (WBS-035018, KNW#invariants, ASM-KNW-01, RISK-035).
 *
 * The golden rule made mechanical: NO view ever reports a ground-truth
 * value as an estimate-free fact. Three checks, run over every live
 * record in ascending id order:
 *
 *   1. CEILING — no record's source level exceeds the observer's
 *      visibility ceiling for a foreign subject (L4 by default). A stored
 *      record at L5 would be "direct observation" = the owner's own
 *      records = truth — its presence in a knowledge store IS the leak.
 *   2. INTERVAL — every record carries a valid covering confidence
 *      interval (low <= estimate <= high): an estimate without a valid
 *      interval is an "estimate-free fact" by construction.
 *   3. AGE — every record's timestamp is at or before the check day (a
 *      future-dated record would fabricate freshness the feed never
 *      produced; the insert validators reject these, the invariant
 *      catches any that slip through).
 *
 * The check is registered with the kernel invariant registry as
 * INV-KNW-001 (severity S2: record + halt in debug builds, continue with
 * the flag in release — the spec's failure case 3 reaction) and NEVER
 * writes authoritative state (automatic repair is forbidden in 100% of
 * the paths — the kernel checker contract).
 *
 * Determinism: the sweep is the store's ascending id order — no clocks,
 * no randomness, no unordered-container iteration.
 */

import type { InvariantCheckResult, InvariantRecord } from "../kernel/invariants/registry.ts";
import { levelForSource } from "./config.ts";
import type { KnowledgeConfig } from "./config.ts";
import { visibilityRank } from "./observers.ts";
import type { KnowledgeStore } from "./store.ts";

/** The kernel invariant record — registers like any other system check. */
export const KNW_NO_LEAK_INVARIANT: InvariantRecord = {
  id: "INV-KNW-001",
  owner: "KNW",
  scope: "global",
  cadence: "daily",
  severity: "S2",
};

/** One leak finding — named reason, offending record, display snapshot. */
export interface KnowledgeLeak {
  readonly recordId: number;
  readonly reason:
    | "level-exceeds-observer-visibility"
    | "invalid-confidence-interval"
    | "future-timestamp";
  readonly snapshot: readonly number[];
}

/** Why one record leaks (the per-record check, shared by sweep + kernel hook). */
function leakOf(
  estimate: number,
  low: number,
  high: number,
  timestamp: number,
  sourceLevelRank: number,
  ceilingRank: number,
  checkDay: number,
): KnowledgeLeak["reason"] | undefined {
  if (sourceLevelRank > ceilingRank) {
    return "level-exceeds-observer-visibility";
  }
  if (!(low <= estimate && estimate <= high)) {
    return "invalid-confidence-interval";
  }
  if (timestamp > checkDay) {
    return "future-timestamp";
  }
  return undefined;
}

/**
 * Sweep every live record (ascending id order) and return ALL leaks.
 * Pure: reads the store, writes nothing — the severity reaction belongs
 * to the kernel checker, the repair to a save reload (never here).
 */
export function findKnowledgeLeaks(
  store: KnowledgeStore,
  config: KnowledgeConfig,
  checkDay: number,
): readonly KnowledgeLeak[] {
  const ceilingRank = visibilityRank(config.foreignCeiling);
  const leaks: KnowledgeLeak[] = [];
  const ids = store.liveIds();
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] as number;
    const row = store.rowAt(id);
    if (row === undefined) continue; // racing removals are not leaks
    const level = levelForSource(row.record.source.kind, config);
    const reason = leakOf(
      row.record.estimate,
      row.record.confidence[0],
      row.record.confidence[1],
      row.record.timestamp,
      visibilityRank(level),
      ceilingRank,
      checkDay,
    );
    if (reason !== undefined) {
      leaks.push({
        recordId: id,
        reason,
        // display snapshot: [observer, subject, levelRank, ceilingRank,
        // estimate, low, high, timestamp, checkDay]
        snapshot: [
          row.observerId,
          row.subjectId,
          visibilityRank(level),
          ceilingRank,
          row.record.estimate,
          row.record.confidence[0],
          row.record.confidence[1],
          row.record.timestamp,
          checkDay,
        ],
      });
    }
  }
  return leaks;
}

/**
 * The kernel day-end hook body: ok, or the first violation with its
 * display snapshot (the checker's frozen result shape).
 */
export function checkNoTruthLeak(
  store: KnowledgeStore,
  config: KnowledgeConfig,
  day: number,
): InvariantCheckResult {
  const leaks = findKnowledgeLeaks(store, config, day);
  if (leaks.length === 0) {
    return { ok: true };
  }
  const first = leaks[0] as KnowledgeLeak;
  return { ok: false, snapshot: first.snapshot };
}
