/**
 * SEEDED VIOLATION fixture for LINT-DET-ORDER / unordered floating
 * reduction (WBS-002034 — the 5th of the 5 forbidden constructs).
 * Exactly ONE .reduce(+)/.reduce(*) violation. Never imported by product
 * code; consumed by scripts/test-lint-rules.mjs (eslint with ignore:false).
 */
export function seededFloatReductionViolation(values: readonly number[]): number {
  // LINT-DET-ORDER: bare + reduce depends on the array's construction order
  return values.reduce((acc, value) => acc + value, 0);
}
