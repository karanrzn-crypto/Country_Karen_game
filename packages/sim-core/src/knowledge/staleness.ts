/**
 * packages/sim-core/src/knowledge/staleness.ts — the freshness
 * classification (WBS-035023, KNW#record-fields "مشتق‌های نمایشی").
 *
 * Freshness is a DERIVED display property — computed from the record's age
 * against the configured thresholds and NEVER stored (the spec freezes
 * this: only the 5 core fields persist). EXACTLY 3 classes:
 *
 *   fresh   age <= freshMaxDays
 *   aging   freshMaxDays < age <= agingMaxDays
 *   stale   age > agingMaxDays
 *
 * The thresholds are config data marked (proposed) — OQ-KNW-04 keeps them
 * provisional until P04/P24 calibration; the (proposed) defaults (30/90
 * days) mirror the monthly/quarterly cadence ladder of AUTO-051.
 *
 * Recomputing confidence from age is the P24 KNW.TICK task
 * (WBS-035030) — this module only classifies.
 *
 * Determinism: pure function — no clock (the age is passed in), no
 * randomness. A negative age is a contract violation (the validators
 * guarantee timestamp <= today), so it rejects with a typed error rather
 * than classifying nonsense.
 */

import { CorruptInputError } from "../kernel/errors/taxonomy.ts";

/** The closed staleness class table — EXACTLY 3 classes. */
export const STALENESS_CLASSES = ["fresh", "aging", "stale"] as const;

export type StalenessClass = (typeof STALENESS_CLASSES)[number];

/** The threshold shape (owned here; the config carries it — (proposed)). */
export interface StalenessThresholds {
  /** Ages up to this many days are "fresh" (inclusive). */
  readonly freshMaxDays: number;
  /** Ages up to this many days are "aging" (inclusive); above is "stale". */
  readonly agingMaxDays: number;
}

/**
 * Classify one record age into fresh / aging / stale. Inclusive upper
 * bounds (<=) on both thresholds; a negative age rejects (the caller
 * passes `today - timestamp`, which the validators keep >= 0).
 */
export function classifyStaleness(ageDays: number, thresholds: StalenessThresholds): StalenessClass {
  if (typeof ageDays !== "number" || !Number.isInteger(ageDays)) {
    throw new CorruptInputError(
      "KNW-AGE-NOT-INTEGER",
      `the record age must be an integer count of game days, got ${String(ageDays)}`,
    );
  }
  if (ageDays < 0) {
    throw new CorruptInputError(
      "KNW-AGE-NEGATIVE",
      `the record age must be >= 0 (age = today - timestamp and timestamps never run into the future), got ${String(ageDays)}`,
    );
  }
  const fresh = thresholds.freshMaxDays;
  const aging = thresholds.agingMaxDays;
  if (typeof fresh !== "number" || !Number.isInteger(fresh) || fresh < 0 ||
      typeof aging !== "number" || !Number.isInteger(aging) || aging < 0 || fresh >= aging) {
    throw new CorruptInputError(
      "KNW-STALENESS-THRESHOLDS",
      `staleness thresholds must be non-negative integers with freshMaxDays < agingMaxDays, got fresh=${String(fresh)}, aging=${String(aging)}`,
    );
  }
  if (ageDays <= fresh) return "fresh";
  if (ageDays <= aging) return "aging";
  return "stale";
}
