/**
 * packages/sim-core/src/events/schema/archive.ts — the append-only world
 * archive (WBS-036021, EVT#archive-schema, AUTO-041/057).
 *
 * THE APPEND-ONLY CONTRACT, enforced by construction (the frozen EVT
 * spec, Data/Archive schema): the ONLY mutating operation on the archive
 * is append. There is NO update and NO delete anywhere on the surface —
 * not a no-op, not a named error, simply NO such method; corrections are
 * NEW records carrying a correctionOf reference to the earlier seq (edge
 * case 7, ASM-EVT-05), and pruning (a later-phase rollup) compresses the
 * SAVE chunk, never the in-memory archive. Every appended entry is
 * stored as a DEEP-FROZEN structural copy and handed back frozen: a
 * write through any returned reference THROWS in strict mode (an ES
 * module is always strict), which is the mechanical "update rejected"
 * behaviour of the acceptance fixtures.
 *
 * UNIQUE IDS: the record ordinal (seq) is unique and the append order is
 * the ordinal order — append REJECTS a duplicate seq (EVT-ARCHIVE-
 * DUPLICATE-SEQ) and a non-increasing seq (EVT-ARCHIVE-SEQ-ORDER), so
 * the seq column doubles as a sorted index (binary-search point
 * lookups; no unordered container anywhere).
 *
 * The archive entry = the event record (validated by ONE code path —
 * validateEventRecord, WBS-036019) + the 6+1 archive filter keys (the
 * country/province/good/war/crisis/government/organization/topic
 * projection of the EVT spec's archive table) + the sourceType class
 * (public/official/estimate, AUTO-040/044) + the optional correctionOf.
 * The FLAT SoA columns of the physical SAV chunk (chunk 35) are the SAV
 * domain's projection of this logical shape (WBS-036058, P25); archive
 * QUERY logic (the browser's 6-key filters) is excluded per the task
 * boundary (WBS-036061, P26).
 *
 * Determinism: pure data structure — no clock, no randomness; iteration
 * only over insertion-ordered arrays.
 */

import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";
import { assertEventRecord, serialiseEventRecord, stringifyUnknown } from "./event.ts";
import type { EventRecord } from "./event.ts";

/** The closed source-type table — EXACTLY 3 values (AUTO-040/044). */
export const ARCHIVE_SOURCE_TYPES = ["public", "official", "estimate"] as const;

export type ArchiveSourceType = (typeof ARCHIVE_SOURCE_TYPES)[number];

const SOURCE_TYPE_SET: ReadonlySet<string> = new Set<string>(ARCHIVE_SOURCE_TYPES);

const MAX_U32 = 0xffff_ffff;
const MAX_U64 = 0xffff_ffff_ffff_ffffn;

/**
 * The archive filter keys — the 6 main browser keys + the topic key of
 * the frozen archive table. All optional (an event may be keyed by none
 * of them — e.g. a zero-actor global phenomenon); each present key must
 * be a stable u32 id (topicTag is the free-search string).
 */
export interface ArchiveFilterKeys {
  /** Filter key 1 — the country the event is about. */
  readonly countryId?: number;
  /** Filter key 2 — the province. */
  readonly provinceId?: number;
  /** Filter key 3 — the good (of the 31-good catalogue, AUTO-014). */
  readonly goodId?: number;
  /** Filter key 4 — the war. */
  readonly warId?: number;
  /** Filter key 4 — the crisis. */
  readonly crisisId?: number;
  /** Filter key 5 — the government term. */
  readonly governmentId?: number;
  /** Filter key 6 — the organization. */
  readonly organizationId?: number;
  /** Filter key 7 — the topic tag (free search). */
  readonly topicTag?: string;
}

/** One archived event: the record + its filter projection. */
export interface ArchiveEntry {
  /** The frozen 17-field event record (WBS-036019). */
  readonly event: EventRecord;
  /** The filter keys of the archive table. */
  readonly keys: ArchiveFilterKeys;
  /** The source type of the record's visibility class. */
  readonly sourceType: ArchiveSourceType;
  /** A correction points BACK at the seq it corrects (edge case 7). */
  readonly correctionOf?: bigint;
}

/** The EXACTLY-4 top-level fields of the archive entry shape. */
export const ARCHIVE_ENTRY_FIELDS = ["event", "keys", "sourceType", "correctionOf"] as const;

