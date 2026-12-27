/**
 * @tst-id TC-0063
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-035017
 * @tst-wbs WBS-035017
 * @tst-owner KNW
 * @tst-status active
 *
 * Knowledge record serialization round trip through the SAV contract
 * (WBS-035017 acceptance):
 *  - 500 generated records register as the REAL "KNW/records" domain
 *    chunk (SaveRegistry + container), pack, read back and rebuild —
 *    identical output in 100% of cases: ids, keys and all 5 record
 *    fields (0 dropped fields — the source class + ref round-trip too);
 *  - two saves of the same state are byte-identical files;
 *  - registerKnowledgeChunk's reconstruct replaces the LIVE store in
 *    place (the sink contract — only after full verification);
 *  - a corrupted payload rejects at the boundary (typed, never a partial
 *    application), and layout drift rejects on load.
 */
import { describe, expect, it } from "vitest";
import { createSeededPrng } from "@farmandeh/test-utils";
import { SaveRegistry } from "../src/save/registry.ts";
import { packSaveContainer, readSaveContainer } from "../src/save/container.ts";
import { saveRegistryResolver } from "../src/save/index.ts";
import {
  KNW_RECORDS_CHUNK_ID,
  KNW_RECORDS_SCHEMA_VERSION,
  knowledgeChunkPayload,
  rebuildKnowledgeStore,
  registerKnowledgeChunk,
} from "../src/save/domains/knw.ts";
import { KnowledgeStore } from "../src/knowledge/store.ts";
import { KNOWLEDGE_SOURCE_CLASSES } from "../src/knowledge/records.ts";
import type { KnowledgeRecord } from "../src/knowledge/records.ts";

const DAY = 100;

function buildSeededStore(count: number, seed: number): KnowledgeStore {
  const rng = createSeededPrng(seed);
  const store = new KnowledgeStore(8);
  for (let i = 0; i < count; i++) {
    const observerId = 1 + rng.int(20);
    let subjectId = 1 + rng.int(20);
    if (subjectId === observerId) subjectId = ((subjectId + 1) % 20) + 1;
    const estimate = Math.round(rng.next() * 500_000);
    const half = Math.round(rng.next() * estimate) + 1;
    const record: KnowledgeRecord = {
      estimate,
      confidence: [estimate - half, estimate + half],
      timestamp: rng.int(DAY + 1),
      source: {
        kind: KNOWLEDGE_SOURCE_CLASSES[rng.int(KNOWLEDGE_SOURCE_CLASSES.length)] as never,
        ref: rng.int(100_000),
      },
      delay: rng.int(365),
    };
    store.addRecord(observerId, subjectId, rng.int(30), record, DAY);
  }
  return store;
}

/** Full row-by-row equality: ids, keys and all 5 fields. */
function storesEqual(a: KnowledgeStore, b: KnowledgeStore): boolean {
  const idsA = Array.from(a.liveIds());
  const idsB = Array.from(b.liveIds());
  if (idsA.length !== idsB.length) return false;
  for (let i = 0; i < idsA.length; i++) {
    if (idsA[i] !== idsB[i]) return false;
    const rowA = a.rowAt(idsA[i] as number);
    const rowB = b.rowAt(idsB[i] as number);
    if (rowA === undefined || rowB === undefined) return false;
    if (rowA.observerId !== rowB.observerId || rowA.subjectId !== rowB.subjectId || rowA.topicCode !== rowB.topicCode) {
      return false;
    }
    const ra = rowA.record;
    const rb = rowB.record;
    if (
      ra.estimate !== rb.estimate ||
      ra.confidence[0] !== rb.confidence[0] ||
      ra.confidence[1] !== rb.confidence[1] ||
      ra.timestamp !== rb.timestamp ||
      ra.source.kind !== rb.source.kind ||
      ra.source.ref !== rb.source.ref ||
      ra.delay !== rb.delay
    ) {
      return false;
    }
  }
  return a.nextRecordId === b.nextRecordId;
}

function packKnw(store: KnowledgeStore, registry: SaveRegistry): Uint8Array {
  const numericId = registry.get(KNW_RECORDS_CHUNK_ID)!.numericId;
  return packSaveContainer(
    [
      {
        chunkId: numericId,
        domainCode: "KNW",
        schemaVersion: KNW_RECORDS_SCHEMA_VERSION,
        payload: knowledgeChunkPayload(store),
      },
    ],
    {
      buildId: "test-build",
      header: {
        scenarioId: 1,
        scenarioVersion: 1,
        seed: 0x5eed_c0ffeen,
        saveDay: DAY,
        calendar: { year: 1405, month: 10, day: 7 },
        stateHash: 0x1234_5678_9abc_def0n,
        flags: 0,
      },
    },
  );
}

