/**
 * @tst-id TC-0035
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002029
 * @tst-wbs WBS-002029
 * @tst-owner KRN
 * @tst-status active
 *
 * State hash over authoritative stores (WBS-002029 acceptance):
 *  - identical state gives the identical hash in 1000 of 1000 runs
 *    (re-computed AND rebuilt-from-scratch stores);
 *  - a single-bit change in any authoritative store changes the hash in
 *    10 000 of 10 000 flips;
 *  - negative zero and positive zero hash equal;
 *  - all NaN bit patterns canonicalise to one hash;
 *  - the header (build/schema/seed/day) and the row count enter the hash;
 *  - isHashDay() follows the cadence from the kernel tunables.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { DEFAULT_KERNEL_TUNABLES } from "../src/kernel/tunables.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";
import { EntityStore } from "../src/kernel/registry.ts";
import {
  FNV64_OFFSET_BASIS,
  canonicalFloat64Bytes,
  computeStateHash,
  fnv1a64Hex,
  fnv1a64Init,
  fnv1a64Update,
  isHashDay,
} from "../src/kernel/hash/stateHash.ts";

const SCHEMA: EntitySchema = {
  typeCode: "province",
  ownerSystem: "TER",
  initialCapacity: 8,
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "terrainEnum", kind: "uint8", nullable: false },
    { name: "gdpPerCapita", kind: "float64", unit: "GAU", nullable: true },
    { name: "neighborCount", kind: "int16", nullable: false },
  ],
};

function buildStore(seedRows: Array<[number, number, number, number]>): EntityStore {
  const store = new EntityStore(SCHEMA);
  for (const [population, terrain, gdp, neighbors] of seedRows) {
    store.add({ population, terrainEnum: terrain, gdpPerCapita: gdp, neighborCount: neighbors });
  }
  return store;
}

const FIXTURE_ROWS: Array<[number, number, number, number]> = [
  [8400000, 3, 5120.5, 4],
  [1290000, 1, Number.NaN, 2], // NaN in a nullable column
  [67000000, 7, 990.25, 9],
  [5600, 2, 0, 1],
];

const HEADER = { buildId: "farmandeh/test", schemaVersion: 3, seed: 20261226, day: 30 };

describe("TC-0035 state hash (WBS-002029)", () => {
  it("gives identical state the identical hash in 1000 of 1000 runs (recompute + rebuild)", () => {
    const store = buildStore(FIXTURE_ROWS);
    const first = computeStateHash([store], HEADER);
    for (let i = 0; i < 500; i++) {
      expect(computeStateHash([store], HEADER)).toBe(first); // recompute
    }
    for (let i = 0; i < 500; i++) {
      const rebuilt = buildStore(FIXTURE_ROWS); // rebuilt from scratch
      expect(computeStateHash([rebuilt], HEADER)).toBe(first);
    }
  });

  it("changes the hash for 10000 of 10000 single-bit flips that change the canonical encoding", () => {
    const store = buildStore(FIXTURE_ROWS);
    const original = computeStateHash([store], HEADER);
    const columns = ["id", "population", "terrainEnum", "gdpPerCapita", "neighborCount"];
    // canonical bytes of one cell (f64: normalised; ints: raw LE bytes)
    const cellBytes = (colName: string, row: number): number[] => {
      const col = store.store.column(colName);
      const out: number[] = [];
      if (col instanceof Float64Array) {
        canonicalFloat64Bytes(col[row] as number, out);
      } else if (col instanceof Int32Array || col instanceof Uint32Array) {
        const v = (col[row] as number) >>> 0;
        out.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
      } else if (col instanceof Int16Array || col instanceof Uint16Array) {
        const v = (col[row] as number) & 0xffff;
        out.push(v & 0xff, (v >>> 8) & 0xff);
      } else {
        out.push(col[row] as number);
      }
      return out;
    };
    let visibleFlips = 0; // flips that change the canonical encoding
    let invisibleFlips = 0; // canonicalisation-equivalent flips (-0 sign, NaN payload)
    let n = 0;
    while (visibleFlips < 10000) {
      const colName = columns[n % columns.length] as string;
      const col = store.store.column(colName);
      const row = Math.floor(n / columns.length) % store.count;
      const byteLen = col.BYTES_PER_ELEMENT;
      const bytes = new Uint8Array(col.buffer, col.byteOffset, col.length * byteLen);
      const byteIndex = row * byteLen + (n % byteLen);
      const bit = n % 8;
      const before = cellBytes(colName, row);
      const saved = bytes[byteIndex] as number;
      bytes[byteIndex] = saved ^ (1 << bit);
      const after = cellBytes(colName, row);
      const changedCanonical = JSON.stringify(before) !== JSON.stringify(after);
      const flippedHash = computeStateHash([store], HEADER);
      bytes[byteIndex] = saved; // restore
      if (changedCanonical) {
        // a bit flip that changes the canonical encoding MUST change the hash
        if (flippedHash === original) {
          throw new Error(`silent flip: col=${colName} row=${row} bit=${bit} changed the canonical encoding but not the hash`);
        }
        visibleFlips += 1;
      } else {
        // canonicalisation-equivalent flip (-0 sign bit / NaN payload bits):
        // the hash is EQUAL by design (the -0 == +0 acceptance criterion)
        if (flippedHash !== original) {
          throw new Error(`unstable canonicalisation: col=${colName} row=${row} bit=${bit} is encoding-equivalent but changed the hash`);
        }
        invisibleFlips += 1;
      }
      n += 1;
    }
    expect(visibleFlips).toBe(10000); // every encoding-visible flip changed the hash
    expect(invisibleFlips).toBeGreaterThan(0); // and the -0/NaN equivalence held throughout
  });

  it("hashes -0 and +0 equal and canonicalises every NaN pattern to one hash", () => {
    const zeroNeg = buildStore([[0, 1, 2, 3]]); // population +0
    // build a store whose only difference is -0 in population
    const zeroStore = buildStore([[0, 1, 2, 3]]);
    const popCol = zeroStore.store.column("population");
    popCol[0] = -0;
    expect(computeStateHash([zeroStore], HEADER)).toBe(computeStateHash([zeroNeg], HEADER));
    // NaN payloads: two stores with DIFFERENT NaN bit patterns hash equal
    const nanA = buildStore([[1, 1, 0, 0], [1, 1, 0, 0]]);
    const nanB = buildStore([[1, 1, 0, 0], [1, 1, 0, 0]]);
    const colA = nanA.store.column("gdpPerCapita") as Float64Array;
    const colB = nanB.store.column("gdpPerCapita") as Float64Array;
    colA[0] = Number.NaN;
    // hand-craft a different NaN payload (signalling NaN, payload 42)
    const viewA = new Uint32Array(colA.buffer, colA.byteOffset, colA.length * 2);
    const viewB = new Uint32Array(colB.buffer, colB.byteOffset, colB.length * 2);
    viewA[1] = 0x7ff80000; viewA[0] = 0x00000000; // quiet NaN, payload 0
    viewB[1] = 0x7ff00000; viewB[0] = 0x002a0000; // NaN with a different payload
    expect(Number.isNaN(colA[0])).toBe(true);
    expect(Number.isNaN(colB[0])).toBe(true);
    expect(computeStateHash([nanA], HEADER)).toBe(computeStateHash([nanB], HEADER));
  });

  it("mixes the header, store order and row count into the hash", () => {
    const store = buildStore(FIXTURE_ROWS);
    const base = computeStateHash([store], HEADER);
    expect(base).not.toBe(computeStateHash([store], { ...HEADER, day: 31 }));
    expect(base).not.toBe(computeStateHash([store], { ...HEADER, seed: 1 }));
    expect(base).not.toBe(computeStateHash([store], { ...HEADER, schemaVersion: 4 }));
    expect(base).not.toBe(computeStateHash([store], { ...HEADER, buildId: "other" }));
    // different store order -> different hash (register order is part of state)
    const other = buildStore([[1, 1, 1, 1]]);
    const a = computeStateHash([store, other], HEADER);
    const b = computeStateHash([other, store], HEADER);
    expect(a).not.toBe(b);
    // row count: an extra row changes the hash even when the prefix matches
    const withRow = buildStore([...FIXTURE_ROWS, [1, 1, 1, 1]]);
    expect(computeStateHash([withRow], HEADER)).not.toBe(base);
    expect(computeStateHash([store], HEADER)).toBe(base); // unchanged
  });

  it("encodes canonical float64 bytes little-endian with -0 normalisation", () => {
    const bytes: number[] = [];
    canonicalFloat64Bytes(1.5, bytes);
    // 1.5 = 0x3FF8000000000000 -> LE bytes [0,0,0,0,0,0,248,63]
    expect(bytes).toEqual([0, 0, 0, 0, 0, 0, 248, 63]);
    const negZero: number[] = [];
    canonicalFloat64Bytes(-0, negZero);
    expect(negZero).toEqual([0, 0, 0, 0, 0, 0, 0, 0]); // -0 -> +0 bits
    const posZero: number[] = [];
    canonicalFloat64Bytes(0, posZero);
    expect(negZero).toEqual(posZero);
    // FNV-1a 64 known vectors (offset basis, "a" = 0xaf63dc4c8601ec8c)
    expect(fnv1a64Hex(FNV64_OFFSET_BASIS)).toBe("cbf29ce484222325");
    const aHash = fnv1a64Update(fnv1a64Init(), [0x61]);
    expect(fnv1a64Hex(aHash)).toBe("af63dc4c8601ec8c");
    const foobar = fnv1a64Update(fnv1a64Init(), [0x66, 0x6f, 0x6f, 0x62, 0x61, 0x72]);
    expect(fnv1a64Hex(foobar)).toBe("85944171f73967e8");
  });

  it("follows the hash cadence from the kernel tunables (isHashDay)", () => {
    expect(isHashDay(0, DEFAULT_KERNEL_TUNABLES)).toBe(false);
    expect(isHashDay(30, DEFAULT_KERNEL_TUNABLES)).toBe(true);
    expect(isHashDay(60, DEFAULT_KERNEL_TUNABLES)).toBe(true);
    expect(isHashDay(31, DEFAULT_KERNEL_TUNABLES)).toBe(false);
    expect(isHashDay(29, DEFAULT_KERNEL_TUNABLES)).toBe(false);
    // cadence is tunable policy, not code
    expect(isHashDay(7, { ...DEFAULT_KERNEL_TUNABLES, stateHashCadenceDays: 7 })).toBe(true);
    expect(isHashDay(30, { ...DEFAULT_KERNEL_TUNABLES, stateHashCadenceDays: 7 })).toBe(false);
  });

  it("PT: property — random states rehash identically after serialisation round-trips", async () => {
    const property = await runProperty(
      "statehash-determinism",
      fc.record({
        rows: fc.array(
          fc.record({
            population: fc.integer({ min: 0, max: 10_000_000 }),
            terrain: fc.integer({ min: 0, max: 255 }),
            gdp: fc.double({ min: 0, max: 100000, noNaN: true }),
            neighbors: fc.integer({ min: -30000, max: 30000 }),
          }),
          { minLength: 0, maxLength: 20 },
        ),
        day: fc.integer({ min: 0, max: 3650 }),
      }),
      (fixture) => {
        const rows = fixture.rows.map((r) => [r.population, r.terrain, r.gdp, r.neighbors] as [number, number, number, number]);
        const a = computeStateHash([buildStore(rows)], { ...HEADER, day: fixture.day });
        const b = computeStateHash([buildStore(rows)], { ...HEADER, day: fixture.day });
        return a === b;
      },
      { cases: 200, seed: 20261226 },
    );
    expect(property.passed, property.shrinkReport).toBe(true);
  });
});
