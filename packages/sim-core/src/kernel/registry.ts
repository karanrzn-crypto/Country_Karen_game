/**
 * packages/sim-core/src/kernel/registry.ts — stable ID allocator and dense
 * index registry (WBS-002018, KRN#entity-stores, AUTO-043).
 *
 * Stable ids are u32, strictly increasing per entity type and NEVER reused
 * (zero id recycling — a removed id stays a tombstone forever, so a stale
 * reference can never silently point at a new entity). Removal is
 * swap-remove: the last dense row lands on the vacated slot and the moved
 * row's mapping is re-keyed, keeping the SoA store dense at all times.
 *
 * The internal live-id list is a SORTED Uint32Array (binary search +
 * copyWithin), which is also the ordered-iteration substrate for
 * WBS-002021: ascending stable-id order with no unordered-container
 * iteration anywhere (ADR-0004 DET-R2).
 *
 * EntityStore glues the three pieces together: it owns the SoaStore
 * (WBS-002017), writes the id column on add, and keeps id→denseIndex in
 * sync across swap-removes — the ONLY place allowed to orchestrate the
 * two-way bookkeeping.
 */

import type { EntitySchema } from "./schema.ts";
import { SoaStore } from "./soa.ts";
import type { RowValues, SoaColumn } from "./soa.ts";

const MAX_U32 = 0xffff_ffff;

/** Insert `id` into the sorted tombstone list at its binary-search position. */
function insertSortedTombstone(list: number[], id: number): void {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((list[mid] as number) < id) lo = mid + 1;
    else hi = mid;
  }
  list.splice(lo, 0, id);
}

/** Monotonic u32 id source per entity type — ids are never reused. */
export class StableIdAllocator {
  private nextValue = 0;

  /** Allocate the next id (0, 1, 2, ... strictly increasing). */
  allocate(): number {
    if (this.nextValue > MAX_U32) {
      throw new Error("E-ID-EXHAUSTED: u32 id space exhausted (4,294,967,296 ids allocated for this entity type — KRN#entity-stores)");
    }
    const id = this.nextValue;
    this.nextValue += 1;
    return id;
  }

  /** The id the next allocate() will return (observation only). */
  get peek(): number {
    return this.nextValue;
  }

  /** Number of ids handed out so far (serialisable state for SAV). */
  get allocated(): number {
    return this.nextValue;
  }

  /** Restore from a serialised allocated count (SAV round-trip hook). */
  static fromAllocated(count: number): StableIdAllocator {
    if (!Number.isInteger(count) || count < 0 || count > MAX_U32 + 1) {
      throw new Error(`fromAllocated refused: count must be an integer in [0, 2^32], got ${String(count)}`);
    }
    const a = new StableIdAllocator();
    a.nextValue = count;
    return a;
  }
}

/**
 * Dense index registry: sorted live ids + parallel dense indices + a
 * tombstone set. All operations are binary-search based; the sorted id
 * array is the deterministic iteration order (ascending ids).
 */
export interface DenseIndexImage {
  /** Live ids (ascending) with their dense indices — parallel arrays. */
  readonly ids: readonly number[];
  readonly idxs: readonly number[];
  /** Removed ids (ascending, unique — the tombstone population). */
  readonly tombstones: readonly number[];
}
export class DenseIndexRegistry {
  private ids = new Uint32Array(16);
  private idxs = new Uint32Array(16);
  private size = 0;
  /** Tombstone membership (point lookups only — never iterated). */
  private readonly tombstones = new Set<number>();
  /** Tombstones as a SORTED array — the deterministic iteration order. */
  private tombstoneList: number[] = [];

  /** Number of live ids. */
  get liveCount(): number {
    return this.size;
  }

  /** Number of removed ids (never reused — the tombstone population). */
  get tombstoneCount(): number {
    return this.tombstoneList.length;
  }