describe("TC-0063 knowledge SAV round trip (WBS-035017)", () => {
  it("round-trips 500 generated records through the real container — identical, 0 dropped fields", () => {
    const store = buildSeededStore(500, 20261228);
    expect(store.liveCount).toBe(500);
    const registry = new SaveRegistry();
    registerKnowledgeChunk(registry, { store, currentDay: () => DAY });

    const file = packKnw(store, registry);
    const loaded = readSaveContainer(file, { resolveChunk: saveRegistryResolver(registry) });
    expect(loaded.chunks.length).toBe(1);
    expect(loaded.chunks[0]!.domainCode).toBe("KNW");

    const rebuilt = rebuildKnowledgeStore(loaded.chunks[0]!.payload, DAY);
    expect(rebuilt.liveCount).toBe(500);
    expect(storesEqual(store, rebuilt), "all 500 records identical incl. ids, keys and 5 fields").toBe(true);
    // every individual field survived for a spot row (0 dropped fields)
    const firstId = (Array.from(store.liveIds())[0] as number);
    const ra = store.rowAt(firstId)!.record;
    const rb = rebuilt.rowAt(firstId)!.record;
    expect(rb.source.kind).toBe(ra.source.kind);
    expect(rb.source.ref).toBe(ra.source.ref);
    expect(rb.delay).toBe(ra.delay);
  });

  it("two saves of the same state are byte-identical files", () => {
    const store = buildSeededStore(200, 987654);
    const registry = new SaveRegistry();
    registerKnowledgeChunk(registry, { store, currentDay: () => DAY });
    const file1 = packKnw(store, registry);
    const file2 = packKnw(store, registry);
    expect(file1.length).toBe(file2.length);
    expect(Buffer.compare(Buffer.from(file1), Buffer.from(file2))).toBe(0);
  });

  it("registerKnowledgeChunk.reconstruct replaces the LIVE store in place", () => {
    const live = buildSeededStore(120, 424242);
    const registry = new SaveRegistry();
    const registration = registerKnowledgeChunk(registry, { store: live, currentDay: () => DAY });
    expect(registration.numericId).toBe(1);
    // serialize the live store through the registration's own callback
    const payload = registry.get(KNW_RECORDS_CHUNK_ID)!.serialize();
    // mutate the live store, then reconstruct from the verified payload
    live.clearAll();
    expect(live.liveCount).toBe(0);
    registry.get(KNW_RECORDS_CHUNK_ID)!.reconstruct(payload);
    expect(live.liveCount).toBe(120);
    const fresh = rebuildKnowledgeStore(payload, DAY);
    expect(storesEqual(live, fresh), "the reconstructed live store equals a fresh rebuild").toBe(true);
  });

  it("rejects corrupted payloads and layout drift at the boundary (typed, no partial application)", () => {
    const store = buildSeededStore(50, 777);
    const payload = knowledgeChunkPayload(store);
    // semantic corruption: the LAST column value is the last record's delay
    // (int32 LE) — setting its sign byte makes the delay negative, which
    // the reconstruct-time revalidation must reject (never a partial apply)
    const flipped = payload.slice();
    flipped[flipped.length - 1] = (flipped[flipped.length - 1] as number) | 0x80;
    expect(() => rebuildKnowledgeStore(flipped, DAY)).toThrowError(/KNW-DELAY-NEGATIVE/);
    // wrong domain version stamp
    const badStamp = payload.slice();
    new DataView(badStamp.buffer, badStamp.byteOffset, badStamp.byteLength).setUint32(0, 99, true);
    expect(() => rebuildKnowledgeStore(badStamp, DAY)).toThrowError(/ERR_CHUNK_STAMP/);
    // truncated payload (framing corruption)
    expect(() => rebuildKnowledgeStore(payload.subarray(0, 10), DAY)).toThrowError(/ERR_/);
    expect(() => rebuildKnowledgeStore(payload.subarray(0, payload.length - 3), DAY)).toThrowError(/ERR_/);
    // the untouched payload rebuilds cleanly
    const rebuilt = rebuildKnowledgeStore(payload, DAY);
    expect(rebuilt.liveCount).toBe(50);
  });

  it("round-trips an EMPTY store (the fresh-campaign edge)", () => {
    const empty = new KnowledgeStore();
    const registry = new SaveRegistry();
    registerKnowledgeChunk(registry, { store: empty, currentDay: () => DAY });
    const payload = knowledgeChunkPayload(empty);
    expect(empty.liveCount).toBe(0);
    const rebuilt = rebuildKnowledgeStore(payload, DAY);
    expect(rebuilt.liveCount).toBe(0);
    expect(rebuilt.nextRecordId).toBe(0);
    // and a record added AFTER the empty round-trip starts at id 0
    rebuilt.addRecord(1, 2, 3, {
      estimate: 10,
      confidence: [8, 12],
      timestamp: DAY,
      source: { kind: "market", ref: 1 },
      delay: 0,
    }, DAY);
    expect(rebuilt.nextRecordId).toBe(1);
  });

  it("keeps the chunk contract fields of the registry (6 mandatory + appendix)", () => {
    const store = buildSeededStore(1, 1);
    const registry = new SaveRegistry();
    const { numericId } = registerKnowledgeChunk(registry, { store, currentDay: () => DAY });
    const chunk = registry.get(KNW_RECORDS_CHUNK_ID)!;
    expect(numericId).toBe(chunk.numericId);
    expect(chunk.domainCode).toBe("KNW");
    expect(chunk.owner).toBe("KNW/knowledge/records");
    expect(chunk.schemaVersion).toBe(KNW_RECORDS_SCHEMA_VERSION);
    expect(chunk.checksumScope).toBe("uncompressed-payload");
    expect(typeof chunk.migrate).toBe("function");
    expect(typeof chunk.serialize).toBe("function");
    expect(typeof chunk.reconstruct).toBe("function");
    expect(chunk.soaLayout!.length).toBe(10);
    // duplicate registration rejects (fail-fast, even from the same domain)
    expect(() => registerKnowledgeChunk(registry, { store, currentDay: () => DAY })).toThrowError(
      /ERR_DUPLICATE_CHUNK_ID/,
    );
  });
});
