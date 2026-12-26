/**
 * packages/sim-core/src/save/header.ts — the versioned SAV container
 * HEADER writer/reader with the forward-incompatibility refusal
 * (WBS-004013, SAV#container frozen layout WBS-004004, ASM-SAV-05).
 *
 * The header is EXACTLY 128 bytes, all integers little-endian:
 *
 *   #  field           off  size  format
 *   1  magic             0     8  ASCII "FARMSAVE"
 *   2  formatVersion     8     4  u32   (migration-chain version)
 *   3  buildId          12     8  u64   (FNV-1a-64 of the build id string)
 *   4  scenarioId       20     2  u16   (S1960=1, S1990=2, S2025=3 — ASM-SAV-06)
 *   5  scenarioVersion  22     4  u32
 *   6  seed             26     8  u64   (campaign PRNG seed)
 *   7  saveDay          34     8  i64   (game day since scenario start)
 *   8  calendarDate     42     4  u16 year + u8 month + u8 day
 *   9  stateHash        46     8  u64   (deterministic state hash of the day)
 *  10  chunkCount       54     4  u32
 *  11  flags            58     4  u32   (bit 0 autosave, bit 1 quicksave, 2..31 zero)
 *  12  compression      62     1  u8    (0 raw, 1 deflate, 2 brotli, 3 zstd)
 *  13  reserved         63    29  zero bytes
 *  14  headerChecksum   92     4  u32   (low 32 bits of FNV-1a-64 over bytes 0..91)
 *  15  reservedTail     96    32  zero bytes (header total is ALWAYS 128)
 *
 * Version policy (SAV#container three-state review):
 *   file > supported  -> refuse, ERR_FUTURE_VERSION (no guessing, no partial
 *                        open — AUTO-056; a future save only loads in the
 *                        build that wrote it; there is no back-migration);
 *   file == supported -> direct load;
 *   file < supported  -> migration chain territory (WBS-004020); with the
 *                        chain not yet present, the container reader refuses
 *                        with ERR_SAVE_TOO_OLD (chain start is v1).
 *
 * Reserved bytes are validated ZERO on read: new fields are a formatVersion
 * bump, not silent reuse of reserved space (the frozen-layout contract).
 */
import { CorruptInputError } from "../kernel/errors/taxonomy.ts";
import { COMPRESSION_METHOD_CODES } from "./compression.ts";
import { checksum32 } from "./checksum.ts";

/** ASCII magic of every Farmandeh save container (ASM-SAV-05). */
export const SAVE_MAGIC = "FARMSAVE";

/** The header is exactly 128 bytes (frozen layout, WBS-004004). */
export const SAVE_HEADER_SIZE = 128;

/** The current container format version (migration-chain slot count + 1). */
export const SAVE_FORMAT_VERSION = 1;

/** Header flag bit 0: this save was produced by the autosave cadence. */
export const SAVE_FLAG_AUTOSAVE = 1 << 0;

/** Header flag bit 1: this save was produced by the quicksave slot. */
export const SAVE_FLAG_QUICKSAVE = 1 << 1;

/** Known header flags (bits 2..31 are reserved zero). */
export const SAVE_KNOWN_FLAGS = SAVE_FLAG_AUTOSAVE | SAVE_FLAG_QUICKSAVE;

/** The three scenario ids of the frozen mapping (ASM-SAV-06, proposed). */
export const SAVE_SCENARIO_IDS = {
  S1960: 1,
  S1990: 2,
  S2025: 3,
} as const;

/** The relation of a file's formatVersion to the supported one. */
export type FormatVersionRelation = "older" | "equal" | "newer";

/** Classify a file version against the supported one (the 3-state review). */
export function checkFormatVersion(
  fileVersion: number,
  supportedVersion: number,
): FormatVersionRelation {
  if (fileVersion > supportedVersion) return "newer";
  if (fileVersion < supportedVersion) return "older";
  return "equal";
}

