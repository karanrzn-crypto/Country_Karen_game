/**
 * @tst-id TC-0050
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-004016
 * @tst-wbs WBS-004016
 * @tst-owner SAV
 * @tst-status active
 *
 * The generic struct-of-arrays chunk serializer in stable ID order
 * (WBS-004016 acceptance):
 *  - 4500 provinces x 20 float64 columns serialise and read back BITWISE
 *    identical in 10 of 10 seeded runs;
 *  - TWO SAVES of the same state produce IDENTICAL BYTES (byte-stable,
 *    column-major canonical encoding);
 *  - ids serialise in ascending stable-ID order; non-ascending or
 *    duplicate ids refuse (ERR_SOA_IDS);
 *  - the layout declaration round-trips; drift against the registered
 *    layout refuses (ERR_SOA_SCHEMA);
 *  - float64 canonicalisation: -0 -> +0 and NaN -> the canonical quiet
 *    NaN (same table as the state hash — save->load->save is bit-stable);
 *  - integer kinds (u8/i8/u16/i16/u32/i32) round-trip exactly;
 *  - an EntityStore gather (soaChunkFromEntityStore) saves live rows in
 *    ascending-ID order despite swap-remove dense shuffling.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";
import {
  SAVE_SOA_SCHEMA_VERSION,
  deserializeSoaChunk,
  serializeSoaChunk,
  soaChunkFromEntityStore,
} from "../src/save/soa.ts";
import type { SoaColumnDecl, SoaChunkInput } from "../src/save/soa.ts";
import { EntityStore } from "../src/kernel/registry.ts";
import type { EntitySchema } from "../src/kernel/schema.ts";

const SEED = deriveSeed(20261226, "TC-0050-save-soa");

/** The 20 float64 columns of the acceptance province family. */
const PROVINCE_COLUMNS: SoaColumnDecl[] = Array.from({ length: 20 }, (_v, c) => ({
  name: `col${c}`,
  kind: "float64" as const,
}));

/** Build the 4500 x 20 province world with a seeded PRNG. */
function provinceWorld(rnd: ReturnType<typeof createSeededPrng>): SoaChunkInput {
  const N = 4500;
  const ids = new Uint32Array(N);
  for (let j = 0; j < N; j++) ids[j] = 1 + j * 3; // ascending, sparse ids
  const values: Float64Array[] = [];
  for (let c = 0; c < 20; c++) {
    const column = new Float64Array(N);
    for (let j = 0; j < N; j++) column[j] = Math.floor(rnd.next() * 1_000_000) / 100;
    values.push(column);
  }
  return { columns: PROVINCE_COLUMNS, ids, values };
}

