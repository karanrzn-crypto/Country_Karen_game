/**
 * SEEDED VIOLATION fixture #1 for LINT-AIC-WORLD-READ (WBS-034040
 * acceptance: "rule fails 100% of 5 seeded forbidden imports").
 * Contains exactly ONE forbidden import — the raw kernel SoA allocator
 * (the omniscient-map shortcut of AIC#fairness). Never imported by
 * product code; consumed by packages/sim-core/tests/ai/no-world-read.test.ts
 * (eslint with ignore:false).
 */
import { SoaStore } from "../../src/kernel/soa.ts";

/** The banned shortcut: reading world columns straight from the raw store. */
export function seededWorldReadSoa(): string {
  return typeof SoaStore;
}
