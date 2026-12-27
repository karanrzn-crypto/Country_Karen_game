/**
 * packages/sim-core/src/knowledge/delay.ts — the information delay model
 * (WBS-035022, KNW#delay-model; supports AUTO-041/051).
 *
 * The delay is the number of game days between a fact happening and the
 * record of it becoming available to an observer — computed from the
 * CHANNEL the information travels through plus the DISTANCE CLASS between
 * observer and subject:
 *
 *   delay(channel, distance) = baseDays[channel] + distanceDays[distance]
 *
 * EXACTLY 3 channels (the spec's feed families with distinct lag
 * profiles — the task's "3 channel types each have a configured value"):
 *
 *   news                published event news (spec Public information row 8:
 *                       proposed 1..7 days of news lag)
 *   official-statistics published national statistics (row 1: proposed
 *                       30-day publication delay)
 *   diplomatic-report   the diplomatic reporting capability (the spec's
 *                       Inputs table runs it event-driven with a
 *                       report-level lag)
 *
 * EXACTLY 3 distance classes (near / mid / far — the geographic component,
 * (proposed) 0 / 2 / 5 extra days; real distance data arrives with GEO in
 * P05+, which will classify pairs, not re-shape this model).
 *
 * Cadence scheduling is TIM's (P06) and the per-feed application is P24's
 * (WBS-035025..035029); this module is the pure deterministic model the
 * feeds call. Unknown channels and distance classes reject with a typed
 * boundary error; the model itself guarantees delay >= 0 (config
 * validation enforces non-negative integer days — see config.ts).
 *
 * Determinism: pure function — no clock, no randomness.
 */

import { CorruptInputError } from "../kernel/errors/taxonomy.ts";

/** The closed channel table — EXACTLY 3 channels (WBS-035022). */
export const INFO_CHANNELS = [
  "news",
  "official-statistics",
  "diplomatic-report",
] as const;

export type InfoChannel = (typeof INFO_CHANNELS)[number];

/** The closed distance-class table — EXACTLY 3 classes. */
export const DISTANCE_CLASSES = [
  "near",
  "mid",
  "far",
] as const;

export type DistanceClass = (typeof DISTANCE_CLASSES)[number];

const CHANNEL_SET: ReadonlySet<string> = new Set<string>(INFO_CHANNELS);
const DISTANCE_SET: ReadonlySet<string> = new Set<string>(DISTANCE_CLASSES);

/** The delay model's data shape (owned here; the config carries it). */
export interface KnowledgeDelayModel {
  /** Base delay per channel — non-negative integer game days. */
  readonly baseDays: Readonly<Record<InfoChannel, number>>;
  /** Extra delay per distance class — non-negative integer game days. */
  readonly distanceDays: Readonly<Record<DistanceClass, number>>;
}

/**
 * The delay before a fact becomes known to an observer, in game days.
 * Pure and total: unknown channels/distance classes reject at the
 * boundary; the result is always >= 0 (validated configs carry
 * non-negative integer days, and a sum of non-negatives is non-negative).
 */
export function informationDelay(
  channel: InfoChannel,
  distanceClass: DistanceClass,
  model: KnowledgeDelayModel,
): number {
  if (typeof channel !== "string" || !CHANNEL_SET.has(channel)) {
    throw new CorruptInputError(
      "KNW-DELAY-CHANNEL",
      `unknown information channel ${JSON.stringify(channel)} (closed table of exactly ${INFO_CHANNELS.length}: ${INFO_CHANNELS.join(", ")})`,
    );
  }
  if (typeof distanceClass !== "string" || !DISTANCE_SET.has(distanceClass)) {
    throw new CorruptInputError(
      "KNW-DELAY-DISTANCE",
      `unknown distance class ${JSON.stringify(distanceClass)} (closed table of exactly ${DISTANCE_CLASSES.length}: ${DISTANCE_CLASSES.join(", ")})`,
    );
  }
  const base = model.baseDays[channel];
  const extra = model.distanceDays[distanceClass];
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0) {
    throw new CorruptInputError(
      "KNW-DELAY-MODEL",
      `the delay model carries no valid base delay for channel "${channel}" (non-negative integer days required, got ${String(base)})`,
    );
  }
  if (typeof extra !== "number" || !Number.isInteger(extra) || extra < 0) {
    throw new CorruptInputError(
      "KNW-DELAY-MODEL",
      `the delay model carries no valid distance delay for class "${distanceClass}" (non-negative integer days required, got ${String(extra)})`,
    );
  }
  return base + extra;
}