describe("TC-0050 SoA chunk serializer in stable ID order (WBS-004016)", () => {
  it("serialises 4500 provinces x 20 float64 columns bitwise-identically in 10 of 10 seeded runs", () => {
    for (let run = 0; run < 10; run++) {
      const rnd = createSeededPrng(SEED + run);
      const world = provinceWorld(rnd);
      const payload = serializeSoaChunk(world);
      const image = deserializeSoaChunk(payload, { columns: PROVINCE_COLUMNS });
      expect(image.ids.length).toBe(4500);
      expect(image.values.length).toBe(20);
      for (let j = 0; j < 4500; j++) {
        expect(image.ids[j]).toBe(world.ids[j]);
      }
      for (let c = 0; c < 20; c++) {
        const written = world.values[c] as Float64Array;
        const read = image.values[c] as number[];
        for (let j = 0; j < 4500; j++) {
          expect(read[j]).toBe(written[j]); // bitwise identical (=== on f64)
        }
      }
    }
  });

  it("two saves of the same state produce identical bytes", () => {
    const world = provinceWorld(createSeededPrng(SEED));
    const first = serializeSoaChunk(world);
    const second = serializeSoaChunk(world);
    expect(first.length).toBe(second.length);
    expect(first).toEqual(second); // Uint8Array equality — byte identical
  });

  it("save -> load -> save is byte-identical (canonical round trip)", () => {
    const world = provinceWorld(createSeededPrng(SEED));
    const first = serializeSoaChunk(world);
    const image = deserializeSoaChunk(first);
    const second = serializeSoaChunk({
      columns: image.columns,
      ids: image.ids,
      values: image.values,
    });
    expect(second).toEqual(first);
  });

  it("stamps the schema version the container cross-checks", () => {
    const payload = serializeSoaChunk(provinceWorld(createSeededPrng(SEED)));
    const stamp = new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0, true);
    expect(stamp).toBe(SAVE_SOA_SCHEMA_VERSION);
  });

  it("canonicalises -0 to +0 and NaN to the canonical quiet NaN", () => {
    const columns: SoaColumnDecl[] = [
      { name: "a", kind: "float64" },
      { name: "b", kind: "float64" },
    ];
    const payload = serializeSoaChunk({
      columns,
      ids: [7],
      values: [Float64Array.from([-0]), Float64Array.from([Number.NaN])],
    });
    const image = deserializeSoaChunk(payload);
    expect(Object.is((image.values[0] as number[])[0], 0)).toBe(true); // -0 became +0
    expect(Number.isNaN((image.values[1] as number[])[0])).toBe(true); // NaN stays NaN
    // canonical: re-saving the loaded values reproduces the same bytes
    const again = serializeSoaChunk({ columns, ids: image.ids, values: image.values });
    expect(again).toEqual(payload);
  });

  it("round-trips every integer kind exactly, including negatives and extremes", () => {
    const columns: SoaColumnDecl[] = [
      { name: "u8", kind: "uint8" },
      { name: "i8", kind: "int8" },
      { name: "u16", kind: "uint16" },
      { name: "i16", kind: "int16" },
      { name: "u32", kind: "uint32" },
      { name: "i32", kind: "int32" },
    ];
    const ids = [3, 9, 11];
    const values = [
      [0, 255, 128],
      [-128, 127, -1],
      [0, 65535, 32768],
      [-32768, 32767, -1],
      [0, 4294967295, 2147483648],
      [-2147483648, 2147483647, -1],
    ];
    const image = deserializeSoaChunk(serializeSoaChunk({ columns, ids, values }));
    for (let c = 0; c < columns.length; c++) {
      expect(image.values[c]).toEqual(values[c]);
    }
  });

  it("refuses non-ascending and duplicate ids on both sides (ERR_SOA_IDS)", () => {
    const columns: SoaColumnDecl[] = [{ name: "x", kind: "float64" }];
    expect(() => serializeSoaChunk({ columns, ids: [5, 3], values: [[1, 2]] })).toThrowError(/ERR_SOA_IDS/);
    expect(() => serializeSoaChunk({ columns, ids: [5, 5], values: [[1, 2]] })).toThrowError(/ERR_SOA_IDS/);
    // reader side: craft a payload with a duplicated id (writer would refuse)
    const good = serializeSoaChunk({ columns, ids: [5, 6], values: [[1, 2]] });
    const view = new DataView(good.buffer, good.byteOffset, good.byteLength);
    // ids start after: 4 (stamp) + 4 (columnCount) + [4+1 name +1 kind] + 4 (entityCount)
    const idsAt = 4 + 4 + 6 + 4;
    view.setUint32(idsAt + 4, 5, true); // second id := 5 (duplicate of the first)
    expect(() => deserializeSoaChunk(good)).toThrowError(/ERR_SOA_IDS/);
  });

  it("refuses layout drift against the registered declaration (ERR_SOA_SCHEMA)", () => {
    const columns: SoaColumnDecl[] = [
      { name: "population", kind: "float64" },
      { name: "unrest", kind: "float64" },
    ];
    const payload = serializeSoaChunk({ columns, ids: [1, 2], values: [[100, 200], [0.1, 0.2]] });
    // registered layout differs: renamed column
    expect(() =>
      deserializeSoaChunk(payload, { columns: [{ name: "population", kind: "float64" }, { name: "turmoil", kind: "float64" }] }),
    ).toThrowError(/ERR_SOA_SCHEMA/);
    // registered layout differs: kind change
    expect(() =>
      deserializeSoaChunk(payload, { columns: [{ name: "population", kind: "uint32" }, { name: "unrest", kind: "float64" }] }),
    ).toThrowError(/ERR_SOA_SCHEMA/);
    // registered layout differs: column count
    expect(() =>
      deserializeSoaChunk(payload, { columns: [{ name: "population", kind: "float64" }] }),
    ).toThrowError(/ERR_SOA_SCHEMA/);
    // the matching declaration passes
    expect(() => deserializeSoaChunk(payload, { columns })).not.toThrow();
  });

  it("refuses truncated and trailing bytes (strict framing)", () => {
    const payload = serializeSoaChunk({
      columns: [{ name: "x", kind: "float64" }],
      ids: [1, 2],
      values: [[1.5, 2.5]],
    });
    expect(() => deserializeSoaChunk(payload.subarray(0, payload.length - 3))).toThrowError(/ERR_SOA_TRUNCATED/);
    const padded = new Uint8Array(payload.length + 2);
    padded.set(payload);
    expect(() => deserializeSoaChunk(padded)).toThrowError(/ERR_SOA_TRAILING/);
  });

  it("refuses crafted sanity-bound violations and malformed UTF-8 names", () => {
    const columns: SoaColumnDecl[] = [{ name: "x", kind: "float64" }];
    const payload = serializeSoaChunk({ columns, ids: [1], values: [[2.5]] });
    const view = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // columnCount beyond the sanity bound (offset 4)
    const hugeColumns = payload.slice();
    view(hugeColumns).setUint32(4, 5000, true);
    expect(() => deserializeSoaChunk(hugeColumns)).toThrowError(/ERR_SOA_SCHEMA.*columnCount/);

    // entityCount beyond the sanity bound (after stamp+count+decl+... find it
    // by building a minimal payload and rewriting the count at its offset)
    const minimal = serializeSoaChunk({ columns, ids: [], values: [[]] });
    const entityCountAt = 4 + 4 + (4 + 1 + 1); // stamp, columnCount, nameLen+"x"+kind -> entityCount starts here
    const hugeEntities = minimal.slice();
    view(hugeEntities).setUint32(entityCountAt, 200_000_000, true);
    expect(() => deserializeSoaChunk(hugeEntities)).toThrowError(/ERR_SOA_SCHEMA.*entityCount/);

    // unknown column kind code
    const badKind = payload.slice();
    badKind[4 + 4 + 4 + 1] = 99; // kind byte after the 1-char name
    expect(() => deserializeSoaChunk(badKind)).toThrowError(/ERR_SOA_SCHEMA.*kind/);

    // malformed (truncated) multi-byte UTF-8 in the name decodes via the
    // defensive fallbacks without throwing — the value is lossy, not fatal
    const oddName = serializeSoaChunk({
      columns: [{ name: "ab", kind: "float64" }],
      ids: [1],
      values: [[1]],
    });
    oddName[4 + 4 + 4] = 0xd8; // the NAME's first byte (after stamp+count+nameLen): a lone lead byte
    const lossy = deserializeSoaChunk(oddName); // must not throw
    expect(lossy.columns.length).toBe(1);

    // writer-side: non-integer id and parallel-length mismatch refuse
    expect(() =>
      serializeSoaChunk({ columns, ids: [1.5] as unknown as number[], values: [[1]] }),
    ).toThrowError(/ERR_SOA_IDS/);
    expect(() =>
      serializeSoaChunk({ columns, ids: [1], values: [[1, 2]] }),
    ).toThrowError(/ERR_SOA_SCHEMA.*parallel/);
    expect(() =>
      serializeSoaChunk({ columns: [], ids: [1], values: [[1]] }),
    ).toThrowError(/ERR_SOA_SCHEMA/);
  });

  it("round-trips non-ASCII column names (multi-byte UTF-8 both ways)", () => {
    const columns: SoaColumnDecl[] = [
      { name: "جمعیت", kind: "float64" },
      { name: "unrеst-üñïçødé", kind: "uint16" }, // mixed-script, 2-byte + 3-byte sequences
    ];
    const payload = serializeSoaChunk({ columns, ids: [10, 20], values: [[1.5, -2.5], [7, 65535]] });
    const image = deserializeSoaChunk(payload);
    expect(image.columns.map((c) => c.name)).toEqual(["جمعیت", "unrеst-üñïçødé"]);
    expect(image.columns.map((c) => c.kind)).toEqual(["float64", "uint16"]);
    expect(image.values[0]).toEqual([1.5, -2.5]);
    expect(image.values[1]).toEqual([7, 65535]);
  });

  it("refuses truncated layout declarations (ERR_SOA_TRUNCATED)", () => {
    const columns: SoaColumnDecl[] = [{ name: "x", kind: "float64" }];
    const payload = serializeSoaChunk({ columns, ids: [1], values: [[2.5]] });
    // cut inside the column name / at the kind code / inside entityCount
    expect(() => deserializeSoaChunk(payload.subarray(0, 9))).toThrowError(/ERR_SOA_TRUNCATED/);
    expect(() => deserializeSoaChunk(payload.subarray(0, 11))).toThrowError(/ERR_SOA_TRUNCATED/);
    expect(() => deserializeSoaChunk(payload.subarray(0, 12))).toThrowError(/ERR_SOA_TRUNCATED/);
    // a name length that overruns the payload
    const padded = payload.slice();
    new DataView(padded.buffer, padded.byteOffset, padded.byteLength).setUint32(8, 100, true); // huge nameLen
    expect(() => deserializeSoaChunk(padded)).toThrowError(/ERR_SOA_TRUNCATED/);
  });

  it("gathers a subset of declared columns when columnNames is given", () => {
    const schema: EntitySchema = {
      typeCode: "soa_subset",
      ownerSystem: "POP",
      fields: [
        { name: "population", kind: "float64", unit: "person", nullable: false },
        { name: "unrest", kind: "float64", unit: "ratio", nullable: true },
      ],
      initialCapacity: 4,
    };
    const store = new EntityStore(schema);
    store.add({ population: 100, unrest: 0.5 });
    store.add({ population: 200, unrest: 0.25 });
    const input = soaChunkFromEntityStore(store, ["population"]);
    expect(input.columns).toEqual([{ name: "population", kind: "float64" }]);
    const image = deserializeSoaChunk(serializeSoaChunk(input));
    expect(image.values[0]).toEqual([100, 200]);
  });

  it("gathers an EntityStore in ascending-ID order despite dense shuffling", () => {
    const schema: EntitySchema = {
      typeCode: "soa_province",
      ownerSystem: "POP",
      fields: [
        { name: "population", kind: "float64", unit: "person", nullable: false },
        { name: "unrest", kind: "float64", unit: "ratio", nullable: true },
        { name: "tier", kind: "uint8", nullable: false },
      ],
      initialCapacity: 4,
    };
    const store = new EntityStore(schema);
    const added: number[] = [];
    for (let i = 0; i < 8; i++) {
      added.push(store.add({ population: 1000 * (i + 1), unrest: i * 0.1, tier: i % 5 }));
    }
    store.remove(added[1] as number); // swap-remove shuffles the dense order
    store.remove(added[4] as number);
    const input = soaChunkFromEntityStore(store);
    // ids strictly ascending — the live survivors in stable-ID order
    expect(Array.from(input.ids)).toEqual([added[0], added[2], added[3], added[5], added[6], added[7]].map(Number));
    const image = deserializeSoaChunk(serializeSoaChunk(input));
    expect(image.values[0]).toEqual([1000, 3000, 4000, 6000, 7000, 8000]);
    expect(image.values[1]).toEqual([0, 0.2, 0.30000000000000004, 0.5, 0.6000000000000001, 0.7000000000000001]);
    expect(image.values[2]).toEqual([0, 2, 3, 0, 1, 2]);
  });
});
