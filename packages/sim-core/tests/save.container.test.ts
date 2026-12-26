/**
 * @tst-id TC-0052
 * @tst-layer integration
 * @tst-class C-INT
 * @tst-evidence UT,IT
 * @tst-requirement WBS-004015
 * @tst-wbs WBS-004015, WBS-004018
 * @tst-owner SAV
 * @tst-status active
 *
 * The SAV binary container end to end (WBS-004015 anchor + WBS-004018
 * integrity checksums):
 *  - pack -> read round trip with a REAL deflate-6 codec: identical
 *    chunks, header fields, byte-stable repack (two saves of the same
 *    state are identical files);
 *  - INTEGRITY (WBS-004018): a single-bit flip at EACH of 1000 seeded
 *    byte positions across header, chunk table AND payloads is detected
 *    in 1000 of 1000 cases, and the reported chunk id matches the
 *    damaged chunk (first failing chunk, named in the error);
 *  - the registry resolver cross-check catches a flipped domainCode and
 *    rejects unknown numeric ids (ERR_CHUNK_DOMAIN);
 *  - forward incompatibility: a future formatVersion refuses
 *    (ERR_FUTURE_VERSION); an older-than-chain file refuses
 *    (ERR_SAVE_TOO_OLD); a codec mismatch refuses
 *    (ERR_UNSUPPORTED_COMPRESSION);
 *  - duplicate numeric ids and payload stamps that disagree with the
 *    declared schemaVersion refuse at pack time.
 */
import { describe, expect, it } from "vitest";
import { deflateSync, inflateSync } from "node:zlib";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";
import {
  packSaveContainer,
  readSaveContainer,
} from "../src/save/container.ts";
import type { SaveChunkInput, SaveChunkResolver } from "../src/save/container.ts";
import { COMPRESSION_DEFLATE } from "../src/save/compression.ts";
import type { SaveCodec } from "../src/save/compression.ts";
import { SAVE_FORMAT_VERSION, SAVE_HEADER_SIZE } from "../src/save/header.ts";
import { CHUNK_ROW_SIZE } from "../src/save/chunkTable.ts";
import { serializeSoaChunk } from "../src/save/soa.ts";
import { checksum32 } from "../src/save/checksum.ts";
import { SYSTEM_CODES } from "../src/kernel/schema.ts";

const SEED = deriveSeed(20261226, "TC-0052-save-container");

/** The spike-recorded deflate-6 codec (host injection). */
const deflate6: SaveCodec = {
  method: COMPRESSION_DEFLATE,
  compress: (raw) => deflateSync(raw, { level: 6 }),
  decompress: (stored) => inflateSync(stored),
};

/** Stamp a u32 LE schemaVersion onto a payload (the chunk contract). */
function stamped(schemaVersion: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + body.length);
  new DataView(out.buffer).setUint32(0, schemaVersion, true);
  out.set(body, 4);
  return out;
}

/** A small world: 5 chunks across 3 domains, one derived, one tiny. */
function buildChunks(rnd: ReturnType<typeof createSeededPrng>): SaveChunkInput[] {
  const mk = (n: number): Uint8Array => {
    const values = new Float64Array(n);
    for (let j = 0; j < n; j++) values[j] = Math.floor(rnd.next() * 100_000) / 100;
    return new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
  };
  const soaPayload = serializeSoaChunk({
    columns: [
      { name: "population", kind: "float64" },
      { name: "unrest", kind: "float64" },
    ],
    ids: [1, 2, 3, 4],
    values: [Float64Array.from([1200.5, 3400, Number.NaN, 90.25]), Float64Array.from([0.1, -0, 0.3, 0.4])],
  });
  return [
    // every chunk declares the checksum scope its domain registered — the
    // packer and the reader must agree on it via the same registry entry
    { chunkId: 3, domainCode: "POP", schemaVersion: 1, checksumScope: "compressed-payload" as const, payload: soaPayload },
    { chunkId: 1, domainCode: "KRN", schemaVersion: 1, checksumScope: "compressed-payload" as const, payload: stamped(1, mk(120)) },
    { chunkId: 2, domainCode: "KRN", schemaVersion: 2, checksumScope: "compressed-payload" as const, payload: stamped(2, mk(80)) },
    { chunkId: 5, domainCode: "TER", schemaVersion: 1, derived: true, checksumScope: "compressed-payload" as const, payload: stamped(1, mk(30)) },
    { chunkId: 4, domainCode: "SAV", schemaVersion: 1, checksumScope: "compressed-payload" as const, payload: stamped(1, new Uint8Array(0)) },
  ];
}

