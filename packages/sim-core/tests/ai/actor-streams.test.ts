/**
 * @tst-id TC-0079
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-034036
 * @tst-wbs WBS-034036
 * @tst-owner AIC
 * @tst-status active
 *
 * The seeded per-actor decision random streams on the KRN PRNG
 * (WBS-034036 acceptance):
 *  - same seed + actor id give identical first 1000 draws in 20 of 20
 *    runs (pure derivation, no hidden module state);
 *  - different seeds and different actors give different streams, and
 *    64 actors share ZERO u64 words across their first 256 draws each
 *    (the independence sweep, mirroring kernel.prng-ids.test.ts);
 *  - the derivation equals the kernel's own level-2 formula
 *    (createSystemStream(seed, "AIC").entityStream("actor", id));
 *  - stream state snapshots/restores reproduce the NEXT outputs exactly
 *    (KRN#PRNG rule 3 — the host's save/load path);
 *  - actor ids outside u32 reject with a named error; the AIC system
 *    code is the registered "AIC" of the 40-code table;
 *  - the module itself never touches Math.random (the src/ai lint
 *    baseline of TC-0083 sweeps the whole tree — 0 errors).
 */
import { describe, expect, it } from "vitest";
import { createSystemStream, PhiloxStream } from "../../src/kernel/streams.ts";
import {
  createActorStreamSource,
  AIC_STREAM_SYSTEM_CODE,
  ACTOR_STREAM_TYPE_TAG,
} from "../../src/ai/rng/actorStreams.ts";

/** Two fixed world seeds (no entropy in the test itself — CS-06). */
const SEED_A = 0x00c0ffee12345678n;
const SEED_B = 0xdeadbeefn;

function firstDraws(seed: bigint, actorId: number, count: number): bigint[] {
  const source = createActorStreamSource(seed);
  const stream = source.streamFor(actorId);
  const out: bigint[] = [];
  for (let i = 0; i < count; i++) out.push(stream.nextU64());
  return out;
}

describe("TC-0079 AIC per-actor decision streams (WBS-034036)", () => {
  it("reproduces the first 1000 draws identically in 20 of 20 runs (same seed + actor)", () => {
    const reference = firstDraws(SEED_A, 42, 1000);
    expect(reference).toHaveLength(1000);
    let identicalRuns = 0;
    for (let run = 0; run < 20; run++) {
      const again = firstDraws(SEED_A, 42, 1000);
      expect(again).toEqual(reference);
      identicalRuns++;
    }
    expect(identicalRuns).toBe(20);
  });

  it("derives exactly the kernel's own level-2 formula (system AIC, tag actor)", () => {
    const kernelStream = createSystemStream(SEED_A, "AIC").entityStream("actor", 7);
    const aicStream = createActorStreamSource(SEED_A).streamFor(7);
    for (let i = 0; i < 64; i++) {
      expect(aicStream.nextU64()).toBe(kernelStream.nextU64());
    }
    expect(AIC_STREAM_SYSTEM_CODE).toBe("AIC");
    expect(ACTOR_STREAM_TYPE_TAG).toBe("actor");
  });

  it("separates seeds and actors (different first words, zero shared words across 64 actors)", () => {
    // different seed -> different stream
    const a = firstDraws(SEED_A, 1, 16);
    const b = firstDraws(SEED_B, 1, 16);
    expect(a).not.toEqual(b);
    // different actor -> different stream
    const c = firstDraws(SEED_A, 2, 16);
    expect(a).not.toEqual(c);
    // independence sweep: 64 actors x 256 words, zero shared u64 words
    const source = createActorStreamSource(SEED_A);
    const seen = new Set<bigint>();
    let total = 0;
    let shared = 0;
    for (let actorId = 1; actorId <= 64; actorId++) {
      const stream = source.streamFor(actorId);
      for (let i = 0; i < 256; i++) {
        const word = stream.nextU64();
        if (seen.has(word)) shared++;
        else seen.add(word);
        total++;
      }
    }
    expect(total).toBe(64 * 256);
    expect(shared).toBe(0);
  });

  it("snapshots and restores stream state with exact next outputs (KRN#PRNG rule 3)", () => {
    const stream = createActorStreamSource(SEED_A).streamFor(11);
    for (let i = 0; i < 100; i++) stream.nextU64(); // progress the stream
    const snapshot = stream.getState();
    const expected: bigint[] = [];
    for (let i = 0; i < 50; i++) expected.push(stream.nextU64());
    // serialise + restore (the host's save/load path)
    const revived = PhiloxStream.fromState(snapshot);
    const afterRestore: bigint[] = [];
    for (let i = 0; i < 50; i++) afterRestore.push(revived.nextU64());
    expect(afterRestore).toEqual(expected);
  });

  it("refuses actor ids outside u32 with a named error", () => {
    const source = createActorStreamSource(SEED_A);
    for (const bad of [-1, 1.5, Number.NaN, 0x1_0000_0000, -0.5]) {
      expect(() => source.streamFor(bad)).toThrow(/AIC actor stream refused: actorId must be a u32/);
    }
    // boundary ids still derive (0 and the u32 ceiling)
    expect(source.streamFor(0).nextU64()).toBeTypeOf("bigint");
    expect(source.streamFor(0xffff_ffff).nextU64()).toBeTypeOf("bigint");
  });

  it("keeps the source stateless: two sources from one seed derive identical streams", () => {
    const first = createActorStreamSource(SEED_A).streamFor(33);
    const second = createActorStreamSource(SEED_A).streamFor(33);
    const draws1: bigint[] = [];
    const draws2: bigint[] = [];
    for (let i = 0; i < 128; i++) {
      draws1.push(first.nextU64());
      draws2.push(second.nextU64());
    }
    expect(draws1).toEqual(draws2);
    expect(createActorStreamSource(SEED_A).systemCode).toBe("AIC");
    expect(createActorStreamSource(SEED_A).worldSeed).toBe(SEED_A);
  });
});
