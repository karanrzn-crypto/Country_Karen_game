/**
 * packages/sim-core/src/kernel/soa.ts — struct-of-arrays store allocator
 * with fixed-capacity growth (WBS-002017, KRN#entity-stores, ASM-KRN-04).
 *
 * One typed array per field, laid out column-major. Growth policy
 * (proposed, locked by tests): when the NEXT append would push the fill
 * ratio above 0.8, capacity doubles (one doubling always suffices because
 * the pre-growth ratio is <= 1.0). Reallocation NEVER happens inside a
 * tick — beginTick()/endTick() bracket a step and an append that would
 * grow the store mid-tick throws (E-FAULT class; the scheduler only adds
 * rows between steps). Freshly allocated segments are zero-filled
 * (TypedArray default) and freed rows are NOT recycled — dense-row
 * recycling is the registry's swap-remove business (WBS-002018), because
 * entity ids are never reused.
 *
 * The store automatically owns column 0: the reserved `id` column (uint32,
 * stable ids written by the registry). Schema field names may not use it.
 *
 * Determinism: no iteration over unordered containers (columns are the
 * declared order), no clocks, no randomness.
 */

import { assertValidEntitySchema } from "./schema.ts";
import type { EntitySchema, FieldDescriptor, TypedArrayKind } from "./schema.ts";

export type SoaColumn = Float64Array | Int32Array | Uint32Array | Int16Array | Uint16Array | Int8Array | Uint8Array;

/** Row values keyed by field name (id is assigned by the registry, not here). */
export type RowValues = Readonly<Record<string, number>>;

export const GROW_THRESHOLD = 0.8;
export const ID_COLUMN = "id";

function makeColumn(kind: TypedArrayKind, capacity: number): SoaColumn {
  switch (kind) {
    case "float64": return new Float64Array(capacity);
    case "int32": return new Int32Array(capacity);
    case "uint32": return new Uint32Array(capacity);
    case "int16": return new Int16Array(capacity);
    case "uint16": return new Uint16Array(capacity);
    case "int8": return new Int8Array(capacity);
    case "uint8": return new Uint8Array(capacity);
  }
}

/**
 * SoA store for one entity type. The typed arrays are reallocated on
 * growth only (double when the next append would exceed 80% fill); all
 * columns always have the same capacity, and rows [0, length) are dense.
 */
export class SoaStore {
  readonly typeCode: string;
  readonly ownerSystem: string;
  private readonly schema: EntitySchema;
  private readonly fieldNames: readonly string[];
  private columns: SoaColumn[];
  private storeLength = 0;
  private tickDepth = 0;

  constructor(schema: unknown) {
    this.schema = assertValidEntitySchema(schema);
    this.typeCode = this.schema.typeCode;
    this.ownerSystem = this.schema.ownerSystem;
    const fields = this.schema.fields;
    // reserved column check: the store prepends its own `id` column
    const reserved = fields.findIndex((f: FieldDescriptor) => f.name === ID_COLUMN);
    if (reserved >= 0) {
      throw new Error(
        `invalid entity schema "${this.typeCode}": field name "${ID_COLUMN}" is reserved for the stable-id column owned by the registry (WBS-002018)`,
      );
    }
    this.fieldNames = [ID_COLUMN, ...fields.map((f: FieldDescriptor) => f.name)];
    this.columns = [
      new Uint32Array(this.schema.initialCapacity),
      ...fields.map((f: FieldDescriptor) => makeColumn(f.kind, this.schema.initialCapacity)),
    ];
  }

  /** Number of dense rows currently in use. */
  get length(): number {
    return this.storeLength;
  }

  /** Current per-column capacity (same for every column). */
  get capacity(): number {
    return (this.columns[0] as Uint32Array).length;
  }

  /** Fill ratio (length / capacity) — grows when the NEXT append exceeds 0.8. */
  get fillRatio(): number {
    return this.storeLength / this.capacity;
  }

  /** True between beginTick() and endTick() — growth is refused inside. */
  get inTick(): boolean {
    return this.tickDepth > 0;
  }

  /** Field (column) names in store order — id first, then the schema order. */
  get columnNames(): readonly string[] {
    return this.fieldNames;
  }

  /** The typed array backing one column (read/write by the owning system). */
  column(name: string): SoaColumn {
    const idx = this.fieldNames.indexOf(name);
    if (idx < 0) {
      throw new Error(`unknown column "${name}" in store "${this.typeCode}" (columns: ${this.fieldNames.join(", ")})`);
    }
    return this.columns[idx] as SoaColumn;
  }

  /** Enter a tick bracket: growth is now forbidden until endTick(). */
  beginTick(): void {
    this.tickDepth += 1;
  }

