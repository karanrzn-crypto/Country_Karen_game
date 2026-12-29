/**
 * @tst-id TC-0433
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence GR,PT
 * @tst-requirement WBS-008038
 * @tst-wbs WBS-008038
 * @tst-owner GEO
 * @tst-status active
 *
 * The golden replay of province ID stability across split, merge and
 * transfer events (WBS-008038 acceptance):
 *
 *  - a FIXED, seeded sequence of 50 lifecycle events (splits with exact
 *    sum-1 share weights, absorption merges, balanced merges and
 *    identity-keeping transfers) is applied to the WBS-008017 allocator
 *    + mapping writer; other scenario sequences are not part of this
 *    fixture;
 *  - the resulting ID MAPPING HASH (fnv1a32 over the canonical ledger
 *    payload body of serialize.ts, WBS-008039) matches the STORED GOLDEN
 *    hash and is identical in 20 of 20 repeated runs;
 *  - 0 reused IDs across the fixture: the cross-history never-recycle
 *    check (checkMappingConsistency) is clean, every issued province id
 *    is unique, and no retired id is ever re-issued by the allocator;
 *  - the MUTATION CHECK: reordering the event sequence (swapping the
 *    first adjacent same-type pair — both orders provably valid) changes
 *    the mapping hash, so the golden cannot pass on order-insensitive
 *    hashing.
 */
import { describe, expect, it } from "vitest";
import {
  IdAllocator,
  MappingRecordWriter,
  checkMappingConsistency,
} from "../src/ids.ts";
import { serializeMappingLedger } from "../src/serialize.ts";
import { createSeededPrng, fnv1a32 } from "@farmandeh/test-utils";

/** The fixture seed (logged; the sequence is reproducible from it alone). */
const FIXTURE_SEED = fnv1a32("TC-0433-id-stability-golden-v1");

/** Initial live province pool size before the 50 events. */
const INITIAL_POOL = 30;

/** The number of fixed lifecycle events. */
const EVENT_COUNT = 50;

/** The stored golden mapping hash (fnv1a32 of the canonical ledger body). */
const GOLDEN_MAPPING_HASH = 0x4a9fe5b3;

type EventKind = "split" | "merge-absorption" | "merge-balanced" | "transfer";

interface ReplayOutcome {
  kindCount: Record<EventKind, number>;
  ledgerBytes: Uint8Array;
  mappingHash: number;
  issuedIds: number[];
  allocatorState: ReturnType<IdAllocator["toJSON"]>;
  violations: { code: string; mappingId: number; detail: string }[];
}

/**
 * Apply the fixed 50-event sequence (generated from the fixture seed) to
 * a FRESH allocator + writer, in the given order (identity by default).
 * Event parameters are drawn BEFORE application in sequence order, so
 * the fixture is a pure function of (seed, order).
 */
