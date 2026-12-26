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
 * Serialisable image of the account store (the WBS-002043 serializer-hook
 * surface): the allocator count, the tombstone population, the interned
 * asset keys (sorted — the u16 assetIdx values index into this array) and
 * the account rows in ascending accountId order.
 */
export interface AccountStoreImage {
  /** Account ids handed out so far — the next createAccount continues here. */
  readonly allocated: number;
  /** Removed account ids, strictly ascending (never reused). */
  readonly tombstones: readonly number[];
  /** Interned asset keys in sorted order — assetIdx references this array. */
  readonly assets: readonly string[];
  /** Account rows, ascending accountId (balances are finite or NaN-free). */
  readonly rows: readonly {
    readonly accountId: number;
    readonly owner: number;
    readonly assetIdx: number;
    readonly balance: number;
    readonly boundary: boolean;
  }[];
}

/**
 * The account store. One instance holds all three families; accounts are
 * addressed by stable accountId and iterated in ascending accountId order.
 */
export class AccountStore {
  private allocator = new StableIdAllocator();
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
    // the sorted insert SHIFTS every interned index >= lo by one — remap the
    // stored assetIdx column so existing rows keep pointing at their key
    // (index-corruption bug found by the WBS-002040 round-trip test: an
    // account created before a lexicographically-smaller asset silently
    // changed family after the splice)
    if (lo < this.assets.length - 1) {
      for (let i = 0; i < this.length; i++) {
        const idx = this.assetIdxCol[i] as number;
        if (idx >= lo) this.assetIdxCol[i] = idx + 1;
      }
    }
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

  /**
   * Serialisable image of the whole account store (WBS-002043): accounts
   * in ascending accountId order with their interned asset index, the
   * asset table itself, the allocator count and the tombstones.
   */
  snapshotState(): AccountStoreImage {
    const rows: AccountStoreImage["rows"][number][] = [];
    this.forEachAccountAscending((accountId, info) => {
      rows.push({
        accountId,
        owner: info.owner,
        assetIdx: this.internAsset(`${info.family}:${info.assetId}`),
        balance: info.balance,
        boundary: info.boundary,
      });
    });
    const { tombstones } = this.registry.snapshotState();
    return { allocated: this.allocator.allocated, tombstones, assets: this.assets.slice(), rows };
  }

