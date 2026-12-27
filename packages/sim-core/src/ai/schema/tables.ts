/**
 * packages/sim-core/src/ai/schema/tables.ts — the shared typed-array table
 * engine of the AI schema block (WBS-034027..034032 storage half, AIC#Actor
 * model, AUTO-049/050).
 *
 * ONE growable stable-id table engine for the six AI state tables (actors,
 * goals, plans, memory entries, traces, pressure sources). Every table is
 * column-major typed arrays (SoA) with stable u32 ids from the kernel
 * allocator (never reused) and id<->dense bookkeeping on the kernel dense
 * registry — the same primitives the knowledge store builds on (KNW
 * WBS-035014), factored once because the AI tables share exactly this
 * shape: flat append-mostly histories keyed by their stable id. The
 * per-family indexes (goals per actor, plans per goal, memory entries per
 * pair) live in the typed facades, not here.
 *
 * Division of validation labour (the schema-block rule):
 *   - THIS engine validates the STORAGE shape of every cell: finite
 *     numbers, integer-ness for the int kinds and the per-kind range
 *     ceilings (u8 0..255, u32 0..2^32-1, i32 -2^31..2^31-1 — the P04-RV-9
 *     lesson: a value beyond the column width would SILENTLY TRUNCATE in
 *     the typed array, which is corruption, not validation);
 *   - the TYPED FACADES validate the record semantics (closed enum codes,
 *     ranges like personality ∈ [0,1], status/reason alignment) BEFORE the
 *     first write — a rejected record changes nothing;
 *   - the CROSS-RECORD and CROSS-TABLE rules (one active goal per actor,
 *     dangling references, plan-set shape) belong to invariants.ts
 *     (WBS-034034), NOT to the facades — that separation is what lets the
 *     invariant checkers see the same corruption a buggy writer could
 *     produce.
 *
 * The SAV round-trip surface (the KNW template, WBS-035017): gather()
 * produces the chunk image in ASCENDING id order (two saves of the same
 * state are byte-identical — AUTO-050), and insertRestored(id, …) replays
 * a verified image under the ORIGINAL ids with the allocator advanced
 * past them (ascending order enforced; ids are never reused).
 *
 * Determinism: no clocks, no randomness, no Map/Set iteration (the
 * facades' family indexes are point-lookup Maps — LINT-DET-ORDER).
 */

import { StableIdAllocator, DenseIndexRegistry } from "../../kernel/registry.ts";
import { CorruptInputError } from "../../kernel/errors/taxonomy.ts";

/** The column kinds the AI tables use (a subset of the kernel's kinds). */
export type AiColumnKind = "float64" | "int32" | "uint32" | "uint8";

/** One declared column of an AI table (name + typed-array kind, frozen order). */
export interface AiColumnDecl {
  readonly name: string;
  readonly kind: AiColumnKind;
}

/** The per-kind range table (closed — every cell passes through it). */
const KIND_RANGES: Readonly<Record<AiColumnKind, {
  readonly min: number;
  readonly max: number;
  readonly integer: boolean;
}>> = {
  float64: { min: -Number.MAX_VALUE, max: Number.MAX_VALUE, integer: false },
  int32: { min: -0x8000_0000, max: 0x7fff_ffff, integer: true },
  uint32: { min: 0, max: 0xffff_ffff, integer: true },
  uint8: { min: 0, max: 0xff, integer: true },
};

type AnyColumn = Float64Array | Int32Array | Uint32Array | Uint8Array;

const MAX_U32 = 0xffff_ffff;

function makeArray(kind: AiColumnKind, capacity: number): AnyColumn {
  switch (kind) {
    case "float64": return new Float64Array(capacity);
    case "int32": return new Int32Array(capacity);
    case "uint32": return new Uint32Array(capacity);
    case "uint8": return new Uint8Array(capacity);
  }
}

/**
 * Validate one raw cell value against its column kind — the storage-shape
 * half of "no field lacks a validator" (WBS-034027 acceptance). NaN and
 * ±Infinity reject everywhere (RISK-056); integer kinds reject
 * non-integers and out-of-range values with a NAMED code (never a silent
 * truncation in the column).
 */
export function validateCell(table: string, column: AiColumnDecl, value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new CorruptInputError(
      "AIC-CELL-NOT-FINITE",
      `${table}.${column.name}: a ${column.kind} cell must be a finite number, got ${String(value)} (NaN/Infinity is forbidden in quantities)`,
    );
  }
  const range = KIND_RANGES[column.kind];
  if (range.integer && !Number.isInteger(value)) {
    throw new CorruptInputError(
      "AIC-CELL-NOT-INTEGER",
      `${table}.${column.name}: a ${column.kind} cell must be an integer, got ${String(value)}`,
    );
  }
  if (value < range.min || value > range.max) {
    throw new CorruptInputError(
      "AIC-CELL-RANGE",
      `${table}.${column.name}: value ${String(value)} is outside the ${column.kind} range [${range.min}, ${range.max}] (a wider value would silently truncate in the ${column.kind} column)`,
    );
  }
  return value;
}

