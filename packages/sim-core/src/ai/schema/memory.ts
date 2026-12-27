/**
 * packages/sim-core/src/ai/schema/memory.ts — the mortal memory ledger
 * schema with its decay parameters (WBS-034030, AIC#Memory ledger;
 * requirements P23.06/P37.08, AUTO-027, DEC-031).
 *
 * The memory of one country about ONE OTHER country is a ledger of typed
 * entries; AIC owns the STRUCTURE, the diplomatic relationship VECTOR
 * (opinion, trust, alignment, threat perception, influence, dependence)
 * is DIP's truth and only FEEDS from this ledger through events/commands
 * — never a direct write (the spec's ownership rule; EXCLUDED here).
 *
 * The closed 8-entry type table carries the half-life of each type
 * (proposed values, from the frozen spec table):
 *
 *   treaty 1825 | betrayal 3650 | war 1825 | aid 730 | trade 365 |
 *   grievance 1095 | promise 365 | major-event 3650        (days)
 *
 * The current weight of an entry is the pure decay law
 *   w = severity × strategicRelevance × 2^(−age / halfLife)
 * with severity, relevance ∈ [0, 1] and age = today − day (>= 0 — a
 * future day rejects). At age 3 half-lives the decay factor reaches
 * 0.125 and the entry becomes prunable in the monthly review (the
 * spec's pruning rule — exposed here as a pure predicate; the review
 * CADENCE is TIM/P24 machinery and is EXCLUDED).
 *
 * The per-pair CAP is 64 entries (proposed): on overflow the
 * LOWEST-WEIGHT entry is evicted (ties: the LOWER id — the older entry —
 * goes first; deterministic). The cap, the eviction and the self-pair
 * refusal (a country never keeps a ledger about itself — edge case 9's
 * own-data-is-owner-truth rule) are enforced by the ledger facade at
 * write time; the global structural checks (id uniqueness across the
 * whole ledger) are the invariant checkers' job (WBS-034034).
 *
 * Determinism: the weight is a pure function of (entry, today); no
 * clocks, no randomness; the per-pair index is a point-lookup Map.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { AiStableTable } from "./tables.ts";
import type { AiColumnDecl } from "./tables.ts";

/** One entry type of the closed 8-entry table (with its half-life in days). */
export interface MemoryEntryType {
  /** The Latin type key (stable — save payloads carry the INDEX). */
  readonly key: string;
  /** The proposed half-life in game days (the decay parameter). */
  readonly halfLifeDays: number;
}

/** The CLOSED 8-entry type table — EXACTLY 8 (WBS-034030 acceptance). */
export const MEMORY_ENTRY_TYPES: readonly MemoryEntryType[] = [
  { key: "treaty", halfLifeDays: 1825 },
  { key: "betrayal", halfLifeDays: 3650 },
  { key: "war", halfLifeDays: 1825 },
  { key: "aid", halfLifeDays: 730 },
  { key: "trade", halfLifeDays: 365 },
  { key: "grievance", halfLifeDays: 1095 },
  { key: "promise", halfLifeDays: 365 },
  { key: "major-event", halfLifeDays: 3650 },
];

/** The per-pair entry cap (proposed — the spec's overflow rule). */
export const MEMORY_CAP_PER_PAIR = 64;

/** The pruning horizon: entries older than 3 half-lives are prunable. */
export const MEMORY_PRUNE_HALF_LIVES = 3;

/** The decay factor at the pruning horizon (2^-3 — the spec's table). */
export const MEMORY_PRUNE_FACTOR = 0.125;

const MAX_INT32 = 0x7fff_ffff;

/** The memory entry record (one row of the AIC/memory table). */
export interface MemoryEntryRecord {
  /** The remembering actor (stable u32 — the actor table's id). */
  readonly actorId: number;
  /** The remembered counterparty (stable u32 country ref — CTY's truth). */
  readonly counterpartyRef: number;
  /** The entry type (index into the closed 8-entry table). */
  readonly typeCode: number;
  /** The severity ∈ [0, 1] (proposed calibration: BAL owns the numbers). */
  readonly severity: number;
  /** The strategic relevance ∈ [0, 1]. */
  readonly strategicRelevance: number;
  /** The game day the event happened (int32; never in the future). */
  readonly day: number;
  /** The producing event (u32 EVT id; 0 = none — EVT lands in P04 late). */
  readonly eventId: number;
}

/** The declared column layout of the AIC/memory table (frozen order). */
export const MEMORY_TABLE_COLUMNS: readonly AiColumnDecl[] = [
  { name: "actorId", kind: "uint32" },
  { name: "counterpartyRef", kind: "uint32" },
  { name: "typeCode", kind: "uint8" },
  { name: "severity", kind: "float64" },
  { name: "strategicRelevance", kind: "float64" },
  { name: "day", kind: "int32" },
  { name: "eventId", kind: "uint32" },
];