  /** Ascending live ids as a READ-ONLY view (do not mutate; iteration order). */
  liveIds(): Uint32Array {
    return this.ids.subarray(0, this.size);
  }

  /** Binary search: insertion point of `id` (first index with ids[i] >= id). */
  private lowerBound(id: number): number {
    let lo = 0;
    let hi = this.size;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((this.ids[mid] as number) < id) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private ensureCapacity(): void {
    if (this.size < this.ids.length) return;
    const nextIds = new Uint32Array(this.ids.length * 2);
    const nextIdxs = new Uint32Array(this.idxs.length * 2);
    nextIds.set(this.ids);
    nextIdxs.set(this.idxs);
    this.ids = nextIds;
    this.idxs = nextIdxs;
  }

  /** Register a live id at dense index `denseIdx` (must be new). */
  insert(id: number, denseIdx: number): void {
    if (!Number.isInteger(id) || id < 0 || id > MAX_U32) {
      throw new Error(`insert refused: id must be a u32, got ${String(id)}`);
    }
    if (this.tombstones.has(id)) {
      throw new Error(`insert refused: id ${id} was removed before — ids are never reused (KRN#entity-stores)`);
    }
    const pos = this.lowerBound(id);
    if (pos < this.size && (this.ids[pos] as number) === id) {
      throw new Error(`insert refused: id ${id} already live`);
    }
    this.ensureCapacity();
    this.ids.copyWithin(pos + 1, pos, this.size);
    this.idxs.copyWithin(pos + 1, pos, this.size);
    this.ids[pos] = id;
    this.idxs[pos] = denseIdx;
    this.size += 1;
  }

  /** Dense index of a live id, or undefined for dead/unknown ids. */
  lookup(id: number): number | undefined {
    const pos = this.lowerBound(id);
    if (pos < this.size && (this.ids[pos] as number) === id) {
      return this.idxs[pos] as number;
    }
    return undefined;
  }

  /** Whether the id is live (false for tombstones and unknown ids). */
  has(id: number): boolean {
    return this.lookup(id) !== undefined;
  }

  /**
   * Remove a live id: marks the tombstone and returns the dense index the
   * caller must swap-remove. Throws for dead/unknown ids.
   */
  remove(id: number): number {
    const pos = this.lowerBound(id);
    if (pos >= this.size || (this.ids[pos] as number) !== id) {
      throw new Error(`remove refused: id ${id} is not live`);
    }
    const denseIdx = this.idxs[pos] as number;
    this.ids.copyWithin(pos, pos + 1, this.size);
    this.idxs.copyWithin(pos, pos + 1, this.size);
    this.size -= 1;
    this.tombstones.add(id);
    insertSortedTombstone(this.tombstoneList, id);
    return denseIdx;
  }

  /** Update the dense index of a live id after its row moved (swap-remove). */
  rekey(id: number, newDenseIdx: number): void {
    const pos = this.lowerBound(id);
    if (pos >= this.size || (this.ids[pos] as number) !== id) {
      throw new Error(`rekey refused: id ${id} is not live`);
    }
    this.idxs[pos] = newDenseIdx;
  }

  /**
   * Mark `id` as removed WITHOUT touching the live arrays (serializer-hook
   * restore path, WBS-002043): the restore replays the live rows first and
   * then re-creates the tombstone population. Live or duplicate ids reject.
   */
  markTombstone(id: number): void {
    if (!Number.isInteger(id) || id < 0 || id > MAX_U32) {
      throw new Error(`markTombstone refused: id must be a u32, got ${String(id)}`);
    }
    if (this.tombstones.has(id)) {
      throw new Error(`markTombstone refused: id ${id} is already a tombstone`);
    }
    if (this.has(id)) {
      throw new Error(`markTombstone refused: id ${id} is live (remove it first)`);
    }
    this.tombstones.add(id);
    insertSortedTombstone(this.tombstoneList, id);
  }

  /** Serialisable image of the registry (WBS-002043 serializer hook input). */
  snapshotState(): DenseIndexImage {
    const ids: number[] = [];
    const idxs: number[] = [];
    for (let i = 0; i < this.size; i++) {
      ids.push(this.ids[i] as number);
      idxs.push(this.idxs[i] as number);
    }
    return { ids, idxs, tombstones: this.tombstoneList.slice() }; // already ascending
  }

  /** Restore a registry from an image (WBS-002043 serializer hook path). */
  static restoreState(image: unknown): DenseIndexRegistry {
    if (typeof image !== "object" || image === null || Array.isArray(image)) {
      throw new Error("E-CORRUPT: DenseIndexRegistry image must be a plain object");
    }
    const img = image as Partial<DenseIndexImage>;
    if (!Array.isArray(img.ids) || !Array.isArray(img.idxs) || !Array.isArray(img.tombstones)) {
      throw new Error("E-CORRUPT: DenseIndexRegistry image needs ids/idxs/tombstones arrays");
    }
    if (img.ids.length !== img.idxs.length) {
      throw new Error(`E-CORRUPT: DenseIndexRegistry image ids/idxs lengths differ (${img.ids.length} vs ${img.idxs.length})`);
    }
    const reg = new DenseIndexRegistry();
    for (let i = 0; i < img.ids.length; i++) {
      const id = img.ids[i];
      const idx = img.idxs[i];
      if (typeof id !== "number" || !Number.isInteger(id) || id < 0 || id > MAX_U32) {
        throw new Error(`E-CORRUPT: DenseIndexRegistry image id[${i}] must be a u32, got ${String(id)}`);
      }
      if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0) {
        throw new Error(`E-CORRUPT: DenseIndexRegistry image idx[${i}] must be a non-negative integer, got ${String(idx)}`);
      }
      reg.insert(id, idx);
    }
    let prev = -1;
    for (let i = 0; i < img.tombstones.length; i++) {
      const t = img.tombstones[i];
      if (typeof t !== "number" || !Number.isInteger(t) || t < 0 || t > MAX_U32) {
        throw new Error(`E-CORRUPT: DenseIndexRegistry image tombstone[${i}] must be a u32, got ${String(t)}`);
      }
      if (t <= prev) {
        throw new Error(`E-CORRUPT: DenseIndexRegistry image tombstones must be strictly ascending (got ${t} after ${prev})`);
      }
      prev = t;
      reg.markTombstone(t);
    }
    return reg;
  }
}