/** The registry-shaped resolver of the load path.
 *
 * The compressible chunks register the COMPRESSED-PAYLOAD checksum scope
 * (a legal SAV#registry field-6 choice): the checksum then covers the very
 * bytes in the file, so single-bit damage to a compressed chunk —
 * including deflate's final-byte padding bits, which decompress
 * identically and are invisible to the uncompressed scope — is detected.
 */
const RESOLVER: SaveChunkResolver = (numericId) => {
  const table: Record<number, { domainCode: string; checksumScope: "uncompressed-payload" | "compressed-payload"; derived?: boolean }> = {
    1: { domainCode: "KRN", checksumScope: "compressed-payload", derived: false },
    2: { domainCode: "KRN", checksumScope: "compressed-payload", derived: false },
    3: { domainCode: "POP", checksumScope: "compressed-payload", derived: false },
    4: { domainCode: "SAV", checksumScope: "compressed-payload", derived: false },
    5: { domainCode: "TER", checksumScope: "compressed-payload", derived: true },
  };
  return table[numericId];
};

function packOptions() {
  return {
    buildId: "farmandeh-p04-wave6",
    header: {
      scenarioId: 3,
      scenarioVersion: 1,
      seed: 0xfeed_face_cafe_baben,
      saveDay: 35,
      calendar: { year: 2026, month: 12, day: 27 },
      stateHash: 0x1234_5678_9abc_def0n,
      flags: 0,
    },
    codec: deflate6,
  };
}