function replay(order?: readonly number[]): ReplayOutcome {
  const rng = createSeededPrng(FIXTURE_SEED);
  const allocator = new IdAllocator();
  const writer = new MappingRecordWriter();

  // the initial live pool
  const live: number[] = [];
  for (let i = 0; i < INITIAL_POOL; i++) {
    const r = allocator.nextId("province");
    if (!r.ok) throw new Error("fixture pool allocation failed");
    live.push(r.value);
  }

  // generate the 50 event specs (type + draw-time parameters), then apply
  interface Spec {
    kind: EventKind;
    /** split: the two share weights' integer millionth parts. */
    weightA?: number;
    /** merge: absorption vs balanced was decided at draw time. */
  }
  const specs: Spec[] = [];
  for (let k = 0; k < EVENT_COUNT; k++) {
    const roll = rng.int(100);
    if (roll < 35) specs.push({ kind: "split", weightA: 1 + rng.int(999_999) });
    else if (roll < 50) specs.push({ kind: "merge-absorption" });
    else if (roll < 65) specs.push({ kind: "merge-balanced" });
    else specs.push({ kind: "transfer" });
  }

  const kindCount: Record<EventKind, number> = {
    split: 0,
    "merge-absorption": 0,
    "merge-balanced": 0,
    transfer: 0,
  };
  const issuedIds: number[] = [...live];
  const pickLive = (): number => {
    const index = rng.int(live.length);
    const id = live[index]!;
    live.splice(index, 1);
    return id;
  };
  const allocateChild = (): number => {
    const r = allocator.nextId("province");
    if (!r.ok) throw new Error("fixture child allocation failed");
    issuedIds.push(r.value);
    live.push(r.value);
    return r.value;
  };

  const indexOrder = order ?? specs.map((_, i) => i);
  for (let step = 0; step < indexOrder.length; step++) {
    const k = indexOrder[step]!;
    const spec = specs[k]!;
    const gameDay = k + 1;
    const eventRef = 5000 + k;
    kindCount[spec.kind]++;

    if (spec.kind === "split") {
      const parent = pickLive();
      const c1 = allocateChild();
      const c2 = allocateChild();
      const w1 = spec.weightA! / 1_000_000;
      const w2 = (1_000_000 - spec.weightA!) / 1_000_000;
      const retired = allocator.retire("province", parent);
      if (!retired.ok) throw new Error(`fixture split ${k}: retiring ${parent} failed`);
      const appended = writer.append({
        gameDay,
        eventRef,
        eventType: "split",
        predecessorIds: [parent],
        successorIds: [c1, c2],
        shareWeights: [w1, w2],
        note: `golden split ${k + 1}`,
      });
      if (!appended.ok) throw new Error(`fixture split ${k}: ${appended.error.detail}`);
    } else if (spec.kind === "merge-absorption") {
      const absorbed = pickLive();
      const absorber = pickLive();
      const retired = allocator.retire("province", absorbed);
      if (!retired.ok) throw new Error(`fixture merge ${k}: retiring ${absorbed} failed`);
      const appended = writer.append({
        gameDay,
        eventRef,
        eventType: "merge",
        predecessorIds: [absorbed],
        successorIds: [absorber],
        note: `golden absorption ${k + 1}`,
      });
      if (!appended.ok) throw new Error(`fixture merge ${k}: ${appended.error.detail}`);
      live.push(absorber);
    } else if (spec.kind === "merge-balanced") {
      const a = pickLive();
      const b = pickLive();
      const fresh = allocateChild();
      const ra = allocator.retire("province", a);
      const rb = allocator.retire("province", b);
      if (!ra.ok || !rb.ok) throw new Error(`fixture merge ${k}: retiring ${a}/${b} failed`);
      const appended = writer.append({
        gameDay,
        eventRef,
        eventType: "merge",
        predecessorIds: [a, b],
        successorIds: [fresh],
        note: `golden balanced merge ${k + 1}`,
      });
      if (!appended.ok) throw new Error(`fixture merge ${k}: ${appended.error.detail}`);
    } else {
      const id = live[rng.int(live.length)]!; // stays live
      const appended = writer.append({
        gameDay,
        eventRef,
        eventType: "transfer",
        predecessorIds: [id],
        successorIds: [id],
        note: `golden transfer ${k + 1}`,
      });
      if (!appended.ok) throw new Error(`fixture transfer ${k}: ${appended.error.detail}`);
    }
  }

  const ledgerBytes = serializeMappingLedger(writer.toJSON());
  const bodyText = new TextDecoder().decode(ledgerBytes.subarray(4));
  return {
    kindCount,
    ledgerBytes,
    mappingHash: fnv1a32(bodyText),
    issuedIds,
    allocatorState: allocator.toJSON(),
    violations: checkMappingConsistency(writer.allRecords()),
  };
}

/** The first adjacent same-type pair (transfers preferred, then splits) —
 *  swapping it yields a provably valid reordered sequence. */