  /** Leave a tick bracket (nesting-safe). */
  endTick(): void {
    if (this.tickDepth === 0) {
      throw new Error(`endTick() without a matching beginTick() on store "${this.typeCode}"`);
    }
    this.tickDepth -= 1;
  }

  /**
   * Append one row (values keyed by field name; missing keys default to 0,
   * unknown keys throw). Returns the dense index of the new row. Grows the
   * store per the 0.8 doubling policy when needed — and REFUSES to grow
   * inside a tick (KRN#entity-stores: "never reallocate inside a tick").
   */
  appendRow(row: RowValues): number {
    for (const key of Object.keys(row)) {
      if (!this.fieldNames.includes(key) || key === ID_COLUMN) {
        if (key === ID_COLUMN) {
          throw new Error(`appendRow refused: "${ID_COLUMN}" is written by the registry, not by row payloads (store "${this.typeCode}")`);
        }
        throw new Error(`appendRow refused: unknown field "${key}" on store "${this.typeCode}"`);
      }
    }
    this.ensureCapacityFor(this.storeLength + 1);
    const target = this.storeLength;
    for (const field of this.schema.fields) {
      const col = this.columns[this.fieldNames.indexOf(field.name)] as SoaColumn;
      const value = row[field.name] ?? 0;
      if (typeof value !== "number") {
        throw new Error(`appendRow refused: field "${field.name}" value must be a finite number, got ${String(value)} (store "${this.typeCode}")`);
      }
      if (Number.isNaN(value)) {
        // NaN is the "no value" marker and only exists in nullable columns
        if (field.nullable !== true) {
          throw new Error(`appendRow refused: NaN only allowed in nullable fields — "${field.name}" is not nullable (store "${this.typeCode}")`);
        }
      } else if (!Number.isFinite(value)) {
        // Infinity is forbidden in quantities (KRN#entity-stores, RISK-056)
        throw new Error(`appendRow refused: field "${field.name}" must be finite, got ${String(value)} (Infinity is forbidden in quantities)`);
      }
      col[target] = value;
    }
    this.storeLength = target + 1;
    return target;
  }

  /**
   * Swap-remove support: copy dense row `from` onto dense row `to`
   * (to < from expected: the LAST row lands on the removed row's slot).
   * The caller (registry orchestration) keeps id→index mappings in sync.
   */
  copyRow(from: number, to: number): void {
    if (from < 0 || from >= this.storeLength || to < 0 || to >= this.storeLength) {
      throw new Error(`copyRow indices out of range: ${from} -> ${to} (length ${this.storeLength}, store "${this.typeCode}")`);
    }
    for (const col of this.columns) {
      col[to] = col[from] as number;
    }
  }

  /** Drop the last dense row (completes a swap-remove; length shrinks by 1). */
  popRow(): void {
    if (this.storeLength === 0) {
      throw new Error(`popRow on empty store "${this.typeCode}"`);
    }
    // zero the vacated row so serialised output never leaks stale bits
    for (const col of this.columns) {
      col[this.storeLength - 1] = 0;
    }
    this.storeLength -= 1;
  }

  /**
   * Growth policy (ASM-KRN-04): grow only when the next append would push
   * the fill ratio ABOVE 0.8 — doubling once (a pre-growth ratio <= 1.0
   * halves to <= 0.5; loop only for multi-row jumps). Refuses to grow
   * inside a tick (KRN#entity-stores: "never reallocate inside a tick").
   */
  private ensureCapacityFor(needed: number): void {
    if (needed / this.capacity <= GROW_THRESHOLD) return;
    let next = this.capacity;
    while (needed / next > GROW_THRESHOLD) {
      next *= 2;
    }
    if (this.tickDepth > 0) {
      throw new Error(
        `E-SOA-TICK-GROW: store "${this.typeCode}" would grow from ${this.capacity} to ${next} inside a tick — reallocation is forbidden mid-tick (KRN#entity-stores)`,
      );
    }
    this.reallocate(next);
  }

  /** Reallocation: new arrays (zero-filled) + copy of the dense prefix. */
  private reallocate(nextCapacity: number): void {
    const next = [new Uint32Array(nextCapacity) as SoaColumn];
    for (const field of this.schema.fields) {
      next.push(makeColumn(field.kind, nextCapacity));
    }
    for (let c = 0; c < this.columns.length; c++) {
      const src = this.columns[c] as SoaColumn;
      const dst = next[c] as SoaColumn;
      for (let i = 0; i < this.storeLength; i++) {
        dst[i] = src[i] as number;
      }
    }
    this.columns = next;
  }
}
