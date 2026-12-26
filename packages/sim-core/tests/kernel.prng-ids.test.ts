/**
 * @tst-id TC-0027
 * @tst-layer unit
 * @tst-class C-PROPERTY
 * @tst-evidence UT,PT
 * @tst-requirement WBS-002036
 * @tst-wbs WBS-002036
 * @tst-owner KRN
 * @tst-status active
 *
 * Combined PRNG stream / stable-id property suite (WBS-002036 acceptance):
 * cross-module properties over random master seeds and entity counts —
 *
 *  A. stream independence across systems AND entities (0 shared words in
 *     the first 256 outputs of every pair in a random neighbourhood);
 *  B. id uniqueness + never-recycling under PRNG-driven store churn, with
 *     every allocated id resolvable through the registry at all times;
 *  C. full-replay determinism: the SAME PRNG-driven operation script,
 *     executed on two independently constructed stores, produces
 *     bit-identical id sequences, row data and PRNG draws.
 *
 * Every property logs its seed before running (C-PROPERTY rule); seeds are
 * reproducible via runProperty's explicit-seed contract.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runProperty } from "@farmandeh/test-utils";
import { EntityStore } from "../src/kernel/registry.ts";
import { createSystemStream } from "../src/kernel/streams.ts";
import { forEachOrdered, mapOrdered } from "../src/kernel/ordered.ts";
import { SYSTEM_CODES } from "../src/kernel/schema.ts";

const SCHEMA = {
  typeCode: "province",
  ownerSystem: "TER",
  initialCapacity: 8,
  fields: [
    { name: "population", kind: "float64", unit: "person", nullable: false },
    { name: "terrainEnum", kind: "uint8", nullable: false },
  ],
} as const;

describe("TC-0027 PRNG streams x stable ids (WBS-002036)", () => {
  it("A: PT-500 streams of different systems/entities share 0 of 256 words", async () => {
    const arb = fc.record({
      master: fc.integer({ min: 1, max: 2 ** 31 - 1 }),
      code: fc.constantFrom(...SYSTEM_CODES),
      otherCode: fc.integer({ min: 0, max: 39 }),
      typeTag: fc.constantFrom("province", "country", "formation", "cohort"),
      otherTag: fc.integer({ min: 0, max: 3 }),
      id: fc.nat(5000),
      otherId: fc.nat(5000),
    });

    const result = await runProperty(
      "prng-cross-stream-independence",
      arb,
      ({ master, code, otherCode, typeTag, otherTag, id, otherId }) => {
        const tags = ["province", "country", "formation", "cohort"] as const;
        const sys = createSystemStream(BigInt(master), code);
        const otherSysCode = (SYSTEM_CODES as readonly string[])[otherCode] as string;
        const otherSys = createSystemStream(BigInt(master), otherSysCode);

        // three neighbourhood streams: same system different entity,
        // different system same entity tag, different tag different id
        const a = sys.entityStream(typeTag, id);
        const b = otherSys.entityStream(tags[otherTag] as string, otherId);
        // guard: a genuinely distinct key pair (identity is allowed to collide
        // only when system+tag+id all match, which the domains above avoid)
        const sameKey = code === otherSysCode && typeTag === tags[otherTag] && id === otherId;
        if (sameKey) return true; // identical stream by construction — skip

        const wordsA = new Set<string>();
        for (let i = 0; i < 256; i++) wordsA.add(a.nextU64().toString(16));
        for (let i = 0; i < 256; i++) {
          if (wordsA.has(b.nextU64().toString(16))) return false; // KRN rule 2
        }
        return true;
      },
      { cases: 500, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });

  it("B: PT-2000 PRNG-driven churn keeps ids unique, resolvable and never recycled", async () => {
    const arb = fc.record({
      master: fc.integer({ min: 1, max: 2 ** 31 - 1 }),
      scriptSeed: fc.integer({ min: 0, max: 2 ** 31 - 1 }),
      length: fc.integer({ min: 10, max: 150 }),
    });

    const result = await runProperty(
      "ids-under-prng-churn-unique-and-never-recycled",
      arb,
      ({ master, scriptSeed, length }) => {
        // the churn script itself is drawn from a seeded system stream —
        // reproducible from (master, scriptSeed, length) alone
        const script = createSystemStream(BigInt(scriptSeed), "TST").entityStream("script", master);
        const store = new EntityStore({ ...SCHEMA });
        const allocated = new Set<number>();
        const removed = new Set<number>(); // membership oracle (point lookups only)
        const removedList: number[] = []; // the same ids as a plain ARRAY — iteration order is irrelevant for the check below, but LINT-DET-ORDER (WBS-002034) forbids walking the Set
        const live: number[] = []; // oracle live ids (unsorted; sorted on compare)

        for (let step = 0; step < length; step++) {
          const op = script.nextUniform();
          const pick = script.nextUniform();
          if (op < 0.6 || live.length === 0) {
            const id = store.add({
              population: Math.floor(pick * 1_000_000),
              terrainEnum: Math.floor(script.nextUniform() * 9),
            });
            if (allocated.has(id)) return false; // uniqueness violated
            allocated.add(id);
            live.push(id);
          } else {
            const i = Math.floor(pick * live.length);
            const id = live.splice(i, 1)[0] as number;
            if (!store.remove(id)) return false; // oracle/store disagreement
            removed.add(id);
            removedList.push(id);
          }
          // never recycled: every removed id stays dead and unallocated-again
          for (let d = 0; d < removedList.length; d++) {
            if (store.has(removedList[d] as number)) return false;
          }
          // resolvable: every live id maps into the dense prefix
          const idsCol = store.store.column("id") as Uint32Array;
          for (const id of live) {
            const dense = store.lookup(id);
            if (dense === undefined || dense >= store.count) return false;
            if (idsCol[dense] !== id) return false;
          }
          if (store.count !== live.length) return false;
        }
        // allocated ids form exactly the live+removed union (no leaks)
        if (allocated.size !== live.length + removed.size) return false;
        return true;
      },
      { cases: 2000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });

  it("C: PT-1000 same script on two stores -> bit-identical replay", async () => {
    const arb = fc.record({
      master: fc.integer({ min: 1, max: 2 ** 31 - 1 }),
      length: fc.integer({ min: 10, max: 120 }),
    });

    const result = await runProperty(
      "prng-script-replay-determinism",
      arb,
      ({ master, length }) => {
        const runOnce = (): string => {
          const script = createSystemStream(BigInt(master), "BAL").entityStream("replay", 4242);
          const store = new EntityStore({ ...SCHEMA });
          const trace: string[] = [];
          for (let step = 0; step < length; step++) {
            const op = script.nextUniform();
            if (op < 0.55 || store.count === 0) {
              const id = store.add({ population: script.nextUniform() * 1e6 });
              trace.push(`+${id}:${script.nextU64().toString(16)}`);
            } else {
              const liveIds = mapOrdered(store, (id) => id);
              const id = liveIds[Math.floor(script.nextUniform() * liveIds.length)] as number;
              store.remove(id);
              trace.push(`-${id}`);
            }
          }
          // final full ordered dump: ids + population bits
          forEachOrdered(store, (id, dense) => {
            trace.push(`=${id}:${(store.store.column("population")[dense] as number).toString()}`);
          });
          return trace.join("|");
        };
        const first = runOnce();
        const second = runOnce();
        return first === second; // full replay determinism (ADR-0004 DET-R5 spirit)
      },
      { cases: 1000, seed: 20261226 },
    );
    expect(result.passed, result.shrinkReport).toBe(true);
  });
});
