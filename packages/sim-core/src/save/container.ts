/**
 * packages/sim-core/src/save/container.ts — the SAV binary container
 * packer/reader (WBS-004015 anchor + WBS-004018 integrity checksums).
 *
 * File layout (frozen SAV#container, ASM-SAV-05):
 *
 *   [ 128-byte header ]  writeSaveHeader  (WBS-004013)
 *   [ chunk table    ]  chunkCount x 48   (WBS-004014)
 *   [ payload area   ]  contiguous, table order, per-chunk compression
 *                       with the stored-uncompressed flag (WBS-004017)
 *
 * The CHUNK CONTRACT every registered domain signs up to (this anchor,
 * WBS-004015): a chunk payload BEGINS with a u32 LE stamp equal to the
 * chunk-table row's schemaVersion (the kernel serde sections and the SoA
 * serializer both stamp this way). The packer enforces it when writing
 * and the reader cross-checks it when loading — a flipped schemaVersion
 * in the table is therefore DETECTED (the WBS-004018 detection net).
 *
 * Integrity (WBS-004018) — three layers, one report:
 *   1. headerChecksum  low-32 FNV-1a-64 over header bytes 0..91;
 *   2. payloadChecksum per chunk, low-32 FNV-1a-64 over the chunk's
 *      DECLARED checksum scope (registry field 6; default the
 *      uncompressed payload — ADR-0006);
 *   3. the schema-stamp cross-check above.
 * The reader verifies chunks in table order and STOPS at the first
 * failure, so the named error carries the FIRST failing chunk id.
 *
 * Determinism: chunks are written ascending by (domainCode, chunkId) —
 * the file layout is a pure function of the chunk set, so packing the
 * same state twice is byte-identical (locked by tests).
 */
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";
import { SYSTEM_CODES } from "../kernel/schema.ts";
import { fnv1a64 } from "../kernel/streams.ts";
import { checksum32 } from "./checksum.ts";
import {
  CHUNK_FLAG_DERIVED,
  CHUNK_FLAG_STORED,
  CHUNK_ROW_SIZE,
  readChunkTable,
  writeChunkRows,
} from "./chunkTable.ts";
import type { ChunkRow } from "./chunkTable.ts";
import {
  COMPRESSION_RAW,
  compressChunkPayload,
  decompressChunkPayload,
} from "./compression.ts";
import type { SaveCodec } from "./compression.ts";
import {
  SAVE_FORMAT_VERSION,
  SAVE_HEADER_SIZE,
  readSaveHeader,
  writeSaveHeader,
} from "./header.ts";
import type { SaveHeader, SaveHeaderFields } from "./header.ts";
import { MigrationChain, runMigrationChain } from "./migrate.ts";
import type { MigrationRun } from "./migrate.ts";
import type { SaveChecksumScope } from "./registry.ts";

/** One chunk the packer accepts. */
export interface SaveChunkInput {
  /** The numeric id the registry allocated for this chunk. */
  readonly chunkId: number;
  /** Owning domain (3-letter system code string). */
  readonly domainCode: string;
  /** The chunk's data-schema version (payload MUST stamp the same value). */
  readonly schemaVersion: number;
  /** True when the chunk is derived (reproducible; repair candidate). */
  readonly derived?: boolean;
  /** Checksum scope override (default uncompressed-payload). */
  readonly checksumScope?: SaveChecksumScope;
  /** Canonical payload; starts with the u32 LE schemaVersion stamp. */
  readonly payload: Uint8Array;
}

/** Everything the packer needs besides the chunks. */
export interface PackSaveOptions {
  /** Build identity string — hashed (FNV-1a-64) into the header's buildIdHash. */
  readonly buildId: string;
  /** The header fields (scenario, seed, day, calendar, hash, flags). */
  readonly header: Omit<
    SaveHeaderFields,
    "chunkCount" | "compression" | "formatVersion" | "buildIdHash"
  > & {
    readonly formatVersion?: number;
  };
  /** The codec to apply per chunk (null/omitted = a raw save). */
  readonly codec?: SaveCodec | null;
}

/** One loaded chunk: the parsed row + the verified UNCOMPRESSED payload. */
export interface LoadedSaveChunk {
  readonly row: ChunkRow;
  /** Owning domain code string (from the table). */
  readonly domainCode: string;
  /** The payload bytes, decompressed and checksum-verified. */
  readonly payload: Uint8Array;
}

/** The result of reading a container. */
export interface LoadedSave {
  readonly header: SaveHeader;
  readonly chunks: readonly LoadedSaveChunk[];
  /**
   * Present when a migration chain ran (WBS-004020): the file was older
   * than the supported version, its chunks were verified AT THE FILE'S
   * version, and this run upgraded the image IN MEMORY to the supported
   * version (the file on disk is never rewritten). Consumers rebuild the
   * game state from migration.image when present, else from chunks.
   */
  readonly migration?: MigrationRun;
}

