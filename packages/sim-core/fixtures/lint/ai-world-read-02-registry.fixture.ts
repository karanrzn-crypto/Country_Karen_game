/**
 * SEEDED VIOLATION fixture #2 for LINT-AIC-WORLD-READ (WBS-034040).
 * Contains exactly ONE forbidden import — the kernel entity registry
 * (walk/scan world entities from the ai package). Never imported by
 * product code; consumed by
 * packages/sim-core/tests/ai/no-world-read.test.ts (eslint ignore:false).
 */
import { EntityStore } from "../../src/kernel/registry.ts";

/** The banned shortcut: scanning the world entity registry. */
export function seededWorldReadRegistry(): string {
  return typeof EntityStore;
}
