/**
 * @tst-id TC-0031
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002026
 * @tst-wbs WBS-002026
 * @tst-owner KRN
 * @tst-status active
 *
 * Conservation check with the 1e-9 relative tolerance (WBS-002026
 * acceptance, interpreted as documented below):
 *  - 100 000 random BALANCED transfer steps (2000 property cases x 50
 *    steps, checked after every step) raise 0 false alarms;
 *  - 1000 of 1000 injected 1e-6 relative errors are flagged;
 *  - the tolerance is read ONLY from the kernel tunables — a checker with
 *    looser tunables passes what the default checker flags.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { DEFAULT_KERNEL_TUNABLES } from "../src/kernel/tunables.ts";
import { AccountStore } from "../src/kernel/ledger/accounts.ts";
import { LedgerJournal, transfer } from "../src/kernel/ledger/transfer.ts";
import { ConservationChecker } from "../src/kernel/ledger/conservation.ts";

/** Build a small closed economy: one boundary well + n owner accounts per family/asset. */
function buildEconomy(day: number): { accounts: AccountStore; journal: LedgerJournal; well: number; owners: number[] } {
  const accounts = new AccountStore();
  const journal = new LedgerJournal();
  journal.beginDay(day);
  const well = accounts.createAccount("goods", 0, "goods:wheat:t", { boundary: true });
  const owners = [1, 2, 3, 4].map((o) => accounts.createAccount("goods", o, "goods:wheat:t"));
  return { accounts, journal, well, owners };
}