/**
 * Serialisable image of one entity store (the WBS-002043 serializer-hook
 * surface SAV consumes): the allocator count, the tombstone population
 * (ascending) and the dense rows (stable id + field values in SCHEMA order).
 */
export interface EntityStoreImage {
  /** Ids handed out so far — the next add() continues from here. */
  readonly allocated: number;
  /** Removed ids, strictly ascending (ids are never reused). */
  readonly tombstones: readonly number[];
  /** Dense rows 0..length-1: the stable id + one value per schema field. */
  readonly rows: readonly { readonly id: number; readonly values: readonly number[] }[];
}

/**
 * Full entity store facade: SoaStore + StableIdAllocator + DenseIndexRegistry
 * with the swap-remove orchestration in ONE place. This is the only module
 * allowed to keep the id column and the id→denseIndex mapping in sync.
 */
export class EntityStore {
  readonly store: SoaStore;
  private allocator = new StableIdAllocator();
  private readonly registry = new DenseIndexRegistry();

  constructor(schema: EntitySchema) {
    this.store = new SoaStore(schema);
  }

  /** Number of live entities. */
  get count(): number {
    return this.store.length;
  }

  /** The SoA store's tick bracket is forwarded (growth refused mid-tick). */
  beginTick(): void {
    this.store.beginTick();
  }

  endTick(): void {
    this.store.endTick();
  }

