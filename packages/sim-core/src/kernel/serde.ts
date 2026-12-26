/**
 * packages/sim-core/src/kernel/serde.ts — the VERSIONED SERIALIZER HOOKS the
 * kernel exposes to SAV (WBS-002043, KRN#state "the kernel provides
 * versioned serializer hooks through kernel/core; SAV pours them into its
 * versioned binary container with per-chunk checksums and the migration
 * chain", AUTO-056).
 *
 * Scope — EXACTLY the kernel-owned sections of the simulation state:
 *   krn/store/<typeCode>   one EntityStore (SoA rows + allocator + registry)
 *   krn/ledger/accounts    the three-family AccountStore
 *   krn/ledger/journal     the append-only transfer journal
 *   krn/prng/streams       the master seed + every live system stream state
 *
 * Out of scope (SAV's own phase): the binary container layout (128-byte
 * header, chunk table, compression), the migration chain and autosave. The
 * hooks produce/accept self-contained section payloads; SAV wraps them.
 *
 * Payload framing: every payload starts with its schemaVersion (u32 LE).
 * Deserialise validates the frame version AND the declared section version
 * against the single supported version — a mismatch is corrupt input at the
 * boundary (E-CORRUPT, reject-at-boundary path; no partial application).
 *
 * Canonical byte encoding (build-difference-proof, mirrors stateHash.ts):
 *   float64   8 bytes LE with -0 → +0 and NaN → the canonical quiet NaN
 *   u32/i32   4 bytes LE (i32 two's complement)
 *   u16/i16   2 bytes LE      u8/i8  1 byte
 *   u64       8 bytes LE (BigInt arithmetic, no float rounding)
 *   string    u32 byte length + UTF-8 (lone surrogates → U+FFFD)
 *   array     u32 element count + elements in the documented order
 *
 * Determinism: no clocks, no randomness, no unordered-container iteration
 * (images arrive as plain arrays in canonical order — ascending ids or
 * declared order); the same state always serialises to byte-identical
 * payloads, so save→load→save is bit-stable (locked by tests).
 */

import { CorruptInputError } from "./errors/taxonomy.ts";
import { canonicalFloat64Bytes } from "./hash/stateHash.ts";
import { EntityStore } from "./registry.ts";
import { SYSTEM_CODES } from "./schema.ts";
import type { EntitySchema, TypedArrayKind } from "./schema.ts";
import { AccountStore } from "./ledger/accounts.ts";
import type { AccountStoreImage } from "./ledger/accounts.ts";
import { LedgerJournal } from "./ledger/transfer.ts";
import type { LedgerJournalImage } from "./ledger/transfer.ts";
import { PhiloxStream } from "./streams.ts";
import type { PhiloxStreamState } from "./streams.ts";

/** The ONE supported serde schema version (payloads stamp it; mismatches reject). */
export const KERNEL_SERDE_SCHEMA_VERSION = 1;

/** Section ids — the frozen kernel section table SAV consumes (WBS-002043). */
export function entityStoreSectionId(typeCode: string): string {
  return `krn/store/${typeCode}`;
}
export const LEDGER_ACCOUNTS_SECTION_ID = "krn/ledger/accounts";
export const LEDGER_JOURNAL_SECTION_ID = "krn/ledger/journal";
export const PRNG_STREAMS_SECTION_ID = "krn/prng/streams";

/** The kernel domain code inside the SAV container (domainCode u16 source). */
export const KERNEL_SERDE_DOMAIN_CODE = "KRN";

/** One serialisable kernel section: identity + version + canonical payload. */
export interface SerdeSection {
  readonly sectionId: string;
  readonly schemaVersion: number;
  /** Canonical bytes; starts with the u32 LE schemaVersion stamp. */
  readonly payload: Uint8Array;
}

/** One PRNG stream entry: the system code + the exact stream state. */
export interface PrngStreamEntry {
  readonly systemCode: string;
  readonly state: PhiloxStreamState;
}

const M64 = (1n << 64n) - 1n;

/** Minimal UTF-8 encoder (same contract as stateHash.ts / streams.ts). */
function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const lo = text.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (lo - 0xdc00);
        i += 1;
      }
    }
    if (code >= 0xd800 && code <= 0xdfff) code = 0xfffd; // lone surrogate
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 63), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
  }
  return out;
}

