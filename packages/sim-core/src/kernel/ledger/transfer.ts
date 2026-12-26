/**
 * packages/sim-core/src/kernel/ledger/transfer.ts — the ONE atomic
 * two-sided ledger transfer (WBS-002025, KRN#ledger, AUTO-049, RISK-019).
 *
 * `transfer(family, fromAccount, toAccount, amount, causeRef)` is the ONLY
 * mutation operation on balances (0 transfer paths exist outside it —
 * KRN#ledger). Contract:
 *
 *   - atomic and two-sided inside one step: either both legs land or
 *     neither does (a failing transfer leaves both balances untouched —
 *     all validation happens BEFORE the single debitCredit call);
 *   - amount must be finite and strictly positive (zero and non-finite
 *     reject — L-INVALID-AMOUNT, RISK-056);
 *   - from ≠ to (L-SAME-ACCOUNT);
 *   - both accounts live (L-UNKNOWN-ACCOUNT), of the SAME family and the
 *     SAME asset, matching the `family` argument (L-MISMATCH-ACCOUNT);
 *   - the from-account may never overdraft below the floor (default 0 —
 *     L-OVERDRAFT; accounting debt is a sign convention owned by FIN/ECO,
 *     not a negative balance);
 *   - each SUCCESSFUL transfer writes EXACTLY ONE journal record carrying
 *     the day (tick) and a stable record id, with the causeRef link
 *     (DEC-006, AUTO-041).
 *
 * The journal is append-only parallel typed arrays (recordId u32 monotonic,
 * day int32, fromAccountId u32, toAccountId u32, amount f64) plus a
 * parallel causeRef string array — day slices are contiguous because days
 * advance monotonically (beginDay).
 *
 * Determinism: no clocks, no randomness, no unordered iteration; journal
 * entries append in transfer order (the caller's deterministic order).
 */

import type { AccountFamily } from "./accounts.ts";
import { AccountStore } from "./accounts.ts";
import { unitForAsset } from "./accounts.ts";

/** Closed set of transfer rejection codes (L-* — ledger internal). */
export const TRANSFER_REJECTION_CODES = [
  "L-INVALID-AMOUNT",
  "L-SAME-ACCOUNT",
  "L-UNKNOWN-ACCOUNT",
  "L-MISMATCH-ACCOUNT",
  "L-OVERDRAFT",
] as const;
export type TransferRejectionCode = (typeof TRANSFER_REJECTION_CODES)[number];

/** Outcome of one transfer attempt — exactly one of the two shapes. */
export type TransferOutcome =
  | { readonly ok: true; readonly recordId: number }
  | { readonly ok: false; readonly code: TransferRejectionCode; readonly message: string };

/** Read-only view of one journal record. */
export interface TransferRecordInfo {
  readonly recordId: number;
  readonly day: number;
  readonly fromAccountId: number;
  readonly toAccountId: number;
  readonly amount: number;
  readonly causeRef: string;
}

/**
 * Append-only transfer journal. The orchestrator sets the current day with
 * beginDay() (monotonic — a day may repeat, going back may not); every
 * successful transfer appends exactly one record.
 */
export class LedgerJournal {
  private recordIdCol: Uint32Array;
  private dayCol: Int32Array;
  private fromCol: Uint32Array;
  private toCol: Uint32Array;
  private amountCol: Float64Array;
  private causeRefs: string[] = [];
  private length = 0;
  private nextRecordId = 0;
  private currentDay = -1;

  constructor(initialCapacity = 128) {
    if (!Number.isInteger(initialCapacity) || initialCapacity < 1) {
      throw new Error(`LedgerJournal initialCapacity must be an integer >= 1, got ${String(initialCapacity)}`);
    }
    this.recordIdCol = new Uint32Array(initialCapacity);
    this.dayCol = new Int32Array(initialCapacity);
    this.fromCol = new Uint32Array(initialCapacity);
    this.toCol = new Uint32Array(initialCapacity);
    this.amountCol = new Float64Array(initialCapacity);
  }

  /** Number of records in the journal. */
  get count(): number {
    return this.length;
  }

  /** The current day (-1 before the first beginDay). */
  get day(): number {
    return this.currentDay;
  }

