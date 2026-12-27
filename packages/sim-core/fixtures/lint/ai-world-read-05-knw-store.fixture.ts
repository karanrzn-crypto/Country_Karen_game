/**
 * SEEDED VIOLATION fixture #5 for LINT-AIC-WORLD-READ (WBS-034040).
 * Contains exactly ONE forbidden import — the raw KNW store (bypassing
 * the observer-centred view contract: staleness/visibility rules exist
 * precisely so an estimate is never consumed as reality, AUTO-040).
 * Never imported by product code; consumed by
 * packages/sim-core/tests/ai/no-world-read.test.ts (eslint ignore:false).
 */
import { KnowledgeStore } from "../../src/knowledge/store.ts";

/** The banned shortcut: reading raw knowledge rows instead of views. */
export function seededWorldReadKnwStore(): string {
  return typeof KnowledgeStore;
}
