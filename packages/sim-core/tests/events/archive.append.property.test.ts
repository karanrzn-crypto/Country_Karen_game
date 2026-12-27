/**
 * @tst-id TC-0091
 * @tst-layer property
 * @tst-class C-PROPERTY
 * @tst-evidence PT
 * @tst-requirement WBS-036029
 * @tst-wbs WBS-036029
 * @tst-owner EVT
 * @tst-status active
 *
 * The append-only property run (WBS-036029 acceptance): 10000 random
 * operation sequences of append, update and delete keep ALL earlier
 * records unchanged (only appends persist — the model comparison runs
 * after EVERY operation); an injected update/delete/corruption path
 * fails the property in 100% of 5 seeded mutations (the mutation
 * sanity of the acceptance, mirroring the lint-rule mutation pattern
 * of wave 11).
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { EventArchive } from "../../src/events/schema/archive.ts";
import type { ArchiveEntry } from "../../src/events/schema/archive.ts";
import type { EventRecord } from "../../src/events/schema/event.ts";

/** The archive surface the property exercises (the real class satisfies it). */
interface ArchiveSurface {
  append(entry: unknown): bigint;
  readonly count: number;
  entries(): readonly ArchiveEntry[];
  entryAt(index: number): ArchiveEntry | undefined;
  image(): string;
}

function recordAt(seq: number, severity: number): EventRecord {
  return {
    eventId: 7,
    seq: BigInt(seq),
    day: seq,
    category: "state-change",
    severity,
    scope: { level: "province", entityIds: [12] },
    durationDays: 0,
    actors: [4],
    confidence: 1,
    causeRefs: [{ kind: "state-field", field: "AGR.foodAvailabilityRatio[12]" }],
    consequenceRefs: [],
    stateSnapshotRefs: ["AGR.foodAvailabilityRatio[12]"],
    payload: { ratio: 0.85 },
    payloadVersion: 1,
    lifecycleState: "created",
    sensitiveFlag: "allowed",
    chainId: BigInt(seq),
    chainDepth: 0,
  };
}

function entryAt(seq: number, severity: number): ArchiveEntry {
  return { event: recordAt(seq, severity), keys: { countryId: 4 }, sourceType: "public" };
}

/**
 * The property predicate: run one random op sequence against the given
 * archive while maintaining the append-only model; after EVERY operation
 * the archive must equal the model exactly (image + count + point reads).
 */
function runOps(archive: ArchiveSurface, ops: readonly { op: string; idx: number; value: number }[]): boolean {
  const model: ArchiveEntry[] = [];
  let nextSeq = 1;
  for (const { op, idx, value } of ops) {
    if (op === "append") {
      const entry = entryAt(nextSeq, 1 + (value % 5));
      archive.append(entry);
      model.push(entry);
      nextSeq += 1;
    } else if (op === "append-dup") {
      // a duplicate-seq attempt: the append-only archive refuses; the model
      // stays untouched
      if (model.length > 0) {
        const target = model[idx % model.length] as ArchiveEntry;
        try {
          archive.append(entryAt(Number(target.event.seq), 3));
        } catch {
          // the named duplicate rejection — expected
        }
      }
    } else if (op === "update") {
      if (model.length > 0) {
        const i = idx % model.length;
        try {
          const stored = archive.entryAt(i);
          if (stored !== undefined) {
            (stored as { event: { severity: number } }).event.severity = 1 + (value % 5);
          }
        } catch {
          // the frozen copy throws — the update path does not exist
        }
        try {
          const listed = archive.entries()[i] as ArchiveEntry | undefined;
          if (listed !== undefined) {
            (listed as { sourceType: string }).sourceType = "estimate";
          }
        } catch {
          // the frozen array throws
        }
      }
    } else if (op === "delete") {
      if (model.length > 0) {
        const i = idx % model.length;
        try {
          delete (archive.entries() as ArchiveEntry[])[i];
        } catch {
          // the frozen array throws — the delete path does not exist
        }
      }
    }
    // after EVERY operation: the archive equals the append-only model
    if (archive.count !== model.length) {
      return false;
    }
    const pristine = new EventArchive();
    for (const entry of model) {
      pristine.append(entry);
    }
    if (archive.image() !== pristine.image()) {
      return false;
    }
    for (let i = 0; i < model.length; i += 1) {
      const got = archive.entryAt(i);
      const want = model[i] as ArchiveEntry;
      if (got === undefined || got.event.seq !== want.event.seq) {
        return false;
      }
    }
  }
  return true;
}