/** Growable canonical byte buffer (plain number[]→Uint8Array — no DataView churn). */
class ByteWriter {
  private readonly bytes: number[] = [];

  u8(v: number): void {
    this.bytes.push(v & 0xff);
  }

  u16(v: number): void {
    this.bytes.push(v & 0xff, (v >>> 8) & 0xff);
  }

  i32(v: number): void {
    this.u32(v | 0);
  }

  u32(v: number): void {
    this.bytes.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  }

  u64(v: bigint): void {
    let x = v & M64;
    for (let i = 0; i < 8; i++) {
      this.bytes.push(Number(x & 0xffn));
      x >>= 8n;
    }
  }

  f64(v: number): void {
    canonicalFloat64Bytes(v, this.bytes);
  }

  str(text: string): void {
    const bytes = utf8Bytes(text);
    this.u32(bytes.length);
    for (let i = 0; i < bytes.length; i++) this.bytes.push(bytes[i] as number);
  }

  versioned(): Uint8Array {
    const out = new Uint8Array(4 + this.bytes.length);
    out[0] = KERNEL_SERDE_SCHEMA_VERSION & 0xff;
    out[1] = (KERNEL_SERDE_SCHEMA_VERSION >>> 8) & 0xff;
    out[2] = (KERNEL_SERDE_SCHEMA_VERSION >>> 16) & 0xff;
    out[3] = (KERNEL_SERDE_SCHEMA_VERSION >>> 24) & 0xff;
    for (let i = 0; i < this.bytes.length; i++) out[4 + i] = this.bytes[i] as number;
    return out;
  }
}

/** Bounds-checked canonical reader — truncation and trailing junk both reject. */
class ByteReader {
  private readonly bytes: Uint8Array;
  private readonly sectionId: string;
  private pos = 0;

  constructor(bytes: Uint8Array, sectionId: string) {
    this.bytes = bytes;
    this.sectionId = sectionId;
  }

  private take(count: number): number[] {
    if (this.pos + count > this.bytes.length) {
      throw new CorruptInputError("E-SERDE-TRUNCATED", `section ${this.sectionId}: payload ends inside a field at byte ${this.pos} (need ${count} more)`);
    }
    const out: number[] = [];
    for (let i = 0; i < count; i++) out.push(this.bytes[this.pos + i] as number);
    this.pos += count;
    return out;
  }

  u8(): number {
    return (this.take(1)[0] as number) & 0xff;
  }

  u16(): number {
    const b = this.take(2);
    return ((b[0] as number) | ((b[1] as number) << 8)) & 0xffff;
  }

  i32(): number {
    return this.u32() | 0;
  }

  u32(): number {
    const b = this.take(4);
    return (((b[0] as number) | ((b[1] as number) << 8) | ((b[2] as number) << 16) | ((b[3] as number) << 24)) >>> 0);
  }

  u64(): bigint {
    const b = this.take(8);
    let x = 0n;
    for (let i = 7; i >= 0; i--) x = (x << 8n) | BigInt(b[i] as number);
    return x;
  }

  f64(): number {
    const b = this.take(8);
    const view = new DataView(new ArrayBuffer(8));
    for (let i = 0; i < 8; i++) view.setUint8(i, b[i] as number);
    return view.getFloat64(0, true);
  }

  str(): string {
    const len = this.u32();
    if (this.pos + len > this.bytes.length) {
      throw new CorruptInputError("E-SERDE-TRUNCATED", `section ${this.sectionId}: string of ${len} bytes overruns the payload`);
    }
    const raw = this.bytes.subarray(this.pos, this.pos + len);
    this.pos += len;
    return utf8Decode(raw);
  }

  /** Everything consumed? Trailing bytes are corruption (strict framing). */
  expectEnd(): void {
    if (this.pos !== this.bytes.length) {
      throw new CorruptInputError("E-SERDE-TRAILING", `section ${this.sectionId}: ${this.bytes.length - this.pos} trailing byte(s) after the declared content`);
    }
  }
}