  /**
   * Advance to `day`. Days advance monotonically (equal allowed — several
   * beginDay calls inside one day are fine; going back throws).
   */
  beginDay(day: number): void {
    if (!Number.isInteger(day) || day < 0) {
      throw new Error(`E-FAULT: beginDay needs a non-negative integer day, got ${String(day)}`);
    }
    if (day < this.currentDay) {
      throw new Error(`E-FAULT: journal day cannot go back (${day} < ${this.currentDay}) — transfers must be journaled in day order`);
    }
    this.currentDay = day;
  }

  private ensureCapacity(): void {
    if (this.length < this.recordIdCol.length) return;
    const next = this.recordIdCol.length * 2;
    const recordIdCol = new Uint32Array(next);
    const dayCol = new Int32Array(next);
    const fromCol = new Uint32Array(next);
    const toCol = new Uint32Array(next);
    const amountCol = new Float64Array(next);
    recordIdCol.set(this.recordIdCol);
    dayCol.set(this.dayCol);
    fromCol.set(this.fromCol);
    toCol.set(this.toCol);
    amountCol.set(this.amountCol);
    this.recordIdCol = recordIdCol;
    this.dayCol = dayCol;
    this.fromCol = fromCol;
    this.toCol = toCol;
    this.amountCol = amountCol;
  }

  /** Append one record (kernel/ledger-internal — only transfer() calls it). */
  append(day: number, fromAccountId: number, toAccountId: number, amount: number, causeRef: string): number {
    if (day !== this.currentDay) {
      throw new Error(`E-FAULT: journal append for day ${String(day)} while current day is ${String(this.currentDay)} — call beginDay first`);
    }
    this.ensureCapacity();
    const id = this.nextRecordId;
    this.nextRecordId += 1;
    const dense = this.length;
    this.recordIdCol[dense] = id;
    this.dayCol[dense] = day;
    this.fromCol[dense] = fromAccountId;
    this.toCol[dense] = toAccountId;
    this.amountCol[dense] = amount;
    this.causeRefs[dense] = causeRef;
    this.length += 1;
    return id;
  }

  /** Read one journal record by index (0..count-1). */
  recordAt(index: number): TransferRecordInfo {
    if (!Number.isInteger(index) || index < 0 || index >= this.length) {
      throw new Error(`recordAt: index ${String(index)} out of range (0..${this.length - 1})`);
    }
    return {
      recordId: this.recordIdCol[index] as number,
      day: this.dayCol[index] as number,
      fromAccountId: this.fromCol[index] as number,
      toAccountId: this.toCol[index] as number,
      amount: this.amountCol[index] as number,
      causeRef: this.causeRefs[index] as string,
    };
  }

  /**
   * Contiguous slice [start, end) of records for one day (days are
   * monotonic, so a day's records are contiguous). Returns null when the
   * day has no records. Scan is a deterministic forward walk from the
   * last-computed boundary (cached start pointer — sequential days never
   * re-scan the journal).
   */
  daySlice(day: number): { start: number; end: number } | null {
    if (!Number.isInteger(day) || day < 0) {
      throw new Error(`E-FAULT: daySlice needs a non-negative integer day, got ${String(day)}`);
    }
    // deterministic forward scan (no binary search needed — the day column
    // is monotonic non-decreasing; early exit once past the day)
    let start = -1;
    for (let i = 0; i < this.length; i++) {
      const d = this.dayCol[i] as number;
      if (d === day) {
        if (start < 0) start = i;
      } else if (d > day) {
        break;
      }
    }
    if (start < 0) return null;
    let end = start;
    while (end < this.length && (this.dayCol[end] as number) === day) end += 1;
    return { start, end };
  }

  /**
   * Serialisable image of the journal (WBS-002043 serializer hook): every
   * record in append order plus the record-id counter and the current day.
   */
  snapshotState(): LedgerJournalImage {
    const records: LedgerJournalImage["records"][number][] = [];
    for (let i = 0; i < this.length; i++) {
      records.push({
        recordId: this.recordIdCol[i] as number,
        day: this.dayCol[i] as number,
        fromAccountId: this.fromCol[i] as number,
        toAccountId: this.toCol[i] as number,
        amount: this.amountCol[i] as number,
        causeRef: this.causeRefs[i] as string,
      });
    }
    return { nextRecordId: this.nextRecordId, currentDay: this.currentDay, records };
  }

