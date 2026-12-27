/**
 * @tst-id TC-0058
 * @tst-layer unit
 * @tst-class C-UT
 * @tst-evidence UT,IT
 * @tst-requirement WBS-004024
 * @tst-wbs WBS-004024
 * @tst-owner SAV
 * @tst-status active
 *
 * The atomic save writer — temp file in the same directory, flush,
 * rename commit (WBS-004024, RISK-016, AUTO-056) with a FAULT-INJECTED
 * in-memory file adapter:
 *  - a simulated crash at EACH of the 4 interruption points (mid-write
 *    with a partial temp, write-complete, mid-flush, before-rename)
 *    leaves the PREVIOUS save readable and byte-identical — 4 of 4;
 *  - a successful write leaves 0 temp files — 20 of 20 runs;
 *  - retry after a crash succeeds and ends with 0 temp files (the stale
 *    temp from the crash is removed before the new write);
 *  - the temp path lives in the SAME directory as the target (the
 *    cross-filesystem rename risk is closed by construction);
 *  - boundary: empty/NUL target paths reject with the typed
 *    CorruptInputError ERR_WRITE_PATH; non-Uint8Array data rejects.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";
import { atomicWriteFile, tempPathFor, TEMP_SUFFIX } from "../src/save/atomic-write.ts";
import type { AtomicFileAdapter } from "../src/save/atomic-write.ts";
import { CorruptInputError } from "../src/kernel/errors/taxonomy.ts";

const SEED = deriveSeed(20261227, "TC-0058-atomic-write");

/** The 4 interruption points of the write dance (frozen, WBS-004024). */
const CRASH_POINTS = ["mid-write", "after-write", "flush", "before-rename"] as const;
type CrashPoint = (typeof CRASH_POINTS)[number];

/**
 * The fault-injected in-memory adapter. `failAt` simulates a process
 * crash at exactly one point of the write dance; the debris state each
 * point leaves behind mirrors a real filesystem (partial or complete
 * temp file, target untouched).
 */
class FaultInjectingAdapter implements AtomicFileAdapter {
  readonly files = new Map<string, Uint8Array>();
  /** sorted path listing (Map iteration is forbidden — LINT-DET-ORDER) */
  private readonly pathList: string[] = [];
  failAt: CrashPoint | null = null;
  /** call ledger, for asserting the frozen operation order */
  readonly calls: string[] = [];

  private put(path: string, data: Uint8Array): void {
    if (!this.files.has(path)) {
      // sorted insert (binary — no re-sort churn)
      let lo = 0;
      let hi = this.pathList.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if ((this.pathList[mid] as string) < path) lo = mid + 1;
        else hi = mid;
      }
      this.pathList.splice(lo, 0, path);
    }
    this.files.set(path, data);
  }

  private drop(path: string): void {
    this.files.delete(path);
    const idx = this.pathList.indexOf(path);
    if (idx >= 0) this.pathList.splice(idx, 1);
  }

  private inject(point: CrashPoint): void {
    if (this.failAt === point) {
      throw new Error(`E-FAULT-INJECT: simulated crash at ${point}`);
    }
  }

  writeFileSync(path: string, data: Uint8Array): void {
    this.calls.push(`write:${path}`);
    if (this.failAt === "mid-write") {
      // crash AFTER half the bytes hit the "disk" — partial debris
      this.put(path, data.slice(0, Math.floor(data.length / 2)));
      throw new Error("E-FAULT-INJECT: simulated crash at mid-write");
    }
    this.put(path, data);
    this.inject("after-write"); // crash right after the full write returns
  }

  flushFileSync(path: string): void {
    this.calls.push(`flush:${path}`);
    this.inject("flush");
  }

  renameSync(from: string, to: string): void {
    this.calls.push(`rename:${from}->${to}`);
    this.inject("before-rename");
    const data = this.files.get(from);
    if (data === undefined) throw new Error(`ENOENT: ${from}`);
    this.drop(from);
    this.put(to, data);
  }

  unlinkSync(path: string): void {
    this.calls.push(`unlink:${path}`);
    this.drop(path);
  }

  existsSync(path: string): boolean {
    return this.files.has(path);
  }

  readFileSync(path: string): Uint8Array {
    const data = this.files.get(path);
    if (data === undefined) throw new Error(`ENOENT: ${path}`);
    return data;
  }

  /** Seed a pre-existing file (test setup; tracked like a real write). */
  seedFile(path: string, data: Uint8Array): void {
    this.put(path, data);
  }

  /** All paths ending with the temp suffix (the debris detector). */
  tempFiles(): string[] {
    const out: string[] = [];
    for (const path of this.pathList) {
      if (path.endsWith(TEMP_SUFFIX)) out.push(path);
    }
    return out;
  }
}