function reject(code: string, detail: string): never {
  throw new CorruptInputError(code, detail);
}

/** The u32 a payload must stamp first (little-endian read). */
function payloadStamp(payload: Uint8Array): number | null {
  if (payload.length < 4) return null;
  return new DataView(payload.buffer, payload.byteOffset, payload.byteLength).getUint32(0, true);
}

/**
 * Pack chunks into a complete container file. Validates: unique numeric
 * chunk ids (ERR_DUPLICATE_CHUNK_ID), known domain codes
 * (ERR_DOMAIN_CODE) and the schema stamp of every payload
 * (ERR_CHUNK_STAMP). Sorts ascending by (domainCode, chunkId), compresses
 * each chunk with the stored-uncompressed fallback and computes the
 * per-chunk checksum over its declared scope.
 */
export function packSaveContainer(chunks: readonly SaveChunkInput[], options: PackSaveOptions): Uint8Array {
  const codec = options.codec ?? null;
  const seen = new Set<number>();
  const domainIndex = (code: string): number => {
    const index = (SYSTEM_CODES as readonly string[]).indexOf(code);
    if (index < 0) {
      reject(
        "ERR_DOMAIN_CODE",
        `chunk payload registration: domainCode ${JSON.stringify(code)} is not one of the 40 registered system codes`,
      );
    }
    return index;
  };
  type Prepared = {
    input: SaveChunkInput;
    domain: number;
    stored: Uint8Array;
    storedLen: number;
    uncompressedLen: number;
    flags: number;
    checksum: number;
  };
  const prepared: Prepared[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const input = chunks[i] as SaveChunkInput;
    if (!Number.isInteger(input.chunkId) || input.chunkId < 1 || input.chunkId > 0xffff_ffff) {
      reject("ERR_CHUNK_FIELD", `chunks[${i}]: numeric chunkId must be a u32 >= 1, got ${String(input.chunkId)}`);
    }
    if (seen.has(input.chunkId)) {
      reject(
        "ERR_DUPLICATE_CHUNK_ID",
        `numeric chunk id ${input.chunkId} appears twice in the chunk set — the registry allocates unique ids`,
      );
    }
    seen.add(input.chunkId);
    const domain = domainIndex(input.domainCode);
    if (!Number.isInteger(input.schemaVersion) || input.schemaVersion < 1 || input.schemaVersion > 0xffff_ffff) {
      reject("ERR_CHUNK_FIELD", `chunk ${input.chunkId}: schemaVersion must be a u32 >= 1, got ${String(input.schemaVersion)}`);
    }
    const stamp = payloadStamp(input.payload);
    if (stamp !== input.schemaVersion) {
      reject(
        "ERR_CHUNK_STAMP",
        `chunk ${input.chunkId}: payload stamps schemaVersion ${String(stamp)} but the input declares ${input.schemaVersion} — the chunk contract requires them equal`,
      );
    }
    const compressed = compressChunkPayload(codec, input.payload);
    const scope = input.checksumScope ?? "uncompressed-payload";
    const checksum = checksum32(
      scope === "uncompressed-payload" ? input.payload : compressed.data,
    );
    let flags = 0;
    if (input.derived === true) flags |= CHUNK_FLAG_DERIVED;
    if (compressed.stored) flags |= CHUNK_FLAG_STORED;
    prepared.push({
      input,
      domain,
      stored: compressed.data,
      storedLen: compressed.data.length,
      uncompressedLen: input.payload.length,
      flags,
      checksum,
    });
  }
  // deterministic order: ascending (domainCode, chunkId)
  prepared.sort((a, b) => (a.domain - b.domain) || (a.input.chunkId - b.input.chunkId));
  const chunkCount = prepared.length;
  const payloadAreaOffset = SAVE_HEADER_SIZE + chunkCount * CHUNK_ROW_SIZE;
  let cursor = payloadAreaOffset;
  const rows: ChunkRow[] = prepared.map((p) => {
    const row: ChunkRow = {
      chunkId: p.input.chunkId,
      domainCode: p.domain,
      schemaVersion: p.input.schemaVersion,
      flags: p.flags,
      dataOffset: cursor,
      compressedSize: p.storedLen,
      uncompressedSize: p.uncompressedLen,
      payloadChecksum: p.checksum,
    };
    cursor += p.storedLen;
    return row;
  });
  const header = writeSaveHeader({
    ...options.header,
    formatVersion: options.header.formatVersion ?? SAVE_FORMAT_VERSION,
    buildIdHash: fnv1a64(options.buildId),
    chunkCount,
    compression: codec === null ? COMPRESSION_RAW : codec.method,
  });
  const table = writeChunkRows(rows);
  const file = new Uint8Array(cursor);
  file.set(header, 0);
  file.set(table, SAVE_HEADER_SIZE);
  let writeCursor = payloadAreaOffset;
  for (const p of prepared) {
    file.set(p.stored, writeCursor);
    writeCursor += p.storedLen;
  }
  return file;
}

