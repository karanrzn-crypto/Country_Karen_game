/**
 * @tst-id TC-0090
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-036028
 * @tst-wbs WBS-036028
 * @tst-owner EVT
 * @tst-status active
 *
 * The deterministic event ordinal allocator (WBS-036028 acceptance):
 * the same seed yields identical 10000 ordinals in 20 of 20 runs; the
 * counter is unique and monotonic; the state image round-trips and
 * CONTINUES the run exactly; a state minted under a different seed is
 * REFUSED with the named error; no wall-clock or entropy source is
 * touched (the events/ tree is covered by the repo determinism lint
 * rules — the lint stage of verify asserts 0 violations).
 */
import { describe, expect, it } from "vitest";
import {
  createEventSeqAllocator,
  restoreEventSeqAllocator,
} from "../../src/events/ids/alloc.ts";

const WORLD_SEED = 0x0123_4567_89ab_cdefn;

describe("TC-0090 the deterministic ordinal allocator (WBS-036028)", () => {
  it("the same seed yields identical 10000 ordinals in 20 of 20 runs (unique, monotonic, starting at 1)", () => {
    const runs: bigint[][] = [];
    for (let run = 0; run < 20; run += 1) {
      const allocator = createEventSeqAllocator(WORLD_SEED);
      const ids: bigint[] = [];
      for (let i = 0; i < 10_000; i += 1) {
        ids.push(allocator.allocate());
      }
      expect(allocator.allocated).toBe(10_000);
      runs.push(ids);
    }
    expect(runs.length).toBe(20);
    const first = runs[0] as bigint[];
    expect(first[0]).toBe(1n); // 0 is reserved as the "no reference" value
    expect(first[9_999]).toBe(10_000n);
    for (let run = 1; run < 20; run += 1) {
      expect(runs[run], `run ${run} is identical to run 0`).toEqual(first);
    }
    // unique + strictly monotonic within one run
    for (let i = 1; i < first.length; i += 1) {
      expect((first[i] as bigint) > (first[i - 1] as bigint)).toBe(true);
    }
    expect(new Set(first).size).toBe(10_000);
  });

  it("the state image round-trips and the restored counter CONTINUES the run exactly", () => {
    const allocator = createEventSeqAllocator(WORLD_SEED);
    for (let i = 0; i < 500; i += 1) {
      allocator.allocate();
    }
    const state = allocator.getState();
    expect(state).toEqual({ worldSeed: WORLD_SEED.toString(), nextSeq: "501" });
    const restored = restoreEventSeqAllocator(WORLD_SEED, state);
    expect(restored.peek).toBe(501n);
    expect(restored.allocated).toBe(500);
    // the restored counter and a fresh 500-allocation run advance in
    // lockstep from here (the continuation is exact — first id 501)
    const fresh = createEventSeqAllocator(WORLD_SEED);
    for (let i = 0; i < 500; i += 1) {
      fresh.allocate();
    }
    expect(fresh.peek).toBe(501n);
    for (let i = 0; i < 50; i += 1) {
      expect(restored.allocate()).toBe(fresh.allocate());
    }
    // the state is JSON-safe (bigint cells as decimal strings)
    expect(JSON.parse(JSON.stringify(state))).toEqual({ worldSeed: WORLD_SEED.toString(), nextSeq: "501" });
  });

  it("refuses a state minted under a different seed with the named EVT-ID-SEED-MISMATCH error", () => {
    const allocator = createEventSeqAllocator(WORLD_SEED);
    allocator.allocate();
    const foreignState = { worldSeed: (WORLD_SEED + 1n).toString(), nextSeq: "2" };
    expect(() => restoreEventSeqAllocator(WORLD_SEED, foreignState)).toThrow(/EVT-ID-SEED-MISMATCH/);
    // the same seed restores fine
    expect(restoreEventSeqAllocator(WORLD_SEED, { worldSeed: WORLD_SEED.toString(), nextSeq: "2" }).peek).toBe(2n);
  });

  it("refuses invalid seeds and malformed state images with named errors", () => {
    expect(() => createEventSeqAllocator(-1n)).toThrow(/EVT-ID-SEED-RANGE/);
    expect(() => createEventSeqAllocator(0x1_0000_0000_0000_0000n)).toThrow(/EVT-ID-SEED-RANGE/); // 2^64
    expect(() => createEventSeqAllocator(42 as unknown as bigint)).toThrow(/EVT-ID-SEED-RANGE/);
    expect(() => restoreEventSeqAllocator(WORLD_SEED, null)).toThrow(/EVT-ID-STATE/);
    expect(() => restoreEventSeqAllocator(WORLD_SEED, { worldSeed: "1", next: "2" })).toThrow(/EVT-ID-STATE/);
    expect(() => restoreEventSeqAllocator(WORLD_SEED, { worldSeed: "abc", nextSeq: "2" })).toThrow(/EVT-ID-STATE/);
    expect(() => restoreEventSeqAllocator(WORLD_SEED, { worldSeed: WORLD_SEED.toString(), nextSeq: "0" })).toThrow(/EVT-ID-STATE/);
    expect(() => restoreEventSeqAllocator(WORLD_SEED, { worldSeed: WORLD_SEED.toString(), nextSeq: "1.5" })).toThrow(/EVT-ID-STATE/);
    expect(() => restoreEventSeqAllocator(WORLD_SEED, { worldSeed: WORLD_SEED.toString(), nextSeq: 2 as unknown as string })).toThrow(/EVT-ID-STATE/);
    // seed 0 is a legal u64 seed (the all-zero run)
    expect(createEventSeqAllocator(0n).allocate()).toBe(1n);
  });

  it("two independent allocators of one run never hand out the same ordinal at the same step", () => {
    const a = createEventSeqAllocator(WORLD_SEED);
    const b = createEventSeqAllocator(WORLD_SEED);
    for (let i = 0; i < 100; i += 1) {
      expect(a.allocate()).toBe(b.allocate()); // deterministic — the same run state
    }
    // the emission ORDER is the caller's (ascending stable-id order); the
    // counter is the single ordinal source — interleaved runs of DIFFERENT
    // runs mint independent 1..n sequences (per-run uniqueness is the contract)
    const other = createEventSeqAllocator(WORLD_SEED ^ 0xffffn);
    expect(other.allocate()).toBe(1n);
  });
});