/** One named memory-entry validation problem. */
export interface MemoryIssue {
  readonly code:
    | "AIC-MEMORY-NOT-OBJECT"
    | "AIC-MEMORY-UNKNOWN-FIELD"
    | "AIC-MEMORY-MISSING-FIELD"
    | "AIC-MEMORY-ACTOR-ID"
    | "AIC-MEMORY-COUNTERPARTY"
    | "AIC-MEMORY-SELF-PAIR"
    | "AIC-MEMORY-TYPE"
    | "AIC-MEMORY-SEVERITY"
    | "AIC-MEMORY-RELEVANCE"
    | "AIC-MEMORY-DAY"
    | "AIC-MEMORY-EVENT-ID";
  readonly path: string;
  readonly message: string;
}

export interface MemoryValidationReport {
  readonly valid: boolean;
  readonly issues: readonly MemoryIssue[];
}

const MEMORY_FIELDS = [
  "actorId",
  "counterpartyRef",
  "typeCode",
  "severity",
  "strategicRelevance",
  "day",
  "eventId",
] as const;
const MEMORY_FIELD_SET: ReadonlySet<string> = new Set<string>(MEMORY_FIELDS);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function inUnit(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/**
 * Validate one memory entry against the current game day: exactly 7
 * fields, the 8-entry closed type table, severity and relevance in
 * [0, 1], an int32 day that is never in the future (and within the
 * column ceiling — the P04-RV-9 lesson), a u32 counterparty distinct
 * from the actor (a country never keeps a ledger about itself), and a
 * u32 event reference.
 */
export function validateMemoryEntry(record: unknown, currentDay: number): MemoryValidationReport {
  const issues: MemoryIssue[] = [];
  if (!isPlainObject(record)) {
    issues.push({
      code: "AIC-MEMORY-NOT-OBJECT",
      path: "record",
      message: `a memory entry must be a plain object with exactly ${MEMORY_FIELDS.length} fields, got ${typeof record}`,
    });
    return { valid: false, issues };
  }
  for (const key of Object.keys(record)) {
    if (!MEMORY_FIELD_SET.has(key)) {
      issues.push({
        code: "AIC-MEMORY-UNKNOWN-FIELD",
        path: key,
        message: `unknown field "${key}" — the memory entry shape is frozen to exactly ${MEMORY_FIELDS.length} fields`,
      });
    }
  }
  for (const field of MEMORY_FIELDS) {
    if (record[field] === undefined) {
      issues.push({
        code: "AIC-MEMORY-MISSING-FIELD",
        path: field,
        message: `mandatory field "${field}" is missing`,
      });
    }
  }
  if (!isU32(record.actorId)) {
    issues.push({
      code: "AIC-MEMORY-ACTOR-ID",
      path: "actorId",
      message: `the remembering actorId must be a u32, got ${String(record.actorId)}`,
    });
  }
  if (!isU32(record.counterpartyRef)) {
    issues.push({
      code: "AIC-MEMORY-COUNTERPARTY",
      path: "counterpartyRef",
      message: `the counterpartyRef must be a u32 country reference, got ${String(record.counterpartyRef)}`,
    });
  } else if (isU32(record.actorId) && record.actorId === record.counterpartyRef) {
    issues.push({
      code: "AIC-MEMORY-SELF-PAIR",
      path: "counterpartyRef",
      message: `actor ${record.actorId} cannot keep a memory entry about itself (own data is owner truth — the ledger is per pair of DISTINCT countries)`,
    });
  }
  if (
    typeof record.typeCode !== "number" || !Number.isInteger(record.typeCode) ||
    record.typeCode < 0 || record.typeCode >= MEMORY_ENTRY_TYPES.length
  ) {
    issues.push({
      code: "AIC-MEMORY-TYPE",
      path: "typeCode",
      message: `typeCode must index the closed ${MEMORY_ENTRY_TYPES.length}-entry type table (${MEMORY_ENTRY_TYPES.map((t) => t.key).join(", ")}), got ${String(record.typeCode)}`,
    });
  }
  if (!inUnit(record.severity)) {
    issues.push({
      code: "AIC-MEMORY-SEVERITY",
      path: "severity",
      message: `severity must lie in [0, 1], got ${String(record.severity)}`,
    });
  }
  if (!inUnit(record.strategicRelevance)) {
    issues.push({
      code: "AIC-MEMORY-RELEVANCE",
      path: "strategicRelevance",
      message: `strategicRelevance must lie in [0, 1], got ${String(record.strategicRelevance)}`,
    });
  }
  if (typeof record.day !== "number" || !Number.isInteger(record.day)) {
    issues.push({
      code: "AIC-MEMORY-DAY",
      path: "day",
      message: `the event day must be an int32 game day, got ${String(record.day)}`,
    });
  } else if (record.day < 0) {
    issues.push({
      code: "AIC-MEMORY-DAY",
      path: "day",
      message: `the event day must be >= 0, got ${String(record.day)}`,
    });
  } else if (record.day > MAX_INT32) {
    issues.push({
      code: "AIC-MEMORY-DAY",
      path: "day",
      message: `the event day ${record.day} exceeds the int32 column ceiling ${MAX_INT32} (a wider value would silently truncate)`,
    });
  } else if (record.day > currentDay) {
    issues.push({
      code: "AIC-MEMORY-DAY",
      path: "day",
      message: `the event day ${record.day} is after the current game day ${currentDay} (memory never records the future)`,
    });
  }
  if (!isU32(record.eventId)) {
    issues.push({
      code: "AIC-MEMORY-EVENT-ID",
      path: "eventId",
      message: `the producing eventId must be a u32 (0 = none), got ${String(record.eventId)}`,
    });
  }
  return { valid: issues.length === 0, issues };
}

/** Assert one memory entry — throws the first named issue. */
export function assertMemoryEntry(record: MemoryEntryRecord | unknown, currentDay: number): MemoryEntryRecord {
  const report = validateMemoryEntry(record, currentDay);
  if (!report.valid) {
    const first = report.issues[0] as MemoryIssue;
    throw new CorruptInputError(
      first.code,
      `memory entry rejected (${first.code} at ${first.path}): ${first.message}`,
    );
  }
  return record as MemoryEntryRecord;
}

/**
 * The current weight of one entry at `today`: the pure decay law
 * w = severity × strategicRelevance × 2^(−age/halfLife). A pure function
 * of (entry, today) — replaying the same entry at the same day always
 * yields the same float64 (AUTO-050).
 */
export function memoryWeight(entry: MemoryEntryRecord, today: number): number {
  const type = MEMORY_ENTRY_TYPES[entry.typeCode];
  const halfLife = type === undefined ? 0 : type.halfLifeDays;
  const age = today - entry.day; // >= 0 by validation; defensive below
  if (halfLife <= 0 || age < 0) {
    throw new CorruptInputError(
      "AIC-MEMORY-WEIGHT",
      `cannot weigh an entry with halfLife ${String(halfLife)} at age ${String(age)} (age is negative or the half-life table is corrupt)`,
    );
  }
  return entry.severity * entry.strategicRelevance * Math.pow(2, -age / halfLife);
}

/**
 * The pruning predicate: an entry older than 3 half-lives is prunable in
 * the monthly review — at that age the decay factor has fallen to
 * 0.125, so even a severity=relevance=1 entry weighs <= 0.125 and sits
 * below the significance threshold.
 */
export function isPrunable(entry: MemoryEntryRecord, today: number): boolean {
  const type = MEMORY_ENTRY_TYPES[entry.typeCode];
  if (type === undefined) {
    throw new CorruptInputError(
      "AIC-MEMORY-TYPE",
      `unknown memory type code ${String(entry.typeCode)} — cannot evaluate the pruning horizon`,
    );
  }
  return today - entry.day > MEMORY_PRUNE_HALF_LIVES * type.halfLifeDays;
}

/** The per-pair key (point lookups only — never iterated). */
function pairKey(actorId: number, counterpartyRef: number): string {
  return `${actorId}:${counterpartyRef}`;
}

/**
 * The memory ledger facade: the per-pair capped store. Writes validate
 * FIRST (a rejected entry changes nothing — no partial writes, no
 * allocator burns), then the cap rule runs: a pair above
 * MEMORY_CAP_PER_PAIR evicts its lowest-weight entry (ties: the lower
 * id — the older entry — goes first; deterministic).
 */
export class MemoryLedgerTable {
  private readonly table: AiStableTable;
  /** "actor:counterparty" -> entry ids, ascending (point lookups only). */
  private readonly byPair = new Map<string, number[]>();

  constructor(initialCapacity = 256) {
    this.table = new AiStableTable("AIC/memory", MEMORY_TABLE_COLUMNS, initialCapacity);
  }

  get liveCount(): number {
    return this.table.liveCount;
  }

  get nextEntryId(): number {
    return this.table.nextId;
  }

  liveEntryIds(): Uint32Array {
    return this.table.liveIds();
  }

  has(entryId: number): boolean {
    return this.table.has(entryId);
  }

  /**
   * Validate + append one entry, then enforce the per-pair cap. Returns
   * the new stable entry id. The eviction is a deterministic function of
   * (pair contents, today): same pair state, same evicted id.
   */
  addEntry(entry: MemoryEntryRecord, today: number): number {
    assertMemoryEntry(entry, today);
    const id = this.table.add([
      entry.actorId,
      entry.counterpartyRef,
      entry.typeCode,
      entry.severity,
      entry.strategicRelevance,
      entry.day,
      entry.eventId,
    ]);
    const key = pairKey(entry.actorId, entry.counterpartyRef);
    const list = this.byPair.get(key);
    if (list === undefined) {
      this.byPair.set(key, [id]);
    } else {
      list.push(id); // ascending: ids are allocated monotonically
      if (list.length > MEMORY_CAP_PER_PAIR) {
        let evictAt = 0;
        let evictWeight = Number.POSITIVE_INFINITY;
        for (let i = 0; i < list.length; i++) {
          const candidate = this.entryAt(list[i] as number);
          if (candidate === undefined) continue; // dead ids are swept below
          const w = memoryWeight(candidate, today);
          if (w < evictWeight) {
            evictWeight = w;
            evictAt = i;
          }
        }
        const evictId = list[evictAt] as number;
        this.table.remove(evictId);
        list.splice(evictAt, 1);
      }
    }
    return id;
  }

  /** Point-read one entry, or undefined. */
  entryAt(entryId: number): MemoryEntryRecord | undefined {
    const row = this.table.rowAt(entryId);
    if (row === undefined) return undefined;
    return {
      actorId: row[0] as number,
      counterpartyRef: row[1] as number,
      typeCode: row[2] as number,
      severity: row[3] as number,
      strategicRelevance: row[4] as number,
      day: row[5] as number,
      eventId: row[6] as number,
    };
  }

  /** The live entry ids of one pair, ascending. */
  entryIdsOfPair(actorId: number, counterpartyRef: number): readonly number[] {
    const list = this.byPair.get(pairKey(actorId, counterpartyRef));
    return list === undefined ? [] : list.slice();
  }

  /** The number of live entries of one pair (the cap check's read side). */
  pairSize(actorId: number, counterpartyRef: number): number {
    const list = this.byPair.get(pairKey(actorId, counterpartyRef));
    return list === undefined ? 0 : list.length;
  }

  /**
   * Remove one entry outright (the monthly pruning path; also
   * command-replay safe). Keeps the pair index consistent.
   */
  remove(entryId: number): boolean {
    const entry = this.entryAt(entryId);
    if (entry === undefined) return false;
    const removed = this.table.remove(entryId);
    if (removed) {
      const key = pairKey(entry.actorId, entry.counterpartyRef);
      const list = this.byPair.get(key);
      if (list !== undefined) {
        const at = list.indexOf(entryId);
        if (at >= 0) list.splice(at, 1);
        if (list.length === 0) this.byPair.delete(key);
      }
    }
    return removed;
  }

  /**
   * Prune every prunable entry of one pair (the monthly review's per-pair
   * sweep). Returns the removed ids in ascending order (deterministic).
   */
  prunePair(actorId: number, counterpartyRef: number, today: number): readonly number[] {
    const list = this.byPair.get(pairKey(actorId, counterpartyRef));
    if (list === undefined) return [];
    const removed: number[] = [];
    // walk a copy — remove() mutates the live list
    const snapshot = list.slice();
    for (const id of snapshot) {
      const entry = this.entryAt(id);
      if (entry === undefined) continue;
      if (isPrunable(entry, today)) {
        this.remove(id);
        removed.push(id);
      }
    }
    return removed;
  }

  /** SAV restore: replay one verified row under its ORIGINAL id. */
  insertRestored(entryId: number, entry: MemoryEntryRecord, currentDay: number): void {
    assertMemoryEntry(entry, currentDay);
    this.table.insertRestored(entryId, [
      entry.actorId,
      entry.counterpartyRef,
      entry.typeCode,
      entry.severity,
      entry.strategicRelevance,
      entry.day,
      entry.eventId,
    ]);
    const key = pairKey(entry.actorId, entry.counterpartyRef);
    const list = this.byPair.get(key);
    if (list === undefined) {
      this.byPair.set(key, [entryId]);
    } else {
      list.push(entryId); // ascending: restore replays in ascending id order
    }
  }

  /** The SAV gather surface (ascending ids + column-major values). */
  gather(): { readonly ids: Uint32Array; readonly values: readonly ArrayLike<number>[] } {
    return this.table.gather();
  }

  /** Factory-fresh reset (the SAV reconstruct entry). */
  clearAll(): void {
    this.table.clearAll();
    this.byPair.clear();
  }
}
