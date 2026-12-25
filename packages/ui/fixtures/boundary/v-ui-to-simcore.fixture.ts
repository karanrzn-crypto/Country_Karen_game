// SEEDED VIOLATION fixture #1 (WBS-001045): ui -> sim-core is forbidden by
// the ADR-0002 matrix (ui speaks to sim-core only via contracts messages).
// Test input for scripts/test-boundary-rules.mjs; never imported by product code.
import "../../../sim-core/src/index.ts";