/**
 * The stable-id SoA table engine. NOT the kernel EntityStore: the kernel
 * store owns tick brackets and system registration for SIMULATION
 * entities; the AI tables are domain state with restore semantics
 * (insertRestored) the kernel store does not expose — the same reasoning
 * as the knowledge store (KNW store.ts), factored into one engine because
 * all six AI tables share exactly this shape.
 *
 * ID 0 IS RESERVED: every AIC reference field (activeGoalId, lastTraceRef,
 * traceRef, eventId, …) uses 0 as its null reference — the very collision
 * the P04-RV-10 review caught (a first-insert id of 0 read back as "no
 * reference"). This engine therefore starts its allocator at 1, and a
 * restored id of 0 rejects with a named code.
 */
export class AiStableTable {
  readonly tableName: string;
  readonly columns: readonly AiColumnDecl[];
  private idAlloc = StableIdAllocator.fromAllocated(1);
  private index = new DenseIndexRegistry();
  private capacity: number;
  private length = 0;
  private colId: Uint32Array;
  private readonly arrays: AnyColumn[];

  constructor(tableName: string, columns: readonly AiColumnDecl[], initialCapacity = 64) {
    if (!Number.isInteger(initialCapacity) || initialCapacity < 1) {
      throw new CorruptInputError(
        "AIC-TABLE-CAPACITY",
        `${tableName}: initialCapacity must be an integer >= 1, got ${String(initialCapacity)}`,
      );
    }
    if (columns.length === 0) {
      throw new CorruptInputError(
        "AIC-TABLE-NO-COLUMNS",
        `${tableName}: a table needs at least one declared column`,
      );
    }
    this.tableName = tableName;
    this.columns = columns;
    this.capacity = initialCapacity;
    this.colId = new Uint32Array(initialCapacity);
    this.arrays = columns.map((c) => makeArray(c.kind, initialCapacity));
  }

  /** Number of live rows. */
  get liveCount(): number {
    return this.index.liveCount;
  }

  /** The allocator's next id (part of the saved state — restored with it). */
  get nextId(): number {
    return this.idAlloc.peek;
  }

  /** Live ids in ASCENDING order (the deterministic iteration order). */
  liveIds(): Uint32Array {
    return this.index.liveIds();
  }

  /** Does the id exist? (point lookup). */
  has(id: number): boolean {
    return this.index.has(id);
  }

  /**
   * Append one validated row; returns the new stable id. The values array
   * must match the declared column count exactly — a short or long row
   * rejects BEFORE any write (no partial writes on rejection).
   */
  add(values: readonly number[]): number {
    this.assertRowShape(values);
    const id = this.idAlloc.allocate();
    this.index.insert(id, this.length);
    this.writeRow(this.length, id, values);
    this.length += 1;
    return id;
  }

  /**
   * SAV reconstruct path: re-insert a row under its ORIGINAL stable id.
   * Id 0 is reserved (the null reference); ids must arrive in ascending
   * order and never below the allocator's next id (ids are never reused);
   * the allocator advances past the restored id so post-restore appends
   * continue monotonically. The row validates BEFORE any mutation
   * (allocator included).
   */
  insertRestored(id: number, values: readonly number[]): void {
    if (id === 0) {
      throw new CorruptInputError(
        "AIC-RESTORE-ID",
        `${this.tableName}: row id 0 is RESERVED — 0 is the null reference in every AIC reference field (first live id is 1)`,
      );
    }
    if (!Number.isInteger(id) || id < 0 || id > MAX_U32) {
      throw new CorruptInputError(
        "AIC-RESTORE-ID",
        `${this.tableName}: restored row id must be a u32, got ${String(id)}`,
      );
    }
    if (id < this.idAlloc.peek) {
      throw new CorruptInputError(
        "AIC-RESTORE-ORDER",
        `${this.tableName}: restored row id ${id} sorts below the allocator's next id ${this.idAlloc.peek} — restore runs in ascending id order and ids are never reused`,
      );
    }
    this.assertRowShape(values);
    this.idAlloc = StableIdAllocator.fromAllocated(id + 1);
    this.ensureCapacityFor(this.length);
    this.index.insert(id, this.length);
    this.writeRow(this.length, id, values);
    this.length += 1;
  }

  /**
   * Point-read one full row as a plain snapshot array in declared column
   * order (a copy — the caller can never alias the live columns), or
   * undefined for a dead/unknown id.
   */
  rowAt(id: number): readonly number[] | undefined {
    const dense = this.index.lookup(id);
    if (dense === undefined) return undefined;
    const out: number[] = [];
    for (let c = 0; c < this.columns.length; c++) {
      out.push((this.arrays[c] as AnyColumn)[dense] as number);
    }
    return out;
  }

