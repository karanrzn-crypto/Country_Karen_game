/**
 * packages/sim-core/src/kernel/detmath.ts — deterministic math helpers for
 * sensitive paths (WBS-002020, ADR-0004 DET-R4, KRN#determinism).
 *
 * Why this module exists: the determinism spike (WBS-002052) MEASURED real
 * cross-runtime divergence in the host's transcendental functions (V8 vs
 * glibc libm: 147 of 4096 sin samples differ, maxRelErr 2.17e-16). Any state
 * hash flowing through host Math.exp/log/pow would therefore diverge between
 * platforms even with identical inputs. These helpers replace them with
 * fixed algorithms built ONLY from IEEE 754 exact operations (+ - * / and
 * exponent-bit surgery; sqrt/min/max/round are correctly rounded per spec),
 * so the same input always produces the same bits everywhere, and results
 * stay within 1e-13 relative of the true value (verified against a 50-digit
 * mpmath reference: tests/fixtures/detmath.golden.json — which ALSO pins the
 * exact output bits for bit-level cross-platform regression).
 *
 * Scope (per task): exp, log, pow and interpolation. Math.sqrt stays allowed
 * everywhere (IEEE 754 correctly rounded). Plotting math is out of scope.
 *
 * Accuracy contract (measured by the golden table):
 *   detExp / detLog: max relative error <= 1e-13 over the tested range
 *   detPow:          max relative error <= 1e-12 (composition of the two)
 *   lerp/invLerp/clamp: pure IEEE operations, zero algorithmic error
 */

/** ln(2) split into hi/lo parts so k*ln2 loses no precision for large |x| (fdlibm split). */
const LN2_HI = 6.93147180369123816490e-01;
const LN2_LO = 1.90821492927058770002e-10;

const EXP_OVERFLOW = 7.09782712893383973096e02; // above: exp(x) = +Inf
const EXP_UNDERFLOW = -7.45133219101941108420e02; // below: exp(x) = 0

/** Shared bit buffer for exponent surgery (module-private, single-threaded kernel). */
const BITS = new Uint32Array(2);
const VIEW = new Float64Array(BITS.buffer);

/**
 * 2^k for -1022 <= k <= 1023, constructed exactly from exponent bits —
 * no host pow, no repeated multiplication.
 */
function pow2(k: number): number {
  if (k === 0) return 1;
  BITS[1] = ((k + 1023) << 20) >>> 0;
  BITS[0] = 0;
  return VIEW[0] as number; // fixed 8-byte buffer — index always valid
}

/** Odd denominators of the atanh series tail: 1/3 .. 1/35 (17 coefficients). */
const ATANH_DENOMS = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35];

/** exp(r) for |r| <= ln2/2 — fixed 12th-order Horner scheme (truncation < 2e-16).
 *  Coefficients 1/1 .. 1/12! accumulated innermost-first: a fixed operation
 *  sequence, identical on every platform (the loop runs a constant number of
 *  iterations over a constant array — no data-dependent ordering). */
function expPoly(r: number): number {
  // 1/n! table for n = 1..12 (12! = 479001600)
  const INV_FACT = [
    1, 1 / 2, 1 / 6, 1 / 24, 1 / 120, 1 / 720,
    1 / 5040, 1 / 40320, 1 / 362880, 1 / 3628800, 1 / 39916800, 1 / 479001600,
  ];
  let acc = INV_FACT[INV_FACT.length - 1] as number;
  for (let i = INV_FACT.length - 2; i >= 0; i--) {
    acc = (INV_FACT[i] as number) + r * acc;
  }
  return 1 + r * acc;
}

/**
 * Deterministic exp(x).
 *
 * Range reduction x = k*ln2 + r with |r| <= ln2/2 (hi/lo split keeps k*ln2
 * exact for the leading bits), fixed polynomial for exp(r), then scaling by
 * 2^k through exponent bits. Over/underflow are decided BEFORE arithmetic so
 * the result never depends on host handling of intermediate infinities.
 */
