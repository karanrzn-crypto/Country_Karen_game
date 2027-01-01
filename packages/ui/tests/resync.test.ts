/**
 * packages/ui/tests/resync.test.ts — TC-0458: the stale-snapshot
 * detection and the resync flow (WBS-038045, UIX#Data-flow rule 4).
 *
 * THE ACCEPTANCE (the task's own words):
 *   1. "Injected sequence gaps trigger resync in 100 of 100 tests" —
 *      100 SEEDED runs: seed a store, apply a healthy delta, then inject
 *      a GAP delta; the controller must open a resync episode (stale +
 *      the seq-gap reason) and send EXACTLY ONE snapshot request.
 *   2. "Stale indicator is visible during 100% of resync windows" — in
 *      every run the staleness flag is true at every sampled instant
 *      between the trigger and the recovery (right after the gap, after
 *      the request, right before the snapshot).
 *   3. "0 stale panels reported as current after resync" — once the
 *      fresh snapshot applies, the flag is false in 100/100 runs.
 *
 * Plus the contract locks: the Worker-restart semantics (store reset +
 * its own request; a restart superseding an open seq-gap episode sends
 * the replacement; one request per restart signal), the request message
 * shape, the gap-never-duplicates rule, the typed wiring refusals, and
 * the frozen status records.
 */
import { describe, expect, it } from "vitest";
import {
  ResyncRefusal,
  createResyncController,
  type SnapshotRequestMessage,
} from "../src/state/resync.ts";
import { createViewModelStore, type SnapshotEnvelope, type DeltaEnvelope } from "../src/state/viewModel.ts";
import { RESYNC_LABEL_KEYS } from "../src/state/resync.ts";
import { EN_CATALOG, EN_CATALOG_KEYS } from "../src/i18n/catalog.ts";
import { createSeededPrng, deriveSeed, logSeed } from "@farmandeh/test-utils";

const DEFAULT_SEED_BASE = 20260102;
const SUITE_SEED = deriveSeed(DEFAULT_SEED_BASE, "TC-0458-resync");
logSeed("TC-0458", SUITE_SEED);

// ------------------------------------------------------------- helpers

function snapshotEnvelope(seq: number, day: number): SnapshotEnvelope {
  return {
    kind: "snapshot",
    seq,
    snapshot: {
      version: 1,
      day,
      tables: {
        countries: [
          { id: 1, fields: { stability: 50 } },
          { id: 2, fields: { stability: 60 } },
        ],
      },
    },
  };
}

function deltaEnvelope(seq: number, day: number): DeltaEnvelope {
  return {
    kind: "delta",
    seq,
    delta: {
      version: 1,
      day,
      ops: [{ op: "patch", table: "countries", patches: [{ id: 1, fields: { stability: 55 } }] }],
    },
  };
}

interface SpyChannel {
  messages: SnapshotRequestMessage[];
  postMessage(message: unknown): void;
}

function spyChannel(): SpyChannel {
  return {
    messages: [],
    postMessage(message: unknown) {
      this.messages.push(message as SnapshotRequestMessage);
    },
  };
}

/** Catch a typed refusal and return its code (the wave-19 assertion pattern). */
function refusalOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    if (error instanceof Error && "code" in error) return (error as { code: string }).code;
    throw error;
  }
  throw new Error("expected a typed refusal");
}

// ------------------------------------------------------------- the suite

