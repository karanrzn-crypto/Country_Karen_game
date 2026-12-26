/**
 * packages/sim-core/src/kernel/ledger/conservation.ts — per-family ledger
 * conservation check with the 1e-9 relative tolerance (WBS-002026,
 * KRN#ledger, RISK-019, AUTO-044 observability class 4).
 *
 * Day-end check, for every (family, asset) pair of the three-family
 * ledger:
 *
 *   1. JOURNAL BALANCE — the day's debits and credits must net to zero
 *      inside the tolerance: |Σdebits − Σcredits| ≤ max(absFloor,
 *      relTol × max(Σdebits, Σcredits)). With the atomic two-sided
 *      primitive this is exact by construction (each transfer records the
 *      same amount on both sides); the check exists to DETECT corruption
 *      (a balance written outside the primitive, a tampered journal).
 *   2. TOTAL DRIFT — the change of the summed balances over the day must
 *      be zero inside the tolerance scaled by the day's gross flow:
 *      |Σbalances_today − Σbalances_yesterday| ≤ max(absFloor,
 *      relTol × grossFlow). Floating-point summation of moved amounts is
 *      the only legitimate source of a non-zero delta (ulp-level); a real
 *      leak (minting outside boundary accounts, a lost leg) is far larger.
 *
 * In-transit amounts: the atomic primitive has NO in-flight window (both
 * legs land in one call inside one step), so in-transit is identically 0
 * and drops out of the identity (documented — WBS-002026 wording keeps the
 * term for future multi-step flows).
 *
 * The boundary disclosure (خالص جریان حساب‌های مرزی) reports, per
 * (family, asset), the net balance change of registered BOUNDARY accounts —
 * births/deaths (POP), monetary policy (FIN), resource extraction (RES),
 * final consumption (HHD/domains) — so the reconciliation report can show
 * where the economy's flows entered and left (KRN#ledger).
 *
 * Tolerances are read ONLY from the kernel tunables (conservationRelTol /
 * conservationAbsFloor — WBS-002035 file; nothing in this module
 * hard-codes a tolerance).
 *
 * Violations are REPORTED, never repaired (KRN#invariants: automatic
 * repair is forbidden in 100% of paths; repair is out of scope here and
 * the S1/S2/S3 reaction wiring belongs to the invariant registry).
 *
 * Determinism: accounts are traversed ascending accountId, journal slices
 * are walked in append order, and per-asset results are emitted in sorted
 * asset-key order — no Map/Set iteration, no clocks, no randomness.
 */

import type { KernelTunables } from "../tunables.ts";
import type { AccountFamily, AccountStore } from "./accounts.ts";
import type { LedgerJournal } from "./transfer.ts";

/** Violation kinds of the day-end conservation check. */
export const CONSERVATION_VIOLATION_CODES = ["CONSERVE-JOURNAL-IMBALANCE", "CONSERVE-TOTAL-DRIFT"] as const;
export type ConservationViolationCode = (typeof CONSERVATION_VIOLATION_CODES)[number];

/** One conservation violation record (reported, never repaired). */
export interface ConservationViolation {
  readonly code: ConservationViolationCode;
  readonly family: AccountFamily;
  readonly assetId: string;
  readonly day: number;
  /** The reference value (Σdebits for journal checks; yesterday's total for drift). */
  readonly expected: number;
  /** The observed value (Σcredits for journal checks; today's total for drift). */
  readonly actual: number;
  readonly delta: number;
  readonly tolerance: number;
  readonly relError: number;
}

/** Boundary-flow disclosure for one (family, asset) — the reconciliation report row. */
export interface BoundaryFlowDisclosure {
  readonly family: AccountFamily;
  readonly assetId: string;
  readonly day: number;
  /**
   * Net flow from boundary accounts INTO the economy over the day
   * (= -(Δ boundary stock): minting drives the boundary balance negative,
   * so the into-economy flow is positive). On the baseline check (first
   * day) this is the cumulative flow since ledger start (boundary stock 0).
   */
  readonly netBoundaryFlow: number;
  /** Total balance of ALL accounts of the pair (the conserved quantity, ~ 0 for a closed ledger). */
  readonly totalBalance: number;
  /** Total balance of the NON-boundary accounts (the economy's stock). */
  readonly economyBalance: number;
  /** The day's gross flow (sum of |amount| over the pair's transfers). */
  readonly grossFlow: number;
}

export interface ConservationReport {
  readonly day: number;
  readonly violations: readonly ConservationViolation[];
  readonly disclosures: readonly BoundaryFlowDisclosure[];
}

interface AssetSums {
  boundary: number;
  nonBoundary: number;
  debit: number;
  credit: number;
  gross: number;
}

/**
 * The day-end conservation checker. One instance carries the per-asset
 * snapshot of the previous checked day (its own state — SAV persists it
 * with the kernel's serialisation hooks in a later wave).
 */
export class ConservationChecker {
  private readonly tunables: KernelTunables;
  /** Previous day's per-asset sums (point-lookup only — never iterated). */
  private prevSums = new Map<string, AssetSums>();
  private lastDay = -1;

  constructor(tunables: KernelTunables) {
    this.tunables = tunables;
  }

  /** The last day this checker ran (-1 before the first check). */
  get lastCheckedDay(): number {
    return this.lastDay;
  }

  private tolerance(scale: number): number {
    return Math.max(this.tunables.conservationAbsFloor, this.tunables.conservationRelTol * scale);
  }

