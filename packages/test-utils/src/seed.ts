/**
 * packages/test-utils/src/seed.ts — seeded test-only PRNG helper (WBS-006021).
 *
 * Test randomness flows ONLY through this module. It is deliberately NOT the
 * kernel PRNG: simulation PRNG streams are owned by KRN (ADR-0004) and are
 * not implemented here. This helper exists so every test that needs noise
 * (shuffled key orders, mutated fixtures, sampled cases) is reproducible:
 * same seed in, same sequence out, across runs and machines (mulberry32 is
 * pure integer arithmetic over a 32-bit state — no platform drift).
 *
 * Math.random is banned in this package by LINT-DET-RAND (eslint.config.js),
 * which is what makes the acceptance "0 uses of Math.random in the package
 * (lint)" a machine-checked fact rather than a convention.
 */

/** Frozen default seed so CI runs are bit-for-bit reproducible (AUTO-050). */
export const DEFAULT_TEST_SEED = 20261226;

/** Reader over a seeded, deterministic value stream. */
export interface SeededReader {
  /** The seed this stream was created from (echoed in logs). */
  readonly seed: number;
  /** Next float in [0, 1). */
  next(): number;
  /** Integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  /** Uniform element of a non-empty array (throws on empty input). */
  pick<T>(items: readonly T[]): T;
  /** Fisher–Yates copy with seeded order (input not mutated). */
  shuffle<T>(items: readonly T[]): T[];
}

/**
 * mulberry32 — tiny, well-characterised 32-bit PRNG. Deterministic for a
 * given seed on every JS engine (only integer ops + Math.imul).
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit — stable string→seed derivation for labelled sub-streams. */
export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Create a seeded reader. Non-integer seeds are folded through FNV-1a so
 * strings (scenario ids, test names) are usable seeds too.
 */
export function createSeededPrng(seed: number | string): SeededReader {
  const numericSeed = typeof seed === "number"
    ? (Number.isInteger(seed) ? seed >>> 0 : fnv1a32(String(seed)))
    : fnv1a32(seed);
  const next = mulberry32(numericSeed);
  return {
    seed: numericSeed,
    next,
    int(maxExclusive: number): number {
      if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
        throw new RangeError(`int() needs a positive integer bound, got ${maxExclusive}`);
      }
      return Math.floor(next() * maxExclusive);
    },
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new RangeError("pick() of an empty array");
      const index = Math.floor(next() * items.length);
      const value = items[index];
      if (value === undefined) throw new RangeError("pick() index out of range");
      return value;
    },
    shuffle<T>(items: readonly T[]): T[] {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const a = copy[i];
        const b = copy[j];
        if (a === undefined || b === undefined) throw new RangeError("shuffle() index out of range");
        copy[i] = b;
        copy[j] = a;
      }
      return copy;
    },
  };
}

/**
 * Derive a stable sub-seed from a base seed and a label (per-test /
 * per-system streams without manual seed bookkeeping). Deterministic:
 * deriveSeed(20261226, "fixtures") === deriveSeed(20261226, "fixtures").
 */
export function deriveSeed(base: number, label: string): number {
  return fnv1a32(`${base >>> 0}:${label}`);
}

/**
 * Log one seed line so the seed appears in the test output (WBS-006021
 * acceptance; also the C-PROPERTY class rule: the seed is recorded before
 * the run, seed cherry-picking is forbidden).
 */
export function logSeed(context: string, seed: number): void {
  console.log(`[test-utils][seed] ${context} seed=${seed >>> 0}`);
}