  /**
   * Add one entity: allocate the next stable id, append the row (id column
   * written here), register the mapping. Returns the new stable id.
   */
  add(row: RowValues): number {
    const id = this.allocator.allocate();
    const denseIdx = this.store.appendRow(row);
    const ids = this.store.column("id") as Uint32Array;
    ids[denseIdx] = id;
    this.registry.insert(id, denseIdx);
    return id;
  }

  /**
   * Remove a live entity by stable id (swap-remove; ids never reused).
   * Returns true when the id was live, false when it was already dead or
   * unknown (idempotent removal keeps command replay safe).
   */
  remove(id: number): boolean {
    const denseIdx = this.registry.lookup(id);
    if (denseIdx === undefined) return false;
    const last = this.store.length - 1;
    const ids = this.store.column("id") as Uint32Array;
    if (denseIdx !== last) {
      const movedId = ids[last] as number;
      this.store.copyRow(last, denseIdx);
      this.registry.rekey(movedId, denseIdx);
    }
    this.store.popRow();
    this.registry.remove(id);
    return true;
  }

  /** Dense index of a live entity, or undefined (dead/unknown). */
  lookup(id: number): number | undefined {
    return this.registry.lookup(id);
  }

  /** Whether the id is live. */
  has(id: number): boolean {
    return this.registry.has(id);
  }

  /** Ascending live ids (READ-ONLY view — the deterministic iteration order). */
  liveIds(): Uint32Array {
    return this.registry.liveIds();
  }

  /** Tombstone population size (removed ids — never reused). */
  get tombstones(): number {
    return this.registry.tombstoneCount;
  }

  /**
   * Serialisable image of the whole store (SoA rows + allocator + registry,
   * WBS-002043): the exact surface the kernel serializer hooks encode.
   * Dense row order is preserved (it is part of the state: lookup maps and
   * the id column both encode it).
   */
  snapshotState(): EntityStoreImage {
    const rows: { id: number; values: number[] }[] = [];
    const ids = this.store.column("id") as Uint32Array;
    const fields = this.store.columnNames.slice(1); // schema fields, declared order
    for (let dense = 0; dense < this.store.length; dense++) {
      const values: number[] = [];
      for (let f = 0; f < fields.length; f++) {
        values.push((this.store.column(fields[f] as string) as SoaColumn)[dense] as number);
      }
      rows.push({ id: ids[dense] as number, values });
    }
    const { tombstones } = this.registry.snapshotState();
    return { allocated: this.allocator.allocated, tombstones, rows };
  }

