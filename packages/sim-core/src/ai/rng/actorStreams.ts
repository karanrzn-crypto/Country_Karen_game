/**
 * packages/sim-core/src/ai/rng/actorStreams.ts — the seeded per-actor
 * decision random streams on the KRN PRNG (WBS-034036, AIC#Determinism
 * rule 1, ADR-0004, ASM-KRN-03).
 *
 * ONE Philox stream per actor, derived from the world seed and the actor
 * id through the kernel's level-2 derivation — the spec formula
 * `streamId = KRN.derive(worldSeed, "AIC", actorId)` maps onto
 * createSystemStream(worldSeed, "AIC").entityStream("actor", actorId):
 *
 *   k_sys = mix64(worldSeed, fnv1a64("AIC"))
 *   k_ent = mix64(k_sys, mix64(fnv1a64("actor"), actorId))
 *   key   = [k_ent, mix64(k_ent, fnv1a64("farmandeh/philox-key1"))]
 *
 * The derivation choices LOCKED here (the system code "AIC" from the
 * 40-code registry and the entity type tag "actor") are AIC-owned
 * implementation decisions: any change breaks bit-compatibility of every
 * replayed decision, so they are frozen by the reproducibility test
 * (tests/ai/actor-streams.test.ts — 20 of 20 identical first-1000-draw
 * runs) exactly like the kernel's golden vectors.
 *
 * Rules enforced by this module (AIC#Determinism):
 *   - NO unseeded entropy anywhere in the ai package (the forbidden
 *     unseeded-random global is denied repo-wide by LINT-DET-RAND; the
 *     ai-tree baseline sweep of tests/ai/no-world-read.test.ts asserts
 *     0 errors over src/ai);
 *   - NO shared stream between actors — every actor draws from its own
 *     derivation, and two actors never share a single output word (the
 *     independence sweep mirrors kernel.prng-ids.test.ts);
 *   - NO hidden module state — streamFor() is a PURE derivation: the
 *     same (worldSeed, actorId) pair always rebuilds the identical
 *     stream; the HOST owns progressive stream state across a game (it
 *     snapshots PhiloxStream.getState() into its own save domain and
 *     restores through PhiloxStream.fromState — KRN#PRNG rule 3).
 *
 * The PRNG algorithm itself is kernel property (WBS-002019) and is
 * excluded here per the task boundary ("PRNG algorithm itself is
 * excluded").
 *
 * Determinism: pure function of (worldSeed, actorId) — no clocks, no
 * unseeded randomness, no unordered-container iteration.
 */

import { createSystemStream } from "../../kernel/streams.ts";
import type { PhiloxStream, SystemStream } from "../../kernel/streams.ts";

/**
 * The AIC system code of the decision streams — one of the 40 registered
 * KRN#PRNG codes (kernel/schema.ts SYSTEM_CODES). Building a stream with
 * an unlisted code throws inside createSystemStream (KRN#PRNG rule 1).
 */
export const AIC_STREAM_SYSTEM_CODE = "AIC";

/**
 * The actor entity type tag of the decision streams (level-2 derivation
 * input). AIC-owned choice, frozen by the reproducibility test: changing
 * it re-keys every actor stream and breaks replayed decisions.
 */
export const ACTOR_STREAM_TYPE_TAG = "actor";

/**
 * The per-actor decision stream source: the derivation handle one host
 * creates per simulation. Holds ONLY derivation keys (no progressive
 * state) — streamFor() is pure, so two sources built from the same world
 * seed produce identical streams.
 */
export interface ActorStreamSource {
  /** The registered system code this source derives under ("AIC"). */
  readonly systemCode: typeof AIC_STREAM_SYSTEM_CODE;
  /** The master world seed this source was derived from. */
  readonly worldSeed: bigint;
  /**
   * A FRESH stream for one actor — the pure level-2 derivation. The host
   * that needs progressive state keeps the returned instance itself (and
   * serialises it via getState/fromState); calling streamFor again
   * rebuilds the same initial stream.
   */
  streamFor(actorId: number): PhiloxStream;
}

/**
 * Create the per-actor decision stream source of one simulation
 * (WBS-034036). The world seed is a u64 (bigint); actor ids are stable
 * u32 ids from the AIC actor table.
 */
export function createActorStreamSource(worldSeed: bigint): ActorStreamSource {
  // KRN#PRNG rule 1 fires here first: "AIC" must be in the 40-code
  // registry table or createSystemStream refuses outright.
  const system: SystemStream = createSystemStream(worldSeed, AIC_STREAM_SYSTEM_CODE);
  return {
    systemCode: AIC_STREAM_SYSTEM_CODE,
    worldSeed,
    streamFor(actorId: number): PhiloxStream {
      if (!Number.isInteger(actorId) || actorId < 0 || actorId > 0xffff_ffff) {
        throw new Error(`AIC actor stream refused: actorId must be a u32, got ${String(actorId)}`);
      }
      return system.entityStream(ACTOR_STREAM_TYPE_TAG, actorId);
    },
  };
}