/** The calendar stamp the header carries (proleptic Gregorian, ASM-009). */
export interface SaveCalendar {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** The writable header fields (the checksum is computed, never supplied). */
export interface SaveHeaderFields {
  /** Container format version (>= 1; the migration-chain version). */
  readonly formatVersion: number;
  /** FNV-1a-64 of the build id string (scattered identity, not a secret). */
  readonly buildIdHash: bigint;
  /** Scenario identity, 1..3 per ASM-SAV-06. */
  readonly scenarioId: number;
  /** Scenario DATA version (owned by SCN — never migrated by SAV). */
  readonly scenarioVersion: number;
  /** Campaign master seed (AUTO-050). */
  readonly seed: bigint;
  /** Game day of the save, >= 0. */
  readonly saveDay: number;
  readonly calendar: SaveCalendar;
  /** Deterministic state hash of the saved day, u64. */
  readonly stateHash: bigint;
  /** Number of chunk-table rows that follow the header. */
  readonly chunkCount: number;
  /** Autosave/quicksave bits (SAVE_FLAG_*). */
  readonly flags: number;
  /** Compression method code (COMPRESSION_RAW..COMPRESSION_ZSTD). */
  readonly compression: number;
}

/** A parsed header plus its stored checksum. */
export interface SaveHeader extends SaveHeaderFields {
  readonly headerChecksum: number;
}

const M64 = (1n << 64n) - 1n;
const MAX_U32 = 0xffff_ffff;
const MAX_I64_SAFE = 2n ** 63n - 1n;

function rejectWriter(field: string, problem: string): never {
  throw new CorruptInputError(
    "ERR_HEADER_FIELD",
    `writeSaveHeader refused: ${field} ${problem} (fix the caller — a malformed header is never written)`,
  );
}

function rejectReader(code: string, detail: string): never {
  throw new CorruptInputError(code, detail);
}

/** Validate writer-side field ranges (the writer never emits a bad header). */
function validateFields(fields: SaveHeaderFields): void {
  if (!Number.isInteger(fields.formatVersion) || fields.formatVersion < 1) {
    rejectWriter("formatVersion", `must be an integer >= 1, got ${String(fields.formatVersion)}`);
  }
  if (!Number.isInteger(fields.scenarioId) || fields.scenarioId < 1 || fields.scenarioId > 3) {
    rejectWriter("scenarioId", `must be 1..3 (S1960/S1990/S2025, ASM-SAV-06), got ${String(fields.scenarioId)}`);
  }
  if (!Number.isInteger(fields.scenarioVersion) || fields.scenarioVersion < 0 || fields.scenarioVersion > MAX_U32) {
    rejectWriter("scenarioVersion", `must be a u32, got ${String(fields.scenarioVersion)}`);
  }
  if (!Number.isInteger(fields.saveDay) || fields.saveDay < 0 || BigInt(fields.saveDay) > MAX_I64_SAFE) {
    rejectWriter("saveDay", `must be a non-negative i64, got ${String(fields.saveDay)}`);
  }
  const { year, month, day } = fields.calendar;
  if (!Number.isInteger(year) || year < 0 || year > 0xffff) rejectWriter("calendar.year", `must be a u16, got ${String(year)}`);
  if (!Number.isInteger(month) || month < 1 || month > 12) rejectWriter("calendar.month", `must be 1..12, got ${String(month)}`);
  if (!Number.isInteger(day) || day < 1 || day > 31) rejectWriter("calendar.day", `must be 1..31, got ${String(day)}`);
  if (!Number.isInteger(fields.chunkCount) || fields.chunkCount < 0 || fields.chunkCount > MAX_U32) {
    rejectWriter("chunkCount", `must be a u32, got ${String(fields.chunkCount)}`);
  }
  if (!Number.isInteger(fields.flags) || fields.flags < 0 || fields.flags > MAX_U32 || (fields.flags & ~SAVE_KNOWN_FLAGS) !== 0) {
    rejectWriter("flags", `only bits 0 (autosave) and 1 (quicksave) exist, got 0x${(fields.flags >>> 0).toString(16)}`);
  }
  if (!(COMPRESSION_METHOD_CODES as readonly number[]).includes(fields.compression)) {
    rejectWriter("compression", `must be one of the 4 defined codes (0..3), got ${String(fields.compression)}`);
  }
}

/**
 * Serialise the header to EXACTLY 128 bytes with the checksum stamped at
 * offset 92 (over bytes 0..91). Byte-stable: the same fields always
 * produce the same 128 bytes.
 */
export function writeSaveHeader(fields: SaveHeaderFields): Uint8Array {
  validateFields(fields);
  const out = new Uint8Array(SAVE_HEADER_SIZE);
  const view = new DataView(out.buffer);
  for (let i = 0; i < SAVE_MAGIC.length; i++) {
    out[i] = SAVE_MAGIC.charCodeAt(i);
  }
  view.setUint32(8, fields.formatVersion, true);
  view.setBigUint64(12, fields.buildIdHash & M64, true);
  view.setUint16(20, fields.scenarioId, true);
  view.setUint32(22, fields.scenarioVersion, true);
  view.setBigUint64(26, fields.seed & M64, true);
  view.setBigInt64(34, BigInt(fields.saveDay), true);
  view.setUint16(42, fields.calendar.year, true);
  out[44] = fields.calendar.month;
  out[45] = fields.calendar.day;
  view.setBigUint64(46, fields.stateHash & M64, true);
  view.setUint32(54, fields.chunkCount, true);
  view.setUint32(58, fields.flags, true);
  out[62] = fields.compression;
  // bytes 63..91 reserved zero (already zero); checksum stamped below;
  // bytes 96..127 reservedTail zero (already zero).
  view.setUint32(92, checksum32(out.subarray(0, 92)), true);
  return out;
}

/** Options of the header reader. */
export interface ReadSaveHeaderOptions {
  /** The format version THIS build supports (default SAVE_FORMAT_VERSION). */
  readonly supportedFormatVersion?: number;
}

/**
 * Parse and validate the 128-byte header. Refuses, with named errors:
 * a file shorter than the header (ERR_TRUNCATED), wrong magic
 * (ERR_BAD_MAGIC), a damaged header (ERR_HEADER_CHECKSUM — covers bytes
 * 0..91), non-zero reserved bytes (ERR_HEADER_RESERVED — new fields are a
 * version bump, not reserved-space reuse), out-of-range structural fields
 * (ERR_HEADER_FIELD), an unknown compression code
 * (ERR_UNSUPPORTED_COMPRESSION) and any NEWER formatVersion
 * (ERR_FUTURE_VERSION — the forward-incompatibility refusal, AUTO-056).
 * Older files are NOT refused here: the relation is returned so the
 * migration chain (WBS-004020) can take over; the container reader
 * applies the no-chain-yet ERR_SAVE_TOO_OLD policy.
 */
export function readSaveHeader(
  bytes: Uint8Array,
  options: ReadSaveHeaderOptions = {},
): SaveHeader {
  const supported = options.supportedFormatVersion ?? SAVE_FORMAT_VERSION;
  if (bytes.length < SAVE_HEADER_SIZE) {
    rejectReader(
      "ERR_TRUNCATED",
      `file is ${bytes.length} bytes — shorter than the fixed ${SAVE_HEADER_SIZE}-byte header (a truncated save never partially opens)`,
    );
  }
  for (let i = 0; i < SAVE_MAGIC.length; i++) {
    if ((bytes[i] as number) !== SAVE_MAGIC.charCodeAt(i)) {
      rejectReader(
        "ERR_BAD_MAGIC",
        `byte ${i} is 0x${(bytes[i] as number).toString(16)} — this is not a FARMSAVE container (a save of another game never opens)`,
      );
    }
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const storedChecksum = view.getUint32(92, true);
  const actualChecksum = checksum32(bytes.subarray(0, 92));
  if (storedChecksum !== actualChecksum) {
    rejectReader(
      "ERR_HEADER_CHECKSUM",
      `header checksum mismatch (stored 0x${storedChecksum.toString(16)}, computed 0x${actualChecksum.toString(16)}) — the header is damaged; try a rotating backup`,
    );
  }
  for (let i = 63; i <= 91; i++) {
    if ((bytes[i] as number) !== 0) {
      rejectReader(
        "ERR_HEADER_RESERVED",
        `reserved header byte ${i} is non-zero (0x${(bytes[i] as number).toString(16)}) — new fields require a formatVersion bump, not reserved-space reuse`,
      );
    }
  }
  for (let i = 96; i <= 127; i++) {
    if ((bytes[i] as number) !== 0) {
      rejectReader(
        "ERR_HEADER_RESERVED",
        `reservedTail header byte ${i} is non-zero (0x${(bytes[i] as number).toString(16)}) — the header is exactly 128 bytes with a zero tail`,
      );
    }
  }
  const formatVersion = view.getUint32(8, true);
  const flags = view.getUint32(58, true);
  const compression = bytes[62] as number;
  const month = bytes[44] as number;
  const day = bytes[45] as number;
  if (formatVersion < 1) {
    rejectReader("ERR_HEADER_FIELD", `formatVersion ${formatVersion} is invalid (versions start at 1)`);
  }
  if ((flags & ~SAVE_KNOWN_FLAGS) !== 0) {
    rejectReader(
      "ERR_HEADER_FIELD",
      `flags 0x${(flags >>> 0).toString(16)} use reserved bits 2..31 (only autosave/quicksave exist)`,
    );
  }
  if (!(COMPRESSION_METHOD_CODES as readonly number[]).includes(compression)) {
    rejectReader(
      "ERR_UNSUPPORTED_COMPRESSION",
      `header compression code ${compression} is not one of the 4 defined methods (0 raw, 1 deflate, 2 brotli, 3 zstd)`,
    );
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    rejectReader("ERR_HEADER_FIELD", `calendar month/day ${month}/${day} out of range — the stamp is damaged`);
  }
  if (checkFormatVersion(formatVersion, supported) === "newer") {
    rejectReader(
      "ERR_FUTURE_VERSION",
      `file formatVersion ${formatVersion} is newer than this build's ${supported} — the save was created by a newer version of the game; no guessing, no partial open (AUTO-056)`,
    );
  }
  return {
    formatVersion,
    buildIdHash: view.getBigUint64(12, true),
    scenarioId: view.getUint16(20, true),
    scenarioVersion: view.getUint32(22, true),
    seed: view.getBigUint64(26, true),
    saveDay: Number(view.getBigInt64(34, true)),
    calendar: { year: view.getUint16(42, true), month, day },
    stateHash: view.getBigUint64(46, true),
    chunkCount: view.getUint32(54, true),
    flags,
    compression,
    headerChecksum: storedChecksum,
  };
}
