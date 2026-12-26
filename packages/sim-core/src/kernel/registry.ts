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
import type { RowValues } from "./soa.ts";

const MAX_U32 = 0xffff_ffff;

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
export class DenseIndexRegistry {
  private ids = new Uint32Array(16);
  private idxs = new Uint32Array(16);
  private size = 0;
  private readonly tombstones = new Set<number>();

  /** Number of live ids. */
  get liveCount(): number {
    return this.size;
  }

  /** Number of removed ids (never reused — the tombstone population). */
  get tombstoneCount(): number {
    return this.tombstones.size;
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
}

/**
 * Full entity store facade: SoaStore + StableIdAllocator + DenseIndexRegistry
 * with the swap-remove orchestration in ONE place. This is the only module
 * allowed to keep the id column and the id→denseIndex mapping in sync.
 */
export class EntityStore {
  readonly store: SoaStore;
  private readonly allocator = new StableIdAllocator();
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
}
