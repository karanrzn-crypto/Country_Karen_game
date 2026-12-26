/**
 * @tst-id TC-0025
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002018
 * @tst-wbs WBS-002018
 * @tst-owner KRN
 * @tst-status active
 *
 * Stable ID allocator and dense index registry (WBS-002018 acceptance):
 *  - ids strictly increase, never repeat and never recycle;
 *  - removal is swap-remove with correct re-keying of the moved row;
 *  - lookups of dead ids are undefined, tombstones accumulate;
 *  - the id column and the id→denseIndex mapping stay consistent;
 *  - PT-10000: random add/remove sequences against an oracle Map keep
 *    every invariant (uniqueness, order, mapping, idempotent removal).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { DenseIndexRegistry, EntityStore, StableIdAllocator } from "../src/kernel/registry.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";

const SCHEMA: EntitySchema = {
  typeCode: "province",
  ownerSystem: "TER",
  initialCapacity: 4,
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "terrainEnum", kind: "uint8", nullable: false },
  ],
};

describe("TC-0025 stable ids and dense index (WBS-002018)", () => {
  it("allocator hands out strictly increasing ids from 0", () => {
    const alloc = new StableIdAllocator();
    expect(alloc.allocate()).toBe(0);
    expect(alloc.allocate()).toBe(1);
    expect(alloc.allocate()).toBe(2);
    expect(alloc.peek).toBe(3);
    expect(alloc.allocated).toBe(3);
    const restored = StableIdAllocator.fromAllocated(3);
    expect(restored.allocate()).toBe(3);
    expect(() => StableIdAllocator.fromAllocated(-1)).toThrow(/fromAllocated refused/);
    expect(() => StableIdAllocator.fromAllocated(1.5)).toThrow(/fromAllocated refused/);
  });

  it("registry insert/lookup/remove keep sorted order and tombstones", () => {
    const reg = new DenseIndexRegistry();
    // insert out of order — liveIds() must come back sorted
    reg.insert(7, 70);
    reg.insert(2, 20);
    reg.insert(5, 50);
    reg.insert(1, 10);
    expect(Array.from(reg.liveIds())).toEqual([1, 2, 5, 7]);
    expect(reg.lookup(5)).toBe(50);
    expect(reg.lookup(3)).toBeUndefined();
    expect(reg.has(2)).toBe(true);
    expect(reg.has(3)).toBe(false);
    // removing 5 returns its dense index and tombstones it
    expect(reg.remove(5)).toBe(50);
    expect(reg.lookup(5)).toBeUndefined();
    expect(reg.tombstoneCount).toBe(1);
    expect(Array.from(reg.liveIds())).toEqual([1, 2, 7]);
    // re-insertion of a tombstoned id is refused (no id recycling)
    expect(() => reg.insert(5, 99)).toThrow(/never reused/);
    // rekey moves a live id's dense index
    reg.rekey(2, 21);
    expect(reg.lookup(2)).toBe(21);
    expect(() => reg.rekey(5, 0)).toThrow(/not live/);
    expect(() => reg.remove(42)).toThrow(/not live/);
    expect(() => reg.insert(1, 0)).toThrow(/already live/);
  });

  it("EntityStore.add writes the id column and remove swap-removes correctly", () => {
    const es = new EntityStore(SCHEMA);
    const id0 = es.add({ population: 100 });
    const id1 = es.add({ population: 101 });
    const id2 = es.add({ population: 102 });
    const id3 = es.add({ population: 103 });
    expect([id0, id1, id2, id3]).toEqual([0, 1, 2, 3]);
    expect(es.count).toBe(4);
    expect(es.lookup(id2)).toBe(2);

    // remove id1 (dense idx 1): row 3 (last) moves onto slot 1
    expect(es.remove(id1)).toBe(true);
    expect(es.count).toBe(3);
    expect(es.lookup(id1)).toBeUndefined();
    expect(es.has(id1)).toBe(false);
    expect(es.tombstones).toBe(1);
    // id3 was re-keyed to dense index 1 and kept its data
    expect(es.lookup(id3)).toBe(1);
    const pop = es.store.column("population");
    const ids = es.store.column("id") as Uint32Array;
    expect(pop[1]).toBe(103);
    expect(ids[1]).toBe(id3);
    expect(Array.from(es.liveIds())).toEqual([0, 2, 3]);

    // second removal of a dead id is idempotent (command replay safety)
    expect(es.remove(id1)).toBe(false);
    expect(es.count).toBe(3);

    // removing the LAST row takes the no-copy path
    expect(es.remove(id3)).toBe(true);
    expect(es.count).toBe(2);
    expect(es.lookup(id0)).toBe(0);
    expect(es.lookup(id2)).toBe(1);
    expect(pop[1]).toBe(102); // id2 is now the last row
  });

  it("PT-10000: random add/remove sequences match the oracle exactly", async () => {
    const opArb = fc.record({
      kind: fc.integer({ min: 0, max: 3 }), // 0 add, 1 remove-live, 2 remove-dead, 3 tick bracket
      value: fc.integer({ min: 1, max: 9999 }),
      pick: fc.nat(200),
    });
    const seqArb = fc.array(opArb, { minLength: 5, maxLength: 80 });

    const result = await runProperty(
      "registry-oracle-consistency",
      seqArb,
      (ops) => {
        const es = new EntityStore({ ...SCHEMA, initialCapacity: 2 });
        const oracle = new Map<number, number>(); // id -> population value
        const nextIds: number[] = [];
        const deadIds: number[] = [];
        let tick = 0;
        for (const op of ops) {
          if (op.kind === 0) {
            if (tick > 0) {
              // inside a tick an append may throw E-SOA-TICK-GROW — that is
              // the only tolerated failure, and only when it truly grows
              try {
                const id = es.add({ population: op.value });
                nextIds.push(id);
                oracle.set(id, op.value);
              } catch (err) {
                if (!(err instanceof Error) || !/E-SOA-TICK-GROW/.test(err.message)) return false;
              }
            } else {
              const id = es.add({ population: op.value });
              nextIds.push(id);
              oracle.set(id, op.value);
            }
          } else if (op.kind === 1 && nextIds.length > 0) {
            const i = op.pick % nextIds.length;
            const id = nextIds.splice(i, 1)[0] as number;
            deadIds.push(id);
            if (es.remove(id) !== true) return false;
            oracle.delete(id);
          } else if (op.kind === 2) {
            if (deadIds.length > 0) {
              const id = deadIds[op.pick % deadIds.length] as number;
              if (es.remove(id) !== false) return false; // idempotent
            }
          } else if (op.kind === 3) {
            // tick brackets only outside; ensure balanced
            if (tick === 0) { es.beginTick(); tick = 1; }
            else { es.endTick(); tick = 0; }
          }

          // invariants after every operation
          if (es.count !== oracle.size) return false;
          if (es.tombstones !== deadIds.length) return false;
          const live = es.liveIds();
          if (live.length !== oracle.size) return false;
          let prev = -1;
          const pop = es.store.column("population");
          const idsCol = es.store.column("id") as Uint32Array;
          for (let i = 0; i < live.length; i++) {
            const id = live[i] as number;
            if (id <= prev) return false; // strictly ascending
            prev = id;
            const dense = es.lookup(id);
            if (dense === undefined) return false;
            if (pop[dense] !== oracle.get(id)) return false; // data follows the mapping
            if (idsCol[dense] !== id) return false; // id column agrees
          }
        }
        if (tick === 1) es.endTick();
        return true;
      },
      { cases: 10000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });

  it("PT-10000: allocate/remove stress on the registry alone (ids never recycle)", async () => {
    const seqArb = fc.array(fc.record({
      kind: fc.integer({ min: 0, max: 1 }),
      id: fc.nat(300),
      idx: fc.nat(1000),
    }), { minLength: 4, maxLength: 60 });

    const result = await runProperty(
      "registry-standalone-id-uniqueness",
      seqArb,
      (ops) => {
        const reg = new DenseIndexRegistry();
        const live = new Set<number>();
        const dead = new Set<number>();
        for (const op of ops) {
          if (op.kind === 0) {
            if (live.has(op.id) || dead.has(op.id)) {
              // must throw — duplicate or recycled
              try {
                reg.insert(op.id, op.idx);
                return false;
              } catch (err) {
                if (!(err instanceof Error) || !/already live|never reused/.test(err.message)) return false;
                continue;
              }
            }
            reg.insert(op.id, op.idx);
            live.add(op.id);
            if (reg.lookup(op.id) !== op.idx) return false;
          } else if (live.has(op.id)) {
            const removedAt = reg.remove(op.id);
            live.delete(op.id);
            dead.add(op.id);
            if (!Number.isInteger(removedAt)) return false;
            if (reg.has(op.id)) return false;
          }
          if (reg.liveCount !== live.size) return false;
          if (reg.tombstoneCount !== dead.size) return false;
          // sorted-order invariant
          const arr = Array.from(reg.liveIds());
          for (let i = 1; i < arr.length; i++) {
            if ((arr[i - 1] as number) >= (arr[i] as number)) return false;
          }
        }
        return true;
      },
      { cases: 10000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });
});
