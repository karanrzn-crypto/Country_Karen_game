/**
 * packages/sim-core/src/events/api/observer-filter.ts — the observer-
 * relative feed filter (WBS-036027, EVT#outputs, AUTO-040/042, RISK-042).
 *
 * The player and the AI see ONLY the events their knowledge covers: the
 * filter runs every archived entry through the observer's KNW view and
 * keeps the visible ones. The INFORMATION RULES ARE OWNED BY KNW — this
 * module adds NONE of its own (the same boundary as the AIC observation
 * adapter, WBS-034037): visibility of an entry whose archive key names a
 * country is EXACTLY queryKnowledgeView(observer, thatCountry, topic,
 * day).known — nothing more, nothing less.
 *
 * The P04 subject binding, honestly scoped: the archive's filter key 1
 * (countryId) is the subject of the visibility query — the six-key
 * projection exists for exactly this. An entry with NO country key (a
 * zero-actor global phenomenon, EVT spec edge case 8) has no subject to
 * query and is WORLD-PUBLIC — visible to every observer. The province/
 * region bindings (through TER ownership) arrive with the P25
 * integration; at P04 the country key is the contract.
 *
 * THE SENSITIVITY RULE (the one EVT-owned rule on this path, EVT spec
 * Sensitive hook — "EVT اعمال می‌کند"): an entry flagged BLOCKED never
 * enters a default feed — no news, no notification; it stays in the
 * archive and is reachable only through the archive browser's explicit
 * restricted-content filter (proposed OQ-EVT-05). GATED entries stay in
 * the feed (the abstract presentation is UIX's job); the record is
 * ALWAYS complete in the archive ("0 gated events dropped from the
 * archive").
 *
 * REVEAL LATENCY: the view query is as-of-day, so an entry becomes
 * visible the SAME day the observer's knowledge record lands (timestamp
 * <= asOfDay) — the "reveals within 1 day of the KNW reveal" acceptance
 * holds with a full day of margin.
 *
 * Read-only by construction: the filter touches the store through point
 * lookups only (the suite's sweep snapshots every store row across the
 * whole fixture feed and asserts zero writes).
 *
 * Determinism: pure function of (store, config, query, entries) — no
 * clock, no randomness, no unordered container iteration.
 */

import { queryKnowledgeView } from "../../knowledge/index.ts";
import type { KnowledgeConfig, KnowledgeStore } from "../../knowledge/index.ts";
import type { ArchiveEntry } from "../schema/archive.ts";

/** The feed query — one observer, one topic, one day. */
export interface ObserverFeedQuery {
  /** The observing country's stable u32 id. */
  readonly observerId: number;
  /** The KNW topic code the events are classified under (the host binds
   * the event categories to the topic codes of its P24 domains). */
  readonly topicCode: number;
  /** The as-of game day of the feed. */
  readonly asOfDay: number;
}

/** The filtered feed — the visible entries plus the audit counters. */
export interface ObserverFeedResult {
  /** The visible entries, in the GIVEN order (the caller's order is the
   * archive's append order — the filter never re-sorts). */
  readonly visible: readonly ArchiveEntry[];
  /** Entries hidden by the knowledge view (no known view of the subject). */
  readonly hiddenByKnowledge: number;
  /** Entries hidden by the sensitivity rule (blocked, never in a feed). */
  readonly hiddenBySensitivity: number;
}

/**
 * Filter one feed of archive entries down to what ONE observer sees.
 * Pure and total: unknown-shaped stores are a type-level impossibility
 * here (the KnowledgeStore comes from the KNW anchor), and every entry
 * is classified into exactly one of the three counters.
 */
export function filterObserverFeed(
  store: KnowledgeStore,
  config: KnowledgeConfig,
  query: ObserverFeedQuery,
  entries: readonly ArchiveEntry[],
): ObserverFeedResult {
  const visible: ArchiveEntry[] = [];
  let hiddenByKnowledge = 0;
  let hiddenBySensitivity = 0;
  for (const entry of entries) {
    // the ONE EVT-owned rule of this path: blocked content never feeds
    if (entry.event.sensitiveFlag === "blocked") {
      hiddenBySensitivity += 1;
      continue;
    }
    const countryId = entry.keys.countryId;
    if (countryId === undefined) {
      // no subject to query — a world-public phenomenon (edge case 8)
      visible.push(entry);
      continue;
    }
    const view = queryKnowledgeView(
      store,
      { observerId: query.observerId, subjectId: countryId, topicCode: query.topicCode, asOfDay: query.asOfDay },
      config,
    );
    if (view.known) {
      visible.push(entry);
    } else {
      hiddenByKnowledge += 1;
    }
  }
  return { visible, hiddenByKnowledge, hiddenBySensitivity };
}
