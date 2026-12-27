/**
 * packages/sim-core/src/knowledge/store.ts — the typed-array knowledge
 * record store (WBS-035014 storage half + the WBS-035017 round-trip
 * surface; KNW#State, AUTO-049/050).
 *
 * Layout: one SoA family keyed by (observerId, subjectId, topicCode) with
 * stable u32 record ids (StableIdAllocator — never reused) and a
 * DenseIndexRegistry for id <-> dense-slot bookkeeping. The 10 data
 * columns are typed arrays (float64 for the two quantitative families,
 * int32/uint32 for days and ids, uint8 for the source-class code):
 *
 *   observerId u32 | subjectId u32 | topicCode u32 | estimate f64 |
 *   confidenceLow f64 | confidenceHigh f64 | timestamp i32 |
 *   sourceClassCode u8 | sourceRef u32 | delay i32
 *
 * Every mutation validates FIRST and writes SECOND (a rejected record
 * changes nothing — no partial writes). A record whose observer and
 * subject are the same entity is refused (edge case 9: own data is owner
 * truth, never a knowledge record). Multiple records per key are the
 * bounded history window; `latestFor` picks the freshest (max timestamp,
 * ties broken by the higher id — deterministic).
 *
 * The SAV round-trip surface: `liveIds()` + `rowAt()` gather the chunk
 * (ascending id order), and `insertRestored(id, …)` re-inserts a row
 * under its ORIGINAL stable id (ids are part of the saved state) with the
 * allocator advanced past it — restoring an id below the allocator's next
 * id rejects (ids are never reused). `clearAll()` is the reconstruct
 * entry: a factory-fresh reset for replaying a verified image.
 *
 * Determinism: no clocks, no randomness; the key index is point-lookup
 * only (Map iteration is forbidden — LINT-DET-ORDER) and the per-key id
 * lists are plain arrays in ascending id order.
 */

import { StableIdAllocator, DenseIndexRegistry } from "../kernel/registry.ts";
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";
import { sourceClassCode, sourceClassFromCode } from "./records.ts";
import type { KnowledgeRecord } from "./records.ts";
import { assertKnowledgeRecord } from "./validators.ts";

/** The store's declared column layout (name + typed-array kind, frozen order). */
export const KNOWLEDGE_STORE_COLUMNS: readonly { readonly name: string; readonly kind: string }[] = [
  { name: "observerId", kind: "uint32" },
  { name: "subjectId", kind: "uint32" },
  { name: "topicCode", kind: "uint32" },
  { name: "estimate", kind: "float64" },
  { name: "confidenceLow", kind: "float64" },
  { name: "confidenceHigh", kind: "float64" },
  { name: "timestamp", kind: "int32" },
  { name: "sourceClassCode", kind: "uint8" },
  { name: "sourceRef", kind: "uint32" },
  { name: "delay", kind: "int32" },
];

/** One full row (key + record) as a frozen point-read snapshot. */
export interface KnowledgeRow {
  readonly observerId: number;
  readonly subjectId: number;
  readonly topicCode: number;
  readonly record: KnowledgeRecord;
}

const MAX_U32 = 0xffff_ffff;

function keyString(observerId: number, subjectId: number, topicCode: number): string {
  return `${observerId}:${subjectId}:${topicCode}`;
}

/**
 * The knowledge record store. Not an EntityStore: the triple key and the
 * window semantics are knowledge-domain machinery; the kernel primitives
 * (allocator + dense registry) are reused as-is.
 */
export class KnowledgeStore {
  private idAlloc = new StableIdAllocator();
  private index = new DenseIndexRegistry();
  /** key -> record ids, ascending (point lookups only — never Map iteration). */
  private readonly byKey = new Map<string, number[]>();
  private capacity: number;
  private length = 0;
  /** dense -> id (the swap-remove bookkeeping column; derivable, never serialised). */
  private colId: Uint32Array;
  private colObserverId: Uint32Array;
  private colSubjectId: Uint32Array;
  private colTopicCode: Uint32Array;
  private colEstimate: Float64Array;
  private colConfidenceLow: Float64Array;
  private colConfidenceHigh: Float64Array;
  private colTimestamp: Int32Array;
  private colSourceClassCode: Uint8Array;
  private colSourceRef: Uint32Array;
  private colDelay: Int32Array;

