/**
 * packages/sim-core/src/save/chunkTable.ts — the SAV container CHUNK TABLE
 * and per-chunk framing with the checksum slot (WBS-004014, frozen layout
 * SAV#container / WBS-004004, ASM-SAV-05).
 *
 * The table starts at byte 128 (right after the header) and holds EXACTLY
 * chunkCount rows of EXACTLY 48 bytes, ordered ascending by
 * (domainCode, chunkId) — deterministic file layout (AUTO-050). Row:
 *
 *   #  field           off  size  format
 *   1  chunkId           0     4  u32  (numeric id allocated by the registry)
 *   2  domainCode        4     2  u16  (SYSTEM_CODES index of the owner)
 *   3  schemaVersion     6     4  u32  (this chunk's data-schema version)
 *   4  flags            10     4  u32  (bit 0 derived; bit 1 stored-uncompressed)
 *   5  dataOffset       14     8  u64  (absolute payload offset in the file)
 *   6  compressedSize   22     8  u64  (bytes as stored in the file)
 *   7  uncompressedSize 30     8  u64  (raw payload bytes)
 *   8  payloadChecksum  38     4  u32  (low 32 of FNV-1a-64 over the declared
 *                                        checksum scope — computed in this
 *                                        wave's container; slot per WBS-004014)
 *   9  reserved         42     6  zero bytes
 *
 * Payload framing (this module's read-side contract): payload areas are
 * CONTIGUOUS in table order — the first payload starts where the table
 * ends, each next payload follows the previous one, and the last payload
 * ends exactly at end-of-file. Overlaps, gaps and out-of-bounds offsets
 * are refused with named errors (locked by tests: 10/10 crafted overlaps).
 */
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";

/** One chunk-table row is exactly 48 bytes (frozen layout). */
export const CHUNK_ROW_SIZE = 48;

/** Row flag bit 0: the chunk is derived (deterministically reproducible). */
export const CHUNK_FLAG_DERIVED = 1 << 0;

/** Row flag bit 1: the payload is stored uncompressed (WBS-004017). */
export const CHUNK_FLAG_STORED = 1 << 1;

/** Known row flags (bits 2..31 are reserved zero). */
export const CHUNK_KNOWN_FLAGS = CHUNK_FLAG_DERIVED | CHUNK_FLAG_STORED;

/** One chunk-table row (the framing metadata of a single chunk). */
export interface ChunkRow {
  readonly chunkId: number;
  readonly domainCode: number;
  readonly schemaVersion: number;
  readonly flags: number;
  readonly dataOffset: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly payloadChecksum: number;
}

const MAX_U32 = 0xffff_ffff;
const MAX_SAFE_U53 = 2n ** 53n;

function reject(code: string, detail: string): never {
  throw new CorruptInputError(code, detail);
}

/** Validate one row's field ranges and flag/stored consistency. */
function validateRow(row: ChunkRow, where: string): void {
  if (!Number.isInteger(row.chunkId) || row.chunkId < 0 || row.chunkId > MAX_U32) {
    reject("ERR_CHUNK_FIELD", `${where}: chunkId must be a u32, got ${String(row.chunkId)}`);
  }
  if (!Number.isInteger(row.domainCode) || row.domainCode < 0 || row.domainCode > 0xffff) {
    reject("ERR_CHUNK_FIELD", `${where}: domainCode must be a u16, got ${String(row.domainCode)}`);
  }
  if (!Number.isInteger(row.schemaVersion) || row.schemaVersion < 1 || row.schemaVersion > MAX_U32) {
    reject("ERR_CHUNK_FIELD", `${where}: schemaVersion must be a u32 >= 1, got ${String(row.schemaVersion)}`);
  }
  if (!Number.isInteger(row.flags) || row.flags < 0 || row.flags > MAX_U32 || (row.flags & ~CHUNK_KNOWN_FLAGS) !== 0) {
    reject("ERR_CHUNK_FIELD", `${where}: flags 0x${(row.flags >>> 0).toString(16)} use reserved bits (only derived/stored exist)`);
  }
  for (const [name, value] of [["dataOffset", row.dataOffset], ["compressedSize", row.compressedSize], ["uncompressedSize", row.uncompressedSize]] as const) {
    if (!Number.isInteger(value) || value < 0 || BigInt(value) > MAX_SAFE_U53) {
      reject("ERR_CHUNK_FIELD", `${where}: ${name} must be a non-negative u64, got ${String(value)}`);
    }
  }
  if (row.compressedSize > row.uncompressedSize && (row.flags & CHUNK_FLAG_STORED) !== 0) {
    reject("ERR_CHUNK_FIELD", `${where}: a stored-uncompressed chunk declares compressedSize ${row.compressedSize} > uncompressedSize ${row.uncompressedSize}`);
  }
}

/**
 * Serialise the rows to chunkCount * 48 bytes. The caller hands the rows
 * ALREADY sorted ascending by (domainCode, chunkId) — unsorted input is
 * refused (the file layout is deterministic, never "whatever order the
 * caller happened to use").
 */
