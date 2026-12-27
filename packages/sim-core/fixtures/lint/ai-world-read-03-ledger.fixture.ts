/**
 * SEEDED VIOLATION fixture #3 for LINT-AIC-WORLD-READ (WBS-034040).
 * Contains exactly ONE forbidden import — the kernel truth ledger (the
 * magic-resources shortcut: reading/mutating balances outside the
 * command pipeline). Never imported by product code; consumed by
 * packages/sim-core/tests/ai/no-world-read.test.ts (eslint ignore:false).
 */
import { AccountStore } from "../../src/kernel/ledger/accounts.ts";

/** The banned shortcut: touching the truth ledger from ai. */
export function seededWorldReadLedger(): string {
  return typeof AccountStore;
}