  /**
   * Rebuild a store from an image (WBS-002043 serializer-hook restore path).
   * The image is validated as a whole BEFORE any mutation; the restored
   * store continues its id sequence at `allocated` and keeps every
   * tombstone dead, so a stale reference can never point at a new entity.
   */
  static restore(schema: EntitySchema, image: unknown): EntityStore {
    if (typeof image !== "object" || image === null || Array.isArray(image)) {
      throw new Error("E-CORRUPT: entity store image must be a plain object");
    }
    const img = image as Partial<EntityStoreImage>;
    if (typeof img.allocated !== "number" || !Number.isInteger(img.allocated) || img.allocated < 0 || img.allocated > MAX_U32 + 1) {
      throw new Error(`E-CORRUPT: image.allocated must be an integer in [0, 2^32], got ${String(img.allocated)}`);
    }
    if (!Array.isArray(img.tombstones) || !Array.isArray(img.rows)) {
      throw new Error("E-CORRUPT: image needs tombstones and rows arrays");
    }
    // tombstones: strictly ascending u32
    let prevTomb = -1;
    for (let i = 0; i < img.tombstones.length; i++) {
      const t = img.tombstones[i];
      if (typeof t !== "number" || !Number.isInteger(t) || t < 0 || t > MAX_U32) {
        throw new Error(`E-CORRUPT: image.tombstones[${i}] must be a u32, got ${String(t)}`);
      }
      if (t <= prevTomb) {
        throw new Error(`E-CORRUPT: image.tombstones must be strictly ascending (got ${t} after ${prevTomb})`);
      }
      prevTomb = t;
    }
    // rows: shape + value rules (the appendRow rules — NaN only in nullable, no Infinity)
    const fieldCount = schema.fields.length;
    const liveIds = new Set<number>();
    let maxId = -1;
    for (let r = 0; r < img.rows.length; r++) {
      const row = img.rows[r];
      if (typeof row !== "object" || row === null || typeof row.id !== "number" || !Array.isArray(row.values)) {
        throw new Error(`E-CORRUPT: image.rows[${r}] must be { id, values[] }`);
      }
      if (!Number.isInteger(row.id) || row.id < 0 || row.id > MAX_U32) {
        throw new Error(`E-CORRUPT: image.rows[${r}].id must be a u32, got ${String(row.id)}`);
      }
      if (liveIds.has(row.id)) {
        throw new Error(`E-CORRUPT: image.rows[${r}].id ${row.id} is duplicated`);
      }
      liveIds.add(row.id);
      if (row.id > maxId) maxId = row.id;
      if (row.values.length !== fieldCount) {
        throw new Error(`E-CORRUPT: image.rows[${r}].values must hold exactly ${fieldCount} field values, got ${row.values.length}`);
      }
      for (let f = 0; f < fieldCount; f++) {
        const v = row.values[f];
        if (typeof v !== "number") {
          throw new Error(`E-CORRUPT: image.rows[${r}].values[${f}] must be a number, got ${String(v)}`);
        }
        if (Number.isNaN(v)) {
          if (schema.fields[f]?.nullable !== true) {
            throw new Error(`E-CORRUPT: image.rows[${r}].values[${f}] is NaN but field "${schema.fields[f]?.name}" is not nullable`);
          }
        } else if (!Number.isFinite(v)) {
          throw new Error(`E-CORRUPT: image.rows[${r}].values[${f}] must be finite (Infinity is forbidden in quantities)`);
        }
      }
    }
    // live ∩ tombstones = ∅ and allocated === |live| + |tombstones|
    // (ids 0..allocated-1 are each either live or a tombstone — monotonic
    // allocation with zero reuse makes the partition exact)
    for (let i = 0; i < img.tombstones.length; i++) {
      const t = img.tombstones[i] as number;
      if (liveIds.has(t)) {
        throw new Error(`E-CORRUPT: id ${t} is both live and a tombstone in the image`);
      }
    }
    if (img.rows.length + img.tombstones.length !== img.allocated) {
      throw new Error(`E-CORRUPT: image partition broken — |rows| + |tombstones| (${img.rows.length} + ${img.tombstones.length}) must equal allocated (${img.allocated})`);
    }
    if (maxId >= img.allocated) {
      throw new Error(`E-CORRUPT: image live id ${maxId} >= allocated ${img.allocated}`);
    }
    // ---- commit: rebuild (validation above cannot fail anymore) ----
    const es = new EntityStore(schema);
    es.allocator = StableIdAllocator.fromAllocated(img.allocated);
    for (let r = 0; r < img.rows.length; r++) {
      const row = img.rows[r] as { id: number; values: number[] };
      const values: Record<string, number> = {};
      for (let f = 0; f < fieldCount; f++) {
        const name = schema.fields[f]?.name as string;
        values[name] = row.values[f] as number;
      }
      const dense = es.store.appendRow(values); // may grow — we are outside any tick
      // FRESH column lookup per row: growth reallocates the backing arrays,
      // so a cached `column("id")` reference would go stale mid-loop
      (es.store.column("id") as Uint32Array)[dense] = row.id;
      es.registry.insert(row.id, dense);
    }
    for (let i = 0; i < img.tombstones.length; i++) {
      es.registry.markTombstone(img.tombstones[i] as number);
    }
    return es;
  }
}