const KEY_NAMES = [
  "countryId",
  "provinceId",
  "goodId",
  "warId",
  "crisisId",
  "governmentId",
  "organizationId",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Deep-freeze a plain structural copy (records, arrays, nested objects). */
function deepFrozen<T>(value: T): T {
  if (Array.isArray(value)) {
    const copy = value.map((item) => deepFrozen(item));
    return Object.freeze(copy) as unknown as T;
  }
  if (isPlainObject(value)) {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      copy[key] = deepFrozen(value[key]);
    }
    return Object.freeze(copy) as unknown as T;
  }
  return value; // primitives (and the opaque payload's non-JSON leaves stay by value)
}

function isU32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= MAX_U32;
}

function validateKeys(keys: unknown): asserts keys is ArchiveFilterKeys {
  if (!isPlainObject(keys)) {
    throw new CorruptInputError(
      "EVT-ARCHIVE-KEYS",
      `the archive filter keys must be a plain object, got ${typeof keys}`,
    );
  }
  for (const key of Object.keys(keys)) {
    if (!(KEY_NAMES as readonly string[]).includes(key) && key !== "topicTag") {
      throw new CorruptInputError(
        "EVT-ARCHIVE-KEYS",
        `unknown filter key "${key}" — the archive projection is frozen to the 7 keys (${[...KEY_NAMES, "topicTag"].join(", ")})`,
      );
    }
  }
  for (const name of KEY_NAMES) {
    const value = keys[name];
    if (value !== undefined && !isU32(value)) {
      throw new CorruptInputError(
        "EVT-ARCHIVE-KEYS",
        `the filter key ${name} must be a stable u32 id, got ${String(value)}`,
      );
    }
  }
  const topic = keys.topicTag;
  if (topic !== undefined && (typeof topic !== "string" || topic.length === 0 || topic.length > 64)) {
    throw new CorruptInputError(
      "EVT-ARCHIVE-KEYS",
      `the topicTag must be a non-empty string of at most 64 chars, got ${stringifyUnknown(topic)}`,
    );
  }
}

/**
 * The append-only world archive. Reads: count/entryAt/entryBySeq/entries/
 * image; the ONLY write is append (see the module doc — no update, no
 * delete, corrections are new records).
 */
export class EventArchive {
  /** Insertion-ordered, seq-sorted entries (append enforces the order). */
  private readonly entryList: ArchiveEntry[] = [];
  /** The sorted seq column — the binary-search substrate of entryBySeq. */
  private readonly seqColumn: bigint[] = [];

  /** Number of archived entries. */
  get count(): number {
    return this.entryList.length;
  }

  /** The last appended seq (undefined on an empty archive). */
  lastSeq(): bigint | undefined {
    return this.seqColumn.length === 0 ? undefined : (this.seqColumn[this.seqColumn.length - 1] as bigint);
  }

  /**
   * The entries in append order — a FROZEN SHALLOW COPY of the internal
   * list (the entries themselves are deep-frozen at append, so the copy
   * shares them safely): structural writes on the returned array throw
   * and NEVER reach the archive (the surface exposes no live interior).
   */
  entries(): readonly ArchiveEntry[] {
    return Object.freeze(this.entryList.slice());
  }

  /** The entry at an append-order index (0-based), or undefined. */
  entryAt(index: number): ArchiveEntry | undefined {
    return this.entryList[index];
  }

  /** Binary-search point lookup by seq (the unique, sorted id column). */
  entryBySeq(seq: bigint): ArchiveEntry | undefined {
    let lo = 0;
    let hi = this.seqColumn.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((this.seqColumn[mid] as bigint) < seq) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    if (lo < this.seqColumn.length && (this.seqColumn[lo] as bigint) === seq) {
      return this.entryList[lo] as ArchiveEntry;
    }
    return undefined;
  }

  /**
   * The canonical image of the whole archive — the deterministic
   * integrity basis of the append-only property run (WBS-036029): two
   * archives with the same appended history produce the same string, and
   * ANY mutation of a stored record changes it.
   */
  image(): string {
    const parts: string[] = [];
    for (const entry of this.entryList) {
      parts.push(serialiseEventRecord(entry.event));
      parts.push(
        JSON.stringify([
          entry.keys.countryId ?? null,
          entry.keys.provinceId ?? null,
          entry.keys.goodId ?? null,
          entry.keys.warId ?? null,
          entry.keys.crisisId ?? null,
          entry.keys.governmentId ?? null,
          entry.keys.organizationId ?? null,
          entry.keys.topicTag ?? null,
        ]),
      );
      parts.push(entry.sourceType);
      parts.push(entry.correctionOf === undefined ? "null" : entry.correctionOf.toString());
    }
    return `[${parts.join(",")}]`;
  }