const opArbitrary = fc.record({
  op: fc.constantFrom("append" as const, "append-dup" as const, "update" as const, "delete" as const),
  idx: fc.nat(1000),
  value: fc.nat(1000),
});

describe("TC-0091 the append-only property run (WBS-036029)", () => {
  it("10000 of 10000 random op sequences keep all earlier records unchanged (only appends persist)", async () => {
    const result = await runProperty(
      "evt-archive-append-only",
      fc.array(opArbitrary, { minLength: 1, maxLength: 8 }),
      (ops) => runOps(new EventArchive(), ops),
      { cases: 10_000 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
    expect(result.cases).toBe(10_000);
  });

  it("the injected corruption paths fail the property in 100% of the 5 seeded mutations", async () => {
    /** A deliberately broken archive — each flag is ONE seeded mutation. */
    class SabotagedArchive implements ArchiveSurface {
      private readonly list: ArchiveEntry[] = [];
      private readonly flags: { unfrozen?: boolean; liveArray?: boolean; duplicates?: boolean; reorder?: boolean; drop?: boolean };
      constructor(flags: { unfrozen?: boolean; liveArray?: boolean; duplicates?: boolean; reorder?: boolean; drop?: boolean }) {
        this.flags = flags;
      }
      append(entry: unknown): bigint {
        const typed = entry as ArchiveEntry;
        if (!this.flags.duplicates && this.list.some((e) => e.event.seq === typed.event.seq)) {
          throw new Error("EVT-ARCHIVE-DUPLICATE-SEQ");
        }
        if (this.flags.drop && this.list.length % 3 === 2) {
          return typed.event.seq; // silently dropped — a record is LOST
        }
        this.list.push(this.flags.unfrozen ? { ...typed, event: { ...typed.event } } : typed);
        return typed.event.seq;
      }
      get count(): number {
        return this.list.length;
      }
      entries(): readonly ArchiveEntry[] {
        if (this.flags.liveArray) {
          return this.list; // the LIVE interior — structural writes persist
        }
        return this.flags.reorder ? [...this.list].reverse() : [...this.list];
      }
      entryAt(index: number): ArchiveEntry | undefined {
        return this.flags.reorder
          ? this.list[this.list.length - 1 - index]
          : this.list[index];
      }
      image(): string {
        return JSON.stringify(
          this.flags.reorder ? [...this.list].reverse() : this.list,
          (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value),
        );
      }
    }
    const mutations: Array<{ name: string; make: () => ArchiveSurface }> = [
      { name: "1-unfrozen-storage", make: () => new SabotagedArchive({ unfrozen: true }) },
      { name: "2-live-interior-array", make: () => new SabotagedArchive({ liveArray: true }) },
      { name: "3-duplicate-accepted", make: () => new SabotagedArchive({ duplicates: true }) },
      { name: "4-read-reordering", make: () => new SabotagedArchive({ reorder: true }) },
      { name: "5-silent-append-drop", make: () => new SabotagedArchive({ drop: true }) },
    ];
    for (const { name, make } of mutations) {
      const result = await runProperty(
        `evt-archive-mutation-${name}`,
        fc.array(opArbitrary, { minLength: 1, maxLength: 8 }),
        (ops) => runOps(make(), ops),
        { cases: 300 },
      );
      expect(result.passed, `${name} — the property MUST catch this corruption (seed ${result.seed})`).toBe(false);
    }
  });
});
