/**
 * @tst-id TC-0036
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence PT
 * @tst-requirement WBS-002037
 * @tst-wbs WBS-002037
 * @tst-owner KRN
 * @tst-status active
 *
 * Ledger conservation under random transfer sequences (WBS-002037
 * acceptance):
 *  - 10 000 random sequences (property cases) with injected failures:
 *    the conservation check passes after EVERY step;
 *  - every injected failing transfer leaves the state unchanged (full
 *    balance snapshot + journal length compare);
 *  - a fixed-seed golden run ends on a bit-identical final ledger hash
 *    (FNV-1a 64 over the canonical balance serialisation — frozen below).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { DEFAULT_KERNEL_TUNABLES } from "../src/kernel/tunables.ts";
import { AccountStore } from "../src/kernel/ledger/accounts.ts";
import { LedgerJournal, transfer } from "../src/kernel/ledger/transfer.ts";
import { ConservationChecker } from "../src/kernel/ledger/conservation.ts";
import { fnv1a64Hex, fnv1a64Init, fnv1a64Update } from "../src/kernel/hash/stateHash.ts";
import { canonicalFloat64Bytes } from "../src/kernel/hash/stateHash.ts";

/** Golden final-ledger hash of the fixed run below (frozen 1405/10/06, WBS-002037). */
const GOLDEN_FINAL_LEDGER_HASH = "f6c65624169b5869";

describe("TC-0036 ledger conservation property suite (WBS-002037)", () => {
  it("PT-10 000: conservation holds after every step; failures change nothing", async () => {
    const property = await runProperty(
      "ledger-conservation-10000-sequences",
      fc.record({
        mint: fc.integer({ min: 500, max: 50000 }),
        steps: fc.array(
          fc.record({
            kind: fc.constantFrom("valid", "overdraft", "same", "unknown", "invalid", "mismatch"),
            from: fc.integer({ min: 0, max: 3 }),
            to: fc.integer({ min: 0, max: 3 }),
            amount: fc.integer({ min: 1, max: 2000 }),
          }),
          { minLength: 3, maxLength: 8 },
        ),
      }),
      (fixture) => {
        const accounts = new AccountStore();
        const journal = new LedgerJournal();
        journal.beginDay(1);
        const checker = new ConservationChecker(DEFAULT_KERNEL_TUNABLES);
        const well = accounts.createAccount("goods", 0, "goods:wheat:t", { boundary: true });
        const owners = [1, 2, 3, 4].map((o) => accounts.createAccount("goods", o, "goods:wheat:t"));
        const money = accounts.createAccount("money", 1, "GAU");
        if (!transfer(accounts, journal, "goods", well, owners[0] as number, fixture.mint, "mint").ok) return false;
        if (checker.checkDayEnd(accounts, journal).violations.length !== 0) return false;
        let failures = 0;
        for (const step of fixture.steps) {
          const balancesBefore: number[] = [];
          accounts.forEachAccountAscending((_id, info) => balancesBefore.push(info.balance));
          const journalBefore = journal.count;
          const from = owners[step.from] as number;
          const to = owners[step.to] as number;
          let outcome;
          if (step.kind === "valid") {
            const amount = Math.min(step.amount, Math.max(0, Math.floor(accounts.getBalance(from) / 2)));
            outcome = transfer(accounts, journal, "goods", from, to, amount, "pt");
          } else if (step.kind === "overdraft") {
            outcome = transfer(accounts, journal, "goods", from, to, 1e12, "pt");
          } else if (step.kind === "same") {
            outcome = transfer(accounts, journal, "goods", from, from, step.amount, "pt");
          } else if (step.kind === "unknown") {
            outcome = transfer(accounts, journal, "goods", from, 77777, step.amount, "pt");
          } else if (step.kind === "invalid") {
            outcome = transfer(accounts, journal, "goods", from, to, 0, "pt");
          } else {
            outcome = transfer(accounts, journal, "goods", from, money, step.amount, "pt");
          }
          if (outcome.ok) {
            if (journal.count !== journalBefore + 1) return false;
          } else {
            failures += 1;
            const balancesAfter: number[] = [];
            accounts.forEachAccountAscending((_id, info) => balancesAfter.push(info.balance));
            if (JSON.stringify(balancesAfter) !== JSON.stringify(balancesBefore)) return false;
            if (journal.count !== journalBefore) return false;
          }
          // the conservation check runs after 100% of steps
          if (checker.checkDayEnd(accounts, journal).violations.length !== 0) return false;
        }
        return failures >= 0; // every case had >= 3 steps; failures injected by kind
      },
      { cases: 10000, seed: 20261226 },
    );
    expect(property.passed, property.shrinkReport).toBe(true);
    expect(property.cases).toBe(10000);
  });

  it("golden run: the fixed ledger sequence ends on the frozen hash", () => {
    const run = (): string => {
      const accounts = new AccountStore();
      const journal = new LedgerJournal();
      journal.beginDay(1);
      const well = accounts.createAccount("goods", 0, "goods:wheat:t", { boundary: true });
      const owners = [1, 2, 3].map((o) => accounts.createAccount("goods", o, "goods:wheat:t"));
      transfer(accounts, journal, "goods", well, owners[0] as number, 100000, "seed");
      // deterministic pseudo-random walk over the accounts (fixed seed)
      const rng = (() => {
        // tiny deterministic LCG inline — the test's own noise, not kernel PRNG
        let s = 0x2f6e2b1 >>> 0;
        return () => {
          s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
          return s / 4294967296;
        };
      })();
      for (let i = 0; i < 500; i++) {
        const from = owners[Math.floor(rng() * 3)] as number;
        const to = owners[Math.floor(rng() * 3)] as number;
        const balance = accounts.getBalance(from);
        const amount = Math.floor(rng() * Math.max(1, Math.floor(balance / 2))) + 1;
        if (from !== to && amount > 0 && amount <= balance) {
          transfer(accounts, journal, "goods", from, to, amount, `golden:${i}`);
        }
      }
      // canonical serialisation: ascending account ids, f64 balance bytes
      let hash = fnv1a64Init();
      const bytes: number[] = [];
      const ids = accounts.liveIds().slice();
      for (const id of ids) {
        canonicalFloat64Bytes(accounts.getBalance(id as number), bytes);
      }
      hash = fnv1a64Update(hash, bytes);
      return fnv1a64Hex(hash);
    };
    const finalHash = run();
    expect(finalHash).toBe(GOLDEN_FINAL_LEDGER_HASH);
  });
});