describe("TC-0052 SAV container end to end (WBS-004015 + WBS-004018)", () => {
  it("pack -> read round trips every chunk, header field and payload byte", () => {
    const rnd = createSeededPrng(SEED);
    const chunks = buildChunks(rnd);
    const file = packSaveContainer(chunks, packOptions());
    const loaded = readSaveContainer(file, { codec: deflate6, resolveChunk: RESOLVER });

    expect(loaded.header.formatVersion).toBe(SAVE_FORMAT_VERSION);
    expect(loaded.header.saveDay).toBe(35);
    expect(loaded.header.stateHash).toBe(0x1234_5678_9abc_def0n);
    expect(loaded.header.compression).toBe(COMPRESSION_DEFLATE);
    expect(loaded.chunks).toHaveLength(5);
    // table order: ascending (domainCode index, chunkId) — KRN=1, SAV=3,
    // TER=12, POP=13 in SYSTEM_CODES
    expect(loaded.chunks.map((c) => `${c.domainCode}/${c.row.chunkId}`)).toEqual([
      "KRN/1",
      "KRN/2",
      "SAV/4",
      "TER/5",
      "POP/3",
    ]);
    for (const chunk of loaded.chunks) {
      const source = chunks.find((c) => c.chunkId === chunk.row.chunkId);
      expect(source).toBeDefined();
      expect(chunk.payload).toEqual(source?.payload);
    }
  });

  it("is byte-stable: two packs of the same state produce identical files", () => {
    const rnd = createSeededPrng(SEED);
    const chunks = buildChunks(rnd);
    const a = packSaveContainer(chunks, packOptions());
    const b = packSaveContainer(buildChunks(createSeededPrng(SEED)), packOptions()); // same seed -> same world
    expect(a).toEqual(b);
    // and the deterministic sort holds regardless of input order
    const shuffled = [chunks[3], chunks[1], chunks[4], chunks[0], chunks[2]] as SaveChunkInput[];
    expect(packSaveContainer(shuffled, packOptions())).toEqual(a);
  });

  it("detects a single-bit flip at each of 1000 seeded positions (1000/1000, chunk id reported)", () => {
    const rnd = createSeededPrng(SEED);
    const chunks = buildChunks(rnd);
    const file = packSaveContainer(chunks, packOptions());

    // map every byte position to the chunk it damages (header/table -> none)
    const tableStart = SAVE_HEADER_SIZE;
    const chunkCount = 5;
    const payloadStart = tableStart + chunkCount * CHUNK_ROW_SIZE;
    // reconstruct the row order to know which chunk each payload byte belongs to
    const sorted = [...chunks].sort(
      (a, b) => ((SYSTEM_CODES as readonly string[]).indexOf(a.domainCode) - (SYSTEM_CODES as readonly string[]).indexOf(b.domainCode)) || (a.chunkId - b.chunkId),
    );
    const spans: { chunkId: number; start: number; end: number }[] = [];
    let cursor = payloadStart;
    for (const chunk of sorted) {
      // the packed size is either the raw length (stored) or the deflated
      // length — recompute via the same codec decision
      const deflated = deflateSync(chunk.payload, { level: 6 });
      const stored = deflated.length < chunk.payload.length ? deflated : chunk.payload;
      spans.push({ chunkId: chunk.chunkId, start: cursor, end: cursor + stored.length });
      cursor += stored.length;
    }
    expect(cursor).toBe(file.length); // the span map matches the layout

    let detected = 0;
    let payloadFlips = 0;
    let positions = 0;
    while (positions < 1000) {
      const pos = rnd.int(file.length);
      positions += 1;
      const flipped = file.slice();
      flipped[pos] = (flipped[pos] as number) ^ (1 << rnd.int(8));
      let threw: Error | undefined;
      try {
        readSaveContainer(flipped, { codec: deflate6, resolveChunk: RESOLVER });
      } catch (e) {
        threw = e as Error;
      }
      if (threw === undefined) {
        // a set-bit XOR can never reproduce the original byte — an
        // undetected flip is a hole in the integrity net
        throw new Error(`UNDETECTED corruption: bit flip at byte ${pos} loaded cleanly`);
      }
      detected += 1;
      const span = spans.find((s) => pos >= s.start && pos < s.end);
      if (span !== undefined) {
        payloadFlips += 1;
        // STRICT attribution: the named error must carry the damaged
        // chunk's numeric id (first failing chunk — WBS-004018)
        if (!threw.message.includes(`chunk ${span.chunkId}`)) {
          throw new Error(
            `flip at byte ${pos} (chunk ${span.chunkId} payload) reported the wrong chunk: ${threw.message}`,
          );
        }
      }
    }
    expect(detected).toBe(1000);
    // the sweep genuinely covered the payload area (not only header/table)
    expect(payloadFlips).toBeGreaterThan(100);
  });

  it("reports the FIRST failing chunk when several payloads are damaged", () => {
    const rnd = createSeededPrng(SEED);
    const chunks = buildChunks(rnd);
    const file = packSaveContainer(chunks, packOptions());
    // damage two payload areas: the first (KRN/1) and the last (TER/5)
    const payloadStart = SAVE_HEADER_SIZE + 5 * CHUNK_ROW_SIZE;
    const spanOf = (chunkId: number): { start: number; len: number } => {
      const sorted = [...chunks].sort(
        (a, b) => ((SYSTEM_CODES as readonly string[]).indexOf(a.domainCode) - (SYSTEM_CODES as readonly string[]).indexOf(b.domainCode)) || (a.chunkId - b.chunkId),
      );
      let cursor = payloadStart;
      for (const chunk of sorted) {
        const deflated = deflateSync(chunk.payload, { level: 6 });
        const stored = deflated.length < chunk.payload.length ? deflated : chunk.payload;
        if (chunk.chunkId === chunkId) return { start: cursor, len: stored.length };
        cursor += stored.length;
      }
      throw new Error("unknown chunk");
    };
    const firstSpan = spanOf(1);
    const lastSpan = spanOf(5);
    const damaged = file.slice();
    damaged[lastSpan.start + 2] = (damaged[lastSpan.start + 2] as number) ^ 0xff;
    damaged[firstSpan.start + 10] = (damaged[firstSpan.start + 10] as number) ^ 0xff;
    // the reader stops at the FIRST damaged chunk in table order (chunk 1);
    // the named error carries its id whichever integrity layer fires
    expect(() => readSaveContainer(damaged, { codec: deflate6, resolveChunk: RESOLVER })).toThrowError(
      /ERR_(CHUNK_CHECKSUM|DECOMPRESS|CHUNK_STAMP): chunk 1\b/,
    );
  });

  it("catches a flipped domainCode and unknown numeric ids via the resolver (ERR_CHUNK_DOMAIN)", () => {
    const rnd = createSeededPrng(SEED);
    const chunks = buildChunks(rnd);
    const file = packSaveContainer(chunks, packOptions());

    // flip a table domainCode of the LAST row (POP/3, domain 13 -> WAR 32):
    // 32 keeps the ascending domain order (1,1,3,12,32), so only the
    // RESOLVER can catch the routing lie — the registry is the authority
    const lastRow = SAVE_HEADER_SIZE + 4 * CHUNK_ROW_SIZE;
    const flipped = file.slice();
    new DataView(flipped.buffer, flipped.byteOffset, flipped.byteLength).setUint16(lastRow + 4, (SYSTEM_CODES as readonly string[]).indexOf("WAR"), true);
    // the row's payloadChecksum still verifies (payload untouched) — the
    // RESOLVER is what catches the routing lie
    expect(() => readSaveContainer(flipped, { codec: deflate6, resolveChunk: RESOLVER })).toThrowError(
      /ERR_CHUNK_DOMAIN.*chunk 3.*says domain WAR.*allocated it to POP/,
    );

    // unknown numeric id: rewrite the resolver to a map without id 5
    const partial: SaveChunkResolver = (numericId) =>
      numericId === 5 ? undefined : RESOLVER(numericId);
    expect(() => readSaveContainer(file, { codec: deflate6, resolveChunk: partial })).toThrowError(
      /ERR_CHUNK_DOMAIN.*chunk 5.*not registered/,
    );
  });

  it("refuses future versions, pre-chain versions and codec mismatches", () => {
    const rnd = createSeededPrng(SEED);
    const chunks = buildChunks(rnd);
    const file = packSaveContainer(chunks, packOptions());

    // future formatVersion (re-checksummed so the version rule fires)
    const future = file.slice();
    const dv = new DataView(future.buffer, future.byteOffset, future.byteLength);
    dv.setUint32(8, SAVE_FORMAT_VERSION + 1, true);
    dv.setUint32(92, checksum32(future.subarray(0, 92)), true);
    expect(() => readSaveContainer(future, { codec: deflate6 })).toThrowError(/ERR_FUTURE_VERSION/);

    // older than the chain start (v0 cannot exist via the writer — craft it)
    const older = file.slice();
    const dvOld = new DataView(older.buffer, older.byteOffset, older.byteLength);
    dvOld.setUint32(8, SAVE_FORMAT_VERSION - 1, true);
    dvOld.setUint32(92, checksum32(older.subarray(0, 92)), true);
    // the writer refuses to emit formatVersion 0; the reader rejects the
    // structurally invalid version with a named error (never a guess)
    expect(() => readSaveContainer(older, { codec: deflate6 })).toThrowError(/ERR_HEADER_FIELD/);

    // a supported-version read of a genuinely older file refuses with
    // ERR_SAVE_TOO_OLD: version 1 is the chain start, so simulate by
    // claiming the build supports version 2
    expect(() => readSaveContainer(file, { supportedFormatVersion: 2, codec: deflate6 })).toThrowError(
      /ERR_SAVE_TOO_OLD/,
    );

    // codec mismatch: header says deflate but the reader has no codec
    expect(() => readSaveContainer(file, {})).toThrowError(/ERR_UNSUPPORTED_COMPRESSION/);
  });

  it("refuses duplicate ids and stamp disagreements at pack time", () => {
    const rnd = createSeededPrng(SEED);
    const chunks = buildChunks(rnd);
    const duplicate = [...chunks, { ...((chunks[0] as SaveChunkInput)), payload: stamped(1, new Uint8Array(8)) }];
    expect(() => packSaveContainer(duplicate, packOptions())).toThrowError(/ERR_DUPLICATE_CHUNK_ID/);

    const wrongStamp = chunks.map((c) =>
      c.chunkId === 1 ? { ...c, schemaVersion: 7, payload: stamped(1, c.payload.subarray(4)) } : c,
    );
    expect(() => packSaveContainer(wrongStamp, packOptions())).toThrowError(/ERR_CHUNK_STAMP/);
  });

  it("round trips a raw (codec-less) save with every chunk stored", () => {
    const rnd = createSeededPrng(SEED);
    const chunks = buildChunks(rnd);
    const file = packSaveContainer(chunks, { ...packOptions(), codec: null });
    const loaded = readSaveContainer(file, { codec: null, resolveChunk: RESOLVER });
    expect(loaded.header.compression).toBe(0);
    expect(loaded.chunks).toHaveLength(5);
    for (const chunk of loaded.chunks) {
      expect(chunk.row.flags & 2).toBe(2); // CHUNK_FLAG_STORED on every chunk
      const source = chunks.find((c) => c.chunkId === chunk.row.chunkId);
      expect(chunk.payload).toEqual(source?.payload);
    }
  });

  it("catches a flipped derived flag via the resolver (ERR_CHUNK_FLAGS)", () => {
    const rnd = createSeededPrng(SEED);
    const chunks = buildChunks(rnd);
    const file = packSaveContainer(chunks, packOptions());
    // flip the DERIVED bit (bit 0 of flags) of the TER/5 row — order and
    // framing stay valid, the registry cross-check is what catches it
    const terRow = SAVE_HEADER_SIZE + 3 * CHUNK_ROW_SIZE; // table order KRN/1, KRN/2, SAV/4, TER/5, POP/3
    const flipped = file.slice();
    const view = new DataView(flipped.buffer, flipped.byteOffset, flipped.byteLength);
    view.setUint32(terRow + 10, view.getUint32(terRow + 10, true) ^ 1, true);
    expect(() => readSaveContainer(flipped, { codec: deflate6, resolveChunk: RESOLVER })).toThrowError(
      /ERR_CHUNK_FLAGS.*chunk 5.*derived=false.*registered derived=true/,
    );
  });
});
