/**
 * @tst-id TC-0026
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002021
 * @tst-wbs WBS-002021
 * @tst-owner KRN
 * @tst-status active
 *
 * ID-ordered iteration utilities (WBS-002021 acceptance):
 *  - traversal is ascending stable id regardless of add/remove order;
 *  - removal inside a callback affects only the NEXT traversal (stable view);
 *  - reductions fold left-to-right in id order;
 *  - PT-2000: random add/remove churn keeps iteration output equal to the
 *    oracle's sorted output (never insertion order, never hash order).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { EntityStore } from "../src/kernel/registry.ts";
import {
  filterOrderedIds,
  forEachOrdered,
  iterateOrderedIds,
  mapOrdered,
  reduceOrdered,
} from "../src/kernel/ordered.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";

const SCHEMA: EntitySchema = {
  typeCode: "province",
  ownerSystem: "TER",
  initialCapacity: 4,
  fields: [{ name: "population", kind: "float64", unit: "person", nullable: false }],
};

describe("TC-0026 ID-ordered iteration (WBS-002021)", () => {
  it("iterates in ascending id order no matter the add/remove history", () => {
    const es = new EntityStore(SCHEMA);
    const c = es.add({ population: 30 });
    const a = es.add({ population: 10 });
    const d = es.add({ population: 40 });
    const b = es.add({ population: 20 });
    // remove two in the middle so dense order and id order diverge
    es.remove(a); // id 1 dies; row of d lands on dense slot 1
    es.remove(c); // id 0 dies
    const seen: number[] = [];
    for (const id of iterateOrderedIds(es)) seen.push(id);
    // ids: c=0, a=1, d=2, b=3 — ascending live ids are d then b
    expect(seen).toEqual([d, b]); // [2, 3]: ascending ids, NOT dense order
    expect(seen).not.toEqual([b, d]);
  });

  it("forEach visits (id, denseIdx) pairs resolvable through the store", () => {
    const es = new EntityStore(SCHEMA);
    for (let i = 0; i < 5; i++) es.add({ population: 100 + i });
    const pairs: Array<[number, number]> = [];
    forEachOrdered(es, (id, denseIdx) => pairs.push([id, denseIdx]));
    expect(pairs.map((p) => p[0])).toEqual([0, 1, 2, 3, 4]);
    for (const [id, denseIdx] of pairs) {
      expect(es.lookup(id)).toBe(denseIdx);
      expect((es.store.column("population")[denseIdx] as number)).toBe(100 + id);
    }
  });

  it("reductions fold left-to-right in id order", () => {
    const es = new EntityStore(SCHEMA);
    for (let i = 0; i < 6; i++) es.add({ population: i + 1 });
    const sum = reduceOrdered(es, 0, (acc, id) => acc + (id + 1));
    expect(sum).toBe(21); // 1+2+...+6
    const orderLog = reduceOrdered(es, [] as number[], (acc, id) => [...acc, id]);
    expect(orderLog).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("mapOrdered and filterOrderedIds produce deterministic orderings", () => {
    const es = new EntityStore(SCHEMA);
    for (let i = 0; i < 8; i++) es.add({ population: i * 10 });
    es.remove(2);
    es.remove(5);
    expect(mapOrdered(es, (id) => id)).toEqual([0, 1, 3, 4, 6, 7]);
    expect(filterOrderedIds(es, (id) => id % 2 === 0)).toEqual([0, 4, 6]);
  });

  it("a removal inside the callback affects only the next traversal", () => {
    const es = new EntityStore(SCHEMA);
    for (let i = 0; i < 4; i++) es.add({ population: i });
    const visited: number[] = [];
    forEachOrdered(es, (id) => {
      visited.push(id);
      if (id === 1) es.remove(1); // mid-traversal removal
    });
    // the snapshot view is stable: all 4 ids visited in this pass
    expect(visited).toEqual([0, 1, 2, 3]);
    const after: number[] = [];
    for (const id of iterateOrderedIds(es)) after.push(id);
    expect(after).toEqual([0, 2, 3]);
  });

  it("PT-2000: random churn — iteration output equals the sorted oracle", async () => {
    const seqArb = fc.array(fc.record({
      kind: fc.integer({ min: 0, max: 1 }),
      value: fc.nat(1000),
      pick: fc.nat(64),
    }), { minLength: 4, maxLength: 50 });

    const result = await runProperty(
      "ordered-iteration-matches-sorted-oracle",
      seqArb,
      (ops) => {
        const es = new EntityStore({ ...SCHEMA, initialCapacity: 2 });
        const oracle: number[] = []; // ids in a plain array; oracle = sorted copy
        for (const op of ops) {
          if (op.kind === 0) {
            const id = es.add({ population: op.value });
            oracle.push(id);
          } else if (oracle.length > 0) {
            const i = op.pick % oracle.length;
            const id = oracle.splice(i, 1)[0] as number;
            if (!es.remove(id)) return false;
          }
          const expected = [...oracle].sort((x, y) => x - y);
          const got = Array.from(iterateOrderedIds(es));
          if (got.length !== expected.length) return false;
          for (let i = 0; i < got.length; i++) {
            if (got[i] !== expected[i]) return false;
          }
          // mapped output also matches the sorted oracle order
          const mapped = mapOrdered(es, (id) => id);
          for (let i = 0; i < mapped.length; i++) {
            if (mapped[i] !== expected[i]) return false;
          }
        }
        return true;
      },
      { cases: 2000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });
});
