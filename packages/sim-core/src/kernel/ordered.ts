/**
 * packages/sim-core/src/kernel/ordered.ts — ID-ordered iteration utilities
 * over entity stores (WBS-002021, KRN#determinism, ADR-0004 DET-R2).
 *
 * Iteration over unordered JavaScript Map/Set/object keys is FORBIDDEN in
 * sim-core (KRN#determinism: entity traversal is always ascending stable
 * id). These helpers are the sanctioned way to walk an EntityStore: they
 * read the registry's sorted live-id view and resolve each id to its dense
 * row, so a system that adds/removes rows between two iterations sees a
 * stable, deterministic order — never insertion order, never hash order.
 *
 * Parallel iteration over multiple stores is out of scope (later waves).
 */

import type { EntityStore } from "./registry.ts";

/**
 * Yield every live entity id in ascending order (KRN#determinism rule:
 * traversal order is ALWAYS ascending stable id, never insertion order).
 * The id list is SNAPSHOT at traversal start: additions appear on the
 * NEXT traversal, and ids removed mid-traversal are skipped (their lookup
 * comes back undefined) — the snapshot itself never shifts underneath
 * the caller.
 */
export function* iterateOrderedIds(store: EntityStore): Generator<number> {
  const ids = store.liveIds().slice(); // snapshot — mutations cannot shift it
  for (let i = 0; i < ids.length; i++) {
    yield ids[i] as number;
  }
}

/**
 * Call `visit(id, denseIdx)` for every live entity in ascending id order.
 * The id list is snapshotted at traversal start; ids removed by the
 * callback are skipped later in the same pass, additions appear on the
 * NEXT traversal.
 */
export function forEachOrdered(store: EntityStore, visit: (id: number, denseIdx: number) => void): void {
  const ids = store.liveIds().slice(); // snapshot
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] as number;
    const denseIdx = store.lookup(id);
    if (denseIdx !== undefined) visit(id, denseIdx);
  }
}

/**
 * Ordered reduction over live entities (ascending id): folds
 * `fn(acc, id, denseIdx)` left-to-right. Pure — returns the accumulator.
 */
export function reduceOrdered<T>(
  store: EntityStore,
  initial: T,
  fn: (acc: T, id: number, denseIdx: number) => T,
): T {
  let acc = initial;
  const ids = store.liveIds().slice(); // snapshot
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] as number;
    const denseIdx = store.lookup(id);
    if (denseIdx !== undefined) acc = fn(acc, id, denseIdx);
  }
  return acc;
}

/**
 * Map live entities (ascending id) into a plain array — deterministic
 * element order, unlike Object.keys/Map iteration.
 */
export function mapOrdered<T>(
  store: EntityStore,
  fn: (id: number, denseIdx: number) => T,
): T[] {
  const out: T[] = [];
  const ids = store.liveIds().slice(); // snapshot
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] as number;
    const denseIdx = store.lookup(id);
    if (denseIdx !== undefined) out.push(fn(id, denseIdx));
  }
  return out;
}

/**
 * Filter live entities (ascending id) into an id array. The predicate sees
 * (id, denseIdx); true keeps the id.
 */
export function filterOrderedIds(
  store: EntityStore,
  predicate: (id: number, denseIdx: number) => boolean,
): number[] {
  const out: number[] = [];
  const ids = store.liveIds().slice(); // snapshot
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i] as number;
    const denseIdx = store.lookup(id);
    if (denseIdx !== undefined && predicate(id, denseIdx)) out.push(id);
  }
  return out;
}
