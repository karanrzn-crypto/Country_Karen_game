/**
 * packages/sim-core/src/events/ids/alloc.ts — the deterministic event
 * ordinal allocator (WBS-036028, EVT#seq-allocation, AUTO-050, ADR-0004).
 *
 * The record ordinal (seq, the record's field 2) is a UNIQUE MONOTONIC
 * u64 allocated from ONE per-run counter in allocation order — the
 * spec's "deterministic allocation in ID order": the emission order of a
 * run is deterministic (same seed -> same simulation -> same emission
 * order, the callers iterate in ascending stable-id order per ADR-0004
 * DET-R2), and the counter turns that order into the ordinal sequence
 * 1, 2, 3, ... (0 is reserved as the "no reference" value).
 *
 * THE WORLD SEED'S ROLE, honestly stated: the seed does NOT scramble
 * ordinals — a scrambled counter would not be an ordinal ("unique
 * monotonic ordinal", the frozen spec) and would not be reproducible
 * across a save/load boundary without carrying extra state. The seed
 * BINDS THE RUN: the allocator's serialisable state carries the world
 * seed, and restoreEventSeqAllocator(expectedSeed, state) REFUSES a
 * state image minted under a different seed with a named error — a
 * foreign run's counter can never silently continue this run's sequence
 * (the same run-identity role the world seed plays in the KRN PRNG
 * derivation, KRN#PRNG rule 3). Reproducibility is therefore two-layer
 * and both layers are locked by tests: same seed + same emission order
 * -> identical ordinals (20 of 20 runs, 10'000 ids), and a restored
 * counter continues exactly where the run left off.
 *
 * NO wall-clock input: the module touches no clock and no entropy
 * source (the repo-wide LINT-DET-DATE/LINT-DET-RAND rules hold over
 * events/ — the suite's lint sweep asserts 0 violations). Random draws
 * FOR events (the conditional-random category) are excluded per the
 * task boundary — they flow from the seeded KRN PRNG streams of the
 * emitting domains (the AIC actor-stream pattern, WBS-034036).
 *
 * Determinism: pure counter arithmetic — no clock, no randomness, no
 * unordered container iteration.
 */

/** The serialisable allocator state (u64 values as decimal strings —
 * JSON-safe, the same encoding as the canonical record serialisation). */
export interface EventSeqAllocatorState {
  readonly worldSeed: string;
  readonly nextSeq: string;
}

/** The per-run ordinal allocator (see the module doc for the contract). */
export interface EventSeqAllocator {
  /** The world seed this run's counter was minted under. */
  readonly worldSeed: bigint;
  /** Allocate the next ordinal (1, 2, 3, ... strictly increasing). */
  allocate(): bigint;
  /** The ordinal the next allocate() will return (observation only). */
  readonly peek: bigint;
  /** How many ordinals have been handed out so far. */
  readonly allocated: number;
  /** The serialisable state image (SAV round-trip hook, WBS-036058). */
  getState(): EventSeqAllocatorState;
}

const MAX_U64 = 0xffff_ffff_ffff_ffffn;

function isU64BigInt(value: unknown): value is bigint {
  return typeof value === "bigint" && value >= 0n && value <= MAX_U64;
}

/**
 * Create the per-run ordinal allocator of one simulation. The world seed
 * is a u64 (bigint, 0..2^64-1) — the same domain the KRN streams derive
 * from; the first allocate() returns 1.
 */
export function createEventSeqAllocator(worldSeed: bigint): EventSeqAllocator {
  if (!isU64BigInt(worldSeed)) {
    throw new Error(
      `EVT-ID-SEED-RANGE: the world seed must be a u64 bigint (0..2^64-1), got ${String(worldSeed)}`,
    );
  }
  let next = 1n;
  return {
    worldSeed,
    allocate(): bigint {
      const seq = next;
      next += 1n;
      return seq;
    },
    get peek(): bigint {
      return next;
    },
    get allocated(): number {
      return Number(next - 1n);
    },
    getState(): EventSeqAllocatorState {
      return { worldSeed: worldSeed.toString(), nextSeq: next.toString() };
    },
  };
}

/**
 * Restore an allocator from a serialised state image under the EXPECTED
 * run seed. The seed match is REFUSED with a named error when the image
 * was minted under a different seed (run identity — see the module doc);
 * a malformed image (wrong shape, non-u64 cells, a nextSeq below 1)
 * rejects with its own named error. The restored counter continues
 * exactly where the run left off.
 */
export function restoreEventSeqAllocator(expectedWorldSeed: bigint, state: unknown): EventSeqAllocator {
  if (!isU64BigInt(expectedWorldSeed)) {
    throw new Error(
      `EVT-ID-SEED-RANGE: the expected world seed must be a u64 bigint, got ${String(expectedWorldSeed)}`,
    );
  }
  if (typeof state !== "object" || state === null || Array.isArray(state)) {
    throw new Error(`EVT-ID-STATE: the allocator state must be a plain object, got ${typeof state}`);
  }
  const record = state as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length !== 2 || keys[0] !== "worldSeed" || keys[1] !== "nextSeq") {
    throw new Error(
      `EVT-ID-STATE: the allocator state carries exactly the 2 fields worldSeed and nextSeq, got [${keys.join(", ")}]`,
    );
  }
  if (typeof record.worldSeed !== "string" || !/^(0|[1-9][0-9]*)$/.test(record.worldSeed)) {
    throw new Error(
      `EVT-ID-STATE: the state's worldSeed must be a decimal u64 string, got ${JSON.stringify(record.worldSeed) ?? String(record.worldSeed)}`,
    );
  }
  if (typeof record.nextSeq !== "string" || !/^[1-9][0-9]*$/.test(record.nextSeq)) {
    throw new Error(
      `EVT-ID-STATE: the state's nextSeq must be a decimal u64 string >= 1, got ${JSON.stringify(record.nextSeq) ?? String(record.nextSeq)}`,
    );
  }
  const mintedSeed = BigInt(record.worldSeed);
  const nextSeq = BigInt(record.nextSeq);
  if (mintedSeed > MAX_U64 || nextSeq > MAX_U64) {
    throw new Error("EVT-ID-STATE: the state cells must stay inside the u64 domain");
  }
  if (mintedSeed !== expectedWorldSeed) {
    throw new Error(
      `EVT-ID-SEED-MISMATCH: the state image was minted under world seed ${mintedSeed.toString()} but this run's seed is ${expectedWorldSeed.toString()} — a foreign run's counter never continues this run's sequence`,
    );
  }
  let next = nextSeq;
  return {
    worldSeed: expectedWorldSeed,
    allocate(): bigint {
      const seq = next;
      next += 1n;
      return seq;
    },
    get peek(): bigint {
      return next;
    },
    get allocated(): number {
      return Number(next - 1n);
    },
    getState(): EventSeqAllocatorState {
      return { worldSeed: expectedWorldSeed.toString(), nextSeq: next.toString() };
    },
  };
}
