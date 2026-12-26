/** APPROVED 05/20 (WBS-002034): for...of over a PLAIN ARRAY — arrays keep declared order. */
export function arrayWalk(bytes: readonly number[]): number {
  let checksum = 0;
  for (const byte of bytes) {
    checksum = (checksum * 31 + byte) >>> 0;
  }
  return checksum;
}