  constructor(initialCapacity = 64) {
    if (!Number.isInteger(initialCapacity) || initialCapacity < 1) {
      throw new CorruptInputError(
        "KNW-STORE-CAPACITY",
        `initialCapacity must be an integer >= 1, got ${String(initialCapacity)}`,
      );
    }
    this.capacity = initialCapacity;
    this.colId = new Uint32Array(initialCapacity);
    this.colObserverId = new Uint32Array(initialCapacity);
    this.colSubjectId = new Uint32Array(initialCapacity);
    this.colTopicCode = new Uint32Array(initialCapacity);
    this.colEstimate = new Float64Array(initialCapacity);
    this.colConfidenceLow = new Float64Array(initialCapacity);
    this.colConfidenceHigh = new Float64Array(initialCapacity);
    this.colTimestamp = new Int32Array(initialCapacity);
    this.colSourceClassCode = new Uint8Array(initialCapacity);
    this.colSourceRef = new Uint32Array(initialCapacity);
    this.colDelay = new Int32Array(initialCapacity);
  }

  /** Number of live records. */
  get liveCount(): number {
    return this.index.liveCount;
  }

  /** Live record ids in ASCENDING order (the deterministic iteration order). */
  liveIds(): Uint32Array {
    return this.index.liveIds();
  }

  /** The allocator's next id (serialisable state — part of the SAV image). */
  get nextRecordId(): number {
    return this.idAlloc.peek;
  }

  private ensureCapacity(): void {
    if (this.length < this.capacity) return;
    const next = this.capacity * 2;
    const growU32 = (col: Uint32Array): Uint32Array => {
      const bigger = new Uint32Array(next);
      bigger.set(col);
      return bigger;
    };
    const growF64 = (col: Float64Array): Float64Array => {
      const bigger = new Float64Array(next);
      bigger.set(col);
      return bigger;
    };
    const growI32 = (col: Int32Array): Int32Array => {
      const bigger = new Int32Array(next);
      bigger.set(col);
      return bigger;
    };
    const growU8 = (col: Uint8Array): Uint8Array => {
      const bigger = new Uint8Array(next);
      bigger.set(col);
      return bigger;
    };
    this.colId = growU32(this.colId);
    this.colObserverId = growU32(this.colObserverId);
    this.colSubjectId = growU32(this.colSubjectId);
    this.colTopicCode = growU32(this.colTopicCode);
    this.colEstimate = growF64(this.colEstimate);
    this.colConfidenceLow = growF64(this.colConfidenceLow);
    this.colConfidenceHigh = growF64(this.colConfidenceHigh);
    this.colTimestamp = growI32(this.colTimestamp);
    this.colSourceClassCode = growU8(this.colSourceClassCode);
    this.colSourceRef = growU32(this.colSourceRef);
    this.colDelay = growI32(this.colDelay);
    this.capacity = next;
  }

  /** Validate + append one record under its key; returns the new stable id. */
  addRecord(
    observerId: number,
    subjectId: number,
    topicCode: number,
    record: KnowledgeRecord,
    currentDay: number,
  ): number {
    const id = this.idAlloc.allocate();
    this.insertValidated(id, observerId, subjectId, topicCode, record, currentDay);
    return id;
  }

