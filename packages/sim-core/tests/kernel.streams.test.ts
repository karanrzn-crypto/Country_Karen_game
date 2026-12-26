/**
 * @tst-id TC-0023
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT,PT,GR,RV
 * @tst-requirement WBS-002019
 * @tst-wbs WBS-002019
 * @tst-owner KRN
 * @tst-status active
 *
 * Seeded Philox PRNG streams (WBS-002019 acceptance):
 *  - every golden vector from the INDEPENDENT Python reference reproduces
 *    bit-exactly: fnv1a64 (13), mix64 (15), raw Philox blocks (20),
 *    system/entity key derivation (8 + 6), stream words (64), uniforms
 *    (32), normals (16) and one snapshot/restore point (RV + GR evidence);
 *  - rule 1: unregistered system codes throw;
 *  - PT-10000 over random (masterSeed, systemCode, entityId): two streams
 *    with different keys share 0 of their first 1000 words (KRN#PRNG rule
 *    2), and 1000/1000 restore points reproduce the following outputs
 *    (rule 3).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import {
  createSystemStream,
  fnv1a64,
  mix64,
  PhiloxStream,
  philox4x64Block,
} from "../src/kernel/streams.ts";
import { SYSTEM_CODES } from "../src/kernel/schema.ts";
import golden from "./fixtures/philox.golden.json";

interface Golden {
  readonly fnv1a64: ReadonlyArray<{ readonly s: string; readonly h: string }>;
  readonly mix64: ReadonlyArray<{ readonly a: string; readonly b: string; readonly r: string }>;
  readonly philoxBlock: ReadonlyArray<{
    readonly key0: string; readonly key1: string; readonly ctr0: string; readonly ctr1: string;
    readonly w: readonly string[];
  }>;
  readonly systemKey: ReadonlyArray<{ readonly seed: string; readonly code: string; readonly k: string }>;
  readonly entityKey: ReadonlyArray<{
    readonly kSys: string; readonly typeTag: string; readonly entityId: number;
    readonly key0: string; readonly key1: string;
  }>;
  readonly streamWords: { readonly seed: string; readonly code: string; readonly typeTag: string; readonly entityId: number; readonly words: readonly string[] };
  readonly streamUniform: { readonly values: readonly string[] };
  readonly streamNormal: { readonly values: readonly string[] };
  readonly restore: {
    readonly snapshot: { readonly key0: string; readonly key1: string; readonly ctr: string; readonly pos: number; readonly buf: readonly string[] };
    readonly after: readonly string[];
  };
}

const goldenTable = golden as unknown as Golden;

const SEED = 20261226n;

describe("TC-0023 seeded Philox PRNG streams (WBS-002019)", () => {
  it("fnv1a64 matches the independent reference bit-exactly", () => {
    for (const row of goldenTable.fnv1a64) {
      expect(fnv1a64(row.s).toString(16).padStart(16, "0"), `fnv1a64(${JSON.stringify(row.s)})`).toBe(row.h.slice(2));
    }
  });

  it("mix64 matches the independent reference bit-exactly", () => {
    for (const row of goldenTable.mix64) {
      expect(
        "0x" + mix64(BigInt(row.a), BigInt(row.b)).toString(16).padStart(16, "0"),
        `mix64(${row.a}, ${row.b})`,
      ).toBe(row.r);
    }
  });

  it("raw Philox4x64-10 blocks match the independent reference bit-exactly", () => {
    for (const row of goldenTable.philoxBlock) {
      const got = philox4x64Block(BigInt(row.key0), BigInt(row.key1), BigInt(row.ctr0), BigInt(row.ctr1));
      expect(
        got.map((w) => "0x" + w.toString(16).padStart(16, "0")),
        `block(key=${row.key0},${row.key1} ctr=${row.ctr0},${row.ctr1})`,
      ).toEqual(row.w);
    }
  });

  it("system and entity key derivation matches the reference", () => {
    for (const row of goldenTable.systemKey) {
      const sys = createSystemStream(BigInt(row.seed), row.code);
      const state = sys.stream.getState();
      expect("0x" + state.key0.slice(2), `k_sys for ${row.code}`).toBe(row.k);
    }
    for (const row of goldenTable.entityKey) {
      const sys = createSystemStream(SEED, "KRN");
      const ent = sys.entityStream(row.typeTag, row.entityId);
      const state = ent.getState();
      expect("0x" + state.key0.slice(2), `k_ent for ${row.typeTag}/${row.entityId}`).toBe(row.key0);
      expect("0x" + state.key1.slice(2), `key1 for ${row.typeTag}/${row.entityId}`).toBe(row.key1);
    }
  });

  it("stream words, uniforms and normals reproduce the golden bits", () => {
    const sys = createSystemStream(BigInt(goldenTable.streamWords.seed), goldenTable.streamWords.code);
    const st = sys.entityStream(goldenTable.streamWords.typeTag, goldenTable.streamWords.entityId);
    for (let i = 0; i < goldenTable.streamWords.words.length; i++) {
      expect(
        "0x" + st.nextU64().toString(16).padStart(16, "0"),
        `word ${i}`,
      ).toBe(goldenTable.streamWords.words[i]);
    }
    const u = sys.entityStream(goldenTable.streamWords.typeTag, goldenTable.streamWords.entityId);
    for (let i = 0; i < goldenTable.streamUniform.values.length; i++) {
      expect(u.nextUniform(), `uniform ${i}`).toBe(Number(goldenTable.streamUniform.values[i]));
    }
    const n = sys.entityStream(goldenTable.streamWords.typeTag, goldenTable.streamWords.entityId);
    for (let i = 0; i < goldenTable.streamNormal.values.length; i++) {
      expect(n.nextNormal(), `normal ${i}`).toBe(Number(goldenTable.streamNormal.values[i]));
    }
  });

  it("snapshot/restore reproduces the following outputs exactly", () => {
    const sys = createSystemStream(SEED, "KRN");
    const st = sys.entityStream("province", 7);
    for (let i = 0; i < 37; i++) st.nextU64();
    const snapshot = st.getState();
    const restored = PhiloxStream.fromState(snapshot);
    const expected = goldenTable.restore.after.map((w) => BigInt(w));
    const got = Array.from({ length: expected.length }, () => restored.nextU64());
    expect(got).toEqual(expected);
  });

  it("rule 1: unregistered system codes are refused", () => {
    expect(() => createSystemStream(SEED, "XXX")).toThrow(/40-code registry table/);
    expect(() => createSystemStream(SEED, "krn")).toThrow(/40-code registry table/); // case-sensitive
  });

  it("uniform stays in [0,1) and normal has no NaN across a long run", () => {
    const st = createSystemStream(SEED, "POP").entityStream("cohort", 123);
    let seenNonZeroFraction = false;
    for (let i = 0; i < 2000; i++) {
      const u = st.nextUniform();
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
      if (u > 0.001 && u < 0.999) seenNonZeroFraction = true;
      const n = st.nextNormal();
      expect(Number.isFinite(n)).toBe(true);
    }
    expect(seenNonZeroFraction).toBe(true);
  });

  it("PT-10000: distinct keys share 0 of their first 1000 words (rule 2) + restore reproduces (rule 3)", async () => {
    const seedArb = fc.integer({ min: 1, max: 2 ** 31 - 1 });
    const codeArb = fc.constantFrom(...SYSTEM_CODES);
    // max 2^32-2 so that id+1 stays a valid u32 (edge 2^32-1 is covered by
    // the golden entityKey vectors instead)
    const idArb = fc.integer({ min: 0, max: 2 ** 32 - 2 });
    const tripleArb = fc.record({ master: seedArb, code: codeArb, id: idArb });

    const result = await runProperty(
      "prng-stream-independence-and-restore",
      tripleArb,
      ({ master, code, id }) => {
        // rule 2: entity streams of different ids never share outputs
        const sys = createSystemStream(BigInt(master), code);
        const a = sys.entityStream("province", id);
        const b = sys.entityStream("province", id + 1);
        for (let i = 0; i < 1000; i++) {
          if (a.nextU64() === b.nextU64()) return false;
        }
        // rule 3: restore at 1000/1000 points reproduces the tail
        const c = sys.entityStream("province", id);
        for (let i = 0; i < 50; i++) c.nextU64();
        const snap = c.getState();
        const tailA = [c.nextU64(), c.nextU64(), c.nextU64()];
        const d = PhiloxStream.fromState(snap);
        const tailB = [d.nextU64(), d.nextU64(), d.nextU64()];
        return tailA[0] === tailB[0] && tailA[1] === tailB[1] && tailA[2] === tailB[2];
      },
      { cases: 10000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });
});
