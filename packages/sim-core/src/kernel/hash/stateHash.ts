/**
 * packages/sim-core/src/kernel/hash/stateHash.ts — state hash over the
 * authoritative stores in ID order (WBS-002029, KRN#hash, AUTO-050,
 * RISK-011, ASM-KRN-02).
 *
 * Hash function: 64-bit FNV-1a over a canonical byte encoding (the
 * WBS-002029 frozen proposal; ASM-KRN-02 lists xxHash64 as the rejected
 * alternative — FNV-1a needs no dependency and its chaining structure is
 * exactly the spec's hash_n = H(hash_(n-1) ‖ payload_n) shape: every byte
 * update folds the previous chain value, so divergence points are
 * detectable at byte granularity).
 *
 * Canonical encoding (KRN#hash table — build-difference-proof):
 *   Float64Array   IEEE-754 bits with normalisation: -0 → +0 and every
 *                  NaN pattern → the single quiet NaN with payload 0;
 *                  then 8 bytes LITTLE-ENDIAN (fixed)
 *   int32/uint32   4 bytes little-endian
 *   int16/uint16   2 bytes little-endian
 *   int8/uint8     1 byte
 *   string keys    UTF-8, in register order
 *
 * Chain header (proposed, ASM-KRN-02): buildId (UTF-8), schemaVersion
 * (u32 LE), master seed (u32 LE), day (int32 LE) — the header seeds the
 * chain so two identical worlds under different builds/seeds/days never
 * collide. Cadence: every stateHashCadenceDays days (kernel tunables,
 * default 30 — ASM-KRN-01); isHashDay() is the cadence hook.
 *
 * Input coverage: the authoritative stores (the ownership-matrix "yes"
 * column). The store list is passed by the caller (the kernel
 * orchestrator owns the store register); rows are hashed in ASCENDING
 * stable-id order through the dense-index mapping, columns in declared
 * store order (id column first) — never Map/Set order.
 *
 * Cryptographic security is out of scope (RISK-011 is drift detection,
 * not adversaries). NaN normalisation exists because TypedArray NaN
 * payloads may differ across engines/paths while the value stays NaN.
 */

import type { EntityStore } from "../registry.ts";
import type { SoaColumn } from "../soa.ts";
import type { KernelTunables } from "../tunables.ts";

/** FNV-1a 64-bit constants (deterministic BigInt arithmetic — no floats). */
export const FNV64_OFFSET_BASIS = 0xcbf29ce484222325n;
export const FNV64_PRIME = 0x100000001b3n;
const MASK64 = (1n << 64n) - 1n;

/** The canonical quiet NaN bit pattern (payload 0) for float64 normalisation. */
const CANONICAL_NAN_HI = 0x7ff8_0000;
const CANONICAL_NAN_LO = 0x0000_0000;

/** Chain header — build, schema, seed and day enter the hash (ASM-KRN-02). */
export interface StateHashHeader {
  readonly buildId: string;
  readonly schemaVersion: number;
  readonly seed: number;
  readonly day: number;
}

/**
 * Minimal UTF-8 encoder (no host dependency — matches TextEncoder for
 * well-formed input; unpaired surrogates become U+FFFD, same as
 * streams.ts).
 */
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
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return out;
}

/** Fresh chain value (the FNV-1a offset basis). */
export function fnv1a64Init(): bigint {
  return FNV64_OFFSET_BASIS;
}

/** Fold bytes into the chain (hash_n = H(hash_(n-1) ‖ payload)). */
export function fnv1a64Update(hash: bigint, bytes: Uint8Array | readonly number[]): bigint {
  let h = hash;
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i] as number);
    h = (h * FNV64_PRIME) & MASK64;
  }
  return h;
}

/** 16 lowercase hex digits — the fixed-width rendering of a chain value. */
export function fnv1a64Hex(hash: bigint): string {
  return hash.toString(16).padStart(16, "0");
}

/** Scratch buffers for canonical value encodings (module-level, reused). */
const scratch = new ArrayBuffer(8);
const scratchView = new DataView(scratch);

