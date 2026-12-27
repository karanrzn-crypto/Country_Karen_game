/**
 * packages/sim-core/src/knowledge/noise.ts — the seeded estimate noise
 * model (WBS-035021, KNW#noise-model, AUTO-050, ASM-KNW-03).
 *
 * Estimates are generated from a SEEDED Philox stream derived PER
 * OBSERVER, PER SUBJECT, PER TOPIC on the kernel's three-level PRNG
 * (KRN#PRNG: master -> system("KNW") -> entity tag), so:
 *
 *   - the same seed replays the same estimates bit-exactly (ASM-KNW-03:
 *     deterministic, bounded noise — reloading a save reproduces the same
 *     estimate; there is no reload cheating);
 *   - two different observers (or subjects, or topics) draw from
 *     INDEPENDENT streams — one observer's error never correlates with
 *     another's (the fairness basis of AUTO-042);
 *   - the noise is UNBIASED and BOUNDED: the estimate stays within
 *     noiseBound * |value| of the true value in 100% of draws — the
 *     acceptance bound of WBS-035021 and the RISK-024 containment.
 *
 * The confidence interval half-width is a SEPARATE knob (intervalWidth):
 * the spec's scenario KNW.SC-01 locks the semantics that the truth may
 * legitimately fall OUTSIDE a published interval (truth 80k, estimate
 * 120k, CI [90k, 160k]) — an interval always containing the truth would
 * be all-seeing by construction. Both knobs are (proposed) config data
 * (OQ-KNW-04).
 *
 * Biased noise models (systematic over/under-estimation, deception) are
 * NOT included (WBS-035021 DESC; active misinformation is out of base —
 * the spec's Misinformation section, OQ-KNW-01).
 *
 * Determinism: everything flows through PhiloxStream — no unseeded
 * randomness, no wall clock (the ESLint determinism rules and the
 * TC-0060 source scan both cover this file).
 */

import { createSystemStream } from "../kernel/streams.ts";
import type { PhiloxStream } from "../kernel/streams.ts";

/** The noise knobs (owned here; the config carries them — (proposed)). */
export interface NoiseParams {
  /** Max relative estimate error: |estimate - value| <= noiseBound * |value|. */
  readonly noiseBound: number;
  /** Relative interval half-width: CI = estimate ± intervalWidth * |value|. */
  readonly intervalWidth: number;
}

/**
 * The level-2 stream of one (observer, subject, topic) triple on the KNW
 * system stream. The subject+topic live in the TYPE TAG and the observer
 * in the entity id, so every triple keys an independent stream while the
 * derivation stays on the kernel's public API (KRN#PRNG rule 1: "KNW" is
 * one of the 40 registered codes).
 */
export function noiseStreamFor(
  masterSeed: bigint,
  observerId: number,
  subjectId: number,
  topicCode: number,
): PhiloxStream {
  return createSystemStream(masterSeed, "KNW").entityStream(
    `knw/noise/${subjectId}/${topicCode}`,
    observerId,
  );
}

/** One noisy estimate draw: the estimate plus its confidence interval. */
export interface NoisyEstimate {
  readonly estimate: number;
  readonly confidence: readonly [number, number];
}

/**
 * Draw one noisy estimate of `value` from `stream` — symmetric
 * multiplicative noise, bounded by noiseBound * |value|:
 *
 *   u        = stream.nextUniform()          in [0, 1)
 *   factor   = 1 + noiseBound * (2u - 1)     in [1 - b, 1 + b]
 *   estimate = value * factor
 *   CI       = [estimate - w*|value|, estimate + w*|value|]
 *
 * value = 0 collapses to the point estimate 0 with interval [0, 0] — a
 * valid (degenerate) interval. A zero noiseBound returns the exact value.
 * The stream advances by exactly ONE uniform word per call (the replay
 * contract: re-running the same stream reproduces the same sequence).
 */
export function noisyEstimate(stream: PhiloxStream, value: number, params: NoiseParams): NoisyEstimate {
  const bound = params.noiseBound;
  const width = params.intervalWidth;
  if (typeof bound !== "number" || !Number.isFinite(bound) || bound < 0) {
    throw new Error(`noisyEstimate refused: noiseBound must be a finite number >= 0, got ${String(bound)}`);
  }
  if (typeof width !== "number" || !Number.isFinite(width) || width < 0) {
    throw new Error(`noisyEstimate refused: intervalWidth must be a finite number >= 0, got ${String(width)}`);
  }
  if (!Number.isFinite(value)) {
    throw new Error(`noisyEstimate refused: value must be finite, got ${String(value)}`);
  }
  const u = stream.nextUniform(); // [0, 1) — 53 mantissa bits, exact
  const factor = 1 + bound * (2 * u - 1);
  const estimate = value * factor;
  const halfWidth = width * Math.abs(value);
  const low = estimate - halfWidth;
  const high = estimate + halfWidth;
  // the bounded-error invariant of WBS-035021, as a hard assertion. The
  // factor algebra keeps the TRUE product strictly inside the bound, but
  // the three-step rounding chain (bound*(2u-1) -> +1 -> value*factor)
  // can land a few ULPs outside it on adversarial magnitudes — a
  // relative ULP slack keeps the assertion exact-in-spirit without
  // false-firing over a 50-year run (P04-RV-9 defect 1, closed)
  const ulpSlack = Math.abs(value) * 1e-12 + Number.MIN_VALUE;
  if (Math.abs(estimate - value) > bound * Math.abs(value) + ulpSlack) {
    throw new Error(
      `noisyEstimate contract breach: |${estimate} - ${value}| exceeds the bound ${bound} * |${value}|`,
    );
  }
  return { estimate, confidence: [low, high] as const };
}
