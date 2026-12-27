/**
 * packages/sim-core/src/knowledge/observers.ts — observer classes and the
 * visibility-level enum (WBS-035015, KNW#visibility-model, AUTO-040/042).
 *
 * EXACTLY 3 observer classes (the frozen spec table, Rules/Visibility
 * model) — who is looking:
 *
 *   1. own-government     a state apparatus about ITSELF (its own accounts,
 *                         forces, households, infrastructure — owner truth,
 *                         class 1; never stored as knowledge records)
 *   2. foreign-government a state about OTHER states (knowledge records
 *                         only: public information + the three reporting
 *                         capabilities, with estimate/interval/delay)
 *   3. player             the player as head of their own state (class-1
 *                         picture of their own country + class-2 records
 *                         for the rest of the world; the player has NO
 *                         channel beyond their country's AI — AUTO-042)
 *
 * EXACTLY 6 knowledge levels (the spec requires >= 5; the frozen table has
 * 6) — what may be known, L0..L5. The enum is the visibility CEILING
 * machinery of the views and the no-leak invariant (WBS-035018): a stored
 * record above the foreign ceiling (L4) is a truth leak by definition,
 * because L5 means "direct observation" = the owner's own records.
 *
 * Unknown values reject with a TYPED boundary error (E-CORRUPT class) —
 * never a silent default level.
 */

import { CorruptInputError } from "../kernel/errors/taxonomy.ts";

/** The frozen observer-class table — EXACTLY 3 classes. */
export const OBSERVER_CLASSES = [
  "own-government",
  "foreign-government",
  "player",
] as const;

export type ObserverClass = (typeof OBSERVER_CLASSES)[number];

/**
 * The frozen visibility-level table — EXACTLY 6 levels (spec minimum 5).
 * The string form embeds the L-number so display code can never confuse
 * rank order with registration order.
 */
export const VISIBILITY_LEVELS = [
  "L0-unknown",
  "L1-rumor",
  "L2-low-confidence",
  "L3-report-based",
  "L4-official",
  "L5-direct",
] as const;

export type VisibilityLevel = (typeof VISIBILITY_LEVELS)[number];

const OBSERVER_SET: ReadonlySet<string> = new Set<string>(OBSERVER_CLASSES);
const LEVEL_SET: ReadonlySet<string> = new Set<string>(VISIBILITY_LEVELS);

/** The rank of a level (0 for L0 … 5 for L5) — the ceiling comparison key. */
export function visibilityRank(level: VisibilityLevel): number {
  const rank = VISIBILITY_LEVELS.indexOf(level);
  if (rank < 0) {
    throw new CorruptInputError(
      "KNW-LEVEL-UNKNOWN",
      `unknown visibility level ${JSON.stringify(level)} (closed table: ${VISIBILITY_LEVELS.join(", ")})`,
    );
  }
  return rank;
}

/** Parse an unknown value as an observer class — typed rejection on drift. */
export function parseObserverClass(value: unknown): ObserverClass {
  if (typeof value !== "string" || !OBSERVER_SET.has(value)) {
    throw new CorruptInputError(
      "KNW-OBSERVER-CLASS",
      `unknown observer class ${JSON.stringify(value)} (closed table of exactly ${OBSERVER_CLASSES.length}: ${OBSERVER_CLASSES.join(", ")})`,
    );
  }
  return value as ObserverClass;
}

/** Parse an unknown value as a visibility level — typed rejection on drift. */
export function parseVisibilityLevel(value: unknown): VisibilityLevel {
  if (typeof value !== "string" || !LEVEL_SET.has(value)) {
    throw new CorruptInputError(
      "KNW-VISIBILITY-LEVEL",
      `unknown visibility level ${JSON.stringify(value)} (closed table of exactly ${VISIBILITY_LEVELS.length}: ${VISIBILITY_LEVELS.join(", ")})`,
    );
  }
  return value as VisibilityLevel;
}

/**
 * The visibility CEILING of one observer about one subject (WBS-035018's
 * comparison basis). Own data is owner truth (class 1 — L5, and never a
 * knowledge record); everything a store may hold about a FOREIGN subject
 * is capped by the config's foreign ceiling (L4 by default — even official
 * statistics are stored as sourced records, not truth).
 */
export function maxVisibilityFor(
  observerClass: ObserverClass,
  isOwnSubject: boolean,
  foreignCeiling: VisibilityLevel,
): VisibilityLevel {
  parseObserverClass(observerClass); // re-validate the closed table
  const ceiling = parseVisibilityLevel(foreignCeiling);
  if (isOwnSubject) {
    // class 1: the owner's own data — direct observation, never a record
    return "L5-direct";
  }
  // classes 2 and 3 about a foreign subject: one shared ceiling (the
  // player has no channel beyond their state's AI — AUTO-042)
  return ceiling;
}