/** Canonical float64 bytes: -0 → +0, any NaN → canonical quiet NaN, 8 LE bytes. */
export function canonicalFloat64Bytes(value: number, out: number[]): void {
  if (Number.isNaN(value)) {
    scratchView.setUint32(0, CANONICAL_NAN_LO, true);
    scratchView.setUint32(4, CANONICAL_NAN_HI, true);
  } else {
    // -0 normalises to +0 (Object.is distinguishes them; bits do not after this)
    scratchView.setFloat64(0, Object.is(value, -0) ? 0 : value, true);
  }
  for (let i = 0; i < 8; i++) out.push(scratchView.getUint8(i));
}

function pushU32LE(value: number, out: number[]): void {
  out.push(value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff);
}

/**
 * Encode one store into the chain: typeCode (UTF-8 + u32 length prefix),
 * live row count (u32), then every live row in ASCENDING stable-id order,
 * each row's columns in declared store order (id first). The row count and
 * the length prefixes keep the encoding prefix-free across layouts.
 */
function hashStore(hash: bigint, store: EntityStore): bigint {
  const bytes: number[] = [];
  const typeBytes = utf8Bytes(store.store.typeCode);
  pushU32LE(typeBytes.length, bytes);
  for (const b of typeBytes) bytes.push(b);
  const ids = store.liveIds().slice(); // snapshot — ascending id order
  pushU32LE(ids.length, bytes);
  const columnNames = store.store.columnNames;
  const columns = columnNames.map((name: string) => store.store.column(name));
  hash = fnv1a64Update(hash, bytes);
  const rowBytes: number[] = [];
  for (let i = 0; i < ids.length; i++) {
    const dense = store.lookup(ids[i] as number);
    if (dense === undefined) continue; // removed mid-snapshot — skip (ordered.ts semantics)
    rowBytes.length = 0;
    for (let c = 0; c < columns.length; c++) {
      const col = columns[c] as SoaColumn;
      if (col instanceof Float64Array) {
        canonicalFloat64Bytes(col[dense] as number, rowBytes);
      } else if (col instanceof Int32Array || col instanceof Uint32Array) {
        pushU32LE(col[dense] as number, rowBytes);
      } else if (col instanceof Int16Array || col instanceof Uint16Array) {
        const v = col[dense] as number;
        rowBytes.push(v & 0xff, (v >>> 8) & 0xff);
      } else {
        rowBytes.push(col[dense] as number); // int8/uint8
      }
    }
    hash = fnv1a64Update(hash, rowBytes);
  }
  return hash;
}

/**
 * Compute the state hash over the authoritative stores. The caller owns
 * the store order (the register order — the kernel orchestrator keeps it
 * stable: same register, same order, every run). Cryptographic security
 * is out of scope; identical inputs give identical hashes on every
 * platform (all arithmetic is integer-exact or IEEE-fixed).
 */
export function computeStateHash(stores: readonly EntityStore[], header: StateHashHeader): string {
  let hash = fnv1a64Init();
  const head: number[] = [];
  const buildBytes = utf8Bytes(header.buildId);
  pushU32LE(buildBytes.length, head);
  for (const b of buildBytes) head.push(b);
  pushU32LE(header.schemaVersion >>> 0, head);
  pushU32LE(header.seed >>> 0, head);
  pushU32LE(header.day | 0, head);
  hash = fnv1a64Update(hash, head);
  for (let i = 0; i < stores.length; i++) {
    hash = hashStore(hash, stores[i] as EntityStore);
  }
  return fnv1a64Hex(hash);
}

/**
 * Cadence hook: is `day` a hash day? (every stateHashCadenceDays days —
 * kernel tunables, ASM-KRN-01; day 0 never hashes, the first hash lands
 * on the first cadence multiple).
 */
export function isHashDay(day: number, tunables: KernelTunables): boolean {
  if (!Number.isInteger(day) || day < 0) {
    throw new Error(`E-FAULT: isHashDay needs a non-negative integer day, got ${String(day)}`);
  }
  if (day < 1) return false;
  return day % tunables.stateHashCadenceDays === 0;
}