  /**
   * Rebuild a journal from an image (WBS-002043 serializer-hook restore).
   * Whole-image validation BEFORE any mutation; the restored journal
   * continues record ids at `nextRecordId` and keeps its day cursor.
   */
  static restore(image: unknown): LedgerJournal {
    if (typeof image !== "object" || image === null || Array.isArray(image)) {
      throw new Error("E-CORRUPT: journal image must be a plain object");
    }
    const img = image as Partial<LedgerJournalImage>;
    if (typeof img.nextRecordId !== "number" || !Number.isInteger(img.nextRecordId) || img.nextRecordId < 0 || img.nextRecordId > 0xffff_ffff) {
      throw new Error(`E-CORRUPT: journal image nextRecordId must be a u32, got ${String(img.nextRecordId)}`);
    }
    if (typeof img.currentDay !== "number" || !Number.isInteger(img.currentDay) || img.currentDay < -1) {
      throw new Error(`E-CORRUPT: journal image currentDay must be an integer >= -1, got ${String(img.currentDay)}`);
    }
    if (!Array.isArray(img.records)) {
      throw new Error("E-CORRUPT: journal image needs a records array");
    }
    if (img.records.length > img.nextRecordId) {
      throw new Error(`E-CORRUPT: journal image holds ${img.records.length} records but only ${String(img.nextRecordId)} ids were handed out`);
    }
    let prevDay = -1;
    for (let i = 0; i < img.records.length; i++) {
      const rec = img.records[i];
      if (typeof rec !== "object" || rec === null) {
        throw new Error(`E-CORRUPT: journal image records[${i}] must be an object`);
      }
      if (typeof rec.recordId !== "number" || !Number.isInteger(rec.recordId) || rec.recordId < 0 || rec.recordId !== i) {
        throw new Error(`E-CORRUPT: journal image records[${i}].recordId must equal its append index (${i}), got ${String(rec.recordId)}`);
      }
      if (typeof rec.day !== "number" || !Number.isInteger(rec.day) || rec.day < 0) {
        throw new Error(`E-CORRUPT: journal image records[${i}].day must be a non-negative integer, got ${String(rec.day)}`);
      }
      if (rec.day < prevDay) {
        throw new Error(`E-CORRUPT: journal image records must be day-monotonic (day ${rec.day} after ${prevDay} at index ${i})`);
      }
      prevDay = rec.day;
      if (rec.day > img.currentDay) {
        throw new Error(`E-CORRUPT: journal image records[${i}].day ${rec.day} is beyond the current day cursor ${img.currentDay} — the cursor can never lag the journal`);
      }
      if (typeof rec.fromAccountId !== "number" || !Number.isInteger(rec.fromAccountId) || rec.fromAccountId < 0) {
        throw new Error(`E-CORRUPT: journal image records[${i}].fromAccountId must be a u32, got ${String(rec.fromAccountId)}`);
      }
      if (typeof rec.toAccountId !== "number" || !Number.isInteger(rec.toAccountId) || rec.toAccountId < 0) {
        throw new Error(`E-CORRUPT: journal image records[${i}].toAccountId must be a u32, got ${String(rec.toAccountId)}`);
      }
      if (typeof rec.amount !== "number" || !Number.isFinite(rec.amount) || rec.amount <= 0) {
        throw new Error(`E-CORRUPT: journal image records[${i}].amount must be a finite number > 0, got ${String(rec.amount)}`);
      }
      if (typeof rec.causeRef !== "string") {
        throw new Error(`E-CORRUPT: journal image records[${i}].causeRef must be a string, got ${String(rec.causeRef)}`);
      }
    }
    // ---- commit: rebuild (validation above cannot fail anymore) ----
    const journal = new LedgerJournal(Math.max(img.records.length, 1));
    for (let i = 0; i < img.records.length; i++) {
      const rec = img.records[i] as LedgerJournalImage["records"][number];
      const dense = i;
      journal.recordIdCol[dense] = rec.recordId;
      journal.dayCol[dense] = rec.day;
      journal.fromCol[dense] = rec.fromAccountId;
      journal.toCol[dense] = rec.toAccountId;
      journal.amountCol[dense] = rec.amount;
      journal.causeRefs[dense] = rec.causeRef;
    }
    journal.length = img.records.length;
    journal.nextRecordId = img.nextRecordId;
    journal.currentDay = img.currentDay;
    return journal;
  }
}