/** Deterministic distinct payloads (a successful run must end with these). */
function payloadOf(run: number, size: number): Uint8Array {
  const rng = createSeededPrng(deriveSeed(SEED, `run-${run}`));
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = rng.int(256);
  return out;
}

const TARGET = "saves/campaign.sav";
const PREVIOUS = payloadOf(999, 512);

describe("TC-0058 atomic write — crash safety (WBS-004024)", () => {
  it("a crash at each of the 4 interruption points leaves the previous save readable — 4/4", () => {
    const adapter = new FaultInjectingAdapter();
    // the previous save exists and is valid
    adapter.seedFile(TARGET, PREVIOUS.slice());
    let survived = 0;
    for (const point of CRASH_POINTS) {
      adapter.failAt = point;
      const fresh = payloadOf(CRASH_POINTS.indexOf(point) + 1, 700);
      expect(() => atomicWriteFile(adapter, TARGET, fresh)).toThrowError(/E-FAULT-INJECT/);
      // the PREVIOUS save is still there, byte-identical
      const current = adapter.readFileSync(TARGET);
      expect(current).toEqual(PREVIOUS);
      survived++;
    }
    expect(survived).toBe(4);
  });

  it("the new data never partially reaches the target on a crash", () => {
    const adapter = new FaultInjectingAdapter();
    adapter.seedFile(TARGET, PREVIOUS.slice());
    for (const point of CRASH_POINTS) {
      adapter.failAt = point;
      const fresh = payloadOf(50 + CRASH_POINTS.indexOf(point), 700);
      expect(() => atomicWriteFile(adapter, TARGET, fresh)).toThrow();
      // the target is either the complete previous file — never a splice
      const current = adapter.readFileSync(TARGET);
      expect(current.length).toBe(PREVIOUS.length);
      expect(current).toEqual(PREVIOUS);
    }
  });

  it("a successful write leaves 0 temp files — 20/20 runs", () => {
    const adapter = new FaultInjectingAdapter();
    let runs = 0;
    for (let run = 1; run <= 20; run++) {
      const fresh = payloadOf(run, 256 + run * 8);
      const report = atomicWriteFile(adapter, TARGET, fresh);
      expect(report.bytesWritten).toBe(fresh.length);
      expect(report.targetPath).toBe(TARGET);
      expect(report.tempPath).toBe(tempPathFor(TARGET));
      // the committed file IS the fresh data
      expect(adapter.readFileSync(TARGET)).toEqual(fresh);
      // and the staging area is empty
      expect(adapter.tempFiles()).toEqual([]);
      runs++;
    }
    expect(runs).toBe(20);
  });

  it("retry after a crash succeeds and ends with 0 temp files", () => {
    const adapter = new FaultInjectingAdapter();
    adapter.seedFile(TARGET, PREVIOUS.slice());
    for (const point of CRASH_POINTS) {
      // crash once
      adapter.failAt = point;
      expect(() => atomicWriteFile(adapter, TARGET, payloadOf(70, 300))).toThrow();
      const debris = adapter.tempFiles();
      expect(debris.length).toBeLessThanOrEqual(1); // 0 or 1 temp, never more
      // retry succeeds — the stale temp is removed BEFORE the new write
      adapter.failAt = null;
      const fresh = payloadOf(71, 300);
      const report = atomicWriteFile(adapter, TARGET, fresh);
      expect(report.bytesWritten).toBe(300);
      expect(adapter.readFileSync(TARGET)).toEqual(fresh);
      expect(adapter.tempFiles()).toEqual([]);
    }
  });

  it("the temp path lives in the SAME directory as the target (same-filesystem rename)", () => {
    // the cross-filesystem rename risk (WBS-004024 planned-risk) is closed
    // by construction: the temp name is the target name + a fixed suffix
    for (const target of ["save.sav", "saves/a.sav", "/deep/nest/main.sav", "C:\\saves\\main.sav"]) {
      const temp = tempPathFor(target);
      expect(temp).toBe(target + TEMP_SUFFIX);
      expect(temp.startsWith(target)).toBe(true);
    }
    // and the writer really stages inside the same directory
    const adapter = new FaultInjectingAdapter();
    adapter.failAt = "flush";
    expect(() => atomicWriteFile(adapter, "saves/deep/main.sav", new Uint8Array(16))).toThrow();
    expect(adapter.tempFiles()).toEqual(["saves/deep/main.sav" + TEMP_SUFFIX]);
  });

  it("a stale temp from an OLD crash never survives a successful write", () => {
    const adapter = new FaultInjectingAdapter();
    adapter.seedFile(TARGET, PREVIOUS.slice());
    // debris from a crash that happened long ago
    adapter.seedFile(tempPathFor(TARGET), new Uint8Array([1, 2, 3]));
    const fresh = payloadOf(80, 128);
    atomicWriteFile(adapter, TARGET, fresh);
    expect(adapter.readFileSync(TARGET)).toEqual(fresh);
    expect(adapter.tempFiles()).toEqual([]);
  });

  it("the operation order is frozen: (unlink stale) -> write -> flush -> rename", () => {
    const adapter = new FaultInjectingAdapter();
    adapter.seedFile(TARGET, PREVIOUS.slice());
    adapter.seedFile(tempPathFor(TARGET), new Uint8Array(4)); // stale temp
    atomicWriteFile(adapter, TARGET, payloadOf(90, 64));
    expect(adapter.calls).toEqual([
      `unlink:${tempPathFor(TARGET)}`,
      `write:${tempPathFor(TARGET)}`,
      `flush:${tempPathFor(TARGET)}`,
      `rename:${tempPathFor(TARGET)}->${TARGET}`,
    ]);
  });

  it("boundary: empty and NUL target paths reject with the typed ERR_WRITE_PATH", () => {
    const adapter = new FaultInjectingAdapter();
    expect(() => atomicWriteFile(adapter, "", new Uint8Array(8))).toThrowError(CorruptInputError);
    expect(() => atomicWriteFile(adapter, "bad\u0000path", new Uint8Array(8))).toThrowError(/ERR_WRITE_PATH|NUL/);
    expect(adapter.tempFiles()).toEqual([]);
  });

  it("boundary: non-Uint8Array data rejects before any IO happens", () => {
    const adapter = new FaultInjectingAdapter();
    expect(() => atomicWriteFile(adapter, TARGET, "not bytes" as unknown as Uint8Array)).toThrowError(CorruptInputError);
    expect(adapter.calls).toEqual([]); // nothing written, nothing staged
    expect(adapter.files.has(TARGET)).toBe(false);
  });

  it("the first save to a fresh target crashes safely too (no previous file needed)", () => {
    const adapter = new FaultInjectingAdapter();
    for (const point of CRASH_POINTS) {
      adapter.failAt = point;
      expect(() => atomicWriteFile(adapter, "saves/first.sav", payloadOf(60, 200))).toThrow();
      // no target was created — a first save either fully lands or not at all
      expect(adapter.existsSync("saves/first.sav")).toBe(false);
    }
    adapter.failAt = null;
    const fresh = payloadOf(61, 200);
    atomicWriteFile(adapter, "saves/first.sav", fresh);
    expect(adapter.readFileSync("saves/first.sav")).toEqual(fresh);
  });
});
