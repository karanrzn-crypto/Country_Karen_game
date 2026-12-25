/**
 * SEEDED VIOLATION fixture #1 for LINT-DET-DATE (WBS-001044 acceptance).
 * Contains exactly ONE wall-clock violation. Never imported by product code;
 * consumed by scripts/test-lint-rules.mjs (eslint with ignore:false).
 */
export function seededDateViolation(): number {
  return Date.now(); // LINT-DET-DATE: forbidden wall clock in sim-core
}