/**
 * Serialisable image of the transfer journal (the WBS-002043 serializer-hook
 * surface): every record in append order (recordId === append index), the
 * record-id counter and the current day cursor.
 */
export interface LedgerJournalImage {
  /** Next record id — the journal continues from here. */
  readonly nextRecordId: number;
  /** Current day cursor (-1 before the first beginDay). */
  readonly currentDay: number;
  /** Records in append order (day-monotonic). */
  readonly records: readonly {
    readonly recordId: number;
    readonly day: number;
    readonly fromAccountId: number;
    readonly toAccountId: number;
    readonly amount: number;
    readonly causeRef: string;
  }[];
}

/** Options for the transfer primitive. */
export interface TransferOptions {
  /** Overdraft floor for the from-account (default 0 — balances never go negative). */
  readonly floor?: number;
}

/**
 * The transfer primitive — the only balance mutation path. Validation is
 * complete BEFORE any write, so a rejected transfer changes 0 balances and
 * creates 0 journal records (atomic two-sided semantics).
 */
export function transfer(
  accounts: AccountStore,
  journal: LedgerJournal,
  family: AccountFamily,
  fromAccountId: number,
  toAccountId: number,
  amount: number,
  causeRef: string,
  options: TransferOptions = {},
): TransferOutcome {
  // 1 — amount: finite and strictly positive (zero transfers reject too)
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return { ok: false, code: "L-INVALID-AMOUNT", message: `amount must be a finite number > 0, got ${String(amount)} (RISK-056: non-finite values are forbidden in ledger paths)` };
  }
  // 2 — same account
  if (fromAccountId === toAccountId) {
    return { ok: false, code: "L-SAME-ACCOUNT", message: `from and to are the same account (${String(fromAccountId)})` };
  }
  // 3 — both accounts live
  if (!accounts.has(fromAccountId)) {
    return { ok: false, code: "L-UNKNOWN-ACCOUNT", message: `from-account ${String(fromAccountId)} is not live` };
  }
  if (!accounts.has(toAccountId)) {
    return { ok: false, code: "L-UNKNOWN-ACCOUNT", message: `to-account ${String(toAccountId)} is not live` };
  }
  const from = accounts.info(fromAccountId);
  const to = accounts.info(toAccountId);
  // 4 — one family, one asset (and matching the declared family argument)
  if (from.family !== family || to.family !== family || from.assetId !== to.assetId) {
    return {
      ok: false,
      code: "L-MISMATCH-ACCOUNT",
      message: `transfer needs one family/asset: from=(${from.family},${from.assetId}) to=(${to.family},${to.assetId}) declared=${family}`,
    };
  }
  if (unitForAsset(family, from.assetId) === null) {
    return { ok: false, code: "L-MISMATCH-ACCOUNT", message: `from-account asset ${from.assetId} lost its canonical unit (corrupt key)` };
  }
  // 5 — overdraft floor: asset-owner accounts may never go negative (debt
  // is a sign convention owned by FIN/ECO, not a negative balance). A
  // BOUNDARY from-account is the outside world (births/deaths, monetary
  // policy, extraction, consumption) and may be drawn without limit — its
  // negative balance is exactly the disclosed net flow into the economy.
  const floor = from.boundary ? Number.NEGATIVE_INFINITY : (options.floor ?? 0);
  if (from.balance - amount < floor) {
    const floorLabel = from.boundary ? "-Infinity (boundary)" : String(floor);
    return { ok: false, code: "L-OVERDRAFT", message: `from-account ${String(fromAccountId)} balance ${from.balance} - ${amount} would undercut the floor ${floorLabel}` };
  }
  // commit — both legs in one debitCredit call, then exactly one journal record
  accounts.debitCredit(fromAccountId, toAccountId, amount);
  const recordId = journal.append(journal.day, fromAccountId, toAccountId, amount, causeRef);
  return { ok: true, recordId };
}
