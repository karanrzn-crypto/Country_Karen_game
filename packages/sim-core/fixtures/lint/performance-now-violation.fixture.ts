/**
 * SEEDED VIOLATION fixture for LINT-DET-DATE / performance.now
 * (WBS-002034 — the 3rd of the 5 forbidden constructs). Exactly ONE
 * wall-clock violation. Never imported by product code; consumed by
 * scripts/test-lint-rules.mjs (eslint with ignore:false).
 */
export function seededPerformanceNowViolation(): number {
  return performance.now(); // LINT-DET-DATE: forbidden wall clock in sim-core
}