/** Minimal UTF-8 decoder (mirror of utf8Bytes; lone surrogates stay U+FFFD). */
function utf8Decode(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i] as number;
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if (b0 < 0xe0) {
      const b1 = bytes[i + 1] ?? 0;
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
      i += 2;
    } else if (b0 < 0xf0) {
      const b1 = bytes[i + 1] ?? 0;
      const b2 = bytes[i + 2] ?? 0;
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
      i += 3;
    } else {
      const b1 = bytes[i + 1] ?? 0;
      const b2 = bytes[i + 2] ?? 0;
      const b3 = bytes[i + 3] ?? 0;
      out += String.fromCharCode(0x10000 + (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)));
      i += 4;
    }
  }
  return out;
}

/** Open a payload for reading: validates the version stamp (the ONLY supported one). */
function openPayload(section: SerdeSection): ByteReader {
  if (section.schemaVersion !== KERNEL_SERDE_SCHEMA_VERSION) {
    throw new CorruptInputError(
      "E-SERDE-VERSION",
      `section ${section.sectionId}: declared schemaVersion ${section.schemaVersion} but this kernel supports only ${KERNEL_SERDE_SCHEMA_VERSION} (SAV owns the migration chain — migrate before the kernel hooks see the payload)`,
    );
  }
  const reader = new ByteReader(section.payload, section.sectionId);
  const stamped = reader.u32();
  if (stamped !== KERNEL_SERDE_SCHEMA_VERSION) {
    throw new CorruptInputError(
      "E-SERDE-VERSION",
      `section ${section.sectionId}: payload stamps schemaVersion ${stamped} but ${KERNEL_SERDE_SCHEMA_VERSION} was declared — a tampered or mismatched frame rejects at the boundary`,
    );
  }
  return reader;
}

/** Field value bytes by column kind (the stateHash canonical table). */
function writeFieldValue(w: ByteWriter, kind: TypedArrayKind, v: number): void {
  switch (kind) {
    case "float64": w.f64(v); return;
    case "uint32": w.u32(v); return;
    case "int32": w.i32(v); return;
    case "uint16": w.u16(v); return;
    case "int16": w.u16(v & 0xffff); return;
    case "uint8": w.u8(v); return;
    case "int8": w.u8(v & 0xff); return;
  }
}

function readFieldValue(r: ByteReader, kind: TypedArrayKind): number {
  switch (kind) {
    case "float64": return r.f64();
    case "uint32": return r.u32();
    case "int32": return r.i32();
    case "uint16": return r.u16();
    case "int16": { const raw = r.u16(); return raw >= 0x8000 ? raw - 0x10000 : raw; }
    case "uint8": return r.u8();
    case "int8": { const raw = r.u8(); return raw >= 0x80 ? raw - 0x100 : raw; }
  }
}

// ═══ krn/store/<typeCode> — one entity store ═════════════════════════════

export function serializeEntityStore(store: EntityStore): SerdeSection {
  const image = store.snapshotState();
  const kinds = fieldKindsOf(store);
  const w = new ByteWriter();
  w.u32(image.allocated);
  w.u32(image.tombstones.length);
  for (let i = 0; i < image.tombstones.length; i++) w.u32(image.tombstones[i] as number);
  w.u32(image.rows.length);
  for (let r = 0; r < image.rows.length; r++) {
    const row = image.rows[r] as { id: number; values: number[] };
    w.u32(row.id);
    for (let f = 0; f < kinds.length; f++) {
      writeFieldValue(w, kinds[f] as TypedArrayKind, row.values[f] as number);
    }
  }
  return { sectionId: entityStoreSectionId(store.store.typeCode), schemaVersion: KERNEL_SERDE_SCHEMA_VERSION, payload: w.versioned() };
}

/** The schema field kinds of a store — derived from its columns' array types. */
function fieldKindsOf(store: EntityStore): TypedArrayKind[] {
  const names = store.store.columnNames.slice(1);
  const kinds: TypedArrayKind[] = [];
  for (let i = 0; i < names.length; i++) {
    const col = store.store.column(names[i] as string);
    if (col instanceof Float64Array) kinds.push("float64");
    else if (col instanceof Int32Array) kinds.push("int32");
    else if (col instanceof Uint32Array) kinds.push("uint32");
    else if (col instanceof Int16Array) kinds.push("int16");
    else if (col instanceof Uint16Array) kinds.push("uint16");
    else if (col instanceof Int8Array) kinds.push("int8");
    else kinds.push("uint8");
  }
  return kinds;
}