export function writeChunkRows(rows: readonly ChunkRow[]): Uint8Array {
  for (let i = 0; i < rows.length; i++) {
    validateRow(rows[i] as ChunkRow, `row ${i}`);
    if (i > 0) {
      const prev = rows[i - 1] as ChunkRow;
      const cur = rows[i] as ChunkRow;
      const orderOk = prev.domainCode < cur.domainCode
        || (prev.domainCode === cur.domainCode && prev.chunkId < cur.chunkId);
      if (!orderOk) {
        reject(
          "ERR_CHUNK_ORDER",
          `row ${i} (domain ${cur.domainCode}, chunk ${cur.chunkId}) does not sort after row ${i - 1} (domain ${prev.domainCode}, chunk ${prev.chunkId}) — the table is ascending by (domainCode, chunkId)`,
        );
      }
    }
  }
  const out = new Uint8Array(rows.length * CHUNK_ROW_SIZE);
  const view = new DataView(out.buffer);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] as ChunkRow;
    const base = i * CHUNK_ROW_SIZE;
    view.setUint32(base, row.chunkId, true);
    view.setUint16(base + 4, row.domainCode, true);
    view.setUint32(base + 6, row.schemaVersion, true);
    view.setUint32(base + 10, row.flags, true);
    view.setBigUint64(base + 14, BigInt(row.dataOffset), true);
    view.setBigUint64(base + 22, BigInt(row.compressedSize), true);
    view.setBigUint64(base + 30, BigInt(row.uncompressedSize), true);
    view.setUint32(base + 38, row.payloadChecksum, true);
    // bytes 42..47 reserved zero (already zero)
  }
  return out;
}

/** Options of the table reader. */
export interface ReadChunkTableOptions {
  /** Absolute byte where the table starts (always SAVE_HEADER_SIZE). */
  readonly tableOffset: number;
  /** Row count from the header. */
  readonly chunkCount: number;
  /** Total file size in bytes (for bounds checks). */
  readonly fileSize: number;
}

/**
 * Parse and validate the chunk table plus the payload-area framing:
 * every row is structurally valid, rows are ascending by
 * (domainCode, chunkId), reserved bytes are zero, payload areas are
 * contiguous in table order, inside the file and past the table, and the
 * last payload ends exactly at end-of-file. Overlapping or gapped offsets
 * are refused (ERR_CHUNK_OVERLAP); out-of-bounds offsets are refused
 * (ERR_TRUNCATED).
 */
export function readChunkTable(
  file: Uint8Array,
  options: ReadChunkTableOptions,
): ChunkRow[] {
  const { tableOffset, chunkCount, fileSize } = options;
  const tableEnd = tableOffset + chunkCount * CHUNK_ROW_SIZE;
  if (chunkCount < 0 || tableEnd > fileSize) {
    reject(
      "ERR_TRUNCATED",
      `chunk table needs bytes ${tableOffset}..${tableEnd} but the file is ${fileSize} bytes`,
    );
  }
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const rows: ChunkRow[] = [];
  let cursor = tableEnd;
  for (let i = 0; i < chunkCount; i++) {
    const base = tableOffset + i * CHUNK_ROW_SIZE;
    const row: ChunkRow = {
      chunkId: view.getUint32(base, true),
      domainCode: view.getUint16(base + 4, true),
      schemaVersion: view.getUint32(base + 6, true),
      flags: view.getUint32(base + 10, true),
      dataOffset: Number(view.getBigUint64(base + 14, true)),
      compressedSize: Number(view.getBigUint64(base + 22, true)),
      uncompressedSize: Number(view.getBigUint64(base + 30, true)),
      payloadChecksum: view.getUint32(base + 38, true),
    };
    validateRow(row, `row ${i} (chunk ${row.chunkId})`);
    for (let b = 42; b <= 47; b++) {
      if ((file[base + b] as number) !== 0) {
        reject(
          "ERR_CHUNK_RESERVED",
          `row ${i} (chunk ${row.chunkId}): reserved byte ${b} of the row is non-zero (0x${(file[base + b] as number).toString(16)})`,
        );
      }
    }
    if (i > 0) {
      const prev = rows[i - 1] as ChunkRow;
      const orderOk = prev.domainCode < row.domainCode
        || (prev.domainCode === row.domainCode && prev.chunkId < row.chunkId);
      if (!orderOk) {
        reject(
          "ERR_CHUNK_ORDER",
          `row ${i} (domain ${row.domainCode}, chunk ${row.chunkId}) does not sort after row ${i - 1} (domain ${prev.domainCode}, chunk ${prev.chunkId}) — reordered tables are corruption, not layout variants`,
        );
      }
    }
    if (row.dataOffset !== cursor) {
      reject(
        "ERR_CHUNK_OVERLAP",
        `chunk ${row.chunkId}: payload starts at ${row.dataOffset} but the contiguous payload area is at ${cursor} — overlapping or gapped offsets are refused (deterministic layout)`,
      );
    }
    if (row.dataOffset + row.compressedSize > fileSize) {
      reject(
        "ERR_TRUNCATED",
        `chunk ${row.chunkId}: payload ${row.dataOffset}..${row.dataOffset + row.compressedSize} runs past the ${fileSize}-byte file`,
      );
    }
    cursor += row.compressedSize;
    rows.push(row);
  }
  if (cursor !== fileSize) {
    reject(
      "ERR_TRUNCATED",
      `payload area ends at ${cursor} but the file is ${fileSize} bytes — ${fileSize - cursor} trailing byte(s) after the last chunk`,
    );
  }
  return rows;
}
