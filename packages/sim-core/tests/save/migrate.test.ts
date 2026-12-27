/**
 * @tst-id TC-0055
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT,PT
 * @tst-requirement WBS-004020
 * @tst-wbs WBS-004020
 * @tst-owner SAV
 * @tst-status active
 *
 * The migration chain runner (WBS-004020 acceptance):
 *  - PT-50 random start versions: a 5-version chain (4 migrators,
 *    M1->2 .. M4->5) runs EACH step EXACTLY ONCE, IN ORDER, from the
 *    file's version to the current version — verified by the executed
 *    slot list, an instrumented call log AND byte-level evidence each
 *    step leaves in the image;
 *  - PT-50 missing-step cases: removing one migrator from the chain
 *    refuses the run with ERR_MISSING_MIGRATOR naming the missing slot
 *    (50 of 50 random (start, gap) pairs with the hole on the path);
 *    a hole BELOW the start version never runs and never blocks;
 *  - the version gate: back-migration refuses (ERR_MIGRATION_DIRECTION
 *    — it officially does not exist), equal versions run zero steps,
 *    pre-chain versions refuse (ERR_SAVE_TOO_OLD), malformed versions
 *    refuse (ERR_MIGRATION_FIELD);
 *  - registration is fail-fast: a duplicate slot refuses
 *    (ERR_DUPLICATE_MIGRATOR — one slot, one migrator, never a silent
 *    overwrite), malformed steps refuse (ERR_MIGRATION_FIELD);
 *  - purity: the same image through the same chain twice produces
 *    byte-identical results (steps are pure functions, AUTO-050);
 *  - hashMigrationImage: order-independent over the chunk list's input
 *    order, sensitive to every payload byte, and the header's stateHash
 *    itself is excluded from the hashed encoding (a hash never contains
 *    itself).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import {
  MigrationChain,
  hashMigrationImage,
  hashMigrationImageHex,
  planMigration,
  runMigrationChain,
} from "../../src/save/migrate.ts";
import type { MigrationImage, MigrationStep } from "../../src/save/migrate.ts";
import { CorruptInputError } from "../../src/kernel/errors/taxonomy.ts";

/** A tiny base image: 3 chunks across 3 domains, one derived. */
function baseImage(): MigrationImage {
  const stamped = (version: number, body: number): Uint8Array =>
    new Uint8Array([version & 0xff, (version >>> 8) & 0xff, (version >>> 16) & 0xff, (version >>> 24) & 0xff, body]);
  return {
    header: {
      scenarioId: 3,
      scenarioVersion: 1,
      seed: 0x0bad_cafe_f00d_0001n,
      saveDay: 42,
      calendar: { year: 2026, month: 12, day: 27 },
      flags: 0,
      stateHash: 0x1111_2222_3333_4444n,
    },
    chunks: [
      { chunkId: 1, domainCode: "KRN", schemaVersion: 1, payload: stamped(1, 0xaa) },
      { chunkId: 2, domainCode: "POP", schemaVersion: 2, payload: stamped(2, 0xbb) },
      { chunkId: 3, domainCode: "TER", schemaVersion: 1, derived: true, payload: stamped(1, 0xcc) },
    ],
  };
}

/**
 * The instrumented 5-version chain: slot n's migrator appends its slot
 * number to the KRN/1 payload's tail (byte-level evidence, the u32 stamp
 * at the head stays intact) and records itself in an external call log.
 */
function instrumentedChain(log: number[]): MigrationChain {
  const step = (slot: number): MigrationStep => ({
    fromVersion: slot,
    migrate: (image) => {
      log.push(slot);
      const chunks = image.chunks.map((c) =>
        c.chunkId === 1
          ? { ...c, payload: new Uint8Array([...c.payload, slot]) }
          : c,
      );
      return { ...image, chunks };
    },
  });
  return new MigrationChain([step(1), step(2), step(3), step(4)]);
}