export function deserializeEntityStore(schema: EntitySchema, section: SerdeSection): EntityStore {
  if (section.sectionId !== entityStoreSectionId(schema.typeCode)) {
    throw new CorruptInputError("E-SERDE-SECTION", `section id ${JSON.stringify(section.sectionId)} does not match the schema's store ${JSON.stringify(schema.typeCode)}`);
  }
  const r = openPayload(section);
  const allocated = r.u32();
  const tombstoneCount = r.u32();
  const tombstones: number[] = [];
  for (let i = 0; i < tombstoneCount; i++) tombstones.push(r.u32());
  const rowCount = r.u32();
  const rows: { id: number; values: number[] }[] = [];
  for (let i = 0; i < rowCount; i++) {
    const id = r.u32();
    const values: number[] = [];
    for (let f = 0; f < schema.fields.length; f++) {
      values.push(readFieldValue(r, schema.fields[f]?.kind as TypedArrayKind));
    }
    rows.push({ id, values });
  }
  r.expectEnd();
  return EntityStore.restore(schema, { allocated, tombstones, rows });
}

// ═══ krn/ledger/accounts — the three-family account store ═══════════════

export function serializeLedgerAccounts(accounts: AccountStore): SerdeSection {
  const image = accounts.snapshotState();
  const w = new ByteWriter();
  w.u32(image.allocated);
  w.u32(image.tombstones.length);
  for (let i = 0; i < image.tombstones.length; i++) w.u32(image.tombstones[i] as number);
  w.u32(image.assets.length);
  for (let i = 0; i < image.assets.length; i++) w.str(image.assets[i] as string);
  w.u32(image.rows.length);
  for (let i = 0; i < image.rows.length; i++) {
    const row = image.rows[i] as AccountStoreImage["rows"][number];
    w.u32(row.accountId);
    w.u32(row.owner);
    w.u16(row.assetIdx);
    w.f64(row.balance);
    w.u8(row.boundary ? 1 : 0);
  }
  return { sectionId: LEDGER_ACCOUNTS_SECTION_ID, schemaVersion: KERNEL_SERDE_SCHEMA_VERSION, payload: w.versioned() };
}

export function deserializeLedgerAccounts(section: SerdeSection): AccountStore {
  if (section.sectionId !== LEDGER_ACCOUNTS_SECTION_ID) {
    throw new CorruptInputError("E-SERDE-SECTION", `expected section ${LEDGER_ACCOUNTS_SECTION_ID}, got ${JSON.stringify(section.sectionId)}`);
  }
  const r = openPayload(section);
  const allocated = r.u32();
  const tombstoneCount = r.u32();
  const tombstones: number[] = [];
  for (let i = 0; i < tombstoneCount; i++) tombstones.push(r.u32());
  const assetCount = r.u32();
  const assets: string[] = [];
  for (let i = 0; i < assetCount; i++) assets.push(r.str());
  const rowCount = r.u32();
  const rows: AccountStoreImage["rows"][number][] = [];
  for (let i = 0; i < rowCount; i++) {
    const accountId = r.u32();
    const owner = r.u32();
    const assetIdx = r.u16();
    const balance = r.f64();
    const boundary = r.u8() === 1;
    rows.push({ accountId, owner, assetIdx, balance, boundary });
  }
  r.expectEnd();
  return AccountStore.restore({ allocated, tombstones, assets, rows });
}

// ═══ krn/ledger/journal — the append-only transfer journal ══════════════

export function serializeLedgerJournal(journal: LedgerJournal): SerdeSection {
  const image = journal.snapshotState();
  const w = new ByteWriter();
  w.u32(image.nextRecordId);
  w.i32(image.currentDay);
  w.u32(image.records.length);
  for (let i = 0; i < image.records.length; i++) {
    const rec = image.records[i] as LedgerJournalImage["records"][number];
    w.u32(rec.recordId);
    w.i32(rec.day);
    w.u32(rec.fromAccountId);
    w.u32(rec.toAccountId);
    w.f64(rec.amount);
    w.str(rec.causeRef);
  }
  return { sectionId: LEDGER_JOURNAL_SECTION_ID, schemaVersion: KERNEL_SERDE_SCHEMA_VERSION, payload: w.versioned() };
}

