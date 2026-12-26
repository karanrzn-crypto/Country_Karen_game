/**
 * @tst-id TC-0024
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT,PB
 * @tst-requirement WBS-002017
 * @tst-wbs WBS-002017
 * @tst-owner KRN
 * @tst-status active
 *
 * SoA store allocator (WBS-002017 acceptance):
 *  - doubling at the 0.8 fill threshold (checked at every capacity power);
 *  - zero-fill of fresh capacity and of vacated rows;
 *  - growth inside a tick throws E-SOA-TICK-GROW; nesting-safe brackets;
 *  - reserved id column + row payload validation;
 *  - PT-1000: random append/copy/pop/tick sequences keep every column the
 *    same length, keep fill <= 0.8 after growth, and never lose row data.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { SoaStore } from "../src/kernel/soa.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";

const SCHEMA: EntitySchema = {
  typeCode: "province",
  ownerSystem: "TER",
  initialCapacity: 4,
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "terrainEnum", kind: "uint8", nullable: false },
    { name: "gdpPerCapita", kind: "float64", unit: "GAU", nullable: true },
    { name: "neighborCount", kind: "int16", nullable: false },
  ],
};

describe("TC-0024 SoA store allocator (WBS-002017)", () => {
  it("allocates one typed array per field with the id column first", () => {
    const store = new SoaStore(SCHEMA);
    expect(store.columnNames).toEqual(["id", "population", "terrainEnum", "gdpPerCapita", "neighborCount"]);
    expect(store.column("id")).toBeInstanceOf(Uint32Array);
    expect(store.column("population")).toBeInstanceOf(Float64Array);
    expect(store.column("terrainEnum")).toBeInstanceOf(Uint8Array);
    expect(store.column("neighborCount")).toBeInstanceOf(Int16Array);
    expect(store.length).toBe(0);
    expect(store.capacity).toBe(4);
  });

  it("doubles exactly at the 0.8 fill threshold", () => {
    const store = new SoaStore({ ...SCHEMA, initialCapacity: 10 });
    // fills 1..8 stay within capacity 10 (8/10 = 0.8 not > 0.8)
    for (let i = 0; i < 8; i++) {
      store.appendRow({ population: i + 1 });
      expect(store.capacity, `after append ${i + 1}`).toBe(10);
    }
    // the 9th append would push fill to 0.9 > 0.8 -> double to 20
    store.appendRow({ population: 9 });
    expect(store.capacity).toBe(20);
    expect(store.length).toBe(9);
    // values survived the reallocation (dense prefix copied)
    const pop = store.column("population");
    for (let i = 0; i < 9; i++) {
      expect(pop[i]).toBe(i + 1);
    }
    // fresh segment is zero-filled
    expect(pop[9]).toBe(0);
    expect(pop[19]).toBe(0);
  });

  it("doubles through the powers for a multi-row jump", () => {
    const store = new SoaStore({ ...SCHEMA, initialCapacity: 4 });
    for (let i = 0; i < 7; i++) store.appendRow({ population: i });
    // 7 rows: capacity grew 4 -> 8 -> 16 (7/8 = 0.875 > 0.8 -> 16)
    expect(store.capacity).toBe(16);
    expect(store.length).toBe(7);
    expect(store.fillRatio).toBeLessThanOrEqual(0.8);
  });

  it("refuses to grow inside a tick and the bracket is nesting-safe", () => {
    const store = new SoaStore({ ...SCHEMA, initialCapacity: 4 });
    store.beginTick();
    // 1..3 rows fit under 0.8 of 4 (3/4 = 0.75)
    store.appendRow({ population: 1 });
    store.appendRow({ population: 2 });
    store.appendRow({ population: 3 });
    // the 4th row would push fill to 1.0 > 0.8 -> growth -> forbidden mid-tick
    expect(() => store.appendRow({ population: 4 })).toThrow(/E-SOA-TICK-GROW/);
    expect(store.length).toBe(3); // failed append changed nothing
    // nested brackets: still inside a tick
    store.beginTick();
    expect(() => store.appendRow({ population: 4 })).toThrow(/E-SOA-TICK-GROW/);
    store.endTick();
    expect(store.inTick).toBe(true);
    store.endTick();
    expect(store.inTick).toBe(false);
    // outside the tick the same append grows fine
    store.appendRow({ population: 4 });
    expect(store.capacity).toBe(8);
    expect(store.length).toBe(4);
    expect(() => store.endTick()).toThrow(/without a matching beginTick/);
  });

  it("validates payloads: unknown fields, id writes, NaN in non-nullable", () => {
    const store = new SoaStore(SCHEMA);
    expect(() => store.appendRow({ nope: 1 })).toThrow(/unknown field "nope"/);
    expect(() => store.appendRow({ id: 7 })).toThrow(/registry/);
    expect(() => store.appendRow({ population: Number.NaN })).toThrow(/NaN only allowed in nullable fields/);
    expect(() => store.appendRow({ population: Number.POSITIVE_INFINITY })).toThrow(/must be finite/);
    expect(() => store.appendRow({ population: 1, gdpPerCapita: Number.NaN })).not.toThrow(); // nullable column accepts NaN
    expect(store.length).toBe(1);
  });

  it("rejects schemas that claim the reserved id column", () => {
    expect(() => new SoaStore({ ...SCHEMA, fields: [{ name: "id", kind: "uint32", nullable: false }] }))
      .toThrow(/reserved for the stable-id column/);
  });

  it("copyRow + popRow implement swap-remove and zero the vacated row", () => {
    const store = new SoaStore({ ...SCHEMA, initialCapacity: 8 });
    for (let i = 0; i < 5; i++) store.appendRow({ population: 100 + i });
    // remove row 1: copy row 4 (last) onto row 1, then pop
    store.copyRow(4, 1);
    store.popRow();
    expect(store.length).toBe(4);
    expect(store.column("population")[1]).toBe(104); // last row's value moved
    expect(store.column("population")[4]).toBe(0); // vacated row zeroed
    expect(() => store.copyRow(4, 0)).toThrow(/out of range/);
    expect(() => store.copyRow(0, 9)).toThrow(/out of range/);
  });

  it("PT-1000: random operation sequences keep the invariants", async () => {
    const opArb = fc.record({
      kind: fc.integer({ min: 0, max: 3 }), // 0 append, 1 copy+pop, 2 beginTick, 3 endTick
      value: fc.integer({ min: -1000, max: 1000 }),
      a: fc.nat(500),
      b: fc.nat(500),
    });
    const seqArb = fc.array(opArb, { minLength: 5, maxLength: 120 });

    const result = await runProperty(
      "soa-random-sequences-invariants",
      seqArb,
      (ops) => {
        const store = new SoaStore({ ...SCHEMA, initialCapacity: 1 });
        const expected: number[] = []; // dense view of the population column
        let tick = 0;
        for (const op of ops) {
          if (op.kind === 0) {
            try {
              store.appendRow({ population: op.value });
              expected.push(op.value);
            } catch (err) {
              // the ONLY tolerated failure is a mid-tick growth refusal
              if (!(err instanceof Error) || !/E-SOA-TICK-GROW/.test(err.message)) return false;
              if (tick === 0) return false; // growth refusal outside a tick is a bug
            }
          } else if (op.kind === 1) {
            if (store.length >= 2) {
              const from = store.length - 1;
              const to = op.a % (store.length - 1);
              store.copyRow(from, to);
              expected[to] = expected[from] as number;
              store.popRow();
              expected.pop();
            }
          } else if (op.kind === 2) {
            store.beginTick();
            tick += 1;
          } else {
            if (tick > 0) {
              store.endTick();
              tick -= 1;
            } else if (!/matching beginTick/.test(tryCatch(() => store.endTick()))) {
              return false;
            }
          }
          // invariants after every operation
          const cols = store.columnNames.map((n) => store.column(n));
          if (!cols.every((c) => c.length === store.capacity)) return false;
          if (store.length > store.capacity) return false;
          if (store.capacity > 1 && store.fillRatio > 0.8) return false; // growth keeps fill <= 0.8
          if (store.length !== expected.length) return false;
          const pop = store.column("population");
          for (let i = 0; i < expected.length; i++) {
            if (pop[i] !== expected[i]) return false;
          }
        }
        // leaving the tick bracket closed is fine (no dangling requirement)
        return true;
      },
      { cases: 1000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });
});

function tryCatch(fn: () => void): string {
  try {
    fn();
    return "";
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}