  /**
   * Rebuild an account store from an image (WBS-002043 serializer-hook
   * restore path). Whole-image validation BEFORE any mutation; the restored
   * store continues its id sequence at `allocated`, keeps every tombstone
   * dead and rebuilds the (family, owner, assetId) → accountId index.
   */
  static restore(image: unknown): AccountStore {
    if (typeof image !== "object" || image === null || Array.isArray(image)) {
      throw new Error("E-CORRUPT: account store image must be a plain object");
    }
    const img = image as Partial<AccountStoreImage>;
    if (typeof img.allocated !== "number" || !Number.isInteger(img.allocated) || img.allocated < 0 || img.allocated > 0xffff_ffff + 1) {
      throw new Error(`E-CORRUPT: account image allocated must be an integer in [0, 2^32], got ${String(img.allocated)}`);
    }
    if (!Array.isArray(img.tombstones) || !Array.isArray(img.assets) || !Array.isArray(img.rows)) {
      throw new Error("E-CORRUPT: account image needs tombstones/assets/rows arrays");
    }
    // assets: sorted, unique, well-formed "family:assetId" keys
    let prevAsset = "";
    for (let i = 0; i < img.assets.length; i++) {
      const a = img.assets[i];
      if (typeof a !== "string" || a.length === 0 || (i > 0 && a <= prevAsset)) {
        throw new Error(`E-CORRUPT: account image assets must be sorted unique non-empty strings (index ${i}: ${JSON.stringify(a)})`);
      }
      prevAsset = a;
      if (i >= 0xffff) {
        throw new Error("E-CORRUPT: account image asset table exceeds the u16 index space");
      }
    }
    // tombstones: strictly ascending u32
    let prevTomb = -1;
    for (let i = 0; i < img.tombstones.length; i++) {
      const t = img.tombstones[i];
      if (typeof t !== "number" || !Number.isInteger(t) || t < 0 || t > 0xffff_ffff) {
        throw new Error(`E-CORRUPT: account image tombstones[${i}] must be a u32, got ${String(t)}`);
      }
      if (t <= prevTomb) {
        throw new Error(`E-CORRUPT: account image tombstones must be strictly ascending (got ${t} after ${prevTomb})`);
      }
      prevTomb = t;
    }
    // rows: shape + ordering + value rules
    const seen = new Set<number>();
    let prevId = -1;
    let maxId = -1;
    for (let r = 0; r < img.rows.length; r++) {
      const row = img.rows[r];
      if (typeof row !== "object" || row === null) {
        throw new Error(`E-CORRUPT: account image rows[${r}] must be an object`);
      }
      const { accountId, owner, assetIdx, balance, boundary } = row as Partial<AccountStoreImage["rows"][number]>;
      if (typeof accountId !== "number" || !Number.isInteger(accountId) || accountId < 0 || accountId > 0xffff_ffff) {
        throw new Error(`E-CORRUPT: account image rows[${r}].accountId must be a u32, got ${String(accountId)}`);
      }
      if (accountId <= prevId) {
        throw new Error(`E-CORRUPT: account image rows must be strictly ascending by accountId (got ${accountId} after ${prevId})`);
      }
      prevId = accountId;
      if (seen.has(accountId)) {
        throw new Error(`E-CORRUPT: account image rows[${r}].accountId ${accountId} is duplicated`);
      }
      seen.add(accountId);
      if (accountId > maxId) maxId = accountId;
      if (typeof owner !== "number" || !Number.isInteger(owner) || owner < 0 || owner > 0xffff_ffff) {
        throw new Error(`E-CORRUPT: account image rows[${r}].owner must be a u32, got ${String(owner)}`);
      }
      if (typeof assetIdx !== "number" || !Number.isInteger(assetIdx) || assetIdx < 0 || assetIdx >= img.assets.length) {
        throw new Error(`E-CORRUPT: account image rows[${r}].assetIdx must index the asset table, got ${String(assetIdx)}`);
      }
      if (typeof balance !== "number" || !Number.isFinite(balance)) {
        throw new Error(`E-CORRUPT: account image rows[${r}].balance must be a finite number, got ${String(balance)}`);
      }
      if (typeof boundary !== "boolean") {
        throw new Error(`E-CORRUPT: account image rows[${r}].boundary must be a boolean, got ${String(boundary)}`);
      }
    }
    for (let i = 0; i < img.tombstones.length; i++) {
      const t = img.tombstones[i] as number;
      if (seen.has(t)) {
        throw new Error(`E-CORRUPT: account id ${t} is both live and a tombstone in the image`);
      }
    }
    if (img.rows.length + img.tombstones.length !== img.allocated) {
      throw new Error(`E-CORRUPT: account image partition broken — |rows| + |tombstones| (${img.rows.length} + ${img.tombstones.length}) must equal allocated (${img.allocated})`);
    }
    if (maxId >= img.allocated) {
      throw new Error(`E-CORRUPT: account image live id ${maxId} >= allocated ${img.allocated}`);
    }
    // asset keys must carry a canonical unit (the family shape check)
    for (let i = 0; i < img.assets.length; i++) {
      const key = img.assets[i] as string;
      const sep = key.indexOf(":");
      if (sep < 1) {
        throw new Error(`E-CORRUPT: account image asset key ${JSON.stringify(key)} must be "family:assetId"`);
      }
      const family = key.slice(0, sep) as AccountFamily;
      const assetId = key.slice(sep + 1);
      if (unitForAsset(family, assetId) === null) {
        throw new Error(`E-CORRUPT: account image asset key ${JSON.stringify(key)} has no canonical unit`);
      }
    }
    // ---- commit: rebuild (validation above cannot fail anymore) ----
    const store = new AccountStore(Math.max(img.rows.length, 1));
    store.allocator = StableIdAllocator.fromAllocated(img.allocated);
    store.assets = img.assets.slice();
    for (let r = 0; r < img.rows.length; r++) {
      const row = img.rows[r] as AccountStoreImage["rows"][number];
      const dense = r; // rows are ascending accountId — dense order matches
      store.accountIdCol[dense] = row.accountId;
      store.ownerCol[dense] = row.owner;
      store.assetIdxCol[dense] = row.assetIdx;
      store.balanceCol[dense] = row.balance;
      store.boundaryCol[dense] = row.boundary ? 1 : 0;
      store.registry.insert(row.accountId, dense);
      const key = img.assets[row.assetIdx] as string;
      const sep = key.indexOf(":");
      store.byKey.set(`${key.slice(0, sep)}:${row.owner}:${key.slice(sep + 1)}`, row.accountId);
    }
    store.length = img.rows.length;
    for (let i = 0; i < img.tombstones.length; i++) {
      store.registry.markTombstone(img.tombstones[i] as number);
    }
    return store;
  }
}
