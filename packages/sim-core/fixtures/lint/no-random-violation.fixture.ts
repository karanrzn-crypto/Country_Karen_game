/**
 * SEEDED VIOLATION fixture #2 for LINT-DET-RAND (WBS-001044 acceptance).
 * Contains exactly ONE entropy violation. Never imported by product code;
 * consumed by scripts/test-lint-rules.mjs (eslint with ignore:false).
 */
export function seededRandomViolation(): number {
  return Math.random(); // LINT-DET-RAND: forbidden entropy in sim-core
}