export function detExp(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  if (x === Number.POSITIVE_INFINITY) return Number.POSITIVE_INFINITY;
  if (x === Number.NEGATIVE_INFINITY) return 0;
  if (x > EXP_OVERFLOW) return Number.POSITIVE_INFINITY;
  if (x < EXP_UNDERFLOW) return 0;

  // k = round(x / ln2) — an integer; Math.round is exact, Math.LN2 is the
  // nearest double to ln2 (exact constant per ECMA-262), so k is identical
  // on every platform and never off by more than the true rounding.
  const k = Math.round(x / Math.LN2);
  const r = (x - k * LN2_HI) - k * LN2_LO;
  const poly = expPoly(r);

  // Scale by 2^k: the exponent field saturates at 1023, so the top exponent
  // (k = 1024) does one exact doubling first; the subnormal tail takes two
  // steps, both inside the normal range. Fixed multiplication order.
  if (k === 1024) return (poly * 2) * pow2(1023);
  if (k >= -1022 && k <= 1023) return poly * pow2(k);
  // k in [-1075, -1023]
  return poly * pow2(-511) * pow2(k + 511);
}

/**
 * atanh series for log(m), m in [1, 2): s = (m-1)/(m+1) in [0, 1/3],
 * log(m) = 2*atanh(s); innermost-first Horner over ATANH_DENOMS — a fixed
 * operation sequence (trunc < 1e-17).
 */
function logMantissa(m: number): number {
  const s = (m - 1) / (m + 1);
  const s2 = s * s;
  let acc = 1 / (ATANH_DENOMS[ATANH_DENOMS.length - 1] as number);
  for (let i = ATANH_DENOMS.length - 2; i >= 0; i--) {
    acc = 1 / (ATANH_DENOMS[i] as number) + s2 * acc;
  }
  return 2 * s * (1 + s2 * acc);
}

/**
 * Deterministic log(x) for x > 0. Returns NaN for x <= 0 / NaN — a named
 * precondition; kernel callers guard before calling (E-FAULT on violation).
 *
 * Exact exponent extraction via bit surgery: x = m * 2^e with m in [1, 2),
 * log(x) = e*ln2 + log(m). Subnormals are normalised by one exact 2^52
 * scale step first, with the exponent bookkeeping folded into e.
 */
export function detLog(x: number): number {
  if (Number.isNaN(x) || x <= 0) return Number.NaN;
  if (x === Number.POSITIVE_INFINITY) return Number.POSITIVE_INFINITY;

  VIEW[0] = x;
  let biased = ((BITS[1] as number) >>> 20) & 0x7ff;
  let e: number;
  if (biased === 0) {
    // subnormal: x*2^52 is normal; strip factor via exponent reset
    VIEW[0] = x * 0x10000000000000; // 2^52, exact
    biased = ((BITS[1] as number) >>> 20) & 0x7ff;
    e = biased - 1023 - 52;
  } else {
    e = biased - 1023;
  }
  // force exponent field to 0 -> m in [1, 2), exact
  BITS[1] = ((BITS[1] as number) & 0x800fffff) | (1023 << 20);
  const m = VIEW[0] as number;

  return e * LN2_HI + ((e * LN2_LO) + logMantissa(m));
}

/**
 * Deterministic pow(b, e) = detExp(e * detLog(b)) for b > 0.
 * NaN for b <= 0 (named precondition); b === 1 -> 1; b === 0 -> 0 for e > 0.
 */
export function detPow(b: number, e: number): number {
  if (Number.isNaN(b) || Number.isNaN(e)) return Number.NaN;
  if (b === 1) return 1;
  if (b === 0) return e > 0 ? 0 : Number.NaN;
  if (b < 0) return Number.NaN;
  return detExp(e * detLog(b));
}

/** Linear interpolation — pure IEEE operations in a fixed sequence. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Inverse interpolation: the fraction t with lerp(a, b, t) === v. */
export function invLerp(a: number, b: number, v: number): number {
  return (v - a) / (b - a);
}

/** Clamp v into [lo, hi] — min/max are exact IEEE operations. */
export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}
