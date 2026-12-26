/**
 * @tst-id TC-0051
 * @tst-layer unit
 * @tst-class C-UNIT
 * @tst-evidence UT
 * @tst-requirement WBS-004017
 * @tst-wbs WBS-004017
 * @tst-owner SAV
 * @tst-status active
 *
 * Per-chunk compression with the SPIKE-RECORDED method and the
 * stored-uncompressed flag (WBS-004017 acceptance):
 *  - 500 random chunk payloads compress and decompress to IDENTICAL
 *    bytes in 500 of 500 cases (lossless — float64 payload bytes are
 *    never altered);
 *  - stored-flag chunks are read WITHOUT decompression in 100% of cases
 *    (the codec is provably never called on the stored path);
 *  - the method is the spike-recorded one — deflate (zlib wrapper) level
 *    6 — injected by the host; the module never re-decides the method;
 *  - payloads that do not shrink (random data, empty payloads) are
 *    stored uncompressed instead of growing the file;
 *  - a decompressed size that contradicts the row refuses
 *    (ERR_CHUNK_SIZE), and a compressed chunk without a codec refuses
 *    (ERR_UNSUPPORTED_COMPRESSION).
 */
import { describe, expect, it } from "vitest";
import { deflateSync, inflateSync } from "node:zlib";
import { createSeededPrng, deriveSeed } from "@farmandeh/test-utils";
import {
  COMPRESSION_DEFLATE,
  COMPRESSION_RAW,
  compressChunkPayload,
  decompressChunkPayload,
} from "../src/save/compression.ts";
import type { SaveCodec } from "../src/save/compression.ts";

const SEED = deriveSeed(20261226, "TC-0051-save-compression");

/**
 * The spike-recorded codec (SAV#spike-result / ADR-0006): deflate-6 in a
 * zlib wrapper, exactly as packages/tools/perf/save-spike.ts measured it
 * (deflateSync(raw, { level: 6 }) / inflateSync). Tests run under Node,
 * so node:zlib is the honest host injection; sim-core itself stays
 * platform-pure and only sees the SaveCodec contract.
 */
const deflate6Codec: SaveCodec = {
  method: COMPRESSION_DEFLATE,
  compress: (raw) => deflateSync(raw, { level: 6 }),
  decompress: (stored) => inflateSync(stored),
};

/** A codec that FAILS the test if the stored path ever calls it. */
function tripwireCodec(): SaveCodec {
  return {
    method: COMPRESSION_DEFLATE,
    compress: (raw) => deflateSync(raw, { level: 6 }),
    decompress: () => {
      throw new Error("tripwire: decompress was called on a STORED chunk — the stored path must not decompress");
    },
  };
}

/** Random bytes (uniform — incompressible by deflate). */
function randomBytes(rnd: ReturnType<typeof createSeededPrng>, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = rnd.int(256);
  return out;
}

/** Structured bytes (compressible: a province-like float64 column). */
function columnBytes(rnd: ReturnType<typeof createSeededPrng>, rows: number): Uint8Array {
  const values = new Float64Array(rows);
  for (let j = 0; j < rows; j++) values[j] = Math.floor(rnd.next() * 100_000) / 100;
  return new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
}