function firstSwappablePair(): [number, number] | null {
  const rng = createSeededPrng(FIXTURE_SEED);
  // regenerate the kind sequence (the same draw order as replay)
  const kinds: EventKind[] = [];
  for (let k = 0; k < EVENT_COUNT; k++) {
    const roll = rng.int(100);
    if (roll < 35) {
      kinds.push("split");
      rng.int(999_999); // the weight draw
    } else if (roll < 50) kinds.push("merge-absorption");
    else if (roll < 65) kinds.push("merge-balanced");
    else kinds.push("transfer");
  }
  for (let i = 0; i + 1 < kinds.length; i++) {
    if (kinds[i] === "transfer" && kinds[i + 1] === "transfer") return [i, i + 1];
  }
  for (let i = 0; i + 1 < kinds.length; i++) {
    if (kinds[i] === "split" && kinds[i + 1] === "split") return [i, i + 1];
  }
  return null;
}

describe("TC-0433 golden replay — province ID stability (WBS-008038)", () => {
  it("applies exactly 50 fixed events covering all three lifecycle types", () => {
    const outcome = replay();
    let total = 0;
    for (const kind of ["split", "merge-absorption", "merge-balanced", "transfer"] as const) {
      total += outcome.kindCount[kind];
    }
    expect(total).toBe(EVENT_COUNT);
    expect(outcome.kindCount.split).toBeGreaterThan(0);
    expect(outcome.kindCount["merge-absorption"] + outcome.kindCount["merge-balanced"]).toBeGreaterThan(0);
    expect(outcome.kindCount.transfer).toBeGreaterThan(0);
  });

  it("0 reused IDs: clean never-recycle history, unique issued ids, retired never re-issued", () => {
    const outcome = replay();
    // cross-history ledger check (GEO.007)
    expect(outcome.violations).toEqual([]);
    // every issued id is unique (allocator counters are monotonic)
    expect(new Set(outcome.issuedIds).size).toBe(outcome.issuedIds.length);
    // retired ids never re-issued: no retired id is in the live set (the
    // retired array is the allocator's ascending order — data, not
    // insertion-order iteration)
    const retired = new Set(outcome.allocatorState.retired.province);
    for (const id of outcome.allocatorState.live.province) {
      expect(retired.has(id)).toBe(false);
    }
    // every retired id was once issued
    const issued = new Set(outcome.issuedIds);
    for (const id of outcome.allocatorState.retired.province) expect(issued.has(id)).toBe(true);
  });

  it("the mapping hash is identical in 20 of 20 repeated runs and matches the stored golden", () => {
    let hash: number | null = null;
    let bytes: Uint8Array | null = null;
    for (let run = 0; run < 20; run++) {
      const outcome = replay();
      if (hash === null) {
        hash = outcome.mappingHash;
        bytes = outcome.ledgerBytes;
      } else {
        expect(outcome.mappingHash).toBe(hash);
        expect(Buffer.from(outcome.ledgerBytes).equals(Buffer.from(bytes!))).toBe(true);
      }
    }
    expect(hash).not.toBeNull();
    // the stored golden (regenerate with the runner if this assert fires
    // after an INTENTIONAL fixture change — never to make a red run green)
    if (hash !== GOLDEN_MAPPING_HASH) {
      throw new Error(
        `mapping hash ${hash!.toString(16)} does not match the stored golden ${GOLDEN_MAPPING_HASH.toString(16)} ` +
          `(seed ${FIXTURE_SEED} — a fixture or schema change MUST be a conscious golden update)`,
      );
    }
  });

  it("MUTATION: reordering the event sequence changes the mapping hash", () => {
    const pair = firstSwappablePair();
    expect(pair).not.toBeNull();
    const [i, j] = pair!;
    const identity = Array.from({ length: EVENT_COUNT }, (_, k) => k);
    const reordered = identity.slice();
    reordered[i] = j;
    reordered[j] = i;
    // both orders are valid replays (same-type adjacent swaps keep every
    // referenced id live at its step)…
    const canonical = replay(identity);
    const mutated = replay(reordered);
    expect(canonical.violations).toEqual([]);
    expect(mutated.violations).toEqual([]);
    // …but the ledger — and therefore the mapping hash — differs
    expect(mutated.mappingHash).not.toBe(canonical.mappingHash);
    expect(Buffer.from(mutated.ledgerBytes).equals(Buffer.from(canonical.ledgerBytes))).toBe(false);
  });
});