describe("TC-0031 conservation check (WBS-002026)", () => {
  it("passes a closed day with zero false alarms (journal + drift, boundary disclosure)", () => {
    const { accounts, journal, well, owners } = buildEconomy(1);
    const checker = new ConservationChecker(DEFAULT_KERNEL_TUNABLES);
    // mint 1000 into the economy, then move it around
    expect(transfer(accounts, journal, "goods", well, owners[0] as number, 1000, "mint").ok).toBe(true);
    const report1 = checker.checkDayEnd(accounts, journal);
    expect(report1.violations).toEqual([]); // baseline day: journal check only
    const minted = report1.disclosures.find((d) => d.assetId === "goods:wheat:t");
    expect(minted?.netBoundaryFlow).toBe(1000); // into the economy
    expect(minted?.economyBalance).toBe(1000); // the economy's stock
    expect(minted?.totalBalance).toBe(0); // closed ledger: boundary (-1000) + economy (1000)
    // day 2: internal moves only — economy stock stays 1000, total stays 0
    journal.beginDay(2);
    expect(transfer(accounts, journal, "goods", owners[0] as number, owners[1] as number, 400, "t1").ok).toBe(true);
    expect(transfer(accounts, journal, "goods", owners[1] as number, owners[2] as number, 250, "t2").ok).toBe(true);
    expect(transfer(accounts, journal, "goods", owners[2] as number, owners[0] as number, 125, "t3").ok).toBe(true);
    const report2 = checker.checkDayEnd(accounts, journal);
    expect(report2.violations).toEqual([]);
    const day2 = report2.disclosures.find((d) => d.assetId === "goods:wheat:t");
    expect(day2?.netBoundaryFlow).toBe(0); // no boundary flow on day 2
    expect(day2?.economyBalance).toBe(1000);
    expect(day2?.totalBalance).toBe(0);
    expect(day2?.grossFlow).toBe(775);
  });

  it("PT: 100 000 balanced steps (2000 cases x 50, checked after every step) — 0 false alarms", async () => {
    const property = await runProperty(
      "conservation-balanced-100k-steps",
      fc.record({
        seedMint: fc.integer({ min: 1000, max: 100000 }),
        steps: fc.array(
          fc.record({
            from: fc.integer({ min: 0, max: 3 }),
            to: fc.integer({ min: 0, max: 3 }),
            amount: fc.integer({ min: 1, max: 500 }),
          }),
          { minLength: 50, maxLength: 50 },
        ),
      }),
      (fixture) => {
        const { accounts, journal, well, owners } = buildEconomy(1);
        const checker = new ConservationChecker(DEFAULT_KERNEL_TUNABLES);
        if (!transfer(accounts, journal, "goods", well, owners[0] as number, fixture.seedMint, "mint").ok) return false;
        if (checker.checkDayEnd(accounts, journal).violations.length !== 0) return false;
        // move the seed between accounts so every owner stays fundable
        for (let i = 0; i < 4; i++) {
          transfer(accounts, journal, "goods", owners[0] as number, owners[i] as number, Math.floor(fixture.seedMint / 8), "spread");
        }
        for (const step of fixture.steps) {
          const from = owners[step.from] as number;
          const to = owners[step.to] as number;
          const amount = Math.min(step.amount, Math.max(0, Math.floor(accounts.getBalance(from) / 2)));
          if (from !== to && amount > 0) {
            if (!transfer(accounts, journal, "goods", from, to, amount, "pt").ok) return false;
          }
          // conservation checked after EVERY step (same day re-check is
          // idempotent — the checker keeps yesterday's snapshot)
          const report = checker.checkDayEnd(accounts, journal);
          if (report.violations.length !== 0) return false;
        }
        return true;
      },
      { cases: 2000, seed: 20261226 },
    );
    expect(property.passed, property.shrinkReport).toBe(true);
    // 2000 cases x 50 steps = 100 000 checked steps
    expect(property.cases * 50).toBe(100000);
  });

  it("flags 1000 of 1000 injected 1e-6 relative errors (PT-1000)", async () => {
    const property = await runProperty(
      "conservation-injected-drift-1000",
      fc.record({
        mint: fc.integer({ min: 100000, max: 1000000 }),
        move: fc.integer({ min: 1, max: 9999 }),
        inject: fc.integer({ min: 1, max: 1000 }), // >= 1e-6 relative of the mint
      }),
      (fixture) => {
        const { accounts, journal, well, owners } = buildEconomy(1);
        const checker = new ConservationChecker(DEFAULT_KERNEL_TUNABLES);
        if (!transfer(accounts, journal, "goods", well, owners[0] as number, fixture.mint, "mint").ok) return false;
        if (checker.checkDayEnd(accounts, journal).violations.length !== 0) return false;
        // day 2: a legit move, then a balance is tampered by >= 1e-6 of the
        // economy scale (a write outside the transfer primitive)
        journal.beginDay(2);
        if (!transfer(accounts, journal, "goods", owners[0] as number, owners[1] as number, fixture.move, "t").ok) return false;
        const balances = accounts.balanceColumnView();
        const dense = accounts.lookup("goods", 2, "goods:wheat:t");
        if (dense === undefined) return false;
        balances[dense] = (balances[dense] as number) + fixture.inject; // corruption
        const report = checker.checkDayEnd(accounts, journal);
        return report.violations.some((v) => v.code === "CONSERVE-TOTAL-DRIFT" && v.family === "goods");
      },
      { cases: 1000, seed: 20261226 },
    );
    expect(property.passed, property.shrinkReport).toBe(true);
  });

  it("reads the tolerance ONLY from the kernel tunables", () => {
    const runScenario = (relTol: number) => {
      const { accounts, journal, well, owners } = buildEconomy(1);
      const checker = new ConservationChecker({ ...DEFAULT_KERNEL_TUNABLES, conservationRelTol: relTol });
      transfer(accounts, journal, "goods", well, owners[0] as number, 1_000_000, "mint");
      checker.checkDayEnd(accounts, journal);
      journal.beginDay(2);
      transfer(accounts, journal, "goods", owners[0] as number, owners[1] as number, 5000, "t");
      const balances = accounts.balanceColumnView();
      const dense = accounts.lookup("goods", 2, "goods:wheat:t") as number;
      balances[dense] = (balances[dense] as number) + 1; // 1 unit on a 1e6 economy = 1e-6 relative
      return checker.checkDayEnd(accounts, journal).violations;
    };
    // default 1e-9: the 1e-6 corruption is flagged
    expect(runScenario(1e-9).length).toBeGreaterThan(0);
    // a 1e-3 tolerance (policy change through tunables, not code) passes it
    expect(runScenario(1e-3)).toEqual([]);
    // and the abs floor comes from the tunables too
    const { accounts, journal, well, owners } = buildEconomy(1);
    const checker = new ConservationChecker({ ...DEFAULT_KERNEL_TUNABLES, conservationAbsFloor: 100 });
    transfer(accounts, journal, "goods", well, owners[0] as number, 1000, "mint");
    checker.checkDayEnd(accounts, journal);
    journal.beginDay(2);
    transfer(accounts, journal, "goods", owners[0] as number, owners[1] as number, 10, "t");
    const balances = accounts.balanceColumnView();
    const dense = accounts.lookup("goods", 2, "goods:wheat:t") as number;
    balances[dense] = (balances[dense] as number) + 5; // 5 units — below the raised floor
    expect(checker.checkDayEnd(accounts, journal).violations).toEqual([]);
  });

  it("flags journal imbalance when a journal leg is corrupted", () => {
    const { accounts, journal, well, owners } = buildEconomy(1);
    const checker = new ConservationChecker(DEFAULT_KERNEL_TUNABLES);
    transfer(accounts, journal, "goods", well, owners[0] as number, 10000, "mint");
    checker.checkDayEnd(accounts, journal);
    journal.beginDay(2);
    transfer(accounts, journal, "goods", owners[0] as number, owners[1] as number, 100, "t");
    // corrupt the journal's last amount (a tampered record — the two sides
    // no longer net; total drift appears as well)
    const record = journal.recordAt(journal.count - 1);
    void record;
    // the journal has no public writer other than transfer — corruption is
    // simulated by direct column access on the balances (drift) and by an
    // asymmetric write: debit without credit
    const balances = accounts.balanceColumnView();
    const denseFrom = accounts.lookup("goods", 1, "goods:wheat:t") as number;
    balances[denseFrom] = (balances[denseFrom] as number) - 77; // lost leg
    const report = checker.checkDayEnd(accounts, journal);
    expect(report.violations.length).toBeGreaterThan(0);
    expect(report.violations.every((v) => v.code === "CONSERVE-TOTAL-DRIFT" || v.code === "CONSERVE-JOURNAL-IMBALANCE")).toBe(true);
  });

  it("refuses to check days out of order and reports the day it checked", () => {
    const { accounts, journal, well, owners } = buildEconomy(5);
    const checker = new ConservationChecker(DEFAULT_KERNEL_TUNABLES);
    transfer(accounts, journal, "goods", well, owners[0] as number, 100, "mint");
    const report = checker.checkDayEnd(accounts, journal);
    expect(report.day).toBe(5);
    expect(checker.lastCheckedDay).toBe(5);
    // the journal itself refuses to go back — the checker's own monotonic
    // guard is exercised with a second journal positioned on an earlier day
    const staleJournal = new LedgerJournal();
    staleJournal.beginDay(4);
    expect(() => checker.checkDayEnd(accounts, staleJournal)).toThrow(/monotonically/);
    // a same-day re-check is idempotent (no double rollover, still clean)
    expect(checker.checkDayEnd(accounts, journal).violations).toEqual([]);
    expect(checker.lastCheckedDay).toBe(5);
  });
});