  /**
   * SAV reconstruct path: re-insert a record under its ORIGINAL stable id.
   * Ids must arrive in ascending order and never below the allocator's
   * next id (ids are never reused); the allocator is advanced past the
   * restored id so post-restore appends continue monotonically.
   */
  insertRestored(
    id: number,
    observerId: number,
    subjectId: number,
    topicCode: number,
    record: KnowledgeRecord,
    currentDay: number,
  ): void {
    if (!Number.isInteger(id) || id < 0 || id > MAX_U32) {
      throw new CorruptInputError("KNW-RESTORE-ID", `restored record id must be a u32, got ${String(id)}`);
    }
    if (id < this.idAlloc.peek) {
      throw new CorruptInputError(
        "KNW-RESTORE-ORDER",
        `restored record id ${id} sorts below the allocator's next id ${this.idAlloc.peek} — restore runs in ascending id order and ids are never reused`,
      );
    }
    // validate BEFORE any mutation (allocator swap included)
    this.validateKey(observerId, subjectId, topicCode);
    assertKnowledgeRecord(record, currentDay);
    this.idAlloc = StableIdAllocator.fromAllocated(id + 1);
    this.insertValidated(id, observerId, subjectId, topicCode, record, currentDay);
  }

  /** The shared write path — callers have already validated. */
  private insertValidated(
    id: number,
    observerId: number,
    subjectId: number,
    topicCode: number,
    record: KnowledgeRecord,
    currentDay: number,
  ): void {
    this.validateKey(observerId, subjectId, topicCode);
    assertKnowledgeRecord(record, currentDay);
    this.ensureCapacity();
    const dense = this.length;
    this.colId[dense] = id;
    this.colObserverId[dense] = observerId;
    this.colSubjectId[dense] = subjectId;
    this.colTopicCode[dense] = topicCode;
    this.colEstimate[dense] = record.estimate;
    this.colConfidenceLow[dense] = record.confidence[0];
    this.colConfidenceHigh[dense] = record.confidence[1];
    this.colTimestamp[dense] = record.timestamp;
    this.colSourceClassCode[dense] = sourceClassCode(record.source.kind);
    this.colSourceRef[dense] = record.source.ref;
    this.colDelay[dense] = record.delay;
    this.length += 1;
    this.index.insert(id, dense);
    const key = keyString(observerId, subjectId, topicCode);
    const list = this.byKey.get(key);
    if (list === undefined) {
      this.byKey.set(key, [id]);
    } else {
      list.push(id); // ascending: ids are allocated/restored monotonically
    }
  }

  /** Key validation — u32 ids and the no-self-record rule (edge case 9). */
  private validateKey(observerId: number, subjectId: number, topicCode: number): void {
    const assertU32 = (value: number, what: string): void => {
      if (!Number.isInteger(value) || value < 0 || value > MAX_U32) {
        throw new CorruptInputError(
          "KNW-KEY-INVALID",
          `${what} must be a u32 entity id, got ${String(value)} (observers/subjects/topic codes are stable u32 ids)`,
        );
      }
    };
    assertU32(observerId, "observerId");
    assertU32(subjectId, "subjectId");
    assertU32(topicCode, "topicCode");
    if (observerId === subjectId) {
      throw new CorruptInputError(
        "KNW-SELF-RECORD",
        `observer ${observerId} cannot hold a knowledge record about itself (edge case 9: own data is owner truth, class 1 — never a knowledge record)`,
      );
    }
  }

  /** Point read of one full row (key + frozen record snapshot), or undefined. */
  rowAt(id: number): KnowledgeRow | undefined {
    const dense = this.index.lookup(id);
    if (dense === undefined) return undefined;
    const kind = sourceClassFromCode(this.colSourceClassCode[dense] as number);
    return {
      observerId: this.colObserverId[dense] as number,
      subjectId: this.colSubjectId[dense] as number,
      topicCode: this.colTopicCode[dense] as number,
      record: Object.freeze({
        estimate: this.colEstimate[dense] as number,
        confidence: Object.freeze([
          this.colConfidenceLow[dense] as number,
          this.colConfidenceHigh[dense] as number,
        ] as readonly [number, number]),
        timestamp: this.colTimestamp[dense] as number,
        source: Object.freeze({ kind, ref: this.colSourceRef[dense] as number }),
        delay: this.colDelay[dense] as number,
      }),
    };
  }