describe("TC-0051 chunk compression, spike-recorded method (WBS-004017)", () => {
  it("compresses and decompresses 500 random payloads to identical bytes (500/500)", () => {
    const rnd = createSeededPrng(SEED);
    for (let i = 0; i < 500; i++) {
      const payload = i % 2 === 0 ? columnBytes(rnd, 40 + rnd.int(200)) : randomBytes(rnd, 30 + rnd.int(150));
      const compressed = compressChunkPayload(deflate6Codec, payload);
      const restored = decompressChunkPayload(deflate6Codec, {
        chunkId: i + 1,
        stored: compressed.stored,
        data: compressed.data,
        uncompressedSize: payload.length,
      });
      expect(restored.length).toBe(payload.length);
      expect(restored).toEqual(payload); // lossless, byte identical
    }
  });

  it("compressible payloads actually compress with the deflate-6 method", () => {
    const rnd = createSeededPrng(SEED);
    let compressedCount = 0;
    for (let i = 0; i < 100; i++) {
      const payload = columnBytes(rnd, 400);
      const outcome = compressChunkPayload(deflate6Codec, payload);
      if (!outcome.stored) {
        compressedCount += 1;
        expect(outcome.method).toBe(COMPRESSION_DEFLATE);
        expect(outcome.data.length).toBeLessThan(payload.length);
        // the recorded method really is deflate-6 (zlib wrapper, level 6)
        expect(outcome.data.length).toBe(deflateSync(payload, { level: 6 }).length);
      }
    }
    expect(compressedCount).toBeGreaterThan(50); // the structured columns compress
  });

  it("stores payloads that do not shrink (random bytes) instead of growing the file", () => {
    const rnd = createSeededPrng(SEED);
    let storedCount = 0;
    for (let i = 0; i < 50; i++) {
      const payload = randomBytes(rnd, 64);
      const outcome = compressChunkPayload(deflate6Codec, payload);
      if (outcome.stored) {
        storedCount += 1;
        expect(outcome.method).toBe(COMPRESSION_RAW);
        expect(outcome.data.length).toBe(payload.length); // never larger
      }
    }
    expect(storedCount).toBeGreaterThan(30); // uniform random bytes rarely shrink
  });

  it("stores empty payloads and raw saves without calling the codec", () => {
    const empty = compressChunkPayload(deflate6Codec, new Uint8Array(0));
    expect(empty.stored).toBe(true);
    expect(empty.method).toBe(COMPRESSION_RAW);
    const raw = compressChunkPayload(null, columnBytes(createSeededPrng(SEED), 100));
    expect(raw.stored).toBe(true);
    expect(raw.method).toBe(COMPRESSION_RAW);
  });

  it("reads stored-flag chunks WITHOUT decompression in 100% of cases", () => {
    const rnd = createSeededPrng(SEED);
    for (let i = 0; i < 100; i++) {
      const payload = randomBytes(rnd, 80); // uniform bytes -> stored path
      const outcome = compressChunkPayload(deflate6Codec, payload);
      expect(outcome.stored).toBe(true);
      // the tripwire codec PROVES decompress is never called here
      const restored = decompressChunkPayload(tripwireCodec(), {
        chunkId: i + 1,
        stored: outcome.stored,
        data: outcome.data,
        uncompressedSize: payload.length,
      });
      expect(restored).toEqual(payload);
    }
  });

  it("refuses size contradictions and missing codecs with named errors", () => {
    const payload = columnBytes(createSeededPrng(SEED), 64);
    // stored chunk whose declared uncompressed size disagrees
    const stored = compressChunkPayload(deflate6Codec, randomBytes(createSeededPrng(SEED), 64));
    expect(stored.stored).toBe(true);
    expect(() =>
      decompressChunkPayload(deflate6Codec, {
        chunkId: 9,
        stored: true,
        data: stored.data,
        uncompressedSize: stored.data.length + 5,
      }),
    ).toThrowError(/ERR_CHUNK_SIZE/);
    // compressed chunk (genuine deflate output) with no codec
    const compressible = compressChunkPayload(deflate6Codec, payload);
    expect(compressible.stored).toBe(false);
    expect(() =>
      decompressChunkPayload(null, {
        chunkId: 9,
        stored: false,
        data: compressible.data,
        uncompressedSize: payload.length,
      }),
    ).toThrowError(/ERR_UNSUPPORTED_COMPRESSION/);
    // decompressed size that contradicts the declared size
    expect(() =>
      decompressChunkPayload(deflate6Codec, {
        chunkId: 9,
        stored: false,
        data: compressible.data,
        uncompressedSize: payload.length + 8,
      }),
    ).toThrowError(/ERR_CHUNK_SIZE/);
  });
});
