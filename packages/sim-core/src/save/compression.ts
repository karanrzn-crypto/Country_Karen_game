/**
 * packages/sim-core/src/save/compression.ts — per-chunk compression with
 * the SPIKE-RECORDED method and a stored-uncompressed flag
 * (WBS-004017, SAV#spike-result WBS-004012, ADR-0006).
 *
 * The method choice is NOT re-decided here: the P02 save spike measured
 * deflate level 6 (zlib) at ratio 0.41 on a representative province chunk
 * (level 1 gave 0.42 with worse compression on real chunks) and ADR-0006
 * froze "deflate-6 per chunk, lossless, float64 untouched" — artifacts at
 * packages/tools/perf/artifacts/save-spike.json.
 *
 * sim-core stays platform-pure (no node: imports — the kernel also runs
 * inside a Worker): the concrete codec is INJECTED by the host
 * (Electron main / Node hosts wrap node:zlib `deflateSync(raw,
 * { level: 6 })` / `inflateSync`; other hosts inject their own). This
 * module owns the CONTRACT, the header method code and the per-chunk
 * stored decision:
 *
 *   - a chunk whose compressed form is NOT strictly smaller than its raw
 *     form is STORED UNCOMPRESSED (row flag CHUNK_FLAG_STORED) — random
 *     or already-compressed payloads must not grow the file;
 *   - a stored chunk is read back WITHOUT any decompression call (locked
 *     by tests — the codec is provably untouched on that path);
 *   - the header carries the file-level method code (COMPRESSION_RAW
 *     when no codec was used); every non-stored chunk uses that method.
 */
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";

/** Method code 0: no compression (raw payload bytes, all chunks stored). */
export const COMPRESSION_RAW = 0;

/** Method code 1: deflate (zlib wrapper) level 6 — the spike-recorded choice. */
export const COMPRESSION_DEFLATE = 1;

/** Method code 2: brotli (defined by the header table; not provided yet). */
export const COMPRESSION_BROTLI = 2;

/** Method code 3: zstd (defined by the header table; evaluated per AUTO-056). */
export const COMPRESSION_ZSTD = 3;

/** The four method codes the header may carry (SAV#container field 12). */
export const COMPRESSION_METHOD_CODES: readonly number[] = [
  COMPRESSION_RAW,
  COMPRESSION_DEFLATE,
  COMPRESSION_BROTLI,
  COMPRESSION_ZSTD,
];

/**
 * A lossless codec injected by the host. `method` is the header code of
 * the implemented algorithm; compress/decompress are pure byte transforms
 * (same input -> same output, no clocks, no randomness).
 */
export interface SaveCodec {
  readonly method: number;
  compress(raw: Uint8Array): Uint8Array;
  decompress(stored: Uint8Array, uncompressedSize: number): Uint8Array;
}

/** The per-chunk outcome of the stored decision. */
export interface CompressedChunk {
  /** Bytes to place in the file (compressed, or the raw bytes when stored). */
  readonly data: Uint8Array;
  /** True when the chunk is stored UNCOMPRESSED (row flag CHUNK_FLAG_STORED). */
  readonly stored: boolean;
  /** The method code that applies to `data` (COMPRESSION_RAW when stored). */
  readonly method: number;
}

/**
 * Compress one chunk payload with the stored-uncompressed fallback:
 * `codec` null (a raw save), an empty payload or a compressed form that
 * is not STRICTLY smaller than the raw form are all stored raw.
 */
export function compressChunkPayload(codec: SaveCodec | null, raw: Uint8Array): CompressedChunk {
  if (codec === null || raw.length === 0) {
    return { data: raw, stored: true, method: COMPRESSION_RAW };
  }
  const compressed = codec.compress(raw);
  if (compressed.length >= raw.length) {
    // Deflating random data grows the file ~0.03% — store it raw instead.
    return { data: raw, stored: true, method: COMPRESSION_RAW };
  }
  return { data: compressed, stored: false, method: codec.method };
}

/** What the reader knows about one stored chunk. */
export interface StoredChunkView {
  /** The chunk's numeric id (for the named error message). */
  readonly chunkId: number;
  /** True when the row says the payload is stored uncompressed. */
  readonly stored: boolean;
  /** The payload bytes as they appear in the file. */
  readonly data: Uint8Array;
  /** The uncompressed size the row declares. */
  readonly uncompressedSize: number;
}

/**
 * Turn stored file bytes back into the raw payload. A STORED chunk is
 * returned as-is — the codec is never called (locked by tests). A
 * compressed chunk goes through the codec and the result length MUST
 * equal the declared uncompressed size (a mismatch is corruption, not a
 * guess). A compressed chunk with no codec is ERR_UNSUPPORTED_COMPRESSION.
 */
export function decompressChunkPayload(codec: SaveCodec | null, chunk: StoredChunkView): Uint8Array {
  if (chunk.stored) {
    if (chunk.data.length !== chunk.uncompressedSize) {
      throw new CorruptInputError(
        "ERR_CHUNK_SIZE",
        `chunk ${chunk.chunkId}: stored (uncompressed) payload is ${chunk.data.length} bytes but the row declares ${chunk.uncompressedSize}`,
      );
    }
    return chunk.data;
  }
  if (codec === null) {
    throw new CorruptInputError(
      "ERR_UNSUPPORTED_COMPRESSION",
      `chunk ${chunk.chunkId} is compressed (method code in the header) but no codec was provided to the reader`,
    );
  }
  let raw: Uint8Array;
  try {
    raw = new Uint8Array(codec.decompress(chunk.data, chunk.uncompressedSize));
  } catch (cause) {
    // a codec failure on stored bytes is CORRUPTION at the boundary — never
    // a raw host exception leaking through the save API
    throw new CorruptInputError(
      "ERR_DECOMPRESS",
      `chunk ${chunk.chunkId}: the compressed payload does not decompress (${cause instanceof Error ? cause.message : String(cause)})`,
    );
  }
  if (raw.length !== chunk.uncompressedSize) {
    throw new CorruptInputError(
      "ERR_CHUNK_SIZE",
      `chunk ${chunk.chunkId}: decompressed to ${raw.length} bytes but the row declares ${chunk.uncompressedSize} — corrupt payload`,
    );
  }
  return raw;
}
