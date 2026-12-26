// WBS-006021 seeded lint fixture: Math.random inside packages/test-utils must
// fire LINT-DET-RAND (rule scope extended to the test-utils package so the
// acceptance "0 uses of Math.random in the package (lint)" is enforced by the
// product lint run, not by convention). This file is a test INPUT for
// scripts/test-lint-rules.mjs — it is globally ignored for the product lint.
export function testUtilsRandomViolation(): number {
  return Math.random(); // LINT-DET-RAND violation (seeded helper required)
}