export function deserializeLedgerJournal(section: SerdeSection): LedgerJournal {
  if (section.sectionId !== LEDGER_JOURNAL_SECTION_ID) {
    throw new CorruptInputError("E-SERDE-SECTION", `expected section ${LEDGER_JOURNAL_SECTION_ID}, got ${JSON.stringify(section.sectionId)}`);
  }
  const r = openPayload(section);
  const nextRecordId = r.u32();
  const currentDay = r.i32();
  const recordCount = r.u32();
  const records: LedgerJournalImage["records"][number][] = [];
  for (let i = 0; i < recordCount; i++) {
    const recordId = r.u32();
    const day = r.i32();
    const fromAccountId = r.u32();
    const toAccountId = r.u32();
    const amount = r.f64();
    const causeRef = r.str();
    records.push({ recordId, day, fromAccountId, toAccountId, amount, causeRef });
  }
  r.expectEnd();
  return LedgerJournal.restore({ nextRecordId, currentDay, records });
}

// ═══ krn/prng/streams — master seed + every live stream state ═══════════

export function serializePrngStreams(masterSeed: bigint, streams: readonly PrngStreamEntry[]): SerdeSection {
  const w = new ByteWriter();
  w.u64(masterSeed & M64);
  w.u32(streams.length);
  for (let i = 0; i < streams.length; i++) {
    const entry = streams[i] as PrngStreamEntry;
    if (typeof entry.systemCode !== "string" || !(SYSTEM_CODES as readonly string[]).includes(entry.systemCode)) {
      throw new CorruptInputError("E-SERDE-PRNG-CODE", `stream entry ${i}: systemCode must be one of the 40 registered codes, got ${JSON.stringify(entry.systemCode)}`);
    }
    w.str(entry.systemCode);
    w.u64(BigInt(entry.state.key0));
    w.u64(BigInt(entry.state.key1));
    w.u64(BigInt(entry.state.ctr));
    w.u32(entry.state.pos);
    for (let b = 0; b < 4; b++) w.u64(BigInt(entry.state.buf[b] as string));
  }
  return { sectionId: PRNG_STREAMS_SECTION_ID, schemaVersion: KERNEL_SERDE_SCHEMA_VERSION, payload: w.versioned() };
}

const HEX16 = (v: bigint): string => "0x" + (v & M64).toString(16).padStart(16, "0");

export function deserializePrngStreams(section: SerdeSection): { masterSeed: bigint; streams: PrngStreamEntry[] } {
  if (section.sectionId !== PRNG_STREAMS_SECTION_ID) {
    throw new CorruptInputError("E-SERDE-SECTION", `expected section ${PRNG_STREAMS_SECTION_ID}, got ${JSON.stringify(section.sectionId)}`);
  }
  const r = openPayload(section);
  const masterSeed = r.u64();
  const streamCount = r.u32();
  const streams: PrngStreamEntry[] = [];
  for (let i = 0; i < streamCount; i++) {
    const systemCode = r.str();
    if (!(SYSTEM_CODES as readonly string[]).includes(systemCode)) {
      throw new CorruptInputError("E-SERDE-PRNG-CODE", `stream entry ${i}: systemCode ${JSON.stringify(systemCode)} is not in the 40-code registry table (KRN#PRNG rule 1)`);
    }
    const key0 = r.u64();
    const key1 = r.u64();
    const ctr = r.u64();
    const pos = r.u32();
    if (pos > 4) {
      throw new CorruptInputError("E-SERDE-PRNG-POS", `stream entry ${i} (${systemCode}): pos must be 0..4, got ${String(pos)}`);
    }
    const buf = [r.u64(), r.u64(), r.u64(), r.u64()];
    const state: PhiloxStreamState = {
      key0: HEX16(key0),
      key1: HEX16(key1),
      ctr: HEX16(ctr),
      pos,
      buf: [HEX16(buf[0] as bigint), HEX16(buf[1] as bigint), HEX16(buf[2] as bigint), HEX16(buf[3] as bigint)],
    };
    streams.push({ systemCode, state: PhiloxStream.fromState(state).getState() });
  }
  r.expectEnd();
  return { masterSeed, streams };
}
