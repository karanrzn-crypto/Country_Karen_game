/**
 * SEEDED VIOLATION fixture #4 for LINT-AIC-WORLD-READ (WBS-034040).
 * Contains exactly ONE forbidden import — the kernel modifier engine
 * (the hidden-modifier/hidden-bonus shortcuts: applying production or
 * income coefficients outside the registered modifier frame). Never
 * imported by product code; consumed by
 * packages/sim-core/tests/ai/no-world-read.test.ts (eslint ignore:false).
 */
import { ModifierRegistry } from "../../src/kernel/modifiers/aggregate.ts";

/** The banned shortcut: registering hidden modifiers from ai. */
export function seededWorldReadModifiers(): string {
  return typeof ModifierRegistry;
}
