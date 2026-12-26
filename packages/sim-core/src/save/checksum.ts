/**
 * packages/sim-core/src/save/checksum.ts — byte-level FNV-1a-64 checksums
 * for the SAV container (WBS-004013/004018, ADR-0006).
 *
 * ADR-0006 reconciliation: the checksum COMPUTATION is FNV-1a 64-bit over
 * bytes, but the stored fields (`headerChecksum` u32 @92 of the header,
 * `payloadChecksum` u32 @38 of each chunk-table row) hold the LOW 32 BITS
 * of that 64-bit value. One algorithm, one truncation rule, both fields —
 * 32-bit detection power is sufficient for chunk corruption at load time
 * (the spike verified 182/182 checksums; AUTO-061: checksums detect
 * corruption, they are not anti-cheat).
 *
 * Determinism: pure integer/BigInt arithmetic over the byte stream — no
 * endianness of the host, no Math.random, no wall clock (LINT-DET-*).
 */

const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const MASK64 = (1n << 64n) - 1n;

/** FNV-1a 64 over raw bytes (little tool of the save container). */
export function fnv1a64Bytes(bytes: Uint8Array): bigint {
  let h = FNV64_OFFSET;
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i] as number);
    h = (h * FNV64_PRIME) & MASK64;
  }
  return h;
}

/**
 * The stored-checksum form: the low 32 bits of FNV-1a-64 as an unsigned
 * u32 (ADR-0006 — both the header checksum and the chunk payload checksum
 * use exactly this truncation).
 */
export function checksum32(bytes: Uint8Array): number {
  return Number(fnv1a64Bytes(bytes) & 0xffff_ffffn) >>> 0;
}