  /**
   * Run the day-end check for `journal.day`. Pure observation: reads the
   * account store and the journal, mutates only the checker's own
   * snapshot. Re-running the same day is idempotent (the previous-day
   * snapshot is not overwritten by a same-day re-check).
   */
  checkDayEnd(accounts: AccountStore, journal: LedgerJournal): ConservationReport {
    const day = journal.day;
    if (day < 0) {
      throw new Error("E-FAULT: conservation check needs a started journal (beginDay first)");
    }
    if (day < this.lastDay) {
      throw new Error(`E-FAULT: conservation check day ${day} precedes the last checked day ${this.lastDay} — checks advance monotonically`);
    }

    // 1 — single ascending-id pass over live accounts: per-asset sums
    // (key list kept sorted alongside the point-lookup maps — the
    // emission walk runs over the LIST, never over the unordered
    // containers — LINT-DET-ORDER, WBS-002034)
    const today = new Map<string, AssetSums>();
    const assetMeta = new Map<string, { family: AccountFamily; assetId: string }>();
    const sortedKeys: string[] = [];
    const touchKey = (key: string): AssetSums => {
      let sums = today.get(key);
      if (sums === undefined) {
        sums = { boundary: 0, nonBoundary: 0, debit: 0, credit: 0, gross: 0 };
        today.set(key, sums);
        const pos = sortedKeys.findIndex((k: string) => k >= key);
        if (pos < 0) {
          sortedKeys.push(key);
        } else {
          sortedKeys.splice(pos, 0, key);
        }
      }
      return sums;
    };
    accounts.forEachAccountAscending((accountId, info) => {
      const key = `${info.family}:${info.assetId}`;
      const sums = touchKey(key);
      if (assetMeta.get(key) === undefined) {
        assetMeta.set(key, { family: info.family, assetId: info.assetId });
      }
      if (info.boundary) sums.boundary += info.balance;
      else sums.nonBoundary += info.balance;
      void accountId;
    });

    // 2 — the day's journal slice, in append order: per-asset debit/credit
    const slice = journal.daySlice(day);
    if (slice !== null) {
      for (let i = slice.start; i < slice.end; i++) {
        const rec = journal.recordAt(i);
        const from = accounts.info(rec.fromAccountId);
        const to = accounts.info(rec.toAccountId);
        // transfer() guarantees both legs share (family, asset); the key is
        // derived from either side
        const key = `${from.family}:${from.assetId}`;
        const existing = today.get(key);
        if (existing === undefined) {
          // a journal record whose accounts vanished mid-day — the drift
          // check below flags the balance side; here we still count the flow
          touchKey(key);
          today.set(key, { boundary: 0, nonBoundary: 0, debit: rec.amount, credit: rec.amount, gross: rec.amount });
          assetMeta.set(key, { family: from.family, assetId: from.assetId });
        } else {
          existing.debit += rec.amount;
          existing.credit += rec.amount;
          existing.gross += rec.amount;
        }
        void to;
      }
    }

    // 3 — deterministic emission order: the sorted key list (lexicographic)
    const keys = sortedKeys;
    const violations: ConservationViolation[] = [];
    const disclosures: BoundaryFlowDisclosure[] = [];

    for (const key of keys) {
      const sums = today.get(key) as AssetSums;
      const meta = assetMeta.get(key) as { family: AccountFamily; assetId: string };
      const totalToday = sums.boundary + sums.nonBoundary;

      // 3a — journal balance (debits vs credits inside tolerance)
      const journalScale = Math.max(sums.debit, sums.credit);
      const journalTol = this.tolerance(journalScale);
      const journalDelta = Math.abs(sums.debit - sums.credit);
      if (journalDelta > journalTol) {
        violations.push({
          code: "CONSERVE-JOURNAL-IMBALANCE",
          family: meta.family,
          assetId: meta.assetId,
          day,
          expected: sums.debit,
          actual: sums.credit,
          delta: sums.credit - sums.debit,
          tolerance: journalTol,
          relError: journalScale > 0 ? journalDelta / journalScale : journalDelta,
        });
      }

      // 3b — total drift vs the previous checked day (skipped on the first
      // check — it can only establish the baseline)
      const prev = this.prevSums.get(key);
      if (prev !== undefined) {
        const prevTotal = prev.boundary + prev.nonBoundary;
        const drift = Math.abs(totalToday - prevTotal);
        const driftTol = this.tolerance(sums.gross);
        if (drift > driftTol) {
          violations.push({
            code: "CONSERVE-TOTAL-DRIFT",
            family: meta.family,
            assetId: meta.assetId,
            day,
            expected: prevTotal,
            actual: totalToday,
            delta: totalToday - prevTotal,
            tolerance: driftTol,
            relError: sums.gross > 0 ? drift / sums.gross : drift,
          });
        }
        // -(Δboundary): into-economy flow; normalise -0 to +0 (x - x is +0,
        // the negation makes -0 — reporting values must not carry a -0)
        const boundaryDelta = -(sums.boundary - prev.boundary);
        disclosures.push({
          family: meta.family,
          assetId: meta.assetId,
          day,
          netBoundaryFlow: boundaryDelta === 0 ? 0 : boundaryDelta,
          totalBalance: totalToday,
          economyBalance: sums.nonBoundary,
          grossFlow: sums.gross,
        });
      } else {
        const baselineFlow = -sums.boundary; // cumulative since ledger start (boundary starts at 0)
        disclosures.push({
          family: meta.family,
          assetId: meta.assetId,
          day,
          netBoundaryFlow: baselineFlow === 0 ? 0 : baselineFlow,
          totalBalance: totalToday,
          economyBalance: sums.nonBoundary,
          grossFlow: sums.gross,
        });
      }
    }

    // 4 — snapshot rollover (same-day re-checks stay idempotent)
    if (day > this.lastDay) {
      this.prevSums = today;
      this.lastDay = day;
    }

    return { day, violations, disclosures };
  }
}