/** The reader's chunk resolver (the registry adapter of the load path). */
export type SaveChunkResolver = (
  numericId: number,
) => {
  readonly domainCode: string;
  readonly checksumScope: SaveChecksumScope;
  /** The registered derived flag — cross-checked against the row (optional). */
  readonly derived?: boolean;
} | undefined;

/** Options of the container reader. */
export interface ReadSaveOptions {
  /** Supported format version (default SAVE_FORMAT_VERSION). */
  readonly supportedFormatVersion?: number;
  /** The codec matching the header's compression code (null for raw saves). */
  readonly codec?: SaveCodec | null;
  /**
   * The load path's registry resolver: numeric id -> owning domain +
   * checksum scope. When given, every chunk's table domainCode is checked
   * against the registry (ERR_CHUNK_DOMAIN) and the checksum is verified
   * over the registry's scope; without it the default scope
   * (uncompressed-payload) applies.
   */
  readonly resolveChunk?: SaveChunkResolver;
  /**
   * The migration chain (WBS-004020): required to load files OLDER than
   * the supported format version — the reader verifies the file at its
   * own version, then runs the chain in memory to the supported version
   * and re-checks the migrated chunk contract. Without a chain, every
   * older file refuses with ERR_SAVE_TOO_OLD (never a partial open).
   */
  readonly migrations?: MigrationChain;
}

/**
 * Read and fully validate a container file:
 *   1. header — magic, header checksum, reserved bytes, version gate
 *      (newer refuses with ERR_FUTURE_VERSION; an older file is accepted
 *      here and handled by the migration policy below);
 *   2. compression — the header code must be RAW (no codec needed) or
 *      equal the provided codec's method (ERR_UNSUPPORTED_COMPRESSION);
 *   3. chunk table — order, framing, overlap and bounds (WBS-004014);
 *   4. every chunk, in table order: registry ownership
 *      (ERR_CHUNK_DOMAIN), decompression with the stored flag
 *      (ERR_CHUNK_SIZE / ERR_UNSUPPORTED_COMPRESSION), the schema stamp
 *      cross-check (ERR_CHUNK_STAMP) and the payload checksum over the
 *      declared scope (ERR_CHUNK_CHECKSUM) — the FIRST failing chunk is
 *      the one the named error reports;
 *   5. OLDER files (formatVersion < supported): with a chain wired
 *      (WBS-004020) the verified chunks are migrated IN MEMORY to the
 *      supported version (missing slots refuse ERR_MISSING_MIGRATOR;
 *      every migrated payload must still stamp its migrated
 *      schemaVersion — ERR_CHUNK_STAMP) and the run is reported in
 *      `migration`; with no chain wired the file refuses with
 *      ERR_SAVE_TOO_OLD (the build's chain starts and ends at its own
 *      version — never a partial open, never a silent rewrite).
 */