describe("TC-0055 migration chain runner (WBS-004020)", () => {
  it("PT-50: a 5-version chain runs each step exactly once, in order, from every start version", async () => {
    const result = await runProperty(
      "migration-chain-50-start-versions",
      fc.integer({ min: 1, max: 4 }),
      (start: number): boolean => {
        const log: number[] = [];
        const chain = instrumentedChain(log);
        const run = runMigrationChain(baseImage(), chain, { fromVersion: start, toVersion: 5 });
        const expectedSlots: number[] = [];
        for (let slot = start; slot < 5; slot++) expectedSlots.push(slot);
        // exactly once each, in slot order — the run report AND the
        // instrumented call log agree
        if (run.stepsRun.length !== expectedSlots.length) return false;
        for (let i = 0; i < expectedSlots.length; i++) {
          if (run.stepsRun[i] !== expectedSlots[i]) return false;
          if (log[i] !== expectedSlots[i]) return false;
        }
        // byte-level evidence: the KRN/1 payload grew by exactly the
        // executed slots, in execution order (the stamp head is intact)
        const migrated = run.image.chunks.find((c) => c.chunkId === 1);
        if (migrated === undefined) return false;
        const expectedPayload = new Uint8Array([1, 0, 0, 0, 0xaa, ...expectedSlots]);
        if (migrated.payload.length !== expectedPayload.length) return false;
        for (let i = 0; i < expectedPayload.length; i++) {
          if (migrated.payload[i] !== expectedPayload[i]) return false;
        }
        return true;
      },
      { cases: 50, seed: 20261227 },
    );
    expect(result.passed).toBe(true);
    if (!result.passed) throw new Error(result.shrinkReport);
  });

  it("PT-50: removing one migrator refuses the run with ERR_MISSING_MIGRATOR naming the slot", async () => {
    const result = await runProperty(
      "migration-chain-50-missing-steps",
      fc.record({
        start: fc.integer({ min: 1, max: 4 }),
        gap: fc.integer({ min: 1, max: 4 }), // filtered to gap >= start below
      }),
      ({ start, gap }: { start: number; gap: number }): boolean => {
        if (gap < start) return true; // not on the path — covered separately
        const log: number[] = [];
        const full = instrumentedChain(log);
        const holes = new MigrationChain(
          [1, 2, 3, 4]
            .filter((slot) => slot !== gap)
            .map((slot) => full.stepFor(slot) as MigrationStep),
        );
        let error: CorruptInputError | undefined;
        try {
          runMigrationChain(baseImage(), holes, { fromVersion: start, toVersion: 5 });
        } catch (e) {
          error = e as CorruptInputError;
        }
        if (error === undefined) return false;
        if (error.code !== "ERR_MISSING_MIGRATOR") return false;
        // the named error carries the FIRST missing slot on the path —
        // for gap >= start with no earlier hole, that is exactly `gap`
        if (!error.message.includes(`slot ${gap}`)) return false;
        if (!error.message.includes(`v${gap} -> v${gap + 1}`)) return false;
        // the plan refuses BEFORE any step executes — a missing slot
        // never leaves a half-migrated image behind (zero partial runs)
        if (log.length !== 0) return false;
        return true;
      },
      { cases: 50, seed: 20261228 },
    );
    expect(result.passed).toBe(true);
    if (!result.passed) throw new Error(result.shrinkReport);
  });

  it("a hole BELOW the start version never runs and never blocks the load", () => {
    const log: number[] = [];
    const full = instrumentedChain(log);
    // slot 1 is missing, but the file is already v2: the path 2->3->4->5
    // is complete, so the run succeeds and slot 1 is never touched
    const holes = new MigrationChain([2, 3, 4].map((slot) => full.stepFor(slot) as MigrationStep));
    const run = runMigrationChain(baseImage(), holes, { fromVersion: 2, toVersion: 5 });
    expect(run.stepsRun).toEqual([2, 3, 4]);
    expect(log).toEqual([2, 3, 4]);
  });

  it("the version gate: back-migration, equal versions, pre-chain versions, malformed versions", () => {
    const chain = instrumentedChain([]);
    // back-migration officially does not exist
    expect(() => planMigration(3, 2, chain)).toThrowError(/ERR_MIGRATION_DIRECTION.*v3 DOWN to v2/);
    expect(() => runMigrationChain(baseImage(), chain, { fromVersion: 5, toVersion: 1 })).toThrowError(
      /ERR_MIGRATION_DIRECTION/,
    );
    // equal versions: zero steps, the image passes through untouched
    const run = runMigrationChain(baseImage(), chain, { fromVersion: 3, toVersion: 3 });
    expect(run.stepsRun).toEqual([]);
    expect(hashMigrationImage(run.image)).toBe(hashMigrationImage(baseImage()));
    // pre-chain versions refuse with the named no-chain error
    expect(() => planMigration(0, 3, chain)).toThrowError(/ERR_SAVE_TOO_OLD/);
    expect(() => planMigration(-1, 3, chain)).toThrowError(/ERR_SAVE_TOO_OLD/);
    // malformed versions refuse at the gate
    expect(() => planMigration(1.5, 3, chain)).toThrowError(/ERR_MIGRATION_FIELD/);
    expect(() => planMigration(1, 3.5, chain)).toThrowError(/ERR_MIGRATION_FIELD/);
    // a full path plans to exactly the 4 slots of the 5-version chain
    expect(planMigration(1, 5, chain).map((s) => s.fromVersion)).toEqual([1, 2, 3, 4]);
  });

  it("registration is fail-fast: duplicates and malformed steps refuse with named errors", () => {
    const step = (slot: number): MigrationStep => ({
      fromVersion: slot,
      migrate: (image) => image,
    });
    expect(() => new MigrationChain([step(1), step(1)])).toThrowError(
      /ERR_DUPLICATE_MIGRATOR.*slot 1.*v1 -> v2.*never silently overwrites/,
    );
    expect(() => new MigrationChain([{ fromVersion: 0, migrate: (i) => i }])).toThrowError(/ERR_MIGRATION_FIELD/);
    expect(() => new MigrationChain([{ fromVersion: 2, migrate: 3 as unknown as () => MigrationImage }])).toThrowError(
      /ERR_MIGRATION_FIELD.*pure function/,
    );
    // a null/primitive entry is a NAMED rejection, never a raw TypeError
    expect(() => new MigrationChain([null as unknown as MigrationStep])).toThrowError(/ERR_MIGRATION_FIELD/);
    expect(() => new MigrationChain([42 as unknown as MigrationStep])).toThrowError(/ERR_MIGRATION_FIELD/);
    expect(() => new MigrationChain(undefined as unknown as MigrationStep[])).toThrowError(/ERR_MIGRATION_FIELD/);
    // a valid chain reports its slot count
    expect(new MigrationChain([step(1), step(2), step(3), step(4)]).size).toBe(4);
  });

  it("purity: the same image through the same chain twice is byte-identical", () => {
    const a = runMigrationChain(baseImage(), instrumentedChain([]), { fromVersion: 1, toVersion: 5 });
    const b = runMigrationChain(baseImage(), instrumentedChain([]), { fromVersion: 1, toVersion: 5 });
    expect(a.stepsRun).toEqual(b.stepsRun);
    expect(hashMigrationImage(a.image)).toBe(hashMigrationImage(b.image));
    for (const ca of a.image.chunks) {
      const cb = b.image.chunks.find((c) => c.chunkId === ca.chunkId);
      expect(cb).toBeDefined();
      expect(ca.payload).toEqual(cb?.payload);
      expect(ca.schemaVersion).toBe(cb?.schemaVersion);
    }
  });

  it("hashMigrationImage: order-independent, byte-sensitive, stateHash-excluded", () => {
    const image = baseImage();
    // the chunk list's INPUT order never changes the canonical hash
    const shuffled: MigrationImage = {
      ...image,
      chunks: [image.chunks[2] as never, image.chunks[0] as never, image.chunks[1] as never],
    };
    expect(hashMigrationImage(shuffled)).toBe(hashMigrationImage(image));
    // a single payload byte changes the hash
    const flipped: MigrationImage = {
      ...image,
      chunks: image.chunks.map((c) =>
        c.chunkId === 2
          ? { ...c, payload: new Uint8Array([c.payload[0] as number, 1, ...c.payload.subarray(2)]) }
          : c,
      ),
    };
    expect(hashMigrationImage(flipped)).not.toBe(hashMigrationImage(image));
    // the stateHash itself is excluded from the hashed encoding
    const rehashed: MigrationImage = {
      ...image,
      header: { ...image.header, stateHash: hashMigrationImage(image) },
    };
    expect(hashMigrationImage(rehashed)).toBe(hashMigrationImage(image));
    // the hex form is the 16-char lowercase u64 of the bigint
    const hex = hashMigrationImageHex(image);
    expect(hex).toMatch(/^[0-9a-f]{16}$/);
    expect(BigInt(`0x${hex}`)).toBe(hashMigrationImage(image));
  });
});
