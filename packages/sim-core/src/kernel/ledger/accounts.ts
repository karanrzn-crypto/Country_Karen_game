/**
 * packages/sim-core/src/kernel/ledger/accounts.ts — three-family ledger
 * account store (WBS-002024, KRN#ledger, AUTO-049, RISK-019).
 *
 * EXACTLY 3 account families exist (frozen — a fourth family is a spec
 * change, not a parameter):
 *
 *   goods  key (owner, goodId)        unit t | MWh | Mm3        (AUTO-014/049)
 *   money  key (owner, assetId)       unit GAU | cur:<XXX>       (AUTO-021)
 *   people key (owner, cohort label)  unit person
 *
 * Account records live in parallel typed arrays (SoA layout, dense rows):
 * accountId u32 (stable, monotonic, NEVER reused — StableIdAllocator),
 * owner u32, assetIdx u16 (interned asset key), balance f64 (the ONLY
 * quantitative column — 100% of account records hold their balance in a
 * Float64Array), boundary u8 (registered boundary accounts keep the ledger
 * closed: births/deaths, monetary policy, resource extraction, final
 * consumption — KRN#ledger).
 *
 * The id→denseIndex mapping is the DenseIndexRegistry (swap-remove with
 * tombstones, ascending-id iteration substrate — same pattern as entity
 * stores, WBS-002018).
 *
 * WRITE OWNERSHIP: the balance column belongs to the kernel/ledger module
 * writeSet — accounts.ts and transfer.ts (both kernel/ledger) are the only
 * writers; every other system, the UI included, has 0 write paths
 * (KRN#ledger: "0 transfer paths permitted outside the primitive").
 *
 * Determinism: no clocks, no randomness; the asset table is a sorted string
 * array (binary-search insert) and account iteration is always ascending
 * accountId — never Map/Set iteration (Maps below are point-lookups only).
 */

import { StableIdAllocator, DenseIndexRegistry } from "../registry.ts";

/** The frozen three account families (KRN#ledger — exactly 3). */
export const ACCOUNT_FAMILIES = ["goods", "money", "people"] as const;
export type AccountFamily = (typeof ACCOUNT_FAMILIES)[number];

/** Canonical units of the goods family (AUTO-049: tonnes / MWh / million m³). */
export const GOODS_UNITS = ["t", "MWh", "Mm3"] as const;
export type GoodsUnit = (typeof GOODS_UNITS)[number];

/** The money family's reserve-asset unit (AUTO-021). */
export const MONEY_RESERVE_UNIT = "GAU";

/** The people family's single canonical unit. */
export const PEOPLE_UNIT = "person";

const MONEY_NATIONAL_RE = /^cur:[A-Z]{3}$/;
const PEOPLE_ASSET_RE = /^people(:[a-z][a-z0-9_-]*)?$/;

/** Named validation problem codes for account creation. */
export type AccountIssueCode =
  | "L-UNKNOWN-FAMILY"
  | "L-BAD-OWNER"
  | "L-BAD-ASSET"
  | "L-UNKNOWN-UNIT"
  | "L-DUPLICATE-ACCOUNT"
  | "L-UNKNOWN-ACCOUNT";

/** Public, read-only view of one account row. */
export interface AccountInfo {
  readonly accountId: number;
  readonly family: AccountFamily;
  readonly owner: number;
  readonly assetId: string;
  readonly unit: string;
  readonly balance: number;
  readonly boundary: boolean;
}

/** The unit of a (family, assetId) pair — validation is total: unknown => null. */
export function unitForAsset(family: AccountFamily, assetId: string): string | null {
  if (family === "goods") {
    // the goods catalog (31 goods, AUTO-014) is domain data; at the kernel
    // level a goods asset is "goods:<name>" and the unit rides the asset id
    // tail: "goods:wheat:t" — the trailing canonical unit segment is required
    const match = /^goods:[a-z][a-z0-9_-]*:(t|MWh|Mm3)$/.exec(assetId);
    return match === null ? null : (match[1] as string);
  }
  if (family === "money") {
    // money: the reserve asset GAU or a national currency cur:<ISO> — the
    // unit IS the asset id (a GAU account is denominated in GAU, an IRR
    // account in cur:IRR — AUTO-021)
    if (assetId === MONEY_RESERVE_UNIT) return MONEY_RESERVE_UNIT;
    if (MONEY_NATIONAL_RE.test(assetId)) return assetId;
    return null;
  }
  // people: optional cohort label, single canonical unit
  if (PEOPLE_ASSET_RE.test(assetId)) return PEOPLE_UNIT;
  return null;
}