describe("TC-0458 — the resync controller (WBS-038045)", () => {
  it("case 1 — injected sequence gaps trigger resync in 100 of 100 seeded tests", () => {
    const prng = createSeededPrng(SUITE_SEED);
    let triggered = 0;
    for (let run = 0; run < 100; run += 1) {
      const store = createViewModelStore();
      const channel = spyChannel();
      const controller = createResyncController(store, channel);
      // seed + one healthy delta at a seeded day
      const day = prng.int(1000);
      store.getState().applySnapshot(snapshotEnvelope(1, day));
      store.getState().applyDelta(deltaEnvelope(2, day + 1));
      expect(controller.getStaleness().stale).toBe(false);
      // inject the gap: seq 4 jumps over 3
      expect(refusalOf(() => store.getState().applyDelta(deltaEnvelope(4, day + 2)))).toBe("UIX-VM-SEQ-GAP");
      const status = controller.getStaleness();
      expect(status.stale).toBe(true);
      expect(status.reason).toBe("seq-gap");
      expect(status.lastSeq).toBe(2);
      expect(channel.messages.length).toBe(1); // EXACTLY ONE request
      expect(channel.messages[0]).toEqual({
        kind: "snapshot-request",
        reason: "seq-gap",
        lastSeq: 2,
      });
      // a second gap while the episode is open sends NOTHING (the store
      // refuses every delta until the snapshot arrives)
      expect(refusalOf(() => store.getState().applyDelta(deltaEnvelope(7, day + 3)))).toBe("UIX-VM-SEQ-GAP");
      expect(channel.messages.length).toBe(1);
      triggered += 1;
    }
    expect(triggered).toBe(100);
  });

  it("case 2 — the stale indicator is visible during 100% of the resync windows", () => {
    const prng = createSeededPrng(SUITE_SEED);
    for (let run = 0; run < 100; run += 1) {
      const store = createViewModelStore();
      const channel = spyChannel();
      const controller = createResyncController(store, channel);
      const day = prng.int(1000);
      store.getState().applySnapshot(snapshotEnvelope(1, day));
      store.getState().applyDelta(deltaEnvelope(2, day + 1));
      // sample 1: immediately after the trigger
      expect(() => store.getState().applyDelta(deltaEnvelope(5, day + 2))).toThrowError();
      expect(controller.getStaleness().stale).toBe(true); // visible
      // sample 2: after the request has been sent
      expect(channel.messages.length).toBe(1);
      expect(controller.getStaleness().stale).toBe(true); // still visible
      // sample 3: right before the fresh snapshot applies
      expect(controller.getStaleness().stale).toBe(true);
      // the recovery: the fresh snapshot (seq 5 > 2) closes the window
      store.getState().applySnapshot(snapshotEnvelope(5, day + 2));
      expect(controller.getStaleness().stale).toBe(false); // 0 stale panels
      expect(controller.getStaleness().reason).toBeNull();
    }
  });

  it("case 3 — the Worker restart: store reset + its own request; a restart supersedes an open gap episode", () => {
    const store = createViewModelStore();
    const channel = spyChannel();
    const controller = createResyncController(store, channel);
    store.getState().applySnapshot(snapshotEnvelope(1, 100));
    store.getState().applyDelta(deltaEnvelope(2, 101));

    // a restart while current: reset + one request with the restart reason
    controller.onWorkerRestart();
    expect(store.getState().seeded).toBe(false); // the lineage is broken
    expect(controller.getStaleness().stale).toBe(true);
    expect(controller.getStaleness().reason).toBe("worker-restart");
    expect(channel.messages).toEqual([
      { kind: "snapshot-request", reason: "worker-restart", lastSeq: 2 },
    ]);
    // the fresh Worker's snapshot starts over at seq 1 — it must be
    // accepted (the reset is what makes this possible)
    store.getState().applySnapshot(snapshotEnvelope(1, 1));
    expect(controller.getStaleness().stale).toBe(false);

    // a restart DURING an open seq-gap episode supersedes it: the store
    // resets and a REPLACEMENT request goes out (one per incarnation)
    store.getState().applyDelta(deltaEnvelope(2, 2));
    expect(refusalOf(() => store.getState().applyDelta(deltaEnvelope(4, 3)))).toBe("UIX-VM-SEQ-GAP");
    expect(channel.messages.length).toBe(2);
    controller.onWorkerRestart();
    expect(channel.messages.length).toBe(3);
    expect(channel.messages[2]).toEqual({
      kind: "snapshot-request",
      reason: "worker-restart",
      lastSeq: 2,
    });
    expect(controller.getStaleness().reason).toBe("worker-restart");
    // a restart signal per Worker incarnation: a second signal sends again
    controller.onWorkerRestart();
    expect(channel.messages.length).toBe(4);
    // recovery still works
    store.getState().applySnapshot(snapshotEnvelope(1, 1));
    expect(controller.getStaleness().stale).toBe(false);
    expect(controller.getStaleness().requestsSent).toBe(4);
  });

  it("case 4 — the status records are frozen and the subscription fires on change", () => {
    const store = createViewModelStore();
    const channel = spyChannel();
    const controller = createResyncController(store, channel);
    const seen: boolean[] = [];
    controller.subscribe((status) => seen.push(status.stale));
    store.getState().applySnapshot(snapshotEnvelope(1, 10));
    expect(() => store.getState().applyDelta(deltaEnvelope(3, 11))).toThrowError();
    store.getState().applySnapshot(snapshotEnvelope(3, 11));
    expect(seen).toEqual([true, false]);
    expect(Object.isFrozen(controller.getStaleness())).toBe(true);
    controller.destroy();
  });

  it("case 5 — the typed wiring refusals", () => {
    expect(() => createResyncController(null as never, spyChannel())).toThrowError(ResyncRefusal);
    try {
      createResyncController(null as never, spyChannel());
    } catch (error) {
      expect((error as ResyncRefusal).code).toBe("UIX-RS-STORE");
    }
    expect(() => createResyncController(createViewModelStore(), {} as never)).toThrowError(ResyncRefusal);
    expect(refusalOf(() => createResyncController(createViewModelStore(), {} as never))).toBe("UIX-RS-CHANNEL");
  });

  it("case 6 — the indicator label keys exist in the English base catalogue", () => {
    const catalogue = EN_CATALOG as Record<string, string>;
    for (const key of RESYNC_LABEL_KEYS) {
      expect(EN_CATALOG_KEYS).toContain(key);
      expect(catalogue[key]?.length ?? 0).toBeGreaterThan(0);
    }
  });
});