  /**
   * Validate and append ONE entry. Rejections are NAMED:
   *   EVT-ARCHIVE-NOT-OBJECT / EVT-ARCHIVE-UNKNOWN-FIELD
   *   EVT-ARCHIVE-MISSING-FIELD   the entry shape is exactly 4 fields
   *                               (correctionOf may be absent)
   *   EVT-ARCHIVE-SOURCE-TYPE     outside the closed 3-value table
   *   EVT-ARCHIVE-CORRECTION-OF   a correction must point at an EXISTING
   *                               EARLIER record (append-only corrections)
   *   EVT-ARCHIVE-DUPLICATE-SEQ   the seq is already archived
   *   EVT-ARCHIVE-SEQ-ORDER       the seq is not strictly increasing (the
   *                               allocation order IS the archive order)
   * plus the record's own EVT-RECORD-* issues from ONE validation path.
   */
  append(entry: unknown): bigint {
    if (!isPlainObject(entry)) {
      throw new CorruptInputError(
        "EVT-ARCHIVE-NOT-OBJECT",
        `an archive entry must be a plain object, got ${typeof entry}`,
      );
    }
    const keys = Object.keys(entry);
    for (const key of keys) {
      if (!(ARCHIVE_ENTRY_FIELDS as readonly string[]).includes(key)) {
        throw new CorruptInputError(
          "EVT-ARCHIVE-UNKNOWN-FIELD",
          `unknown archive entry field "${key}" — the entry shape is frozen to exactly ${ARCHIVE_ENTRY_FIELDS.join(", ")}`,
        );
      }
    }
    if (entry.event === undefined || entry.keys === undefined || entry.sourceType === undefined) {
      throw new CorruptInputError(
        "EVT-ARCHIVE-MISSING-FIELD",
        `an archive entry carries event, keys and sourceType (correctionOf optional) — got [${keys.join(", ")}]`,
      );
    }
    // ONE record validation path (WBS-036019)
    const event = assertEventRecord(entry.event);
    validateKeys(entry.keys);
    if (!SOURCE_TYPE_SET.has(entry.sourceType as string)) {
      throw new CorruptInputError(
        "EVT-ARCHIVE-SOURCE-TYPE",
        `unknown source type ${JSON.stringify(entry.sourceType) ?? String(entry.sourceType)} (closed table of exactly ${ARCHIVE_SOURCE_TYPES.length}: ${ARCHIVE_SOURCE_TYPES.join(", ")})`,
      );
    }
    let correctionOf: bigint | undefined;
    if (entry.correctionOf !== undefined) {
      if (typeof entry.correctionOf !== "bigint" || entry.correctionOf < 1n || entry.correctionOf > MAX_U64) {
        throw new CorruptInputError(
          "EVT-ARCHIVE-CORRECTION-OF",
          `a correction reference must be a u64 bigint >= 1, got ${String(entry.correctionOf)}`,
        );
      }
      correctionOf = entry.correctionOf;
      if (correctionOf >= event.seq || this.entryBySeq(correctionOf) === undefined) {
        throw new CorruptInputError(
          "EVT-ARCHIVE-CORRECTION-OF",
          `a correction must reference an EXISTING EARLIER record: correctionOf=${correctionOf.toString()} vs the new seq ${event.seq.toString()}`,
        );
      }
    }
    // unique + monotonic ordinal (the allocation order is the archive order)
    const last = this.lastSeq();
    if (last !== undefined && event.seq === last) {
      throw new CorruptInputError(
        "EVT-ARCHIVE-DUPLICATE-SEQ",
        `the seq ${event.seq.toString()} is already archived — ordinals are unique`,
      );
    }
    if (this.entryBySeq(event.seq) !== undefined) {
      throw new CorruptInputError(
        "EVT-ARCHIVE-DUPLICATE-SEQ",
        `the seq ${event.seq.toString()} is already archived — ordinals are unique`,
      );
    }
    if (last !== undefined && event.seq < last) {
      throw new CorruptInputError(
        "EVT-ARCHIVE-SEQ-ORDER",
        `the archive appends in allocation order: the new seq ${event.seq.toString()} must exceed the last seq ${last.toString()}`,
      );
    }
    // validated — write the deep-frozen structural copy
    const stored: ArchiveEntry = deepFrozen({
      event,
      keys: entry.keys,
      sourceType: entry.sourceType,
      ...(correctionOf === undefined ? {} : { correctionOf }),
    }) as ArchiveEntry;
    this.entryList.push(stored);
    this.seqColumn.push(event.seq);
    return event.seq;
  }
}