export function readSaveContainer(file: Uint8Array, options: ReadSaveOptions = {}): LoadedSave {
  const supported = options.supportedFormatVersion ?? SAVE_FORMAT_VERSION;
  const codec = options.codec ?? null;
  const header = readSaveHeader(file, { supportedFormatVersion: supported });
  const needsMigration = header.formatVersion < supported;
  if (needsMigration && options.migrations === undefined) {
    // older file and this reader wires no chain — the build's chain
    // starts and ends at its own version; the file stays untouched
    reject(
      "ERR_SAVE_TOO_OLD",
      `file formatVersion ${header.formatVersion} is older than this build's v${supported} and no migration chain is wired into this reader — rejected with a clear message; the file stays untouched`,
    );
  }
  if (header.compression !== COMPRESSION_RAW) {
    if (codec === null || codec.method !== header.compression) {
      reject(
        "ERR_UNSUPPORTED_COMPRESSION",
        `header declares compression method ${header.compression} but the reader has ${codec === null ? "no codec" : `a method-${codec.method} codec`} — mismatched codecs never guess`,
      );
    }
  }
  const rows = readChunkTable(file, {
    tableOffset: SAVE_HEADER_SIZE,
    chunkCount: header.chunkCount,
    fileSize: file.length,
  });
  const chunks: LoadedSaveChunk[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] as ChunkRow;
    const stored = (row.flags & CHUNK_FLAG_STORED) !== 0;
    const rawBytes = file.subarray(
      row.dataOffset,
      row.dataOffset + row.compressedSize,
    );
    // registry ownership: the numeric id must route to the table's domain,
    // and the derived flag must match the registered content inventory
    const resolved = options.resolveChunk?.(row.chunkId);
    if (options.resolveChunk !== undefined) {
      if (resolved === undefined) {
        reject(
          "ERR_CHUNK_DOMAIN",
          `chunk ${row.chunkId}: numeric id is not registered — the load path refuses unknown chunks`,
        );
      }
      const info = resolved as { domainCode: string; derived?: boolean };
      if (info.domainCode !== SYSTEM_CODES[row.domainCode]) {
        reject(
          "ERR_CHUNK_DOMAIN",
          `chunk ${row.chunkId}: the table says domain ${SYSTEM_CODES[row.domainCode]} but the registry allocated it to ${info.domainCode} — a flipped domain code is corruption, not routing`,
        );
      }
      const rowDerived = (row.flags & CHUNK_FLAG_DERIVED) !== 0;
      if (info.derived !== undefined && info.derived !== rowDerived) {
        reject(
          "ERR_CHUNK_FLAGS",
          `chunk ${row.chunkId}: the table says derived=${rowDerived} but the registry registered derived=${info.derived} — a flipped flag bit is corruption, not policy drift`,
        );
      }
    }
    const scope: SaveChecksumScope = resolved?.checksumScope ?? "uncompressed-payload";
    // decompress (stored chunks never touch the codec)
    const raw = decompressChunkPayload(codec, {
      chunkId: row.chunkId,
      stored,
      data: rawBytes,
      uncompressedSize: row.uncompressedSize,
    });
    // schema-stamp cross-check (the WBS-004018 detection net)
    const stamp = payloadStamp(raw);
    if (stamp !== row.schemaVersion) {
      reject(
        "ERR_CHUNK_STAMP",
        `chunk ${row.chunkId}: payload stamps schemaVersion ${String(stamp)} but the table row declares ${row.schemaVersion} — a damaged table or payload, never a guess`,
      );
    }
    // checksum over the declared scope
    const actual = checksum32(scope === "uncompressed-payload" ? raw : rawBytes);
    if (actual !== row.payloadChecksum) {
      reject(
        "ERR_CHUNK_CHECKSUM",
        `chunk ${row.chunkId} (domain ${SYSTEM_CODES[row.domainCode]}): payload checksum mismatch (stored 0x${row.payloadChecksum.toString(16)}, computed 0x${actual.toString(16)} over ${scope}) — corruption is detected, not repaired (RISK-016, AUTO-061)`,
      );
    }
    chunks.push({
      row,
      domainCode: SYSTEM_CODES[row.domainCode] as string,
      // plain Uint8Array private copy (never a Buffer subclass from a host
      // codec, never a view into the caller's file buffer)
      payload: new Uint8Array(raw),
    });
  }
  if (!needsMigration) {
    return { header, chunks };
  }
  // the in-memory migration path (WBS-004020): the file's chunks were
  // verified at the file's own version above; the chain now upgrades the
  // image in memory — the file on disk is never silently rewritten
  const chain = options.migrations as MigrationChain;
  const run = runMigrationChain(
    {
      header: {
        scenarioId: header.scenarioId,
        scenarioVersion: header.scenarioVersion,
        seed: header.seed,
        saveDay: header.saveDay,
        calendar: header.calendar,
        flags: header.flags,
        stateHash: header.stateHash,
      },
      chunks: chunks.map((c) => ({
        chunkId: c.row.chunkId,
        domainCode: c.domainCode,
        schemaVersion: c.row.schemaVersion,
        derived: (c.row.flags & CHUNK_FLAG_DERIVED) !== 0,
        payload: c.payload,
      })),
    },
    chain,
    { fromVersion: header.formatVersion, toVersion: supported },
  );
  // post-migration chunk contract: every migrated payload must still
  // stamp its migrated schemaVersion — a migrator that bumps the version
  // without re-stamping the payload is caught here, never guessed past
  for (const chunk of run.image.chunks) {
    const stamp = payloadStamp(chunk.payload);
    if (stamp !== chunk.schemaVersion) {
      reject(
        "ERR_CHUNK_STAMP",
        `chunk ${chunk.chunkId}: after migrating to v${supported} the payload stamps schemaVersion ${String(stamp)} but the image declares ${chunk.schemaVersion} — a broken migrator, never a guess`,
      );
    }
  }
  return { header, chunks, migration: run };
}