  /**
   * The id of the freshest record of one key AS OF one game day: the
   * max timestamp among records with timestamp <= asOfDay, ties broken
   * by the higher id (deterministic). A view never sees a record whose
   * reference time lies in the query day's future. Undefined when the
   * observer knows nothing about the subject on that topic by that day
   * (L0 — the view renders "unknown", never an error — failure case 9).
   */
  latestFor(observerId: number, subjectId: number, topicCode: number, asOfDay: number): number | undefined {
    if (!Number.isInteger(asOfDay) || asOfDay < 0) {
      throw new CorruptInputError(
        "KNW-DAY-INVALID",
        `asOfDay must be an integer game day >= 0, got ${String(asOfDay)}`,
      );
    }
    const list = this.byKey.get(keyString(observerId, subjectId, topicCode));
    if (list === undefined || list.length === 0) return undefined;
    let bestId = -1;
    let bestTimestamp = -1;
    for (let i = 0; i < list.length; i++) {
      const id = list[i] as number;
      const dense = this.index.lookup(id);
      if (dense === undefined) continue; // removed ids are swept from the list below
      const ts = this.colTimestamp[dense] as number;
      if (ts > asOfDay) continue; // a view as-of day D never sees the future
      if (ts > bestTimestamp || (ts === bestTimestamp && id > bestId)) {
        bestTimestamp = ts;
        bestId = id;
      }
    }
    return bestId < 0 ? undefined : bestId;
  }

  /**
   * Remove one record (swap-remove; the id becomes a tombstone forever).
   * Idempotent for dead/unknown ids (returns false — command replay safe).
   */
  remove(id: number): boolean {
    const dense = this.index.lookup(id);
    if (dense === undefined) return false;
    const key = keyString(
      this.colObserverId[dense] as number,
      this.colSubjectId[dense] as number,
      this.colTopicCode[dense] as number,
    );
    const last = this.length - 1;
    if (dense !== last) {
      const movedId = this.colId[last] as number;
      this.copyRow(last, dense);
      this.index.rekey(movedId, dense);
    }
    this.length -= 1;
    this.index.remove(id);
    // drop the id from its key list (point lookup; the array stays ascending)
    const list = this.byKey.get(key);
    if (list !== undefined) {
      const at = list.indexOf(id);
      if (at >= 0) list.splice(at, 1);
      if (list.length === 0) this.byKey.delete(key);
    }
    return true;
  }

  /** Copy one dense row onto another (the swap-remove primitive). */
  private copyRow(from: number, to: number): void {
    this.colId[to] = this.colId[from] as number;
    this.colObserverId[to] = this.colObserverId[from] as number;
    this.colSubjectId[to] = this.colSubjectId[from] as number;
    this.colTopicCode[to] = this.colTopicCode[from] as number;
    this.colEstimate[to] = this.colEstimate[from] as number;
    this.colConfidenceLow[to] = this.colConfidenceLow[from] as number;
    this.colConfidenceHigh[to] = this.colConfidenceHigh[from] as number;
    this.colTimestamp[to] = this.colTimestamp[from] as number;
    this.colSourceClassCode[to] = this.colSourceClassCode[from] as number;
    this.colSourceRef[to] = this.colSourceRef[from] as number;
    this.colDelay[to] = this.colDelay[from] as number;
  }

  /**
   * Factory-fresh reset (the SAV reconstruct entry: clear, then replay the
   * verified image with insertRestored). The allocator resets WITH the
   * state — the saved image owns the whole id space; the previous
   * incarnation's ids are irrelevant after a full state replacement (the
   * same semantics as the kernel serde restore path).
   */
  clearAll(): void {
    this.idAlloc = new StableIdAllocator();
    this.index = new DenseIndexRegistry();
    this.byKey.clear();
    this.length = 0;
  }
}