/** Validate a (family, assetId) account key — returns the unit or an issue code. */
export function validateAccountKey(
  family: unknown,
  assetId: unknown,
): { ok: true; family: AccountFamily; assetId: string; unit: string } | { ok: false; code: AccountIssueCode; message: string } {
  if (typeof family !== "string" || !(ACCOUNT_FAMILIES as readonly string[]).includes(family)) {
    return { ok: false, code: "L-UNKNOWN-FAMILY", message: `account family must be one of ${ACCOUNT_FAMILIES.join(" | ")} (exactly 3 families exist), got ${JSON.stringify(family)}` };
  }
  if (typeof assetId !== "string" || assetId.length === 0 || assetId.length > 64) {
    return { ok: false, code: "L-BAD-ASSET", message: `assetId must be a non-empty string (<= 64 chars), got ${JSON.stringify(assetId)}` };
  }
  const fam = family as AccountFamily;
  const unit = unitForAsset(fam, assetId);
  if (unit === null) {
    const shape = fam === "goods"
      ? "goods:<name>:<t|MWh|Mm3>"
      : fam === "money"
        ? "GAU | cur:<XXX>"
        : "people | people:<cohort>";
    return { ok: false, code: "L-UNKNOWN-UNIT", message: `assetId ${JSON.stringify(assetId)} has no canonical unit in family "${fam}" (expected shape ${shape})` };
  }
  return { ok: true, family: fam, assetId, unit };
}

/**
 * The account store. One instance holds all three families; accounts are
 * addressed by stable accountId and iterated in ascending accountId order.
 */
export class AccountStore {
  private readonly allocator = new StableIdAllocator();
  private readonly registry = new DenseIndexRegistry();
  // dense columns (SoA)
  private accountIdCol: Uint32Array;
  private ownerCol: Uint32Array;
  private assetIdxCol: Uint16Array;
  private balanceCol: Float64Array;
  private boundaryCol: Uint8Array;
  private length = 0;
  /** Interned asset keys — SORTED array (binary-search insert, no Map iteration). */
  private assets: string[] = [];
  /** Point-lookup (family, owner, assetId) → accountId. Never iterated. */
  private readonly byKey = new Map<string, number>();

  constructor(initialCapacity = 64) {
    if (!Number.isInteger(initialCapacity) || initialCapacity < 1) {
      throw new Error(`AccountStore initialCapacity must be an integer >= 1, got ${String(initialCapacity)}`);
    }
    this.accountIdCol = new Uint32Array(initialCapacity);
    this.ownerCol = new Uint32Array(initialCapacity);
    this.assetIdxCol = new Uint16Array(initialCapacity);
    this.balanceCol = new Float64Array(initialCapacity);
    this.boundaryCol = new Uint8Array(initialCapacity);
  }

  /** Number of live accounts. */
  get count(): number {
    return this.length;
  }

  /** Number of distinct interned asset keys (goods + money + people). */
  get assetCount(): number {
    return this.assets.length;
  }

  /** Ascending live account ids (READ-ONLY view — iteration order). */
  liveIds(): Uint32Array {
    return this.registry.liveIds();
  }