  /**
   * Overwrite ONE cell of a live row (validated against the column kind).
   * The typed facades call this from their semantic mutators; a rejected
   * value changes nothing.
   */
  setCell(id: number, columnIndex: number, value: number): void {
    const dense = this.index.lookup(id);
    if (dense === undefined) {
      throw new CorruptInputError(
        "AIC-CELL-UNKNOWN-ROW",
        `${this.tableName}: setCell on unknown row id ${String(id)}`,
      );
    }
    const column = this.columns[columnIndex];
    if (column === undefined) {
      throw new CorruptInputError(
        "AIC-CELL-UNKNOWN-COLUMN",
        `${this.tableName}: setCell on unknown column index ${String(columnIndex)} (declared: ${this.columns.length} columns)`,
      );
    }
    (this.arrays[columnIndex] as AnyColumn)[dense] = validateCell(this.tableName, column, value);
  }

  /**
   * Swap-remove one row (the id becomes a tombstone forever). Idempotent
   * for dead/unknown ids (returns false — command-replay safe).
   */
  remove(id: number): boolean {
    const dense = this.index.lookup(id);
    if (dense === undefined) return false;
    const last = this.length - 1;
    if (dense !== last) {
      const movedId = this.colId[last] as number;
      this.copyRow(last, dense);
      this.index.rekey(movedId, dense);
    }
    this.length -= 1;
    this.index.remove(id);
    return true;
  }

  /**
   * The SAV gather surface: live ids ascending + column-major values.
   * values[c][j] is column c of the j-th live row (ascending id order) —
   * exactly the shape the SoA chunk serializer consumes.
   */
  gather(): {
    readonly ids: Uint32Array;
    readonly values: readonly ArrayLike<number>[];
  } {
    const ids = this.liveIds();
    const values: ArrayLike<number>[] = [];
    for (let c = 0; c < this.columns.length; c++) {
      const column = new Float64Array(ids.length);
      for (let j = 0; j < ids.length; j++) {
        const dense = this.index.lookup(ids[j] as number);
        if (dense === undefined) {
          throw new CorruptInputError(
            "AIC-GATHER-INCONSISTENT",
            `${this.tableName}: row ${String(ids[j])} is live but has no dense slot — inconsistent table`,
          );
        }
        column[j] = (this.arrays[c] as AnyColumn)[dense] as number;
      }
      values.push(column);
    }
    return { ids, values };
  }

  /**
   * Factory-fresh reset (the SAV reconstruct entry): clear, then replay a
   * verified image with insertRestored. The allocator resets WITH the
   * state to its origin (id 1 — 0 stays reserved) — the saved image owns
   * the whole id space.
   */
  clearAll(): void {
    this.idAlloc = StableIdAllocator.fromAllocated(1);
    this.index = new DenseIndexRegistry();
    this.length = 0;
  }

  /** Row-shape gate: exact column count, every cell storage-validated. */
  private assertRowShape(values: readonly number[]): void {
    if (!Array.isArray(values) || values.length !== this.columns.length) {
      throw new CorruptInputError(
        "AIC-ROW-SHAPE",
        `${this.tableName}: a row must carry exactly ${this.columns.length} values (${this.columns.map((c) => c.name).join(", ")}), got ${values.length}`,
      );
    }
    for (let c = 0; c < this.columns.length; c++) {
      validateCell(this.tableName, this.columns[c] as AiColumnDecl, values[c] as number);
    }
  }

  /** Grow every column (and the id bookkeeping column) to nextCapacity. */
  private ensureCapacityFor(dense: number): void {
    if (dense < this.capacity) return;
    let next = this.capacity;
    while (dense >= next) next *= 2;
    const ids = new Uint32Array(next);
    ids.set(this.colId);
    this.colId = ids;
    for (let c = 0; c < this.arrays.length; c++) {
      const kind = this.columns[c] as AiColumnDecl;
      const old = this.arrays[c] as AnyColumn;
      const bigger = makeArray(kind.kind, next);
      bigger.set(old as never);
      this.arrays[c] = bigger;
    }
    this.capacity = next;
  }

  private writeRow(dense: number, id: number, values: readonly number[]): void {
    this.ensureCapacityFor(dense);
    this.colId[dense] = id;
    for (let c = 0; c < this.columns.length; c++) {
      (this.arrays[c] as AnyColumn)[dense] = validateCell(
        this.tableName,
        this.columns[c] as AiColumnDecl,
        values[c] as number,
      );
    }
  }

  private copyRow(from: number, to: number): void {
    this.colId[to] = this.colId[from] as number;
    for (let c = 0; c < this.arrays.length; c++) {
      (this.arrays[c] as AnyColumn)[to] = (this.arrays[c] as AnyColumn)[from] as number;
    }
  }
}