  /** Interned asset index of `assetId` (inserts when unknown) — package-internal. */
  private internAsset(assetId: string): number {
    let lo = 0;
    let hi = this.assets.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((this.assets[mid] as string) < assetId) lo = mid + 1;
      else hi = mid;
    }
    if (lo < this.assets.length && (this.assets[lo] as string) === assetId) {
      return lo;
    }
    if (this.assets.length >= 0xffff) {
      throw new Error("E-FAULT: asset key space exhausted (65535 distinct assets — raise the column kind)");
    }
    this.assets.splice(lo, 0, assetId);
    return lo;
  }

  /** Asset id of an interned index (observation only). */
  assetIdAt(index: number): string {
    if (!Number.isInteger(index) || index < 0 || index >= this.assets.length) {
      throw new Error(`assetIdAt: index ${String(index)} out of range (0..${this.assets.length - 1})`);
    }
    return this.assets[index] as string;
  }

  private ensureCapacity(): void {
    if (this.length < this.accountIdCol.length) return;
    const next = this.accountIdCol.length * 2;
    const accountIdCol = new Uint32Array(next);
    const ownerCol = new Uint32Array(next);
    const assetIdxCol = new Uint16Array(next);
    const balanceCol = new Float64Array(next);
    const boundaryCol = new Uint8Array(next);
    accountIdCol.set(this.accountIdCol);
    ownerCol.set(this.ownerCol);
    assetIdxCol.set(this.assetIdxCol);
    balanceCol.set(this.balanceCol);
    boundaryCol.set(this.boundaryCol);
    this.accountIdCol = accountIdCol;
    this.ownerCol = ownerCol;
    this.assetIdxCol = assetIdxCol;
    this.balanceCol = balanceCol;
    this.boundaryCol = boundaryCol;
  }

  /**
   * Create one account. The unit is DERIVED from (family, assetId) — an
   * unknown unit (malformed asset key) throws; a duplicate (family, owner,
   * assetId) key throws. Boundary accounts (births/deaths, monetary
   * policy, extraction, final consumption) keep the ledger closed
   * (KRN#ledger) — they are normal accounts whose net flow is disclosed in
   * the reconciliation report.
   */
  createAccount(family: unknown, owner: unknown, assetId: unknown, options: { boundary?: boolean } = {}): number {
    const key = validateAccountKey(family, assetId);
    if (!key.ok) {
      throw new Error(`${key.code}: ${key.message}`);
    }
    if (typeof owner !== "number" || !Number.isInteger(owner) || owner < 0 || owner > 0xffff_ffff) {
      throw new Error(`L-BAD-OWNER: owner must be a u32 entity id, got ${JSON.stringify(owner)}`);
    }
    const mapKey = `${key.family}:${owner}:${key.assetId}`;
    if (this.byKey.has(mapKey)) {
      throw new Error(`L-DUPLICATE-ACCOUNT: (${key.family}, ${owner}, ${key.assetId}) already exists as account ${this.byKey.get(mapKey)}`);
    }
    const boundary = options.boundary === true;
    this.ensureCapacity();
    const id = this.allocator.allocate();
    const dense = this.length;
    const assetIdx = this.internAsset(`${key.family}:${key.assetId}`);
    this.accountIdCol[dense] = id;
    this.ownerCol[dense] = owner;
    this.assetIdxCol[dense] = assetIdx;
    this.balanceCol[dense] = 0; // balances start at zero; minting is a transfer from a boundary account
    this.boundaryCol[dense] = boundary ? 1 : 0;
    this.registry.insert(id, dense);
    this.byKey.set(mapKey, id);
    this.length += 1;
    return id;
  }

  /** Dense index of a live account id (undefined for dead/unknown). */
  private denseOf(accountId: number): number | undefined {
    return this.registry.lookup(accountId);
  }

  /** Lookup the accountId of a (family, owner, assetId) key. */
  lookup(family: AccountFamily, owner: number, assetId: string): number | undefined {
    return this.byKey.get(`${family}:${owner}:${assetId}`);
  }

  /** Whether the account id is live. */
  has(accountId: number): boolean {
    return this.registry.has(accountId);
  }

  /** Balance of one account (throws for dead/unknown ids). */
  getBalance(accountId: number): number {
    const dense = this.denseOf(accountId);
    if (dense === undefined) {
      throw new Error(`L-UNKNOWN-ACCOUNT: account ${String(accountId)} is not live`);
    }
    return this.balanceCol[dense] as number;
  }

  /** Read-only view of one account row (throws for dead/unknown ids). */
  info(accountId: number): AccountInfo {
    const dense = this.denseOf(accountId);
    if (dense === undefined) {
      throw new Error(`L-UNKNOWN-ACCOUNT: account ${String(accountId)} is not live`);
    }
    const assetKey = this.assets[this.assetIdxCol[dense] as number] as string;
    const sep = assetKey.indexOf(":");
    const family = assetKey.slice(0, sep) as AccountFamily;
    const assetId = assetKey.slice(sep + 1);
    return {
      accountId,
      family,
      owner: this.ownerCol[dense] as number,
      assetId,
      unit: unitForAsset(family, assetId) as string,
      balance: this.balanceCol[dense] as number,
      boundary: (this.boundaryCol[dense] as number) === 1,
    };
  }

  /**
   * Remove a live account (swap-remove; ids never reused). Returns true
   * when the id was live. Account removal is expected to be rare (ledger
   * closure still holds: removing an account with a non-zero balance is a
   * conservation violation by definition — the day-end check catches it).
   */
  remove(accountId: number): boolean {
    const dense = this.denseOf(accountId);
    if (dense === undefined) return false;
    // capture the removed row's key BEFORE the swap move (the byKey entry
    // must go; the moved row's entry stays valid because its accountId and
    // key are unchanged)
    const assetKey = this.assets[this.assetIdxCol[dense] as number] as string;
    const sep = assetKey.indexOf(":");
    const family = assetKey.slice(0, sep);
    const assetId = assetKey.slice(sep + 1);
    const owner = this.ownerCol[dense] as number;
    this.byKey.delete(`${family}:${owner}:${assetId}`);
    const last = this.length - 1;
    if (dense !== last) {
      const movedId = this.accountIdCol[last] as number;
      this.accountIdCol[dense] = this.accountIdCol[last] as number;
      this.ownerCol[dense] = this.ownerCol[last] as number;
      this.assetIdxCol[dense] = this.assetIdxCol[last] as number;
      this.balanceCol[dense] = this.balanceCol[last] as number;
      this.boundaryCol[dense] = this.boundaryCol[last] as number;
      this.registry.rekey(movedId, dense);
    }
    // zero the vacated tail row so serialised output never leaks stale bits
    this.accountIdCol[last] = 0;
    this.ownerCol[last] = 0;
    this.assetIdxCol[last] = 0;
    this.balanceCol[last] = 0;
    this.boundaryCol[last] = 0;
    this.length -= 1;
    this.registry.remove(accountId);
    return true;
  }

  /**
   * Iterate live accounts in ascending accountId order (the deterministic
   * ledger traversal — KRN#determinism). The visitor must not mutate the
   * store (read-only contract).
   */
  forEachAccountAscending(visit: (accountId: number, info: AccountInfo) => void): void {
    const ids = this.registry.liveIds().slice(); // snapshot
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i] as number;
      const dense = this.registry.lookup(id);
      if (dense !== undefined) visit(id, this.info(id));
    }
  }

  /**
   * kernel/ledger-internal atomic balance write (debit/credit both legs in
   * ONE call). ONLY transfer.ts may call this — the balance column is in
   * the kernel/ledger writeSet (KRN#ledger: 0 write paths outside it).
   */
  debitCredit(fromAccountId: number, toAccountId: number, amount: number): void {
    const from = this.denseOf(fromAccountId);
    const to = this.denseOf(toAccountId);
    if (from === undefined || to === undefined) {
      throw new Error(`E-FAULT: debitCredit on dead account (${String(fromAccountId)} -> ${String(toAccountId)})`);
    }
    // both legs in one call — atomic by construction (no observable state
    // between the two writes; a throw before this point leaves both intact)
    this.balanceCol[from] = (this.balanceCol[from] as number) - amount;
    this.balanceCol[to] = (this.balanceCol[to] as number) + amount;
  }

  /**
   * kernel/ledger-internal: the raw balance column (Float64Array — 100% of
   * account balances live here). Read-only consumers (conservation checks,
   * state hash, views) use it with dense indices; writes go through
   * debitCredit (transfer) or the constructor path only.
   */
  balanceColumnView(): Float64Array {
    return this.balanceCol;
  }
}
